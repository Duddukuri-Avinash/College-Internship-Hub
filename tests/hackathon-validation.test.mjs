import assert from 'node:assert/strict'
import test from 'node:test'

import { hackathonSchema } from '../lib/hackathon-validation.ts'
import { detectHackathonImageMimeType } from '../lib/hackathon-image.ts'

function dayFromNow(offset) {
  const date = new Date()
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}

function validHackathon(overrides = {}) {
  return {
    title: '🌾 National Agritech Hackathon 2.0 – 2026',
    organizer: 'RVR & JCCE STP Foundation (RJ E-NEST)',
    description: 'Students, faculty, innovators, and startups are invited.',
    eventDate: dayFromNow(15),
    registrationDeadline: dayFromNow(4),
    venue: 'R.V.R. & J.C. College of Engineering (A), Guntur',
    audience: 'Students, faculty, innovators, and startups',
    cashPrize: '100000',
    grantDetails: '₹2–10 Lakhs for eligible teams',
    supportDetails: 'Mentorship and incubation support',
    maxTeamSize: '3',
    registrationFee: '708',
    expoFee: '1180',
    registrationUrl: 'https://forms.google.com/register',
    problemStatementsUrl: 'https://docs.google.com/document/d/1',
    eventWebsiteUrl: 'https://example.com/hackathon',
    contactPhone: '+91 9439557487',
    contactEmail: 'contact@example.com',
    callToAction: 'Register your team.',
    status: 'Published',
    ...overrides,
  }
}

test('accepts a published hackathon announcement with the sample event details', () => {
  const result = hackathonSchema.safeParse(validHackathon())
  assert.equal(result.success, true)
})

test('requires a registration link before publishing', () => {
  const result = hackathonSchema.safeParse(validHackathon({ registrationUrl: '' }))
  assert.equal(result.success, false)
  assert.ok(result.error.issues.some((issue) => issue.path[0] === 'registrationUrl'))
})

test('registration must close on or before the event date', () => {
  const result = hackathonSchema.safeParse(validHackathon({
    registrationDeadline: dayFromNow(20),
  }))
  assert.equal(result.success, false)
  assert.ok(result.error.issues.some((issue) => issue.path[0] === 'registrationDeadline'))
})

test('rejects non-http registration URLs', () => {
  const result = hackathonSchema.safeParse(validHackathon({
    registrationUrl: 'javascript:alert(1)',
  }))
  assert.equal(result.success, false)
  assert.ok(result.error.issues.some((issue) => issue.path[0] === 'registrationUrl'))
})

test('detects supported Hackathon image formats from their signatures', () => {
  assert.equal(
    detectHackathonImageMimeType(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    'image/png',
  )
  assert.equal(detectHackathonImageMimeType(Uint8Array.from([0xff, 0xd8, 0xff])), 'image/jpeg')
  assert.equal(
    detectHackathonImageMimeType(Uint8Array.from([
      0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ])),
    'image/webp',
  )
})

test('rejects unsupported Hackathon image signatures', () => {
  assert.equal(detectHackathonImageMimeType(Uint8Array.from([0x3c, 0x73, 0x76, 0x67])), null)
})
