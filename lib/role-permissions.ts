export type RoleId = 'admin' | 'faculty' | 'student'

export const PERMISSIONS = [
  { key: 'verify', label: 'Verify documents', roles: ['faculty'] },
  { key: 'post', label: 'Post opportunities & hackathons', roles: ['faculty'] },
  { key: 'announce', label: 'Send announcements', roles: ['faculty'] },
  { key: 'export', label: 'Export reports', roles: ['faculty'] },
  { key: 'post_events', label: 'Post contests & events', roles: ['student'] },
] as const

export type PermKey = (typeof PERMISSIONS)[number]['key']
export type RoleDef = {
  id: RoleId
  name: string
  users: number
  locked?: boolean
  perms: Record<PermKey, boolean>
}

export const DEFAULT_ROLE_PERMISSIONS: Record<RoleId, Record<PermKey, boolean>> = {
  admin: { verify: true, post: true, announce: true, export: true, post_events: true },
  faculty: { verify: true, post: true, announce: true, export: true, post_events: false },
  student: { verify: false, post: false, announce: false, export: false, post_events: true },
}

export function permissionAppliesToRole(permission: PermKey, role: RoleId) {
  if (role === 'admin') return true
  return PERMISSIONS.find((item) => item.key === permission)?.roles.some((supportedRole) => supportedRole === role) ?? false
}
