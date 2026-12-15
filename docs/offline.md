# Working offline

Mail, Calendar, Tasks and Notes stay readable without a connection, also after a restart, and what you
change meanwhile is sent once you're back. There's nothing to turn on: it just works.

!!! info "Beta"
    Offline mode is **Beta** in Hubbub 1.0.

## What's kept on this computer

| Part | Kept |
| --- | --- |
| **Mail** | The last 30 days of every folder except Junk and Trash, with the messages' text, and attachments up to 2 MB. Choose 7, 30 or 90 days, all mail, or none in **Settings → Mail → Offline and security**. Encrypted mail is never kept. |
| **Calendar** | Your calendars from a month back to three months ahead |
| **Tasks** | All your task lists and tasks |
| **Deck** | Your boards, and the cards of the boards you opened |
| **Notes** | Your notes, and what you write in them |

**Not kept, and so not available offline**: the chat, calls, Files, Contacts, and a Microsoft account's
calendars and contacts. Chat messages you write offline are kept, though, until they're sent (see below), and
so is the conversation list, so the sidebar shows when Hubbub starts offline (not the messages themselves).

## What you can do offline

These changes show at once, and wait to be sent, in order, until you're back:

- **Mail**: marking read and unread, starring, moving and deleting. Mail you **send** waits in the
  **Outbox** (it shows in Mail's folders while something waits), and goes out once the server can be
  reached. Read a message there, take it back to edit, or don't send it.
- **Calendar**: new, changed, moved and deleted events, and your answers to invitations.
- **Tasks**: new, changed, ticked-off and deleted tasks.
- **Deck**: new, changed, moved, archived and deleted cards.
- **Notes**: new notes, writing, deleting, favorites and categories. A note written together is merged with
  what others wrote meanwhile.
- **Chat**: messages you send, with their files, wait in the conversation, marked **Waiting to send**, and go
  in the order written. Files are kept as copies on this computer until they're uploaded. See
  [Chat → Without a connection](chat.md#without-a-connection).

Some things need the connection, and say so when you try: opening a message that isn't kept, larger
attachments, making or renaming folders, labels, snoozing, sending later through Nextcloud Mail, attaching
files from Nextcloud, sharing a task list, and moving a task to another list.

## When you're back

- A bar across the window says when you're offline, and Hubbub reconnects as soon as the network is back.
- Each part says when it shows what's kept here: "Offline: this is what's kept on this computer."
- The cloud button at the top right counts the **changes made offline**. Its list shows them, with **Send
  now** and, for one that couldn't be made, the reason and **Try again**.
- A change to something that was changed elsewhere meanwhile isn't made over it. A note is merged when the
  changes are on different lines; otherwise your version is kept as a copy. What couldn't be made is said.
- When the server is busy or asks to wait, the change stays and is tried again later.

## Space and clearing

**Settings → Mail → Offline and security** shows how much room the kept mail takes, and **Clear offline data**
empties it (mail waiting to be sent stays). What's kept for a server goes when you remove the server from
Hubbub.

What's kept is stored in Hubbub's folder on this computer, readable only by your user account, but not
encrypted. See [Privacy and security](privacy.md#what-is-stored-where).
