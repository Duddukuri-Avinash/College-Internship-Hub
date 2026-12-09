'use client'

import { Panel } from '@/components/shared'

export function Moderation() {
  return (
    <Panel title="Moderation">
      <p className="text-sm text-muted-foreground">
        Moderation is disabled until reported content and decisions are backed by a persistent review workflow. No local-only review actions are available.
      </p>
    </Panel>
  )
}
