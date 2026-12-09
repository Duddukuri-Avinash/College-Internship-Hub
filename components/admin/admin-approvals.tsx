'use client'

import { useState } from 'react'
import { Check, CheckCircle2, Clock, MessageSquareWarning, UserCheck, X, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Modal, StatCard } from '@/components/shared'
import { Pill, fmtDate, type Tone } from '@/components/faculty/bits'
import { Field } from '@/components/student/form-bits'
import { ReasonModal, Table, Tabs } from '@/components/admin/admin-bits'
import { useAdmin } from '@/components/admin/admin-store'
import { type ApprovalStatus, type FacultyApproval } from '@/lib/admin-data'

const tone: Record<ApprovalStatus, Tone> = { Pending: 'warning', Approved: 'success', Rejected: 'danger', 'Correction requested': 'orange' }
const TABS = ['Pending', 'Approved', 'Rejected', 'All'] as const
type Tab = (typeof TABS)[number]

export function ApprovalBadge({ status }: { status: ApprovalStatus }) {
  return <Pill tone={tone[status]}>{status}</Pill>
}

export function Approvals() {
  const { approvals, setApprovals, setFaculty, log } = useAdmin()
  const [tab, setTab] = useState<Tab>('Pending')
  const [approving, setApproving] = useState<FacultyApproval | null>(null)
  const [rejecting, setRejecting] = useState<FacultyApproval | null>(null)
  const [correcting, setCorrecting] = useState<FacultyApproval | null>(null)

  const isPending = (a: FacultyApproval) => a.status === 'Pending' || a.status === 'Correction requested'
  const count = (s: ApprovalStatus) => approvals.filter((a) => a.status === s).length
  const counts: Record<Tab, number> = {
    Pending: approvals.filter(isPending).length,
    Approved: count('Approved'),
    Rejected: count('Rejected'),
    All: approvals.length,
  }
  const rows = approvals.filter((a) => (tab === 'All' ? true : tab === 'Pending' ? isPending(a) : a.status === tab))

  function update(id: string, status: ApprovalStatus, note?: string) {
    setApprovals((list) => list.map((a) => (a.id === id ? { ...a, status, note } : a)))
  }

  async function confirmApprove() {
    if (!approving) return
    const a = approving
    try {
      const response = await fetch(`/api/admin/faculty/${encodeURIComponent(a.empId)}/approve`, { method: 'POST' })
      const result: { error?: string; facultyId?: string } = await response.json()
      if (!response.ok) throw new Error(result.error ?? 'Could not approve faculty registration.')
      update(a.id, 'Approved')
      setFaculty((f) => f.some((member) => member.empId === a.empId) ? f : [
        ...f,
        { id: result.facultyId ?? a.id, name: a.name, empId: a.empId, dept: a.dept, designation: a.designation, email: a.email, roles: ['Faculty Mentor'], groups: [], status: 'Active', verified: 0, turnaround: 0, pending: { verifications: 0, requests: 0, reviews: 0 } },
      ])
      log('Approved faculty registration', 'User management', `${a.name} · ${a.empId}`, { status: a.status }, { status: 'Approved' })
      toast.success(`${a.name} approved and added to Faculty`)
      setApproving(null)
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Could not approve faculty registration.')
    }
  }

  async function review(item: FacultyApproval | null, status: 'Rejected' | 'Correction requested', note: string) {
    if (!item) return
    try {
      const response = await fetch(`/api/admin/faculty/${encodeURIComponent(item.empId)}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, note }),
      })
      const result: { error?: string } = await response.json()
      if (!response.ok) throw new Error(result.error || `Could not update registration review (HTTP ${response.status}).`)
      update(item.id, status, note)
      log(status === 'Rejected' ? 'Rejected faculty registration' : 'Requested registration correction', 'User management', `${item.name} · ${item.empId}`, { status: item.status }, { status, note })
      toast.success(status === 'Rejected' ? 'Registration rejected and applicant notified' : 'Correction request sent to applicant')
      setRejecting(null)
      setCorrecting(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update registration review.')
    }
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Pending" value={count('Pending')} hint="Awaiting a decision" icon={<Clock className="size-4" />} />
        <StatCard label="Correction requested" value={count('Correction requested')} hint="Waiting on faculty" icon={<MessageSquareWarning className="size-4" />} />
        <StatCard label="Approved" value={count('Approved')} hint="Added to Faculty" icon={<CheckCircle2 className="size-4" />} />
        <StatCard label="Rejected" value={count('Rejected')} hint="With a recorded reason" icon={<XCircle className="size-4" />} />
      </div>

      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Filter registrations" counts={counts} />

      <Table
        empty={{ icon: <UserCheck />, title: 'No registrations here', description: tab === 'Pending' ? 'All faculty registrations have been reviewed.' : 'Nothing matches this filter yet.' }}
        head={['Faculty', 'Employee ID', 'Department', 'Designation', 'Personal email', 'Submitted', 'Status', <span key="a" className="sr-only">Actions</span>]}
        rows={rows.map((a) => [
          <span key="n" className="font-medium">{a.name}</span>,
          <span key="e" className="font-mono text-xs">{a.empId}</span>,
          a.dept,
          a.designation,
          <span key="m" className="flex flex-col">
            <span>{a.email}</span>
          </span>,
          <span key="d" className="whitespace-nowrap tabular-nums text-muted-foreground">{fmtDate(a.date)}</span>,
          <span key="s" className="flex flex-col gap-1">
            <ApprovalBadge status={a.status} />
            {a.note && <span className="max-w-48 text-xs text-muted-foreground">{a.note}</span>}
          </span>,
          isPending(a) ? (
            <div key="x" className="flex justify-end gap-2">
              <Button size="sm" onClick={() => setApproving(a)}><Check /> Approve</Button>
              <Button size="sm" variant="outline" onClick={() => setCorrecting(a)}>Request correction</Button>
              <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" onClick={() => setRejecting(a)}><X /> Reject</Button>
            </div>
          ) : (
            <span key="x" className="block text-right text-xs text-muted-foreground">Reviewed</span>
          ),
        ])}
      />

      <Modal
        open={!!approving}
        onClose={() => setApproving(null)}
        title={`Approve ${approving?.name ?? ''}`}
        description="This activates the faculty account. Permissions are controlled in Roles & Permissions."
        footer={<><Button variant="outline" onClick={() => setApproving(null)}>Cancel</Button><Button onClick={confirmApprove}>Approve faculty</Button></>}
      >
        <p className="text-sm text-muted-foreground">The faculty member’s department comes from their registration. You can update it in Manage Faculty.</p>
      </Modal>

      <ReasonModal
        open={!!rejecting}
        onClose={() => setRejecting(null)}
        title={`Reject ${rejecting?.name ?? ''}`}
        description="The applicant receives this reason by email."
        label="Reason for rejection"
        confirmLabel="Reject registration"
        destructive
        onConfirm={(reason) => {
          if (!rejecting) return
          void review(rejecting, 'Rejected', reason)
        }}
      />
      <ReasonModal
        open={!!correcting}
        onClose={() => setCorrecting(null)}
        title={`Request correction from ${correcting?.name ?? ''}`}
        description="Explain what needs to be fixed. The registration stays in the queue."
        label="What should they correct?"
        confirmLabel="Send request"
        onConfirm={(reason) => {
          if (!correcting) return
          void review(correcting, 'Correction requested', reason)
        }}
      />
    </>
  )
}
