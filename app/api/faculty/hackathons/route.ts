import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'

import {
  detectHackathonImageMimeType,
  MAX_HACKATHON_IMAGE_SIZE_BYTES,
} from '@/lib/hackathon-image'
import { hackathonSchema, type HackathonInput } from '@/lib/hackathon-validation'
import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { hackathonSelectColumns, toHackathon, type HackathonRow } from '@/lib/server/hackathons'
import { ApiError, apiErrorResponse, readJson } from '@/lib/server/http'
import { requirePermission } from '@/lib/server/permissions'

type HackathonImageUpload = {
  data: Buffer
}

async function readHackathonPayload(request: NextRequest): Promise<{
  body: unknown
  image: HackathonImageUpload | null
}> {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('multipart/form-data')) {
    return { body: await readJson(request), image: null }
  }

  const formData = await request.formData()
  const rawHackathon = formData.get('hackathon')
  if (typeof rawHackathon !== 'string') {
    throw new ApiError('Hackathon details are required.', 400)
  }

  let body: unknown
  try {
    body = JSON.parse(rawHackathon)
  } catch {
    throw new ApiError('Hackathon details are invalid.', 400)
  }

  const imageFile = formData.get('backgroundImage')
  if (imageFile === null) return { body, image: null }
  if (!(imageFile instanceof File)) {
    throw new ApiError('Choose a valid background image.', 422)
  }
  if (imageFile.size > MAX_HACKATHON_IMAGE_SIZE_BYTES) {
    throw new ApiError('The background image must be 5 MB or smaller.', 413)
  }

  const data = Buffer.from(await imageFile.arrayBuffer())
  if (!detectHackathonImageMimeType(data)) {
    throw new ApiError('Upload a valid PNG, JPEG, or WebP image.', 422)
  }
  return { body, image: { data } }
}

async function requireFaculty(request: NextRequest) {
  const user = await authenticate(request)
  if (user.role !== 'faculty' || user.faculty_id === null || !user.faculty_verified) {
    throw new ApiError('Verified faculty access required.', 403)
  }
  await requirePermission(user.role, 'post')
  return user.faculty_id
}

async function saveHackathon(
  facultyId: number,
  input: HackathonInput,
  id?: number,
  image?: HackathonImageUpload | null,
) {
  const pool = await getPool()
  const request = pool.request()
    .input('facultyId', sql.Int, facultyId)
    .input('title', sql.NVarChar(200), input.title)
    .input('organizer', sql.NVarChar(200), input.organizer)
    .input('description', sql.NVarChar(sql.MAX), input.description)
    .input('eventDate', sql.Date, input.eventDate)
    .input('registrationDeadline', sql.Date, input.registrationDeadline)
    .input('venue', sql.NVarChar(300), input.venue)
    .input('backgroundImage', sql.VarBinary(sql.MAX), image?.data ?? null)
    .input('audience', sql.NVarChar(sql.MAX), input.audience)
    .input('cashPrize', sql.Int, input.cashPrize ? Number(input.cashPrize) : null)
    .input('grantDetails', sql.NVarChar(500), input.grantDetails)
    .input('supportDetails', sql.NVarChar(1000), input.supportDetails)
    .input('maxTeamSize', sql.Int, input.maxTeamSize ? Number(input.maxTeamSize) : null)
    .input('registrationFee', sql.Int, input.registrationFee ? Number(input.registrationFee) : null)
    .input('expoFee', sql.Int, input.expoFee ? Number(input.expoFee) : null)
    .input('registrationUrl', sql.NVarChar(1000), input.registrationUrl)
    .input('problemStatementsUrl', sql.NVarChar(1000), input.problemStatementsUrl)
    .input('eventWebsiteUrl', sql.NVarChar(1000), input.eventWebsiteUrl)
    .input('contactPhone', sql.NVarChar(40), input.contactPhone)
    .input('contactEmail', sql.NVarChar(254), input.contactEmail)
    .input('callToAction', sql.NVarChar(500), input.callToAction)
    .input('status', sql.VarChar(20), input.status)

  if (id === undefined) {
    const result = await request.query<{ id: number }>(`
      INSERT INTO hackathons (
        created_by_faculty_id, title, organizer, description, event_date, registration_deadline,
        venue, background_image, audience, cash_prize, grant_details, support_details, max_team_size,
        registration_fee, expo_fee, registration_url, problem_statements_url, event_website_url,
        contact_phone, contact_email, call_to_action, publication_status, created_at, updated_at
      )
      OUTPUT INSERTED.id
      VALUES (
        @facultyId, @title, @organizer, @description, @eventDate, @registrationDeadline,
        @venue, @backgroundImage, @audience, @cashPrize, @grantDetails, @supportDetails, @maxTeamSize,
        @registrationFee, @expoFee, @registrationUrl, @problemStatementsUrl, @eventWebsiteUrl,
        @contactPhone, @contactEmail, @callToAction, @status, GETUTCDATE(), GETUTCDATE()
      )
    `)
    const createdId = result.recordset[0]?.id
    if (!createdId) throw new Error('The hackathon was not saved.')
    return createdId
  }

  const result = await request
    .input('id', sql.Int, id)
    .query<{ id: number }>(`
      UPDATE hackathons
      SET title = @title, organizer = @organizer, description = @description,
          event_date = @eventDate, registration_deadline = @registrationDeadline,
          venue = @venue, background_image = COALESCE(@backgroundImage, background_image),
          audience = @audience, cash_prize = @cashPrize,
          grant_details = @grantDetails, support_details = @supportDetails,
          max_team_size = @maxTeamSize, registration_fee = @registrationFee, expo_fee = @expoFee,
          registration_url = @registrationUrl, problem_statements_url = @problemStatementsUrl,
          event_website_url = @eventWebsiteUrl, contact_phone = @contactPhone,
          contact_email = @contactEmail, call_to_action = @callToAction,
          publication_status = @status, updated_at = GETUTCDATE()
      OUTPUT INSERTED.id
      WHERE id = @id AND created_by_faculty_id = @facultyId
    `)
  if (!result.recordset[0]) throw new ApiError('Hackathon not found.', 404)
  return id
}

