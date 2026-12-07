# Security Policy

## Reporting a vulnerability

Please **do not** open a public issue for security problems. Use
[GitHub private vulnerability reporting](https://github.com/tobberydberg/hubbub/security/advisories/new) instead.
You should get a response within a week.

## How Hubbub handles your credentials

- Hubbub signs in to Nextcloud with Nextcloud's [Login Flow v2](https://docs.nextcloud.com/server/latest/developer_manual/client_apis/LoginFlow/index.html),
  which creates a dedicated **app password**. Your Nextcloud password never reaches Hubbub. Hubbub only
  opens a sign-in page that is on the server you're adding, and over https when you added it with https.
- Some optional features need a password for another service, which you type into Hubbub yourself:
  - a mail server (IMAP), for meeting invitations from mail;
  - iCloud (an app-specific password) or another CalDAV server, for calendars from elsewhere.

  A secret calendar link is kept the same way. Hubbub uses each of these only for the server and user
  name it was given for: change the server, port, security or user name, and you have to type the
  password again. The mail password is also used to send mail, but only with a server for sending in the
  mail server's own domain, or the one you saved while typing that password; any other needs the
  password typed again, or its own.

- All of these are encrypted with Electron's `safeStorage`, which uses the macOS Keychain, Windows DPAPI,
  or the Secret Service (GNOME Keyring / KWallet) on Linux. If no secret store is available on Linux,
  they are stored base64-encoded only, and a warning is logged.
- Credentials stay in the main process; the UI (renderer) never sees them. The UI runs sandboxed with
  context isolation. It can ask the main process to make requests to the account's own Nextcloud server,
  and to the servers you set up for the features above.
- Signing out of a server revokes its app password on the server.
- Links in messages always open in your default browser; the app never navigates away from its own UI.
- Hubbub warns when a server address isn't https. Live updates use an encrypted connection when the
  server does.

## Meeting invitations from mail

Updates and cancellations from mail change a meeting in your calendar only when they name the meeting's
own organizer. Meetings you organize, and events you made yourself, are never changed by mail.

## Releases and updates

- Installers are built by GitHub Actions from a version tag. The build jobs have read-only access to
  the repository. A separate job, which runs no code from the repository or npm, uploads the installers
  to a draft release, which is published by hand.
- The apps are built with Electron's fuses set so that they can't be run as plain Node.js, take no
  `NODE_OPTIONS` or `--inspect`, and load only their own integrity-checked `app.asar`.
- On macOS, updates are installed only when they are signed with the same certificate as the running
  app. Windows and Linux updates are checked against the SHA-512 in the release's update files.
