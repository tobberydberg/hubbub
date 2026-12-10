import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Handled, ReminderItem } from '@renderer/lib/event-reminders'

// Event reminders (sync/event-reminders.ts): those in the Reminders window, those snoozed, and those
// handled. Kept on this computer, so a reminder stays until it is handled, also across restarts, and one
// dismissed never comes back.

export interface RemindersState {
  /** Due, in the Reminders window until snoozed or dismissed; the oldest first */
  items: ReminderItem[]
  /** Snoozed: back in the window at `until` */
  snoozed: { item: ReminderItem; until: number }[]
  /** Handled (dismissed, or shown as a notification only), by key: not shown again */
  handled: Record<string, Handled>
}

export const useReminders = create<RemindersState>()(
  persist((): RemindersState => ({ items: [], snoozed: [], handled: {} }), {
    name: 'hubbub-reminders',
    version: 1
  })
)
