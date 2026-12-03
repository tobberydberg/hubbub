import { notes, titleOf } from '@renderer/api/notes'
import { MEETING_CATEGORY } from '@renderer/lib/meeting-notes'
import { mergeText } from '@renderer/lib/text-merge'
import { showToast } from '@renderer/store/app'

// A note someone shared with you (a meeting's notes), read and written as the file in your files, as
// Notes lists only your own. Saved by itself a moment after you stop typing, with the version it was
// typed on: a change made elsewhere meanwhile is merged in, or, when the same lines were changed, theirs
// shows and what you wrote is kept as a note of yours.

export interface SharedNoteView {
  /** null until it's read */
  text: string | null
  saving: 'saved' | 'saving' | 'waiting' | 'failed'
  error?: string
}

const open = new Set<SharedNoteFile>()

export class SharedNoteFile {
  /** The text as last read or saved, and its version */
  private base = ''
  private etag: string | null = null
  /** What's typed and not saved yet */
  private typed: string | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  private busy: Promise<void> | null = null
  private closed = false
  view: SharedNoteView = { text: null, saving: 'saved' }

  constructor(
    private readonly accountId: string,
    readonly path: string,
    private readonly onView: (view: SharedNoteView) => void
  ) {
    open.add(this)
  }

  private show(change: Partial<SharedNoteView>): void {
    this.view = { ...this.view, ...change }
    if (!this.closed) this.onView(this.view)
  }

  private read(): Promise<{ status: number; body: string; etag: string | null }> {
    return window.hubbub
      .filesText(this.accountId, { method: 'GET', path: this.path })
      .catch(() => ({ status: 0, body: '', etag: null }))
  }

  async load(): Promise<void> {
    const res = await this.read()
    if (res.status !== 200) {
      this.show({
        error:
          res.status === 404
            ? 'The notes aren’t shared with you any more.'
            : `The notes couldn’t be opened${res.status ? ` (HTTP ${res.status})` : ''}.`
      })
      return
    }
    this.base = res.body
    this.etag = res.etag
    this.show({ text: res.body, saving: 'saved', error: undefined })
  }

  type(text: string): void {
    this.typed = text
    this.show({ text, saving: 'waiting' })
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.save(), 1200)
  }

  /** Shows changes made elsewhere, when nothing typed is waiting to be saved */
  async refresh(): Promise<void> {
    if (this.typed !== null || this.busy) return
    const res = await this.read()
    if (res.status !== 200 || this.typed !== null || this.busy || res.etag === this.etag) return
    this.base = res.body
    this.etag = res.etag
    this.show({ text: res.body })
  }

  /** Saves what's typed now */
  async save(): Promise<void> {
    clearTimeout(this.timer)
    // One save at a time: the next one goes over what the last one saved
    while (this.busy) await this.busy
    if (this.typed === null) return
    this.busy = this.saveOnce()
    try {
      await this.busy
    } finally {
      this.busy = null
    }
  }

  private later(ms: number): void {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.save(), ms)
  }

  private async saveOnce(): Promise<void> {
    const content = this.typed ?? ''
    this.show({ saving: 'saving' })
    const res = await window.hubbub
      .filesText(this.accountId, { method: 'PUT', path: this.path, body: content, etag: this.etag })
      .catch(() => ({ status: 0, body: '', etag: null }))
    if (res.status >= 200 && res.status < 300) {
      this.base = content
      this.etag = res.etag
      if (this.typed === content) {
        this.typed = null
        this.show({ saving: 'saved' })
      } else {
        // Typed on meanwhile: that is saved next, over this version
        this.show({ saving: 'waiting' })
        this.later(1200)
      }
    } else if (res.status === 412) await this.mergeTheirs()
    else if (res.status === 423) {
      // Open in Nextcloud Text elsewhere, which holds the file while it's open: tried again in a while
      this.show({ saving: 'failed', error: 'Open in Nextcloud Text elsewhere: saved here once it’s closed' })
      this.later(30_000)
    } else
      this.show({
        saving: 'failed',
        error: res.status === 403 ? 'You may only read these notes.' : undefined
      })
  }

  /** Changed elsewhere while you wrote: both changes, or theirs and yours kept as a note of yours */
  private async mergeTheirs(): Promise<void> {
    const res = await this.read()
    if (res.status !== 200) {
      this.show({ saving: 'failed' })
      return
    }
    // Everything typed so far, also while this was under way
    const mine = this.typed ?? ''
    const merged = mergeText(this.base, mine, res.body)
    this.base = res.body
    this.etag = res.etag
    if (merged !== null) {
      this.typed = merged === res.body ? null : merged
      this.show({ text: merged, saving: this.typed === null ? 'saved' : 'waiting' })
      showToast('Someone else changed the notes while you wrote. Both changes are kept.')
      if (this.typed !== null) this.later(300)
      return
    }
    this.typed = null
    this.show({ text: res.body, saving: 'saved' })
    try {
      const copy = await notes(this.accountId).create({
        title: `${titleOf(mine)} (your version)`,
        content: mine,
        category: MEETING_CATEGORY
      })
      showToast(
        `Someone else changed the same lines while you wrote. Theirs are shown; yours are kept in Notes as “${copy.title}”.`,
        'error'
      )
    } catch {
      showToast(
        'Someone else changed the same lines while you wrote, and your version couldn’t be kept.',
        'error'
      )
    }
  }

  /** Saves what's typed, and stops */
  async close(): Promise<void> {
    await this.save()
    this.closed = true
    open.delete(this)
  }
}

// Leaving Hubbub saves what's typed
window.addEventListener('beforeunload', () => {
  for (const note of open) void note.save()
})
