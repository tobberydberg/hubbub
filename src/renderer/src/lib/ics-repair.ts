import { ianaZone } from './windows-zones'

// Calendar files as they come in mail, set right where calendars would misread them. Only what is
// wrong is changed; a file written the way iCalendar says stays exactly as it is.

/** The properties that hold dates and times */
const DATED = /^(DTSTART|DTEND|DUE|RECURRENCE-ID|EXDATE|RDATE)((?:;[^:;"]+=(?:"[^"]*"|[^:;"]*))*):(.*)$/i

/**
 * A date or time as iCalendar writes it, from one written otherwise (2026-12-15T10:00:00, 20261215T1000,
 * with an offset); null when it's no date at all
 */
function icalStamp(value: string): { stamp: string; date: boolean } | null {
  const v = value.trim()
  if (/^\d{8}$/.test(v)) return { stamp: v, date: true }
  if (/^\d{8}T\d{6}Z?$/i.test(v)) return { stamp: v.toUpperCase(), date: false }
  const m =
    /^(\d{4})-?(\d{2})-?(\d{2})(?:[T ](\d{2}):?(\d{2})(?::?(\d{2}))?(?:[.,]\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(
      v
    )
  if (!m) return null
  const [, y, mo, d, h, mi, sec, zone] = m
  if (h === undefined) return { stamp: `${y}${mo}${d}`, date: true }
  if (!zone || zone.toUpperCase() === 'Z')
    return { stamp: `${y}${mo}${d}T${h}${mi}${sec ?? '00'}${zone ? 'Z' : ''}`, date: false }
  // An offset: the same moment in UTC
  const sign = zone[0] === '-' ? -1 : 1
  const [oh, om] = [Number(zone.slice(1, 3)), Number(zone.slice(-2))]
  const at = Date.UTC(+y, +mo - 1, +d, +h, +mi, +(sec ?? 0)) - sign * (oh * 60 + om) * 60_000
  if (!Number.isFinite(at)) return null
  return {
    stamp: new Date(at)
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}/, ''),
    date: false
  }
}

/**
 * A mail's calendar file with what calendars misread set right, else as it is: dates and times written in
 * other ways than iCalendar's (which Nextcloud refuses), and time zones it names without defining them,
 * by the name Nextcloud knows ("W. Europe Standard Time" → Europe/Berlin; a name Nextcloud doesn't know
 * becomes UTC there, hours off)
 */
export function repairIcs(text: string): string {
  const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)
  const defined = new Set<string>()
  let inZone = false
  for (const line of lines) {
    if (/^BEGIN:VTIMEZONE$/i.test(line)) inZone = true
    else if (/^END:VTIMEZONE$/i.test(line)) inZone = false
    else if (inZone && /^TZID[;:]/i.test(line)) defined.add(line.slice(line.indexOf(':') + 1).trim())
  }
  let changed = false
  const out = lines.map((line) => {
    const m = DATED.exec(line)
    if (!m) return line
    const [, name, params, value] = m
    let p = params
    let utc = false
    const tzid = /;TZID=("[^"]*"|[^;:]*)/i.exec(p)?.[1]
    const zone = tzid?.replace(/^"|"$/g, '')
    if (zone && !defined.has(zone)) {
      const known = ianaZone(zone)
      utc = known === 'UTC'
      // Times in UTC are written so (Z), without a zone
      if (known && known !== zone) p = p.replace(`;TZID=${tzid}`, utc ? '' : `;TZID=${known}`)
    }
    // Only a value that isn't iCalendar's already is changed, so a right one is never touched
    const values = value.split(',')
    const fixed = values.map((x) => {
      const ok = /^\d{8}(T\d{6}Z?)?$/.test(x) || /^P|\//.test(x)
      const f = ok ? { stamp: x, date: /^\d{8}$/.test(x) } : (icalStamp(x) ?? { stamp: x, date: false })
      return utc && /^\d{8}T\d{6}$/.test(f.stamp) ? { ...f, stamp: `${f.stamp}Z` } : f
    })
    const v = fixed.map((f) => f.stamp).join(',')
    // A day without VALUE=DATE: marked (Nextcloud reads it as a time otherwise, and refuses it)
    if (fixed.every((f) => f.date) && !/;VALUE=DATE(?=[;:]|$)/i.test(p)) p = `${p};VALUE=DATE`
    // A time with an offset is now in UTC: no zone then
    if (fixed.some((f, i) => f.stamp !== values[i] && f.stamp.endsWith('Z')))
      p = p.replace(/;TZID=("[^"]*"|[^;:]*)/i, '')
    if (v === value && p === params) return line
    changed = true
    return `${name}${p}:${v}`
  })
  return changed ? out.join('\r\n') : text
}
