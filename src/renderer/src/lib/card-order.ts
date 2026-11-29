// The user's own order of things shown side by side (the cards in Today), by id. Things the order doesn't
// know yet (a card that appeared since) come after the ordered ones, in their usual order.

/** Where a card goes: its place in the order, after all of them when it isn't in it */
export function placeOf(order: string[], id: string): number {
  const i = order.indexOf(id)
  return i >= 0 ? i : order.length
}

/**
 * The order after moving `id` to `index` among the cards shown now. Cards that aren't shown now (a widget
 * turned off, invitations when there are none) keep their place relative to the others.
 */
export function moveCard(shown: string[], order: string[], id: string, index: number): string[] {
  const ids = shown.filter((x) => x !== id)
  ids.splice(Math.max(0, Math.min(index, ids.length)), 0, id)
  // Put the hidden ones back right after the card they followed before
  const result = [...ids]
  order.forEach((x, i) => {
    if (result.includes(x)) return
    const after = order
      .slice(0, i)
      .reverse()
      .find((y) => result.includes(y))
    result.splice(after ? result.indexOf(after) + 1 : 0, 0, x)
  })
  return result
}
