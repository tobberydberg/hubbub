# Chat

Hubbub's chat is Nextcloud Talk, with a sidebar like Mattermost's. Everything you do here is in Talk, so it shows
the same in Talk on the web and on your phone.

## The sidebar

At the top of the sidebar, three lists:

- **Threads** lists the threads you follow, with those that have new replies first.
- **Unread** lists every conversation with something new, newest first, with a line of its last message
  and how many are unread. **Mark all as read** catches you up at once.
- **Drafts** lists the messages you started and didn't send, newest first, also those in a thread. Click
  one to go on writing it, or delete it with the bin. Drafts are kept, also after a restart.

Each is in bold while it holds something. Under them, the sidebar lists your conversations in groups:
**Favorites**, your own **categories**, **Channels**, **Meetings** and **Direct Messages**. To also gather the
unread conversations in an **Unread** group at the top of the list, as on the iPhone, choose **Settings →
Chat and calls → Sidebar → Unread conversations → Also at the top**. The group folds like the others, and a
conversation you open from it stays there until you open another one.

- **Unread** conversations are in bold, also muted ones.
- **A number** on a channel is how many unread messages mention you (or reply to you); on a direct
  message, how many are unread. Muted conversations never get one.
- **The Chat button** in the left bar has a dot when something is unread, and a number when messages
  mention you or direct messages are unread (muted conversations don't count).

- **Your own categories**: **Create new category** in the menu under the server's name at the top of the
  sidebar; drag conversations between categories, sort
  each one alphabetically or by recent activity, and put the categories in the order you like (drag a
  category's header, or Move up / Move down in its menu). On Talk 24 and later, categories are kept on the
  server (Talk's conversation tags), so they're the same everywhere.
- **Meetings** holds the conversations of calendar meetings, with their time. Running and soon-starting
  meetings stay visible even when the category is collapsed; past ones tidy themselves away after 30 days
  (change that in the category's menu). **Mark as meeting** / **Not a meeting** in a conversation's menu
  moves one in or out.
- **Group messages**: direct messages with several people are listed under Direct Messages, as in
  Mattermost.
- **Archive** a conversation from its menu to put it away. ⌘K still finds it.

Find any conversation or person on any server with **⌘K** (Ctrl+K). <kbd>Tab</kbd> switches between All,
Unread and Meetings. Move through your conversations with ⌥↑ / ⌥↓ (Alt+↑ / Alt+↓), and through the unread ones
with ⌥⇧↑ / ⌥⇧↓ (Alt+Shift+↑ / Alt+Shift+↓).

## Writing messages

Type in the message box and press <kbd>Enter</kbd> to send; <kbd>Shift</kbd>+<kbd>Enter</kbd> makes a new
line. If you'd rather send with Ctrl/⌘+Enter, turn on **Settings → Chat and calls → Writing messages → Send
messages on Ctrl/⌘+Enter**.

- **Formatting**: Markdown, code blocks and tables. ⌘B and ⌘I (Ctrl+B, Ctrl+I) make text bold or italic.
- **Mentions**: type `@` and a few letters. Mentions show people's names, not their user ids.
- **Emoji**: type `:` and a couple of letters (`:thu`) for suggestions; a full code such as `:tada:` becomes
  the emoji. Emoticons like `:-)` turn into 🙂 as you type (<kbd>Backspace</kbd> right after brings the
  text back; turn this off in Settings → Chat and calls → Writing messages).
- **Files**: add them with the paperclip, by dragging them in or by pasting. They upload right away and
  wait in the box until you send. The paperclip also shares files from your Nextcloud, without uploading
  them again, and offers **New whiteboard**.
- **Voice messages**: record one with the microphone button.
- **Polls**: the chart button or `/poll`, with one or several answers and results visible or hidden until
  it ends.
- **Smart Picker**: find a file, a conversation, a person or whatever your server's apps offer (Deck cards
  and more), and put its link in the message.
- **Offer times**: free times from your calendar, written into the message, optionally held in your
  calendar.
- **Send later or silently**: the arrow next to Send schedules the message, or sends it without notifying
  anyone. "You have scheduled messages here" above the box lists them, to send now, move or delete.
- **Writing help**: with AI on your server, rephrase, simplify, change the tone or translate your draft.

Press <kbd>↑</kbd> in an empty message box to edit your last message, or choose **Edit** in a message's
**⋯** menu. The message opens in its place with the same formatting bar, emoji, Smart Picker and Offer times
as the message box; <kbd>Enter</kbd> or **Save** saves, <kbd>Esc</kbd> or **Cancel** cancels. Drafts are kept, also after a restart.

### Without a connection

You can write and send while you're offline, or while the server can't be reached. A message you send waits
in the conversation, marked **Waiting to send**, and goes by itself once the server can be reached again, in
the order you wrote it. Until then **Edit** puts it back in the message box (with its files) and **Remove**
takes it away. Waiting messages are also listed under **Messages** behind the cloud button at the top right
("2 messages to Design team"), and the conversation shows a small cloud in the sidebar.

- **Files** you add offline (picked, dragged in or pasted) are marked **Waiting for connection**, and Hubbub
  keeps a copy of each on this computer. The copy is what's uploaded, so moving or deleting the original
  meanwhile doesn't matter. Copies are removed once the message is sent or the file taken out. There's no
  limit on size, but past about 500 MB of waiting files Hubbub says how much it keeps.
- **A message that doesn't get through** because the connection went also waits, and goes once it's back.
  Hubbub looks in the conversation first, so a message the server got without answering isn't sent twice.
- **A message the server refuses** (a file too large, your Nextcloud full, a conversation you left) stays
  with the reason and **Try again**, **Edit** and **Remove**. Messages you write after it to the same
  conversation wait behind it, so they arrive in order.

Waiting messages and their files are kept when you quit Hubbub, and go when you're back. They're removed
with the server if you remove it from Hubbub.

When Hubbub starts without a connection, the sidebar shows your conversations as they were last time. A
conversation opened then shows the messages waiting in it, and says that earlier messages load when you're
connected. As soon as the server answers, its list takes the place of the kept one.

### Slash commands

Type `/` for the list. Commands Hubbub doesn't know are sent as messages, so Talk bots still get them;
start with `//` to send a message that begins with `/`.

| Command | What it does |
| --- | --- |
| `/away`, `/online`, `/dnd`, `/offline` | Set your status |
| `/status [message]` | Set your status message, or clear it |
| `/msg @someone [message]` | Open a direct message, and send a message if you add one |
| `/call [@someone …]` | Start a call here, or call people |
| `/invite @someone …`, `/kick @someone` | Add people to this conversation, or remove someone |
| `/join conversation`, `/leave` | Open a conversation by name, or leave this one |
| `/mute`, `/unmute` | Mute or unmute notifications for this conversation |
| `/header text`, `/rename name` | Set the description, or rename this conversation |
| `/me action` | Send an action in italics, like /me waves |
| `/poll [question]` | Create a poll |
| `/meeting` | Schedule a meeting for this conversation in your calendar |
| `/shrug [message]` | Add ¯\\\_(ツ)\_/¯ to your message |
| `/code text` | Send text as a code block |
| `/search terms` | Search messages |
| `/settings`, `/help` | Open the settings, or show the commands |

## Reading and replying

- **Threads**: replies are collapsed into threads, as in Mattermost; the message shows who replied and how
  many. The thread opens on the right, and stays open when you switch conversations. You follow threads
  you start, reply to or are mentioned in; follow or unfollow any other. Turn collapsed threads off in
  **Settings → Appearance**.
- **Pointing at a message** shows its quick reactions, **Add reaction**, **Reply** and **⋯** (the message's
  menu). In the Standard layout they sit at the message's right end, also on others' messages, clear of
  the sender's name.
- **Reactions**, quote replies, **Reply privately** (a direct message with the author), **Forward** to
  another conversation, **Save to Note to self**, **Save as a note**, **Add as a task** and **Follow up on
  this…** are in a message's menu.
- **Mark as unread** from any message (or <kbd>Alt</kbd>/<kbd>⌥</kbd>+click).
- **Pin** a message for a while or until unpinned. The latest pin shows in a bar at the top.
- **Remind me later**: a desktop notification when it's time; Upcoming reminders are in the account menu.
- **Mail these**: choose messages and get a mail with them as a transcript.
- **Read receipts**: ✓ sent, ✓✓ read by everyone, when the server shares read status.
- **Typing**: "Alice is typing…" under the message box, both ways with Talk on the web.
- **Link previews** under messages with a link, fetched by your Nextcloud server (so the site never sees
  you). Turn them off in Settings → Appearance.
- **Several pictures sent together** show as a grid, two by two (of three, the third across the full width;
  of five or more, the first four, the fourth saying how many more). Click one to open it in the viewer and
  step through the others; pointing at one shows its name and size, **Download** and **⋯**. Other files of
  the same message keep their cards, under the pictures. A picture sent on its own always shows large.
  Settings → Appearance → Conversations → **Several pictures in one message** switches back to **File
  cards**.
- **Summaries and translation**: with AI on your server, sum up what you missed (a button in the header, and
  a bar when there's a lot unread), sum up a thread, or translate a message.
- **Shared items**: the button in the header lists everything shared in the conversation: pictures, files,
  voice messages, recordings, polls and more.

The look is yours: Settings → Appearance → Conversations → **Message layout** puts your own messages on the
right, as in Teams (**Standard**, where new users start), or everyone on the left, as in Mattermost
(**Newsgroup**), and can put each message in a box.

## Your status and other people

Set **Online, Away, Busy, Do not disturb or Invisible** and a message with an emoji from the menu under your
picture, with when it clears. Hubbub shows you as away after five minutes without using the computer, unless
you chose a status yourself. Set your **out of office** from the same menu (see
[Notifications and focus](notifications.md#out-of-office)).

Click anyone's name or picture for their **profile card**: title, company, contact details, status, local
time, and when they were last active. **More** on the card opens the **person view**: your mail, direct
messages, calls, files and meetings with them in one place. Mark someone as a **VIP** with the crown.

## Managing a conversation

The **Info** panel (the header's info button) has the conversation's settings. Everyone can set how it
notifies them, mark it **Important** (notifies even on Do not disturb) or **Sensitive** (no message text in
notifications), and turn off ringing for calls in it.

Moderators also get:

- the name, description and picture (upload one, or pick an emoji and a colour);
- **guests**: let people join with the link, with or without a password;
- adding people, groups and teams, or guests by email address, from the **Members** panel; making or removing
  moderators, permissions, removing and banning;
- the **lobby**, read-only, deleting messages after a while, who may mention @all, who can find the
  conversation, and **breakout rooms**;
- the server's **bots**, on or off;
- **Keep this conversation**: Talk deletes the conversations of meetings some time after the meeting; this
  keeps one.

## Hubbub links

A Hubbub link is a Nextcloud link with `hubbub` in place of `https`. Clicked in another app (a note, a
ticket, a mail), it opens Hubbub at that place. **Copy Hubbub link** in a message's or a conversation's menu
makes one.

| Link | Opens |
| --- | --- |
| `hubbub://cloud.example.com` | the server |
| `hubbub://cloud.example.com/call/{token}` | the conversation |
| `hubbub://cloud.example.com/call/{token}#message_{id}` | the message in its conversation |
| `hubbub://cloud.example.com/u/{user}` | your direct message with the person |
| `hubbub://cloud.example.com/f/{fileId}` | the file |
| `hubbub://cloud.example.com/apps/calendar/…` | the calendar on that day, at the event |

A link only shows things: Hubbub asks before it joins a conversation you aren't in or starts a new direct
message, and a link never sends, deletes or calls. A link to a server you haven't added offers to add it.
