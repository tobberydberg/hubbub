import { create } from 'zustand'
import type { MailLabelSet, MailQuota } from '@shared/mail'

// Labels as the servers have them (for colours, counts and managing them) and how full each mailbox is,
// per server and mail account; and how far a label being renamed or taken away is.

export interface MailLabelsState {
  /** By server, then mail account */
  sets: Record<string, Record<string, MailLabelSet>>
  /** By server, then mail account; null when the server doesn't say */
  quotas: Record<string, Record<string, MailQuota | null>>
  /** A label being renamed or taken away: its job, and messages done of all */
  progress: { job: string; done: number; total: number } | null
}

export const useMailLabels = create<MailLabelsState>()(() => ({ sets: {}, quotas: {}, progress: null }))

/** How far a job is (from the mail server, or done here for Microsoft); null when it's over */
export function setLabelProgress(p: { job: string; done: number; total: number } | null): void {
  useMailLabels.setState({ progress: p })
}
