import { z } from 'zod'

import {
  detectHackathonImageMimeType,
  MAX_HACKATHON_IMAGE_SIZE_BYTES,
} from './hackathon-image'
import { normalizeRegistrationUrl } from './student-event-posts'

export const MAX_STUDENT_ACTIVITY_POSTER_SIZE_BYTES = MAX_HACKATHON_IMAGE_SIZE_BYTES
export const STUDENT_ACTIVITY_POSTER_WIDTH = 503
export const STUDENT_ACTIVITY_POSTER_HEIGHT = 318

export const STUDENT_ACTIVITY_CATEGORIES = ['sports', 'cultural'] as const
export const STUDENT_ACTIVITY_POST_TYPES = ['scheduled', 'casual'] as const

export const DEFAULT_STUDENT_ACTIVITIES = {
  sports: ['Cricket', 'Kabaddi', 'Tennis', 'Volleyball'],
  cultural: ['Singing', 'Dancing'],
} as const

export const DEFAULT_STUDENT_ACTIVITY_IMAGES: Record<string, string> = {
  'sports:cricket': '/cricket-default.webp',
  'sports:kabaddi': '/kabaddi-default.webp',
  'sports:volleyball': '/volleyball-default.webp',
  'cultural:singing': '/singing-default.webp',
  'cultural:dancing': '/dancing-default.webp',
}

export const studentActivityInterestsSchema = z.object({
  categories: z.array(z.enum(STUDENT_ACTIVITY_CATEGORIES)).max(2).default([]),
  activityNames: z.array(z.string().trim().min(1).max(80)).max(50).default([]),
}).transform(({ categories, activityNames }) => {
  const uniqueActivityNames = new Map<string, string>()
  for (const name of activityNames) {
    if (!uniqueActivityNames.has(name.toLowerCase())) uniqueActivityNames.set(name.toLowerCase(), name)
  }
  return {
    categories: [...new Set(categories)],
    activityNames: [...uniqueActivityNames.values()],
  }
})

export type StudentActivityInterests = z.infer<typeof studentActivityInterestsSchema>

export const studentActivityPostSchema = z.object({
  category: z.enum(STUDENT_ACTIVITY_CATEGORIES),
  activityName: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(180),
  postType: z.enum(STUDENT_ACTIVITY_POST_TYPES),
  description: z.string().trim().min(1).max(2000),
  startsAt: z.string().datetime()
    .refine((value) => new Date(value).getTime() >= Date.now(), 'Activity date and time cannot be in the past.'),
  venue: z.string().trim().min(1).max(250),
  registrationUrl: z.string().trim().max(2048).nullable().optional().default(null)
    .refine((value) => value === null || value === '' || normalizeRegistrationUrl(value) !== null)
    .transform((value) => normalizeRegistrationUrl(value)),
  shareContactPhone: z.boolean().default(false),
  shareContactEmail: z.boolean().default(false),
})

export type StudentActivityCategory = (typeof STUDENT_ACTIVITY_CATEGORIES)[number]
export type StudentActivityPostType = (typeof STUDENT_ACTIVITY_POST_TYPES)[number]
export type StudentContestsEventsTab = 'contest' | StudentActivityCategory
export type StudentActivityPostInput = z.infer<typeof studentActivityPostSchema>

export function detectStudentActivityPosterMimeType(data: Buffer): string | null {
  return detectHackathonImageMimeType(data)
}
