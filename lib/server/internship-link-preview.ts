import { lookup } from 'node:dns/promises'
import { request as httpRequest } from 'node:http'
import { isIP } from 'node:net'
import { request as httpsRequest } from 'node:https'

import { ApiError } from '@/lib/server/http'
import type { Mode } from '@/lib/data'
import type { InternshipLinkPreview } from '@/lib/internship-link-preview-types'

const MAX_PAGE_BYTES = 2_000_000
const MAX_REDIRECTS = 3
const REQUEST_TIMEOUT_MS = 8_000
const TOTAL_TIMEOUT_MS = 20_000

type IpAddress = { address: string; family: number }
type JobPosting = Record<string, unknown>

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

function requestPage(url: URL, address: IpAddress, timeout: number) {
  return new Promise<{ status: number; location?: string; contentType?: string; body: Buffer }>((resolve, reject) => {
    const requester = url.protocol === 'https:' ? httpsRequest : httpRequest
    const request = requester({
      hostname: url.hostname.replace(/^\[|\]$/g, ''),
      port: url.protocol === 'https:' ? 443 : 80,
      method: 'GET',
      path: `${url.pathname}${url.search}`,
      headers: {
        host: url.host,
        accept: 'text/html,application/xhtml+xml',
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
      if (typeof contentType !== 'string' || !/^text\/html\b|^application\/xhtml\+xml\b/i.test(contentType)) {
        response.resume()
        reject(new ApiError('This link does not contain a readable internship webpage.', 422))
        return
      }
      const contentLength = Number(response.headers['content-length'])
      if (Number.isFinite(contentLength) && contentLength > MAX_PAGE_BYTES) {
        response.resume()
        reject(new ApiError('The linked webpage is too large to preview.', 422))
        return
      }
      const chunks: Buffer[] = []
      let totalBytes = 0
      response.on('data', (chunk: Buffer | string) => {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        totalBytes += buffer.length
        if (totalBytes > MAX_PAGE_BYTES) {
          response.destroy()
          reject(new ApiError('The linked webpage is too large to preview.', 422))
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

async function fetchPage(url: URL, deadline: number, redirects = 0): Promise<string> {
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
  const result = await requestPage(url, address, Math.min(REQUEST_TIMEOUT_MS, remaining))
  if ([301, 302, 303, 307, 308].includes(result.status)) {
    if (!result.location) throw new ApiError('The internship link has an invalid redirect.', 422)
    return fetchPage(new URL(result.location, url), deadline, redirects + 1)
  }
  return result.body.toString('utf8')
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
    const attributes = new Map<string, string>()
    for (const attribute of tag[0].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
      attributes.set(attribute[1].toLowerCase(), attribute[2] ?? attribute[3] ?? attribute[4] ?? '')
    }
    const key = attributes.get('property') ?? attributes.get('name') ?? attributes.get('itemprop')
    const content = attributes.get('content')
    if (key && content && !meta.has(key.toLowerCase())) meta.set(key.toLowerCase(), content)
  }
  return meta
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
  const lines = text.split(/\n+/).map((line) => line.trim()).filter(Boolean)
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
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString().slice(0, 10)
}

function extractPreview(html: string): InternshipLinkPreview {
  const meta = metaTags(html)
  const job = jobPostingValues(html)
  const titleTag = html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1]
  const pageText = plainText(html, 200_000, true) ?? ''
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
  ) ?? visibleFieldValue(pageText, ['Locations', 'Location', 'Job Location'])
  const workModel = visibleFieldValue(pageText, ['Work Model', 'Work Mode', 'Workplace Type', 'Mode'])
  const mode: Mode | undefined = locationMode(pageText, location)
    ?? modeFromText(workModel)
    ?? (isRemote ? 'Remote' : undefined)

  const company = plainText(firstRecord(job?.hiringOrganization)?.name, 200)
    ?? plainText(meta.get('company') ?? meta.get('organization'), 200)
    ?? plainText(meta.get('og:site_name'), 200)
  const role = fieldValue(job ?? {}, 'title', 200)
    ?? plainText(meta.get('job-title'), 200)
    ?? pageTitle(meta.get('og:title'), company)
    ?? pageTitle(meta.get('twitter:title'), company)
    ?? pageTitle(titleTag, company)
  const description = plainText(job?.description, 10_000, true)
    ?? plainText(meta.get('og:description') ?? meta.get('description') ?? meta.get('twitter:description'), 10_000)
    ?? descriptionFromPage(pageText)
  const duration = fieldValue(job ?? {}, 'duration', 100)
    ?? plainText(meta.get('duration'), 100)
    ?? (description ? durationFromDescription(description) : undefined)
  const deadline = validDate(job?.validThrough ?? meta.get('validthrough') ?? meta.get('application-deadline'))
  const stipend = stipendValues(job?.baseSalary, description ?? '')

  return {
    ...(company ? { company } : {}),
    ...(role ? { role } : {}),
    ...(location ? { location } : {}),
    ...(description ? { description } : {}),
    ...(skills ? { skills } : {}),
    ...(duration ? { duration } : {}),
    ...(mode ? { mode } : {}),
    ...(deadline ? { deadline } : {}),
    ...(stipend ? stipend : {}),
  }
}

export async function previewInternshipLink(value: string): Promise<InternshipLinkPreview> {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new ApiError('Enter a valid HTTP or HTTPS internship link.', 422)
  }
  validatePageUrl(url)
  const html = await fetchPage(url, Date.now() + TOTAL_TIMEOUT_MS)
  const preview = extractPreview(html)
  if (!Object.values(preview).some(Boolean)) {
    throw new ApiError('No internship details could be found on this page. You can enter them manually.', 422)
  }
  return preview
}
