# Privacy and security

## Who Hubbub talks to

Hubbub talks only to:

- the Nextcloud servers you add;
- the mail servers, calendars and Microsoft accounts you set up yourself;
- GitHub, to check for updates;
- OpenStreetMap (openstreetmap.org), only if you turn on **Settings → Calendar → Places → Look up addresses
  with OpenStreetMap**, and then only the address you typed in an event's place, when you search for it;
- on Linux, Google, for spelling dictionaries the first time they're needed (turn off **Settings → Desktop →
  Check spelling** to avoid that).

There is no telemetry and no analytics. Link previews are fetched by your Nextcloud server, so the sites
never see you. Pictures in mail from the internet are only loaded when you say so.

## Passwords

- Hubbub signs in to Nextcloud with Nextcloud's browser sign-in, which makes an **app password** for Hubbub.
  Your Nextcloud password never reaches Hubbub. **Signing out** of a server revokes its app password on the
  server.
- App passwords, mail passwords, calendar links and passwords, the Microsoft sign-in, the private parts of
  your mail keys and the meeting passwords Hubbub sets are all **encrypted with your system's keychain**:
  the macOS Keychain, Windows' own protection, or GNOME Keyring / KWallet on Linux.
- On Linux without a running keychain, Hubbub can't protect them, and **Settings → Accounts** says so with
  what to do. Private mail keys are then only kept locked with their passphrase.
- The window that shows your mail and chat never sees your passwords: Hubbub's background part makes the
  requests for it, and only to your own servers.

## What is stored where

Hubbub keeps its files in its own folder for your user account:

| System | Folder |
| --- | --- |
| macOS | `~/Library/Application Support/Hubbub` |
| Windows | `%APPDATA%\Hubbub` |
| Linux | `~/.config/Hubbub` |

In it are your servers and settings, the [offline](offline.md) copies of mail, calendars, tasks and notes,
the changes waiting to be sent (with copies of the files for chat messages written offline, in
`chat-outbox`, until they're sent), your mail keys, the list of downloads, and the log. Your conversation list
is kept too (the conversations' names, kinds, pictures and unread counts, not what was said in them), so the
sidebar shows when Hubbub starts without a connection. The files are readable
only by your user account. Passwords in them are encrypted as above; the offline copies are **not**
encrypted, which is why encrypted mail is never kept offline.

Drafts, preferences and the call list are kept in Hubbub's window storage in the same folder. Attachments you
open from a mail are copied to a temporary folder and removed when Hubbub quits.

## The log and diagnostics

Hubbub keeps a small log of what went wrong (at most 5 MB, in the `logs` folder above). Passwords, tokens,
cookies and keys are never written to it, nor what you write: messages, mail and notes are left out.

**Settings → About → Export diagnostics…** saves a text file you can send along with a problem report. See
[Troubleshooting](troubleshooting.md#sending-diagnostics). Nothing is sent anywhere by Hubbub.

## Safe by default

- Mail is shown cleaned and sandboxed, with warnings for senders that can't be confirmed and links that lead
  somewhere else than they say.
- **Open** only opens kinds of files that are safe to look at; programs and scripts are shown in their
  folder.
- Hubbub's windows only get the camera, the microphone and the screen for calls, and nothing else a page
  could ask for.
- A `hubbub://` link only shows things: it never sends, deletes or calls.
- An `http://` server address, a self-signed certificate and an unencrypted mail server all warn before
  they're used.

## Reporting a security problem

Please don't open a public issue for a security problem. See
[SECURITY.md](https://github.com/tobberydberg/hubbub/blob/main/SECURITY.md) for how to report one privately,
and for more about how Hubbub handles your credentials.
