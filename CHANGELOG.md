# Changelog

All notable changes to Hubbub are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.19.0] - 2026-12-17

### Added

- **Move an invitation's mail to Trash after Yes or Maybe**: a fourth choice in Settings › Mail › Invitations
  and rules, between "after accepting" and "after any answer", so a mail you said No to stays.
- **Several pictures in one message show as a grid**, as in Teams: two by two, as wide as the message
  allows; of three, the third across the full width; of five or more, the first four, the fourth saying how
  many more. Click one to open it in the viewer and step through the conversation's files as before;
  pointing at one shows its name and size, **Download** and **⋯**, and right-click gives the same menu.
  Other files sent with them keep their cards, under the pictures. **Settings → Appearance → Conversations →
  Several pictures in one message** switches back to **File cards**.
- **Unread and Drafts in the chat's sidebar**, under Threads: **Unread** lists every conversation with
  something new, newest first, with a line of its last message, how many are unread and **Mark all as
  read**. **Drafts** lists the messages you started and didn't send, newest first, also those in a thread,
  to go on writing or delete. Threads, Unread and Drafts are in bold while they hold something. **Settings →
  Chat and calls → Sidebar → Unread conversations** can also gather the unread ones in a folding group at the
  top of the sidebar, as on the iPhone. Drafts get a date from now on; those written before show without
  one, last.
- **Private meetings: "When shared"** in the event form, as in Nextcloud's web calendar: **Show all**, **Busy
  only** (people who may only view your calendar, and its public link, see the time as busy, without title,
  place or notes; people who may edit it see everything) or **Hidden** (people you share the calendar with
  don't see it at all, while those booking a meeting with you still see the time as busy). You always see
  everything. Such events have a small lock in the calendar and say so in their panel. A Microsoft 365
  calendar offers Outlook's **Private** instead. Editing an event keeps what's stored unless you change it.
- **Look up an event's address with OpenStreetMap** (off unless you turn it on, in **Settings → Calendar →
  Places**): press Enter in the place, or its search button, and pick one of up to five addresses. The
  place gets the address, and the event keeps its position on the map (iCalendar's GEO, or the location's
  coordinates in Microsoft 365). Only what you typed in the place goes to openstreetmap.org, and only when you
  search; Hubbub keeps to OpenStreetMap's rules (one search a second at most, answers kept for a day) and
  names it in the results.
- **Open in map**: an event's panel and its right-click menu open its place on a map in your browser, at its
  position when it was looked up. **Settings → Calendar → Places → Open places in** chooses OpenStreetMap
  (the default), Google Maps or Apple Maps.
- **Meeting rooms by office**: **Book a room** lists your server's rooms under the office they're in (with
  its address), each with its size, room number, floor and what it has. Narrow them down by size ("6+ people")
  and by video, screen, projector, whiteboard, phone or wheelchair access, or find one by name; rooms busy
  at that time are marked and can't be picked. Rooms come from Nextcloud's Calendar Resource Management.

### Changed

- **Today has no sidebar**: it fills the window, next to the left bar (or, in the dock style, with the
  switcher and dock in the top bar). The chat's sidebar is back as you left it when you go to Chat.
- **Today and Activity have buttons of their own on the left bar**: Today comes first, before Chat, and
  leaves the top of the chat's sidebar. Activity gathers the activity feed, **Follow up**, **Calls** and a way
  to your **Whiteboards** (still in Files too) in a sidebar of its own, and opens where you were last. Its
  red count adds up the calls you missed and what's due in Follow up. Calls leaves the bar, and Activity and
  Follow up leave the chat's sidebar. If you had moved Calls on the bar or under More, Activity takes its
  place; if you had placed Activity yourself, it stays there. A server without Talk shows Today and Activity
  (without Calls) on the bar, as its other parts.
- **Every count on the left bar is red**: unread mail, calendar invitations and the dot for something
  unread were blue; now they're red like mentions and missed calls, on the bar and in the dock. The counts in
  the sidebars are as they were.
- **The reaction buttons sit at the right end of others' messages too** (Standard layout): pointing at
  someone else's message shows the quick reactions, Reply and ⋯ at its right end, as on your own, instead of
  over the sender's name. On a short message they reach past its end, never over the name.
- **Editing a message has the message box's formatting bar**: bold, italic, strikethrough, link, code, quote,
  lists, emoji, the Smart Picker and Offer times, with <kbd>⌘B</kbd>/<kbd>Ctrl+B</kbd> and <kbd>⌘I</kbd>/<kbd>Ctrl+I</kbd>
  as in the message box. **Cancel** and **Save** buttons sit at the end of the bar instead of the "Escape to
  cancel • Enter to save" line; <kbd>Esc</kbd> still cancels and <kbd>Enter</kbd> still saves. Save waits until you change
  something, and Enter on an unchanged message just closes it, so it isn't marked as edited.
- **Mail's list is calmer**: pointing at a mail no longer swaps the sender's picture for a box to tick; the
  row just lights up, and the rows you choose are coloured (⌘-click or Ctrl-click, Shift-click, <kbd>X</kbd>,
  <kbd>Shift</kbd>+<kbd>J</kbd>/<kbd>K</kbd> and select all still choose several, and their pictures get a
  small tick while several are chosen). The unread dot sits beside the middle of the sender's picture. In an
  unfolded conversation each mail is a dot on the conversation's line, big and blue when unread, small and
  grey when read, with the sender and date, and the first words of the mail on a line of their own under the sender
  instead of dotted lines into each one. **Preview of the message** now applies there too: off, one line or two.
- **A shorter right-click menu in Mail**: the everyday actions stay at the top (Reply, Reply all, Forward,
  Mark as read or unread, Star, Labels, Snooze, Move to, Archive, Delete), and the rest is grouped in **Share
  and create ›**, **Junk and blocking ›** and **More ›**, which open beside it. **Labels ›**, **Snooze ›**,
  **Move to ›** and **Copy to ›** open beside it too, instead of in the menu's place, with the same field to
  type part of a name and the same tick boxes, times and **Manage labels…**. As on a Mac or in Outlook, a
  list beside the menu opens when you rest the mouse on its item and switches when you rest on another, and
  crossing other items on the way into the open list doesn't switch it; <kbd>→</kbd> opens one from the
  keyboard and <kbd>←</kbd> or <kbd>Esc</kbd> goes back. Any menu in Hubbub that is taller than the window
  now scrolls instead of running off the screen.
- **A contact's mail rules**: a contact's card lists **Mail rules for** them, the rules that name one of
  their addresses as the sender ("Mail from anna@example.com and 2 others"). **Edit** opens the rule in
  **Settings → Mail → Rules**, ready to change; **Remove** takes them out of the rule. When they're the only
  sender in it, the rule would act on other mail without them, so Hubbub asks before deleting it instead.
- **Large icons in Files show the whole picture**: a wide slide or photo no longer fills its square and gets
  cut at the sides. It fits inside, by its width or its height as Finder does, and Hubbub asks the server for
  a preview twice as large, so it's sharp on a Retina screen.
- **Folders look like folders**: a light blue folder with a darker back tab, as in Finder, wherever Hubbub
  lists folders: Files (large icons and the list), the file pickers, event and Deck attachments, a folder
  shared in a conversation, and search. A folder you share with people, or that's shared with you, has a
  small white badge with a person; one with a public link, a badge with a link. Readable in the dark theme
  and with high-contrast colours too.
- **Pin to the stage**: right-click a person, a shared screen or the whiteboard in a call and choose **Pin to
  the stage** to keep it large, only for you, instead of following whoever speaks. A **Pinned** tag on the
  stage lets go of it again. **Full screen** in the same menu pins it and fills the screen. When several
  people share their screens at once, you now see all of them: the newest on the stage and the others as
  tiles among the people, each of which can be pinned.

- **The call on the left bar, or compact in the sidebar**: while you're elsewhere in Hubbub, the call at the
  bottom of the sidebar is now compact: the conversation, the time, mute, camera, hang up and **Back to
  call** (right-click mute or the camera to pick the device). **Settings → Chat and calls → Calls → During a
  call** brings back the full one, puts the call on the left bar instead (a small card in a green frame
  just above your servers, with the same buttons), or leaves it out. The mini call window's switch has
  moved there too.
- **Your own video comes last in a call's grid**, after the others, and your small floating tile starts in
  the bottom right corner (it started bottom left; if you had moved it to another corner, it stays there).
  **Settings → Chat and calls → Calls → The call view** has both: **Your own video in the grid** (first or
  last) and the corner **Your small tile starts in**. Dragging the tile during a call still moves it and is
  remembered.

- **An update says what it brings, version by version**: Hubbub has always gone straight to the newest version,
  however far behind it is, and now it says so: "You have 0.14.0. This update takes you to 0.18.1." **Settings
  → About** lists what's new since your version, one foldable block per version with the newest open, each
  with a link to its release page. The update bar mentions it when an update brings several versions, with
  **What's new**, and **Check for Updates** in the menu names the versions it includes.
- **Place, Talk and the guest password on one row** in the event form: the place comes first, then the
  **Talk** switch and **Guest password**, so the form is a row shorter; in a narrow window they wrap under the
  place. **Book a room** stays right under it. Editing an event that has both a place and a Talk conversation
  now shows its place (it was hidden), and the event's panel and the agenda show it too.
- **Every event in a calendar you can change can go**: a meeting someone else organizes (an invitation,
  or one you added from a mail) had no Delete, in its panel or its right-click menu. It now has **Remove
  from calendar**, for this occurrence or all of them, as Delete has for your own; it still can't be
  edited. Where it's so, the question says the organizer is told you declined: Nextcloud tells them itself
  when you're among the invited people at an address your account has, and in a Microsoft 365 calendar
  Hubbub declines the meeting first, since removing it there alone tells the organizer nothing. Untick
  **Tell (the organizer) you declined** in the question to remove it without a word to them.

### Fixed

- **The count on Threads stays while Threads has the focus**: it disappeared while the row was selected
  from the keyboard or pointed at, by a rule meant to make room for a conversation's ⋯ button. Rows without
  one (Threads, Unread, Drafts, Follow up) keep their counts.
- **Right-click on a mail in an unfolded conversation** gives the menu for that one mail; it did nothing.
  Right-click on a conversation's row offers Reply, Reply all, Forward and the other actions for one
  message again, for its newest mail, as the reader does.
- **Mark as unread on one mail of a conversation** (picked from the lines under its row) marks only that
  mail, with the reader's button and <kbd>U</kbd>; it marked the whole conversation. The conversation's own
  button in the list still marks all of it. A mail you mark unread while reading is no longer marked read
  again a moment later.
- **Signatures reach Nextcloud Mail for a mail server account it also has**: turning on **Also save the one
  for new messages in Nextcloud Mail** while Hubbub had no signature for that address wiped out the one
  Nextcloud Mail had; Hubbub now takes that one in instead. What you typed just before closing Settings or
  choosing another signature is kept (it was lost), and if saving in Nextcloud Mail fails, a notice says
  so even when Settings is closed. Settings says what goes there: one signature per address, the one for new
  messages, without its name.
- **Contacts shows every card in your address books**: a card with a field Hubbub couldn't read (such as a
  birthday written as text, "circa 1960", which other apps and Nextcloud accept) made its whole address
  book fail, so only the people on your server were left; now just that field is left out. Cards with no
  name are listed by their nickname, company, email address or phone number instead of being skipped, a
  card with a line Hubbub can't read shows what can be read, and one that can't be read at all is counted:
  the list says how many cards in which address book couldn't be read. **All contacts** also lists
  Nextcloud's **Recently contacted** that are no one else there, and not you (marked with a small clock), groups made
  in Apple Contacts show as groups with their members instead of as people, and search finds phone numbers
  however they're written. A large address book may take the server up to two minutes to start sending.
- **People on the server is everyone in Nextcloud's "Accounts"**: a server can limit its sharing search to
  your own groups, and Hubbub listed only the people that search gave (43 of 144, say). Where the server
  lets you read its address book of its users, as Nextcloud's own Contacts does under Accounts, everyone in
  it is listed, without their pictures until you open them, so a large server stays quick.
- **A contact's buttons fit**: Message, Call, Email, Meeting, Mail rule… and Everything with them were
  squeezed into one row, and the longer labels spilled out of their buttons. Each now keeps the width of its
  label and the row wraps instead, on a contact's card, a person's panel and profile cards.
- **The Assistant takes pictures with å, ä or ö in their name**: a picture from a Mac named, say,
  "Skärmavbild höst.png" was uploaded, and then reported as not found, because macOS writes "ö" as an "o"
  with two dots while Nextcloud keeps it as one letter. Hubbub now uses the id the server gives the new
  file, and sends every name it uploads (in chat, mail, Files and the Assistant) in the form Nextcloud keeps.
  A picture chosen for a tool also shows large, whole, with its name and size; click it to see it full size.
- **Yes, Maybe and No on invitations that don't say you haven't answered**: an invitation that lists you
  without an answer at all (no PARTSTAT, which some calendars leave out) had no answer buttons; it now counts
  as not answered yet, as the calendar standard says, and shows them. An event that doesn't list you among
  the invited people still has none.
- **Deleting an event that Nextcloud kept refusing**: Nextcloud keeps a deleted event in its calendar trash
  bin under the event's name, and refuses to delete another event of that name while the first is still
  there; this happened to an invitation added from a mail, deleted, and added again. Hubbub now deletes
  that older copy of the same event from the trash bin for good (only when it's certainly the same event,
  from the same calendar of yours), and then the event, which goes to the trash bin as usual. When Nextcloud
  refuses a delete or a change for any other reason, the notice now gives its reason instead of only
  "HTTP 403". **Settings → Calendar → Deleted events** can also have Hubbub delete Nextcloud events for
  good: they're then taken out of the trash bin straight away and can't be restored. Keeping them in the
  trash bin stays the default.
- **Answering every occurrence of a Microsoft 365 meeting**: the answer now goes to the meeting in the
  calendar it's in, and when Microsoft doesn't find the series under the name Hubbub read with the
  occurrence, Hubbub asks the occurrence for its series again and answers there. When the organizer asked
  for no answers, none is sent, as in Outlook. If an answer still can't be sent, the notice gives
  Microsoft's own error code and message, so it can be looked into.
- **"Show the call window" brings the popped-out call forward again**: from the sidebar, the call button and
  the conversation's header it did nothing when that window was minimised, behind Hubbub's main window or
  behind another app. It now restores it and brings it to the front, as **Back to the call** in the mini call
  window already did.
- **The mini call window's × is always there**: it only showed when you pointed at the window's buttons, as
  the video part (which you drag the window by) never let the pointer through. It now shows faintly at all
  times, and fully when you point at the window.
- **The mini call window stays hidden after its ×**: closing it handed the focus to Hubbub for an instant,
  which counted as coming back, so it could open again right away. It now shows again only once you've been
  back in Hubbub's window, or the popped-out call, for a moment and then leave.
- **An update waiting to be installed no longer holds back a newer one**: Hubbub goes on checking while an
  update is downloaded and ready, and a newer release takes its place, so quitting installs the newest
  version, not the one downloaded first. A check that finds nothing newer, or fails, leaves it ready.
- **The Linux AppImage starts on current distributions without installing libfuse2**: it needed libfuse2,
  which Ubuntu 22.04 and later, Fedora and others no longer install. It now starts with AppImage's static
  runtime, which needs no libfuse2, and the ARM AppImage no longer needs zlib's development package either.
  Where FUSE can't be used at all, such as in a container, start it with `--appimage-extract-and-run`. The
  AppImage is also a little smaller; the first update to this version downloads all of it once.

## [0.18.1] - 2026-12-15

### Changed

- **Ready for versions signed by Apple** (macOS): Hubbub now also installs updates signed with its Apple
  Developer ID, as coming versions will be. Those open without the security warning, as Apple has checked
  them. Keep Hubbub updated to get them automatically; nothing else changes in this version.

## [0.18.0] - 2026-12-15

### Added

- **Chat without a connection**: messages you send offline, or while the server can't be reached, wait in
  the conversation, marked **Waiting to send**, and go by themselves once the server can be reached, in the
  order written. **Edit** puts one back in the message box, **Remove** takes it away. Files added offline
  (picked, dragged in or pasted) are kept as copies on this computer and uploaded from there, so moving the
  original doesn't matter; past about 500 MB of waiting files Hubbub says how much it keeps. Waiting messages
  are kept when you quit, show with a small cloud in the sidebar, and are listed under **Messages** behind the
  cloud button at the top right ("2 messages to Design team"). Started without a connection, Hubbub shows your
  conversations as they were last time (their names, not what was said), so the waiting messages show in their
  conversation; the server's list takes over as soon as it answers.

### Changed

- **Calendars and task lists shared with you** are grouped by the person who shared them, under **Shared
  with me** in the Calendar and Tasks sidebars: people A to Z, each with their calendars or lists A to Z.
  Each person folds on its own (a folded one says how many it holds), and the folding is remembered for each
  server. The owner's name is no longer written beside each calendar, as the heading says it; the lock for
  view only stays.
- **A chat message that couldn't be sent** is no longer lost when you quit. One that failed because the
  connection went is sent again by itself when it's back, without sending it twice if the server got it
  after all; one the server refused stays with the reason, **Try again**, **Edit** and **Remove**, and the
  messages after it to the same conversation wait behind it.
- **Much lighter on the server**: Hubbub asks Nextcloud far less often. With the server's push server
  (notify_push) connected, notifications, mentions and calls come by push, and Hubbub checks for
  notifications only every 5 minutes to be safe (it was every 4 seconds); without it, every 30 seconds, or
  every minute while another app is in use. The conversation list of the server on screen is read every 15
  seconds (it was 10). While the window is hidden or minimised, or the computer hasn't been used for 5
  minutes, Hubbub asks only every 5 minutes (the conversation list every 30 seconds on a server without
  notify_push, so calls still ring), and calendars, statuses, Deck and polls slow down too; showing
  the window, clicking into it or coming back checks at once. A ringing call stops ringing within seconds
  of the caller hanging up.
- **Focus time, calendar by calendar**: calendars added from elsewhere (a calendar link such as Google's,
  iCloud, another CalDAV server) and subscriptions no longer start focus time during their meetings unless
  you switch them on. That's already so for the ones you have, without doing anything. Your own Nextcloud
  calendars and Microsoft calendars still do, and calendars shared with you still follow **Reminders from
  calendars shared with you**. Each calendar's settings have **Focus time in its meetings**, and
  **Settings → Notifications → Focus time** lists **Calendars that start focus time** under **In meetings**,
  with a switch each.

### Fixed

- **Plain-text mail in a dark theme** was drawn as light text on a white card, close to unreadable. It now
  follows the theme.

## [0.17.0] - 2026-12-15

### Added

- **File previews**: the picture viewer is now one viewer for every kind of file. PDFs (pages with a column
  to jump with, zoom and search), videos and sounds (streamed, so they can be seeked), Markdown, text and
  code (with line numbers and colours), csv files and Excel workbooks as tables, Word documents, mail files,
  what's inside a zip (with **Extract to this folder**), invitations (**Add to calendar**) and contact cards
  (**Add to contacts**); anything else gets a card with **Open on this computer** and **Download**. Office
  documents show the server's preview when Nextcloud makes one. <kbd>←</kbd> and <kbd>→</kbd> step through
  the folder or list in Files, everything shared in a conversation, or a mail's attachments, with a strip of
  small pictures at the bottom; the top bar has Download, Share, Open in Nextcloud and Details
  (<kbd>I</kbd>). In Files, <kbd>Space</kbd> previews any file, as Quick Look does on a Mac; double-click
  and <kbd>Enter</kbd> still follow **Settings → Files → Opening files**, and files that used to open in
  Nextcloud in the browser open in the viewer instead. Nothing in a previewed file runs.
- **Mute a conversation**: right-click it (or **…** in the reader) and choose **Mute conversation**. New
  messages in it are marked read and don't notify you, until one is written to you directly (your address
  in To), which unmutes it. Muted conversations show a small crossed-out bell in the list.
- **New mail notifications per account**: under **Settings → Notifications → What you're notified about →
  New mail**, choose for each mail account (Microsoft ones too) **All new mail in the inbox**, **Only VIPs and
  replies to me** or **None**. Unread counts don't change. The **New mail** switch stays as it was, for all
  accounts at once.
- **Buttons on new mail notifications**: **Mark read**, **Archive** and **Reply** right on the desktop
  notification of a new mail; **Reply** opens Hubbub's composer for it. Where the system shows no buttons
  (some Linux desktops), clicking the notification still opens the mail.
- **Where the message shows**: right of the list (as before), **below** it with a split you drag (its height
  is remembered), or **off**, where the list fills Mail and a message opens in a window of its own (click or
  <kbd>Enter</kbd>; <kbd>J</kbd>/<kbd>K</kbd> only move). Choose it in the list's **…** menu or **Settings →
  Mail → Reading → Where the message shows**.
- **Read a message in its own window**: double-click a message in any layout. Reply, forward and the **…**
  menu work there, and a reply or forward opens in a window of its own; <kbd>R</kbd>, <kbd>A</kbd>,
  <kbd>F</kbd> and <kbd>Esc</kbd> work too. Several can be open at once.
