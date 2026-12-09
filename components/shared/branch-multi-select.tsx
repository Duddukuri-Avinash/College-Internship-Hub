'use client'

import { useEffect, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { toast } from 'sonner'

import { branches as defaultBranches, branchName } from '@/lib/branches'

type BranchOption = { code: string; name: string }

export function BranchMultiSelect({
  value,
  onChange,
  emptyMeansAll = false,
  disabled = false,
}: {
  value: string[]
  onChange: (value: string[]) => void
  emptyMeansAll?: boolean
  disabled?: boolean
}) {
  const [branches, setBranches] = useState<BranchOption[]>([...defaultBranches])
  const branchCodes = branches.map((branch) => branch.code)
  useEffect(() => {
    let active = true
    void fetch('/api/academic-options', { cache: 'no-store' })
      .then(async (response) => {
        const result: { branches?: BranchOption[]; error?: string } = await response.json()
        if (!response.ok) throw new Error(result.error || 'Could not load college branches.')
        return result
      })
      .then((result) => {
        if (active && result.branches) setBranches(result.branches)
      })
      .catch((error: unknown) => {
        if (active) toast.error(error instanceof Error ? error.message : 'Could not load college branches.')
      })
    return () => {
      active = false
    }
  }, [])

  const nameFor = (code: string) => branches.find((branch) => branch.code === code)?.name ?? branchName(code)
  const everyBranchSelected = branchCodes.length > 0 && branchCodes.every((code) => value.includes(code))
  const allSelected = emptyMeansAll
    ? value.length === 0 || everyBranchSelected
    : everyBranchSelected
  const selectedLabel = allSelected
    ? 'All branches'
    : value.length === 1
      ? nameFor(value[0])
      : value.length
        ? `${value.length} branches selected`
        : 'Select branches'

  function toggleBranch(code: string) {
    if (emptyMeansAll && value.length === 0) {
      onChange([code])
      return
    }
    onChange(value.includes(code)
      ? value.filter((selected) => selected !== code)
      : [...value, code])
  }

  return (
    <details className="group relative w-full" aria-label="Select participating branches">
      <summary
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : undefined}
        aria-label={`Branches: ${selectedLabel}`}
        className={`flex h-10 w-full cursor-pointer list-none items-center justify-between gap-2 rounded-lg border border-input bg-card px-3 text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 ${disabled ? 'pointer-events-none opacity-50' : 'hover:bg-muted'}`}
      >
        <span className="truncate">{selectedLabel}</span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="absolute left-0 top-full z-30 mt-1 max-h-64 w-full min-w-64 overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg">
        <button
          type="button"
          disabled={disabled}
          aria-pressed={allSelected}
          onClick={() => onChange(emptyMeansAll ? [] : [...branchCodes])}
          className="flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm font-medium hover:bg-accent hover:text-accent-foreground"
        >
          All branches
          {allSelected && <Check className="size-4 text-primary" aria-hidden="true" />}
        </button>
        <div className="my-1 border-t" />
        {branches.map((branch) => {
          const selected = value.includes(branch.code)
          return (
            <button
              key={branch.code}
              type="button"
              disabled={disabled}
              aria-pressed={selected}
              onClick={() => toggleBranch(branch.code)}
              className="flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm hover:bg-accent hover:text-accent-foreground"
            >
              <span>{branch.name}</span>
              {selected && <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />}
            </button>
          )
        })}
      </div>
    </details>
  )
}
