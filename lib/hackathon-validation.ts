import { z } from 'zod'

const httpUrl = (value: string) => {
  if (!value) return true
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol)
  } catch {
    return false
  }
}

const optionalAmount = z.string()
  .trim()
  .max(10)
  .regex(/^\d*$/, 'Enter an amount using digits only.')
  .default('')
  .refine((value) => !value || Number(value) <= 2_147_483_647, 'Amount is too large.')

const optionalTeamSize = z.string()
  .trim()
  .max(4)
  .regex(/^\d*$/, 'Enter the team size using digits only.')
  .default('')
  .refine((value) => !value || (Number(value) >= 1 && Number(value) <= 1000), 'Team size must be between 1 and 1000.')

export const hackathonSchema = z.object({
  title: z.string().trim().min(1).max(200),
  organizer: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(10_000),
  eventDate: z.string().date(),
  registrationDeadline: z.string().date(),
  venue: z.string().trim().min(1).max(300),
  audience: z.string().trim().max(2000).default(''),
  cashPrize: optionalAmount,
  grantDetails: z.string().trim().max(500).default(''),
  supportDetails: z.string().trim().max(1000).default(''),
  maxTeamSize: optionalTeamSize,
  registrationFee: optionalAmount,
  expoFee: optionalAmount,
  registrationUrl: z.string().trim().max(1000).refine(httpUrl, 'Enter a valid registration URL.').default(''),
  problemStatementsUrl: z.string().trim().max(1000).refine(httpUrl, 'Enter a valid problem statements URL.').default(''),
  eventWebsiteUrl: z.string().trim().max(1000).refine(httpUrl, 'Enter a valid event website URL.').default(''),
  contactPhone: z.string().trim().max(40).default(''),
  contactEmail: z.string().trim().max(254).default('').refine(
    (value) => !value || z.email().safeParse(value).success,
    'Enter a valid contact email.',
  ),
  callToAction: z.string().trim().max(500).default(''),
  status: z.enum(['Draft', 'Published', 'Closed']),
}).superRefine((input, context) => {
  if (input.status === 'Published' && input.eventDate < new Date().toISOString().slice(0, 10)) {
    context.addIssue({
      code: 'custom',
      path: ['eventDate'],
      message: 'A past event cannot be published.',
    })
  }
  if (input.registrationDeadline > input.eventDate) {
    context.addIssue({
      code: 'custom',
      path: ['registrationDeadline'],
      message: 'Registration must close on or before the event date.',
    })
  }
  if (input.status === 'Published' && !input.registrationUrl) {
    context.addIssue({
      code: 'custom',
      path: ['registrationUrl'],
      message: 'Add a registration link before publishing.',
    })
  }
})

export type HackathonInput = z.infer<typeof hackathonSchema>
