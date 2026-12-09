# Files, whiteboards and documents

## Files

Files shows your Nextcloud files: browse your folders, **Recent**, **Favorites**, **Shared with you** and
**Shared by you**, as a list or as a grid of pictures, and search by name.

- **Upload** by dropping files from your computer, or **New → Upload files**. A panel shows how far each
  upload is, with a way to cancel it.
- **Make folders**, rename, move, copy, add to favorites, download, and delete (to Nextcloud's trash).
- **Open**: pictures open in Hubbub's viewer, office documents [inside Hubbub](#office-documents), and other
  files in Nextcloud, in a window of Hubbub's that's already signed in. **Open in browser** is in a file's
  menu too. A file can also open in [this computer's own app](#opening-files-in-your-computers-apps).
- **Share in a conversation**, copy a link, or copy a public link.
- Select a file and press <kbd>Enter</kbd> to open it, or <kbd>Delete</kbd> (<kbd>⌘</kbd><kbd>⌫</kbd> on a Mac)
  to delete the files chosen.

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

To always open some kinds this way, choose them in **Settings → Desktop → Opening files**: documents,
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

## The picture viewer

Pinch, ⌘/Ctrl + scroll, or <kbd>+</kbd> and <kbd>−</kbd> to zoom; <kbd>0</kbd> fits the window and
<kbd>1</kbd> shows the actual size. Double-click switches between the two. Zoomed in, drag the picture to
move around.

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
