import { clipboard, Menu, shell, type BrowserWindow, type MenuItemConstructorOptions } from 'electron'
import { mt } from './i18n'

// Electron shows no context menu by default: this adds the usual one, with spelling suggestions,
// clipboard actions and link/image entries.

export function installContextMenu(win: BrowserWindow, isSafeUrl: (url: string) => boolean): void {
  const wc = win.webContents
  wc.on('context-menu', (_event, p) => {
    const items: MenuItemConstructorOptions[] = []
    const section = (entries: MenuItemConstructorOptions[]): void => {
      if (!entries.length) return
      if (items.length) items.push({ type: 'separator' })
      items.push(...entries)
    }

    if (p.isEditable && p.misspelledWord) {
      section([
        ...p.dictionarySuggestions
          .slice(0, 5)
          .map((s): MenuItemConstructorOptions => ({ label: s, click: () => wc.replaceMisspelling(s) })),
        ...(p.dictionarySuggestions.length ? [] : [{ label: mt('context.noSuggestions'), enabled: false }]),
        {
          label: mt('context.addToDictionary'),
          click: () => wc.session.addWordToSpellCheckerDictionary(p.misspelledWord)
        }
      ])
    }

    // Internal links (mentions) are handled by the app itself; only offer real web links
    if (p.linkURL && isSafeUrl(p.linkURL)) {
      section([
        { label: mt('context.openLink'), click: () => void shell.openExternal(p.linkURL) },
        { label: mt('context.copyLink'), click: () => clipboard.writeText(p.linkURL) }
      ])
    }

    if (p.mediaType === 'image' && p.srcURL) {
      section([{ label: mt('context.copyImage'), click: () => wc.copyImageAt(p.x, p.y) }])
    }

    if (p.isEditable) {
      section([
        { role: 'undo', label: mt('menu.undo'), enabled: p.editFlags.canUndo },
        { role: 'redo', label: mt('menu.redo'), enabled: p.editFlags.canRedo },
        { type: 'separator' },
        { role: 'cut', label: mt('menu.cut'), enabled: p.editFlags.canCut },
        { role: 'copy', label: mt('menu.copy'), enabled: p.editFlags.canCopy },
        { role: 'paste', label: mt('menu.paste'), enabled: p.editFlags.canPaste },
        { role: 'pasteAndMatchStyle', label: mt('menu.pasteAndMatchStyle'), enabled: p.editFlags.canPaste },
        { role: 'selectAll', label: mt('menu.selectAll'), enabled: p.editFlags.canSelectAll }
      ])
    } else if (p.selectionText.trim()) {
      section([{ role: 'copy', label: mt('menu.copy') }])
    }

    if (items.length) Menu.buildFromTemplate(items).popup({ window: win })
  })
}
