// Reading a conversation: which clicks collapse an open message again.

/** What in a message's header bar does something of its own when clicked */
const CONTROLS =
  'button, a, input, select, textarea, label, [role="button"], [role="menuitem"], [contenteditable]'

/**
 * Whether a click on an open message’s header bar collapses it: not a click on one of its buttons
 * or links, and not the end of selecting text in it (`selected`, the window's selection as text)
 */
export function collapsesOnClick(target: EventTarget | null, selected: string): boolean {
  if (selected.trim()) return false
  const el = target instanceof Element ? target : target instanceof Node ? target.parentElement : null
  return !!el && !el.closest(CONTROLS)
}
