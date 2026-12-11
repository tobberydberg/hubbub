# For administrators

Hubbub is a client for Nextcloud like the official desktop and phone apps: it signs in with an app password
and uses Nextcloud's own APIs. Nothing needs to be installed on the server for Hubbub itself. What your users
see depends on the apps your server has; Hubbub finds out from the server's capabilities and hides what
isn't there.

## Server requirements

- **Nextcloud**, with **Talk** (spreed) for the chat and calls. A server without Talk can be added too: Hubbub
  then shows its other parts without the chat (see [Servers without Talk](accounts.md#servers-without-talk)).
  Some features need a newer Talk:

    | Feature | Talk version |
    | --- | --- |
    | Chat, reactions, favorites, mentions, files | 15 or later |
    | Editing messages | 18 or later |
    | Threads and the Threads view | 22 or later (Nextcloud 32) |
    | Custom categories kept on the server | 24 or later (older servers keep them on the computer) |

- **https**, with a certificate from a known authority. Hubbub works with self-signed and company-internal
  certificates, but every user has to check and trust the certificate. Plain http works, with a warning.
- **Login Flow v2** (`/index.php/login/v2`), which Nextcloud has by default. Where it's blocked (for example
  behind single sign-on that doesn't allow it), users can sign in with an app password instead.

## Calls

Calls inside Hubbub need Talk's **High-Performance Backend**:

- a signaling server (Talk's "external signaling", `signaling-v3`), and
- a media server behind it (the signaling server reports the `mcu` feature, for example with Janus),
- with STUN and TURN set in Talk's settings, as for Talk on the web.

Without these, and for end-to-end encrypted calls and calls in federated conversations, Hubbub opens the call
in the browser, and tells the user why. Recording needs Talk's recording server, and live captions Nextcloud's
live transcription app.

## What Hubbub uses on the server

| Part of Hubbub | Nextcloud app or API | Without it |
| --- | --- | --- |
| Chat and calls | Talk (`/ocs/v2.php/apps/spreed`) | The server can't be added |
| Calendar, Tasks, invitations | CalDAV (`/remote.php/dav/calendars`); tasks are VTODOs in calendars | — |
| Booking pages | Calendar's appointments | — |
| Out of office | `/ocs/v2.php/apps/dav/api/v1/outOfOffice` (Nextcloud 28+) | — |
| Contacts, VIPs | CardDAV (`/remote.php/dav/addressbooks`) | — |
| Files and sharing | WebDAV (`/remote.php/dav/files`), Files Sharing | — |
| Notes | Notes app API (`/index.php/apps/notes/api/v1`) | Notes is hidden |
| Writing notes together | Text's sessions | Notes has a plain Markdown editor |
| Mail | Mail app (`/index.php/apps/mail/api`) | Users can connect to their mail server directly (IMAP/SMTP) |
| Office documents | Nextcloud Office (richdocuments), Euro-Office or ONLYOFFICE | Documents open in the browser or download |
| Whiteboards | Whiteboard | Whiteboards are hidden |
| Activity | Activity app | — |
| Notifications | Notifications app | — |
| Status | User status (with the heartbeat, as the web pages send it) | — |
| Today's widgets | Dashboard API | — |
| Search | Unified search providers | — |
| Link previews, Smart Picker | Reference API (`/ocs/v2.php/references`) | — |
| Assistant, summaries, writing help | Task processing (`/ocs/v2.php/taskprocessing`), translation, the Assistant app | The Assistant is hidden |
| Meeting passwords | Password policy (`generate`), when installed | Hubbub makes a strong password itself |
| Instant updates | notify_push | Hubbub polls the server every few seconds |

**notify_push** is recommended: with it, notifications, calendar and task changes reach Hubbub at once, and
Hubbub asks the server less often. Users see whether it's connected in Settings → Advanced.

## App passwords

When a user adds a server, Hubbub gets a dedicated **app password** through Login Flow v2; the user's own
password never reaches Hubbub. It shows in the user's **Personal settings → Security → Devices & sessions**,
where it can be revoked. Hubbub then shows the user **Sign in again**. Signing out of a server in Hubbub
revokes its app password.

Hubbub keeps the app password encrypted with the computer's keychain, and sends it only to that server.

## Mail

With the **Mail** app, Hubbub uses the accounts users have set up there, and S/MIME certificates can
optionally stay on the server. Without it, or if users prefer, Hubbub connects to the mail server itself
(IMAP and SMTP); mail rules then use **ManageSieve** (port 4190), found through the mail domain's DNS too.
For mail servers whose ManageSieve port is closed, rules go through Nextcloud Mail's filter server.

Settings for a mail server are found from the user's address: autoconfig at the mail domain
(`autoconfig.<domain>` and `/.well-known/autoconfig/`), then SRV records, then common host names. Hubbub asks
only the address's own domain.

## Microsoft 365

Microsoft 365 accounts need an app registered in your Microsoft Entra directory. The steps are in
[Accounts](accounts.md#registering-the-app-in-microsoft-entra). Hubbub signs in as a public client with PKCE
and a `http://localhost` redirect, and asks for these delegated Microsoft Graph permissions: `offline_access`,
`openid`, `profile`, `User.Read`, and for the parts in use `Mail.ReadWrite`, `Mail.Send`,
`Calendars.ReadWrite` and `Contacts.ReadWrite`. It talks to Microsoft directly, not through Nextcloud.

## Updates

Hubbub updates itself from the project's [GitHub releases](https://github.com/tobberydberg/hubbub/releases).
Linux .deb and .rpm installs ask for the administrator password to install an update.
