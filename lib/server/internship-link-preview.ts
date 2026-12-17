import { lookup } from 'node:dns/promises'
import { request as httpRequest } from 'node:http'
import { isIP } from 'node:net'
import { request as httpsRequest } from 'node:https'
import { createCanvas } from '@napi-rs/canvas'
import Tesseract from 'tesseract.js'

import { ApiError } from '@/lib/server/http'
import type { Mode } from '@/lib/data'
import type {
  InternshipLinkPreview,
  InternshipLinkPreviewResponse,
} from '@/lib/internship-link-preview-types'

const MAX_PAGE_BYTES = 2_000_000
const MAX_IMAGE_BYTES = 2_000_000
const MAX_PDF_BYTES = 5_000_000
const MAX_IMAGE_COUNT = 2
const MAX_PDF_PAGES = 3
const MAX_PDF_RENDER_PIXELS = 4_000_000
const MAX_REDIRECTS = 3
const REQUEST_TIMEOUT_MS = 8_000
const TOTAL_TIMEOUT_MS = 30_000
export const MAX_POSTER_UPLOAD_BYTES = MAX_PDF_BYTES

type IpAddress = { address: string; family: number }
type JobPosting = Record<string, unknown>

let ocrWorkerPromise: ReturnType<typeof Tesseract.createWorker> | undefined

function getOcrWorker() {
  if (!ocrWorkerPromise) {
    ocrWorkerPromise = Tesseract.createWorker('eng', 1, {
      langPath: 'https://tessdata.projectnaptha.com/4.0.0',
      gzip: true,
    }).catch((error: unknown) => {
      ocrWorkerPromise = undefined
      throw error
    })
  }
  return ocrWorkerPromise
}

function isPublicIpv4(address: string) {
  const parts = address.split('.').map(Number)
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false
  const [first, second, third] = parts
  if (first === 0 || first === 10 || first === 127 || first >= 224) return false
  if (first === 100 && second >= 64 && second <= 127) return false
  if (first === 169 && second === 254) return false
  if (first === 172 && second >= 16 && second <= 31) return false
  if (first === 192 && (second === 0 || second === 168)) return false
  if (first === 192 && second === 88 && third === 99) return false
  if (first === 198 && (second === 18 || second === 19 || (second === 51 && third === 100))) return false
  if (first === 203 && second === 0 && third === 113) return false
  return true
}

function ipv6Value(address: string) {
  let normalized = address.toLowerCase().split('%')[0]
  if (normalized.includes('.')) {
    const separator = normalized.lastIndexOf(':')
    const ipv4 = normalized.slice(separator + 1).split('.').map(Number)
    if (ipv4.length !== 4 || ipv4.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
      return null
    }
    const high = ((ipv4[0] << 8) | ipv4[1]).toString(16)
    const low = ((ipv4[2] << 8) | ipv4[3]).toString(16)
    normalized = `${normalized.slice(0, separator)}:${high}:${low}`
  }

  const halves = normalized.split('::')
  if (halves.length > 2) return null
  const left = halves[0] ? halves[0].split(':') : []
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const missing = 8 - left.length - right.length
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return null
  const words = [...left, ...Array(missing).fill('0'), ...right]
  if (words.length !== 8 || words.some((word) => !/^[\da-f]{1,4}$/.test(word))) return null
  return words.map((word) => Number.parseInt(word, 16))
}

function isPublicIpv6(address: string) {
  const words = ipv6Value(address)
  if (!words || words[0] < 0x2000 || words[0] > 0x3fff) return false
  if (words[0] === 0x2001 && words[1] === 0x0db8) return false
  if (words[0] === 0x2002 || (words[0] === 0x2001 && words[1] === 0)) return false
  if (words[0] === 0x0064 && words[1] === 0xff9b && words.slice(2, 6).every((word) => word === 0)) return false
  return true
}

async function resolvePublicAddress(hostname: string): Promise<IpAddress> {
  const family = isIP(hostname)
  const addresses = family
    ? [{ address: hostname, family }]
    : await lookup(hostname, { all: true, verbatim: true })
  if (!addresses.length || addresses.some(({ address, family: addressFamily }) => (
    addressFamily === 4 ? !isPublicIpv4(address) : !isPublicIpv6(address)
  ))) {
    throw new ApiError('This link does not resolve to a public website.', 422)
  }
  const address = addresses.find(({ family: addressFamily }) => addressFamily === 4) ?? addresses[0]
  return { address: address.address, family: address.family }
}

