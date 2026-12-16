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

- **Hubbub's push relay and Apple, for notifications while the app is closed.** See below.

## Push notifications

So that you hear of messages, mentions and calls while the app is closed or the phone is locked, your
Nextcloud server sends its notifications through Hubbub's push relay (a small service run for the
Hubbub app) and Apple's push service (APNs) to your phone. Each notification is **encrypted on your
server** with a key that only your phone has, and signed by the server; the relay and Apple pass it on
without being able to read it. Your phone decrypts it and shows it.

What the relay **sees and keeps**:

| Data | Kept |
| --- | --- |
| Your phone's push addresses from Apple (one for notifications, one for calls) | Until you turn push off, sign out, or 90 days after the phone was last heard from |
| Your server's public key for your account, and a device identifier: a hash of your Nextcloud user and server address and the number of the app's app password | The same |
| The encrypted notification and its signature | No: passed on to Apple, never stored or logged |
| The kind of push (alert, call, background) and when it came | Only as counters, not per person |
| The IP addresses of your phone and your server | Not logged; held in memory for a short while to limit abuse |

What the relay **can't** see: who wrote, what, in which conversation, or which server or user a phone
belongs to (the user and server are hashed). Someone who runs the relay and already knows your Nextcloud
user and server address could test it against the identifier, and could see when your phone gets
notifications (not what they are).

What **Apple** gets: your phone's push address, the app's identifier, the kind of push and its encrypted
content. For a notification, Apple shows the placeholder "New notification" if the phone can't decrypt
it in time.

**On the phone:** a key pair for each account (the private key never leaves the phone), the
registration your server answered with, and a copy of the account's app password, all in the iPhone's
Keychain on this device only, shared with the app's notification extension so it can decrypt a
notification and ask your server for its details (the conversation's name and the whole message) while
the app is closed. With **Settings → Privacy and security → Hide message text**, notifications
say who wrote, not what.

**Calls** ring on the phone's own call screen (CallKit). Talk calls are kept out of the Phone app's
recent calls.

**Turning it off:** Settings → Accounts → your server → Push notifications. Turning it off, or signing
out, removes the registration from your server and from the relay and deletes the key on the phone. A
build of the app made without a relay address has no push at all.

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

**Signing out** removes the account's push registration from your server and the relay, deletes the app
password on the server and, on the phone, everything of that account.
Deleting the app deletes the rest; the next install also removes Keychain items an earlier install left.

## What the app asks permission for

| Permission | What for |
| --- | --- |
| Camera | Video calls, and photos you take to send or upload |
| Microphone | Calls |
| Photos | Choosing photos to send or upload; saving pictures you choose to save |
| Face ID | Unlocking the app, when you turn on its lock |
| Local network | Reaching a Nextcloud server, or people in a call, on your local network |
| Notifications | Notifications of messages, mentions, calls and the rest of your server's notifications; reminders of your calendar events |

You can say no to any of them; only the feature that needs it stops working.

## Diagnostics

**Settings → About → Copy diagnostics** copies a short text about the app and the phone that you can paste
into a bug report. It leaves out passwords, user names and addresses, and the app sends it nowhere itself.

## Questions

Hubbub is open source: see the [project's page](https://github.com/tobberydberg/hubbub). To report a
security problem privately, see
[SECURITY.md](https://github.com/tobberydberg/hubbub/blob/main/SECURITY.md).
