import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'

import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse, readJson } from '@/lib/server/http'
import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSIONS,
  permissionAppliesToRole,
  type PermKey,
  type RoleId,
} from '@/lib/role-permissions'

const permissionKeys = PERMISSIONS.map((permission): PermKey => permission.key)
const permissionSchema = z.object({
  verify: z.boolean(),
  post: z.boolean(),
  announce: z.boolean(),
  export: z.boolean(),
  post_events: z.boolean(),
})
const updateSchema = z.object({
  roles: z.array(z.object({
    id: z.enum(['faculty', 'student']),
    perms: permissionSchema,
  })).length(2).refine(
    (roles) => new Set(roles.map((role) => role.id)).size === roles.length,
    'Each editable role must appear exactly once.',
  ).superRefine((roles, context) => {
    for (const role of roles) {
      for (const permission of PERMISSIONS) {
        if (!permissionAppliesToRole(permission.key, role.id) && role.perms[permission.key]) {
          context.addIssue({
            code: 'custom',
            message: `${permission.label} is not available for ${role.id}.`,
          })
        }
      }
    }
  }),
})

type UserCountRow = { role: string; user_count: number }
type PermissionRow = { role_name: string; permission_key: string; is_enabled: boolean }

async function requireAdmin(request: NextRequest) {
  const user = await authenticate(request)
  if (user.role !== 'admin') throw new ApiError('Administrator access required.', 403)
}

export async function GET(request: NextRequest) {
  try {
    await requireAdmin(request)
    const pool = await getPool()
    const [usersResult, permissionsResult] = await Promise.all([
      pool.request().query<UserCountRow>(`
        SELECT role, COUNT(*) AS user_count
        FROM users
        WHERE is_active = 1
        GROUP BY role
      `),
      pool.request().query<PermissionRow>(`
        SELECT role_name, permission_key, is_enabled
        FROM role_permissions
      `),
    ])
    const userCounts = new Map(usersResult.recordset.map((row) => [row.role, row.user_count]))
    const savedPermissions = new Map(
      permissionsResult.recordset.map((row) => [`${row.role_name}:${row.permission_key}`, row.is_enabled]),
    )
    const roles = (['admin', 'faculty', 'student'] as const).map((id: RoleId) => ({
      id,
      name: id[0].toUpperCase() + id.slice(1),
      users: Number(userCounts.get(id) ?? 0),
      locked: id === 'admin' || undefined,
      perms: Object.fromEntries(permissionKeys.map((key) => [
        key,
        id === 'admin'
          ? true
          : permissionAppliesToRole(key, id)
            ? savedPermissions.get(`${id}:${key}`) ?? DEFAULT_ROLE_PERMISSIONS[id][key]
            : false,
      ])),
    }))
    return NextResponse.json({ roles })
  } catch (error) {
    return apiErrorResponse(error, 'Admin roles request failed')
  }
}

export async function PUT(request: NextRequest) {
  try {
    await requireAdmin(request)
    const input = updateSchema.parse(await readJson(request))
    const pool = await getPool()
    const transaction = new sql.Transaction(pool)
    await transaction.begin()
    try {
      for (const role of input.roles) {
        for (const permissionKey of permissionKeys) {
          await transaction.request()
            .input('roleName', sql.VarChar(20), role.id)
            .input('permissionKey', sql.VarChar(30), permissionKey)
            .input('isEnabled', sql.Bit, role.perms[permissionKey])
            .query(`
              IF EXISTS (
                SELECT 1 FROM role_permissions
                WHERE role_name = @roleName AND permission_key = @permissionKey
              )
                UPDATE role_permissions
                SET is_enabled = @isEnabled, updated_at = GETUTCDATE()
                WHERE role_name = @roleName AND permission_key = @permissionKey
              ELSE
                INSERT INTO role_permissions (role_name, permission_key, is_enabled, updated_at)
                VALUES (@roleName, @permissionKey, @isEnabled, GETUTCDATE())
            `)
        }
      }
      await transaction.commit()
    } catch (error) {
      await transaction.rollback()
      throw error
    }

    return NextResponse.json({ status: 'saved' })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid role permissions.' }, { status: 400 })
    }
    return apiErrorResponse(error, 'Admin role permissions update failed')
  }
}