function validatePageUrl(value: URL) {
  if (value.protocol !== 'http:' && value.protocol !== 'https:') {
    throw new ApiError('Use a public HTTP or HTTPS internship link.', 422)
  }
  if (value.username || value.password || value.port) {
    throw new ApiError('Links with credentials or custom ports are not supported.', 422)
  }
  if (!value.hostname || value.hostname.endsWith('.localhost') || value.hostname === 'localhost') {
    throw new ApiError('This link does not point to a public website.', 422)
  }
  value.hash = ''
}

function requestResource(
  url: URL,
  address: IpAddress,
  timeout: number,
  maxBytes: number | ((contentType: string) => number),
  accept: string,
  allowedContentType: RegExp,
) {
  return new Promise<{ status: number; location?: string; contentType?: string; body: Buffer }>((resolve, reject) => {
    const requester = url.protocol === 'https:' ? httpsRequest : httpRequest
    const request = requester({
      hostname: url.hostname.replace(/^\[|\]$/g, ''),
      port: url.protocol === 'https:' ? 443 : 80,
      method: 'GET',
      path: `${url.pathname}${url.search}`,
      headers: {
        host: url.host,
        accept,
        'accept-encoding': 'identity',
        'user-agent': 'InternHub Internship Preview/1.0',
      },
      lookup: (_hostname, options, callback) => {
        if (typeof options === 'object' && options.all) {
          callback(null, [address])
        } else {
          callback(null, address.address, address.family)
        }
      },
    }, (response) => {
      const status = response.statusCode ?? 0
      const location = response.headers.location
      const contentType = response.headers['content-type']
      if ([301, 302, 303, 307, 308].includes(status)) {
        response.resume()
        resolve({ status, location, contentType, body: Buffer.alloc(0) })
        return
      }
      if (status !== 200) {
        response.resume()
        reject(new ApiError('The linked page could not be read. You can enter the details manually.', 422))
        return
      }
      if (typeof contentType !== 'string' || !allowedContentType.test(contentType)) {
        response.resume()
        reject(new ApiError('This link does not contain a readable internship webpage.', 422))
        return
      }
      const byteLimit = typeof maxBytes === 'number' ? maxBytes : maxBytes(contentType)
      const contentLength = Number(response.headers['content-length'])
      if (Number.isFinite(contentLength) && contentLength > byteLimit) {
        response.resume()
        reject(new ApiError('The linked content is too large to preview.', 422))
        return
      }
      const chunks: Buffer[] = []
      let totalBytes = 0
      response.on('data', (chunk: Buffer | string) => {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        totalBytes += buffer.length
        if (totalBytes > byteLimit) {
          response.destroy()
          reject(new ApiError('The linked content is too large to preview.', 422))
          return
        }
        chunks.push(buffer)
      })
      response.on('end', () => resolve({
        status,
        location,
        contentType,
        body: Buffer.concat(chunks),
      }))
      response.on('error', reject)
    })
    const timer = setTimeout(() => request.destroy(new Error('Internship page request timed out.')), timeout)
    request.on('close', () => clearTimeout(timer))
    request.on('error', reject)
    request.end()
  })
}

function requestPage(url: URL, address: IpAddress, timeout: number) {
  return requestResource(
    url,
    address,
    timeout,
    (contentType) => (
      /^application\/pdf\b/i.test(contentType) ? MAX_PDF_BYTES
        : /^image\//i.test(contentType) ? MAX_IMAGE_BYTES
          : MAX_PAGE_BYTES
    ),
    'text/html,application/xhtml+xml,application/pdf,image/png,image/jpeg,image/webp,image/bmp,image/tiff',
    /^(?:text\/html\b|application\/xhtml\+xml\b|application\/pdf\b|image\/(?:png|jpeg|webp|bmp|tiff)\b)/i,
  )
}

