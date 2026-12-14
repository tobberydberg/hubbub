// Names for mail accounts: a label you give an account in Hubbub ("Work", "Personal"), shown instead of
// its address in Mail's sidebar, the From list and All accounts. Only Hubbub knows it; the server doesn't.

/** The longest name kept */
export const ACCOUNT_NAME_MAX = 60

/** A mail account as Mail shows it: the name you gave it, else its address */
export function mailAccountLabel(
  names: Record<string, string> | undefined,
  account: { id: string; email: string } | undefined,
  fallback = ''
): string {
  if (!account) return fallback
  return names?.[account.id]?.trim() || account.email || fallback
}

/** A name as typed, as it's kept: spaces tidied and cut to the longest kept; empty for none */
export const cleanAccountName = (name: string): string =>
  name.replace(/\s+/g, ' ').trim().slice(0, ACCOUNT_NAME_MAX).trim()

/** The names with one account's set (or, empty, taken away) */
export function withAccountName(
  names: Record<string, string> | undefined,
  account: string,
  name: string
): Record<string, string> {
  const next = { ...names }
  const clean = cleanAccountName(name)
  if (clean) next[account] = clean
  else delete next[account]
  return next
}
