'use client'

import { useState } from 'react'
import { AlertTriangle, Briefcase, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal, Panel } from '@/components/shared'
import { Pill, daysUntil, fmtDate, type Tone } from '@/components/faculty/bits'
import { Field } from '@/components/student/form-bits'
import { Confirm, FilterSelect, SearchBox, Table, Tabs } from '@/components/admin/admin-bits'
import { useAdmin } from '@/components/admin/admin-store'
import { type Listing } from '@/lib/admin-data'
import { BranchMultiSelect } from '@/components/shared/branch-multi-select'

const TABS = ['Listings', 'Companies'] as const
const srcTone: Record<Listing['source'], Tone> = { College: 'primary', 'Self-Found': 'success', Referral: 'orange' }

export function InternshipControl() {
  const [tab, setTab] = useState<(typeof TABS)[number]>('Listings')
  const [company, setCompany] = useState('All')
  return (
    <>
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Internship control" />
      {tab === 'Listings' ? <Listings company={company} setCompany={setCompany} /> : <Companies />}
    </>
  )
}

function Listings({ company, setCompany }: { company: string; setCompany: (c: string) => void }) {
  const { listings, setListings, companies, branches, log } = useAdmin()
  const [q, setQ] = useState('')
  const [source, setSource] = useState('All')
  const [status, setStatus] = useState('All')
  const [branch, setBranch] = useState('All')
  const [deadline, setDeadline] = useState('All')
  const [editing, setEditing] = useState<Listing | null>(null)
  const [removing, setRemoving] = useState<Listing | null>(null)
  const blocked = new Set(companies.filter((c) => c.label === 'Blocked').map((c) => c.name))

  const rows = listings.filter((l) => {
    const d = daysUntil(l.deadline)
    return (
      (!q.trim() || `${l.role} ${l.company}`.toLowerCase().includes(q.trim().toLowerCase())) &&
      (source === 'All' || l.source === source) &&
      (status === 'All' || l.status === status) &&
      (branch === 'All' || l.branches.includes(branch)) &&
      (company === 'All' || l.company === company) &&
      (deadline === 'All' || (deadline === '7' && d >= 0 && d <= 7) || (deadline === '30' && d >= 0 && d <= 30) || (deadline === 'past' && d < 0))
    )
  })

  async function setListingStatus(l: Listing, s: Listing['status']) {
    try {
      const response = await fetch(`/api/admin/internships/${encodeURIComponent(l.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: s }),
      })
      const result: { error?: string } = await response.json()
      if (!response.ok) throw new Error(result.error || `Could not update listing status (HTTP ${response.status}).`)
      setListings((list) => list.map((x) => (x.id === l.id ? { ...x, status: s } : x)))
      log(s === 'Closed' ? 'Closed listing' : 'Reopened listing', 'Opportunity', `${l.role} · ${l.company}`, { status: l.status }, { status: s })
      toast.success(`${l.role} ${s === 'Closed' ? 'closed' : 'reopened'}`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update listing status.')
    }
  }

  return (
    <>
      <div className="flex flex-col gap-3">
        <SearchBox value={q} onChange={setQ} placeholder="Search role or company" label="Search listings" />
        <div className="flex flex-wrap gap-3">
          <FilterSelect label="Source" value={source} onChange={setSource} options={['All', 'College', 'Self-Found', 'Referral']} />
          <FilterSelect label="Status" value={status} onChange={setStatus} options={['All', 'Open', 'Closed']} />
          <FilterSelect label="Branch" value={branch} onChange={setBranch} options={['All', ...branches.map(({ code, name }) => [code, name] as [string, string])]} />
          <FilterSelect label="Deadline" value={deadline} onChange={setDeadline} options={['All', ['7', 'Next 7 days'], ['30', 'Next 30 days'], ['past', 'Past deadline']]} />
          <FilterSelect label="Company" value={company} onChange={setCompany} options={['All', ...Array.from(new Set(listings.map((l) => l.company)))]} />
        </div>
      </div>
      <Table
        empty={{ icon: <Briefcase />, title: 'No listings match', description: 'Adjust the filters to see more listings.' }}
        head={['Role', 'Company', 'Source', 'Branches', 'Deadline', 'Applicants', 'Status', <span key="a" className="sr-only">Actions</span>]}
        rows={rows.map((l) => [
          <span key="r" className="font-medium">{l.role}</span>,
          <span key="c" className="flex flex-col gap-1">
            {l.company}
            {blocked.has(l.company) && <span className="flex items-center gap-1 text-xs text-destructive"><AlertTriangle className="size-3" aria-hidden="true" /> Blocked company</span>}
          </span>,
          <Pill key="s" tone={srcTone[l.source]}>{l.source}</Pill>,
          <span key="b" className="text-xs">{l.branches.join(', ')}</span>,
          <span key="d" className="whitespace-nowrap tabular-nums">{fmtDate(l.deadline)}</span>,
          <span key="ap" className="tabular-nums">{l.applicants}</span>,
          <Pill key="st" tone={l.status === 'Open' ? 'success' : 'neutral'}>{l.status}</Pill>,
          <div key="x" className="flex items-center justify-end gap-1">
            <Button size="icon" variant="ghost" aria-label={`Edit ${l.role}`} onClick={() => setEditing(l)}><Pencil /></Button>
            <Button size="sm" variant="ghost" onClick={() => setListingStatus(l, l.status === 'Open' ? 'Closed' : 'Open')}>{l.status === 'Open' ? 'Close' : 'Reopen'}</Button>
            <Button size="icon" variant="ghost" className="text-destructive hover:text-destructive" aria-label={`Remove ${l.role}`} onClick={() => setRemoving(l)}><Trash2 /></Button>
          </div>,
        ])}
      />
      <ListingForm key={editing?.id ?? 'none'} listing={editing} onClose={() => setEditing(null)} />
      <Confirm
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={`Remove ${removing?.role}?`}
        description={`${removing?.applicants} students tracking this listing will be notified. This cannot be undone.`}
        confirmLabel="Remove listing"
        onConfirm={async () => {
          if (!removing) return
          try {
            const response = await fetch(`/api/admin/internships/${encodeURIComponent(removing.id)}`, { method: 'DELETE' })
            const result: { error?: string; notified?: number } = await response.json()
            if (!response.ok) throw new Error(result.error || `Could not remove listing (HTTP ${response.status}).`)
            setListings((l) => l.filter((x) => x.id !== removing.id))
            log('Removed listing', 'Opportunity', `${removing.role} · ${removing.company}`)
            toast.success(result.notified ? `Listing removed; ${result.notified} applicant(s) notified` : 'Listing removed')
            setRemoving(null)
          } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Could not remove listing.')
          }
        }}
      />
    </>
  )
}

function ListingForm({ listing, onClose }: { listing: Listing | null; onClose: () => void }) {
  const { setListings, log } = useAdmin()
  const [role, setRole] = useState(listing?.role ?? '')
  const [deadline, setDeadline] = useState(listing?.deadline ?? '')
  const [branches, setBranches] = useState<string[]>(listing?.branches ?? [])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)

  async function save() {
    const e: Record<string, string> = {}
    if (role.trim().length < 3) e.role = 'Enter a role title.'
    if (!deadline) e.deadline = 'Pick a deadline.'
    if (!branches.length) e.branches = 'Select at least one branch.'
    setErrors(e)
    if (Object.keys(e).length || !listing) return
    setSaving(true)
    try {
      const response = await fetch(`/api/admin/internships/${encodeURIComponent(listing.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: role.trim(), deadline, branches }),
      })
      const result: { error?: string } = await response.json()
      if (!response.ok) throw new Error(result.error || `Could not save listing (HTTP ${response.status}).`)
      setListings((l) => l.map((x) => (x.id === listing.id ? { ...x, role: role.trim(), deadline, branches } : x)))
      log('Edited listing', 'Opportunity', listing.company, { role: listing.role, deadline: listing.deadline, branches: listing.branches.join(', ') }, { role: role.trim(), deadline, branches: branches.join(', ') })
      toast.success('Listing updated')
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save listing.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={!!listing} onClose={onClose} title="Edit listing" description={listing?.company} footer={<><Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button><Button onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</Button></>}>
      <div className="flex flex-col gap-4">
        <Field label="Role" htmlFor="ls-role" error={errors.role}><Input id="ls-role" value={role} onChange={(e) => setRole(e.target.value)} aria-invalid={!!errors.role || undefined} /></Field>
        <Field label="Deadline" htmlFor="ls-dl" error={errors.deadline}><Input id="ls-dl" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} aria-invalid={!!errors.deadline || undefined} /></Field>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Eligible branches</legend>
          <BranchMultiSelect value={branches} onChange={setBranches} />
          {errors.branches && <p className="mt-1 text-xs text-destructive" role="alert">{errors.branches}</p>}
        </fieldset>
      </div>
    </Modal>
  )
}

