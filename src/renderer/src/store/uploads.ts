import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import type { UploadRequest, UploadResult } from '@shared/ipc'

// Uploads under way, with how far they are: shown above the message box of the conversation they go to,
// and in Files.

export type UploadTarget = { kind: 'chat'; token: string } | { kind: 'files' } | { kind: 'event' }

export interface Upload {
  id: string
  accountId: string
  target: UploadTarget
  name: string
  sent: number
  total: number
  state: 'progress' | 'done'
}

export const useUploads = create<{ items: Record<string, Upload> }>()(immer(() => ({ items: {} })))

let listening = false

/** Uploads a file, showing how far it is where `target` says; a cancelled one resolves with cancelled */
export async function trackedUpload(
  req: UploadRequest,
  target: UploadTarget,
  name: string
): Promise<UploadResult> {
  if (!listening) {
    listening = true
    window.hubbub.onUploadProgress(({ id, sent, total }) =>
      useUploads.setState((s) => {
        const u = s.items[id]
        if (u) {
          u.sent = sent
          u.total = total
        }
      })
    )
  }
  const id = crypto.randomUUID()
  useUploads.setState((s) => {
    s.items[id] = {
      id,
      accountId: req.accountId,
      target,
      name,
      sent: 0,
      total: req.data?.byteLength ?? 0,
      state: 'progress'
    }
  })
  try {
    const res = await window.hubbub.upload({ ...req, uploadId: id })
    if (res.ok)
      useUploads.setState((s) => {
        if (s.items[id]) {
          s.items[id].state = 'done'
          s.items[id].sent = s.items[id].total
        }
      })
    return res
  } finally {
    // Done ones stay a moment, to be seen done
    setTimeout(
      () =>
        useUploads.setState((s) => {
          delete s.items[id]
        }),
      useUploads.getState().items[id]?.state === 'done' ? 1200 : 0
    )
  }
}

export const cancelUpload = (id: string): Promise<void> => window.hubbub.cancelUpload(id)
