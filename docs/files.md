# Files, whiteboards and documents

## Files

Files shows your Nextcloud files: browse your folders, **Recent**, **Favorites**, **Shared with you** and
**Shared by you**, as a list or as a grid of pictures, and search by name.

In the grid, each picture shows whole, fitted inside its square by its longer side as Finder does, so a
wide slide or photo isn't cut at the sides; Hubbub asks the server for a preview sharp enough for a Retina
screen. Folders look the same wherever Hubbub lists them (Files, the file pickers, attachments, search): a
light blue folder, with a small white badge on one shared with people (yours or someone else's) or with a
public link.

- **Upload** by dropping files from your computer, or **New → Upload files**. A panel shows how far each
  upload is, with a way to cancel it.
- **Make folders**, rename, move, copy, add to favorites, download, and delete (to Nextcloud's trash).
- **Open** (double-click or <kbd>Enter</kbd>): office documents and whiteboards open for editing
  [inside Hubbub](#office-documents), and everything else in [the file viewer](#the-file-viewer). The kinds
  you chose in **Settings → Files → Opening files** open in
  [this computer's own app](#opening-files-in-your-computers-apps) instead. **Open in Nextcloud** and
  **Open in browser** are in a file's menu.
- **Preview** any file with <kbd>Space</kbd>, as Quick Look does on a Mac: it shows in the viewer whatever
  kind it is and whatever **Open** does for it, office documents too.
- **Share in a conversation**, copy a link, or copy a public link.
- Select a file and press <kbd>Enter</kbd> to open it, <kbd>Space</kbd> to preview it, or <kbd>Delete</kbd>
  (<kbd>⌘</kbd><kbd>⌫</kbd> on a Mac) to delete the files chosen. <kbd>Ctrl</kbd><kbd>Space</kbd> adds a file
  to the files chosen, or takes it away.

**Sharing**: a file's menu (or its share mark) opens the **Sharing** panel. Share with people, groups,
teams, conversations or email addresses as you type; choose view only or can edit (and file drop for a
folder's link), whether they may share it on, until when, and a note. Make public links with a password,
an expiry date and a name. Stop sharing or delete a link.

**Downloads** from the chat and from Files show their progress in the downloads list at the top right (and
on the Dock or taskbar icon). The list keeps the last 50: open one, show it in its folder, or download it
again.

!!! note "What opens straight away"
    **Open** on a download or a mail attachment opens only kinds of files that are safe to look at:
    documents, pictures, sound, video, archives and plain text. Programs, scripts, installers and the like
    are shown in their folder instead.

## Opening files in your computer's apps

A file's menu in Files has **Open in** *the app* (for example **Open in Microsoft PowerPoint** or **Open in
Preview**; **Open in the default app** where Hubbub can't tell the app's name, as on Windows and Linux). It
opens a copy of the file in the app your computer uses for that kind of file. The Office view has the
same button at the top, next to **Download**. **Open with** lists the other apps on your computer that
can open the file (for example LibreOffice, Pages or TextEdit), with the default one marked.

To always open some kinds this way, choose them in **Settings → Files → Opening files**: documents,
spreadsheets, presentations, PDFs, pictures, and sound and video, each **In Hubbub** (as before), **In the
default app**, or in one of the apps on your computer that can open them, listed by name. The list is
read again each time you open Settings, so an app you just installed shows up. If the chosen app is no
longer there, or can't open a particular file of that kind, the file opens in the default app. Text and
Markdown files always open in Hubbub. When a kind opens in the computer's app, its files' menu has **Open
in Hubbub** instead.

**Saving your changes back.** Hubbub watches the copy. When you save it in the other app, a card at the
bottom right says the file changed on this computer:

- **Save to Nextcloud** saves it as a new version of the file (Nextcloud keeps the older versions).
- If someone changed the file in Nextcloud after you opened it, or it was moved or deleted, Hubbub never
  overwrites it: **Save as a copy** puts yours next to it, as "*name* (edited copy)". Later saves go to
  that copy.
- **Throw away changes** deletes the copy on this computer; the file in Nextcloud stays as it is.
- The **×** puts the card away until the next change.

!!! note "The copy on this computer"
    The copy is kept in Hubbub's own folder on this computer, not in Downloads. Copies you didn't change go
    when Hubbub quits. Copies with changes not saved to Nextcloud are kept and offered again the next time
    Hubbub starts. Opening the same file again opens your changed copy rather than the server's. Save your
    work in the other app before you quit Hubbub.

!!! warning "Programs aren't opened"
    Only documents, pictures, sound, video, archives and plain text open in another app. Programs, scripts,
    installers, documents with macros (such as `.docm` and `.xlsm`) and files of kinds Hubbub doesn't know
    could run code on your computer: Hubbub says so and doesn't open them. Download such a file if you trust
    it.

## The file viewer

Files open in Hubbub's viewer, over the whole window: from Files, from a file or picture in a conversation
or its **Shared items**, from a mail's attachments, and from **Recent files** on Today. The bar at the top
says what the file is, how large, when it changed and by whom, and where it is in the list (**3 of 12**),
with **Download**, **Share** (in a conversation, a public link, or a link for people who can see it),
**Open in Nextcloud** (a mail's attachment: **Open on this computer**), **Details** and **Close**.

**Moving between files.** <kbd>←</kbd> and <kbd>→</kbd>, or the big buttons at the sides, go to the previous
and next file; <kbd>Home</kbd> and <kbd>End</kbd> to the first and last. The strip of small pictures at the
bottom shows where you are: click one to jump there. What the arrows step through:

- **Files**: the files of the folder or list shown (**Recent**, a search, …), in its order and filter;
  folders are skipped. When you close the viewer, the list has the last file you looked at chosen.
- **A conversation**: every file and picture shared in it, as **Shared items** lists them, newest last.
- **Mail**: the message's attachments, then those of the conversation's other messages.
- **Today's recent files**: those files.

**Keys.** <kbd>↑</kbd> <kbd>↓</kbd> and <kbd>Page Up</kbd> <kbd>Page Down</kbd> scroll the file.
<kbd>Space</kbd> plays or pauses a video or a sound, and closes the viewer on anything else.
<kbd>⇧</kbd><kbd>←</kbd> and <kbd>⇧</kbd><kbd>→</kbd> go back and forward 10 seconds. <kbd>+</kbd>
<kbd>−</kbd> and <kbd>0</kbd> zoom a picture or a PDF (<kbd>1</kbd>: a picture's actual size).
<kbd>⌘</kbd><kbd>F</kbd> (<kbd>Ctrl</kbd><kbd>F</kbd>) searches in a PDF, text or a table; in the search box
the keys are its own. <kbd>I</kbd> shows **Details**: kind, size, changed, folder, owner, and who it's
shared with. <kbd>Esc</kbd> closes it, back where you were.

What it shows:

| Kind | In the viewer |
| --- | --- |
| Pictures (and SVG drawings) | Fitted to the window. Pinch, ⌘/Ctrl + scroll or the buttons zoom; double-click switches between fitted and actual size; zoomed in, drag to move around. |
| PDF | The pages, with a column of small pages to jump with, zoom, **Page n / N** and search. |
| Video and sound | Played from the server as it streams, so a long one starts at once and can be seeked. |
| Markdown | Formatted, with **Plain text** to see it as written. Links open in your browser. |
| Text, logs and code | In a fixed-width font with line numbers, coloured for common languages. |
| csv | A table (comma, semicolon or tab separated). |
| Word (.docx) and Excel (.xlsx) | The server's picture of the document when Nextcloud can make one; otherwise a read-only preview made in Hubbub (a workbook's sheets as tables, picked above it). **Open to edit** opens it in the office app. |
| Other office documents | The server's picture when it has one; otherwise a card with **Open to edit**. |
| Mail files (.eml) | Like a message in Mail, with its attachments (click one to see it). |
| Zip files | What's inside, folders folded. From a folder in Files, **Extract to this folder** puts the files there. |
| Invitations (.ics) | What's in it, with **Add to calendar**. |
| Contact cards (.vcf) | Who's in it, with **Add to contacts** (one contact opens the new-contact form to check first). |
| Anything else | A card with **Open on this computer** and **Download**. |

!!! note "Large files"
    Text, tables, Word and Excel files up to 50 MB, PDFs and zip files up to 200 MB, and pictures up to
    50 MB are shown; a larger one gets the card with **Download**. Only the first 20 000 lines of a text and
    2 000 rows of a table are shown. Videos and sounds stream, whatever their size.

!!! info "Nothing in a file runs"
    Every file is someone else's. A PDF's scripts never run, an SVG drawing is shown as a picture, Markdown is
    shown without any HTML of its own, a Word document and a mail file are cleaned as Mail cleans a message
    and shown in a frame where nothing runs, and nothing is loaded from the internet. A zip's entry whose
    name would land outside the folder (`../…` or a path from the top) is never extracted, and neither is a
    zip of more than 500 files or 500 MB.

## Office documents

Word, Excel, PowerPoint and OpenDocument files open in the middle of Hubbub's window, from Files and from a
file in the chat, in whichever office app your server has: **Nextcloud Office** (Collabora), **Euro-Office**
or **ONLYOFFICE**. Everyone who has the document open edits along, as on the web. Going back, or the
editor's own close button, saves it and takes you back where you were. **Open in browser** opens it in your
browser instead.

Without an office app on the server, a document offers **Open in browser** and **Download**.

## Whiteboards

With the **Whiteboard** app on your server, whiteboards open inside Hubbub (from Files or from the chat) or
in a window of their own. **New whiteboard** in the message box's attach menu shares a new one in a
conversation. A sun and moon button above a whiteboard switches it between light and dark.

In a call, the **Whiteboard** button puts a board on the stage for everyone in the call who uses Hubbub,
to draw on together, live. See [Calls and meetings](calls.md#during-a-call).

!!! info "Beta"
    The whiteboard on a call's stage is **Beta** in Hubbub 1.0. People in Talk on the web or on their phone
    open the board from the link Hubbub shares in the conversation.

## Offline

Files need the connection: they aren't kept on this computer.