- **Block a sender**: right-click a message (or use **…** in the reader) and choose **Block anna@example.com** or
  **Block everyone at example.com**, next to **Report as junk**. Their mail in the folder moves to Junk, and so
  does their new mail: by a rule on your mail server (Sieve, also through Nextcloud Mail's filter server) or
  in Outlook where it can, so other apps see it too, otherwise by Hubbub while it runs. Hubbub asks before
  blocking your own domain or a big mail service such as gmail.com, and never blocks your own address.
  **Settings → Mail → Invitations and rules → Blocked senders** lists them, with **Unblock**.
- **More mail accounts**: add any number of mail accounts besides each server's own, in **Settings → Mail →
  Accounts and names → Add mail account**: Google (Gmail and Workspace), iCloud and Yahoo with an app
  password (a link opens the provider's page for it), Microsoft with the sign-in Hubbub has, Nextcloud Mail,
  or any other address, whose servers Hubbub finds and you can change. Hubbub connects before it adds one.
  An added account works like the others: its folders in the sidebar, All accounts, sending with its own
  From address and signatures, drafts, sending later, notifications, search and reading offline. The same
  page lists every mail account with its name, address and kind; each can be renamed, left out of All
  accounts, shown in every server's Mail or chosen ones, moved up or down, and removed (its mail stays on
  the server).
- **Richer formatting when writing mail**: the composer's toolbar has undo and redo, paragraph styles
  (headings 1–3 and code), font and size, text colour and highlight, alignment, indent and outdent, tables
  (rows and columns added or taken away with a right-click in a cell), a horizontal line and emoji, next to
  bold, lists, links and pictures. In a narrow composer, such as a message in its own window, the buttons
  used most stay and the rest are under **⋯**. <kbd>⌘</kbd>+<kbd>B</kbd>, <kbd>I</kbd>, <kbd>U</kbd>,
  <kbd>K</kbd>, <kbd>Z</kbd> and <kbd>⌘</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> work in the text, and
  <kbd>⌘</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> pastes the text only (<kbd>Ctrl</kbd> on Windows and Linux).
  What's sent keeps its look in Outlook, Gmail and Apple Mail: everything is written into the message
  itself, in fonts every computer has.
- **Font for new messages**: **Settings → Mail → Writing → Font for new messages** sets the font and size new
  messages, replies and forwards are written and sent in. A quoted message keeps its own.
- **Closing a draft asks what to do**: closing a message with something unsaved in it (its X, Esc, its own
  window's close button, or the X on its bar at the bottom of Mail) asks **Save this draft?** with Cancel,
  Discard and Save draft (Enter saves, Esc goes back to writing). An empty message, or one saved and not
  changed since, closes without asking.
- **Label names with spaces**: your own mail server keeps a space in a label's name as `_` ("Project_Y");
  Hubbub now shows it as "Project Y" in the list, the reader, the sidebar, the label menu and Settings.
  **Settings → Mail → Labels → Show _ in label names as spaces** (on by default) turns it off. The label on
  the server stays as it is, and `label:` in the search finds it written either way.
- **Microsoft accounts signed in before this release are asked, once, to sign in again**: Mail shows a
  notice explaining why (to show Outlook's label colours and to make blocked senders an Outlook rule), with
  **Sign in again** and **Not now**, which is remembered for the account. Everything else keeps working
  without it. The Labels page, **Blocked senders** and **Settings → Microsoft 365** keep a small line with
  **Sign in again**.
- **Labels in colour, kept on the server**: a message's labels show as coloured chips in Mail's list (three
  at most, then **+N**) and in the reader. Their colours are kept with your mail: Nextcloud Mail's tags and
  Outlook's categories have their own on the server, which Hubbub now shows and changes; your own mail server
  keeps them where it can (IMAP METADATA), else this computer does. On a new computer the list of labels fills
  itself from the server's folders. **Settings → Mail → Reading → Labels in the list** shows them after the
  subject, on a row of their own, or not at all.
- **Manage labels**: the sidebar's **Labels** shows each label's colour and how many messages have it;
  right-click one to show its mail, rename it, change its colour, mark its mail read or delete it, and **+**
  makes a new one. The new **Settings → Mail → Labels** lists every label of all your mail accounts, one row
  per name, to rename, recolour or delete. Renaming and deleting change the messages on the server too, so
  other mail apps follow; deleting asks first and says how many messages lose the label. The label menu on a
  message finds or makes a label as you type, with colours, and opens **Manage labels…**.
- **Preview of the message**: **Settings → Mail → Reading → Preview of the message** shows one line of each
  message (as before), two lines, or none, for shorter rows with a smaller picture.
- **Mailbox size**: **Settings → Mail → Accounts and names** shows how full each mailbox is, for your own mail
  server and Nextcloud Mail when their server says. From 80% full, a thin bar at the bottom of Mail's sidebar
  shows it, with a warning from 90%.
- **Show a mail as it was sent** in a dark theme: the sun button on a message shows it on white, as the
  sender saw it, and the moon button adapts its colours again. **Settings → Mail → Reading → Colours of
  mail** chooses, in a dark theme, which one mail starts with.
- **Write a message in its own window**: the new pop-out button in the composer's top bar moves the message
  into a window of its own, so you can go to Calendar or Chat while you write, and write several at once.
  Everything in the composer works there. Closing the window keeps the message as a bar in Mail, saved as
  a draft; sending or discarding it closes the window. **Settings → Mail → Writing → Open new messages in
  their own window** opens every new message, reply and forward that way.
- **Several signatures per address, with pictures and formatting**: **Settings → Mail → Signatures** keeps
  any number of named signatures for each address you send from, written in an editor with bold, italic,
  underline, colour, size, links, pictures and alignment, or pasted as HTML. Choose one for new messages
  and one for replies and forwards. **Signature: …** at the bottom of the composer switches it for one
  message, and changing the From address takes that address's. Pictures go inside the mail, so they show
  even when the receiver blocks pictures from the web. Your signature from before is kept as the first
  one; with Nextcloud Mail, the one for new messages is saved there too.
- **Pictures from the web stay inside a pasted signature**: when a ready-made signature is pasted into
  **Settings → Mail → Signatures** (in the editor or its **HTML** view), Hubbub fetches its pictures from the
  web and keeps them inside the signature, as it does with pictures from your computer, so they're sent
  inside the mail and show even where pictures from the web are blocked. PNG, JPEG, GIF and WebP up to 1 MB
  each, made at most 600 pixels wide like pictures from your computer; a picture that can't be fetched stays
  a link, and the editor says so.
- **Name a mail account**: right-click an account in Mail's sidebar and choose **Rename…** to call it "Work"
  or "Personal" instead of its address, in the sidebar, the From list and All accounts (hovering still shows
  the address). The same menu marks the account's inbox read, makes a new folder and opens its settings;
  the name can also be set in **Settings → Mail → Account**. It's only a label in Hubbub.
- **Sender pictures** in Mail's list and reader: your contact's photo or the Nextcloud user's picture, then a
  colleague's from your organisation's Microsoft 365 directory; everyone else gets their initials. Nothing is
  asked of outside services such as Gravatar. **Settings → Mail → Reading → Sender pictures** turns them off
  or chooses the sources. The box to tick a message now shows over its picture under the mouse.
- **Quick buttons on a mail row**: under the mouse, a row of Mail's list shows mark read or unread, star and
  delete (with Undo), stacked at its right edge; they can be reached with Tab too.
- **Replied and forwarded in Mail's list**: ↩ and ↪ by the date show that you replied to or forwarded a
  message (forwarded wasn't shown before). Microsoft 365 mail shows them too, read from what Outlook keeps,
  and replying or forwarding from Hubbub marks the message there as Outlook does.
- **Conversations unfold in Mail's list**: opening one shows its messages as lines under it on a dotted line,
  like Thunderbird, newest first, each with its sender, unread dot, ↩/↪ and time; click one to show it in the
  reader. Click the conversation again to fold it. **Settings → Mail → Reading → Opening a conversation**
  can keep conversations to the reader.
- **Filter and sort Mail's list**, like Outlook: the filter button at the top of the list shows only
  **Unread**, **Starred**, **To me**, **Has files** or **Invitations** (several at once if you like), looking
  through the whole folder, with a chip for each filter on; and puts the **newest** or the **oldest** on top.
  Each folder remembers its filters, also when Hubbub restarts, and the chips and the button show they're on.
  **Group as conversations** moved there from the … menu. The search box knows `to:me` and `is:invitation`
  too.
- **Pull to check for new mail**: at the top of Mail's list, keep scrolling up with the trackpad or wheel
  until the ring is full, and Hubbub looks for new mail. Ordinary scrolling never sets it off.
- **Hide the mini call window without leaving the call**: a **×** in its top right corner (shown when you
  point at the window) hides it; the call goes on. It shows again the next time you leave Hubbub after
  being back in the main window or the popped-out call. Before, only Cmd/Ctrl+W hid it, and only the main
  window brought it back.
- **New in the top bar while the sidebar is hidden**: hide a part's sidebar and its New button moves to the
  top bar, next to the sidebar button, and does the same: New message, New event, New task, New note, New
  board, New contact, New chat, Files' New menu (folder, upload, whiteboard) and the chat's menu (channel,
  direct message, call, browse, category). In a narrow window it shows only its icon.
- **See what Focus held back**: the Focus chip in the top bar has two parts. The left one ("Focus · 5") lists
  what was held back while you focus, with why and since when: chat by conversation (how many, who wrote
  the latest and what), new mail, and invitations and Nextcloud's notifications. Click a row to open it;
  **Clear** empties the list. The gear opens the Focus settings, as the chip did before. The list is kept
  only while Hubbub runs. Invitations and Nextcloud's notifications held back are now counted and summed up
  when focus time ends, too; before, they were dropped.
- **Left bar** in two styles, chosen in **Settings → Appearance → Left bar and list → Style**. **Bar with
  names**, the usual, keeps the apps on a bar at the far left with their names under them (on for new
  users; **Names under the buttons** turns them on or off), the app you're in on a soft blue tile, and your
  servers as round avatars at the bottom with **+** to add one. What you rarely use goes under **More**,
  whose pin puts it back; with everything on the bar there's no More. **Dock under the sidebar** has no bar:
  the server and its switcher (servers and Microsoft 365 hubs) sit at the top of the sidebar in place of its
  own header (Chat's **+** and each app's settings button sit beside the switcher, and the switcher's menu
  has what the header's menu had: Chat settings, Talk in the browser, a new category, signing out), and the
  apps in a dock at its bottom, the first that fit at the sidebar's width in it and the rest under More; with the
  sidebar hidden, the switcher and the dock move into the top bar. In both, right-click a button to move it
  under More or back, up or down, or to customise the bar, and the badges are one style: blue counts, red
  only for missed calls and mentions.
- **Activity in the left bar**: Activity (the list of what happened on your server, in Chat's sidebar) is an
  app of the left bar too. It starts under **More**, in both styles, so your bar stays as it was; move it to
  the bar or into the dock like any app, from its right-click menu or **Settings → Appearance → Left bar and
  list**. It opens the Activity of the server you're in.

### Changed

- **Dark text you colour yourself stays readable while you write in a dark theme**: text you make black, or
  another colour too dark for the theme, shows in a readable light colour in the composer, as the quoted
  message does. The message is sent and saved with the colour you chose.
- **Files open in the viewer**: a file or picture in a conversation, in **Shared items** or in Today's
  **Recent files** now opens in the file viewer instead of Nextcloud in the browser (office documents and
  whiteboards still open for editing), and clicking a mail's attachment previews it there (the open button
  beside it still opens it in this computer's app). In Files' list, <kbd>Space</kbd> previews the file;
  <kbd>Ctrl</kbd><kbd>Space</kbd> now chooses it, or takes it away.
- **The bin button in the composer discards at once**, with Undo for a few seconds, instead of asking first.
- **Settings** lists its pages under the headings Accounts, General, Apps and System, and the larger pages
  (Appearance, Notifications, Chat and calls, Mail and Calendar) are split into sub-pages, listed under the
  page while it's open, such as **Mail → Reading** or **Notifications → Focus time**. Each sub-page shows
  only its own settings, with **Next** at the bottom to go through them. The search shows where a setting is
  as page › sub-page, and Settings opens again on the page, sub-page and place you left it, also after
  quitting Hubbub; a link to a setting from elsewhere still goes straight to it.
- **Newest message on top in a conversation**: the reader now shows a conversation's latest message first.
  To read it from the start as before, choose **Oldest on top** in **Settings → Mail → Reading → Order in a
  conversation**.
- **Events save in the background**: Save closes the form at once and the event shows in the calendar
  straight away, striped with a small spinner (saying what it's doing: sharing the files, creating the
  conversation, inviting), while Hubbub saves it; the top bar says **Saving 1 event**. When it's done a
  message says “Design review saved; 2 people invited” with **Open**. If it fails, the event stays with a red
  edge, **Retry** and **Edit** (the form opens again as you typed it), also listed under the button in the
  top bar; nothing you typed is lost. Changes to an event show in place the same way. In Nextcloud and
  Microsoft 365 calendars, and offline.
- **Delete with Undo**: deleting an event (from its panel or the right-click menu) takes it away at once,
  with **Undo** for 5 seconds before it's deleted; if deleting fails it comes back. It can't be deleted
  twice by clicking again.
- **Drag events at once**: an event moves as soon as you drag it, without holding the mouse button down
  first; before, dragging straight away did nothing and letting go opened a new event where you let go.
  A click still opens the event, **Esc** puts it back, and the new time shows beside the pointer. Grips
  show on an event's top and bottom edges when you hover it.
- **Drag repeating events**: when you let go, choose **This one** or **All of them**; all of them move as
  much, also to another weekday (in Nextcloud and Microsoft 365 calendars).
- **Change the length of all-day events** by dragging their end in the month view and the all-day row.
- Dragging a meeting someone else organizes, or an event in a read-only calendar, shows a not-allowed
  pointer and why it can't move.
- **New events get a Talk conversation**: the new-event form starts with Talk conversation on when your
  server has Talk; switch it off for an event that doesn't need one, or for all new events in **Settings →
  Calendar → Add a Talk conversation to new events**. Changing an existing event is as before.
- **A slimmer event form**: the time fits on one line, with All day at its end; how it repeats, the
  calendar (now with its colour) and the reminder are three small buttons with menus under it; the Talk
  conversation and the people you invite come next, with the password for guests behind a lock button
  (made up for you when you click it, × takes it away; always there where your server asks for one). Every
  row has its icon on the left. The full repeat rule is still under **Custom…**.
- **Unread mail shows with a blue dot** left of the sender in Mail's list, instead of a bar at the row's edge;
  the bar (or bold only) can be chosen in **Settings → Mail → Reading → How unread mail shows**.
- **The sidebar button takes the logo's place in the top bar**: the Hubbub logo and name are gone; the button
  that shows and hides the sidebar is at the left end, right after the window's buttons on a Mac. The search
  stays in the middle.
- **Message layouts get clearer names**: Settings → Appearance → Message layout now offers **Standard (Teams
  style)**, your own messages on the right, first, and **Newsgroup (Mattermost style)**, everyone on the left.
  New users start on Standard; if you used Hubbub before, you keep the layout you had.

### Fixed

- **The sidebar gives way in a narrow window**: a sidebar dragged wide stayed that wide however narrow the
  window got. It now shows narrower when the window is, leaving what's beside it at least 480 px (never
  narrower than its least), and goes back to the width you chose as the window grows. Dragging it in a
  narrow window chooses a new width, as before. The dock's room follows the width it shows at.
- **Adding a link with Enter keeps the linked text**: pressing Enter in the composer's link dialog no longer
  replaces the selected text with a new line.
- **Showing mail with a label in Nextcloud Mail** now shows only that label's mail (the search for a tag
  found every message in the folder).
- **Mail in a dark theme is always readable**: a mail with its own colours for dark mode no longer shows
  light grey text on its white page, colours written in other ways (such as `hsl()` or names like
  "darkslategray") are made readable too, and any text still too faint against what's behind it is made
  readable once the mail is drawn. While you write a reply, the quoted message is readable too; it's still
  sent with its own colours.
- **Designed mail keeps its look**: styles a mail keeps at its start (as most newsletters and Outlook do) were
  thrown away, so such mail showed without its layout and colours. They're now kept, cleaned like the rest.
- **The mini call window shows while the call is popped out**: it now shows whenever neither Hubbub's
  window nor the popped-out call has the focus. Before, a popped-out call that was still partly on screen
  (behind another app, or on another screen) kept it away.

## [0.16.0] - 2026-12-14

### Added

- **Choose where the people go in a call** while a screen, a whiteboard or the speaker is shown large: the
  people button in the call's top bar puts them below the screen (as before), beside it in a column on the
  right, only whoever is speaking in a small box you can drag to any corner, or hides them (as before).
  The small box waits a moment before it turns to someone else, so a short "mm" doesn't move it. The
  choice is remembered; if you had hidden the people, you start on Hidden.
- **Incoming calls over other apps**: when a call rings and Hubbub isn't in front (hidden, minimised, behind
  another app or on another desktop), it shows in a small window on top of your other apps, also over an
  app in full screen, with **Join** and **Decline**, until it's answered or ends; before, you only heard it
  ring. Several calls are listed in it, newest first. It doesn't take the keyboard from the app you're in,
  stays out of your own screen share, opens in the top right corner (below the Reminders window when that is
  there) and remembers where you drag it. With Hubbub in front the call shows in its window as before.
  **Settings → Notifications → Incoming calls show** can leave it to the notification.
- **Unread on the Chat button**: the Chat button in the left bar has a dot when a conversation has unread
  messages, and a number when messages mention you or direct messages are unread, also when you're in
  another part of Hubbub.
- **Block the time in Nextcloud from a Microsoft 365 calendar**: as for a calendar from elsewhere, the
  events of a Microsoft calendar can be copied into one of your Nextcloud calendars as "Busy", with only
  their times (no names, places, notes or people), from today and 60 days ahead, kept in step. Turn it on in
  the calendar's settings, the gear next to it under **Microsoft** in the calendar's sidebar. Events shown
  as free or working elsewhere don't block anything; tentative and away do. The copies are removed again
  when it's turned off, the account is signed out, or the calendar is deleted in Outlook.
- **Block the time in Microsoft 365**, the other way round: busy time from your Nextcloud calendars and
  calendars from elsewhere can be copied into a Microsoft 365 calendar, so colleagues booking a meeting in
  Outlook or Teams see when you're busy. The copies have only their times and a title such as "Busy", are
  private, don't remind and invite nobody. Turn it on in the Microsoft calendar's settings in the calendar's
  sidebar and choose the calendars to copy from. Busy copies are never copied back, so both directions can
  be on together.

### Changed

- **The number on a channel counts the messages that mention you**, not every unread message: three
  mentions among 40 new messages show 3. Direct messages still count every unread message. Muted
  conversations are now bold when something is unread, but never get a number.
- **Saved passwords are locked and read with Electron's newer keychain functions**: nothing changes for you,
  and sign-ins keep working after future Electron updates.

### Fixed

- **The Reminders and mini call windows reopen on the screen you left them on**: with more than one screen,
  they came back on the screen of Hubbub's main window, as Hubbub refused them the permission to be placed
  on another one.
- **Undo brings mail back at once with Nextcloud Mail**: messages moved back with Undo (after archiving,
  deleting or moving them) took a minute or more to show in the list again, as Hubbub didn't ask Nextcloud
  Mail to look at a folder again so soon after the last time. Now it does for a folder it moved mail into.
- **Delete isn't offered on the other person's messages in a one-to-one conversation**: Talk makes both
  people owners there, so Hubbub offered it, but Talk doesn't allow it and the delete failed. Moderators of
  group conversations can still delete others' messages.
- **The actions over a short message stay in view in Teams style**: over a short message of your own, the
  quick reactions and **…** reached past the right edge of the conversation and were cut off. They now open
  toward the middle of the conversation, for your messages and others'.

## [0.15.0] - 2026-12-11

### Added

- **All accounts in Mail**, like Apple Mail's All Inboxes: with two mail accounts or more on a server
  (Nextcloud Mail or a mail server, and Microsoft accounts), the Inbox of every account as one list, newest
  first. Switch it on in **Settings → Mail → Reading → Folders for all accounts**, per server, and choose
  which folders get one: Inbox, Drafts, Sent, Archive, Junk and Trash. They show under **All accounts** at
  the top of Mail's sidebar with their unread counts added up. Each message says which account it's in;
  reading, starring, archiving, deleting, junk, snoozing and replying happen in its own account, also for
  a selection from several, with one Undo. Conversations stay per account, searching looks through every
  account, an account that can't be read leaves the others shown, and it works offline from the mail kept
  on this computer. <kbd>G</kbd> then <kbd>I</kbd> goes to the Inbox of all accounts when it's on.
- **Fold a mail account in the sidebar**: click its name to hide its folders, and again to show them; its
  inbox's unread count stays on the name. Hubbub remembers it.
- **Fold the calendar groups in the sidebar**: click **My calendars**, **Shared with me**,
  **Subscriptions**, **Microsoft** or **Other calendars** to fold the group away, and again to bring it back.
  Hubbub remembers it per server, and the folded calendars' events still show.
- **Move and resize events with the mouse**, as in Apple Calendar and Outlook: drag the top or bottom edge
  of an event in the day or week view to change when it starts or ends, or hold the mouse button down on
  an event and drag it to another time or day (also in the month view and the all-day row). Times snap to
  quarter hours, Esc puts it back, and the invitees are told. Only for events you may change: your own
  meetings, in a calendar you can write to. A repeating event still moves in its Edit dialog.
- **Event reminders stay until you handle them**, like Outlook's and macOS Calendar's: a due reminder goes
  into a small **Reminders** window that floats over your other apps (also when Hubbub is hidden) and stays
  there until you **Snooze** it (5, 10 or 15 minutes, an hour, or until the event starts) or **Dismiss** it.
  Each reminder shows when the event is ("In 5 minutes", "Now", "Started 3 minutes ago"), its time and place,
  **Open** (the event in Hubbub's calendar) and **Join** for an event with a Talk call or a Teams, Zoom,
  Meet or Webex meeting; **Dismiss all** clears the window. Snoozed reminders come back; dismissed ones
  never do, also after a restart. Reminders come from your events' own reminders (Nextcloud's calendars
  and Microsoft 365's, on time to the minute) and from Nextcloud's reminder notifications; the same
  reminder from both is shown once, and dismissing it in Hubbub dismisses Nextcloud's notification too
  (in the browser and on your phone), as dismissing it elsewhere dismisses it in Hubbub. A notification
  still tells you, with **Snooze 5 minutes** and **Dismiss** buttons where the system shows them, and
  clicking it brings the Reminders window forward. **Settings → Notifications → Event reminders stay**
  chooses **Until dismissed** (the default) or **As a notification only**. The window stays out of your
  own screen share.
- **Choose what you're notified about**: **Settings → Notifications → What you're notified about** lists
  each kind with its own switch: messages, incoming calls, new mail, event reminders, new invitations
  (added to your calendar from mail), message reminders ("Remind me"), call recordings, and Nextcloud's
  own notifications of Deck cards, files shared with you, mentions in comments and Text, and everything
  else. The kinds that were there keep your choices; the Nextcloud ones are new and start off (they're in
  the bell's list either way). Each conversation's own level, focus time and VIPs still apply.
- **Every notification says what it is**: "Event reminder", "New mail", "Message", "Mention", "Incoming
  call", "Invitation", … as the subtitle on macOS and before the title on Windows and Linux. Several new
  mails at once are still summed up in one, which now says who they're from.
- **Servers without Talk**: you can sign in to any Nextcloud, with or without Talk, and use what it has:
  Files, Calendar, Contacts, Mail, Notes, Tasks, Deck. Without Talk the server's first button in the left
  bar opens its Today (with Activity and Follow up beside it), and the chat, calls and threads don't show
  for it; Message and Call on people, "Share in conversation", "Discuss in chat" and Talk meetings in
  events are left out there. Today shows no chat card for it, the search at the top doesn't look for
  messages there (nor for mail on a server without any), ⌘K and "New conversation" leave it out, and a link to a conversation on it says there's
  none. Your status needs only Nextcloud's User status app. Settings → Features says which servers don't
  have Talk. If Talk is installed later, the chat appears by itself; if it's removed, the server goes on
  without it.

### Fixed

- **A meeting moved to another time asks for your answer again**, as in Outlook: when its organizer moves
  it, your earlier Yes, Maybe or No no longer stands (you may not be free then) and the meeting waits for
  your answer among your invitations. This counts for invitations from mail and for meetings on your
  Nextcloud, whose organizer's app often passes your old answer on; Hubbub notices those from the time
  the meeting had when it last read your calendar, and sets them to unanswered without telling the
  organizer. When you move a meeting you organize, everyone invited is asked again (rooms keep theirs).
- **Background blur recovers when the graphics card's process restarts** during a call: the camera then
  turned into a black box, and blur stayed broken for the rest of the session, also after turning the camera
  off and on. Hubbub now notices, sends the picture wholly blurred for a moment (never unblurred), and
  loads the blur again (on the processor, for the rest of the session).
- **The initials of people without a camera fit their circle** in the row of people under shared content
  (a screen, a whiteboard); they were sized for the bigger tile and spilled over it.
- **Copy link works in a call's own window**: in a call popped out to its own window, **Copy link** and
  **Copy details** in the meeting info (and other copy buttons there) copied nothing, as the system refuses
  the clipboard to the main window while the call's window has the focus; the "could not copy" message
  showed in the main window behind it. Hubbub now copies through the app itself, and messages such as
  "Link copied" show in the call's window too.
- **Space types a space in a call's own window**: in a call popped out to its own window, Space in the chat
  there unmuted you (push to talk) instead of typing a space.
- **Calendars shared with you no longer remind you**: someone else's calendar shared with you (in Nextcloud
  or Microsoft 365) gave you their reminders, Nextcloud's reminder notifications, and their events in
  Today, Follow up, the meeting strip, the menu bar and your busy status. Now it only shows in the calendar.
  **Settings → Calendar → Reminders from calendars shared with you** turns that back on.
- **Two meetings at the same time both show**: the strip above the chat list showed only one of two
  meetings at the same time; each now has its own strip (up to three, then "and 2 more meetings now").
- **Today's meeting chat stays in the list**: the chat of a repeating meeting set up a while ago carries
  the first meeting's date, so it was taken for one long over and left the list as soon as you opened
  another chat. Hubbub now takes the meeting's time from your calendar, so today's chat stays in Meetings.
- **"Open the calendar" on an invitation in a mail opens the event**: it only went to the calendar, on
  the event's day. It now opens the event itself (at the occurrence the card shows, for a repeating one)
  when your calendars have it, and the day as before when they don't.
- Opening a calendar reminder from the notifications list (the bell) or Today now opens the calendar;
  Hubbub looked for a kind of notification Nextcloud doesn't send, so nothing happened.
- New-mail notifications follow **Notification sound**, and Talk's message reminders follow **Desktop
  notifications**, like the other notifications.

## [0.14.0] - 2026-12-10

### Added

- **Open files in your computer's own apps**: a file's menu in Files has **Open in** _the app_ (for
  example **Open in Microsoft PowerPoint**, or **Open in the default app** where the app's name can't be
  told), and the Office view has the same button. **Settings → Files → Opening files** chooses, for
  documents, spreadsheets, presentations, PDFs, pictures, and sound and video, whether they open in Hubbub
  (as before) or in the computer's app; text and Markdown always open in Hubbub. When you save the file in
  the other app, Hubbub offers to save the changes to Nextcloud as a new version, never over a version
  someone else saved meanwhile (then it can save yours as a copy next to it). Programs, scripts and
  documents with macros are never opened.
- **Deck**: Nextcloud Deck's kanban boards in a part of their own in the left bar, when the server has the
  Deck app (on by default; Settings → Features turns it off). The sidebar lists your boards in their colours
  (archived ones behind **Archived boards**), to make, rename, recolour, archive or delete. A board shows its
  lists side by side with their cards: tags, due date, people, comments. Add cards and lists, drag cards into
  place or to another list, or move them from the keyboard (arrow keys between cards, Alt with an arrow to
  move one). A card's details: title, done, list, due date, tags, who it's assigned to, a Markdown
  description written as in Notes, and comments; archive or delete it. Cards can be made, changed, moved and
  deleted offline, and a change never overwrites one made elsewhere meanwhile. Sharing a board and
  attachments open in Deck in Nextcloud.
- **Deck's boards in Calendar and Tasks, or not**: **Settings → Calendar → Tasks → Show Deck boards in
  Calendar and Tasks** is Deck's own setting (the same as in Deck on the web, so it counts for your phone too), and a
  board's menu in Deck leaves one board out. A board shown in Tasks says it's from Deck and opens it there;
  its cards can be ticked off in Tasks (Hubbub marks them done in Deck), and a card clicked in the calendar
  opens in Deck. Before, a Deck board in Tasks only said it was "view only".
- **Collapse a message again in a conversation**: an earlier message you opened in a conversation can be
  collapsed back to its line with a click on its header bar, as in Gmail and Outlook. Clicks on the
  bar's buttons and links still do what they did, and selecting text in it doesn't collapse anything.
  From the keyboard, the message's date is the button that collapses it.
- **Quoted text folds away**: the earlier messages quoted at the end of a reply are hidden behind **Show
  quoted text** (and **Hide quoted text** to fold them again), so a long chain of replies no longer buries
  what was just written. Hubbub knows the quotes of Gmail, Outlook, Apple Mail, Thunderbird, Nextcloud Mail
  and its own, and the "> " lines of plain text. Answers written between the quoted lines stay as they
  are, a forwarded message is never hidden, and a message that is all quote is shown in full.
- **Reading mail follows a dark theme**: in a dark theme (Indigo, Onyx, Cleura AI Night) a message is no
  longer a white page: it takes the theme's background and text colour, as writing already did. Colours
  in the mail that would be too dark to read become lighter (keeping their hue), and black and grey text
  takes the theme's colour. A mail with a design of its own, such as a newsletter with coloured
  backgrounds, is still shown as it was made, on white.
- **Choose when a message is marked read**: Settings → Mail → **Mark messages read** offers **Right away**,
  **After 3 seconds** (the new default), **After 10 seconds** and **Manually**. The seconds count only
  while the message stays open on screen and Hubbub's window is in front, so flicking through messages
  no longer marks them all read. If you had chosen not to mark messages read when opened, that stays;
  the old "when opened" becomes 3 seconds.
- **Signatures in Nextcloud Mail, from Hubbub**: with Nextcloud Mail as the mail account, Settings →
  Mail now lists its sender addresses (the account's own and its aliases) and lets you change their
  signatures, saved in Nextcloud Mail. With a mail server (IMAP), changing a sender address's signature
  offers **Also save in Nextcloud Mail** when Nextcloud Mail has an account or alias with that same
  address, so both sign the same.
- **Add a mail's calendar files to your calendar**: every calendar file in a mail now gets its own card,
  also several in one mail and those inside a forwarded message. The first two show, and **N more
  invitations in this mail** shows the rest. **Add to calendar** asks which of your calendars (the one for
  new events is chosen first) and adds the event as it is, also one you aren't invited to, without telling
  the organizer anything. An event your calendars already have is updated where it is, never added twice,
  and the card says what happened.
- **Open files in the app you choose**: **Settings → Files → Opening files** now lists, for each kind of
  file, the apps on this computer that can open it (for example LibreOffice, Pages or TextEdit next to
  Word), as well as **In Hubbub** and **In the default app**. A file's menu in Files has **Open with**,
  listing the same apps with their icons. The list is read again whenever Settings opens, so an app you
  just installed shows up; if a chosen app is gone or can't open a particular file, the file opens in the
  default app. On macOS the apps come from the system's own list; on Windows and Linux from the registry
  and the desktop's app list.
- **Open a mail's attachment where you want**: **Open** on an attachment now asks where: **Open in Hubbub**
  for a calendar file (Calendar's import, to add its events to the calendar you choose) or a picture (the
  viewer), **Open in** _the default app_ (such as Calendar or Outlook for a calendar file), or **Open
  with** another app on this computer that can open it. Clicking a calendar file's name asks the same.
- **Quoted text folded or shown, as you like**: **Settings → Mail → Quoted text** chooses whether the
  earlier messages quoted at the end of a reply are **Folded** behind **Show quoted text** (the default)
  or **Shown** in full. Either way, the button under the message folds or shows them.
- **Share a Deck board from Hubbub**: **Share** in a board's heading or menu lists whom the board is shared
  with (people, groups and teams, where the server has teams). If you may manage the board, add people,
  groups and teams from the same search as sharing a file, tick what each may do (**Can edit**, **Can
  share**, **Can manage**), or stop sharing with them. Others see whom it's shared with and what they may
  do.
- **Attachments on Deck cards**: a card's details list its attachments with a picture or the file's kind,
  its size, who attached it and when. Click one to open it as Files does (in Hubbub's viewer, the server's
  office app, or this computer's app, as chosen in Settings); its menu also opens it the other way,
  downloads it, or takes it off the card (the file stays in Files). Add files with **Upload** (or drop them
  from the computer onto the attachments) and **From Files** (or drag a file there from Files). A file too
  big for one upload says so, and how to attach it from Files instead. Older attachments Deck keeps itself
  are downloaded.
- **A Deck board's tags, from Hubbub**: **Tags…** in a board's menu, or **Edit tags** under a card's tags,
  lists the board's tags to rename (where the name is written), give another colour, or delete (asks first,
  saying how many cards have it), and makes new ones. Changes show at once on every card with the tag. For
  those who may manage the board.
- **Move a Deck board's lists**: drag a list by its heading to another place, or from the keyboard with the
  handle beside its name (← and →; a screen reader hears where it went), or **Move left** / **Move right**
  in its menu. The menu also sets or unsets the board's **Done list**: Deck marks the cards in it done, and
  those moved into it later. For those who may manage the board.
- **Company directory for Microsoft 365 accounts**: a work or school account has a **Company directory**
  switch in **Settings → Microsoft 365** (off at first, also for accounts already signed in; not offered for
  personal Outlook.com accounts). Turned on, Hubbub asks you to sign in again to allow reading the
  organization's directory (User.ReadBasic.All) and the people you work with (People.Read). Your
  organization's administrator may need to grant consent for these first; if Microsoft refuses the sign-in
  for that reason, Hubbub says so and offers to turn the directory off again, and the account keeps working
  as before. The help for registering the app lists the two permissions.
- **Your organization's directory in Contacts**: with the company directory on, Contacts' sidebar has
  **_Organization_ directory** next to the account's own contacts. It lists everyone by name, more as you
  scroll (a large organization is never read all at once), and finds people by name or address as you type.
  Someone's card shows their picture (or initials), address, and for the people you work with their job
  title, department, office and phones; from it you can write to them, invite them to a meeting, and message
  or call them when they're on your Nextcloud server too. Read-only.
- **Suggestions from the directory**: writing mail (To, Cc, Bcc), inviting people to an event and Find a
  time also suggest the people you work with and others in your organization's directory, after your own
  contacts, each address once. Hubbub waits while you type, and waits longer when Microsoft asks it to.

### Changed

- **Microsoft 365 has its own page in Settings**: what was a section at the bottom of Accounts is now
  **Settings → Microsoft 365**, in three parts: **App registration** (the Application (client) ID and
  tenant from Microsoft Entra, typed once and kept on this computer), **Sign in** (where the account
  shows, its parts, and **Sign in with Microsoft**) and **Signed-in accounts**. Accounts you already
  signed in with stay as they are, and their registration is filled in for you. The page sits just above
  **About**.
- **Settings are on the page of the part they're about**: Accounts now holds only your servers. The mail
  account (Nextcloud Mail or your mail server, with its IMAP and SMTP settings), sender addresses and
  signatures are at the top of **Settings → Mail**, under **Account**. **Calendars from elsewhere** and
  **Your email addresses** are in **Settings → Calendar**, which also has a **Tasks** section for showing
  tasks and Deck's boards in the calendar. **Opening files** moved from Desktop to a new **Settings →
  Files** page. Links and buttons that opened the old places open the new ones, and the search in Settings
  finds everything where it is now.
- **A shortcut to the settings of the part you're in**: a small gear at the right of the sidebar header in
  Mail, Calendar, Contacts, Files, Notes, Tasks, Deck and the Assistant opens Settings at that part's
  settings; right-clicking a part's button in the left bar offers the same (**Mail settings…**, **Calendar
  settings…**, …), and the chat has **Chat settings…** in the menu under the server's name.

### Fixed

- **A draft from a removed Microsoft account no longer retries forever**: a message being written from a
  Microsoft account that has since been removed tried to save its draft again and again. It now says the
  account is gone and to choose another address under From, and keeps the message on this computer.
- **The right initials for people without a picture**: where someone hasn't uploaded a picture, Nextcloud
  draws one with letters that can be out of date or taken from the user's id (a "C", a "2"). Hubbub now
  shows such people with the initials of their name instead, in conversations, the sidebar and calls.
- **A mail server can be set up with sending in one go**: adding a mail server (IMAP) together with a
  server for sending (SMTP) for the first time failed at **Test connection** with "Reading works, but
  sending doesn't: No mail server is set up", and so couldn't be saved either. The test for sending looked
  for settings already saved, which a first setup doesn't have. It now uses what's in the form. It also
  signs in to the server for sending as the user name in the form, not the one saved before, when that was
  changed.
- **Clearing the server for sending works**: with the name of the server for sending emptied, **Test
  connection** and **Save** answered "Invalid server name for sending" instead of taking it as mail
  without sending.
- **Mail stays in the left bar when you change its account**: switching Settings → Mail → Mail account
  between Nextcloud Mail and a mail server (IMAP) made the Mail icon disappear while Hubbub asked the
  server again whether there is mail to show, which on a busy server could take a long while. The icon now
  stays while it asks, and goes only if the new choice has no mail.
- **Adding an invitation from mail no longer answers the organizer**: an invitation from mail that
  Hubbub put into your calendar (by itself, or with **Add to calendar**) made Nextcloud mail the organizer
  a "needs action" answer, which Outlook shows as accepted, despite Hubbub's care to save it quietly. Your
  real answers still reach the organizer.
- **Calendar files in mail show the right date**: the card of a calendar file in a mail could show a date
  years in the past. It read the first start in the file, which is often the start of a time zone's rules
  (1601 in Outlook and Teams, 1970 in Google and Thunderbird) or the first meeting of a series that began
  years ago. The card now reads the event itself, in the time zone it names (also Outlook's Windows names
  such as "W. Europe Standard Time", when the file doesn't define them), all-day events by their date, and
  for a repeating meeting shows its next time, marked as repeating; **Add to calendar** adds the whole
  series. Dates written in other ways than calendars expect (2026-12-15T10:00:00, a day without its mark)
  are set right before the event is added, and a zone the file only names is added by the name Nextcloud
  knows, so the event isn't hours off in your calendar.

## [0.13.1] - 2026-12-09

### Fixed

- **Mail through Nextcloud is much lighter for the server**: each time Hubbub asked Nextcloud Mail to fetch
  new mail, the server answered with every message in the mailbox, which took hundreds of MB of its memory
  for a large one. Hubbub now says what it already has, as Nextcloud's own Mail page does, so the answer is
  only what's new. It also asks less often while Mail isn't on screen (about every four minutes, not every
  two), the parts that ask (new mail, invitations, contact suggestions) share one request, and after a
  failure Hubbub waits longer and longer (up to half an hour) before trying again.
- **An invitation the calendar refuses is no longer sent again every five minutes**: when the calendar
  already had the meeting under another name, Hubbub tried to add it again at every check, for as long as
  the mail was recent. It now finds the meeting whatever its file is called (also where the server itself
  says where it is) and updates it there; and an invitation the calendar refuses for good is left alone,
  noted once, and can still be applied from its mail.

### Changed

- **Mail servers see "Hubbub" and its version**: over IMAP, Hubbub introduced itself with the name of the
  library it uses, so an administrator couldn't tell which app a connection came from.
- **Updated parts**: Electron 45.5 and the mail library (imapflow 2.12.2).

## [0.13.0] - 2026-12-08

### Added

- **When something goes wrong, Hubbub no longer goes blank**: a part of the window that fails (the chat,
  Mail, the calendar, the sidebar, a dialog…) shows "Something went wrong here" with **Reload this part**
  and **Copy details**, while the rest keeps working. A window that crashes outright is loaded again by
  itself.
- **A log, and diagnostics to send along**: Hubbub keeps a small log of what went wrong on this computer
  (at most 5 MB, in its own folder). Passwords, tokens, cookies, messages and mail are never written to
  it. **Settings → About → Export diagnostics…** saves one text file with Hubbub's version, your system,
  the features that are on, your servers' versions and the recent log — without server addresses or your
  names unless you tick the box — and **Open log folder** shows the log itself. Nothing is sent anywhere.
- **Every keyboard shortcut in one place**: ⌘/ (Ctrl+/), or **Help → Keyboard Shortcuts**, shows all of
  Hubbub's keys, grouped by where they work, with a search ("archive", "new event", "⌘K"), and written as your
  system writes them (⌘⇧F on a Mac, Ctrl+Shift+F elsewhere). In Calendar, Tasks and Notes, ? shows that
  part's keys first.
- **Keys for Calendar, Tasks and Notes**, as Mail has them, while you're not typing. Calendar: T for today,
  J/K or ←/→ to go back and forth, D, W, M and A for day, week, month and agenda, C for a new event. Tasks: C
  for a new task, J/K to go through the tasks, X to tick one off (or on), # or Delete to delete it (Hubbub
  asks), Esc to close its details, [ and ] for the previous and next view or list, and G then A, T, U, I or C
  for All, Today, Upcoming, Important or Completed. Notes: C for a new note, / to search, J/K for the next and
  previous note, # or Delete to delete the open one (Hubbub asks).
- **Help for Hubbub**: **Help → Hubbub Help** opens Hubbub's documentation on the web: getting started
  (installing, opening it the first time, what your server needs), every part of Hubbub, accounts and
  Microsoft 365, working offline, every setting, the keyboard shortcuts, privacy, troubleshooting, what's
  Beta and what's not there yet, and a page for administrators.
- **What Hubbub keeps on this computer says which version wrote it**: message drafts, files waiting in a
  message box, note drafts and the index of what's kept for offline use now carry a version, so a later
  Hubbub can update them safely. Anything there that isn't in the shape expected is left out, instead of
  breaking the window later.
- **Every change is tried in a running Hubbub first**: an automatic test now starts Hubbub on Linux, macOS
  and Windows against a stand-in Nextcloud, signs in, opens a conversation, sends a message and opens
  Settings, and fails on any error along the way.
- **Fewer untested corners**: the automatic checks now measure how much of Hubbub the tests cover, and fail
  when that drops for the parts that send, keep or replay what you wrote.

- **Dialogs work from the keyboard**: a dialog starts in its first field, Tab and Shift+Tab stay inside it,
  Escape closes it (only the top one when one opened another), and the focus goes back to the button that
  opened it. Screen readers read its title and text.
- **Menus work from the keyboard**: a menu opens on its first item; the arrow keys, Home and End move
  through it, typing the start of an item's name jumps to it, Enter or Space chooses, and Escape or Tab
  closes it and puts you back where you were. Screen readers know them as menus, with ticks read out.
- **You can see where the keyboard is**: everything Tab reaches shows the same clear ring, also on the
  sidebars and in dark themes. With **Reduce motion** on in your system settings, nothing in Hubbub slides,
  fades or pulses any more (spinners still turn, slower). In Windows' high contrast mode, buttons,
  switches, chosen rows and the focus stay visible. Grey secondary text in the light themes (times,
  hints, previews) is a little darker, so it's easy to read.
- **Moving around by keyboard**: F6 and Shift+F6 go from one part of the window to the next (header,
  servers, sidebar, the middle, the right panel). The messages of a conversation and the mail list can be
  reached with Tab and walked with the arrow keys, and a message's actions show while you're on it. Screen
  readers hear toasts and new-message notifications, and know the sidebar and the switches in Settings by
  name.

- **A push relay for the phone apps** (`push-relay/`): the service that passes your Nextcloud server's
  notifications on to Apple and Google, so the Hubbub apps for iPhone and Android can show messages and
  ring for calls while they are closed. Notifications stay encrypted for your phone all the way: the
  relay, Apple and Google never see what they say. It comes as a container image and a Helm chart for
  any Kubernetes cluster, with a guide for running it and one for the phone apps. The connection to
  Apple and Google is ready but switched to a test mode until Hubbub's developer accounts exist.

- **Hubbub in Swedish**: **Settings → Appearance → Language** puts Hubbub in English or Swedish at once,
  without a restart; "Use system language" (the default) is Swedish when your computer's is. Dates, times
  and the first day of the week follow the language and your region: a 24-hour clock and weeks from Monday
  in Swedish, and in English on a Swedish computer.
- **Beta badges**: the parts that are Beta in Hubbub 1.0 (Microsoft 365 accounts, working offline, the shared
  notes editor, S/MIME keys kept on the server, the Assistant's tools and the whiteboard on a call's stage)
  carry a small **Beta** badge where you turn them on or first meet them. It says what Beta means, and opens
  the guide's list of what's Beta.

- **Your own calendars, made and shared in Hubbub**: the **+** beside My calendars makes a new calendar (a name
  and a color). Each calendar's settings (the gear on its row) rename it, change its color, share it with
  people, groups or teams — each to **view only** or to **edit** — stop sharing, make a public link (to copy,
  or to open its web page) and delete the calendar (into Nextcloud's trash bin). People you share with see it
  at once: Nextcloud has nothing for them to accept. Your shared and published calendars show a small sign.
- **Calendars shared with you are clearer**: under **Shared with me**, with their owner's name and a lock when
  you may only view them; their events show the lock too, and the event's details say "Alice's calendar ·
  view only" or "· you can edit". Their settings show what you may do, let you pick a color for you alone (or
  **Use the owner's color** again) and **Leave calendar**.
- **Calendars shared from another Nextcloud server** (Nextcloud 32 and later) wait for your answer:
  they're listed above your calendars with **Accept** and **Decline**. Accepted ones are under Shared with
  me.
- **Add calendar of a person…** (in the calendar's sidebar): find someone to see which of their calendars
  they share with you (and show them), or, when they share none, how they can — and, without a share, when
  they're busy on the next working days, a message to them, and **Plan a meeting** with them.
- **The calendar by keyboard**: Tab into the day, week or month grid to a time (or day) to choose; the
  arrow keys move it by a half hour or a day (a week in the month), on to the next week or month past the
  edge, and Enter makes an event there. Tab then reaches that day's events: Enter opens one, ↑/↓ go through
  the day's events, Shift and an arrow moves the event by a half hour or a day, and Shift+F10 opens its
  menu (or the time's). Agenda rows open with Enter too. The keys are in the keyboard shortcuts list.

- **Right-click menus from the keyboard**: the Menu key, or Shift+F10, opens the menu a right-click would
  for what has the focus (a conversation, a message, a mail, a file, a folder, a list), right there and on
  its first item; Escape puts you back where you were. **The sidebar's conversations** are one stop for
  Tab: the arrow keys, Home and End move through them, typing a name jumps to it, Enter opens it, and ←
  and → close and open a category. Screen readers hear which conversations are unread, mention you or
  are muted.

- **Files from the keyboard**: the list or grid of files is one stop for Tab. The arrow keys choose a file
  (with Shift, more; with ⌘/Ctrl, only moving), Space adds one or takes it away, Enter opens it, F2
  renames it and Delete deletes it (asking first). Typing a name jumps to it.

- **Notes, Tasks and Contacts the same way**: each list is one stop for Tab, on the one that's open. In
  Notes and Tasks ↓ and ↑ (and J and K) open the next one and the keyboard goes along; in Contacts the
  arrow keys and typing a name move, and Enter opens. With tasks in your own order, Alt+↑ and Alt+↓ move
  a task up or down, as dragging does.

- **Reordering without dragging**: Alt+↑ and Alt+↓ move a server, or a button in the left bar, up or down,
  and their right-click menu has **Move up** and **Move down**. Right-clicking a server now opens a small
  menu with its settings and those two. The left bar's buttons are walked with ↑ and ↓.

- **Mail and the keyboard**: F6, Escape and Mail's own keys (R, J, K…) also work while you're on a link in a
  message's text. The buttons that take an address or an attachment away in a new message say which.

- **Pages from the server and the keyboard**: a whiteboard or an office document shown in Hubbub is a stop of
  its own for F6 and Tab, which hands the keys to the page; F6 or Shift+F6 in the page brings you back to
  Hubbub.

- **The keyboard shortcuts list** (⌘/ or Ctrl+/) has the new keys: F6, the Menu key, a new part **Lists and
  menus**, and Files' new keys.

- **Your own video in a small floating tile**: while you share your screen (or always, or never: **Settings
  → Chat and calls**), your video floats in a corner of the call instead of taking a place among the
  others. Drag it anywhere: it settles in the nearest corner, which Hubbub remembers, and stays clear of the
  call's buttons (the arrow keys move it too). The new button in the call's header, or the eye on the tile,
  shows or hides it. **Mirror your video** (on unless you switch it off) decides whether you see yourself as
  in a mirror; the others always see you the right way round.
- **A mini call window, like Teams'**: when you're in a call and Hubbub is hidden, minimised or behind
  another app, a small window floats on top with whoever is talking (their video, or their picture and
  name), the call's name and how long it has run, and buttons to mute, turn the camera on or off, stop
  sharing, raise your hand, go back to the call and leave. It goes away when the call is in front again,
  can be dragged anywhere (Hubbub remembers where), never shows while the popped-out call is on screen,
  and is kept out of your own screen share where the system allows it (macOS, Windows 10 and later).
  **Settings → Chat and calls → Mini call window** switches it off.

- **Every address on a message, and all its headers**: the "to …" line above a message no longer runs out
  of room. It names the first few people and says "+64 more"; click it for From, Reply to, To, Cc and Bcc
  with every address, wrapping however many there are. Point at an address to see the name and address;
  click it to copy the address, write to it, add it to your contacts (when it isn't there yet) or see the
  person's card. **Show all headers** (there, and in the message's **⋯** menu) shows the message's header
  lines as they came, to scroll through and copy; **View source** has a **Copy** button too.

### Changed

- **The mail composer floats, and can be moved**: it no longer darkens Mail and holds it still: it sits in
  the bottom right corner, and the mail behind it can be read and clicked while you write. Drag it by its
  header to wherever suits you; it stays inside the window when that gets smaller, and new messages open
  where you put the last one. Without a mouse: the move button in its header moves it with the arrow keys
  (Shift for bigger steps), and Home (or the corner button) puts it back in its corner. Maximize and
  make smaller work as before.

- **Closing and discarding a draft is calmer**: the close button (and Escape) keeps the message in Drafts
  without asking, and says "Saved in Drafts"; a message you wrote nothing in just closes. The trash button
  asks "Discard this draft?" only when something would be lost (**Discard** or **Keep editing**; Escape
  keeps editing), and **Undo** brings the message back for a few seconds after. A draft opened from Drafts
  goes from there too when discarded. The composer says how saving goes: "Saving…", "Saved 12:03", or
  "Couldn't save — retrying" (it tries again by itself). The same for new messages, replies and forwards.

### Security

- **The mail password stays with your mail server**: it's used to send mail only with a server for sending
  in your mail server's own domain, or the one you saved while typing the password. Any other server for
  sending needs the mail password typed again, or its own password.

- **Sending reads nothing it shouldn't**: a message handed over for sending is taken as plain text, names
  and addresses only, and the part that puts it together can no longer be made to read a file from this
  computer or fetch a web address into it.

- **Pictures and unsubscribe links can't reach your own network**: a message's pictures (when you load
  them) and its one-click unsubscribe address are chosen by the sender. Hubbub now refuses addresses on
  this computer or a private network for both, also when a public address redirects there, and
  unsubscribing stays on https all the way.

- **A mail can't change or cancel your meetings on a forged sender**: an update or cancellation that
  arrives by mail is applied to your calendar by itself only when the mail really comes from the
  meeting's organizer: sent from the organizer's address, with your mail server confirming the sender.
  Otherwise nothing changes; the mail says so above its text ("This mail changes the meeting in your
  calendar, but Hubbub couldn't confirm it comes from the organizer") with **Apply to calendar** for when
  you expect it, and a notice tells you once. Mail servers that don't check senders work the same way,
  through that button. New invitations are still added for you to answer, as before.

- **A quoted mail can't restyle or cover Hubbub**: answering, forwarding or opening a draft puts the
  mail's text into Hubbub's own window while you write. Its style sheets, class names and anything that
  lays a box over the page (fixed or absolute positions, transforms, `!important`) are now taken out
  first; colours, fonts, sizes and tables stay, so the quoted mail still looks like itself.

- **Open** on a download or a mail attachment now only opens kinds of files that are safe to look at:
  documents, pictures, sound, video, archives and plain text. Anything else — programs, scripts,
  installers, shortcuts, disk images, web pages — is shown in its folder (a download) or has to be saved
  first (an attachment). Before, Hubbub kept a list of kinds _not_ to open, which missed many.
- Files are never saved under a name Windows keeps for devices (`CON`, `NUL`, `COM1`…), and the copies of
  attachments opened from a mail are removed when Hubbub quits and when it starts.
- Hubbub now tells you when this computer has no system keychain to protect its passwords with (Linux
  without GNOME Keyring or KWallet running, mostly): Settings → Accounts and Advanced say so, with what to
  do. Before, they were quietly stored unprotected. In that state, private keys for signed and encrypted
  mail are only kept locked with their passphrase.
- Hubbub's windows now only get what Hubbub uses from your computer — camera and microphone for calls,
  sharing the screen, choosing the speaker, copying, full screen — and everything else a page could ask
  for (your location, notifications, USB and other devices, reading the clipboard…) is refused. Requests
  to the app's inner workings are only taken from the window's own page, and an installed Hubbub no
  longer starts on another profile folder because a program asked it to.
- Adding a calendar link or a CalDAV server whose address isn't encrypted (http, not https) now warns as
  adding a server does, and needs a tick on "Use this address anyway" before it's checked or saved.
- On macOS, Hubbub is now built with the hardened runtime, which keeps other programs from attaching to
  it or loading their code into it to borrow its camera, microphone and screen permissions.
- **Requests stay inside your Nextcloud**: a request path written with escaped dots (`%2e%2e`), or a file
  upload or new folder with `..` in its path, could reach other addresses on the same server, carrying your
  app password. Hubbub now refuses such paths before anything is sent.

- **Hubbub's window has an address of its own**: it's no longer loaded as a file from the disk (file://),
  an address every other file on the computer shares, but from Hubbub's own app://hubbub/, which serves
  Hubbub's files and nothing else. Requests to the app's inner workings are only taken from that page. On
  the first start after the update, your preferences, drafts and everything else the window keeps are
  moved over once (your chosen microphone, camera and speaker too), so that start takes a moment longer.
  Pages opened from files on the computer no longer get more than a web browser would give them.
- **Fewer server headers reach the window**: of a Nextcloud answer, the window now gets only the four headers
  it reads (Talk's chat positions, the cache tag and how long to wait), not every `X-` header the server or
  a proxy in front of it adds.

### Fixed

- **Changes made offline survive a server that's having a moment**: a change to an event, a task or a
  note that waited to be sent was thrown away, with a "not done" message, when the server answered with a
  passing error as you came back online (busy, down for maintenance, a file locked, asking you to sign in
  again). Such a change now stays with the changes waiting and is tried again, a little later each time
  and as long as the server asks to wait; it's only dropped when the server really refuses it. Changes
  for Nextcloud are sent only while it answers. A change the server itself keeps failing on is kept with
  the reason and a "Try again", so the changes behind it still get through, and later changes to the same
  thing wait behind it instead of being lost.

- **The changes waiting to be sent are kept more safely**: they have a place of their own on this
  computer that's never trimmed or cleared to make room for mail, however many there are, and Hubbub says
  so if it can't write them (a full disk) instead of failing quietly. What was waiting before the update
  is carried over.

- **Editing an event no longer moves it to your computer's time zone**: changing only the title (or
  anything but the time) of an event or a repeating series written in another time zone rewrote its start
  in the zone your computer is in, and a series made in Hubbub could land on the wrong hour altogether
  when edited while travelling (10:00 in Stockholm became 10:00 in New York). Times you didn't change are
  now left exactly as stored, and times you did change stay in the event's own zone, so a series keeps
  its hour through summer time wherever you are.

- **Deleting one occurrence that had been changed really deletes it**: "delete this event only" on an
  occurrence of a series that had its own time, title or answer left that changed copy behind in the
  calendar's file. It's now taken away with the occurrence.

- **A series that ends on a date doesn't grow when you edit it**: saving any change to a repeating event
  rewrote its end as the very end of its last day, which could add one more occurrence to a series made
  elsewhere to stop earlier that day. The end stays as it's stored unless you change the date, and a rule
  you didn't touch is left exactly as it was.

- **Moving a series keeps what you did to single occurrences**: moving a repeating event to another time
  or day brought back the occurrences you had deleted, and cut the ones you had changed loose from the
  series. Deleted and changed occurrences now move along with it.

- **Editing a repeating event offline keeps it repeating**: saving an event while offline, or pressing
  Enter in the title before the dialog had finished loading, saved it without its repeating, its
  left-out days and its attachments, and reset its invitation options. Save now waits for the event to
  load, and when it can't be read (offline) the dialog says so and leaves those parts as they are, while
  the title, time, place, description, reminder and guests can still be changed.

- **No more "your version" copies of a note nobody else touched**: after a note failed to save, typing
  in the next note you opened could be saved against the first note's version, which the server took
  for a change made elsewhere, and Hubbub kept what you wrote as a separate copy. Each note is now saved
  over its own version.

- **What you wrote offline in a note reaches the note's file**: text written offline in a note written
  together was sent to the others' editors when you came back, but not saved into the note itself until
  someone wrote in it again. It's saved now, also when the note isn't open any more.

- **A note written together doesn't hammer a struggling server**: when the server answered with an error
  while you wrote, Hubbub tried again five times a second for as long as it lasted. It now waits a
  little longer after each try, up to half a minute, and is back to normal as soon as one gets through.

- **A call that lost its connection reconnects once, not many times over**: while the signaling server couldn't
  be reached, every failed try started two new ones, so tries piled up the longer you were offline, and one of
  them could put you back in the conversation after you had hung up. There's one try at a time now, and hanging
  up stops it.
- **Hanging up no longer waits on a dead connection**: when the network had gone without the app noticing (after
  sleep, or a dropped Wi-Fi), hanging up waited forever for the signaling server's goodbye, and the next call
  stayed on "connecting". Goodbye now waits two seconds at most, and a server that doesn't answer while you join
  says so instead of connecting forever.
- **Hanging up while a call is still connecting really hangs up**: joining went on in the background, so you
  ended up in the call with your microphone on and no call on screen, and the computer was kept awake. Joining
  now stops at once, and anything already joined on the server is left again.
- **Others hear you again after a short network drop**: when your media connection broke while the call was
  reconnecting, the new one was offered to a connection that wasn't there, so the call said "connected" while
  nobody could hear or see you. Your microphone and camera are now published again as soon as the connection is
  back, and once more if the server never answered.
- **Unplugging your microphone or camera during a call**: the call goes on with another microphone or camera
  when there is one, and says so. When there isn't, it shows "No microphone" or turns the camera off, for you
  and for the others, instead of looking as if you could still be heard and seen.
- **A screen share that lost its connection stops, and tells you**: before, the call kept showing "sharing"
  while nobody saw your screen. You can share it again right away.
- **Double-clicking the camera button** no longer starts the camera twice, which could leave its light on after
  the call.
- **Call messages that can't be handled are skipped quietly**: one unreadable message from the signaling server,
  or one that fails to apply, is logged and the call goes on, instead of raising an error behind the scenes.
- **Checking for notifications no longer speeds up by itself**: on servers with live push, a push that arrived
  during a check started a second check loop that never ended, and each such collision added another, so the app
  asked the server more and more often the longer it ran. It's one loop now.
- **A conversation that couldn't be loaded is loaded again, not filled from its beginning**: when the first load
  of a conversation failed (a timeout, a moment offline), Hubbub treated it as loaded and empty, and then asked
  the server for everything since its first message: its oldest messages arrived a hundred at a time while the
  newest were missing. Now it says "Could not load messages", keeps trying, and only follows a conversation from
  where its loaded messages end.
- **Retry sends a failed message once, and as you wrote it**: a message that showed "Failed to send" although it
  had reached the server (a timeout) was sent a second time by Retry. Retry now looks for it first, and sends it
  only when it isn't there. A retried message also keeps its thread title and "send without notification".
- **Gentler on a server that's down, quicker after sleep**: a server that can't be reached is asked again after
  10, 20, 40 seconds and so on, up to every five minutes ("Try now" still tries at once), instead of every 10
  seconds forever. And when the computer wakes from sleep, or the window is shown again, Hubbub catches up right
  away instead of at the next round.

- **The unread number is right after marking several messages**: marking five messages read took 25 off
  the folder's unread number (and the badge) until the next refresh, and marking them unread added as
  many. Each message now counts once.

- **A message to send later goes out once**: pressing "Send now" just as its time came (or twice) could
  send it twice, and taking it back at that moment gave you the message to write on although it went out.
  One that's being sent now says so instead.

- **A message to send later isn't lost to a moment without network**: when its server couldn't be reached
  at its time (the computer had just woken up, say), it stopped for good, with nothing said. It's now
  tried again by itself, soon at first and then every quarter of an hour, and Scheduled says so ("Not
  sent yet… Hubbub tries again at 09:15"); after an hour a notification says it's late. One the server
  refuses stops with the reason and a notification, and waits for you (Send now, or Edit). Messages an
  older version left stopped this way go out too.

- **No more mail sent twice after a shaky connection**: when the connection dropped just as a message had
  been handed to the server (a timeout, or a "bad gateway" from something in between), Hubbub put it in
  the Outbox and sent it again, though the first one had often gone out. It now waits in the Outbox only
  when nothing was handed over. When it can't tell, it looks in Sent; if the message isn't there, it asks
  you: the message comes back to the composer (or stays in the Outbox or Scheduled) saying it may have
  been sent already, and nothing is sent again until you say so. Every try of a message carries the same
  Message-ID, so mail servers and apps know a second copy. A message Nextcloud Mail keeps in its own
  outbox is left to it (it's in Scheduled) and no longer queued a second time in Hubbub, and one that was
  being sent when Hubbub quit isn't sent again without asking.

- **A draft keeps what you type while it's being saved**: text typed during the moment a draft was saving
  counted as saved, so closing the message with "Save" right then could leave the last words out of the
  draft. What's typed during a save is now saved right after, and two saves never run at once.

- **Scrolling down a mail server's folder skips nothing**: after deleting or moving messages (here or on
  another device), loading more of the folder could leave out as many messages as had gone, until the
  folder was opened again. The list now goes on from the last message shown, so nothing is skipped and
  new mail arriving meanwhile shows nothing twice.

- **Changes made offline land on the right messages**: marking, moving or deleting mail of a mail server
  account while offline is sent later, by the messages' numbers in their folder. A server can give those
  numbers out anew; the change could then hit other messages. Each message is now looked up again by its
  Message-ID first, followed to its new number, and left alone when it's gone. And a change the server
  can't take right now (it asks to sign in again, is busy, or fails itself) is kept and tried again
  instead of being dropped.

- **A message isn't lost when Hubbub quits right after Send**: during the seconds a sent message can still
  be taken back (Undo), and while it was being handed to the server, it lived only in the window; quitting
  then lost it. It's now kept on this computer until the server has it. Started again, Hubbub sends one
  that was still in its Undo time (through the Outbox), and shows one that was being handed over again,
  saying it may have been sent already, unless it finds it in Sent.

- **A message that comes back doesn't replace the one you're writing**: taking a message back (Undo), or a
  message that couldn't be sent, used to take the place of a new message started meanwhile, which was
  lost. It now waits and opens once you close the one you're writing, and a notice says so.

- A settings file damaged by a crash or a full disk (your servers, mail settings, trusted certificates…)
  no longer makes Hubbub start empty and then save over it. Hubbub keeps the version from before each
  save, uses that when the file can't be read, and moves the damaged file aside instead of replacing it.
- Hubbub no longer waits forever for a server that has stopped answering (after sleep, on a dropped VPN,
  behind a stuck proxy). Every request now gives up after 30 seconds without an answer; downloads and
  uploads may take as long as they need, but not stand still for more than a minute or two.
- When a busy server asks Hubbub to come back later while saving an event or a task, Hubbub now knows
  for how long (the wait is passed on to the part that tries again).

- **A scheduled answer taken back is still an answer**: taking a message out of Scheduled to write on it
  ("Edit") dropped what it answered and how it was to be signed and encrypted, so sent again it started a
  new conversation, unprotected. It now keeps its place in the conversation, its signing and encryption,
  the address it's sent from and its request for a read receipt.

- **Pictures pasted into a message arrive as pictures**: a picture pasted or dropped into the text went
  out written into the text itself, which Gmail, Outlook and others don't show. It's now sent as a part
  of the message that the text points to, as mail apps expect, on every way a mail server or Microsoft
  account sends: at once, later, from the Outbox, signed or encrypted, and in drafts. (Nextcloud Mail
  does the same itself.)
- **A scheduled message is sent once**: pressing **Send now** on a scheduled message while Hubbub was busy
  sending another one could send it a second time, or try it again sooner than it should after a failed try.
- **"Signed out" is said once**: when a server signs you out (its app password was revoked), Hubbub tells
  you once, not again every few minutes until you sign in.
- **Threads count their replies right**: opening a thread (from Threads, or from a notification) no longer
  shows about twice as many replies as there are.
- **A reaction that didn't go through isn't shown**: when the server refuses a reaction, or taking one back,
  the message shows its reactions as they were again.
- **A task changed offline keeps its changes**: when a task made offline had reached the server on a try
  whose answer was lost, the changes made to it afterwards were dropped. They're now made on it.
- **Merged notes stay merged**: after a note written offline was merged with a change made to it elsewhere,
  the older text in the editor was saved over the merged note, losing the other change.
- **A note made offline is made once**: when the server took a new note but its answer was lost on the way,
  the next try made it a second time. Hubbub now finds the note it made and uses it, with what you typed
  since.
- **A message is sent once when Send is clicked twice**: clicking **Send** again while Hubbub looked up the
  keys to sign or encrypt with sent the message twice.
- **An event made offline is made once, with its changes**: when the server took a new event but its answer
  was lost on the way, the next try said it "was changed elsewhere" and dropped the changes made to it
  since. They're now made on it.
- **Sending mail doesn't trip over the address suggestions**: when the list of people you wrote to lately
  was damaged, sending a message could fail. What in it isn't an address is now left out.
- **A change made offline isn't lost to an unusual network error**: when a note, task or event change
  couldn't reach the server and the network said so in words Hubbub didn't know, the change was dropped
  as failed. Any request that got no answer at all is now kept and tried again.
- **An event made offline and moved to another calendar isn't left in both**: when the server had taken the
  new event but its answer was lost, and you then moved it to another calendar before Hubbub tried again,
  a copy stayed in the first calendar. The event made there is now moved, with your changes.
- **Opening a note doesn't change it**: clicking a note, or going to it with **J**, saved it again in the
  shared editor's own words (a last empty line taken off, for one), so its modified time changed and it
  moved to the top of the list although nothing was written. Only opening a note now never saves it.
- **Button text is easier to read on the Onyx, Cleura and Cleura AI themes**: white text on their buttons was
  below the usual readability guideline (WCAG AA). Buttons with text now use a slightly deeper shade of the
  theme's colour; icons, toggles and the rest keep the brand colour itself.
- **Hubbub's messages are in Swedish everywhere**: what's said when sending mail fails, the notes on signed
  and encrypted mail, mail server, calendar, file, key and update errors came in English also when Hubbub
  was in Swedish. They now follow the chosen language, and Hubbub still knows a message that may already
  have gone out, or a server that couldn't be reached, in either language.

- A published Nextcloud calendar can be added from its link: Nextcloud Calendar's public link (…/p/…) and the
  calendar's address are now read as the calendar, instead of "That link doesn't lead to a calendar". A link
  added without checking it first keeps the name and color the calendar gives itself, instead of "Private".
- **Find a time** and a person's busy times work for people with more than one email address: the server is
  asked by their account's own address, not by an additional one it doesn't answer for.
- A calendar without a change tag (one shared from another server) is read again on each refresh, so its
  changes show up.
- A deleted calendar or task list no longer stays in the list: Nextcloud keeps listing it while it's in its
  trash bin, and Hubbub now leaves it out (here, in Tasks and when choosing a calendar for a meeting).

- **The buttons at the top of a call work while a screen is shared**: **Grid** now puts the shared screen (or
  the whiteboard) into the grid as one tile among everyone, with **Show large** to bring it back; before,
  Grid and Speaker did nothing while someone shared. In a narrow call (a small popped-out window) the
  header's buttons drop their words and stay reachable, the buttons below wrap onto a second line instead
  of running off the edge, and the People and Chat panel lies over the call. The screen picker and **Add
  people** are dialogs like the others: Tab stays inside, Escape closes them, also in the popped-out window.
- **Everyone in the row under a shared screen can be reached**: with many people the row scrolled only
  part of the way (the first tiles were cut off), and tiles could be stretched out of shape. It now scrolls
  from the first person to the last with any mouse wheel or trackpad, with the arrow keys, Home and End
  once it has the focus, and with arrows at its ends that say how many people are out of sight that way.
  Tiles keep their 16:9 shape. **Show everyone** in the grid scrolls with the keyboard too.

- **A message being written never loses what you typed**: making the composer smaller and opening it again
  showed an empty message, and the draft saved meanwhile was empty too; showing another part of Hubbub and
  coming back to Mail brought back the text as it was when the composer opened. The text now stays as you
  left it, with the cursor where it was. Starting a new message (or a reply) while writing one puts the
  first aside as a bar at the bottom of Mail, saved as a draft, to go on with later; several can wait like
  that. Everything being written is also kept on this computer as you type, so after Hubbub quits (or
  closes unexpectedly) your messages come back as bars, and are saved as drafts.

## [0.12.0] - 2026-12-04

### Added

- **Change, remove or add a meeting's password later**: from the event's details, the meeting hub, the
  conversation's Info panel and the call's meeting details, moderators can change the password (typed or
  generated, shown or hidden), remove it, or add one to a meeting only invited people could join, which
  then lets guests in by the link with it. A password the server refuses says why, and the form stays
  open. When the invitation gave the old password (or should now give the new one, or still says a
  password is needed after it's removed), Hubbub offers to update the invitation: the event's text is
  brought up to date and everyone invited gets the update. Changing it during a call drops nobody who's
  already in.

- **See a meeting's password again**: Talk keeps only a scrambled form of the password guests need, so
  Hubbub now keeps the passwords it sets, encrypted on this computer with your system's keychain (never in
  plain text). Moderators see it, hidden until they ask, with Copy, in the event's details, the meeting
  hub, the conversation's Info panel and the call's meeting details. Where the invitation gives the
  password, that's shown too; a password set elsewhere or before this version says so plainly ("Set
  elsewhere: Hubbub can't show it. You can set a new one."). A kept password is forgotten when the
  meeting loses it (guest access or the password removed), or when it was set again elsewhere as far as
  Hubbub can tell; and copied meeting details give it when you chose to include it in the invitation.

- **The password in the invitation, if you like**: "Include the password in the invitation" (off unless
  you tick it) puts "Password for guests: …" right under the meeting's link in the invitation people get
  by mail and in their calendars, and in the meeting details you copy. Left out, the invitation says
  guests need the password from the organizer, as the copied details did already.

- **Choose the password for a meeting's guests**: a new event with a Talk conversation, and a meeting
  scheduled from a conversation, take a password for guests: typed, shown or hidden, or made up with
  Generate (by your server's password rules when it has them, else a strong one made in Hubbub). With a
  password, guests without an account join by the link; without one the meeting stays for invited people
  of your server, as before. Where your server asks for passwords one is made up to start with. A
  password the server refuses says why (too short, too common, …), and nothing is made until it's fixed.

- **Leave a task list shared with you**: from its menu or its Sharing panel. It's gone from your lists
  here, in Nextcloud and on your devices, also when it reached you through a group or team (then for you
  alone); its owner can share it again. Lists shared with you can be recolored for you too.

- **A public link for a task list**: the Sharing panel of your own list can make a link anyone can see
  its tasks with, without an account, and subscribe to in a calendar or tasks app (Nextcloud's published
  calendars; Nextcloud Tasks has no public page of its own). Copy it, or delete it to end it.

- **Share your task lists**: a list's heading (or Sharing… in its menu) shows who it's shared with,
  beside its tasks. Share it with people, groups and teams found as you type, let each edit it or only
  view it, and stop sharing; it changes in Nextcloud at once, as in Nextcloud Tasks and Calendar. For a
  list shared with you it shows who shared it and what you may do.

- **Where a task list comes from**: Tasks' sidebar shows your own lists first and then "Shared with me",
  with who shared each one. Lists you share are marked, as are those with a public link and those you may
  only view. A list's heading says the same in words ("Shared by Alice · view only", "Shared with 3"). A
  list shared with you to view can't be changed by mistake: its tasks can't be ticked off, added, moved or
  edited, and it says why. Lists shared with you to edit now take new tasks, and tasks can be moved into
  them.

- **Microsoft mail**: a Microsoft account's mail in Mail, in its hub or as another account beside your
  server's (as Thunderbird lists several). Folders with their unread counts, the list a page at a time,
  search, conversations, messages shown as cleaned and safe as any other, attachments, read and unread,
  starred, labels, archive, junk, move, copy and delete with Undo, new folders, and writing with
  signing, encryption and attachments from your files; sent mail is kept in Sent Items. It works offline
  like the rest of Mail: the last 30 days are kept, and changes are sent when you're back. Sending later,
  snoozing and read receipts aren't there yet for Microsoft accounts.

- **Microsoft calendars**: a Microsoft account's calendars show in Calendar (in its hub, or with your
  server's under "Microsoft"), with each occurrence of repeating events. Make, change, move to another
  time and delete events there, and answer invitations with Yes, Maybe or No; Microsoft tells the people
  invited. The repeating of an existing Microsoft event is kept as it is: change it in Outlook.

- **Microsoft 365 and Outlook.com accounts** (Settings → Accounts): sign in with Microsoft in your
  browser and choose how the account shows: as its own hub in the left bar, with its own parts, or in one
  of your servers' parts. Its contacts show as "Microsoft contacts" in Contacts (in All contacts too, as
  one entry with someone on your server who has the same address), and can be added, changed and
  deleted. Signing in needs the Application (client) ID of an app registered in Microsoft Entra; the
  settings explain how to register one. The sign-in is kept encrypted on this computer, and Hubbub talks
  to Microsoft directly, never through your Nextcloud.

- **All contacts is everyone**: Contacts' "All contacts" lists the people on your server and the contacts
  in your address books together. Someone who is both shows once, with your contact's details and Message
  and Call. The people on the server are read a page at a time, so a server with thousands of users stays
  quick, and while not all of them are read yet a search also asks the server. Opening someone from the
  server shows their phone, company and address from the server. The sidebar keeps each part on its own:
  "People on <your server>", each address book, Recently contacted and your groups.

- **Teams style and message boxes**: Settings → Appearance can show your own messages on the right and everyone
  else's on the left with their picture, as in Teams ("Message layout"), and put each message in a rounded box
  ("Boxes around messages"), in either layout. The boxes come in Blue (others' light blue, yours light grey,
  the default), Neutral, Accent (your theme's colour), Purple, Green and High contrast, each with one colour for your messages and one for others', in light and
  dark themes alike and readable to WCAG AA. Everything works as before: messages in a row stay together,
  reactions, threads and their replies, edits and deletions, files (also several sent together), link
  previews, polls and the thread panel; notices in the conversation sit centred without a box, a message
  that's only an emoji shows large without one, and the actions on hover sit on the message's corner (the
  left one for your own).

- **Hide the sidebar**: the list next to the left bar (conversations, Mail's folders, calendars, …) can be
  hidden for more room, with the button in the top bar, ⌘⇧D (Ctrl+Shift+D) or View → Toggle Sidebar. Each
  part remembers its own, so Mail can be wide while the chat keeps its conversations. While it's hidden, a
  tab at the left edge brings it back. It slides away, or simply goes when your system asks for less motion.

- **Answer invitations in the mail**: an invitation in a mail has Yes, Maybe and No once the meeting is in your
  calendar ("Add to calendar" puts it there), and your answer goes to the organizer as from the calendar.
  Settings → Mail → Invitations can move the mail to Trash once you've answered it: after accepting, or after any answer.
  It's off unless you choose it; the toast says so with Undo, and offline the answer and the move are both
  done when you're back. For Nextcloud Mail and your own mail server alike.

- **Works offline**: Mail, Calendar, Tasks and Notes stay readable without a connection, also after a
  restart. Hubbub keeps the last 30 days of mail in every folder (but Junk and Trash) on this computer with
  their texts, as clean and safe as when they're read online, for Nextcloud Mail and your own mail server
  alike; your calendars from a month back to three months ahead; your tasks; and your notes. What you change
  meanwhile shows at once and is sent, in order, once you're back: read and unread, starred, moved and
  deleted mail; new, changed, moved and deleted events and your answers to invitations; new, changed,
  ticked off and deleted tasks; and new, written in, deleted, favorite and moved notes. A change to
  something changed elsewhere meanwhile isn't made over it (a note is merged when the changes are to
  different lines, else yours is kept as a copy), and a message already gone is fine; what couldn't be made
  is said, and listed top right with the changes waiting. Each part says when it shows what's kept here.
  Opening a message that isn't kept, larger attachments and folders need the connection, and say so.
  Encrypted mail isn't kept. What's kept goes with the server when you remove it.

- **Offline mail, as much as you like**: Settings → Mail → Offline chooses how much mail is kept to read
  offline: the last 7, 30 (as before) or 90 days, all of it, or none. Fewer days drop the older mail at once,
  more are fetched at once; the room it may take grows with the days. Settings shows how much it takes, and
  Clear offline data empties it (mail waiting to be sent stays). Attachments up to 2 MB are kept with their
  messages, so they open and save offline too; larger ones say they open when you're back. Searching mail
  offline looks through the mail kept here, the sender, recipients, subject and text, and says the results
  come from this computer. A message moved offline shows in its new folder at once, where it can be read,
  starred and moved again, and Undo takes an offline move back before it's ever sent.

- **Outbox**: mail sent offline, or while the server can't be reached, waits in an Outbox and is sent once
  it can, in order with your other offline changes, for Nextcloud Mail and your own mail server alike. The
  Outbox shows in Mail's folders while something waits: read a message there, take it back to edit, or don't
  send it. One the server refuses stays there with the reason, and Try again. Signed and encrypted mail from
  your mail server is signed and encrypted when you send it (your key's passphrase is asked for then);
  Nextcloud Mail signs and encrypts as it sends it, with your address as it has it then. Sending later works
  too. A large file can only be sent as a link while your Nextcloud can be reached, and says so; files from
  your Nextcloud are taken along by Nextcloud Mail when it sends, or need Nextcloud reachable when you send
  from your mail server.

- **Tasks**: a part of its own in the left bar, with your task lists from Nextcloud Tasks (a calendar with
  events and tasks counts as one). Make, rename, recolor and delete lists; add tasks in one line ("Call Erik
  tomorrow !" is due tomorrow and important, #words are tags); give them notes, a start and a due date (with
  or without a time), a priority, how far along they are, tags and subtasks; tick them off and on, move them
  to another list, or delete them. See All, Today (due or starting today, and overdue), Upcoming, Important,
  Completed, or one list, sorted by due date, priority or your own order (drag a task into place, kept as
  Nextcloud Tasks keeps it). The task chosen shows its details beside the list. A task changed elsewhere in
  the meantime isn't overwritten: Hubbub shows it as it is now. Today shows the tasks due today, and the
  Calendar can show tasks with a due date (Settings → Calendar). It's on in Settings → Features; the Follow
  up list keeps working with the same tasks.

- **Search across Hubbub**: the search at the top looks through conversations and messages, mail, files,
  events, contacts, notes and tasks as you type, and shows the results by part as each comes in. Chips narrow
  one search to a part; a result opens where it belongs: the message in its conversation, the mail in Mail,
  the file in its folder in Files, the event in Calendar, the contact in Contacts, the note in Notes. Enter
  still searches messages with filters in the right-hand panel, and ↑/↓ choose a result. Which parts it
  covers is in Settings → Search (all of them, unless a part is off). Mail from your mail server is searched
  there; everything else is searched on your Nextcloud.

- **Meeting notes everyone invited can edit**: the notes in a meeting's hub are written in together, live,
  in Hubbub's own editor (see "Notes written together"), where everyone writing in them shows as they type,
  here, on the web or in Nextcloud Notes. "Everyone invited can
  edit" on the notes shares them with each person invited who is on your server, and says who can edit them;
  people added to or taken off the invitation are added or taken off when the hub opens, and turning it off
  takes back only what Hubbub shared. People invited by mail only get a view-only link when you share the
  notes. When you're invited, the hub opens the organizer's notes to write in, instead of making your own. It's
  on for notes made from now on, for meetings you organize (Settings → Calendar, "Let everyone invited edit
  the notes"). Without Text on the server, the hub keeps its plain editor, and says that writing together live
  needs it.

- **Notes written together, in Hubbub's own editor**: notes and meeting notes open in an editor of Hubbub's,
  in Hubbub's colors, where Markdown formats as you type (headings, lists, to-do lists, quotes, code, links,
  bold and the rest, also with the buttons above it). Everyone who has the note open writes in it together
  live, in Hubbub or in Nextcloud Text on the web, each with their cursor and name, and who's there shows
  next to the note. It works with Nextcloud Text's own sessions, so nothing else needs to run on the server,
  and the note stays a plain Markdown file. Offline you keep writing: the note is kept on this computer as you
  write, and when you're back what you wrote is merged with what others wrote meanwhile, word by word (when
  the file was changed outside Text meanwhile, by lines, or kept as a copy if the same lines changed). Text
  dropped on Notes goes into the note open. A note with something only Nextcloud Text shows (details, math,
  footnotes and the like) opens in Text's editor instead, so nothing in it is lost. The list follows
  the first line, which is the note's title. Without Text on the server, Notes keeps its Markdown editor and
  Preview.

- **Mail rules from Mail**: "Add sender to a mail rule…" in a message's menu and the reader's More menu, and
  "Add senders to a mail rule…" for several messages chosen (in their menu and the bar above the list), with
  each sender once and without your own addresses. It opens the same choice as in Contacts: one of your rules,
  or a new one that can move their mail to a folder.

- **Addresses from everyone you've mailed with**: To, Cc and Bcc (also in replies and forwards) now suggest
  people who wrote to you, not only those you wrote to. After your contacts come the people you've mailed
  with, those you wrote to first, then the most and latest; your own and no-reply addresses are left out.
  Hubbub keeps the list on this computer from the mail it shows, and reads through the last half year of
  your inbox and Sent once a week. Typing stays instant: it's looked up on this computer.

- **A whiteboard on everyone's stage in a call**: putting a whiteboard on the stage (the Whiteboard button in the
  call, or a whiteboard opened from the chat) now shows it to everyone in the call who uses Hubbub, laid out
  like a shared screen: the board large and the people in the row below. Everyone draws on it together, live.
  It also shows for those who join later. Anyone can take it off the stage again (the X above it, or "Stop
  showing the whiteboard"), for everyone. With a screen shared too, you switch between the two above the stage.
  A new whiteboard is shared in the conversation's chat with a line saying it's for the call, so people in Talk
  on the web or the phone apps can open it from there. The whiteboard also stays in the call when you pop it
  out into its own window.
- **Office documents open inside Hubbub**: Word, Excel, PowerPoint and OpenDocument files open in the middle of
  the window, from Files and from a file in the chat, in whichever office app the server has: Nextcloud Office
  (Collabora), Euro-Office or ONLYOFFICE. Everyone who has the document open edits along, as on the web. Going
  back, or the editor's own close button, saves it and lets go of the file, and you're back where you opened it.
  "Open in browser" opens the document's page in your default browser, also from the document's menu in Files.
  Without an office app on the server, a document offers "Open in browser" and "Download".
- **Several pages of the server open at once**: a whiteboard on the call's stage no longer closes a document,
  whiteboard or page open in the middle of the window, and a note in Nextcloud Text stays in Text's editor
  meanwhile. What's open in the middle stays open behind the call too.

- **Tables, images and callouts in Hubbub's editor for notes**: a note with a table, an image (also the
  images Nextcloud Text keeps next to a note, shown through your server) or a callout (`::: info`, warn,
  error, success) now opens in Hubbub's own editor instead of Nextcloud Text's. Write in a table's cells
  (Tab goes to the next one), and add a table with the new button above the note. Everyone in the note, in
  Hubbub or in Text on the web, writes together as before, and the note is saved as Text writes it. Only
  notes with details, math, footnotes and the like still open in Text's editor, and that editor now shows
  on the note's light or dark paper too, whatever theme you chose on the server. The meeting hub's notes in
  Text's editor follow Hubbub's theme.

- **Light or dark whiteboards**: a sun and moon button above a whiteboard, in the middle of the window and on
  a call's stage, switches it between light and dark while it's open. Whiteboards follow Hubbub's theme until
  you choose, whatever theme you chose on the server (which stays as it is). Before, a whiteboard always took
  the server's theme.

### Changed

- **Settings, grouped by what you think about**: Accounts (your servers, mail accounts, Microsoft 365,
  calendars from elsewhere and your addresses), Features, Appearance, Notifications, Chat and calls, Mail,
  Calendar, Search, AI, Desktop, Advanced and About. Each page has sections with a heading and a line on what
  they're for, the settings used most first and the rarely changed ones under "More". Your mail server (IMAP
  and SMTP) is set up once, in Accounts: Mail, invitations from mail, suggested contacts and mail rules all use
  it, and Mail → Invitations is now a switch that says which account it reads, with the folders to look in
  (it no longer shows a second copy of the server settings, or changes Mail's account behind your back).
  Notifications holds every notification switch (messages, new mail, event reminders, ringing for calls) and
  focus time; Search holds what Find channel (⌘K) and the search at the top cover; Ctrl/⌘+Enter and emoticons
  moved from Advanced to Chat and calls, the menu bar icon to Desktop. Every setting keeps its value, and links
  into Settings from elsewhere open the right place.

- **Search in Settings**: type at the top of Settings to find a setting by its name or words you'd look for
  it by ("dark", "signature", "imap", "cmd+k", "vacation"); each result says where it is, and choosing it
  (or Enter, with ↑/↓) opens its page there, unfolds "More" if it's in there, and briefly highlights it.

- **Files upload as soon as you add them**: picked, dropped or pasted into the message box, each file starts
  uploading at once, into your Talk folder where Talk keeps them (not shared until you send), with how far it is
  on its card. Removing a file stops its upload or takes the uploaded file away. Send waits only for uploads
  still running ("Sends when the upload is done…", with Cancel), then shares the files with your text. A failed
  upload can be tried again or removed. Uploaded files stay in their conversation's message box when you switch
  conversations, and after a restart.
- **Text and several files sent together show as one message**, as in Mattermost: the text, then a card for
  each file with its preview, name, type and size. Talk keeps each file as a message of its own (the text with
  the last), so Hubbub marks the ones sent together; other Talk apps show them one by one.

- **The open thread stays on the right**, as in Mattermost: switching to another conversation keeps it open,
  and replying there still goes to its own conversation. It closes when you close it, open another thread or
  panel, or the conversation is gone. Members, Info, Shared items and Scheduled messages follow you to the
  conversation you open. Going to Mail, Calendar, Files or another server puts the panel away, and it's back as
  you left it when you return to the chat, for each server.

- **Notes on light or dark paper, and as Markdown**: the open note has a button for light or dark paper (by
  default it follows Hubbub's theme, and your choice is remembered; "Paper as Hubbub's theme" in its menu
  goes back), and one to show the note's Markdown itself instead of formatted. Both are to write in, also
  together with others: what you type in the Markdown changes only what you changed, so what others write
  meanwhile stays, and shows as they write it.

- **Notes changed in two places at once** are merged when the changes are to different lines, in Notes and in
  the meeting hub, with a short notice. Only when the same lines were changed is your version kept as a copy,
  as before.

### Fixed

- **Pictures fit the thread panel**: a picture in a thread is as wide as the panel at most, keeping its
  shape, instead of being cut off at its right edge. The same goes for a conversation made narrow by the
  panel; where there's room, pictures show as before.
- **A note's menu no longer hides the note**: the ••• menu of an open note opens over it, as other menus do.
  Before, the whole note disappeared while the menu was open (Nextcloud Text's page had to step aside for it).
- **Whiteboards inside Hubbub save again** on servers where Whiteboard works together live (with its
  collaboration server). Hubbub's sign-in replaced the board's own, so what was drawn wasn't saved to the file.
  Boards inside Hubbub now open in Whiteboard's editor alone, without Files around it.
- **Menus and dialogs over a whiteboard or another page of the server** no longer make the page disappear: it
  stays in place, as it was, under them.
- **Shared mailboxes in Mail**: folders other people share with you (and public ones) are grouped under
  "Shared" at the bottom of the folder list, each mailbox in it closed until you open it, with what's unread in
  it next to its name, as Nextcloud Mail and other mail apps show them. Before, they were mixed in with your
  own folders, with no folder above them when the server lists none. Someone else's Inbox, Sent or Trash is no
  longer taken for yours, and their folders can't be renamed or deleted from Hubbub. Your own special folders
  are listed as Inbox, Drafts, Sent, Junk, Trash, Archive and Snoozed.
- **Files → Shared with you** lists what others shared with you. Before, it listed what you shared. The person
  view now shows the files someone shared with you too, not only those you shared with them.
- **New message** and **New event** keep their full height, as New contact does, when a long folder or calendar
  list fills the sidebar. Before, they were squeezed thin.
- **People with their camera off in a call** show the same picture as in the conversation list, in the call
  and in the small call window: their profile picture, or the one Nextcloud makes from their name. Hubbub's
  own initials are only for guests. Someone who joined a moment before the call knew who they were could
  show a single letter of their user id; the call now looks them up in the conversation's participants.
  Your own tile says "(you)" without it turning up in your initials.

## [0.11.0] - 2026-12-03

Mail comes to Hubbub, through Nextcloud Mail or straight from your mail server, signed and encrypted with
OpenPGP or S/MIME if you like, and Hubbub can be your mail app. Files, Contacts, Notes and Whiteboards join it,
and the parts work together: a meeting hub with its notes, mail, chat and files on one page, a Follow up list,
VIPs and focus time, a menu bar icon with your next meeting, mail threads taken to chat, large attachments sent
as links, out of office in one step, offering free times, and dragging things from one part to another.

### Added

- **Drag between parts**: hold something over a button in the left bar and that part opens, to drop it there.
  A mail, a chat message (by its left edge), a file or a person dropped on a day or time in the calendar starts
  an event there (the sender or person invited); on a conversation it's shared (a file) or summed up (a mail or
  message); on Notes it goes into the note open or a new one; on Follow up it becomes a task for tomorrow. A mail's
  sender dropped on Contacts starts a new contact; a file dropped on a mail being written is attached from
  Nextcloud, a person is added to To; in the event dialog a file is attached and a person invited. Where it can go
  is outlined while dragging.
- **VIPs**: mark people with the crown on their profile card, in the person view or on their contact. It's the
  group "VIP" on their card in your Nextcloud address book (a new card when they have none), so it syncs. VIPs get
  a crown next to their name in the chat list and in Mail, and Mail can show only mail from VIPs.
- **Focus time** (Settings → Notifications): during a busy meeting, a call, Do not disturb or your quiet hours,
  only VIPs and calls notify (mentions too, if you like). The header says it's focus time and how much is held
  back, and one notification sums it up when it ends ("While you were focused: 5 messages in 2 conversations and
  1 mail").
- **Follow up**: one list (in the sidebar under Activity, and a card in Today) of what you said you'd come back
  to: starred and snoozed mail, chat reminders, the tasks in your Nextcloud task list "Follow up" (made the first
  time something goes into it), invitations not answered and your open action items in meeting notes. Grouped
  as Overdue, Today, This week, Later and No date; each can be done, moved to later or opened where it is, and
  a quick box adds a task. "Follow up on this…" in a chat message's and a mail's menu adds one for a day you
  pick, linking back. The sidebar counts what's due today or overdue. Settings → Features → Follow up.
- **Discuss in chat** (in the mail reader and a message's menu): a mail thread taken to a new conversation named
  after its subject, or to one there is. The people in the thread who are on the server are added, the others
  invited as guests by mail (the conversation then opens to its link); it starts with who wrote, when, the subject
  and the beginning of the mail, and the mail itself as an .eml file, pinned where Talk pins.
- **Mail these** (a chat message's menu): choose messages in a conversation and get a mail with them as a
  transcript (names and times, files as links), addressed to the conversation's people.
- **Large mail attachments as links**: a file over 10 MB (or less, when your mail server takes less) is offered
  as "Send as a link instead": it's uploaded to "Mail attachments" in your Nextcloud files with progress, shared
  by a view-only public link that ends after 30 days, optionally with a password (told to the recipients another
  way, never put in the mail), and the text gets its name, size, address and end. An encrypted mail warns that
  the linked file isn't encrypted. Settings → Mail: from which size, how long links work, and passwords. Sending
  shows its progress (bytes for a mail server, attachments for Nextcloud Mail).
- **Menu bar icon** (macOS; the tray on Windows and Linux): how long until the next meeting next to the icon,
  and in its menu the next meeting with Join call and Open hub, the rest of today, unread conversations and
  mail, your status to change, and Open Hubbub. Settings → Features → Menu bar icon (on for macOS, off
  elsewhere until you turn it on). Without a calendar or mail it shows what there is.
- **Meeting hub**: one meeting on a page of its own, opened from the event ("Open meeting hub") or from Today.
  The title, time, calendar, organizer and how long until it starts (or when it ended), with Edit and Join call;
  **meeting notes** in Nextcloud Notes (category Meetings, from the template "Meeting notes": Agenda, Notes,
  Action items), written right there and saved as you type, kept per occurrence of a repeating meeting and named
  on the event so other computers find them; the **mail** about it, the meeting's **chat** with a box to write,
  its **files** and the **people** invited with their answers and status. After the meeting: who joined the
  call, your open action items, and **Share the notes** in the meeting's chat and/or as a mail to everyone
  invited (also outside the server), optionally with a view-only link to the note and encrypted. Parts that are
  switched off in Settings → Features stay out. Settings → Calendar → "Create meeting notes automatically" (off).
- **Today: Next up**: the next meeting larger, with who's invited and coming, whether it has notes, its files
  and new messages in its chat, and Join call and Open meeting hub; the other meetings get Start notes and Open
  hub.
- **Out of office in one step** (your status menu, Settings → Notifications, and Today while one is set): the days,
  a short message and a longer one, and who to contact instead, set as your Nextcloud absence; and, ticked, a mail
  auto-reply for those days only (Nextcloud Mail's own, following the absence, or a rule on your mail server), Do not
  disturb with the short message, and the days blocked in your calendar. Where Nextcloud does a part itself (the
  calendar event, the status during the absence), it's left to Nextcloud. The dialog shows what's set, and End now
  takes back everything Hubbub set. Mail rules can now also depend on the date (Today's date is on or after/before).
- **Person view**: "More" on anyone's card (from the chat, members, mail senders, contacts, event attendees and the
  Calls list) opens everything you have with them beside what shows: who they are and whether they're away;
  message, mail, call or invite them; recent mail with them, your last direct messages and calls, files shared
  between you, and meetings together, next and recent. Someone with only an address gets mail, meetings and their
  contact card. Each part loads only when it opens, a few items at a time.
- **Offer times** in the message box and in Mail's composer: a few free times in the coming days from your
  calendar's free/busy (and the recipients', when the server knows them), with the length, how far ahead and the
  working hours to choose, each time to untick or change, written as plain text anyone can read (weekday and date
  in words, the time zone named). A booking page's link can go along, and the times can be held in your calendar as
  tentative events, which go away once a meeting is made at one of them, or after a few days.
- **Signed and encrypted mail (OpenPGP and S/MIME)** in Mail. Add your keys and certificates, and other
  people's, in Settings → Mail → Signing and encryption: drop or choose files (OpenPGP .asc .gpg .pgp .key .pub;
  S/MIME .p12 .pfx .pem .crt .cer .der .p7b, a certificate with its separate key file), told apart by their
  content, with the password asked only when a file has one. Each key shows its addresses, validity, issuer and
  fingerprint, and can be removed or its public part saved. Private keys stay on the computer, encrypted with the
  system's keychain. Sign, encrypt or both per message (and by default per sender address); a message to someone
  without a key asks before going out unencrypted, Bcc recipients get a copy of their own, and drafts and the copy
  in Sent are encrypted for you. Encrypted mail is opened with its attachments, and signatures are checked: who
  signed, and whether it's valid, not vouched for, from another address or changed. A signer's certificate can be
  trusted with one click, and keys offered by mail (Autocrypt) or attached kept. Nextcloud Mail accounts sign and
  encrypt S/MIME with their certificate in Nextcloud Mail.
- **S/MIME on the Nextcloud server, if you like** (Settings → Mail → S/MIME with Nextcloud Mail, per server):
  "Keys on this computer" (as before) or "Keys on the Nextcloud server", where Nextcloud Mail decrypts and checks
  S/MIME mail with its own certificates, so its webmail can read encrypted mail too. The server's certificates
  are listed and can be removed, a .p12/.pem can be added to it (the password is used here and never sent), each
  account and alias picks the certificate it signs with, and a certificate here can be copied to the server:
  one that's there already says "On the server", and a renewed one replaces the older one for its address
  (taking over the addresses that signed with it).
- **Looking up recipients' OpenPGP keys** (off by default): at their own domain (WKD), and optionally on
  keys.openpgp.org and key servers you add (https:// or hkps:// only). When you encrypt to someone without a key,
  or ask in the key list, what's found is shown with its fingerprint and addresses before it's kept. Only the
  address is sent, and the help says what that reveals.
- **Passphrases asked when used**: a key can keep its passphrase (per key, or for every key you add), asked the
  first time it signs or decrypts and remembered until Hubbub quits; "Forget passphrases now" in Settings.
- **New messages are signed by default** when you have a key for the sender address; Settings → Mail → New
  messages: neither, signed, or signed and encrypted when every recipient has a key. An address's own choice
  still wins.
- **Hubbub as your mail app** (Settings → Mail): email links (mailto:) from other apps and web pages open in Mail's
  composer, with the addresses, subject and text they carry, from the server you choose when several have mail.
  Email links clicked inside Hubbub open there too while Mail is on.
- **Mail**: read, write and organize your mail in Hubbub (the Mail button in the server rail, with the
  inbox's unread count). It uses the mail account chosen in Settings → Mail: Nextcloud Mail on your server, or
  your mail server itself (IMAP to read and SMTP to send, with "Find settings" from your address, asking only
  its own domain). Folders with unread counts (new, rename, delete, mark all read, empty Trash and Junk),
  conversations, search (`from:`, `to:`, `subject:`, `is:unread`, `has:attachment`, `label:`, `before:`,
  `after:`) and saved searches, multi-select with Cmd/Ctrl- and Shift-click, drag and drop to a folder,
  right-click menus, keys for almost everything (press ?), and Undo for moves, archiving and deleting. Read,
  star, label, snooze, archive, report as junk, move or copy. Messages are shown cleaned and sandboxed, with
  pictures from the internet blocked until you show them (or always, for a sender or domain); warnings for
  senders the receiving server couldn't confirm, names with another address in them and links that go
  elsewhere than they say; read receipts only when you say so; one-click unsubscribe; invitations with "Add
  to calendar". Attachments open, save to Downloads or into Nextcloud. Writing with formatting or as plain
  text, pictures in the text, suggestions from your contacts, several sender addresses with signatures,
  drafts saved as you write, templates, a reminder for forgotten attachments, a read receipt request, a few
  seconds to take a sent message back, and send later. Reply, reply all, reply to list, forward (with the
  attachments) and forward as attachment; create a task or an event from a message, or share it in a
  conversation; view the source, print or save as .eml. New mail shows as a desktop notification. Mail
  folders can be shortcuts in the left bar, and Contacts' email buttons write in Hubbub.
- **Files**: your Nextcloud files in Hubbub (the Files button in the server rail). Browse folders, Recent,
  Favorites, Shared with you and Shared by you, as a list or a grid of pictures, and search by name. Upload by
  dropping files from the computer (or New → Upload files), make folders, rename, move, copy and delete (to
  Nextcloud's trash), add to favorites, download, copy a link or a public link, and share a file in a
  conversation. Pictures open in Hubbub's viewer, documents in Nextcloud (or straight in Nextcloud Office).
- **Contacts**: your address books and the people on your server, grouped A to Z, with search and your contact
  groups. Message, call, email or invite someone to a meeting from their card. Add, edit and delete contacts:
  a change keeps everything in the card Hubbub doesn't show (pictures and other fields), and a contact changed
  elsewhere meanwhile is shown as it is now instead of being overwritten.
- **Notes**: your Nextcloud Notes, written in Markdown with a preview, saved by themselves as you type (and kept
  on the computer until they are, also while offline). Favorites, categories, and "Save as a note" in a
  message's menu. A note changed elsewhere while you wrote keeps both versions. Needs the Notes app.
- **Whiteboards**: Nextcloud Whiteboard's boards open inside Hubbub (from Files, or from the chat) or in a
  window of their own. In a call, the Whiteboard button puts one of the conversation's boards on the stage, or
  a new one, shared in the conversation so everyone in the call can open it; the others are told and can show
  it with one click. "New whiteboard" in the message box's attach menu shares one in a conversation. Needs the
  Whiteboard app.
- **Sharing in Files**: see who has a file or folder and change it, in the Sharing panel (a file's menu, or
  its share mark). Share with people, groups, teams, conversations or email addresses as you type; choose
  view only or can edit (and file drop for a folder's link), whether they may share it on, until when, and a
  note; make public links with a password, expiry and name, and copy them; stop sharing or delete a link.
- **Suggested contacts from mail** (Settings → Mail, off unless switched on): people who send you mail and
  aren't in your contacts, the most mails first, under Contacts → Suggested from mail. Add one as a contact
  with their name and address filled in, or say no to them. Only who sent each mail is read, from the inbox
  of the last 6 months, on this computer; no-reply senders and services are left out.
- **Mail rules (Sieve)** in Settings → Mail: a Sieve builder. Rules on who sent the mail, who it's to (or Cc),
  the subject, a mailing list, any header (or that it exists), the text or the size; contains, is, matches,
  a pattern (regex) or not; then move or copy to a folder (made when missing), mark as read, star, tag,
  forward (keeping a copy or not), reply automatically, refuse or delete, and stop or go on. Rules are shown as
  sentences, switched on or off and put in order, and only what the server supports is offered. They're kept
  in the active Sieve script on the mail server (ManageSieve, found through the mail domain's DNS too) or
  through Nextcloud Mail's filter server (its Sieve script editor), as chosen or whichever works: for mail
  servers whose filter port is closed, Nextcloud Mail is the way. Rules already in the script, written by hand,
  in Roundcube or as Nextcloud Mail's filters, are shown as Hubbub rules where Hubbub can say them, and saved
  as such; the rest of the script (if/else, variables, Nextcloud Mail's vacation reply) is kept as written,
  shown, and can be changed as text.
- **Senders to mail rules**: in Contacts, tick suggested contacts (or use a contact's card) and add them to a
  rule, or to a new one that moves their mail to a folder.
- **Settings → Mail**: the mail account Hubbub reads (Nextcloud Mail or the mail server), for invitations,
  suggested contacts and mail rules.
- **Downloads list**, top right as in Mattermost: a download shows its progress there (and on the Dock or
  taskbar icon), and can be cancelled. The list keeps the last 50 downloads, also after a restart: open one,
  show it in its folder, download it again (when it failed, was cancelled, or was moved or deleted since), or
  take it off the list. Programs and scripts are shown in their folder rather than opened.
- **Upload progress**: files sent in a conversation show how far they are above the message box, and files
  uploaded in Files in a panel there, each with a way to cancel it (a cancelled file goes back into the message
  box). The Dock or taskbar icon shows uploads and downloads together.
- **A direct message's header** shows the person's picture with their status, and their status beside the name
  (Online, Away, Busy, Do not disturb, Offline), as in Mattermost; their status message is under it. The
  picture opens their profile card.
- **Status next to names in the chat**, as in Mattermost: someone's status emoji, or a dot in their status color
  (online, away, busy, do not disturb), with their status in words on hover. Everyone's status is read in one
  go every minute while Hubbub shows.
- **The left bar your way**: drag the buttons for Chat, Calendar, Contacts, Files, Notes and the Assistant into
  the order you like; Settings → Display has larger buttons, names under them, and (with one server) a simple bar
  without the server's icon and the button to add a server, its badges on Chat.
- **Shortcuts in the left bar**: a folder, one of Files' lists (Whiteboards, Recent, Favorites, the shares), a
  file, a whiteboard, a note, a conversation or a link, added with "Add to the left bar" in their menu (right-click
  a list in Files' sidebar, or the button in Files' header for what it shows), or "Add a link…" by right-clicking
  the bar or in Settings → Display.
  Each has a name and an icon of your choice, sits among the other buttons in the order you drag it to, and is
  lit while it's what you're looking at. A page of your Nextcloud (a Deck board, a table, a form) opens inside
  Hubbub or in a window of its own; other addresses in the browser. Right-click one to change or remove it.
- **Calls**, in the left bar: the calls you made, took and missed, by day, with who, when, for how long, and
  whether you or they called; Missed, Outgoing and Incoming on their own. Call back, or open the conversation.
  The button shows how many calls you missed since you last looked. Read from your conversations' call messages
  (the last 90 days), kept on this computer, and only what's new read after that.
- **Files on invitations and meetings**: attach files to an event in the event dialog, uploaded from the
  computer (into your Calendar folder, with progress) or chosen from your Nextcloud files, as Nextcloud Calendar
  does it. With people invited, the files are shared with them by a view-only link when you save (a tick box
  says so, and can be unticked). The event's panel lists them to open, for you and for those invited.
- **Settings → Features**: switch off any part of Hubbub besides the chat and calls (Today, Threads, Activity,
  Calendar, Contacts, Files, Notes, Whiteboard, the AI assistant). One that's off doesn't show anywhere and does
  nothing in the background; with Threads off, thread replies count as unread in their conversation again.

### Fixed

- Mail with a panel open beside it (a person, an event): the conversation keeps a readable width. The list
  narrows first, and when there's no room for both, Mail shows the list or the conversation with a way back;
  the subject wraps by words, the buttons move under it, and long names end in "…".
- An answer to an invitation from Outlook no longer shows the date "1 Jan 1601": a placeholder date is treated
  as none, and the event's date from your calendar is shown when it's there.

### Security

- node-forge 1.4.4, used for S/MIME: an RSA key with more than two primes could make a signature give away
  part of the private key.
- The tools that build Hubbub get the fixed node-tar (8.1.0) and cross-spawn (7.1.2); neither is in the app.

## [0.10.1] - 2026-12-01

Losing the connection is clearer, and a mail server that stops answering no longer shows an error dialog.

### Changed

- **Losing the connection** reads better. Without a network, one bar across the window says you're offline, instead
  of every server saying so in its sidebar, and Hubbub reconnects as soon as the network is back instead of at its
  next try. A server that can't be reached says why in words ("The server isn't answering", "The server wasn't
  found"), with **Try now**; the technical error is shown when you point at it.

### Fixed

- When the mail server stopped answering during the check for invitations from mail (IMAP), Hubbub showed an
  "Uncaught Exception: Socket timeout" dialog. The check now fails quietly and tries again later, and testing the
  mail server in Settings says "The server stopped answering".

## [0.10.0] - 2026-11-30

Calls get more room, the calendar forwards invitations and copies meeting details, files download straight from
the chat or open in Nextcloud Office, and `hubbub://` links open Hubbub from other apps. Others now see you online
while Hubbub runs, thread replies count in Threads, and muted conversations can be unmuted again.

### Added

- Hubbub links: `hubbub://` and the rest of a Nextcloud link opens it in Hubbub from other apps: a conversation,
  a message, a direct message with a person, a file or a calendar event. "Copy Hubbub link" in a message's and a
  conversation's menu makes one. A link only shows: Hubbub asks before joining a conversation or starting one.
- A larger view in calls: hide the row of people under a shared screen or the speaker (the button next to Grid
  and Speaker; Hubbub remembers it), and full screen for the call (the button next to it, or double-click a
  shared screen; Esc leaves it). While the people are hidden, the stage shows who is speaking, and their videos
  aren't downloaded.
- Download a file from the chat to your Downloads folder, as in Mattermost: the download button on a file or
  picture when you point at it, Download in its menu (the ⋯ button or a right-click), or in Shared items. A name
  already taken gets a number, and "Show in Finder" (or folder) shows where it went.
- "Open in Nextcloud Office" in a file's menu opens a document straight in Nextcloud Office's editor, for the
  types it handles, when the server has Nextcloud Office.
- Copy a meeting's link, or all its details at once (what, when, where, the link, how to dial in) to paste
  into a mail or another chat: from the new info button in a call's header, a meeting's right-click menu and
  side panel in the calendar, the conversation's Info panel, and the right-click menu of a meeting
  conversation in the sidebar. Your own dial-in PIN is never included.
- "Forward invite…" in a meeting's right-click menu in the calendar, to people on your server or anyone by email
  address. Your own meeting gets them as invitees, and Nextcloud sends them the invitation. Someone else's is
  mailed to them from Nextcloud Mail, with a message if you like, when its organizer allows forwarding; their
  answers go to the organizer.
- The People panel of a call lists who was invited but isn't in the call, at the bottom: the conversation's members
  and, for a meeting in your calendar, its invitees (also those invited by email), with their answer (Accepted,
  Maybe, Declined, No answer yet). Ring a member from there, when you may add people to the call.
- Mute someone in a call (moderators): right-click their tile or their name in the People panel, or use the
  microphone button that shows when you point at them there. They're muted the way Talk does it, and told so.
- "Ask the moderators to keep it" in a meeting conversation's Info, for those who aren't moderators (Talk lets
  only moderators keep one from being deleted): a message in the chat that mentions them, sent once you've seen
  it. Servers whose Talk can't keep conversations say so.
- Invitations from mail can come from more folders than the inbox: "Choose folders…" in Settings → Calendar, for
  Nextcloud Mail and for a mail server (IMAP). The inbox stays the default, and folders show as a tree.
- Zoom in the picture viewer: pinch, Cmd/Ctrl + scroll, + and −, or the buttons at the top (0 fits the window,
  1 shows the actual size). Double-click switches between fitted and actual size.

### Fixed

- Others saw you as offline while you used Hubbub: Nextcloud keeps you online only while an app tells it every few
  minutes that you're there, as its web pages do. Hubbub now does too, and shows you as away after five minutes
  without using the computer. A status you chose yourself (Busy, Do not disturb, Invisible) stays as it is.
- A muted conversation couldn't be unmuted ("Could not change notifications: level"): Talk refuses its own
  "default" level. Unmuting now goes back to what Talk starts with (every message in direct messages, mentions in
  channels), and the Info panel shows that level instead of "Default". /unmute no longer says it worked when it
  didn't.
- A reply in a thread made its conversation unread (Talk counts it there), so a direct message lit up for a reply
  you see only in its thread. Replies shown only in their thread are now unread in Threads instead, which shows
  how many threads have new replies, as in Mattermost; the conversation counts only what shows in it. Replies in a
  thread of a direct message count as followed, and in the app's badge, like the messages there.
- Someone in a call could show as muted while you heard them speaking (and their tile lit up). Hubbub missed what
  they said about their microphone while they were still connecting; it now keeps that, and someone you hear
  speaking always shows as unmuted.
- A picture larger than the window couldn't be scrolled in the picture viewer. It now opens fitted to the
  window; zoomed in, it scrolls, or drags with the mouse.
- Invitations in a Nextcloud Mail folder that Mail hadn't copied from the mail server yet made the check fail
  (newer versions of Mail answer differently than before).
- After /rename or /header, the conversation showed its old name or description until the list was next
  loaded.
- Markdown's marks (`**bold**`, `` `code` ``, links, headings) showed in one-line previews: the pinned message bar,
  reply quotes, the Threads list, Today and desktop notifications. They now show the text alone.
- "Import .ics…" and "Export .ics…" under the calendar wrapped onto two lines each in a narrow sidebar.

## [0.9.0] - 2026-11-30

More of Nextcloud inside Hubbub: files open signed in, Activity, booking pages, Find a time and room booking,
and live updates through the push server. Conversations get guests, pictures, voice messages, bots and the Smart
Picker, and the calendar a right-click menu.

### Added

- Guests in a conversation (moderators, Info panel): "Guests can join with the link", with or without a
  password. When the server requires passwords, Hubbub asks for one first. If the server refuses a password,
  its reason is shown.
- Add to a conversation from the Members panel (moderators): people, whole groups and Teams (later members
  get access too), and guests by email address, who get a link to join. Groups, Teams and email guests are
  marked as such in the list.
- A conversation's picture (moderators, Info panel): upload a PNG or JPEG, or pick an emoji and a background
  color, or remove it. Pictures show in the sidebar, as in Talk on the web.
- "Ring for calls" per conversation in the Info panel: off, calls there don't ring or notify you.
- Files open in Nextcloud in a window of Hubbub's, already signed in, so documents open straight in Text, Office
  or the viewer. This applies to files in messages, Shared items, Recent files, notifications and Activity.
  "Open in browser" is still in a file's right-click menu. The window uses the server's app password, which
  Hubbub adds to requests to that server only; links elsewhere open in the browser, and signing out there
  closes the window instead.
- Activity, in the sidebar: what happened to your files, shares, calendars, tasks and comments, by day, with the
  server's filters (By others, By you, Files, Calendar, …). It updates on its own, at once with a push server.
- Booking pages from Nextcloud Calendar: "Your booking pages" in the Smart Picker sends a link to one, with
  its next free times shown. A booking link in a message shows as a card with whose page it is, how long a
  meeting is, the next free times and Book a time.
- Change the color of a Nextcloud calendar from its row in the calendar sidebar. The color is saved in
  Nextcloud; for a calendar shared with you, only for you.
- Right-click an event in the calendar (any view) for what you can do with it:
  - show its details, join its call or open its chat;
  - answer Yes, Maybe or No;
  - edit it, or move it to another of your calendars;
  - cut, copy or duplicate it;
  - email or message the people invited;
  - copy its details, open it in Nextcloud Calendar, or delete it (for a repeating event, this occurrence or the
    whole series).

  Right-click a free time for a new event there, or to paste the copied event. A cut event moves there, and its
  invitees are told. A copy is added straight away, unless people are invited: then the event dialog opens first,
  so invitations are only sent when you confirm. A copy of someone else's meeting is your own private copy,
  without the invitees.

- Files wait in the message box before they're sent, as in Mattermost:
  - from the paperclip, by drag and drop, or pasted;
  - also files added from Nextcloud Files;
  - pictures show a preview, other files their name and size, and each can be removed;
  - they stay when you switch conversations.

  Send uploads them, with what you wrote as the caption of the last file. Files that fail come back into the box.
  Pasted screenshots get a name with the time.

- Settings → Calendar, per server: what Hubbub may do with your calendars.
  - **View and change**: everything, as before.
  - **View and answer invitations**: no creating, changing or deleting.
  - **View only**: Hubbub changes nothing, so no invitations from mail and no busy time either.
  - **Off**: no calendar view, no meetings in Today, no next-meeting strip and no invitations.

  Also new there: turning off desktop notifications for event reminders, and the unanswered-invitation count on
  the calendar switch.

- **Messages**:
  - **Forward** a message to another conversation (files are shared again, mentions become plain names).
  - **Save to Note to self**.
  - **Reply privately**: the direct message with its author, with the message quoted.
  - **Add as a task**: a task in Nextcloud Tasks with a link back to the message.
- **Voice messages**: record one with the microphone button in the message box and send it, as in Talk on the web.
  Voice messages and other sound files play right in the conversation.
- **Archive** and unarchive conversations from their menu. Cmd+K finds archived conversations when you type
  their name.
- **Smart Picker** in the message box: find a file, conversation, person, or whatever the server's apps offer
  (Deck cards, …) and put its link in the message, where it shows as a preview.
- **Talk bots**: moderators turn the server's bots on or off per conversation in the Info panel.
- **Calls**:
  - "Don't ring anyone" in the call options, for a silent call.
  - Push to talk: hold Space while you're muted.
  - Noise suppression can be turned off in Settings → Calls.
  - Dial-in details (conversation ID and your PIN) in the Info panel when calls can be joined by phone, with a
    moderator switch for it.
- **Message search filters**: in which conversation, from whom, and when, with more results on request.
- **Today shows more from Nextcloud**:
  - your **dashboard widgets** (important mail, recommended files, Deck, …), the same as on your Nextcloud
    dashboard to begin with, chosen under "Choose what Today shows from Nextcloud…";
  - your **tasks** from Nextcloud Tasks, to tick off or add to (the first task makes a "Tasks" list when you
    have none);
  - your **recent files**, to open, or to copy a link or a new public link from (right-click).
- **Find a time** in the event dialog: when you and the people you invite are busy on the meeting's day, as
  Nextcloud knows it, and a button for the next time everyone is free.
- **Book a room** in the event dialog, when the server has rooms (Nextcloud's room and resource backends), with
  seats and building; rooms busy at that time are marked. Nextcloud accepts or declines for the room.
- **Cmd+K can search all of Nextcloud**: choose in Settings → Sidebar what it finds besides conversations and
  people (files, messages, mails, …). Nothing extra is chosen at first, so it works as before.
- **Live updates** through Nextcloud's push server (notify_push), when the server has it: new notifications and
  calendar and task changes arrive at once. Settings → Advanced says whether it's connected.
- Files in messages have a right-click menu: open in Nextcloud, copy the link, or create a public link and copy
  it.
- **Call recordings**: when a recording you made is ready (or its transcript or summary), Hubbub notifies you
  and shows it at the top of the conversation, with "Share in chat" and dismiss, as Talk does. Settings → Calls
  can share them in the chat by itself.
- **Reorder the sidebar categories**: Move up and Move down in a category's menu, or drag its header above
  another one. "Usual category order" in the same menu puts them back. The order is kept per server.
- **Three Cleura themes**: Cleura (cleura.com's navy and orange), Cleura AI (the Cleura AI Inference dashboard,
  light) and Cleura AI Night (its night mode).
- **Mark as unread in threads**: on a reply in the thread panel (menu, or Alt/⌥-click), the thread is unread
  from that reply on. It stays unread while the thread is open.
- **Reorder the cards in Today**: drag a card by its title onto another one, or use Move earlier / Move later
  in the card's menu (on hover). "Usual order" puts them back. The order is kept per server.
- **Thread notifications in channels**: a reply in a thread you started or replied in notifies you, as in
  Mattermost. Unfollow the thread to stop that; mentions in it still notify you.
- **Keep a meeting conversation forever** from its menu in the sidebar, or from the bar in the chat once the
  meeting is over, so Talk doesn't delete it (moderators).

### Changed

- Today: each card sits right under the one above it, so there's no empty space under a short card when the
  card next to it is taller.
- Mentions in the message box show the person's name ("@Jane Doe") instead of their user id. Hubbub sends the
  id, so it's a mention as before. Editing and copying a message show names too.
- In a channel that notifies only for mentions, a message notifies only when it mentions you itself. Before,
  any new message did while an older mention was still unread.

- Group messages (direct messages with several people) count every new message and notify like a one-to-one
  direct message, as in Mattermost, instead of only for mentions. A notification level set for the
  conversation still comes first.
- Past meetings stay in the sidebar for 30 days by default (was 3), and the Meetings category starts expanded.
  A meeting with a call or message in the last day shows even when Meetings is collapsed: a meeting's chat no
  longer disappears from the sidebar right after the call.
- Desktop notifications are shown from the main process, so Hubbub hears it when the system refuses one and
  says why, once, instead of staying silent.

### Security

- Adding a server opens only a sign-in page on that server (https when the server is https). Before, the
  server could make Hubbub open any kind of link, such as a local file or another app's link.
- Updates and cancellations of meetings from mail are applied only when they name the meeting's own
  organizer, and never to meetings you organize: anyone who knew a meeting's ID could cancel or change it
  by mail.
- A saved password for a mail server, iCloud or another CalDAV server is used only for the server and user
  name it was given for. Change either (or the port or security of a mail server) and Hubbub asks for the
  password again.
- A server added with https stays on https, even when its sign-in reports an http address (a proxy that
  doesn't tell Nextcloud about https), and live updates use an encrypted connection then. Adding an http
  server shows a warning.
- A message can no longer show a link of its own as a mention (of you, or with another name over
  someone's profile).
- A message with a very long run of "[" no longer slows down drawing the conversation.
- The apps are built with Electron's fuses set: they can't be run as plain Node.js, take no
  `NODE_OPTIONS` or `--inspect`, and load only their own, integrity-checked `app.asar`.
- Releases: the build jobs can no longer write to the repository; a separate job uploads the installers to
  the draft release. A macOS build without Hubbub's certificate now fails instead of shipping signed ad hoc.

### Fixed

- Turning off call notifications for a conversation (in Talk on the web) is now respected: Hubbub read the
  setting under the wrong name, so those calls rang anyway.
- "Send without notification" notified everyone all the same: the setting wasn't passed on to Talk.
- The test notification in Settings → Notifications showed nothing and said nothing when macOS refused it. It
  now says what happened, with a link to the system's notification settings.
- The Smart Picker and the "Choose what Today shows" list had no background, so the chat showed through them.
- Threads in the sidebar turns bold when a thread you follow has new replies, without opening it first: Hubbub
  now looks for new replies in the background (reply chains only show up in the conversations' messages).
- A reply in a thread notifies you even when you have its conversation open (the reply shows in the thread,
  not in the conversation), unless you have that thread open. The notification says it's in a thread and
  opens it.
- Today showed "Loading…" for ever for dashboard widgets that only have Nextcloud's older item API, such as
  Recommended files, and for any widget whose loading failed. They now load, or say they couldn't.

## [0.8.0] - 2026-11-27

Your private calendars beside your work ones (with busy time for colleagues), and your Nextcloud's AI in its own
view: chat, every tool it offers, and the model you want.

### Added

- Calendars from elsewhere beside your Nextcloud calendars: a calendar link (Google's secret address, an iCloud
  public calendar, an Outlook published calendar), an iCloud account (with an app-specific password) or another
  CalDAV server. Hubbub reads them itself on your computer, so private calendars never go through Nextcloud; the
  link and password are kept encrypted. They're read-only, show in the views, Today and the next-meeting strip,
  and are added and changed from the calendar's sidebar or Settings → Calendar.
- Busy time from those calendars, copied into a Nextcloud calendar of your choice (optional, per calendar), so
  colleagues see you're busy when they book a meeting: from today and 60 days ahead, with only the time and a
  title such as "Busy", no invitees, and kept in step as the calendar changes. Removing the calendar or turning it
  off removes the copies.
- Subscriptions you have in Nextcloud Calendar (calendar links Nextcloud fetches) show as read-only calendars.
- Any color for a calendar link or a server, not only the preset ones: the last swatch opens the system color
  picker, and a hex code can be typed or pasted.
- **Assistant**: a third view per server (the sparkles under Chat and Calendar), when the server has AI.
  - **Chat with AI**: Nextcloud Assistant's conversations, the same as on the web. Answers appear as they're
    written, with the place in line while the server is busy, and Stop. You can write an answer again, rename a
    conversation, let the AI remember it, or delete it. With the Context Agent, the AI can act for you (add
    events, send messages, …): it shows what it wants to do, who it affects and whether it can be undone, and
    waits for Do it or Don't.
  - **Tools**: everything else the server's AI offers (free prompt, summarize, proofread, change tone,
    translate, generate images, analyze images, transcribe audio, generate speech, …), grouped by what they
    work with. Each tool's form is built from what the server says it takes, with its other choices (such as
    the model) under More options. Files come from Nextcloud Files or this computer. Results show text,
    images and speech, with Copy and Save to Nextcloud, and "Notify me in Nextcloud when it's done".
  - **Earlier results**: the tool runs your server keeps, to open again or remove.
- **Settings → AI**, per server:
  - **The model and the maximum answer length**, used for everything Hubbub asks the AI (writing help,
    translations, thread summaries and the tools), where the server offers a choice. This is the OpenAI and
    LocalAI integration up to version 5. Your administrator's limit on the answer length still applies.
  - What the server's AI can do.
- Writing help can change the tone of a draft (friendlier, more formal, less wordy, …), with the tones the
  server offers. While it waits, it says where it is in line on the server.
- Thread summaries show their place in line and the summary as it's being written.

### Changed

- Messages are translated by the server's AI when Talk says it can, as Talk recommends, instead of the older
  translation API. The older API is still used when it's the only option.

### Fixed

- Nextcloud's contact birthdays calendar counted as one you can add events to.

## [0.7.0] - 2026-11-26

More of the meeting inside the call (everyone's video, the people and the chat beside it, asking to moderate),
meeting chats you can keep, calendar files, and your aliases as yours.

### Added

- In calls with many people, the "+N more" tile shows everyone: the grid then keeps tiles at a usable size and
  scrolls, and "Show fewer" goes back.
- The call view has a side panel with who is in the call (raised hands first, with microphone and camera state) and
  the conversation's chat, to read and write without leaving the call, also in the call's own window.
- Hovering a reaction under a message shows who reacted.
- Your email addresses in Settings → Calendar, where an alias can be added to your Nextcloud account (Nextcloud asks
  for your password once; it isn't kept). A meeting organized from an address that looks like yours but that
  Nextcloud doesn't know shows "Is … you?" with the same button; once added, you can edit it and Nextcloud sends
  your changes to the invitees. Your aliases in Nextcloud Mail count as yours too, with the same button, since
  Nextcloud only emails answers and meeting changes from your account's addresses. An address the account already
  has is simply taken.
- Import and export of calendars as .ics files, from the calendar's sidebar: export saves a whole calendar where you
  choose; import adds a file's events to the calendar you pick, leaves out events already in it, and sends nobody
  anything, also for meetings with invitees (editing one later sends your change as usual).
- Invitation options for meetings with invitees: "Invitees can forward the invitation" and "Invitees can propose a
  new time", as Outlook and Teams respect them.
- Conversations joined through their link (meetings you weren't invited to): Talk takes you out of them when you
  leave, so they vanish from your list everywhere, although the conversation and its chat remain. Hubbub remembers
  them: Cmd+K finds them ("you left · open again") and opens them again with the chat. While you're in one, a bar
  offers to join permanently (when the conversation is open to everyone on the server) or to ask the moderators to
  add you. A calendar meeting's Open chat and Join call now join through the link in Hubbub instead of opening the
  browser.
- Keeping meeting conversations: Talk deletes the conversations of calendar meetings some time after the meeting
  (28 days by default) and instant meetings after a day without activity, chat and all. Their Info panel says when,
  and moderators get **Keep this conversation** (and a bar in the conversation when it's due soon), so Talk doesn't
  delete it; it stays under Meetings in Hubbub.
- Asking to become a moderator during a call, from the call's people panel. Moderators using Hubbub get the request
  in the call with Make moderator and Not now; when nobody answers within a minute, it can be asked in the chat,
  mentioning the moderators so they're notified on any device.

### Changed

- The bell closes the notification panel again, and opening a notification dismisses it (in Nextcloud too, so it's
  gone on your other devices).
- Editing a meeting you organize from another of your addresses keeps that address as the organizer, instead of
  adding your main address as a second organizer.
- The mediapipe library for background blur is updated to 1.2.3.

### Fixed

- Invitations that reached an alias before Hubbub knew it as yours list you twice: at the alias, and at your main
  address, which Hubbub added so you could answer. Once the alias became yours, they showed up as unanswered again
  although you had answered. Your answer now counts, and you're listed once.

## [0.6.0] - 2026-11-25

Your day at a glance, a notification center, out of office, files and shared items, contacts, moderation and
breakout rooms, AI from your Nextcloud, and invitations straight from your mail server.

### Added

- **Today**: a new first item in the sidebar with your day at a glance: the rest of today's meetings and
  tomorrow's, with Join; mentions and direct messages waiting for you and followed threads with new replies;
  invitations you haven't answered, with Yes, Maybe and No; the server's latest notifications; and your status
  and out-of-office at the top.
- **Notification center**: a bell in the header with everything Nextcloud notifies you about on the server,
  not only Talk (shares, calendar reminders, Deck, mentions in documents, …), with their own buttons, opening
  Talk links in Hubbub, and dismissing one or all (in Nextcloud too).
- **Out of office** (Nextcloud 28+), in the menu under your picture: the days you're away, a short and a long
  message and who to contact instead. Direct messages with someone who is away show it above the message box,
  and so do profile cards.
- **Share from Nextcloud Files**: the paperclip offers your Nextcloud files next to uploading from the
  computer. Browse your folders, pick one or more files and share them into the conversation (or thread),
  without downloading or uploading them again.
- **Shared items**: a button in the conversation header lists what was shared there, newest first: pictures
  and videos as a grid, files, voice messages, recordings, polls, locations and Deck cards, each with more on
  request and a way back to the message.
- **Contacts** from Nextcloud Contacts: they're suggested when you invite people to an event, people outside
  your server open a card with what your contacts say about them (company, title, emails, phones, address),
  and profile cards add the phone numbers you keep for a colleague.
- **Moderation**, in a conversation's Info panel for moderators: the lobby (with a time it opens by itself),
  read-only, deleting messages after a while, who can mention @all, who can find the conversation, what
  everyone can do (calls, microphone, camera, screen, writing, reacting), banned people, and deleting all
  messages. In the member list: make or remove moderators, set one person's permissions, remove or ban them.
  People who aren't moderators see a lobby screen while the lobby is on.
- **Breakout rooms**: moderators set up rooms (spread automatically, or people choose), open and close them,
  message all rooms, and see who is where and who asks for help. Everyone gets a banner with their room, can
  ask for help and go back; a call moves along when the rooms open and close.
- **Call recording** (with a recording server): moderators record video or audio only, and everyone sees a REC
  badge in the call.
- **Live captions** (with Nextcloud's live transcription app): a captions button in the call shows what people
  say as subtitles.
- **AI** (with an AI provider on the server, such as Nextcloud Assistant): summarize what you missed in a
  conversation (a button in the header, and a bar when there are many unread messages) or a thread; translate a
  message, into the language you pick; and writing help in the message box to rephrase, simplify, make more
  formal or translate your draft, with Undo.
- **Invitations straight from your mail server**: besides Nextcloud Mail, Hubbub can read meeting invitations
  directly from an IMAP server (Settings → Calendar → Invitations from mail → Mail server). It opens the folder
  read-only, so mails stay unread, and keeps the password in the system's keychain. Test connection checks the
  settings and lists the folders.
- **Check now** for invitations from mail, in Settings → Calendar, with what the last check found (new and
  updated invitations, or what went wrong).
- **Debug log** for invitations from mail, under "Show debug" in Settings → Calendar: what every check did with each
  mail and invitation in the last hour, with Copy, and "Look at all mail again" to check mails that were already
  handled.

### Changed

- Invitations to your additional email addresses (Nextcloud personal settings) are recognised as yours, with Yes,
  Maybe and No. An invitation forwarded to you, or sent to an address Nextcloud doesn't know, gets you added as an
  invitee without an answer, so you can answer it and the organizer hears from you. Run "Look at all mail again"
  to fix invitations added before.
- The day and week views start early enough to show meetings before 08:00.
- <kbd>Cmd/Ctrl</kbd>+<kbd>A</kbd> outside a text field selects the message you're writing, not the whole window.

### Fixed

- Adding an invitation from mail to the calendar made Nextcloud send the organizer an answer for you ("needs
  action", which Outlook shows as accepted). Invitations are now added without any answer; the organizer only
  hears from you when you answer yourself.
- An older cancellation was applied on top of a newer invitation, hiding the meeting (a cancellation for version 2
  of a meeting already at version 3). Cancellations now only apply when they're as new as the meeting, mails are
  handled oldest first, and a meeting cancelled that way comes back with "Look at all mail again".
- Calendar events were read from Chromium's cache, which kept them for a while because the calendar sends no caching
  rules. A change was then made to an old version and refused ("the event was changed elsewhere"): updating
  invitations from mail, and possibly answering or editing events. Events are now always checked with the server,
  and the ETag to save with comes from the calendar itself, so web servers that compress (Apache's "-gzip") don't
  break saving either.
- One invitation that couldn't be saved stopped the whole check for invitations from mail ("HTTP 412"). Now the
  others are still added, the failing one is named with the reason and tried again next time, and an invitation
  whose file name is already taken in the calendar is saved under another name.
- Looking for an invitation already in the calendar matched other events whose ID merely contained its ID, so
  such an invitation could be skipped.

## [0.5.0] - 2026-11-24

A calendar next to the chat, meeting invitations from Nextcloud Mail, your custom status, profile cards and link
previews.

### Added

- Calendar: each server has a chat and a calendar switch under its icon in the left rail. The calendar shows
  your Nextcloud calendars (the same ones, colors and sharing as Nextcloud Calendar) by day, week (Monday to
  Friday, or with the weekend), month or as an agenda for the next two weeks. Calendars can be hidden, and
  repeating events, invitations you haven't answered and all-day events show as in Nextcloud Calendar.
  Changes made elsewhere appear within half a minute.
- The event panel shows when and where, the reminders, who is invited and their answers, and for meetings
  with a Talk conversation **Join call** (with the call options) and **Open chat**.
- The next meeting with a call shows under the calendars, and from 10 minutes before it starts in the chat
  sidebar too, with Join.
- Answer invitations with Yes, Maybe or No in the event panel; Nextcloud tells the organizer.
- Create events with **New event** or by clicking a free time in the day or week view, and edit or delete your
  own: title, time or all day, repeat (daily, weekdays, weekly, monthly), calendar, place, reminder and
  description. Invite people of your server or anyone by email address; Nextcloud sends the invitations, the
  updates and the cancellations. **Add a Talk conversation** creates the meeting's conversation, with the
  invited people of your server in it, and links it to the event.
- Deleting one occurrence of a repeating event or the whole series. Edits to a repeating event apply to the
  whole series.
- Reminders from Nextcloud for your events show as desktop notifications; clicking one opens the event.
- Repeating events can repeat every N days, weeks, months or years: on chosen weekdays, on chosen days of the
  month or on, for example, the last Friday, in chosen months, and end never, after a number of times or on a
  date. A summary says it in words. Rules set elsewhere that Hubbub can't show are kept as they are.
- A default calendar for new events, per server, in Settings → Calendar.
- Web addresses in an event's place and description are links.
- Week numbers (ISO, Monday-first) in the small month, the week view and the month view, turned on in the new
  Settings → Calendar, which also has the weekends in the week view and the next-meeting strip.
- An event can be moved to another of your calendars, also after you've answered it: pick the calendar in the
  event panel or the edit dialog. Nobody is told, and the answers stay as they are.
- A repeating invitation can be answered for every occurrence or for just one.
- Invitations from Nextcloud Mail: meeting invitations that arrive in your Nextcloud Mail inbox (from
  Microsoft Teams, Outlook, Google and others) are added to your default calendar, once, and follow the
  organizer's updates and cancellations. The mails stay unread. Turned on per server in Settings → Calendar;
  works while Hubbub runs, checking the last 30 days of the inbox every 5 minutes (first fetching new mail into
  Nextcloud Mail, which otherwise may not have it yet).
- Invitations you haven't answered are listed in the calendar's sidebar, with Yes, Maybe and No, and counted on
  the calendar switch in the server rail. That includes invitations from colleagues on your server.
- Teams, Zoom, Google Meet and Webex meetings get a button to join them in the event panel.
- Your status: the menu under your picture has **Set a custom status**, a dialog like Nextcloud's own with
  Online, Away, Busy, Do not disturb and Invisible, a message with an emoji, suggestions (in a meeting, working
  remotely, out sick, vacationing, traveling, …) and when it clears (after 15 minutes up to this week, or at a
  chosen time). The menu shows your message and clears it with one click; `/status` sets it too.
- Profile cards: click someone's name or picture (in messages, @-mentions, the member list and event invitees)
  for their card: a bigger picture, title, company, email, phone, website and address as they share them in their
  Nextcloud profile, their status and message, their local time when it differs from yours, and when they were
  last active, with buttons to message or call them.
- Link previews: a message with a link shows a preview of the first one, with the site, the page's title,
  description and picture, like in Mattermost. Your Nextcloud server fetches the page (as for Talk on the web,
  which shows the same preview), so the site never sees you. Can be turned off in Settings → Display.
- The left sidebar can be made wider or narrower by dragging its edge; double-click for the default width.

## [0.4.0] - 2026-11-24

Call options with device checks, switching devices during calls, emoji by name, and macOS builds that keep
their permissions across updates.

### Added

- Emoji by name: type `:` and a couple of letters (`:thu`) for suggestions, pick with the arrow keys and
  Enter or Tab. A complete shortcode like `:tada:` or `:+1:` becomes the emoji.
- Emoticons become emoji as you type: `:-)` 🙂, `;)` 😉, `:D` 😃, `<3` ❤️ and more. Backspace right after
  brings the text back, nothing changes inside code, and it can be turned off in Settings → Advanced.
- Call options before starting or joining a call: pick camera, microphone and speaker, with a camera
  preview (blur included), a microphone level and a test sound; start muted or with the camera on; and
  choose how the call shows: in the sidebar, in the window or in its own window. The choices are kept, and
  the options can be turned off in Settings → Calls. Answering an incoming call still joins right away.
- During a call, the arrows next to the microphone and camera buttons switch microphone, speaker or camera
  (and blur), in the call view, its own window and the sidebar. Changing a device in Settings → Calls also
  applies to a running call.

### Changed

- macOS: Hubbub is signed with its own certificate instead of ad hoc. macOS now sees every version as the same
  app, so permissions like Screen Recording, the camera and the microphone are kept across updates (after
  updating to this version they have to be allowed once more). Updates are only installed when they are
  signed with the same certificate.

### Fixed

- Sharing your screen on macOS showed an empty list, without a word, when Screen Recording looked allowed but
  belonged to an earlier version of Hubbub. The picker now explains how to allow it again.
- "Check for Updates…" in the menu now always answers, in a dialog: up to date, downloading, ready to
  restart, or what went wrong.
- The message box no longer moves when "… is typing" appears or disappears under it.
- The microphone and camera chosen in Settings → Calls are actually used; calls took the system's default
  microphone before. If the chosen device is unplugged, the system's default is used.

## [0.3.0] - 2026-11-24

Polls, pinned messages, reminders, scheduled messages, meetings, typing indicators, slash commands and
background blur.

### Added

- Typing indicators: "Alice is typing…" under the message box, sent and shown the way Talk on the web does
  (works both ways with it). Hubbub now takes part in the conversation on screen like Talk on the web, and
  leaves it a minute after its window is hidden, so other devices are notified again.
- Slash commands: type `/` for suggestions. `/away`, `/online`, `/dnd`, `/offline`, `/status`, `/msg`, `/call`,
  `/invite`, `/kick`, `/join`, `/leave`, `/mute`, `/unmute`, `/header`, `/rename`, `/poll`, `/meeting`, `/me`,
  `/shrug`, `/code`, `/search`, `/settings` and `/help`. Unknown commands are sent as messages (for Talk bots); `//` sends a
  message starting with `/`.
- Polls: create one with the chart button in the message box or `/poll [question]` (single or several answers,
  results visible or hidden until it ends), vote and change your vote in the conversation, and end it.
- Read receipts on your own messages: ✓ sent, ✓✓ read by everyone, when the server shares read status.
- Pinned messages: pin from a message's menu for 24 hours, 7 days, 30 days or until unpinned (in direct
  messages, or as a moderator). The latest pin shows in a bar above the conversation, which you can hide for
  yourself.
- Remind me later: from a message's menu, in 20 minutes up to next Monday or at a time you pick. A desktop
  notification tells you when it's time, and "Upcoming reminders" in the account menu lists them.
- Send later: the arrow next to Send schedules a message, or sends it without a notification. "You have
  scheduled messages here" above the message box lists them, to send now, change the time or delete.
- Important conversations notify you even on Do not disturb, and sensitive ones hide the message text in
  notifications; both are in the conversation menu.
- Schedule a meeting from the conversation menu, the Info panel or `/meeting`: Talk puts it into the calendar
  you pick and invites the conversation's members (your Nextcloud account needs an email address for that).
  The Info panel lists the conversation's meetings this week.
- Background blur for your camera in calls: the sparkles button in the call view, or Settings → Calls. A
  segmentation model finds you in every frame, on your own computer, and the rest is blurred. The setting is
  kept for later calls.
- The side panel (threads, members, info, search) can be resized by dragging its edge, and the size is kept;
  double-click the edge for the default size.

### Changed

- In narrow conversations the message box hides strikethrough, quote and list buttons, so Send stays on the
  same line (the Markdown still works).

## [0.2.0] - 2026-11-24

Calls in Hubbub, group messages and in-app updates.

### Added

- Audio calls in Hubbub: start or join a call from the conversation header, with a call widget in the sidebar
  (who is in the call and speaking, mute, leave). Incoming calls ring and show Join / Decline; ringing can be
  turned off in the new Settings → Calls, which also has microphone and speaker selection. Calls need a server
  with the High-Performance Backend; encrypted and federated calls, and servers without it, open in the
  browser.
- Video calls: turn your camera on and off during a call, and open the call view for a video grid that
  sizes itself to the window and, in larger calls, keeps the people who are talking or have their camera on
  in view. Video is only downloaded while it is on screen. Camera selection in Settings → Calls.
- Screen sharing: share an entire screen or one window, picked with live previews. A shared screen takes the
  stage in the call view, with the participants in a row below it, and the sidebar shows who is sharing.
  Sound shared along with a screen (e.g. from a browser tab in Talk on the web) is played.
- Group messages: pick several people in "Direct Messages" for a conversation with all of them, listed under
  Direct Messages. Picking the same people again opens the existing one.
- "Start a call" in the + menu calls one or more people right away.
- Add people to a running call: ring conversation members who aren't in it, or add someone new (moderators;
  in a group message the new person's name is added to it). A one-to-one call moves to a group message with
  everyone, keeping your microphone, camera, screen share and the call view or window as they were.
- Switching to another call (e.g. joining one from its incoming call card) keeps your microphone, camera and
  call view; a screen share is not carried into a different call.
- Raise your hand and send emoji reactions in calls.
- Speaker view: the person talking large, everyone else in a row below; switch between grid and speaker in the
  call view.
- Simulcast: your camera is sent in three qualities and everyone receives the one that fits their tile, which
  keeps large video calls smooth.
- Incoming calls ring within a few seconds: Hubbub checks Nextcloud's notifications every few seconds (cheap,
  as nothing is sent when nothing changed) and refreshes right away when a call or mention comes in.
- Pop out a call into its own window and keep chatting in the main window. Closing that window puts the call
  back into the sidebar; it doesn't hang up.

- In-app updates everywhere: the unsigned macOS app now downloads and installs updates itself (checked against
  the release's checksums, swapped in when Hubbub quits or restarts), and Linux .deb and .rpm installs update
  from inside the app too (asking for the administrator password). Settings → About shows progress, a "What's
  new" link and Restart now; the banner can be dismissed until quitting.
- **Deck's guide** covers sharing a board, a card's attachments, a board's tags, moving lists and the "done"
  list, and its "Not in Hubbub yet" is down to card colours, start dates, a board's other settings and
  Upcoming cards. The hint on a board's **Open in Nextcloud** says the same.

### Fixed

- Linux: the app showed a generic icon. The packages now install the icon in all the sizes desktops look up
  (only 1024×1024 before), and the window is linked to its launcher entry
  (`io.github.tobberydberg.hubbub.desktop`).

## [0.1.0] - 2026-11-23

First release: a Mattermost-style desktop client for Nextcloud Talk on macOS, Windows and Linux.

### Added

- Multiple Nextcloud servers in a server rail, with unread and mention badges per server.
- Sidebar with Favorites, custom categories (synced via Talk conversation tags on Talk 24+), Channels
  and Direct Messages; drag-and-drop between categories; per-category sorting.
- Chat with Markdown, @mentions with autocomplete, emoji reactions, quote replies, editing and deleting.
- Collapsed reply threads (on by default, Settings → Display): replies only show in the thread panel, and the
  original message gets a footer with repliers, reply count, last reply time and a Follow button.
- Follow and unfollow threads. Native Talk threads (Talk 22+) store this on the server; reply chains are
  followed locally. You automatically follow threads you start, reply to or are mentioned in.
- A Threads view listing native threads and reply chains from your recent conversations, with unread markers,
  an Unreads tab and "Mark all as read".
- Meetings: conversations the Calendar creates for events (and instant meetings) get their own collapsed
  Meetings category with a calendar icon and the meeting time ("Now", "Tomorrow 10:00"). Upcoming meetings
  come first, running and soon-starting ones stay visible when collapsed, and past meetings are hidden after
  3 days (adjustable from the category's ⋮ menu). The conversation header shows the meeting's date and time.
- "Mark as meeting" / "Not a meeting" for meeting conversations Talk doesn't mark itself, such as calendar
  links created before Talk 21. Stored locally; these are never hidden as past meetings.
- Find Channels (Ctrl/⌘+K) across all servers, including people you don't have a direct message with yet,
  with All / Unread / Meetings filters (Tab cycles them).
- "Mark as unread" on any message (post menu, or Alt/⌥+click).
- File uploads (button, drag-and-drop, paste) with image previews.
- Message search, desktop notifications and dock/taskbar badges.
- Themes: Denim, Sapphire, Quartz, Indigo, Onyx, or follow the system.
- Right-click menu with spelling suggestions, "Add to dictionary", cut/copy/paste and link/image actions.
- Tray icon on Windows and Linux (with an unread dot); closing the window keeps Hubbub running there.
  Settings → Desktop: start at login, keep running in the background, check spelling.
- Login via the Nextcloud browser login flow; app passwords stored in the OS keychain. When an app password is
  revoked, Hubbub shows a notification, marks the server in the rail and offers "Sign in again".
- Servers with self-signed or company-internal certificates: review the certificate (issuer, validity,
  SHA-256 fingerprint) and trust exactly that certificate for that server.
- Drafts are kept across restarts.
- Update checks against GitHub Releases. Windows and the Linux AppImage update automatically; the unsigned
  macOS build links to the new release instead.

[Unreleased]: https://github.com/tobberydberg/hubbub/compare/v0.19.0...HEAD
[0.19.0]: https://github.com/tobberydberg/hubbub/compare/v0.18.1...v0.19.0
[0.18.1]: https://github.com/tobberydberg/hubbub/compare/v0.18.0...v0.18.1
[0.18.0]: https://github.com/tobberydberg/hubbub/compare/v0.17.0...v0.18.0
[0.17.0]: https://github.com/tobberydberg/hubbub/compare/v0.16.0...v0.17.0
[0.16.0]: https://github.com/tobberydberg/hubbub/compare/v0.15.0...v0.16.0
[0.15.0]: https://github.com/tobberydberg/hubbub/compare/v0.14.0...v0.15.0
[0.14.0]: https://github.com/tobberydberg/hubbub/compare/v0.13.1...v0.14.0
[0.13.1]: https://github.com/tobberydberg/hubbub/compare/v0.13.0...v0.13.1
[0.13.0]: https://github.com/tobberydberg/hubbub/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/tobberydberg/hubbub/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/tobberydberg/hubbub/compare/v0.10.1...v0.11.0
[0.10.1]: https://github.com/tobberydberg/hubbub/compare/v0.10.0...v0.10.1
[0.10.0]: https://github.com/tobberydberg/hubbub/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/tobberydberg/hubbub/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/tobberydberg/hubbub/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/tobberydberg/hubbub/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/tobberydberg/hubbub/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/tobberydberg/hubbub/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/tobberydberg/hubbub/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/tobberydberg/hubbub/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/tobberydberg/hubbub/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/tobberydberg/hubbub/releases/tag/v0.1.0
