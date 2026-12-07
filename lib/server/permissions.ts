import type { UserRole } from '@/lib/server/auth'
import { ApiError } from '@/lib/server/http'
import { getPool, sql } from '@/lib/server/db'

export type PermissionKey = 'verify' | 'post' | 'announce' | 'export' | 'manage'

const defaults: Record<UserRole, Record<PermissionKey, boolean>> = {
  admin: { verify: true, post: true, announce: true, export: true, manage: true },
  faculty: { verify: true, post: true, announce: true, export: true, manage: false },
  student: { verify: false, post: false, announce: false, export: false, manage: false },
}

export async function requirePermission(role: UserRole, permission: PermissionKey) {
  if (role === 'admin') return
  const result = await (await getPool()).request()
    .input('roleName', sql.VarChar(20), role)
    .input('permissionKey', sql.VarChar(30), permission)
    .query<{ is_enabled: boolean }>(`
      SELECT is_enabled
      FROM role_permissions
      WHERE role_name = @roleName AND permission_key = @permissionKey
    `)
  const allowed = result.recordset[0]?.is_enabled ?? defaults[role][permission]
  if (!allowed) throw new ApiError(`Your role does not have permission to ${permission}.`, 403)
}