function requestImage(url: URL, address: IpAddress, timeout: number) {
  return requestResource(
    url,
    address,
    timeout,
    MAX_IMAGE_BYTES,
    'image/png,image/jpeg,image/webp,image/bmp,image/tiff',
    /^image\/(?:png|jpeg|webp|bmp|tiff)\b/i,
  )
}

async function fetchResource(
  url: URL,
  deadline: number,
  request: (url: URL, address: IpAddress, timeout: number) => ReturnType<typeof requestResource>,
  redirects = 0,
) {
  validatePageUrl(url)
  if (redirects > MAX_REDIRECTS) {
    throw new ApiError('The internship link redirects too many times.', 422)
  }
  const remaining = deadline - Date.now()
  if (remaining <= 0) throw new ApiError('The internship page took too long to respond.', 422)

  let address: IpAddress
  try {
    address = await resolvePublicAddress(url.hostname.replace(/^\[|\]$/g, ''))
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw new ApiError('The internship website could not be reached.', 422)
  }
  const result = await request(url, address, Math.min(REQUEST_TIMEOUT_MS, remaining))
  if ([301, 302, 303, 307, 308].includes(result.status)) {
    if (!result.location) throw new ApiError('The internship link has an invalid redirect.', 422)
    return fetchResource(new URL(result.location, url), deadline, request, redirects + 1)
  }
  return result
}

async function fetchPostingContent(url: URL, deadline: number) {
  return fetchResource(url, deadline, requestPage)
}

function decodeHtml(value: string) {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (match, entity: string) => {
    if (entity[0] === '#') {
      const hex = entity[1]?.toLowerCase() === 'x'
      const codePoint = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10)
      return Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : match
    }
    const entities: Record<string, string> = {
      amp: '&',
      lt: '<',
      gt: '>',
      quot: '"',
      apos: "'",
      nbsp: ' ',
    }
    return entities[entity.toLowerCase()] ?? match
  })
}

function plainText(value: unknown, limit: number, preserveBreaks = false) {
  if (typeof value !== 'string') return undefined
  const markup = value
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, ' ')
    .replace(/<br\b[^>]*\/?>/gi, preserveBreaks ? '\n' : ' ')
    .replace(/<li\b[^>]*>/gi, preserveBreaks ? '\n• ' : ' ')
    .replace(/<\/(?:p|li|div|h[1-6]|ul|ol|section|article)\s*>/gi, preserveBreaks ? '\n' : ' ')
    .replace(/<[^>]+>/g, ' ')
  const decoded = decodeHtml(markup).replace(preserveBreaks ? /[ \t]+/g : /\s+/g, ' ')
  const text = (preserveBreaks ? decoded.replace(/ *\n */g, '\n') : decoded)
    .trim()
    .slice(0, limit)
  return text || undefined
}

function metaTags(html: string) {
  const meta = new Map<string, string>()
  const withoutComments = html.replace(/<!--[\s\S]*?-->/g, ' ')
  for (const tag of withoutComments.matchAll(/<meta\b[^>]*>/gi)) {
    const attributes = htmlAttributes(tag[0])
    const key = attributes.get('property') ?? attributes.get('name') ?? attributes.get('itemprop')
    const content = attributes.get('content')
    if (key && content && !meta.has(key.toLowerCase())) meta.set(key.toLowerCase(), content)
  }
  return meta
}

function htmlAttributes(tag: string) {
  const attributes = new Map<string, string>()
  for (const attribute of tag.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    attributes.set(attribute[1].toLowerCase(), attribute[2] ?? attribute[3] ?? attribute[4] ?? '')
  }
  return attributes
}

function imageUrls(html: string, pageUrl: URL) {
  const meta = metaTags(html)
  const candidates = [meta.get('og:image'), meta.get('twitter:image')]
  for (const image of html.matchAll(/<img\b[^>]*>/gi)) {
    const attributes = htmlAttributes(image[0])
    const width = Number(attributes.get('width'))
    const height = Number(attributes.get('height'))
    if ((width > 0 && width < 100) || (height > 0 && height < 100)) continue
    candidates.push(
      attributes.get('data-src'),
      attributes.get('data-original'),
      attributes.get('src'),
    )
    const srcset = attributes.get('srcset')
    if (srcset) candidates.push(srcset.split(',')[0].trim().split(/\s+/)[0])
  }

  const urls = new Set<string>()
  for (const candidate of candidates) {
    if (!candidate || candidate.startsWith('data:')) continue
    try {
      const url = new URL(candidate, pageUrl)
      validatePageUrl(url)
      urls.add(url.toString())
    } catch (error) {
      if (!(error instanceof ApiError)) continue
    }
    if (urls.size >= MAX_IMAGE_COUNT) break
  }
  return [...urls].map((value) => new URL(value))
}

