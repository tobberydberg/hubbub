# Troubleshooting

## Can't connect to a server

- **"You're offline"** across the window: your computer has no network. Hubbub reconnects by itself as soon
  as it's back, or click **Try now**. Meanwhile, Mail, Calendar, Tasks and Notes show what's
  [kept on this computer](offline.md).
- **"The server isn't answering"** or **"The server wasn't found"** for one server: Hubbub keeps trying,
  less often the longer it's down, and at once when you click **Try now** or your computer wakes up. Point at
  the message to see the technical error. Check that the server opens in your browser, and whether you need
  a VPN.
- **"The server's security certificate isn't trusted"**: the server's certificate changed, or isn't from a
  known authority. Click **Review certificate** and compare its fingerprint with your administrator before
  trusting it.

## Signed out

**"You have been signed out"** means the server no longer takes Hubbub's app password: it was revoked (for
example under **Personal settings → Security → Devices & sessions** on the web) or has expired. Click
**Sign in again**: your settings and categories are kept.

A Microsoft account that needs you to sign in again shows **Sign in again** in **Settings → Microsoft 365**.

## Calls

- **The call opens in my browser**: your server has no High-Performance Backend or media server, or the call
  is end-to-end encrypted or in a conversation on another server. Point at the call button to see why. See
  [Known limits](limits.md).
- **Others can't hear or see me**: check the microphone and camera in **Settings → Chat and calls → Audio and
  video**, or with the arrows next to the buttons during the call. On macOS, allow Hubbub under **System
  Settings → Privacy & Security → Microphone / Camera**.
- **Screen sharing shows an empty list (macOS)**: allow Hubbub under **System Settings → Privacy & Security →
  Screen Recording**, then quit and open Hubbub again. If it looks allowed already, the screen picker
  explains how to allow it again.
- **Incoming calls don't ring**: check **Settings → Notifications → What you're notified about
  → Ring for incoming calls**, the conversation's Info panel, and Do not disturb.

## Mail

- **Test connection** in **Settings → Mail → Accounts and names** checks your mail server and says what went
  wrong ("The server stopped answering", a wrong password, …).
- Sent mail missing in Sent: if your mail server puts it there itself (Gmail does), turn off **Keep a copy of
  sent mail in Sent**; if it doesn't, turn it on.
- A message that couldn't be sent waits in the **Outbox** with the reason, and **Try again**. If Hubbub isn't
  sure whether a message went out, it asks you before sending it again.
- Mail rules not saving: in **Settings → Mail → Invitations and rules → Rules**, try the other way under
  **Kept through** (Nextcloud Mail, or the mail server directly).
- **Invitations from mail** not arriving: **Check now** in Settings → Mail → Invitations and rules shows what
  the last check found, and **Show debug** what it did with each mail.

## Notifications don't show

Click **Send test** in **Settings → Notifications → General**. If your system blocks Hubbub's notifications,
Hubbub says so and opens your system's notification settings.

## Something went wrong in a part of the window

When a part of the window fails, it says "Something went wrong here" with **Reload this part** and **Copy
details**, while the rest keeps working. If it keeps happening, please report it.

## Sending diagnostics

**Settings → About → Export diagnostics…** saves one text file with Hubbub's version, your system, the
features that are on, your servers' Nextcloud versions and apps, and the recent log. Server addresses and the
names you sign in with are left out unless you tick **Include server addresses and the names you sign in
with**. It never holds passwords, messages or mail, and nothing is sent anywhere: you decide who gets it.

**Open log folder** shows the log itself (`logs` in Hubbub's folder; see
[Privacy and security](privacy.md#what-is-stored-where)).

## Reporting an issue

1. Check the [known limits](limits.md) and the [open issues](https://github.com/tobberydberg/hubbub/issues).
2. Choose **Help → Report an Issue…** in Hubbub, or open a
   [new issue](https://github.com/tobberydberg/hubbub/issues/new/choose) on GitHub.
3. Say what you did, what you expected and what happened, and your Nextcloud version. Attach the
   diagnostics file if you can; read it first, and leave out anything you don't want to share.
