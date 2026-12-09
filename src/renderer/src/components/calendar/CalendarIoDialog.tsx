import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Download, FileUp, Upload } from 'lucide-react'
import { splitIcs, type ImportItem } from '@renderer/lib/ics-import'
import { formatDate } from '@renderer/lib/calendar-time'
import { setApp } from '@renderer/store/app'
import { useCalendar } from '@renderer/store/calendar'
import { usePrefs } from '@renderer/store/prefs'
import { exportCalendar, importEvents, type ImportResult } from '@renderer/sync/calendar-io'
import { Modal } from '../common/Modal'

// Importing an .ics file into one of your calendars, or exporting a calendar as one.

const close = (): void => setApp({ modal: null })

export function CalendarIoDialog({
  accountId,
  mode,
  file: given
}: {
  accountId: string
  mode: 'import' | 'export'
  /** A file already chosen (a mail's attachment, opened in Hubbub) */
  file?: { name: string; text: string }
}) {
  const { t } = useTranslation(['calendar', 'common'])
  const calendars = useCalendar((s) => s.accounts[accountId]?.calendars)
  const preferred = usePrefs((s) => s.defaultCalendars[accountId])
  const writable = useMemo(() => (calendars ?? []).filter((c) => c.writable), [calendars])
  // Not subscriptions: Nextcloud keeps only a copy of those, and the calendar link is their source
  const all = useMemo(() => (calendars ?? []).filter((c) => !c.subscription), [calendars])
  const choices = mode === 'import' ? writable : all
  const [href, setHref] = useState(
    () =>
      (choices.find((c) => c.href === preferred) ?? choices.find((c) => !c.sharedBy) ?? choices[0])?.href ??
      ''
  )
  const [first] = useState(() => {
    if (!given) return { file: null, error: null }
    try {
      const items = splitIcs(given.text)
      if (!items.length) throw new Error(t('io.noEvents'))
      return { file: { name: given.name, items }, error: null }
    } catch (err) {
      return {
        file: null,
        error: t('io.cantImport', { error: err instanceof Error ? err.message : String(err) })
      }
    }
  })
  const [file, setFile] = useState<{ name: string; items: ImportItem[] } | null>(first.file)
  const [error, setError] = useState<string | null>(first.error)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(0)
  const [result, setResult] = useState<ImportResult | null>(null)

  const choose = async (): Promise<void> => {
    setError(null)
    setResult(null)
    try {
      const picked = await window.hubbub.openIcsFile()
      if (!picked) return
      const items = splitIcs(picked.text)
      if (!items.length) throw new Error(t('io.noEvents'))
      setFile({ name: picked.name, items })
    } catch (err) {
      setFile(null)
      setError(t('io.cantImport', { error: err instanceof Error ? err.message : String(err) }))
    }
  }

  const run = async (): Promise<void> => {
    const calendar = all.find((c) => c.href === href)
    if (!calendar || busy) return
    setBusy(true)
    if (mode === 'export') {
      await exportCalendar(accountId, calendar)
      setBusy(false)
      close()
      return
    }
    if (!file) return
    setDone(0)
    setResult(await importEvents(accountId, href, file.items, setDone))
    setBusy(false)
  }

  const span =
    file && file.items.length
      ? [file.items[0].start, file.items[file.items.length - 1].start]
          .filter(Boolean)
          .map((ms) => formatDate(ms, { year: 'numeric' }))
      : []

  return (
    <Modal
      title={mode === 'import' ? t('io.importTitle') : t('io.exportTitle')}
      onClose={close}
      footer={
        result ? (
          <button className="btn btn-primary" onClick={close}>
            {t('common:actions.done')}
          </button>
        ) : (
          <>
            <button className="btn btn-tertiary" onClick={close}>
              {t('common:actions.cancel')}
            </button>
            <button
              className="btn btn-primary"
              disabled={busy || !href || (mode === 'import' && !file)}
              onClick={() => void run()}
            >
              {mode === 'export'
                ? busy
                  ? t('io.exporting')
                  : t('io.export')
                : busy
                  ? t('io.importing', { done, total: file?.items.length ?? 0 })
                  : file
                    ? t('io.importN', { count: file.items.length })
                    : t('io.import')}
            </button>
          </>
        )
      }
    >
      {mode === 'import' && !result && (
        <>
          <button className="ev-btn light io-choose" onClick={() => void choose()} disabled={busy}>
            <FileUp size={16} /> {file ? t('io.chooseAnother') : t('io.choose')}
          </button>
          {file && (
            <p className="io-file">
              <b>{file.name}</b>:{' '}
              {!span.length
                ? t('io.events', { count: file.items.length })
                : span[1] && span[1] !== span[0]
                  ? t('io.eventsRange', { count: file.items.length, from: span[0], to: span[1] })
                  : t('io.eventsOn', { count: file.items.length, date: span[0] })}
            </p>
          )}
          {error && <p className="error-text">{error}</p>}
        </>
      )}

      {!result && (
        <>
          <label className="field-label">{mode === 'import' ? t('io.into') : t('io.calendar')}</label>
          <select className="input" value={href} onChange={(e) => setHref(e.target.value)} disabled={busy}>
            {choices.map((c) => (
              <option key={c.href} value={c.href}>
                {c.name}
                {c.sharedBy ? ` (${c.sharedBy})` : ''}
              </option>
            ))}
          </select>
          <p className="help">{mode === 'import' ? t('io.importHelp') : t('io.exportHelp')}</p>
        </>
      )}

      {result && (
        <div className="io-result">
          <p>
            {mode === 'import' ? <Upload size={16} /> : <Download size={16} />}{' '}
            {t('io.result', {
              parts: [
                t('io.added', { count: result.added }),
                ...(result.skipped ? [t('io.skipped', { count: result.skipped })] : []),
                ...(result.failed.length ? [t('io.failed', { count: result.failed.length })] : [])
              ].join(', ')
            })}
          </p>
          {result.failed.length > 0 && (
            <ul className="io-failed">
              {result.failed.slice(0, 8).map((f, i) => (
                <li key={i}>
                  {f.title}: {f.error}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Modal>
  )
}
