import type { Hackathon, HackathonStatus } from '@/lib/hackathons'

export type HackathonRow = {
  id: number
  has_background_image: boolean
  title: string
  organizer: string
  description: string
  event_date: string
  registration_deadline: string
  venue: string
  audience: string
  cash_prize: number | null
  grant_details: string
  support_details: string
  max_team_size: number | null
  registration_fee: number | null
  expo_fee: number | null
  registration_url: string
  problem_statements_url: string
  event_website_url: string
  contact_phone: string
  contact_email: string
  call_to_action: string
  publication_status: string
  created_at: Date
  attended_count?: number
}

export const hackathonSelectColumns = `
  id, CASE WHEN background_image IS NULL THEN CAST(0 AS bit) ELSE CAST(1 AS bit) END AS has_background_image,
  title, organizer, description,
  CONVERT(varchar(10), event_date, 23) AS event_date,
  CONVERT(varchar(10), registration_deadline, 23) AS registration_deadline,
  venue, audience, cash_prize, grant_details, support_details,
  max_team_size, registration_fee, expo_fee, registration_url,
  problem_statements_url, event_website_url, contact_phone, contact_email,
  call_to_action, publication_status, created_at
`

export function toHackathon(row: HackathonRow): Hackathon {
  if (!['Draft', 'Published', 'Closed'].includes(row.publication_status)) {
    throw new Error(`Hackathon ${row.id} has an invalid publication status.`)
  }
  return {
    id: String(row.id),
    backgroundImageUrl: row.has_background_image ? `/api/hackathons/${row.id}/image` : null,
    title: row.title,
    organizer: row.organizer,
    description: row.description,
    eventDate: row.event_date,
    registrationDeadline: row.registration_deadline,
    venue: row.venue,
    audience: row.audience,
    cashPrize: row.cash_prize,
    grantDetails: row.grant_details,
    supportDetails: row.support_details,
    maxTeamSize: row.max_team_size,
    registrationFee: row.registration_fee,
    expoFee: row.expo_fee,
    registrationUrl: row.registration_url,
    problemStatementsUrl: row.problem_statements_url,
    eventWebsiteUrl: row.event_website_url,
    contactPhone: row.contact_phone,
    contactEmail: row.contact_email,
    callToAction: row.call_to_action,
    status: row.publication_status as HackathonStatus,
    createdAt: row.created_at.toISOString(),
    attendedCount: row.attended_count ?? 0,
  }
}
