'use client'

import { useState } from 'react'
import { AlertTriangle, Pencil, Plus, UserMinus, UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Bar, Modal, Panel, selectClass } from '@/components/shared'
import { Pill } from '@/components/faculty/bits'
import { Field } from '@/components/student/form-bits'
import { Confirm, SearchBox, Table, Tabs } from '@/components/admin/admin-bits'
import { useAdmin } from '@/components/admin/admin-store'
import { SECTIONS, YEARS, type AdminFaculty } from '@/lib/admin-data'
import { branchName } from '@/lib/branches'
import { MultiSelectDropdown } from '@/components/shared/multi-select-dropdown'
import { parseFacultyGroup } from '@/lib/faculty-groups'

const TABS = ['Directory', 'Workload'] as const
const total = (f: AdminFaculty) => f.pending.verifications + f.pending.requests + f.pending.reviews

function groupSelectionsFor(groups: string[], branch: string) {
  const parsed = groups.flatMap((group) => {
    const assignment = parseFacultyGroup(group)
    return assignment?.branch === branch ? [assignment] : []
  })
  return {
    years: [...new Set(parsed.map((group) => group.year))].sort((a, b) => a - b),
    sections: [...new Set(parsed.map((group) => group.section))].sort((a, b) => a.localeCompare(b)),
  }
}

export function FacultyManagement() {
  const { faculty, setFaculty, log } = useAdmin()
  const [tab, setTab] = useState<(typeof TABS)[number]>('Directory')
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<AdminFaculty | 'new' | null>(null)
  const [deactivating, setDeactivating] = useState<AdminFaculty | null>(null)

  const list = faculty.filter((f) => !q.trim() || `${f.name} ${f.empId} ${f.dept}`.toLowerCase().includes(q.trim().toLowerCase()))

  async function reactivate(f: AdminFaculty) {
    try {
      const response = await fetch(`/api/admin/faculty/${encodeURIComponent(f.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'Active' }),
      })
      const result: { error?: string } = await response.json()
      if (!response.ok) throw new Error(result.error || `Could not reactivate faculty (HTTP ${response.status}).`)
      setFaculty((l) => l.map((x) => (x.id === f.id ? { ...x, status: 'Active' } : x)))
      log('Reactivated faculty', 'User management', f.empId, { status: 'Inactive' }, { status: 'Active' })
      toast.success(`${f.name} reactivated`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not reactivate faculty.')
    }
  }

  return (
    <>
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Faculty views" counts={{ Workload: faculty.filter((f) => f.status === 'Inactive' && total(f) > 0).length || undefined }} />
      {tab === 'Directory' ? (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <SearchBox value={q} onChange={setQ} placeholder="Search by name, ID or department" label="Search faculty" />
            <Button disabled title="Faculty accounts must be created through the registration and approval workflow"><Plus /> Add faculty</Button>
          </div>
          <Table
            empty={{ icon: <UserPlus />, title: 'No faculty found', description: 'Try a different search.' }}
            head={['Name', 'Department', 'Roles', 'Assigned groups', 'Verified this month', 'Avg. turnaround', 'Status', <span key="a" className="sr-only">Actions</span>]}
            rows={list.map((f) => [
              <span key="n" className="flex flex-col"><span className="font-medium">{f.name}</span><span className="text-xs text-muted-foreground">{f.designation} · {f.empId}</span></span>,
              f.dept,
              <div key="r" className="flex flex-wrap gap-1">{f.roles.map((r) => <Pill key={r} tone="primary">{r}</Pill>)}</div>,
              <span key="g" className="text-xs text-muted-foreground">{f.groups.length ? f.groups.join(', ') : 'None assigned'}</span>,
              <span key="v" className="tabular-nums">{f.verified}</span>,
              <span key="t" className="tabular-nums">{f.turnaround ? `${f.turnaround} days` : '—'}</span>,
              <Pill key="s" tone={f.status === 'Active' ? 'success' : 'neutral'}>{f.status}</Pill>,
              <div key="x" className="flex justify-end gap-1">
                <Button size="icon" variant="ghost" aria-label={`Edit ${f.name}`} onClick={() => setEditing(f)}><Pencil /></Button>
                {f.status === 'Active' ? (
                  <Button size="icon" variant="ghost" aria-label={`Deactivate ${f.name}`} className="text-destructive hover:text-destructive" onClick={() => setDeactivating(f)}><UserMinus /></Button>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => reactivate(f)}>Reactivate</Button>
                )}
              </div>,
            ])}
          />
        </>
      ) : (
        <Workload />
      )}

      <FacultyForm key={editing === 'new' ? 'new' : editing?.id ?? 'none'} open={!!editing} member={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />

      <Confirm
        open={!!deactivating}
        onClose={() => setDeactivating(null)}
        title={`Deactivate ${deactivating?.name}?`}
        description="They will lose access immediately. Their verification history is kept."
        confirmLabel="Deactivate"
        onConfirm={async () => {
          if (!deactivating) return
          const f = deactivating
          try {
            const response = await fetch(`/api/admin/faculty/${encodeURIComponent(f.id)}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ status: 'Inactive' }),
            })
            const result: { error?: string } = await response.json()
            if (!response.ok) throw new Error(result.error || `Could not deactivate faculty (HTTP ${response.status}).`)
            setFaculty((l) => l.map((x) => (x.id === f.id ? { ...x, status: 'Inactive' } : x)))
            setDeactivating(null)
            if (total(f) > 0) toast.warning(`${f.name} deactivated; ${total(f)} pending items remain in their current queues.`)
            else toast.success(`${f.name} deactivated`)
          } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Could not deactivate faculty.')
          }
        }}
      >
        {deactivating && total(deactivating) > 0 && (
          <p className="flex gap-2 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning-foreground" aria-hidden="true" />
            {total(deactivating)} pending items will need to be reassigned. You will be asked who should take them next.
          </p>
        )}
      </Confirm>

    </>
  )
}