async function fetchOwnedHackathon(facultyId: number, id: number) {
  const row = await (await getPool()).request()
    .input('id', sql.Int, id)
    .input('facultyId', sql.Int, facultyId)
    .query<HackathonRow>(`
      SELECT ${hackathonSelectColumns}
      FROM hackathons
      WHERE id = @id AND created_by_faculty_id = @facultyId
    `)
  if (!row.recordset[0]) throw new ApiError('Hackathon not found.', 404)
  return toHackathon(row.recordset[0])
}

export async function GET(request: NextRequest) {
  try {
    const facultyId = await requireFaculty(request)
    const result = await (await getPool()).request()
      .input('facultyId', sql.Int, facultyId)
      .query<HackathonRow>(`
        SELECT ${hackathonSelectColumns},
               (SELECT COUNT(*) FROM hackathon_attendance a WHERE a.hackathon_id = h.id)
               + (SELECT COUNT(*) FROM hackathon_external_attendance ea WHERE ea.hackathon_id = h.id) AS attended_count
        FROM hackathons h
        WHERE h.created_by_faculty_id = @facultyId
        ORDER BY h.event_date, h.id DESC
      `)
    return NextResponse.json({ hackathons: result.recordset.map(toHackathon) })
  } catch (error) {
    return apiErrorResponse(error, 'Faculty hackathons request failed')
  }
}

export async function POST(request: NextRequest) {
  try {
    const facultyId = await requireFaculty(request)
    const payload = await readHackathonPayload(request)
    const input = hackathonSchema.parse(payload.body)
    const id = await saveHackathon(facultyId, input, undefined, payload.image)
    return NextResponse.json({ hackathon: await fetchOwnedHackathon(facultyId, id) }, { status: 201 })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Check the hackathon details and try again.' }, { status: 422 })
    }
    return apiErrorResponse(error, 'Faculty hackathon creation failed')
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const facultyId = await requireFaculty(request)
    const payload = await readHackathonPayload(request)
    const { id: rawId } = z.object({
      id: z.string().regex(/^[1-9]\d*$/, 'Invalid hackathon id.'),
    }).parse(payload.body)
    const input = hackathonSchema.parse(payload.body)
    const id = Number(rawId)
    if (!Number.isSafeInteger(id)) throw new ApiError('Hackathon not found.', 404)
    await saveHackathon(facultyId, input, id, payload.image)
    return NextResponse.json({ hackathon: await fetchOwnedHackathon(facultyId, id) })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Check the hackathon details and try again.' }, { status: 422 })
    }
    return apiErrorResponse(error, 'Faculty hackathon update failed')
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const facultyId = await requireFaculty(request)
    const rawId = request.nextUrl.searchParams.get('id')
    if (!rawId || !/^[1-9]\d*$/.test(rawId)) {
      throw new ApiError('Hackathon not found.', 404)
    }
    const id = Number(rawId)
    if (!Number.isSafeInteger(id) || id > 2_147_483_647) {
      throw new ApiError('Hackathon not found.', 404)
    }

    const result = await (await getPool()).request()
      .input('id', sql.Int, id)
      .input('facultyId', sql.Int, facultyId)
      .query<{ id: number }>(`
        DELETE FROM hackathons
        OUTPUT DELETED.id
        WHERE id = @id AND created_by_faculty_id = @facultyId
      `)
    if (!result.recordset[0]) throw new ApiError('Hackathon not found.', 404)
    return NextResponse.json({ deleted: true })
  } catch (error) {
    return apiErrorResponse(error, 'Faculty hackathon deletion failed')
  }
}
