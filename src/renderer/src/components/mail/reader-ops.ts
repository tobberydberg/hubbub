import { createContext, useContext, useMemo } from 'react'
import type { MailSummary } from '@shared/mail'
import { allowImages, loadBody, toggleExpanded } from '@renderer/sync/mail'
import { windowAllowImages, windowLoadBody, windowToggle } from '@renderer/sync/mail-window'

// What the reader does with the conversation it shows: in Mail's reader, Mail's open conversation; in a
// message's own window (MessageWindow.tsx), that window's. Given to the reader's parts by context.

export interface ReaderOps {
  /** The message window it's in; none in Mail */
  win?: string
  toggle: (m: MailSummary) => void
  load: (m: MailSummary, remote?: boolean) => void
  allowImages: (m: MailSummary, always?: 'sender' | 'domain') => void
}

export const ReaderOpsContext = createContext<ReaderOps | null>(null)

export const windowOps = (id: string): ReaderOps => ({
  win: id,
  toggle: (m) => windowToggle(id, m),
  load: (m, remote) => void windowLoadBody(id, m, remote),
  allowImages: (m, always) => windowAllowImages(id, m, always)
})

export function useReaderOps(accountId: string): ReaderOps {
  const own = useContext(ReaderOpsContext)
  return useMemo(
    () =>
      own ?? {
        toggle: (m) => toggleExpanded(accountId, m),
        load: (m, remote) => void loadBody(accountId, m, remote),
        allowImages: (m, always) => allowImages(accountId, m, always)
      },
    [own, accountId]
  )
}
