# Mail

Mail in Hubbub reads and sends your mail next to the chat. It works in one of three ways, chosen per server
in **Settings → Mail → Accounts and names**:

- **Nextcloud Mail** on your server: Hubbub uses the accounts, addresses and signatures you have there.
- **Your mail server directly** (IMAP to read, SMTP to send): **Find settings** fills in the servers from
  your address. See [Accounts](accounts.md#mail-accounts).
- A **Microsoft 365 or Outlook.com** account (see [Accounts](accounts.md#microsoft-365-and-outlookcom)).

You can also add any number of other mail accounts (Gmail, iCloud, Yahoo or any address) besides; see
[More mail accounts](#more-mail-accounts).

## More mail accounts

**Settings → Mail → Accounts and names** lists every mail account Hubbub shows, on one page: your servers'
own (Nextcloud Mail's accounts, or your mail server), your Microsoft accounts and the ones you add. Each
shows its name, address and kind; click one to open its options.

**Add mail account** asks what kind:

- **Google** (Gmail, and Google Workspace when your organisation allows it), **iCloud** and **Yahoo**: your
  address and an **app password**. Hubbub knows their servers. See [App passwords](#app-passwords) below.
- **Microsoft** (Outlook.com, Hotmail, work or school): starts the Microsoft sign-in Hubbub already has;
  its mail shows with the server you choose. More choices are in **Settings → Microsoft**.
- **Nextcloud Mail**: your server's own mail. Choose it for a server there; its accounts are set up in
  Nextcloud Mail.
- **Other**: any address and its password. Hubbub looks up the servers from the address (as **Find
  settings** does for your own mail server) and shows what it found; **Change server settings…** lets you
  enter or change them.

Hubbub connects to the account (reading and sending) before it adds it, and says in words what went wrong
when it can't. The password is kept in your system's keychain, like your own mail server's.

An added account works like the others: its folders in Mail's sidebar with unread counts, reading, moving
and deleting, sending from its own server with its own From address and signatures, drafts, sending later,
snoozing, tags, searching, notifications of new mail, reading offline, and as a From choice when you write
(also from an email link).

Each account's options:

- **Name in the list**: shown instead of its address in Mail's sidebar, the From list and All accounts.
- **In All accounts**: whether its Inbox and the other folders chosen under **Reading** are in All
  accounts at the top of Mail's sidebar.
- **Shows in** (with more than one server): an added account shows in every server's Mail; choose
  **Only in the Mail of** to pick servers.
- **Change server settings…**: its servers, passwords and the addresses you send from.
- **Move up** and **Move down** change the order of added accounts in the sidebar.
- **Remove…** asks first, then removes the account from Hubbub: its password, what was kept on this
  computer to read offline, and its messages waiting to be sent later. The mail itself stays on the server.

Rules (Sieve), invitations from mail and suggested contacts use each server's own mail account only, not
added ones.

### App passwords

Google, iCloud and Yahoo don't let mail apps sign in with your account's own password: you make an app
password for Hubbub at the provider and paste it in. The link in each step opens the right page in your
browser.

- **Google**: turn on 2-Step Verification for your Google account, then make an app password at
  myaccount.google.com/apppasswords. With Google Workspace, your organisation must allow it. Gmail keeps a
  copy of what you send in Sent itself, so Hubbub doesn't add another.
- **iCloud**: at account.apple.com, choose **Sign-In and Security → App-Specific Passwords**. Hubbub signs in
  with your address, or with the part before the @ when iCloud asks for that.
- **Yahoo**: in your Yahoo account's security settings (login.yahoo.com/account/security), choose **Generate
  app password**.

If Hubbub says the user name or password wasn't accepted, check that you pasted the app password, not your
account's own password.

## Reading

- **Folders** with unread counts; make, rename and delete folders, mark one read, and empty Trash and Junk.
  Folders others share with you are grouped under **Shared**.
- **Fold an account away**: with several mail accounts, click an account's name in the sidebar to hide its
  folders (its inbox's unread count stays on the name), and again to show them. Hubbub remembers it.
- **Name an account**: right-click an account's name in the sidebar and choose **Rename…** to give it a name
  of your own, such as "Work" (<kbd>Enter</kbd> keeps it, <kbd>Esc</kbd> doesn't, and an empty name brings the
  address back). It shows in the sidebar, in the composer's From list and in All accounts; hovering still
  shows the address. The same menu marks the account's inbox read, makes a new folder and opens the
  account's settings. The name can also be set in **Settings → Mail → Accounts and names → Name in
  the list**. It's
  only a label in Hubbub: nothing changes on the server.
- **All accounts**: with two mail accounts or more on a server (say Nextcloud Mail and a Microsoft account),
  Mail can show the Inbox of every account as one list, newest first, like Apple Mail's All Inboxes. Turn
  it on in **Settings → Mail → Reading → Folders for all accounts**, per server, and tick which folders get
  one: Inbox, Drafts, Sent, Archive, Junk and Trash. They show under **All accounts** at the top of the
  sidebar, with the unread counts added up.
    - Each message says which account it's in, and everything you do to it (read, star, archive, delete,
      junk, snooze, reply, forward) happens in that account, also for a selection from several accounts;
      **Undo** takes it all back at once. Moving to a folder or adding labels is within one account.
    - Conversations are per account: the same mail sent to two of your addresses shows once for each.
    - Searching searches that folder in every account. An account without such a folder is skipped; one
      that can't be read is named above the list, and the others show.
    - With **All accounts → Inbox** on, <kbd>G</kbd> then <kbd>I</kbd> goes there (and likewise for Sent,
      Drafts, Archive and Trash).
- **Marked read** after 3 seconds of reading by default: the seconds count only while the message is open
  and Hubbub's window is in front. Right away, after 10 seconds or only by hand (<kbd>U</kbd>) in
  Settings → Mail.
- **Conversations**: messages that belong together are grouped (turn it off in Settings → Mail → Reading).
  In a conversation, the newest and the unread messages are open; click an earlier one to open it, and
  click an open message's header bar (or its date, from the keyboard) to collapse it again. The newest
  message is on top; choose **Oldest on top** in **Settings → Mail → Reading → Order in a conversation** to
  read it from the start.
- **Unfolded in the list**: opening a conversation also unfolds it under its row, Thunderbird style, a line per
  message on a dotted line, newest first, with who it's from, unread, replied or forwarded, and when. Click a
  line to open that message in the reader and scroll to it; click the conversation again (or open another)
  to fold it. To see conversations only in the reader, choose **Only in the reader** in **Settings → Mail →
  Reading → Opening a conversation**.
- **Unread mail** has a blue dot left of the sender, and its sender and subject are bold. **Settings →
  Mail → Reading → How unread mail shows** can put a bar at the row's left edge instead, or show it in bold
  only.
- **Sender pictures** in the list and above each message: your contact's photo, or the picture of the
  Nextcloud user with that address, then a colleague's picture from your organisation's Microsoft 365
  directory (when a Microsoft account with the directory is connected; only for addresses at its own domain).
  Everyone else gets their initials. Hubbub never asks an outside service such as Gravatar, which would tell
  it who mails you. Turn them off, or choose where they come from, in **Settings → Mail → Reading → Sender
  pictures**.
- **Choose several**: ⌘-click (Ctrl-click) and Shift-click (or tick the box that shows over a sender's
  picture), then act on all of them from the bar above.
- **Replied and forwarded**: ↩ by a message's date means you replied to it, ↪ that you forwarded it (also
  for Microsoft 365 mail, as Outlook marks it: there only the last of the two shows).
- **Quick buttons on a row**: under the mouse (or when you Tab to them), a row shows three small buttons at
  its right edge: mark read or unread, star, and delete (with **Undo**). A starred row keeps its star.
- **Star, label, snooze, archive, report as junk, move or copy**, by the buttons, the right-click menu,
  dragging to a folder, or a key. **Undo** takes back a move, archive or delete.
- **Safe by default**: messages are shown cleaned and sandboxed. Pictures from the internet are blocked
  until you show them (or always, for a sender or domain). Hubbub warns about senders your mail server
  couldn't confirm, names with another address in them, and links that go somewhere else than they say.
- **Dark themes**: in a dark theme, a message takes the theme's colours (too-dark colours in it are made
  lighter); a mail with a design of its own, like a newsletter with coloured backgrounds, is shown as it
  was made, on white. Once a mail is drawn, any text still too faint against what's behind it is made
  readable. The sun button on a message shows it **as it was sent**, on white, and the moon button adapts
  it again; to always see mail as it was sent, choose **As it was sent** in **Settings → Mail → Reading →
  Colours of mail**. While you write a reply, the quoted message is shown in readable colours too; it's
  sent with its own.
- **Quoted text**: the earlier messages quoted at the end of a reply are folded away; **Show quoted text**
  shows them. Answers written between quoted lines, forwarded messages, and a message that is only a quote
  are shown in full. To always see them, choose **Shown** in **Settings → Mail → Reading → Quoted
  text**.
- **Read receipts** go out only when you say so. **Unsubscribe** with one click where the sender offers it.
- **Attachments** open, save to your computer, or save into your Nextcloud files. **Open** asks where: in
  Hubbub (a calendar file goes to Calendar's import, a picture to the viewer), in the default app, or
  **Open with** another app on your computer that can open it.
- **Invitations** and other calendar files in a mail (also several, and those in a forwarded message) show
  as cards: the first two, then **N more invitations in this mail**. **Add to calendar** adds the event to
  the calendar you pick (the one for new events first), without telling the organizer; one already in
  your calendars is updated, not added twice. Invitations to you then offer **Yes**, **Maybe** and **No**.
  The card shows when the event is in your time; for a repeating meeting, its next time (marked
  "repeating"), and **Add to calendar** adds the whole series.
- **VIPs** get a crown, and Mail can show only mail from VIPs.
- **Pull to check for new mail**: at the top of the list, keep scrolling up (two fingers on a trackpad, or
  the wheel) and a ring fills; stop when it's full and Hubbub looks for new mail at once, as the refresh
  button does. It only starts when the list is already at the top, so ordinary scrolling never sets it off.
- **New mail** shows as a desktop notification (Settings → Notifications → What you're notified about).

## Filtering and sorting

The filter button at the top of the list (the lines) shows only some of a folder's mail, and sorts it:

- **Show only**: **Unread**, **Starred**, **To me**, **Has files** and **Invitations**. Several can be on
  at once (mail that is all of them). A filter looks through the whole folder on the server, not only what
  has been read in so far, and works together with a search. While one is on it shows as a chip beside the
  folder's name (**Unread ×** shows everything again), and the button has a dot.
    - The filters are kept for each folder, also when Hubbub restarts: a folder opens with its filters still
      on, so look for the chips and the button's dot if mail seems to be missing. Removing the server from
      Hubbub forgets them.
    - Invitations can't be asked of the servers, so Hubbub looks at the messages as it reads the folder,
      page after page, until the list is full.
    - **To me** is mail with your address in To (a mail server account also looks in Cc, and for each of
      your sender addresses).
- **Order**: **Newest on top** or **Oldest on top**, for every folder (remembered). Oldest on top pages
  through the folder from its oldest message. Nextcloud Mail can only list newest first, so for it (and for
  a Microsoft 365 search) Hubbub reads the folder through first, up to its newest 5,000 messages.
- **Group as conversations** turns conversations on or off.

## Searching

Type in Mail's search, or press <kbd>/</kbd>. You can narrow a search with words like these, and save a
search you use often:

| Write | To find |
| --- | --- |
| `from:anna` | mail from Anna |
| `to:team@example.com` | mail to an address |
| `subject:invoice` | words in the subject |
| `is:unread` | unread mail |
| `has:attachment` | mail with attachments |
| `to:me` | mail to you |
| `is:invitation` | mail with an invitation in it |
| `label:work` | mail with a label |
| `before:2026-11-01`, `after:2026-10-01` | mail before or after a day |

Offline, the search looks through the mail kept on this computer, and says so.

## Writing

- **Formatting** or **plain text** (Settings → Mail → Writing → Write in plain text), and pictures in the
  text.
- **Signatures**: several for each address you send from, each with a name, in **Settings → Mail →
  Signatures**. Write them with bold, italic, underline, colour, size, links, pictures from your computer
  and alignment, or paste a ready-made signature in the **HTML** view. For each address choose the one
  **new messages** get and the one **replies and forwards** get (they can differ, or be none). In the
  composer, **Signature: …** at the bottom changes it for that message, and choosing another From address
  takes that address's. Pictures are sent inside the mail, so they show even where pictures from the web
  are blocked; a plain text message gets the signature's text. The signature you had before became the
  first one, named "Signature". With Nextcloud Mail, the one for new messages is saved there too, so its
  web app writes with it; a mail server account's address that Nextcloud Mail also has can do the same.
    - **Pictures from the web in a pasted signature** (pasted into the editor, or into or written in the
      **HTML** view) are fetched and kept inside the signature, like pictures from your computer, and made
      at most 600 pixels wide the same way. Only PNG, JPEG, GIF and WebP pictures up to 1 MB each are taken
      (not SVG), from http:// or https:// addresses; Hubbub waits at most 10 seconds for each and sends no
      cookies or passwords. While they're fetched the editor says so and the signature can't be changed. A picture that can't be fetched stays a link and
      loads from the web, and a line under the editor says so; one on an http:// address is left out
      instead, since only https:// pictures stay as links.
- **Addresses** are suggested from your contacts and from everyone you've mailed with.
- **In its own window**: the pop-out button in the composer's top bar (next to the one that makes it
  smaller) moves the message into a window of its own, named after its subject. Hubbub's main window is
  then free: go to Calendar or Chat while you write, and write several messages at once, each in its own
  window. Everything works there as in Mail: formatting, attachments (also dropped on the window), address
  suggestions, links, sending with <kbd>⌘</kbd>+<kbd>Enter</kbd> (<kbd>Ctrl</kbd>+<kbd>Enter</kbd>) and
  taking a sent message back, which brings it back in its window. Closing the window keeps the message, as
  a bar in Mail, saved as a draft; <kbd>Esc</kbd> or the X keeps it in Drafts; the button in its top bar
  puts it back in Hubbub's window. To open every new message, reply and forward in a window of its own,
  turn on **Settings → Mail → Writing → Open new messages in their own window**. The window opens where you
  left the last one, as large.
- **Drafts** are saved as you write. **Templates** save a message to start from.
- **Attachments** from your computer or your Nextcloud files. A large file (over 10 MB, or what your mail
  server takes) can go as a link instead: it's uploaded to "Mail attachments" in your Nextcloud files and
  shared by a link that ends after 30 days, optionally with a password. Settings → Mail → Writing → Large
  files.
- **Send later**, and a few seconds to **take a sent message back** (10 seconds unless you change it).
- A reminder when you mention an attachment but didn't add one.
- **Offer times**: free times from your calendar written into the mail.
- Reply, reply all, **reply to list**, forward (with attachments) and forward as an attachment.

## Doing more with a mail

- **Discuss in chat**: take a mail thread to a new conversation with everyone in it (people outside your
  server are invited as guests).
- Make a **task** or an **event** from a mail, **share it in a conversation**, or **Follow up on this…** for a
  day you pick.
- View the source, print, or save as `.eml`.
- **Add sender to a mail rule…** (see [Rules](#rules)).

## Keys

Mail has a key for almost everything. Press <kbd>?</kbd> in Mail for the list, or see
[Keyboard shortcuts](keyboard-shortcuts.md#mail). A few to start with: <kbd>J</kbd>/<kbd>K</kbd> to move,
<kbd>C</kbd> to write, <kbd>R</kbd> to reply, <kbd>E</kbd> to archive, <kbd>#</kbd> to delete, <kbd>G</kbd>
then <kbd>I</kbd> for the inbox.

## Signing and encryption

Hubbub signs and encrypts mail with **OpenPGP** or **S/MIME**. Set it up in **Settings → Mail → Offline and
security → Signing and encryption**.

1. **Add your key or certificate**: drop or choose the files (OpenPGP `.asc .gpg .pgp .key .pub`; S/MIME
   `.p12 .pfx .pem .crt .cer .der .p7b`). Hubbub tells them apart by their content and asks for a password
   only when a file has one. Private keys stay on this computer, encrypted with your system's keychain.
2. **Choose what new messages do**: neither, **signed when you have a key** (the default), or signed and
   encrypted when every recipient has a key. Each sender address can have its own choice.
3. **Add other people's keys** the same way, or keep the ones that arrive by mail (Autocrypt) or attached.
   Optionally, Hubbub can **look up** a recipient's OpenPGP key at their own domain (WKD) and on key servers
   such as keys.openpgp.org; it's off unless you turn it on, and only the address is sent.

When you write, choose sign, encrypt or both for each message. A message to someone without a key asks
before it goes out unencrypted. Drafts and the copy in Sent are encrypted for you.

Encrypted mail opens with its attachments. Signatures are checked and shown clearly: who signed, and
whether it's valid, not vouched for, from another address, or changed. Trust a signer's certificate with one
click.

**Passphrases**: a key can keep its passphrase, or have it asked the first time it signs or decrypts, then
remembered until Hubbub quits. **Forget passphrases now** in Settings forgets them at once.

!!! info "S/MIME with Nextcloud Mail"
    For a Nextcloud Mail account you can choose, per server, **Keys on this computer** (the default) or
    **Keys on the Nextcloud server**. On the server, Nextcloud Mail decrypts and checks S/MIME mail with
    its own certificates, so its webmail can read encrypted mail too. Keeping keys on the server is
    **Beta** in Hubbub 1.0.

Encrypted mail is never kept for [offline](offline.md) reading.

## Rules

**Settings → Mail → Invitations and rules → Rules** builds mail rules (Sieve) that run on your mail server,
also when Hubbub is closed.

- **When**: who sent it, who it's to (or Cc), the subject, a mailing list, any header, the text or the size,
  and today's date; with contains, is, matches, a pattern or not.
- **Then**: move or copy to a folder, mark as read, star, tag, forward (keeping a copy or not), reply
  automatically, refuse or delete, and stop or go on.

Rules show as sentences, can be switched on or off and put in order. They're kept through Nextcloud Mail's
filter server or straight on the mail server (ManageSieve), whichever works. Rules already in your Sieve
script (written by hand, in Roundcube or in Nextcloud Mail) are shown as Hubbub rules where Hubbub can say
them; the rest of the script is kept as written.

You can add senders to a rule from a mail's menu (**Add sender to a mail rule…**) and from Contacts.

## Hubbub as your mail app

Turn on **Settings → Desktop → Hubbub as your mail app**, and email links (`mailto:`) in other apps and web
pages open in Hubbub's composer.

## Not there yet for Microsoft accounts

Sending later, snoozing and read receipts aren't available for Microsoft 365 and Outlook.com mail yet.