function Workload() {
  const { faculty, unassignedVerificationCount } = useAdmin()
  const max = Math.max(1, ...faculty.map(total))
  const sorted = [...faculty].sort((a, b) => total(b) - total(a))
  return (
    <div className="flex flex-col gap-4">
      <Panel title="Pending document reviews">
        <p className="text-sm font-medium">{unassignedVerificationCount} documents are awaiting review.</p>
        <p className="mt-1 text-xs text-muted-foreground">
          These submissions are not assigned to a specific faculty member, so they are shown separately from individual workloads.
        </p>
      </Panel>
      <Panel title="Assigned pending items per faculty">
        <ul className="flex flex-col gap-4">
          {sorted.map((f) => (
            <li key={f.id} className="grid gap-2 sm:grid-cols-[220px_1fr_auto] sm:items-center">
              <div>
                <p className="flex items-center gap-2 text-sm font-medium">{f.name}{f.status === 'Inactive' && <Pill>Inactive</Pill>}</p>
                <p className="text-xs text-muted-foreground">{f.pending.verifications} verifications · {f.pending.requests} requests · {f.pending.reviews} reviews</p>
              </div>
              <div className="flex items-center gap-3">
                <Bar value={(total(f) / max) * 100} tone={f.status === 'Inactive' && total(f) ? 'warning' : total(f) >= 10 ? 'warning' : 'primary'} />
                <span className="w-8 text-right text-sm tabular-nums">{total(f)}</span>
              </div>
              <div className="sm:w-36 sm:text-right">
                {total(f) > 0 && (
                  <Button size="sm" variant="ghost" disabled title="Task reassignment is unavailable until queue ownership is persisted.">
                    Reassignment unavailable
                  </Button>
                )}
              </div>
            </li>
          ))}
          {sorted.length === 0 && <li className="text-sm text-muted-foreground">No faculty records available.</li>}
        </ul>
      </Panel>
    </div>
  )
}

