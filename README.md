<p align="center">
  <img src="build/icon.png" width="96" alt="Hubbub icon" />
</p>

<h1 align="center">Hubbub</h1>

<p align="center">
  A Mattermost-style desktop client for <a href="https://nextcloud.com/talk/">Nextcloud Talk</a>, with multi-server support.<br/>
  macOS · Windows · Linux
</p>

![Hubbub: a channel with a thread open](docs/screenshots/chat-light.png)

Hubbub brings your team's chat, calls and calendar from Nextcloud into one desktop app that feels like
Mattermost or Slack. Everything stays on your own Nextcloud server: Hubbub talks to Nextcloud Talk and
Nextcloud's calendar, files and contacts directly, and works side by side with Talk on the web and on phones.

## What it does

### Chat, organized

A sidebar with Favorites, your own categories, Channels, Meetings and Direct Messages, with unread and mention
badges. Replies collapse into threads, and the **Threads** view lists the ones you follow, with a count of
those with new replies. Mentions, reactions, polls, pinned messages, reminders, sending later, slash commands,
message search, and <kbd>Ctrl/⌘</kbd>+<kbd>K</kbd> to jump to any conversation or person.

Mark your **VIPs** (kept as a group in your Nextcloud address book) and let **focus time** hold everything
else back during meetings, calls, Do not disturb or quiet hours, with a summary afterwards.

### Calls

Audio and video calls in any conversation: grid or speaker view, screen sharing, background blur, raised hands
and reactions. The People panel shows who was invited but isn't there yet, so you can ring them. Hide the people
for a larger shared screen, go full screen, or pop the call out into its own window and keep chatting.

![A call with the People panel open](docs/screenshots/call-dark.png)

### Calendar and meetings

Your Nextcloud calendars by day, week, month or as an agenda. Meetings with a Talk conversation get Join and
Open chat, and their conversations are listed under Meetings. Invitations, also those from Microsoft Teams in
your mail, wait in the sidebar with Yes, Maybe and No. Create and edit events with invitations, forward an
invite, and copy a meeting's link and dial-in details to paste anywhere.

**The meeting hub** puts one meeting on a page of its own (Open meeting hub, from the event or from Today):
its notes in Nextcloud Notes, made from a template and found again for each occurrence of a repeating meeting;
the mail and the chat about it; its files and who's coming; and afterwards who joined the call, your action
items and sharing the notes in the meeting's chat or by mail to everyone invited.

![The calendar week with a meeting open](docs/screenshots/calendar-dark.png)

### Your day at a glance

**Follow up** gathers what you said you'd come back to: starred and snoozed mail, chat reminders, a "Follow
up" task list, unanswered invitations and your action items from meeting notes, by when it's due. **Today** brings together your next meeting (with Join call and its hub) and the rest of your meetings, the conversations waiting for you, open invitations, notifications
and recent files. **Activity** shows what happened to your files, shares and calendars, and the notification
center has all of Nextcloud's notifications, not only Talk's.

![The Today view](docs/screenshots/today-light.png)

### Nextcloud built in

Share files from Nextcloud, open them in Nextcloud or straight in Nextcloud Office, or download them. Set your
status and out of office, see people's profile cards, and use your server's AI for summaries, translation and
writing help.

### Mail

Your mail next to the chat, through Nextcloud Mail on your server or straight from your mail server (IMAP and
SMTP; Hubbub can find the settings from your address). Folders, conversations, search with `from:`,
`is:unread`, `has:attachment` and more, saved searches, labels, snooze, archive, junk, drag and drop, right-click
menus, keys for almost everything, and Undo. Messages are shown cleaned and sandboxed, with pictures from the
internet blocked until you show them, and warnings for senders that can't be confirmed and links that go
elsewhere than they say. Write with formatting, pictures and signatures, with suggestions from your contacts,
drafts saved as you go, templates, send later and a few seconds to take a message back; large files go as
a link to Nextcloud instead. Attachments save to
your computer or into Nextcloud; a message becomes a task, an event or a post in a conversation, a thread
becomes a discussion in chat with everyone in it, and chat messages can be mailed as a transcript. Sign and encrypt
with OpenPGP or S/MIME (your keys stay on your computer, or for Nextcloud Mail optionally on the server so its
webmail reads encrypted mail too), signed by default when you have a key, with passphrases kept or asked when
used and recipients' keys looked up if you turn that on; and read encrypted and signed mail with a clear status
of who signed it. Hubbub can be your system's mail app, so email links open in it.

