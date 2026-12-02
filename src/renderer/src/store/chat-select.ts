import { create } from 'zustand'

// Choosing chat messages, to mail them: which conversation, and the messages chosen so far.

export const useChatSelect = create<{
  sel: { accountId: string; token: string; ids: number[] } | null
}>()(() => ({ sel: null }))

export function startChatSelect(accountId: string, token: string, first: number): void {
  useChatSelect.setState({ sel: { accountId, token, ids: [first] } })
}

export function toggleChatSelect(id: number): void {
  useChatSelect.setState((s) =>
    s.sel
      ? {
          sel: {
            ...s.sel,
            ids: s.sel.ids.includes(id) ? s.sel.ids.filter((x) => x !== id) : [...s.sel.ids, id]
          }
        }
      : s
  )
}

export const endChatSelect = (): void => useChatSelect.setState({ sel: null })
