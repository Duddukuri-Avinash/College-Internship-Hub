import type { Mode } from '@/lib/data'

export type InternshipLinkPreview = {
  company?: string
  role?: string
  location?: string
  duration?: string
  mode?: Mode
  stipend?: string
  stipendMax?: string
  deadline?: string
  skills?: string
  description?: string
  eligibility?: string
}

export type InternshipLinkPreviewResponse = {
  preview: InternshipLinkPreview
  warning?: string
}