### Files, Contacts, Notes and Whiteboards

**Files**: browse your Nextcloud files, Recent, Favorites and what's shared with you or by you; upload by
dropping files, make folders, rename, move, copy, delete; share with people, groups, conversations or by link,
and manage who has what (view or edit, expiry, password, stop sharing). **Contacts**: your address books and
the people on your server, to message, call, email or invite; add and edit contacts, with suggestions from who
mails you most. **Mail rules**: a Sieve builder in Settings → Mail → Rules, with senders added straight from Contacts.
**Notes**: your Nextcloud Notes in Markdown, saved as you type. **Whiteboards** (Nextcloud Whiteboard) open
inside Hubbub and on a call's stage, so everyone in the call can draw together.

Each part of Hubbub besides the chat (Mail, Today, Threads, Activity, Calendar, Contacts, Files, Notes,
Whiteboard, the AI assistant, Follow up) can be switched off in **Settings → Features**, and the menu bar icon in
**Settings → Desktop**: it then doesn't show anywhere. Settings is grouped by what you think about (Accounts,
Appearance, Notifications, Chat and calls, Mail, Calendar, Search, …) and has a search of its own.

### A real desktop app

Several Nextcloud servers side by side in the server rail. Drag mail, messages, files and people from one
part to another (the left bar's buttons open as you hold things over them). Desktop notifications and badges, a menu bar icon
(the tray on Windows and Linux) with your next meeting, Join, the rest of today, what's unread and your status,
and starting at login. Themes, light and dark. `hubbub://` links that open a conversation, a message or a meeting
from other apps. App passwords are kept in your system's keychain.

<details>
<summary><b>All features</b></summary>

- **Many servers, one app.** Add as many Nextcloud servers as you like. They appear in a server rail on the
  left with unread and mention badges, and you switch with <kbd>Ctrl/⌘</kbd>+<kbd>1…9</kbd>.
- **A familiar sidebar.** Favorites, your own categories, Channels and Direct Messages. Drag conversations
  between categories and sort each category alphabetically or by recent activity. Custom categories are
  stored on the server (Talk _conversation tags_) when available, so they match the Talk web app.
- **Threads.** Replies are collapsed into threads like in Mattermost, with a reply count under the original
  message. Follow threads, and see the ones you follow (including unread ones) in the **Threads** view.
- **Meetings.** Conversations the Calendar creates for events get their own Meetings category with the
  meeting time; past meetings tidy themselves away. You can mark other conversations as meetings too.
- **Group messages.** Direct messages with several people, listed under Direct Messages like in Mattermost
  (Talk's own way of adding people to a one-to-one conversation, so they work in Talk too).
- **Typing indicators.** "Alice is typing…" under the message box, in both directions with Talk on the web
  (when typing privacy in Talk's settings is public, and the server has the High-Performance Backend).
- **Slash commands.** Type `/` for the list: `/away`, `/dnd`, `/status`, `/msg @someone`, `/call`, `/invite`,
  `/join`, `/leave`, `/mute`, `/me`, `/shrug`, `/code`, `/search` and more. Unknown commands are sent as
  messages, so Talk bots still get them; start with `//` to send a message beginning with `/`.
- **Chat.** Markdown, code blocks, tables, @mentions and `:emoji:` with autocomplete, emoticons that turn into
  emoji (`:-)` → 🙂), emoji reactions, quote replies, editing (↑ edits your last message) and deleting. Read
  receipts (✓ sent, ✓✓ read by everyone) when the server shares read status.
- **Polls.** Create one from the message box or with `/poll`, with single or multiple answers and optionally
  hidden results; vote, change your vote and end it right in the conversation.
- **Pinned messages.** Pin a message for a while or until unpinned; it shows in a bar at the top of the
  conversation, which you can hide for yourself.
- **Remind me later** on any message, with a desktop notification when it's time and a list of upcoming
  reminders in the account menu.
- **Send later and silently.** The arrow next to Send schedules a message or sends it without notifying
  anyone. Scheduled messages can be sent now, moved or deleted.
- **Invitations from mail.** Meeting invitations in your Nextcloud Mail inbox or straight from your IMAP server (and in
  other folders you choose), for example from Microsoft Teams, are added to your calendar (the mails stay unread), and everything you haven't answered is listed with
  Yes, Maybe and No.
- **Calendar.** Your Nextcloud calendars next to the chat, by day, week, month or as an agenda, kept in sync
  with Nextcloud Calendar. Meetings with a Talk call join right in Hubbub, and the next one shows in the chat
  sidebar shortly before it starts. Change a calendar's color from its row, and it changes in Nextcloud too.
  Right-click a meeting to forward its invitation ("Forward invite…") to people on your server or by email,
  when its organizer allows it.
- **Files in the chat**: open them in Nextcloud, straight in Nextcloud Office, or download them to your
  computer, from the buttons on a file or its menu.
- **More room in calls**: hide the people under a shared screen or the speaker, or put the call in full screen.
- **Hubbub links** (`hubbub://…`) open a conversation, a message, a person or the calendar in Hubbub from other
  apps; see [Hubbub links](#hubbub-links).
- **Meeting link and details** to copy, from the call (the info button at the top), the calendar and the
  conversation: the link alone, or what, when, where, the link and how to dial in, to paste into a mail.
- **Schedule a meeting** for a conversation into your Nextcloud calendar, inviting everyone in it; the Info
  panel shows the conversation's meetings this week.
- **Important and sensitive conversations.** Important ones notify you even on Do not disturb; sensitive
  ones hide the message text in notifications.
- **Today.** Your day at a glance: meetings with Join, what's waiting for you in the chat, open invitations and
  notifications.
- **Notification center** with all of Nextcloud's notifications, not only Talk's.
- **Activity**: what happened to your files, shares, calendars, tasks and comments, by day, with filters, as
  in Nextcloud's Activity app.
- **Booking pages.** Send a link to one of your Nextcloud Calendar booking pages from the Smart Picker, with
  its next free times. A booking link in a message shows whose page it is, how long, and when they're free.
- **Out of office in one step**: your absence with a message and a stand-in, a mail auto-reply for the days, Do not
  disturb and the days blocked in your calendar, all set (and ended) from one dialog; and others' absence shown to you.
- **Person view**: everything with someone in one panel: mail, direct messages, calls, shared files and meetings.
- **Offer times**: free times from your calendar written into a message or mail, optionally held in your calendar,
  with a booking page's link.
- **Share from Nextcloud Files** and **shared items** per conversation. Files open in Nextcloud (Text,
  Office, the viewer) in a window of Hubbub's, already signed in.
- **Contacts** from Nextcloud Contacts when inviting people, and on their cards.
- **Moderation and breakout rooms.** Lobby, read-only, permissions, moderators, banning, and breakout rooms.
- **Guests and members.** Let guests join with the link, with or without a password; add people, whole groups
  and Teams, or guests by email address; give the conversation a picture or an emoji; and turn off ringing for
  calls in a conversation.
- **Recording and live captions** in calls, when the server has them.
- **AI from your Nextcloud.** Summaries of what you missed and of threads, translating messages, and writing
  help in the message box, with whatever AI your server has set up.
- **Your status and profile cards.** Set Online, Away, Busy, Do not disturb or Invisible with a message like
  "🏡 Working remotely" that clears itself when you choose. Click anyone's name or picture for their card: title,
  company, contact details, status, local time and when they were last active.
- **Link previews** under messages with a link, fetched by your Nextcloud server.
- **Resizable sidebar and side panel** for threads, members, info and search (double-click an edge to reset).
- **Files.** Upload with the paperclip, drag and drop, or paste. Images show inline previews.
- **Find anything.** <kbd>Ctrl/⌘</kbd>+<kbd>K</kbd> jumps to any conversation or person on any server, with
  Unread and Meetings filters; the search bar searches messages.
- **Mark as unread** from any message (or <kbd>Alt</kbd>+click), and drafts are kept across restarts.
- **Calls.** Start or join an audio or video call from any conversation, or call several people at once
  from the + menu, after checking your camera, microphone and speaker (and choosing how the call shows).
  Switch devices during the call, share your entire screen or a single window, blur your background, raise
  your hand, send reactions and add people to a running call. The People panel also lists who was invited
  (the conversation's members and the meeting's invitees, with their answers) but isn't in the call, to ring
  them. Moderators can mute someone from their tile or the People panel (right-click). A call widget in the sidebar shows who is talking; the call view
  shows everyone in a grid or the speaker large, and can pop out into its own window so you can keep chatting
  in the main one. Incoming calls ring within seconds, with Join and Decline. Works together with Talk on the
  web and on phones. Needs a server with the High-Performance Backend; other calls open in the browser.
- **Notifications.** Desktop notifications for direct messages and mentions, which respect each
  conversation's notification level, plus dock/taskbar badges.
- **Themes.** Denim, Sapphire, Quartz, Indigo and Onyx, or follow the system's light/dark setting.
- **Runs in the background.** Tray icon on Windows and Linux, and optional start at login.
- **Secure by default.** Browser-based login with app passwords stored in the OS keychain (see [SECURITY.md](SECURITY.md)).
  Servers with self-signed or company-internal certificates work after you review and trust the certificate.

</details>

## Requirements

- A Nextcloud server with the **Talk** app enabled.
- Some features depend on your Talk version. Hubbub detects what your server supports:

| Feature                                     | Talk version                               |
| ------------------------------------------- | ------------------------------------------ |
| Chat, reactions, favorites, mentions, files | 15+                                        |
| Editing messages                            | 18+                                        |
| Threads and the Threads view                | 22+ (Nextcloud 32)                         |
| Server-synced custom categories             | 24+; older servers keep categories locally |

Notes needs the **Notes** app on the server, and whiteboards the **Whiteboard** app (drawing together at the
same time also needs its collaboration server, which the server's admin sets up). Hubbub shows these only on
servers that have them.

## Install

Download the installer for your system. The links always point to the latest release; older versions and
release notes are on the [Releases page](https://github.com/tobberydberg/hubbub/releases).

| Platform                            | Download                                                                                                                                                                                                      |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| macOS, Apple Silicon (M1 and later) | [Hubbub-mac-arm64.dmg](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-mac-arm64.dmg)                                                                                                  |
| macOS, Intel                        | [Hubbub-mac-x64.dmg](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-mac-x64.dmg)                                                                                                      |
| Windows (x64)                       | [Hubbub-Setup-x64.exe](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-Setup-x64.exe)                                                                                                  |
| Windows (ARM)                       | [Hubbub-Setup-arm64.exe](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-Setup-arm64.exe)                                                                                              |
| Linux AppImage (x64 / ARM)          | [x86_64](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-linux-x86_64.AppImage) · [arm64](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-linux-arm64.AppImage) |
| Debian, Ubuntu (x64 / ARM)          | [amd64.deb](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-linux-amd64.deb) · [arm64.deb](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-linux-arm64.deb)     |
| Fedora, openSUSE (x64)              | [x86_64.rpm](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-linux-x86_64.rpm)                                                                                                         |

> **Not signed by Apple or Microsoft:** Hubbub has no paid code-signing certificate, so your system asks
> before running it the first time.
>
> - **macOS:** open Hubbub once and close the warning, then go to **System Settings → Privacy & Security**,
>   scroll down and click **Open Anyway** next to the message about Hubbub. (Or run
>   `xattr -dr com.apple.quarantine /Applications/Hubbub.app` in Terminal.) Hubbub is signed with its own
>   certificate, so macOS keeps permissions like Screen Recording across updates, and Hubbub only installs
>   updates signed with that same certificate.
> - **Windows:** choose **More info → Run anyway** in the SmartScreen prompt.

**Updates.** Hubbub checks GitHub for new versions on start and every few hours (or via Settings → About →
Check for updates), downloads them in the background and installs them when you click **Restart now** or quit:

- **macOS:** keep Hubbub in your Applications folder; when it runs from a disk image or straight from Downloads,
  it can only tell you that a new version is out.
- **Windows** and the **Linux AppImage:** fully automatic.
- **Linux .deb/.rpm:** installs on **Restart now** and asks for your password, like a package manager.

Then click **Add a server**, enter your Nextcloud address, and approve access in the browser window that opens.
If your server does not allow the browser login, use **Sign in with an app password instead** (create one under
_Personal settings → Security → Devices & sessions_).

## Keyboard shortcuts

| Shortcut                                        | Action                            |
| ----------------------------------------------- | --------------------------------- |
| <kbd>Ctrl/⌘</kbd>+<kbd>K</kbd>                  | Find a conversation on any server |
| <kbd>Ctrl/⌘</kbd>+<kbd>1…9</kbd>                | Switch server                     |
| <kbd>Alt</kbd>+<kbd>↑/↓</kbd>                   | Previous/next conversation        |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>↑/↓</kbd>  | Previous/next unread conversation |
| <kbd>Ctrl/⌘</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd> | Search messages                   |
| <kbd>Ctrl/⌘</kbd>+<kbd>N</kbd>                  | New direct message                |
| <kbd>↑</kbd> in an empty message box            | Edit your last message            |
| <kbd>Ctrl/⌘</kbd>+<kbd>,</kbd>                  | Settings                          |

## Hubbub links

A Hubbub link is a Nextcloud link with `hubbub` in place of `https`. Clicked in another app (a note, a ticket,
a mail, a script's `open` command), it opens Hubbub at that place. "Copy Hubbub link" in a message's or a
conversation's menu makes one.

| Link                                                   | Opens                                  |
| ------------------------------------------------------ | -------------------------------------- |
| `hubbub://cloud.example.com`                           | the server                             |
| `hubbub://cloud.example.com/call/{token}`              | the conversation                       |
| `hubbub://cloud.example.com/call/{token}#message_{id}` | the message in its conversation        |
| `hubbub://cloud.example.com/u/{user}`                  | your direct message with the person    |
| `hubbub://cloud.example.com/f/{fileId}`                | the file, in Hubbub's Nextcloud window |
| `hubbub://cloud.example.com/apps/calendar/…`           | the calendar on that day, at the event |

The server's name (and folder, such as `/nextcloud`) picks the account, and `index.php/` in the path is fine.
A link only shows things: Hubbub asks before it joins a conversation you aren't in or starts a new direct
message, and a link never sends, deletes or calls. A link for a server you haven't added offers to add it.

## Not yet supported

- **Calls without the High-Performance Backend**, end-to-end encrypted calls and calls in federated
  conversations open in your browser.
- Shared locations are shown by name, not on a map.

## Development

You need Node.js 22.12 or newer.

```bash
npm install
npm run mock-server   # optional: a fake Talk server on http://localhost:8686 (login "alice", any password)
npm run dev           # start the app with hot reload
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the architecture, checks and release process.

## Privacy

Hubbub talks only to the Nextcloud servers you add, plus GitHub to check for updates. There is no telemetry or
analytics. Your app passwords are encrypted with the operating system's keychain (Electron `safeStorage`), and
signing out of a server revokes its app password. Drafts and preferences stay on your computer. On Linux,
Chromium downloads spell-check dictionaries from Google the first time they are needed; turn off
**Settings → Desktop → Check spelling** to avoid that.

## Disclaimer

Hubbub is an independent open-source project. It is not affiliated with or endorsed by Nextcloud GmbH or
Mattermost, Inc. "Nextcloud" and "Mattermost" are trademarks of their respective owners.

## License

[Apache License 2.0](LICENSE)
