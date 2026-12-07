// Saving something that's being written takes a moment, and writing goes on meanwhile. What was saved is
// what was there when the save began: anything typed since still has to be saved. This keeps count.

export interface SaveTracker {
  /** Something was changed */
  edit(): void
  /** A save begins now; the function returned says, once it's done, whether it saved everything */
  begin(): () => boolean
}

export function saveTracker(): SaveTracker {
  let edits = 0
  return {
    edit: () => void edits++,
    begin: () => {
      const at = edits
      return () => edits === at
    }
  }
}
