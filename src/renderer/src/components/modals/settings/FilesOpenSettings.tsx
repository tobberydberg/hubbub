import { useTranslation } from 'react-i18next'
import { GROUP_EXAMPLE, OPEN_GROUPS, type OpenGroup } from '@renderer/lib/open-outside'
import { usePrefs } from '@renderer/store/prefs'
import { useDefaultApp } from '@renderer/sync/files-outside'
import { Row } from './ui'

// Settings → Desktop → Opening files: which kinds of files Files opens in this computer's own app for them
// (PowerPoint, Preview, …) rather than inside Hubbub. Inside Hubbub unless chosen; plain text and Markdown
// always are. Any file's menu offers the other way too.

export function FilesOpenSettings() {
  return (
    <>
      {OPEN_GROUPS.map((g) => (
        <GroupRow key={g} group={g} />
      ))}
    </>
  )
}

function GroupRow({ group }: { group: OpenGroup }) {
  const { t } = useTranslation('settings')
  const filesOpenOutside = usePrefs((s) => s.filesOpenOutside)
  const set = usePrefs((s) => s.set)
  const app = useDefaultApp(`file.${GROUP_EXAMPLE[group]}`)
  return (
    <Row title={t(`filesOpen.groups.${group}.title`)} sub={t(`filesOpen.groups.${group}.sub`)}>
      <select
        className="setting-select"
        aria-label={t(`filesOpen.groups.${group}.title`)}
        value={filesOpenOutside[group] ? 'computer' : 'hubbub'}
        onChange={(e) =>
          set({ filesOpenOutside: { ...filesOpenOutside, [group]: e.target.value === 'computer' } })
        }
      >
        <option value="hubbub">{t('filesOpen.inHubbub')}</option>
        <option value="computer">{app ? t('filesOpen.inApp', { app }) : t('filesOpen.inDefaultApp')}</option>
      </select>
    </Row>
  )
}
