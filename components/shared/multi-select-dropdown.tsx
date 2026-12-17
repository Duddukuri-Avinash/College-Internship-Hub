'use client'

import { Check, ChevronDown } from 'lucide-react'

export type MultiSelectOption<T extends string | number> = {
  value: T
  label: string
}

export function MultiSelectDropdown<T extends string | number>({
  id,
  options,
  value,
  onChange,
  allLabel,
  showAllOptionCheck = true,
  placeholder,
  emptyMeansAll = false,
  disabled = false,
}: {
  id?: string
  options: readonly MultiSelectOption<T>[]
  value: T[]
  onChange: (value: T[]) => void
  allLabel: string
  showAllOptionCheck?: boolean
  placeholder: string
  emptyMeansAll?: boolean
  disabled?: boolean
}) {
  const allSelected = emptyMeansAll
    ? value.length === 0 || options.every((option) => value.includes(option.value))
    : options.length > 0 && options.every((option) => value.includes(option.value))
  const selectedLabel = allSelected
    ? allLabel
    : value.length === 1
      ? options.find((option) => option.value === value[0])?.label ?? placeholder
      : value.length
        ? `${value.length} selected`
        : placeholder

  function toggleOption(option: MultiSelectOption<T>) {
    if (emptyMeansAll && value.length === 0) {
      onChange([option.value])
      return
    }
    onChange(value.includes(option.value)
      ? value.filter((selected) => selected !== option.value)
      : [...value, option.value])
  }

  return (
    <details className="group relative w-full" aria-label={placeholder}>
      <summary
        id={id}
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : undefined}
        aria-label={`${allLabel}: ${selectedLabel}`}
        className={`flex h-10 w-full cursor-pointer list-none items-center justify-between gap-2 rounded-lg border border-input bg-card px-3 text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 ${disabled ? 'pointer-events-none opacity-50' : 'hover:bg-muted'}`}
      >
        <span className="truncate">{selectedLabel}</span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="absolute left-0 top-full z-30 mt-1 max-h-64 w-full min-w-56 overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg">
        <button
          type="button"
          disabled={disabled}
          aria-pressed={allSelected}
          onClick={() => onChange(emptyMeansAll ? [] : options.map((option) => option.value))}
          className="flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm font-medium hover:bg-accent hover:text-accent-foreground"
        >
          {allLabel}
          {showAllOptionCheck && allSelected && <Check className="size-4 text-primary" aria-hidden="true" />}
        </button>
        <div className="my-1 border-t" />
        {options.map((option) => {
          const selected = value.includes(option.value)
          return (
            <button
              key={option.value}
              type="button"
              disabled={disabled}
              aria-pressed={selected}
              onClick={() => toggleOption(option)}
              className="flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm hover:bg-accent hover:text-accent-foreground"
            >
              <span>{option.label}</span>
              {selected && <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />}
            </button>
          )
        })}
      </div>
    </details>
  )
}
