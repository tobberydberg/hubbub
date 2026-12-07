import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  missingExtensions,
  ruleProblem,
  type MailRule,
  type RuleAction,
  type RuleCondition,
  type RuleField,
  type RuleOp
} from '@renderer/lib/sieve-rules'

// Writing a mail rule: when (all or any of the conditions on who sent it, who it's to, the subject, a
// mailing list, any header, the text or the size), then what (move, copy, mark, star, tag, forward,
// reply, refuse, delete, keep), and whether later rules still run. Several values in a condition are
// one per line, any of them matching.

const FIELDS = [
  { value: 'from', labelKey: 'rules.field.from' },
  { value: 'to', labelKey: 'rules.field.to' },
  { value: 'tocc', labelKey: 'rules.field.tocc' },
  { value: 'subject', labelKey: 'rules.field.subject' },
  { value: 'list', labelKey: 'rules.field.list' },
  { value: 'header', labelKey: 'rules.field.header' },
  { value: 'body', labelKey: 'rules.field.body' },
  { value: 'size', labelKey: 'rules.field.size' },
  { value: 'date', labelKey: 'rules.field.date' }
] as const satisfies readonly { value: RuleField; labelKey: string }[]

type OpOption = {
  value: RuleOp
  labelKey: `rules.op.${'contains' | 'is' | 'matches' | 'regex' | 'exists' | 'over' | 'under' | 'onOrAfter' | 'onOrBefore'}`
}

const TEXT_OPS: OpOption[] = [
  { value: 'contains', labelKey: 'rules.op.contains' },
  { value: 'is', labelKey: 'rules.op.is' },
  { value: 'matches', labelKey: 'rules.op.matches' },
  { value: 'regex', labelKey: 'rules.op.regex' }
]

const opsFor = (field: RuleField): OpOption[] =>
  field === 'date'
    ? [
        { value: 'over', labelKey: 'rules.op.onOrAfter' },
        { value: 'under', labelKey: 'rules.op.onOrBefore' }
      ]
    : field === 'size'
      ? [
          { value: 'over', labelKey: 'rules.op.over' },
          { value: 'under', labelKey: 'rules.op.under' }
        ]
      : field === 'header'
        ? [...TEXT_OPS, { value: 'exists', labelKey: 'rules.op.exists' }]
        : TEXT_OPS

const ACTIONS = [
  { value: 'move', labelKey: 'rules.action.move' },
  { value: 'copy', labelKey: 'rules.action.copy' },
  { value: 'read', labelKey: 'rules.action.read' },
  { value: 'flag', labelKey: 'rules.action.flag' },
  { value: 'tag', labelKey: 'rules.action.tag' },
  { value: 'forward', labelKey: 'rules.action.forward' },
  { value: 'reply', labelKey: 'rules.action.reply' },
  { value: 'reject', labelKey: 'rules.action.reject' },
  { value: 'discard', labelKey: 'rules.action.discard' },
  { value: 'keep', labelKey: 'rules.action.keep' }
] as const satisfies readonly { value: RuleAction['type']; labelKey: string }[]

function newAction(type: RuleAction['type']): RuleAction {
  switch (type) {
    case 'move':
      return { type, folder: '', create: true }
    case 'copy':
      return { type, folder: '' }
    case 'tag':
      return { type, tag: '' }
    case 'forward':
      return { type, to: '', keepCopy: true }
    case 'reply':
      return { type, subject: '', text: '', days: 7 }
    case 'reject':
      return { type, text: '' }
    default:
      return { type } as RuleAction
  }
}