async function imageText(html: string, pageUrl: URL, deadline: number) {
  const urls = imageUrls(html, pageUrl)
  if (!urls.length) return { text: '', warning: undefined }

  const extracted: string[] = []
  let warning: string | undefined
  for (const url of urls) {
    try {
      const image = await fetchResource(url, deadline, requestImage)
      const worker = await getOcrWorker()
      const result = await worker.recognize(image.body)
      if (result.data.text.trim()) extracted.push(result.data.text.trim().slice(0, 5_000))
    } catch (error) {
      console.error('Internship image text extraction failed:', error)
      warning = 'Some text in the posting images could not be read. Please review and complete the fields manually.'
    }
  }
  if (!extracted.length && !warning) {
    warning = 'No readable text was found in the posting images. Please complete any missing fields manually.'
  }
  return { text: extracted.join('\n'), warning }
}

export async function imageTextFromBuffer(image: Buffer) {
  try {
    const worker = await getOcrWorker()
    const result = await worker.recognize(image)
    const text = result.data.text.trim().slice(0, 10_000)
    return {
      text,
      warning: text ? undefined : 'No readable text was found in this image. Please complete the fields manually.',
    }
  } catch (error) {
    console.warn('Internship image text extraction failed:', error)
    return {
      text: '',
      warning: 'The posting image could not be read. Please complete the fields manually.',
    }
  }
}

async function pdfText(body: Buffer, deadline: number, ocrTextPages = false) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(body),
    useSystemFonts: true,
  })
  const document = await loadingTask.promise
  const extracted: string[] = []
  let warning: string | undefined
  try {
    const pageCount = Math.min(document.numPages, MAX_PDF_PAGES)
    if (document.numPages > MAX_PDF_PAGES) {
      warning = `Only the first ${MAX_PDF_PAGES} pages of this PDF were read. Review the remaining details manually.`
    }
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      if (Date.now() >= deadline) {
        warning = 'The PDF took too long to read. Review and complete the fields manually.'
        break
      }
      const page = await document.getPage(pageNumber)
      const content = await page.getTextContent()
      const text = content.items
        .map((item) => ('str' in item && typeof item.str === 'string' ? item.str : ''))
        .join(' ')
        .trim()
      if (text) extracted.push(text.slice(0, 10_000))
      if (text.length >= 40 && !ocrTextPages) continue

      const viewport = page.getViewport({ scale: 1.5 })
      const width = Math.ceil(viewport.width)
      const height = Math.ceil(viewport.height)
      if (width <= 0 || height <= 0 || width * height > MAX_PDF_RENDER_PIXELS) {
        warning = 'A PDF page was too large to process as an image. Review it manually.'
        continue
      }
      const canvas = createCanvas(width, height)
      const canvasContext = canvas.getContext('2d')
      await page.render({
        canvas: canvas as unknown as HTMLCanvasElement,
        canvasContext: canvasContext as unknown as CanvasRenderingContext2D,
        viewport,
      }).promise
      const worker = await getOcrWorker()
      const result = await worker.recognize(canvas.toBuffer('image/png'))
      if (result.data.text.trim()) extracted.push(result.data.text.trim().slice(0, 10_000))
    }
  } finally {
    await loadingTask.destroy()
  }
  if (!extracted.length && !warning) {
    warning = 'No readable text was found in this PDF. Please complete the fields manually.'
  }
  return { text: extracted.join('\n').slice(0, 30_000), warning }
}