function FacultyForm({ open, member, onClose }: { open: boolean; member: AdminFaculty | null; onClose: () => void }) {
  const { faculty, setFaculty, sections, students, branches, log } = useAdmin()
  const [f, setF] = useState({ name: member?.name ?? '', empId: member?.empId ?? '', dept: member?.dept ?? 'CSE', designation: member?.designation ?? 'Assistant Professor', email: member?.email ?? '' })
  const [groups, setGroups] = useState<string[]>(member?.groups ?? [])
  const initialGroupBranch = member?.dept ?? 'CSE'
  const [groupBranch, setGroupBranch] = useState(initialGroupBranch)
  const initialGroupSelections = groupSelectionsFor(member?.groups ?? [], initialGroupBranch)
  const [groupYears, setGroupYears] = useState<number[]>(initialGroupSelections.years)
  const [groupSections, setGroupSections] = useState<string[]>(initialGroupSelections.sections)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const configuredSections = sections
    .filter((section) => section.branch === groupBranch && !section.archived)
    .map((section) => section.name.toUpperCase())
  const studentSections = students.flatMap((student) => {
    const section = student.section.trim().toUpperCase()
    if (
      student.branch !== groupBranch
      || !Number.isInteger(student.year)
      || student.year < 1
      || student.year > 4
      || !section
      || section.toLowerCase() === 'unassigned'
    ) return []
    return [section]
  })
  const assignedSections = groupSelectionsFor(groups, groupBranch).sections
  const sectionNames = [...new Set([...SECTIONS, ...configuredSections, ...studentSections, ...assignedSections])]
    .sort((a, b) => a.localeCompare(b))
  const branchOptions = branches.filter((branch) => !branch.archived || branch.code === f.dept || branch.code === groupBranch)
  const branchLabel = (code: string) => branches.find((branch) => branch.code === code)?.name ?? branchName(code)

  function changeGroupBranch(branch: string) {
    const selections = groupSelectionsFor(groups, branch)
    setGroupBranch(branch)
    setGroupYears(selections.years)
    setGroupSections(selections.sections)
  }

  function updateGroupAssignments(years: number[], sections: string[]) {
    setGroupYears(years)
    setGroupSections(sections)
    const prefix = `${groupBranch} · `
    const assignments = years.flatMap((year) =>
      sections.map((section) => `${groupBranch} · Year ${year} · ${section}`),
    )
    setGroups((current) => [
      ...current.filter((group) => !group.startsWith(prefix)),
      ...assignments,
    ])
  }

  async function save() {
    const e: Record<string, string> = {}
    if (f.name.trim().length < 3) e.name = 'Enter the full name.'
    if (!/^RVR\d{4}$/.test(f.empId.trim().toUpperCase())) e.empId = 'Format: RVR1234.'
    else if (faculty.some((x) => x.empId === f.empId.trim().toUpperCase() && x.id !== member?.id)) e.empId = 'Employee ID already exists.'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = 'Enter a valid personal email address.'
    setErrors(e)
    if (Object.keys(e).length) return
    if (!member) return
    const data = { ...f, name: f.name.trim(), empId: f.empId.trim().toUpperCase(), email: f.email.trim().toLowerCase(), roles: member.roles, groups }
    if (member) {
      if (/^\d+$/.test(member.id)) {
        const parsedGroups = groups.map(parseFacultyGroup)
        if (parsedGroups.some((group) => group === null)) {
          toast.error('One or more assigned groups are invalid. Review the branch, year, and section selections.')
          return
        }
        const assignments = parsedGroups.filter((group) => group !== null)
        setSaving(true)
        try {
          const profileResponse = await fetch(`/api/admin/faculty/${encodeURIComponent(member.id)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: data.name,
              email: data.email,
              department: data.dept,
              designation: data.designation,
              groups: assignments,
            }),
          })
          const profileResult: { error?: string } = await profileResponse.json()
          if (!profileResponse.ok) throw new Error(profileResult.error || `Could not save faculty details (HTTP ${profileResponse.status}).`)
        } catch (error) {
          toast.error(error instanceof Error ? error.message : 'Could not save faculty group assignments.')
          return
        } finally {
          setSaving(false)
        }
      }
      setFaculty((l) => l.map((x) => (x.id === member.id ? { ...x, ...data } : x)))
      log('Edited faculty', 'User management', data.empId, { groups: member.groups.join(', ') || 'None' }, { groups: groups.join(', ') || 'None' })
      toast.success('Faculty updated')
    }
    onClose()
  }

  return (
    <Modal open={open} onClose={onClose} size="lg" title={member ? `Edit ${member.name}` : 'Add faculty'} footer={<><Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button><Button onClick={save} disabled={!member || saving}>{saving ? 'Saving…' : member ? 'Save changes' : 'Registration required'}</Button></>}>
      <div className="flex flex-col gap-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" htmlFor="ff-name" error={errors.name}><Input id="ff-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} aria-invalid={!!errors.name || undefined} /></Field>
          <Field label="Employee ID" htmlFor="ff-emp" error={errors.empId}><Input id="ff-emp" value={f.empId} placeholder="RVR1234" onChange={(e) => setF({ ...f, empId: e.target.value })} aria-invalid={!!errors.empId || undefined} /></Field>
          <Field label="Department" htmlFor="ff-dept"><select id="ff-dept" className={selectClass} value={f.dept} onChange={(e) => setF({ ...f, dept: e.target.value })}>{branchOptions.map((branch) => <option key={branch.code} value={branch.code}>{branch.name}</option>)}</select></Field>
          <Field label="Designation" htmlFor="ff-des"><select id="ff-des" className={selectClass} value={f.designation} onChange={(e) => setF({ ...f, designation: e.target.value })}>{['Assistant Professor', 'Associate Professor', 'Professor', 'Head of Department'].map((d) => <option key={d}>{d}</option>)}</select></Field>
          <Field label="Personal email" htmlFor="ff-email" error={errors.email} className="sm:col-span-2"><Input id="ff-email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="you@example.com" aria-invalid={!!errors.email || undefined} /></Field>
        </div>
        <p className="text-xs text-muted-foreground">Faculty permissions are controlled in Roles &amp; Permissions. Accounts are created through faculty registration.</p>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">Assigned sections / year groups</legend>
          <p className="text-xs text-muted-foreground">Select a branch, then choose years and sections separately. Each combination will be assigned.</p>
          <select aria-label="Branch for groups" className={`${selectClass} w-full max-w-md`} value={groupBranch} onChange={(e) => changeGroupBranch(e.target.value)}>{branchOptions.map((branch) => <option key={branch.code} value={branch.code}>{branchLabel(branch.code)}</option>)}</select>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Years">
              <MultiSelectDropdown
                options={YEARS.map((year) => ({ value: year, label: `Year ${year}` }))}
                value={groupYears}
                onChange={(years) => updateGroupAssignments(years, groupSections)}
                allLabel="All years"
                placeholder="Select years"
              />
            </Field>
            <Field label="Sections">
              <MultiSelectDropdown
                options={sectionNames.map((section) => ({ value: section, label: `Section ${section}` }))}
                value={groupSections}
                onChange={(sections) => updateGroupAssignments(groupYears, sections)}
                allLabel="All sections"
                placeholder="Select sections"
              />
            </Field>
          </div>
          {groups.length > 0 && <p className="text-xs text-muted-foreground">Selected: {groups.join(', ')}</p>}
        </fieldset>
      </div>
    </Modal>
  )
}
