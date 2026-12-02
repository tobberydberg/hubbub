import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'

// People's statuses (online, away, busy, …, with their emoji and message), per server, as last heard:
// shown next to their name in the chat.

export interface PersonStatus {
  status: string
  icon?: string | null
  message?: string | null
}

export const useStatuses = create<{ accounts: Record<string, Record<string, PersonStatus>> }>()(
  immer(() => ({ accounts: {} }))
)

export function setStatuses(
  accountId: string,
  list: ({ userId: string } & PersonStatus)[],
  replace = false
): void {
  useStatuses.setState((s) => {
    const map = replace ? {} : { ...s.accounts[accountId] }
    for (const { userId, status, icon, message } of list) map[userId] = { status, icon, message }
    s.accounts[accountId] = map
  })
}

/** Someone's status; undefined while not known */
export const useStatusOf = (accountId: string, userId: string | undefined): PersonStatus | undefined =>
  useStatuses((s) => (userId ? s.accounts[accountId]?.[userId] : undefined))