function records(value: unknown): JobPosting[] {
  if (Array.isArray(value)) return value.flatMap(records)
  if (!value || typeof value !== 'object') return []
  const record = value as JobPosting
  const types = Array.isArray(record['@type']) ? record['@type'] : [record['@type']]
  const own = types.some((type) => typeof type === 'string' && type.split('/').pop() === 'JobPosting')
    ? [record]
    : []
  return [...own, ...records(record['@graph'])]
}

function firstRecord(value: unknown): JobPosting | undefined {
  if (Array.isArray(value)) return value.find((item): item is JobPosting => Boolean(item && typeof item === 'object'))
  return value && typeof value === 'object' ? value as JobPosting : undefined
}

function fieldValue(record: JobPosting, key: string, limit: number) {
  return plainText(record[key], limit)
}

function pageTitle(value: string | undefined, company: string | undefined) {
  const title = plainText(value, 200)
  if (!title || title.toLowerCase() === company?.toLowerCase()) return undefined
  if (
    /^unstop\s*[-|:]/i.test(title)
    || /competitions?\s*,\s*quizzes?\s*,\s*hackathons?/i.test(title)
    || /scholarships?\s+and\s+internships?\s+for\s+students/i.test(title)
  ) {
    return undefined
  }
  return title
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function visibleFieldValue(text: string, labels: string[]) {
  const labelPattern = new RegExp(`^(${labels.map(escapeRegExp).join('|')})\\s*:?[\\t ]*(.*)$`, 'i')
  const lines = text.split(/\n+/)
    .map((line) => line.trim().replace(/^[•·*\-]+\s*/, ''))
    .filter(Boolean)
  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(labelPattern)
    if (!match) continue
    const value = match[2].trim()
    if (value) return value.slice(0, 500)
    const next = lines[index + 1]
    return next && !labelPattern.test(next) ? next.slice(0, 500) : undefined
  }
  return undefined
}

function sectionText(text: string, labels: string[], stopLabels: string[]) {
  const headingPattern = new RegExp(`^(?:${labels.map(escapeRegExp).join('|')})\\s*:?\\s*(.*)$`, 'i')
  const stopPattern = new RegExp(`^(?:${stopLabels.map(escapeRegExp).join('|')})\\s*:?`, 'i')
  const lines = text.split(/\n+/).map((line) => line.trim()).filter(Boolean)
  const normalize = (line: string) => line.replace(/^[•·*\-]+\s*/, '')
  const start = lines.findIndex((line) => headingPattern.test(normalize(line)))
  if (start < 0) return undefined
  const heading = normalize(lines[start]).match(headingPattern)
  const values = heading?.[1].trim() ? [heading[1].trim()] : []
  for (let index = start + 1; index < lines.length; index += 1) {
    if (stopPattern.test(normalize(lines[index]))) break
    values.push(lines[index])
  }
  const result = values.join('\n').trim().slice(0, 5_000)
  return result || undefined
}

function posterTitle(text: string) {
  const lines = text.split(/\n+/).map((line) => line.trim()).filter(Boolean)
  return lines.find((line) => (
    line.length <= 180
    && /\binternship\b/i.test(line)
    && /internship\s+program\b/i.test(line)
    && !/^applications?\b/i.test(line)
  )) ?? lines.find((line) => line.length <= 180 && /\binternship\b/i.test(line))
}

function companyFromPosterTitle(title?: string) {
  if (!title) return undefined
  return title.match(/^(.+?)\s+(?:paid\s+)?internship\s+program\b/i)?.[1]?.trim()
}

function posterDescription(text: string) {
  const lines = text.split(/\n+/).map((line) => line.trim()).filter(Boolean)
  const start = lines.findIndex((line) => /\bapplications?\s+(?:are\s+)?(?:now\s+)?open\b/i.test(line))
  if (start < 0) return undefined
  const stopPattern = /^[•·*\-]?\s*(?:Opportunity Type|Host Country|Application Deadline|Application Fee|Who Can Apply|Benefits)\s*:/i
  const description: string[] = []
  for (let index = start; index < lines.length; index += 1) {
    if (stopPattern.test(lines[index])) break
    description.push(lines[index])
  }
  return description.join(' ').slice(0, 10_000) || undefined
}

