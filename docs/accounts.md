# Accounts

Your Nextcloud servers are in **Settings → Accounts**. The accounts each part uses are with that part:
the mail account in **Settings → Mail → Accounts and names**, calendars from elsewhere and your email
addresses in **Settings → Calendar → Calendars**, and Microsoft accounts in **Settings → Microsoft 365**.

## Several Nextcloud servers

Add as many Nextcloud servers as you like: **Add a server…** in Settings → Accounts, the **+** in the left
bar, or **File → Add Server…** (see [Getting started](getting-started.md#add-your-server)). Each server is
a round avatar at the bottom of the left bar with a dot when something is unread and a red count of your
mentions (with the dock style, they're in the switcher at the top of the sidebar); switch with ⌘1…9
(Ctrl+1…9). ⌘K finds
conversations and people on all of them that have Talk.

**Change…** next to a server sets its name and colour. **Sign out of this server** (in the menu under the
server's name at the top of the chat's sidebar, or under Change…) removes it from Hubbub and revokes its app password on the server. What Hubbub kept
for that server on this computer goes with it.

When a server's app password stops working (it was revoked or has expired), Hubbub tells you, marks the
server, and offers **Sign in again**. Your settings and categories are kept.

With only one server, **Settings → Appearance → Left bar and list → Simple bar for one server** hides the
server's avatar and the add button (in the bar style).

## Servers without Talk

You can add any Nextcloud server, also one without the Talk app: Hubbub shows what that server has, and
leaves out what it doesn't.

- **The left bar** shows only that server's parts. Its first button, where Chat would be, opens **Today**,
  with **Activity** and **Follow up** beside it in the sidebar. The server opens on Today, or on the first
  of its parts when Today is switched off.
- **The chat, calls and Threads** don't show for it, and nor do the things that need them: **Message** and
  **Call** on people, **Share in conversation** in Files, **Discuss in chat** and **Share to conversation**
  in Mail, **Message participants** and Talk meetings in the calendar. Today has no chat card, the search
  at the top doesn't look for messages, and ⌘K finds no people there.
- **Your status** needs Nextcloud's User status app, not Talk: it shows when the server has that.
- **Notifications, Activity, Mail, Calendar and the rest** work as on any other server.

With two servers, one with Talk and one without, each shows its own parts when you switch to it; the
search at the top and Today cover what the server shown has. **Settings → Features** says which servers
don't have Talk, and **Change…** for the server says so too.

Hubbub asks the server what it has each time it connects, and keeps asking while it's running: if Talk is
installed later, the chat appears by itself; if it's removed, the server goes on without it. A link to a
conversation on a server without Talk says there is none to open.

## Mail accounts

Each server has one mail account, chosen in **Settings → Mail → Accounts and names**:

- **Nextcloud Mail**: Hubbub uses the accounts and sender addresses you have in Nextcloud Mail. Change them
  there ("Change them in Nextcloud Mail"). Their signatures are in **Settings → Mail → Signatures** (the
  one for new messages is saved in Nextcloud Mail too); see [Mail](mail.md#writing).
- **Mail server (IMAP)**: Hubbub connects to your mail server itself.
    1. Type your name and email address, and click **Find settings**. Hubbub asks only your address's own
       domain for its settings.
    2. Check the **incoming mail (IMAP)** and **outgoing mail (SMTP)** servers, their security and ports,
       and your user name and password. Tick **Another password for sending** if your server needs one.
    3. Leave **Keep a copy of sent mail in Sent** on, unless your mail server does it itself (Gmail does).
    4. **Test connection**, then **Save**.

    Once saved, **Sender addresses** lets you add more addresses you send from, each with a reply-to
    address. Their signatures are in **Settings → Mail → Signatures**; when Nextcloud Mail has an account
    or alias with the same address, **Also save the one for new messages in Nextcloud Mail** keeps it
    there too.

Mail, invitations from mail, suggested contacts and mail rules all use this account. The password is kept in
your system's keychain, and is only used for that server and user name.

Besides it, **Add mail account** on the same page adds more mail accounts (Gmail, iCloud, Yahoo or any
address) to Mail; see [More mail accounts](mail.md#more-mail-accounts).

## Microsoft 365 and Outlook.com

A Microsoft 365 (work or school) or Outlook.com account brings its **mail**, **calendars** and **contacts**
into Hubbub. Hubbub talks to Microsoft directly, never through your Nextcloud.

!!! info "Beta"
    Microsoft 365 accounts are **Beta** in Hubbub 1.0. Teams chat, OneDrive and Microsoft To Do aren't
    supported; for mail, sending later, snoozing and read receipts aren't there yet.

### Adding the account

1. In **Settings → Microsoft 365**, under **App registration**, fill in (once: Hubbub keeps them on this
   computer for every Microsoft account you sign in with):
    - **Application (client) ID**: the ID of an app registered in Microsoft Entra (see below).
    - **Tenant**: `common` for work, school and personal accounts, `organizations` for work and school
      accounts only, `consumers` for Outlook.com only, or your organization's ID or domain.
2. Under **Sign in**, choose:
    - **Show it**: **As its own hub** (a part of its own in the left bar) or **In my server's parts** (its
      mail, calendars and contacts beside your server's), and which server it's kept with.
    - **Mail**, **Calendar** and **Contacts**: the parts you want.
3. Click **Sign in with Microsoft** and sign in in your browser.

The account then shows under **Signed-in accounts**, where you can change where it shows and its parts, or
remove it.

The sign-in is kept encrypted on this computer. If Microsoft asks you to sign in again, the account shows
**Sign in again**.

An account with Mail signed in before Hubbub asked for the mailbox settings (`MailboxSettings.ReadWrite`)
keeps working as it is, without Outlook's label colours and without blocking senders by an Outlook rule.
Mail says so once, with **Sign in again** and **Not now**; **Not now** is remembered for the account. The
account also shows **Sign in again** under **Signed-in accounts** here.

### Company directory

A work or school account can also bring your organization's directory: everyone in it in Contacts, and the
people you work with and everyone else as suggestions when you write mail (To, Cc, Bcc), invite people to an
event or use **Find a time**. It's off at first. To turn it on:

1. In **Settings → Microsoft 365**, under the account, turn on **Company directory**.
2. Click **Sign in again** and sign in in your browser. Hubbub now asks Microsoft for two more permissions:
   `User.ReadBasic.All` (the names, addresses and pictures of everyone in the organization) and
   `People.Read` (the people you work with, with their job title, department, office and phone).

!!! warning "Your administrator may need to agree first"
    `User.ReadBasic.All` usually needs an administrator to grant consent for the organization. Until then,
    Microsoft refuses the whole sign-in. Hubbub says so, and **Turn the directory off** puts the account
    back as it was: it keeps working with the permissions it had. Ask your IT department to add the two
    permissions to the app registration and grant consent (see below), then turn the directory on again.

The switch isn't there for personal Microsoft accounts (Outlook.com, Hotmail): they have no company
directory. Hubbub tells them apart by the tenant Microsoft signs them in with.

### Registering the app in Microsoft Entra

Hubbub needs the Application (client) ID of an app registered in your organization's Microsoft Entra (or
your own, for Outlook.com). Your IT department may already have one for you. To make one:

1. Sign in to the Microsoft Entra admin center (entra.microsoft.com) and open **Applications → App
   registrations → New registration**.
2. Name it (for example "Hubbub"). Under **Supported account types**, choose who may use it: your
   organization only, or any organization and personal Microsoft accounts.
3. Under **Redirect URI**, choose **Public client/native (mobile & desktop)** and enter `http://localhost`.
   Click **Register**.
4. Under **Authentication**, set **Allow public client flows** to **Yes**. No client secret is needed:
   Hubbub signs in with PKCE.
5. Under **API permissions**, add these Microsoft Graph **delegated** permissions: `offline_access`,
   `User.Read`, `Mail.ReadWrite`, `Mail.Send`, `Calendars.ReadWrite` and `Contacts.ReadWrite` (only those of
   the parts you use). An administrator may need to grant consent for the organization.

    For the [company directory](#company-directory) (optional), also add `User.ReadBasic.All` and
    `People.Read`, and click **Grant admin consent for** _your organization_: `User.ReadBasic.All` usually
    needs it. Hubbub asks for no broader permission (not `User.Read.All` or `Directory.Read.All`).
6. Copy the **Application (client) ID** from **Overview** into Hubbub.

### What works

- **Mail**: folders, search, conversations, attachments, read and unread, starred, labels, archive, junk,
  move, copy and delete with Undo, new folders, and writing with signing, encryption and attachments from
  your files. Sent mail is kept in Sent Items. The last 30 days are kept for offline reading.
- **Calendar**: each occurrence of repeating events; make, change, move and delete events, and answer
  invitations (Microsoft tells the people invited). An existing Microsoft event's repeating is kept as it
  is: change that in Outlook. A Microsoft calendar's busy time can be copied into a Nextcloud calendar
  (see [Calendar](calendar.md#busy-time-in-nextcloud)).
- **Contacts**: shown as "Microsoft contacts", to add, change and delete.
- **Company directory** (work and school accounts, when turned on): everyone in the organization in
  Contacts, read-only, and as suggestions when writing mail and inviting people. See
  [Contacts](contacts.md#company-directory).

## Calendars from elsewhere

A calendar link (Google, iCloud, Outlook), an iCloud account or another CalDAV server: see
[Calendar](calendar.md#calendars-from-elsewhere). Links and passwords are kept encrypted on this computer.

## Your email addresses

Invitations sent to these addresses count as yours, so you can answer them. Add an address to your Nextcloud
account here (Nextcloud asks for your password once; it isn't kept). Aliases you have in Nextcloud Mail can
be added with one click.
