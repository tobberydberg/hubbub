import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { GROUP_EXAMPLE, OPEN_GROUPS, type OpenGroup } from '@renderer/lib/open-outside'
import { usePrefs } from '@renderer/store/prefs'
import { refreshAppLists, useApps } from '@renderer/sync/files-outside'
import { Row } from './ui'

// Settings → Desktop → Opening files: which kinds of files Files opens in this computer's own apps
// rather than inside Hubbub, and in which: the default app for the kind, or another app on this computer
// that opens it (LibreOffice, Pages, …, as the system lists them). Inside Hubbub unless chosen; plain text
// and Markdown always are. Any file's menu offers the other ways too.

export function FilesOpenSettings() {
  // The apps are asked afresh each time Settings shows this: one may have been installed since
  const [version, setVersion] = useState(0)
  useEffect(() => {
    void refreshAppLists().then(() => setVersion((v) => v + 1))
  }, [])
  return (
    <>
      {OPEN_GROUPS.map((g) => (
        <GroupRow key={g} group={g} version={version} />
      ))}
    </>
  )
}

function GroupRow({ group, version }: { group: OpenGroup; version: number }) {
  const { t } = useTranslation('settings')
  const filesOpenOutside = usePrefs((s) => s.filesOpenOutside)
  const filesOpenWith = usePrefs((s) => s.filesOpenWith)
  const set = usePrefs((s) => s.set)
  const apps = useApps(`file.${GROUP_EXAMPLE[group]}`, version)
  const fallback = apps.find((a) => a.isDefault)?.name
  const others = apps.filter((a) => !a.isDefault)
  const chosen = filesOpenWith[group]
  const value = !filesOpenOutside[group]
    ? 'hubbub'
    : chosen && others.some((a) => a.id === chosen)
      ? `app:${chosen}`
      : 'computer'
  const choose = (v: string): void => {
    const rest = { ...filesOpenWith }
    delete rest[group]
    set({
      filesOpenOutside: { ...filesOpenOutside, [group]: v !== 'hubbub' },
      filesOpenWith: v.startsWith('app:') ? { ...rest, [group]: v.slice(4) } : rest
    })
  }
  return (
    <Row title={t(`filesOpen.groups.${group}.title`)} sub={t(`filesOpen.groups.${group}.sub`)}>
      <select
        className="setting-select"
        aria-label={t(`filesOpen.groups.${group}.title`)}
        value={value}
        onChange={(e) => choose(e.target.value)}
      >
        <option value="hubbub">{t('filesOpen.inHubbub')}</option>
        <option value="computer">
          {fallback ? t('openwith.inDefaultNamed', { app: fallback }) : t('filesOpen.inDefaultApp')}
        </option>
        {others.map((a) => (
          <option key={a.id} value={`app:${a.id}`}>
            {t('filesOpen.inApp', { app: a.name })}
          </option>
        ))}
      </select>
    </Row>
  )
}
