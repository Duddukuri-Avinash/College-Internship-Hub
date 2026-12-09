import { NextResponse, type NextRequest } from 'next/server'

import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { hackathonSelectColumns, toHackathon, type HackathonRow } from '@/lib/server/hackathons'
import { ApiError, apiErrorResponse } from '@/lib/server/http'

export async function GET(request: NextRequest) {
  try {
    const user = await authenticate(request)
    if (user.role !== 'student' || user.student_id === null) {
      throw new ApiError('Student access required.', 403)
    }

    const result = await (await getPool()).request()
      .query<HackathonRow>(`
        SELECT ${hackathonSelectColumns}
        FROM hackathons
        WHERE publication_status = 'Published'
          AND event_date >= CONVERT(date, GETDATE())
        ORDER BY event_date, registration_deadline, id DESC
      `)
    return NextResponse.json({ hackathons: result.recordset.map(toHackathon) })
  } catch (error) {
    return apiErrorResponse(error, 'Student hackathons request failed')
  }
}
