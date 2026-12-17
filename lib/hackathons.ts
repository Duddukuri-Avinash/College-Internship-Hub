export type HackathonStatus = 'Draft' | 'Published' | 'Closed'

export type Hackathon = {
  id: string
  backgroundImageUrl: string | null
  title: string
  organizer: string
  description: string
  eventDate: string
  registrationDeadline: string
  venue: string
  audience: string
  cashPrize: number | null
  grantDetails: string
  supportDetails: string
  maxTeamSize: number | null
  registrationFee: number | null
  expoFee: number | null
  registrationUrl: string
  problemStatementsUrl: string
  eventWebsiteUrl: string
  contactPhone: string
  contactEmail: string
  callToAction: string
  status: HackathonStatus
  createdAt: string
  attendedCount: number
}
