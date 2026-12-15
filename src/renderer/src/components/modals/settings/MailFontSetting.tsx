import { useTranslation } from 'react-i18next'
import { FONTS, SIZES, type FontId } from '@renderer/lib/mail-format'
import { usePrefs } from '@renderer/store/prefs'
import { Row } from './ui'

// Settings → Mail → Writing: the font and size new messages, replies and forwards are written in (and
// sent in; a quoted message keeps its own). Each font's name is shown in that font.

export function MailFontSetting() {
  const { t } = useTranslation(['settings', 'mail'])
  const font = usePrefs((s) => s.mailFont)
  const size = usePrefs((s) => s.mailFontSize)
  const set = usePrefs((s) => s.set)
  return (
    <Row title={t('mailPrefs.font.title')} sub={t('mailPrefs.font.sub')}>
      <span className="mail-font-setting">
        <select
          className="setting-select"
          aria-label={t('mailPrefs.font.font')}
          value={font}
          style={{ fontFamily: FONTS.find((f) => f.id === font)?.stack }}
          onChange={(e) => set({ mailFont: e.target.value as FontId })}
        >
          {FONTS.map((f) => (
            <option key={f.id} value={f.id} style={{ fontFamily: f.stack }}>
              {'name' in f ? f.name : t(`mail:format.fonts.${f.id}`)}
            </option>
          ))}
        </select>
        <select
          className="setting-select"
          aria-label={t('mailPrefs.font.size')}
          value={size}
          onChange={(e) => set({ mailFontSize: Number(e.target.value) })}
        >
          {SIZES.map((px) => (
            <option key={px} value={px}>
              {px}
            </option>
          ))}
        </select>
      </span>
    </Row>
  )
}
