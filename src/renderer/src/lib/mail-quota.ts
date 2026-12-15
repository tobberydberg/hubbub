import type { MailQuota } from '@shared/mail'

// How full a mailbox is: a share of its quota, and when that's worth a word: the sidebar shows a bar from
// 80% and warns from 90%.

/** Shown at the bottom of Mail's sidebar from here */
export const QUOTA_SHOWN = 0.8
/** A warning from here */
export const QUOTA_WARN = 0.9

/** How much of the quota is used, 0…1 (more when over it) */
export const quotaShare = (q: MailQuota): number => (q.limit > 0 ? Math.max(0, q.used) / q.limit : 0)

export type QuotaLevel = 'ok' | 'high' | 'full'

export function quotaLevel(q: MailQuota): QuotaLevel {
  const share = quotaShare(q)
  return share >= QUOTA_WARN ? 'full' : share >= QUOTA_SHOWN ? 'high' : 'ok'
}

/** The fullest mailbox that's worth showing in the sidebar (80% or more), with its account */
export function fullestQuota(
  quotas: Record<string, MailQuota | null> | undefined
): { account: string; quota: MailQuota } | null {
  let best: { account: string; quota: MailQuota } | null = null
  for (const [account, quota] of Object.entries(quotas ?? {})) {
    if (!quota || quotaLevel(quota) === 'ok') continue
    if (!best || quotaShare(quota) > quotaShare(best.quota)) best = { account, quota }
  }
  return best
}

/** The share as a whole percentage, for showing (never shown as 100% until it is) */
export const quotaPercent = (q: MailQuota): number => {
  const p = quotaShare(q) * 100
  return p >= 100 ? Math.round(p) : Math.min(99, Math.round(p))
}