function modeFromText(value?: string): Mode | undefined {
  if (!value) return undefined
  if (/\bhybrid\b/i.test(value)) return 'Hybrid'
  if (/\b(remote|telecommute|work[- ]from[- ]home)\b/i.test(value)) return 'Remote'
  if (/\b(on[- ]?site|in[- ]office|office[- ]based)\b/i.test(value)) return 'On-site'
  return undefined
}

function descriptionFromPage(text: string) {
  const section = text.match(
    /(?:^|\n)\s*(?:Description\s*&\s*Requirements|Job\s+Description|Job\s+Responsibilities)\s*(?:\n|$)([\s\S]*?)(?=\n\s*(?:About\s+Electronic\s+Arts|Back\s+to\s+Role\s+List|Post\s+To|Share\s+this\s+role)\b|$)/i,
  )
  return section?.[1]?.trim().slice(0, 10_000) || undefined
}

function jobPostingValues(html: string) {
  const postings: JobPosting[] = []
  for (const script of html.matchAll(/<script\b[^>]*type\s*=\s*(['"])application\/ld\+json\1[^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    try {
      postings.push(...records(JSON.parse(script[2])))
    } catch {
      continue
    }
  }
  return postings[0]
}

function stipendValues(baseSalary: unknown, description: string) {
  const salary = firstRecord(baseSalary)
  if (salary) {
    const value = firstRecord(salary.value)
    const unit = plainText(value?.unitText ?? salary.unitText, 40)?.toUpperCase()
    if (unit === 'MONTH' || unit === 'MONTHS') {
      const directAmount = typeof salary.value === 'number' || typeof salary.value === 'string'
        ? salary.value
        : undefined
      const minimum = value?.minValue ?? value?.value ?? directAmount
      const maximum = value?.maxValue
      const stipend = parseAmount(minimum)
      const stipendMax = parseAmount(maximum)
      if (stipend) return { stipend, ...(stipendMax ? { stipendMax } : {}) }
    }
  }

  const match = description.match(
    /(?:stipend|salary)\s*:?\s*(?:INR\s*)?[₹]?\s*([\d,]+)(?:\s*(?:-|–|to)\s*(?:INR\s*)?[₹]?\s*([\d,]+))?\s*\/?\s*(?:month|mo)\b/i,
  )
  if (!match) return undefined
  const stipend = parseAmount(match[1])
  const stipendMax = parseAmount(match[2])
  return stipend ? { stipend, ...(stipendMax ? { stipendMax } : {}) } : undefined
}

function parseAmount(value: unknown) {
  if (typeof value !== 'number' && typeof value !== 'string') return undefined
  const parsed = Number(String(value).replaceAll(',', ''))
  return Number.isSafeInteger(parsed) && parsed >= 0 ? String(parsed) : undefined
}

function durationFromDescription(description: string) {
  const range = description.match(
    /placements?\s+(?:last|run)\s+from\s+(\d+(?:\.\d+)?)\s+to\s+(\d+(?:\.\d+)?)\s*(months?|weeks?|days?|years?)/i,
  )
  if (range) return `${range[1]} to ${range[2]} ${range[3]}`
  return description.match(
    /(?:available\s+for\s+)?duration(?:\s+of)?\s*[:\-]?\s*(\d+(?:\.\d+)?\s*(?:months?|weeks?|days?|years?))/i,
  )?.[1]?.replace(/\s+/g, ' ').trim()
    ?? description.match(
      /(?:internship|position|placement)\s+(?:lasts?|runs?|is\s+for)\s+(\d+(?:\.\d+)?\s*(?:months?|weeks?|days?|years?))/i,
    )?.[1]?.replace(/\s+/g, ' ').trim()
}

function locationMode(text: string, location?: string): Mode | undefined {
  const escapedLocation = location?.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const matchedMode = escapedLocation
    ? text.match(new RegExp(`${escapedLocation}\\s*\\(\\s*(remote|hybrid|on[ -]?site)\\s*\\)`, 'i'))?.[1]
    : undefined
  const normalized = matchedMode?.toLowerCase().replace(/[ -]/g, '')
  if (normalized === 'remote') return 'Remote'
  if (normalized === 'hybrid') return 'Hybrid'
  if (normalized === 'onsite') return 'On-site'
  return undefined
}

function validDate(value: unknown) {
  if (typeof value !== 'string') return undefined
  const normalized = value.replace(/,\s*(?:at\s+)?(?:midnight|noon)\b/i, '').trim()
  const date = new Date(normalized)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString().slice(0, 10)
}

function extractPreview(html: string, additionalText = ''): InternshipLinkPreview {
  const meta = metaTags(html)
  const job = jobPostingValues(html)
  const titleTag = html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1]
  const extractedTitle = posterTitle(additionalText)
  const altText = [...html.matchAll(/<img\b[^>]*>/gi)]
    .map((image) => {
      const attributes = htmlAttributes(image[0])
      return attributes.get('alt') ?? attributes.get('title')
    })
    .filter((value): value is string => Boolean(value))
    .join('\n')
  const pageText = [plainText(html, 200_000, true), altText, additionalText].filter(Boolean).join('\n')
  const rawSkills = job?.skills
  const skills = Array.isArray(rawSkills)
    ? rawSkills.map((value) => plainText(value, 80)).filter((value): value is string => Boolean(value)).join(', ')
    : plainText(rawSkills, 2000)
  const locationType = job?.jobLocationType
  const isRemote = (Array.isArray(locationType) ? locationType : [locationType])
    .some((value) => typeof value === 'string' && value.toUpperCase().includes('TELECOMMUTE'))
    || /remote/i.test(meta.get('joblocationtype') ?? meta.get('work-mode') ?? '')
  const jobLocation = firstRecord(job?.jobLocation)
  const address = firstRecord(jobLocation?.address)
  const location = plainText(
    address?.addressLocality ?? address?.addressRegion ?? address?.addressCountry ?? meta.get('location'),
    200,
  ) ?? visibleFieldValue(pageText, ['Locations', 'Location', 'Job Location', 'Host Country'])
  const workModel = visibleFieldValue(pageText, ['Work Model', 'Work Mode', 'Workplace Type', 'Mode'])
  const mode: Mode | undefined = locationMode(pageText, location)
    ?? modeFromText(workModel)
    ?? (isRemote ? 'Remote' : undefined)

  const company = plainText(firstRecord(job?.hiringOrganization)?.name, 200)
    ?? plainText(meta.get('company') ?? meta.get('organization'), 200)
    ?? plainText(meta.get('og:site_name'), 200)
    ?? visibleFieldValue(pageText, ['Company', 'Company Name', 'Employer', 'Organization'])
    ?? companyFromPosterTitle(extractedTitle)
  const role = fieldValue(job ?? {}, 'title', 200)
    ?? plainText(meta.get('job-title'), 200)
    ?? visibleFieldValue(pageText, ['Job Title', 'Internship Title', 'Position', 'Role', 'Opening'])
    ?? extractedTitle
    ?? pageTitle(meta.get('og:title'), company)
    ?? pageTitle(meta.get('twitter:title'), company)
    ?? pageTitle(titleTag, company)
  const description = plainText(job?.description, 10_000, true)
    ?? plainText(meta.get('og:description') ?? meta.get('description') ?? meta.get('twitter:description'), 10_000)
    ?? descriptionFromPage(pageText)
    ?? visibleFieldValue(pageText, ['About the Role', 'Responsibilities', 'What You Will Do', 'Description'])
    ?? posterDescription(additionalText)
  const eligibility = sectionText(
    pageText,
    ['Eligibility', 'Qualifications', 'Who Can Apply'],
    ['Benefits', 'How to Apply', 'Application Process', 'Opportunity Type', 'Application Deadline', 'Application Fee'],
  ) ?? visibleFieldValue(pageText, ['Eligibility', 'Qualifications', 'Who Can Apply'])
  const visibleSkills = visibleFieldValue(pageText, ['Skills', 'Required Skills', 'Technologies'])
  const visibleDeadline = visibleFieldValue(pageText, ['Application Deadline', 'Apply By', 'Last Date to Apply', 'Deadline'])
  const searchableText = [description, pageText].filter(Boolean).join('\n')
  const duration = fieldValue(job ?? {}, 'duration', 100)
    ?? plainText(meta.get('duration'), 100)
    ?? visibleFieldValue(pageText, ['Duration', 'Internship Duration'])
    ?? durationFromDescription(searchableText)
  const deadline = validDate(job?.validThrough ?? meta.get('validthrough') ?? meta.get('application-deadline'))
    ?? validDate(visibleDeadline)
  const stipend = stipendValues(job?.baseSalary, searchableText)

  return {
    ...(company ? { company } : {}),
    ...(role ? { role } : {}),
    ...(location ? { location } : {}),
    ...(description ? { description } : {}),
    ...((skills ?? visibleSkills) ? { skills: skills ?? visibleSkills } : {}),
    ...(duration ? { duration } : {}),
    ...(mode ? { mode } : {}),
    ...(deadline ? { deadline } : {}),
    ...(stipend ? stipend : {}),
    ...(eligibility ? { eligibility } : {}),
  }
}

export async function previewInternshipLink(value: string): Promise<InternshipLinkPreviewResponse> {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new ApiError('Enter a valid HTTP or HTTPS internship link.', 422)
  }
  validatePageUrl(url)
  const hostname = url.hostname.toLowerCase()
  if (
    (hostname === 'linkedin.com' || hostname.endsWith('.linkedin.com'))
    && url.pathname === '/safety/go/'
  ) {
    throw new ApiError(
      "This is LinkedIn's external-link page, not the internship details. Use a public job-description URL or enter the details manually.",
      422,
    )
  }
  const deadline = Date.now() + TOTAL_TIMEOUT_MS
  const resource = await fetchPostingContent(url, deadline)
  const contentType = resource.contentType?.split(';')[0].trim().toLowerCase()
  let html = ''
  let additionalText = ''
  let warning: string | undefined
  if (contentType === 'application/pdf') {
    const pdfResult = await pdfText(resource.body, deadline)
    additionalText = pdfResult.text
    warning = pdfResult.warning
  } else if (contentType?.startsWith('image/')) {
    const imageResult = await imageTextFromBuffer(resource.body)
    additionalText = imageResult.text
    warning = imageResult.warning
  } else {
    html = resource.body.toString('utf8')
  }
  let preview = extractPreview(html, additionalText)
  if (
    (contentType?.startsWith('text/html') || contentType === 'application/xhtml+xml')
    && (!preview.company || !preview.role || !preview.description)
  ) {
    const imageResult = await imageText(html, url, deadline)
    warning = warning ?? imageResult.warning
    if (imageResult.text) preview = extractPreview(html, imageResult.text)
  }
  if (!Object.values(preview).some(Boolean)) {
    throw new ApiError(
      warning ?? 'No internship details could be found on this page. You can enter them manually.',
      422,
    )
  }
  return { preview, ...(warning ? { warning } : {}) }
}

