// Where a call's controls show while you're elsewhere in Hubbub (not in the call view): at the bottom of the
// sidebar (the full widget or a compact one), on the left bar just above your servers, or nowhere.

import type { RailStyle } from '@renderer/lib/rail'

export type CallControls = 'sidebar' | 'rail' | 'off'

/** Where they show: with the dock under the sidebar there's no left bar, so the left bar's go in the sidebar */
export function callControlsAt(chosen: CallControls, railStyle: RailStyle): CallControls {
  return chosen === 'rail' && railStyle === 'dock' ? 'sidebar' : chosen
}
