import { z } from 'zod'

import {
  detectHackathonImageMimeType,
  MAX_HACKATHON_IMAGE_SIZE_BYTES,
} from './hackathon-image'

export const MAX_STUDENT_ACTIVITY_POSTER_SIZE_BYTES = MAX_HACKATHON_IMAGE_SIZE_BYTES

export const STUDENT_ACTIVITY_CATEGORIES = ['sports', 'cultural'] as const
export const STUDENT_ACTIVITY_POST_TYPES = ['scheduled', 'casual'] as const

export const DEFAULT_STUDENT_ACTIVITIES = {
  sports: ['Cricket', 'Kabaddi', 'Tennis', 'Volleyball'],
  cultural: ['Singing', 'Dancing'],
} as const

export const studentActivityPostSchema = z.object({
  category: z.enum(STUDENT_ACTIVITY_CATEGORIES),
  activityName: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(180),
  postType: z.enum(STUDENT_ACTIVITY_POST_TYPES),
  description: z.string().trim().min(1).max(2000),
  startsAt: z.string().datetime(),
  venue: z.string().trim().min(1).max(250),
})

export type StudentActivityCategory = (typeof STUDENT_ACTIVITY_CATEGORIES)[number]
export type StudentActivityPostType = (typeof STUDENT_ACTIVITY_POST_TYPES)[number]
export type StudentContestsEventsTab = 'contest' | StudentActivityCategory
export type StudentActivityPostInput = z.infer<typeof studentActivityPostSchema>

export function detectStudentActivityPosterMimeType(data: Buffer): string | null {
  return detectHackathonImageMimeType(data)
}