export async function previewInternshipFile(
  body: Buffer,
  contentType: string,
): Promise<InternshipLinkPreviewResponse> {
  if (!body.length || body.length > MAX_POSTER_UPLOAD_BYTES) {
    throw new ApiError('Choose a poster file no larger than 5 MB.', 422)
  }

  const { text: additionalText, warning } = await extractTextFromDocument(body, contentType)

  const preview = extractPreview('', additionalText)
  if (!Object.values(preview).some(Boolean)) {
    throw new ApiError(
      warning ?? 'No internship details could be read from this poster. Enter the details manually.',
      422,
    )
  }
  return { preview, ...(warning ? { warning } : {}) }
}

export async function extractTextFromDocument(body: Buffer, contentType: string, ocrTextPages = false) {
  if (!body.length || body.length > MAX_PDF_BYTES) {
    throw new ApiError('Choose a document no larger than 5 MB.', 422)
  }
  if (contentType === 'application/pdf') {
    return pdfText(body, Date.now() + TOTAL_TIMEOUT_MS, ocrTextPages)
  }
  if (['image/png', 'image/jpeg', 'image/webp', 'image/bmp', 'image/tiff'].includes(contentType)) {
    if (body.length > MAX_IMAGE_BYTES) {
      throw new ApiError('Choose an image no larger than 2 MB for text extraction.', 422)
    }
    return imageTextFromBuffer(body)
  }
  throw new ApiError('Upload a PNG, JPEG, WebP, BMP, TIFF, or PDF document.', 422)
}
