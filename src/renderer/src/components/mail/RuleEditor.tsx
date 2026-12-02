import { useState } from 'react'
import { Plus, X } from 'lucide-react'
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

const FIELDS: { value: RuleField; label: string }[] = [
  { value: 'from', label: 'From' },
  { value: 'to', label: 'To' },
  { value: 'tocc', label: 'To or Cc' },
  { value: 'subject', label: 'Subject' },
  { value: 'list', label: 'Mailing list' },
  { value: 'header', label: 'Header…' },
  { value: 'body', label: 'Text of the mail' },
  { value: 'size', label: 'Size' },
  { value: 'date', label: 'Today’s date' }
]

const TEXT_OPS: { value: RuleOp; label: string }[] = [
  { value: 'contains', label: 'contains' },
  { value: 'is', label: 'is' },
  { value: 'matches', label: 'matches (* and ?)' },
  { value: 'regex', label: 'matches the pattern (regex)' }
]

const opsFor = (field: RuleField): { value: RuleOp; label: string }[] =>
  field === 'date'
    ? [
        { value: 'over', label: 'is on or after' },
        { value: 'under', label: 'is on or before' }
      ]
    : field === 'size'
      ? [
          { value: 'over', label: 'is over' },
          { value: 'under', label: 'is under' }
        ]
      : field === 'header'
        ? [...TEXT_OPS, { value: 'exists', label: 'exists' }]
        : TEXT_OPS

const ACTIONS: { value: RuleAction['type']; label: string }[] = [
  { value: 'move', label: 'Move to folder' },
  { value: 'copy', label: 'Copy to folder' },
  { value: 'read', label: 'Mark as read' },
  { value: 'flag', label: 'Star' },
  { value: 'tag', label: 'Add tag' },
  { value: 'forward', label: 'Forward to' },
  { value: 'reply', label: 'Reply automatically' },
  { value: 'reject', label: 'Refuse, with a message' },
  { value: 'discard', label: 'Delete' },
  { value: 'keep', label: 'Keep in the inbox too' }
]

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
        placeholder="Rule name"
        value={r.name}
        autoFocus={!rule.name}
        onChange={(e) => setR({ ...r, name: e.target.value })}
      />
      <div className="mf-line">
        <span>When</span>
        {r.conditions.length > 1 ? (
          <>
            <select
              className="input mf-small"
              value={r.match}
              onChange={(e) => setR({ ...r, match: e.target.value as 'all' | 'any' })}
            >
              <option value="all">all</option>
              <option value="any">any</option>
            </select>
            <span>of these match:</span>
          </>
        ) : (
          <span>
            {r.conditions.length ? 'this matches:' : 'any mail arrives (add a condition to narrow it)'}
          </span>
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
                  {f.label}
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
              <option value="">does</option>
              <option value="not">doesn’t</option>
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
                  {o.label}
                </option>
              ))}
            </select>
            <button
              className="icon-btn small"
              title="Remove"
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
                onChange={(e) => setTexts(texts.map((t, j) => (j === i ? e.target.value : t)))}
              />
            ) : c.field === 'size' ? (
              <input
                className="input rule-values"
                placeholder="5M"
                value={texts[i] ?? ''}
                onChange={(e) => setTexts(texts.map((t, j) => (j === i ? e.target.value : t)))}
              />
            ) : (
              <textarea
                className="input rule-values"
                rows={Math.min(6, Math.max(1, (texts[i] ?? '').split('\n').length))}
                placeholder={
                  c.field === 'from' || c.field === 'to' || c.field === 'tocc'
                    ? 'Addresses, or parts of them: one per line'
                    : 'Text: one per line, any of them'
                }
                value={texts[i] ?? ''}
                onChange={(e) => setTexts(texts.map((t, j) => (j === i ? e.target.value : t)))}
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
        <Plus size={13} /> Condition
      </button>
      <div className="mf-line">
        <span>Then:</span>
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
                  {o.label}
                </option>
              ))}
            </select>
            {(a.type === 'move' || a.type === 'copy') && (
              <input
                className="input"
                list={listId}
                placeholder="Folder"
                value={a.folder}
                onChange={(e) => setAction(i, { ...a, folder: e.target.value })}
              />
            )}
            {a.type === 'tag' && (
              <input
                className="input"
                placeholder="Tag"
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
              title="Remove"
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
              Make the folder when there is none
            </label>
          )}
          {a.type === 'forward' && (
            <label className="share-check rule-sub">
              <input
                type="checkbox"
                checked={a.keepCopy}
                onChange={(e) => setAction(i, { ...a, keepCopy: e.target.checked })}
              />
              Keep a copy here too
            </label>
          )}
          {a.type === 'reply' && (
            <div className="rule-sub rule-reply">
              <input
                className="input"
                placeholder="Subject (optional)"
                value={a.subject}
                onChange={(e) => setAction(i, { ...a, subject: e.target.value })}
              />
              <textarea
                className="input"
                rows={3}
                placeholder="The reply"
                value={a.text}
                onChange={(e) => setAction(i, { ...a, text: e.target.value })}
              />
              <label className="mf-line">
                <span>Once every</span>
                <input
                  className="input mf-port"
                  type="number"
                  min={1}
                  max={30}
                  value={a.days}
                  onChange={(e) => setAction(i, { ...a, days: Number(e.target.value) })}
                />
                <span>days per sender</span>
              </label>
            </div>
          )}
          {a.type === 'reject' && (
            <input
              className="input rule-sub"
              placeholder="Why the mail is refused (the sender gets it)"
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
        <Plus size={13} /> Action
      </button>
      <label className="share-check">
        <input type="checkbox" checked={r.stop} onChange={(e) => setR({ ...r, stop: e.target.checked })} />
        Then stop: later rules don’t run for this mail
      </label>
      {missing.length > 0 && (
        <p className="imap-note error">
          The mail server doesn’t support {missing.join(', ')}: change the rule, or it can’t be saved.
        </p>
      )}
      <div className="mf-buttons">
        {problem && <span className="mf-problem">{problem}</span>}
        <button className="btn btn-tertiary" onClick={onCancel}>
          Cancel
        </button>
        <button
          className="btn btn-primary"
          disabled={!!problem || missing.length > 0 || busy}
          onClick={() => onSave(current)}
        >
          {busy ? 'Saving…' : 'Save rule'}
        </button>
      </div>
    </div>
  )
}
