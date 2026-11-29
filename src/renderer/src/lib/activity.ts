import type { Activity, ActivityParameter } from '@renderer/api/talk'

// Nextcloud's Activity stream: its rich text, and newer pages merged with those already shown.

export type ActivityPart = { text: string } | { param: ActivityParameter }

/** An activity's subject as text and parameters ("You shared {file} with {user}") */
export function activityParts(a: Pick<Activity, 'subject' | 'subject_rich'>): ActivityPart[] {
  const [template, params] = a.subject_rich ?? [a.subject, {}]
  const values = Array.isArray(params) ? {} : params
  if (!template) return [{ text: a.subject }]
  const parts: ActivityPart[] = []
  let last = 0
  for (const m of template.matchAll(/\{([A-Za-z0-9_-]+)\}/g)) {
    const param = values[m[1]]
    if (!param) continue
    if (m.index > last) parts.push({ text: template.slice(last, m.index) })
    parts.push({ param })
    last = m.index + m[0].length
  }
  if (last < template.length) parts.push({ text: template.slice(last) })
  return parts
}

/** Activities from a fresh first page and those already loaded, newest first, each once */
export function mergeActivities(fresh: Activity[], shown: Activity[]): Activity[] {
  const seen = new Set<number>()
  return [...fresh, ...shown]
    .filter((a) => (seen.has(a.activity_id) ? false : (seen.add(a.activity_id), true)))
    .sort((a, b) => b.activity_id - a.activity_id)
}
