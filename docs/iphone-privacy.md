# Privacy: Hubbub for iPhone

This page is about the iPhone app (the TestFlight beta). For the desktop app, see
[Privacy and security](privacy.md).

## In short

Hubbub for iPhone is an app for your own Nextcloud. It sends what you do only to the Nextcloud servers you
sign in to. The people who make Hubbub don't receive, collect or see any of your data. There is no
telemetry, no analytics, no advertising and no tracking.

## Who the app talks to

- **The Nextcloud servers you add.** Your messages, calls, mail, calendars, files, notes, tasks, boards and
  contacts go between the app and your server, and nowhere else. Mail goes through Nextcloud Mail on your
  server, which talks to your mail servers.
- **The people in your calls.** Audio and video go through your Talk server's High-Performance Backend, or
  straight between the people in the call, using the STUN and TURN servers your Talk server names.
- **Pages you open.** A link you tap opens in the in-app browser or in Safari. Pictures in a mail that come
  from the internet are only loaded when you tap **Load them** (or for senders you've chosen).
- **Apple.** Apple delivers the app through TestFlight. If you take part in the beta, Apple may share crash
  reports, and the screenshots and comments you choose to send as feedback, with the developer. See
  Apple's [TestFlight privacy notice](https://www.apple.com/legal/privacy/data/en/testflight/).

Hubbub for iPhone doesn't use push notifications yet. When it does, a notification will go from your server
through Hubbub's push relay and Apple to the phone, encrypted so that only your phone can read it; this
page will say so first.

## What is kept on the phone

- **Your sign-in:** an app password for each server, made by your server when you sign in, kept in the
  iPhone's Keychain on this device only. Your Nextcloud password never reaches the app.
- **Your settings**, the Activity feed's state, drafts and recent searches, in the app's own storage.
- **A copy for when you're offline:** your conversation list, recent messages of conversations you opened,
  the first page of the open mail folder and two weeks of calendar, in the app's caches. It is left out of
  the phone's backups.
- **Files and pictures** you open, kept in the app's caches until you clear them (Settings → Privacy and
  security) or sign out.
- **OpenPGP keys** you import for mail: the private keys and their passphrases in the Keychain.
- **Event reminders**, scheduled with iOS on the phone itself.

**Signing out** deletes the app password on the server and, on the phone, everything of that account.
Deleting the app deletes the rest; the next install also removes Keychain items an earlier install left.

## What the app asks permission for

| Permission | What for |
| --- | --- |
| Camera | Video calls, and photos you take to send or upload |
| Microphone | Calls |
| Photos | Choosing photos to send or upload; saving pictures you choose to save |
| Face ID | Unlocking the app, when you turn on its lock |
| Local network | Reaching a Nextcloud server, or people in a call, on your local network |
| Notifications | Reminders of your calendar events |

You can say no to any of them; only the feature that needs it stops working.

## Diagnostics

**Settings → About → Copy diagnostics** copies a short text about the app and the phone that you can paste
into a bug report. It leaves out passwords, user names and addresses, and the app sends it nowhere itself.

## Questions

Hubbub is open source: see the [project's page](https://github.com/tobberydberg/hubbub). To report a
security problem privately, see
[SECURITY.md](https://github.com/tobberydberg/hubbub/blob/main/SECURITY.md).
