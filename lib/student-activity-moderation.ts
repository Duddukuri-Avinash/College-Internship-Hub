import { z } from 'zod'

export const activityReportReasons = [
  'Inappropriate content',
  'Misleading information',
  'Other',
] as const

export const activityReportSchema = z.object({
  reason: z.enum(activityReportReasons),
  details: z.string().trim().max(1000).default(''),
}).superRefine((report, context) => {
  if (report.reason === 'Other' && report.details.length < 5) {
    context.addIssue({
      code: 'custom',
      path: ['details'],
      message: 'Please describe the issue in at least 5 characters.',
    })
  }
})

export const moderationDecisionSchema = z.object({
  decision: z.enum(['Dismissed', 'Removed']),
  note: z.string().trim().min(5).max(1000),
})

export type ActivityReportReason = (typeof activityReportReasons)[number]
export type ModerationReportReason = ActivityReportReason | 'Spam'
export type ModerationDecision = z.infer<typeof moderationDecisionSchema>['decision']
export type ModerationContentType = 'activity' | 'event'
export type ModerationPostDetails = {
  activityName: string | null
  category: 'sports' | 'cultural' | null
  registrationUrl: string | null
  postType: 'scheduled' | 'casual' | null
  startsAt: string | null
  venue: string | null
  branchCodes: string[]
  otherCollegesCanParticipate: boolean
}
export type ModerationReport = {
  id: string
  postId: string
  title: string
  contentType: ModerationContentType
  subtitle: string
  description: string
  posterUrl: string | null
  activityName: string | null
  category: 'sports' | 'cultural' | null
  registrationUrl: string | null
  postType: 'scheduled' | 'casual' | null
  startsAt: string | null
  venue: string | null
  branchCodes: string[]
  otherCollegesCanParticipate: boolean
  author: string
  reporter: string
  reason: ModerationReportReason
  details: string
  status: 'Pending' | 'Resolved'
  decision: ModerationDecision | null
  note: string | null
  reportedAt: string
  reviewedAt: string | null
}
export type ModerationPost = {
  id: string
  postId: string
  contentType: ModerationContentType
  title: string
  subtitle: string
  description: string
  author: string
  createdAt: string
  reportCount: number
  activityName: string | null
  category: 'sports' | 'cultural' | null
  postType: 'scheduled' | 'casual' | null
  startsAt: string | null
  venue: string | null
  branchCodes: string[]
  otherCollegesCanParticipate: boolean
  registrationUrl: ModerationPostDetails['registrationUrl']
  posterUrl: string | null
  hidden: boolean
}
