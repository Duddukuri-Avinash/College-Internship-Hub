import { getPool, sql } from '@/lib/server/db'
import { notify } from '@/lib/server/notifications'
import type { StudentActivityCategory } from '@/lib/student-activities'

type ActivityInterestMatch = {
  category: StudentActivityCategory
  activityName: string
}

type ActivityNotificationInput = ActivityInterestMatch & {
  postId: number
  creatorStudentId: number
  title: string
  startsAt: Date
  venue: string
  updated?: boolean
  alsoMatch?: ActivityInterestMatch
}

export async function notifyActivityInterestMatches(input: ActivityNotificationInput) {
  const matches = [input, ...(input.alsoMatch ? [input.alsoMatch] : [])]
  const uniqueMatches = [...new Map(
    matches.map((match) => [`${match.category}:${match.activityName.trim().toLocaleLowerCase()}`, match]),
  ).values()]
  const pool = await getPool()
  const request = pool.request()
    .input('creatorStudentId', sql.Int, input.creatorStudentId)

  const matchClauses = uniqueMatches.map((match, index) => {
    request.input(`category${index}`, sql.VarChar(20), match.category)
    request.input(`activityName${index}`, sql.NVarChar(80), match.activityName.trim())
    return `(
      EXISTS (
        SELECT 1
        FROM OPENJSON(
          CASE WHEN ISJSON(s.activity_interests) = 1 THEN s.activity_interests ELSE N'{}' END,
          '$.categories'
        ) AS selectedCategory
        WHERE LOWER(selectedCategory.value) = LOWER(@category${index})
      )
      OR EXISTS (
        SELECT 1
        FROM OPENJSON(
          CASE WHEN ISJSON(s.activity_interests) = 1 THEN s.activity_interests ELSE N'{}' END,
          '$.activityNames'
        ) AS selectedActivity
        WHERE LOWER(LTRIM(RTRIM(selectedActivity.value))) = LOWER(@activityName${index})
      )
    )`
  })

  const recipients = await request.query<{ user_id: number }>(`
    SELECT DISTINCT s.user_id
    FROM students s
    INNER JOIN users u ON u.id = s.user_id
    WHERE s.id <> @creatorStudentId
      AND u.is_active = 1
      AND (${matchClauses.join(' OR ')})
  `)
  const userIds = recipients.recordset.map(({ user_id }) => user_id)
  if (!userIds.length) return 0

  const date = input.startsAt.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  })
  const title = input.updated ? `Activity updated: ${input.title}` : `New activity: ${input.title}`
  const message = input.updated
    ? `${input.activityName} details changed. It is scheduled for ${date} at ${input.venue}.`
    : `${input.activityName} is scheduled for ${date} at ${input.venue}.`
  let inAppSaved = 0
  for (let offset = 0; offset < userIds.length; offset += 500) {
    const result = await notify({
      userIds: userIds.slice(offset, offset + 500),
      type: input.updated ? 'activity_update' : 'activity_post',
      category: 'announcements',
      title,
      message,
      link: `/student-events?type=${input.category}`,
      metadata: {
        activityPostId: input.postId,
        category: input.category,
        activityName: input.activityName,
        updated: input.updated === true,
      },
      dedupeKey: input.updated ? undefined : `student-activity-post-${input.postId}`,
    })
    inAppSaved += result.inAppSaved
  }
  return inAppSaved
}
