import { RoomType } from '@shared/talk-types'
import { serverHasUserStatus } from '@renderer/lib/server-parts'
import { useApp } from '@renderer/store/app'
import { setStatuses, type PersonStatus } from '@renderer/store/statuses'
import { attention, PACE } from './pace'

// Everyone's status on the server shown, for the chat: Nextcloud lists those who have one (online, away,
// busy, …, with their emoji and message) in one request. Read again every minute while the window shows,
// and whenever another server is chosen (every 5 minutes while the computer isn't used). Direct messages
// bring their person's status along too.

const EVERY = 60_000
const PAGE = 200
const PAGES = 5

type Listed = { userId: string; status: string; icon?: string | null; message?: string | null }

async function readStatuses(accountId: string): Promise<void> {
  const all: Listed[] = []
  for (let page = 0; page < PAGES; page++) {
    const res = await window.hubbub.ocs<Listed[]>({
      accountId,
      method: 'GET',
      path: '/ocs/v2.php/apps/user_status/api/v1/statuses',
      query: { limit: PAGE, offset: page * PAGE }
    })
    if (!res.ok || !Array.isArray(res.data)) return
    all.push(...res.data)
    if (res.data.length < PAGE) break
  }
  // Someone not listed has no status: offline
  setStatuses(
    accountId,
    all.map((s) => ({ ...s, status: s.status === 'invisible' ? 'offline' : s.status })),
    true
  )
}

let last = 0
let lastAccount: string | null = null

function tick(): void {
  const accountId = useApp.getState().activeAccountId
  if (!accountId || document.hidden) return
  // A server without the User status app has no statuses to read
  if (!serverHasUserStatus(useApp.getState().accounts[accountId])) return
  const every = attention() === 'away' ? PACE.away : EVERY
  if (accountId === lastAccount && Date.now() - last < every) return
  last = Date.now()
  lastAccount = accountId
  void readStatuses(accountId).catch(() => undefined)
}

export function startStatuses(): void {
  setInterval(tick, 5_000)
  document.addEventListener('visibilitychange', tick)
  useApp.subscribe((s, prev) => {
    if (s.activeAccountId !== prev.activeAccountId) tick()
    // Direct messages come with their person's status, more often
    for (const [id, a] of Object.entries(s.accounts)) {
      if (a.rooms === prev.accounts[id]?.rooms) continue
      const list: ({ userId: string } & PersonStatus)[] = []
      for (const r of Object.values(a.rooms)) {
        if (r.type !== RoomType.OneToOne || !r.status) continue
        list.push({
          userId: r.name,
          status: r.status === 'invisible' ? 'offline' : r.status,
          icon: r.statusIcon,
          message: r.statusMessage
        })
      }
      if (list.length) setStatuses(id, list)
    }
  })
  tick()
}
