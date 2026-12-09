import type { UserRole } from '@/lib/server/auth'
import { DEFAULT_ROLE_PERMISSIONS, PERMISSIONS, permissionAppliesToRole, type PermKey } from '@/lib/role-permissions'
import { ApiError } from '@/lib/server/http'
import { getPool, sql } from '@/lib/server/db'

export type PermissionKey = PermKey

export async function hasPermission(role: UserRole, permission: PermissionKey) {
  if (!permissionAppliesToRole(permission, role)) return false
  if (role === 'admin') return true
  const result = await (await getPool()).request()
    .input('roleName', sql.VarChar(20), role)
    .input('permissionKey', sql.VarChar(30), permission)
    .query<{ is_enabled: boolean }>(`
      SELECT is_enabled
      FROM role_permissions
      WHERE role_name = @roleName AND permission_key = @permissionKey
    `)
  return result.recordset[0]?.is_enabled ?? DEFAULT_ROLE_PERMISSIONS[role][permission]
}

export async function requirePermission(role: UserRole, permission: PermissionKey) {
  if (!(await hasPermission(role, permission))) {
    const label = PERMISSIONS.find((item) => item.key === permission)?.label.toLowerCase() ?? permission
    throw new ApiError(`Your role does not have permission to ${label}.`, 403)
  }
}