export function RuleEditor({
  rule,
  folders,
  extensions,
  busy,
  onSave,
  onCancel
}: {
  rule: MailRule
  folders: string[]
  /** What the server offers; null when unknown */
  extensions: string[] | null
  busy: boolean
  onSave: (rule: MailRule) => void
  onCancel: () => void
}) {
  const { t } = useTranslation(['mail', 'common'])
  const [r, setR] = useState<MailRule>(rule)
  // The values as typed, one per line
  const [texts, setTexts] = useState(rule.conditions.map((c) => c.values.join('\n')))
  const conditions: RuleCondition[] = r.conditions.map((c, i) => ({
    ...c,
    values:
      c.op === 'exists'
        ? []
        : (texts[i] ?? '')
            .split('\n')
            .map((v) => v.trim())
            .filter(Boolean)
  }))
  const current = { ...r, name: r.name.trim(), conditions }
  const problem = ruleProblem(current)
  const missing = missingExtensions(current, extensions)
  const setCondition = (i: number, patch: Partial<RuleCondition>): void =>
    setR({ ...r, conditions: r.conditions.map((c, j) => (j === i ? { ...c, ...patch } : c)) })
  const setAction = (i: number, a: RuleAction): void =>
    setR({ ...r, actions: r.actions.map((x, j) => (j === i ? a : x)) })
  const listId = `rule-folders-${rule.id}`

  return (
    <div className="mf-editor rule-editor">
      <input
        className="input"
        placeholder={t('rules.name')}
        value={r.name}
        autoFocus={!rule.name}
        onChange={(e) => setR({ ...r, name: e.target.value })}
      />
      <div className="mf-line">
        <span>{t('rules.when')}</span>
        {r.conditions.length > 1 ? (
          <>
            <select
              className="input mf-small"
              value={r.match}
              onChange={(e) => setR({ ...r, match: e.target.value as 'all' | 'any' })}
            >
              <option value="all">{t('rules.all')}</option>
              <option value="any">{t('rules.any')}</option>
            </select>
            <span>{t('rules.ofTheseMatch')}</span>
          </>
        ) : (
          <span>{r.conditions.length ? t('rules.thisMatches') : t('rules.anyMail')}</span>
        )}
      </div>
      {r.conditions.map((c, i) => (
        <div key={i} className="rule-condition">
          <div className="mf-line">
            <select
              className="input mf-small"
              value={c.field}
              onChange={(e) => {
                const field = e.target.value as RuleField
                const ops = opsFor(field)
                setCondition(i, { field, op: ops.some((o) => o.value === c.op) ? c.op : ops[0].value })
              }}
            >
              {FIELDS.map((f) => (
                <option key={f.value} value={f.value}>
                  {t(f.labelKey)}
                </option>
              ))}
            </select>
            {c.field === 'header' && (
              <input
                className="input mf-small rule-header"
                placeholder="X-Spam-Flag"
                value={c.header ?? ''}
                onChange={(e) => setCondition(i, { header: e.target.value.trim() })}
              />
            )}
            <select
              className="input mf-small"
              value={c.not ? 'not' : ''}
              onChange={(e) => setCondition(i, { not: e.target.value === 'not' })}
            >
              <option value="">{t('rules.does')}</option>
              <option value="not">{t('rules.doesNot')}</option>
            </select>
            <select
              className="input mf-small"
              value={c.op}
              onChange={(e) => setCondition(i, { op: e.target.value as RuleOp })}
            >
              {opsFor(c.field).map((o) => (
                <option
                  key={o.value}
                  value={o.value}
                  disabled={o.value === 'regex' && !!extensions && !extensions.includes('regex')}
                >
                  {t(o.labelKey)}
                </option>
              ))}
            </select>
            <button
              className="icon-btn small"
              title={t('common:actions.remove')}
              onClick={() => {
                setR({ ...r, conditions: r.conditions.filter((_, j) => j !== i) })
                setTexts(texts.filter((_, j) => j !== i))
              }}
            >
              <X size={15} />
            </button>
          </div>
          {c.op !== 'exists' &&
            (c.field === 'date' ? (
              <input
                className="input rule-values"
                type="date"
                value={texts[i] ?? ''}
                onChange={(e) => setTexts(texts.map((x, j) => (j === i ? e.target.value : x)))}
              />
            ) : c.field === 'size' ? (
              <input
                className="input rule-values"
                placeholder="5M"
                value={texts[i] ?? ''}
                onChange={(e) => setTexts(texts.map((x, j) => (j === i ? e.target.value : x)))}
              />
            ) : (
              <textarea
                className="input rule-values"
                rows={Math.min(6, Math.max(1, (texts[i] ?? '').split('\n').length))}
                placeholder={
                  c.field === 'from' || c.field === 'to' || c.field === 'tocc'
                    ? t('rules.addressesPlaceholder')
                    : t('rules.textPlaceholder')
                }
                value={texts[i] ?? ''}
                onChange={(e) => setTexts(texts.map((x, j) => (j === i ? e.target.value : x)))}
              />
            ))}
        </div>
      ))}
      <button
        className="link-btn mf-add"
        onClick={() => {
          setR({ ...r, conditions: [...r.conditions, { field: 'from', op: 'contains', values: [] }] })
          setTexts([...texts, ''])
        }}
      >
        <Plus size={13} /> {t('rules.condition')}
      </button>
      <div className="mf-line">
        <span>{t('rules.then')}</span>
      </div>
      {r.actions.map((a, i) => (
        <div key={i} className="rule-condition">
          <div className="mf-line">
            <select
              className="input mf-small"
              value={a.type}
              onChange={(e) => setAction(i, newAction(e.target.value as RuleAction['type']))}
            >
              {ACTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {t(o.labelKey)}
                </option>
              ))}
            </select>
            {(a.type === 'move' || a.type === 'copy') && (
              <input
                className="input"
                list={listId}
                placeholder={t('rules.folder')}
                value={a.folder}
                onChange={(e) => setAction(i, { ...a, folder: e.target.value })}
              />
            )}
            {a.type === 'tag' && (
              <input
                className="input"
                placeholder={t('rules.tag')}
                value={a.tag}
                onChange={(e) => setAction(i, { ...a, tag: e.target.value })}
              />
            )}
            {a.type === 'forward' && (
              <input
                className="input"
                placeholder="name@example.com"
                value={a.to}
                onChange={(e) => setAction(i, { ...a, to: e.target.value.trim() })}
              />
            )}
            <button
              className="icon-btn small"
              title={t('common:actions.remove')}
              onClick={() => setR({ ...r, actions: r.actions.filter((_, j) => j !== i) })}
            >
              <X size={15} />
            </button>
          </div>
          {a.type === 'move' && (
            <label className="share-check rule-sub">
              <input
                type="checkbox"
                checked={!!a.create}
                onChange={(e) => setAction(i, { ...a, create: e.target.checked })}
              />
              {t('rules.createFolder')}
            </label>
          )}
          {a.type === 'forward' && (
            <label className="share-check rule-sub">
              <input
                type="checkbox"
                checked={a.keepCopy}
                onChange={(e) => setAction(i, { ...a, keepCopy: e.target.checked })}
              />
              {t('rules.keepCopy')}
            </label>
          )}
          {a.type === 'reply' && (
            <div className="rule-sub rule-reply">
              <input
                className="input"
                placeholder={t('rules.replySubject')}
                value={a.subject}
                onChange={(e) => setAction(i, { ...a, subject: e.target.value })}
              />
              <textarea
                className="input"
                rows={3}
                placeholder={t('rules.replyText')}
                value={a.text}
                onChange={(e) => setAction(i, { ...a, text: e.target.value })}
              />
              <label className="mf-line">
                <span>{t('rules.onceEvery')}</span>
                <input
                  className="input mf-port"
                  type="number"
                  min={1}
                  max={30}
                  value={a.days}
                  onChange={(e) => setAction(i, { ...a, days: Number(e.target.value) })}
                />
                <span>{t('rules.daysPerSender')}</span>
              </label>
            </div>
          )}
          {a.type === 'reject' && (
            <input
              className="input rule-sub"
              placeholder={t('rules.rejectText')}
              value={a.text}
              onChange={(e) => setAction(i, { ...a, text: e.target.value })}
            />
          )}
        </div>
      ))}
      <datalist id={listId}>
        {folders.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <button
        className="link-btn mf-add"
        onClick={() => setR({ ...r, actions: [...r.actions, newAction(r.actions.length ? 'read' : 'move')] })}
      >
        <Plus size={13} /> {t('rules.actionAdd')}
      </button>
      <label className="share-check">
        <input type="checkbox" checked={r.stop} onChange={(e) => setR({ ...r, stop: e.target.checked })} />
        {t('rules.stop')}
      </label>
      {missing.length > 0 && (
        <p className="imap-note error">{t('rules.unsupported', { extensions: missing.join(', ') })}</p>
      )}
      <div className="mf-buttons">
        {problem && <span className="mf-problem">{problem}</span>}
        <button className="btn btn-tertiary" onClick={onCancel}>
          {t('common:actions.cancel')}
        </button>
        <button
          className="btn btn-primary"
          disabled={!!problem || missing.length > 0 || busy}
          onClick={() => onSave(current)}
        >
          {busy ? t('common:status.saving') : t('rules.save')}
        </button>
      </div>
    </div>
  )
}