function Companies() {
  const { listings } = useAdmin()
  const [q, setQ] = useState('')

  const companies = Array.from(
    listings.reduce((map, listing) => {
      const name = listing.company.trim()
      if (!name) return map
      const current = map.get(name) ?? { name, listings: 0, openListings: 0, applicants: 0 }
      current.listings += 1
      if (listing.status === 'Open') current.openListings += 1
      current.applicants += listing.applicants
      map.set(name, current)
      return map
    }, new Map<string, { name: string; listings: number; openListings: number; applicants: number }>()),
    ([, company]) => company,
  )
    .filter((company) => !q.trim() || company.name.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name))

  return (
    <div className="flex flex-col gap-4">
      <SearchBox value={q} onChange={setQ} placeholder="Search company" label="Search companies" />
      <Table
        empty={{ icon: <Briefcase />, title: 'No companies found', description: 'Companies appear when internship listings are available.' }}
        head={['Company', 'Listings', 'Open listings', 'Applicants']}
        rows={companies.map((company) => [
          <span key="name" className="font-medium">{company.name}</span>,
          <span key="listings" className="tabular-nums">{company.listings}</span>,
          <Pill key="open" tone={company.openListings ? 'success' : 'neutral'}>{company.openListings}</Pill>,
          <span key="applicants" className="tabular-nums">{company.applicants}</span>,
        ])}
      />
    </div>
  )
}
