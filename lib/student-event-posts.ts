import { z } from 'zod'

import {
  detectHackathonImageMimeType,
  MAX_HACKATHON_IMAGE_SIZE_BYTES,
} from './hackathon-image'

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

export const studentEventPostSchema = z.object({
  type: z.enum(['contest', 'event']),
  title: z.string().trim().min(1).max(180),
  branchCodes: z.array(z.string().trim().min(1).max(20)).min(1).max(100)
    .refine((codes) => new Set(codes).size === codes.length),
  otherCollegesCanParticipate: z.boolean(),
  registrationUrl: z.string().trim().max(2048).nullable().optional()
    .refine((value) => value === undefined || value === null || normalizeRegistrationUrl(value) !== null),
})

export const detectStudentEventPosterMimeType = detectHackathonImageMimeType
