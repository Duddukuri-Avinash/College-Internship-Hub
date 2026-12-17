import { z } from 'zod'

import {
  detectHackathonImageMimeType,
  MAX_HACKATHON_IMAGE_SIZE_BYTES,
} from './hackathon-image'
import { localDateInputValue } from './local-date-input'

export const MAX_STUDENT_EVENT_POSTER_SIZE_BYTES = MAX_HACKATHON_IMAGE_SIZE_BYTES

export type StudentEventPostKind = 'contest' | 'event'

export function areStudentEventBranchesAllowed(branchCodes: string[], allowedBranchCodes: string[]) {
  const allowed = new Set(allowedBranchCodes)
  return branchCodes.every((code) => allowed.has(code))
}

export function normalizeRegistrationUrl(value: string | null | undefined): string | null {
  if (!value?.trim()) return null
  try {
    const url = new URL(value.trim())
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null
    return url.href.length <= 2048 ? url.href : null
  } catch {
    return null
  }
}

export function isEventExpired(value: string | null | undefined, now = new Date()): boolean {
  if (!value) return false
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value)
  const eventDate = new Date(dateOnly ? `${value}T00:00:00` : value)
  if (Number.isNaN(eventDate.getTime())) return false
  if (!dateOnly) return eventDate.getTime() <= now.getTime()

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return eventDate.getTime() < today.getTime()
}

function validDateParts(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return `${year.toString().padStart(4, '0')}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`
}

export function extractEventDateFromPosterText(text: string): string | null {
  const candidates = new Set<string>()
  const add = (year: string, month: string, day: string) => {
    const date = validDateParts(Number(year), Number(month), Number(day))
    if (date) candidates.add(date)
  }

  for (const match of text.matchAll(/\b(20\d{2})[./-](\d{1,2})[./-](\d{1,2})\b/g)) {
    add(match[1], match[2], match[3])
  }
  for (const match of text.matchAll(/\b(\d{1,2})[./-](\d{1,2})[./-](20\d{2})\b/g)) {
    add(match[3], match[2], match[1])
  }

  const months: Record<string, number> = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
    may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9,
    september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
  }
  for (const match of text.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})[,]?\s+(20\d{2})\b/gi)) {
    const month = months[match[2].toLowerCase()]
    if (month) add(match[3], String(month), match[1])
  }
  for (const match of text.matchAll(/\b([a-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?[,]?\s+(20\d{2})\b/gi)) {
    const month = months[match[1].toLowerCase()]
    if (month) add(match[3], String(month), match[2])
  }

  return candidates.size === 1 ? [...candidates][0] : null
}

export const studentEventPostSchema = z.object({
  type: z.enum(['contest', 'event']),
  title: z.string().trim().min(1).max(180),
  eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
    const [year, month, day] = value.split('-').map(Number)
    return validDateParts(year, month, day) !== null
  }, 'Enter a valid event date.')
    .refine((value) => value >= localDateInputValue(), 'Event date cannot be in the past.'),
  rounds: z.string().trim().max(2000).optional().default(''),
  prizes: z.string().trim().max(1000).optional().default(''),
  venue: z.string().trim().max(250).optional().default(''),
  teamSize: z.string().trim().max(100).optional().default(''),
  organizerName: z.string().trim().max(180).optional().default(''),
  branchCodes: z.array(z.string().trim().min(1).max(20)).min(1).max(100)
    .refine((codes) => new Set(codes).size === codes.length),
  otherCollegesCanParticipate: z.boolean(),
  registrationUrl: z.string().trim().max(2048).nullable().optional()
    .refine((value) => value === undefined || value === null || normalizeRegistrationUrl(value) !== null),
})

export const studentEventAttendanceSchema = z.object({
  studentIds: z.array(z.number().int().positive()).max(5000)
    .refine((ids) => new Set(ids).size === ids.length, 'Student IDs must be unique.'),
})

export const studentAttendanceLookupSchema = z.object({
  rollNumbers: z.array(z.string().trim().min(1).max(30)).min(1).max(5000)
    .refine((rollNumbers) => new Set(rollNumbers.map((value) => value.toUpperCase())).size === rollNumbers.length,
      'Roll numbers must be unique.'),
})

export const detectStudentEventPosterMimeType = detectHackathonImageMimeType
