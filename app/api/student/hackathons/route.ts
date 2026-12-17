import { NextResponse, type NextRequest } from 'next/server'

import { authenticate } from '@/lib/server/auth'
import { getPool } from '@/lib/server/db'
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
        SELECT ${hackathonSelectColumns},
               (SELECT COUNT(*) FROM hackathon_attendance a WHERE a.hackathon_id = h.id) AS attended_count
        FROM hackathons h
        WHERE h.publication_status = 'Published'
          AND h.event_date >= DATEADD(day, -10, CONVERT(date, GETUTCDATE()))
        ORDER BY h.event_date, h.registration_deadline, h.id DESC
      `)
    return NextResponse.json({ hackathons: result.recordset.map(toHackathon) })
  } catch (error) {
    return apiErrorResponse(error, 'Student hackathons request failed')
  }
}
