export type InternshipDescriptionSection = {
  heading: string
  paragraphs: string[]
  bullets: string[]
}

const headings = [
  'About the internship',
  'Who can apply',
  'Other requirements',
  'Requirements',
  'Our team',
  'Role overview',
  'Responsibilities',
  'Qualifications',
  'Bonus',
  'Other perks',
  'Perks',
  'What this opportunity provides',
  'Additional information',
  'About the company',
  'About company',
  'Skills required',
]

const headingPattern = new RegExp(`(^|\\s)(${headings.join('|')})\\s*:\\s*`, 'gi')
const standaloneHeadingPattern = new RegExp(`(^|\\n)(${headings.join('|')})[ \\t]*:?[ \\t]*(?=\\n|$)`, 'gim')

function readableText(value: string) {
  return value
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<\/(?:p|li|div|h[1-6])\s*>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim()
}

function paragraphs(value: string) {
  return value
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[.!?])\s+(?=[A-Z*])/))
    .map((part) => part.trim())
    .filter(Boolean)
}

function structureSection(heading: string, value: string): InternshipDescriptionSection {
  const text = value.trim()
  const lines = text.split(/\n+/).map((line) => line.trim()).filter(Boolean)
  const bulletLines = lines.filter((line) => /^[-*•]\s+/.test(line))
  if (bulletLines.length) {
    return {
      heading,
      paragraphs: paragraphs(lines.filter((line) => !/^[-*•]\s+/.test(line)).join('\n')),
      bullets: bulletLines.map((line) => line.replace(/^[-*•]\s+/, '').trim()).filter(Boolean),
    }
  }
  const numberedItems = text.split(/(?:^|\s)\d+\.\s+/)
  if (numberedItems.length > 1) {
    return {
      heading,
      paragraphs: paragraphs(numberedItems[0]),
      bullets: numberedItems.slice(1).map((item) => item.trim()).filter(Boolean),
    }
  }
  if (/^(?:other )?perks$/i.test(heading)) {
    return {
      heading,
      paragraphs: [],
      bullets: text.split(/\s*,\s*/).map((item) => item.trim()).filter(Boolean),
    }
  }
  return { heading, paragraphs: paragraphs(text), bullets: [] }
}

export function formatInternshipDescription(description: string): InternshipDescriptionSection[] {
  const text = readableText(description).replace(standaloneHeadingPattern, '$1$2: ')
  if (!text) return []

  const matches = [...text.matchAll(headingPattern)]
  if (!matches.length) return [structureSection('Overview', text)]

  const sections: InternshipDescriptionSection[] = []
  const first = matches[0]
  const firstStart = (first.index ?? 0) + first[0].indexOf(first[2])
  if (firstStart > 0) sections.push(structureSection('Overview', text.slice(0, firstStart)))

  matches.forEach((match, index) => {
    const bodyStart = (match.index ?? 0) + match[0].length
    const bodyEnd = index + 1 < matches.length ? matches[index + 1].index ?? text.length : text.length
    const heading = match[2].replace(/\b\w/g, (letter) => letter.toUpperCase())
    if (heading.toLowerCase() !== 'skills required') {
      sections.push(structureSection(heading, text.slice(bodyStart, bodyEnd)))
    }
  })

  return sections.filter((section) => section.paragraphs.length > 0 || section.bullets.length > 0)
}
