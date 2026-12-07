# Push notifications in the Hubbub phone apps

What the iPhone app (and later the Android app) must do to get push notifications through the
[Hubbub push relay](README.md). It follows the protocol of Nextcloud's `notifications` app, so the
behaviour matches Nextcloud's own Talk apps; the relay's push-token format is Hubbub's own.

The test vectors in [`test/fixtures/client-vectors.json`](test/fixtures/client-vectors.json) come from
a real Nextcloud 35 (PHP's OpenSSL encrypted and signed them); use them in the app's unit tests.

- [Overview](#overview)
- [1. Keys](#1-keys)
- [2. Push tokens](#2-push-tokens)
- [3. Register with the Nextcloud server](#3-register-with-the-nextcloud-server)
- [4. Register with the relay](#4-register-with-the-relay)
- [5. Receive a push](#5-receive-a-push)
- [6. What the decrypted subject contains](#6-what-the-decrypted-subject-contains)
- [7. Calls (VoIP)](#7-calls-voip)
- [8. Token changes and re-registering](#8-token-changes-and-re-registering)
- [9. Sign-out](#9-sign-out)
- [10. Things the server decides](#10-things-the-server-decides)
- [11. Test vectors](#11-test-vectors)
- [Checklist](#checklist)

## Overview

Per account on the phone:

1. Make an RSA key pair (once per account) and keep the private key on the phone.
2. Get the push token(s) from iOS (APNs, and PushKit for calls) or Android (FCM).
3. Register with the Nextcloud server: send the **hash** of the push token, the public key and the relay's
   URL. The server answers with its user key, a device identifier and a signature.
4. Register with the relay: send the push token and the three things the server answered.
5. When a push comes: check the server's signature, decrypt with the private key, show it (or remove a
   notification, or ring for a call).
6. On sign-out: unregister from the server, then from the relay.

The relay never sees the content. Neither does Apple or Google.

## 1. Keys

- **Algorithm:** RSA 2048. One key pair **per account** (Nextcloud stores it per account and app
  password), created on first registration and kept until sign-out.
- **Public key format:** SubjectPublicKeyInfo (`-----BEGIN PUBLIC KEY-----`), base64 in lines of
  64 characters, `\n` line ends. The server checks the length: exactly **450** characters, or **451** with
  a final `\n`. Anything else is refused with `INVALID_DEVICE_KEY`.
- **iOS:** `SecKeyCreateRandomKey` (`kSecAttrKeyTypeRSA`, 2048) gives the public key as PKCS#1
  (`SecKeyCopyExternalRepresentation`); prefix it with the SPKI header for RSA 2048
  `30820122300d06092a864886f70d01010105000382010f00` before base64. Keep the private key in the Keychain
  in an **access group shared with the Notification Service Extension**, with
  `kSecAttrAccessibleAfterFirstUnlock` (pushes arrive while the phone is locked).
- **Android:** `KeyPairGenerator.getInstance("RSA")` 2048; `publicKey.encoded` is already SPKI. If the
  key lives in the Android Keystore, allow `OAEP` padding with **SHA-1** for MGF1 (see section 5).
- **React Native/Expo:** generating the key and the Keychain sharing need native code (the extension
  is native Swift anyway). Keep all decryption in native code.

## 2. Push tokens

- **iPhone:** the APNs device token (`didRegisterForRemoteNotificationsWithDeviceToken`) and, for calls,
  the PushKit VoIP token (`PKPushRegistry`, type `.voIP`). Write both as **lowercase hex**.
- **Android:** the FCM registration token (`FirebaseMessaging.getToken()`, `onNewToken`).

The relay's token format (the string sent to the relay as `pushToken`):

```
apns:<environment>:<deviceTokenHex>[:<pushKitTokenHex>]     iPhone
fcm:<registrationToken>                                    Android
```

`<environment>` is `production` for App Store and TestFlight builds, `sandbox` for development builds
from Xcode (read it from the `aps-environment` entitlement of the build, or decide it at build time).
Without a PushKit token, calls arrive as normal alerts.

The **push token hash** is `sha512(pushToken)` as 128 **lowercase** hex characters, computed over the
whole string above (prefix included).

## 3. Register with the Nextcloud server

Only with an **app password** (Login Flow v2); with the account password the server answers
`400 INVALID_SESSION_TOKEN`.

```http
POST /ocs/v2.php/apps/notifications/api/v2/push?format=json
Authorization: Basic <user:app-password>
OCS-APIRequest: true
Content-Type: application/json
User-Agent: <the app's user agent, see below>

{"pushTokenHash": "<128 hex>", "devicePublicKey": "<450/451-char PEM>", "proxyServer": "https://push.example.com/"}
```

| Answer                                                                                                   | Meaning                                                        |
| -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `201`                                                                                                    | Registered or changed: **register with the relay** (section 4) |
| `200`                                                                                                    | Already registered with the same values                        |
| `400` `INVALID_PUSHTOKEN_HASH` / `INVALID_DEVICE_KEY` / `INVALID_PROXY_SERVER` / `INVALID_SESSION_TOKEN` | See the cause                                                  |
| `401`                                                                                                    | Not logged in                                                  |

The body of `200`/`201` is `ocs.data`: `{ publicKey, deviceIdentifier, signature }`. **Store all three
per account**: `publicKey` is the user key that signs every push for this account; the other two are
needed for the relay, now and at sign-out.

- `proxyServer` is the relay's public URL, built into the app. It must be `https://`, at most 256
  characters, and end with `/` if it has no path. The server is rate limited to 10 registrations per
  user per hour.
- The **User-Agent** decides how the server classifies the device: a Talk-app user agent
  (`Mozilla/5.0 (iOS) Nextcloud-Talk v…`, `Mozilla/5.0 (Android) Nextcloud-Talk v…`) makes it a "talk"
  device, anything else an "other" device. Talk notifications go to the user's talk devices if there is
  one, otherwise to the others; all other notifications (files, calendar, …) go **only** to "other"
  devices. Hubbub should send its own user agent: it then gets everything, except Talk notifications
  for users who also have Nextcloud Talk registered on a device. (A decision for the product owner.)

## 4. Register with the relay

```http
POST https://push.example.com/devices
Content-Type: application/x-www-form-urlencoded

pushToken=apns%3Aproduction%3A…&deviceIdentifier=…&deviceIdentifierSignature=…&userPublicKey=…
```

`deviceIdentifierSignature` is the `signature` the server answered, `userPublicKey` its `publicKey`.
JSON with the same fields works too. Answers: `200 {"success":true}`; `400` with a `message`
(`INVALID_SIGNATURE`, `INVALID_PUSH_TOKEN`, `PLATFORM_NOT_SUPPORTED` when the relay doesn't serve that
platform or APNs environment, …); `429` (at most 10 registrations a minute per device); `503` (try
again later). Retry on network errors and 5xx with backoff; use a timeout under 30 s so background
registration finishes in time.

## 5. Receive a push

Every push has two strings, `subject` and `signature` (base64):

- **APNs alert:** `aps.alert.body` is a placeholder ("New notification"), `aps.mutable-content` is 1,
  and `subject`/`signature` are top-level keys of the payload (`userInfo["subject"]`).
- **APNs background:** `aps.content-available` is 1, plus `subject`/`signature`.
- **PushKit (VoIP):** `payload.dictionaryPayload["subject"]`/`["signature"]`.
- **FCM:** a data message, `remoteMessage.data["subject"]`/`["signature"]`.

For each account on the phone, until one works:

1. **Verify** the signature over the **encrypted** bytes with that account's stored `publicKey`:
   RSASSA-PKCS1-v1_5 with SHA-512.
   iOS: `SecKeyVerifySignature(.rsaSignatureMessagePKCS1v15SHA512)`; Android:
   `Signature.getInstance("SHA512withRSA")`.
   If it doesn't verify, the push is not for this account (or not genuine): try the next account.
2. **Decrypt** with the account's private key: RSA-OAEP with **SHA-1** (and MGF1-SHA-1).
   iOS: `SecKeyCreateDecryptedData(.rsaEncryptionOAEPSHA1)`; Android:
   `Cipher.getInstance("RSA/ECB/OAEPWithSHA-1AndMGF1Padding")` with
   `OAEPParameterSpec("SHA-1", "MGF1", MGF1ParameterSpec.SHA1, PSource.PSpecified.DEFAULT)`.
   Servers before Nextcloud 35 may still use PKCS#1 v1.5 padding: if OAEP fails, try
   `.rsaEncryptionPKCS1` / `RSA/ECB/PKCS1Padding`.
3. Parse the UTF-8 JSON (section 6).

If no account verifies and decrypts it, show the placeholder for an alert and do nothing for a
background push.

**iOS Notification Service Extension** (needed for alerts): it gets ~30 seconds and ~24 MB. Do steps
1–3, set the title and body from the decrypted subject and `threadIdentifier` (e.g. the conversation),
and put the account and `nid` into the content's `userInfo`, so a later delete can find the delivered
notification (`getDeliveredNotifications`, then `removeDeliveredNotifications(withIdentifiers:)`; the
extension can't choose the request identifier). Keep it offline; fetch details later in the app.

**Background (delete) pushes:** in the app (`application(_:didReceiveRemoteNotification:fetchCompletionHandler:)`
on iOS, `onMessageReceived` on Android), remove the shown notifications with the given `nid`s. iOS
delivers background pushes at its own discretion and not at all after the user force-quits the app, so
also reconcile when the app opens (`GET /ocs/v2.php/apps/notifications/api/v2/notifications`).

## 6. What the decrypted subject contains

At most 200 bytes of JSON. From the recording:

```json
{"nid":810,"app":"spreed","subject":"Bob Test\nrelay: test message for push","type":"chat","id":"ujh9u97q","link":"http://127.0.0.1:8090/call/ujh9u97q#message_1080"}
{"nid":811,"app":"spreed","subject":"Bob Test would like to talk with you","type":"call","id":"ujh9u97q","link":"http://127.0.0.1:8090/call/ujh9u97q"}
{"nid":809,"app":"admin_notification_talk","subject":"Testing push notifications","type":"admin_notifications","id":"6b16d192"}
{"nid":810,"delete":true}
{"nids":[812,813],"delete-multiple":true}
{"delete-all":true}
```

| Key                                                                   |                                                                                                                                                  |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `nid`                                                                 | Notification ID; full details: `GET /ocs/v2.php/apps/notifications/api/v2/notifications/<nid>`                                                   |
| `app`                                                                 | `spreed` (Talk), `admin_notification_talk`, `admin_notifications` (test pushes), `files_sharing`, `calendar`, …                                  |
| `subject`                                                             | The text, already translated; may contain `\n` (Talk: sender, newline, message), cut with `…` when long                                          |
| `type`, `id`                                                          | The object: for Talk `chat` / `call` / `room` and the conversation token (`chat` IDs are `<token>/<messageId>` in the API, the token alone here) |
| `link`                                                                | Sent by Nextcloud 35 only; newer servers leave it out of proxy pushes. Don't rely on it                                                          |
| `delete` + `nid`, `delete-multiple` + `nids` (up to 10), `delete-all` | Remove notifications; never show anything                                                                                                        |

## 7. Calls (VoIP)

A Talk call comes as push type `voip` with `type: "call"` and `id` = the conversation token.

- iPhone with a PushKit token: it arrives through PushKit. iOS requires **reporting a call to CallKit
  for every VoIP push, right away** (`reportNewIncomingCall` before the completion handler returns), or
  it kills the app and eventually stops delivering VoIP pushes. If the push doesn't decrypt or the call is
  already over, still report a call and end it at once. Needs the `voip` background mode and the
  PushKit entitlement.
- The server sends **no** "call ended" push. Check the call's state when ringing (Talk API, room
  `hasCall`) and stop ringing when the call ends or after ~45 s. A later `delete` for the call's `nid`
  means it was answered elsewhere or missed.
- Without a PushKit token (or on Android) the call is a high-priority alert/data push; Android shows it
  with a full-screen intent or `ConnectionService`.

## 8. Token changes and re-registering

- When iOS or FCM hands out a new token (they do, e.g. after restores or reinstalls), compute the new
  `pushToken` and hash and register again with every account's server (section 3) and the relay
  (section 4). The server replaces the old registration of the same app password.
- Register again when the app comes to the foreground, but not more than every few hours unless
  something changed: the server allows 10 registrations per user per hour (then `429`) and answers
  `200` when nothing changed. Re-register with the relay when the server answers `201`, when the push
  token or the relay URL changed, and about once a week otherwise: the relay forgets devices it hasn't
  heard from in 90 days, and the server stops pushing to app passwords unused for 60 days.
- Don't register from the background on iOS (e.g. when woken by PushKit); wait for the foreground.

## 9. Sign-out

In this order, before the app password is revoked:

1. `DELETE /ocs/v2.php/apps/notifications/api/v2/push` on the server (app-password auth): `202` removed,
   `200` there was nothing.
2. `DELETE https://push.example.com/devices` with `deviceIdentifier`, `deviceIdentifierSignature`,
   `userPublicKey` (form body; the query string works too). `200` removed; treat `403` (not known) as done.
3. Delete the account's key pair and stored registration.

If the phone is offline, the server cleans up anyway: when the app password is revoked the server
drops the device, and the relay drops it after 90 days.

## 10. Things the server decides

- The server pushes to at most the **20 most recently used** devices per user, and not to devices whose
  app password hasn't been used for **60 days**.
- With the user's status on **Do not disturb**, only priority notifications are pushed (e.g. Talk
  conversations marked important).
- Servers with 1000 or more users and no Nextcloud Enterprise subscription send **no** pushes to any
  proxy. The app should tell such users push isn't available and fall back to polling.
- When the relay answers that a device is unknown, the server deletes the registration; the app
  restores it on its next start (section 8).

## 11. Test vectors

[`test/fixtures/client-vectors.json`](test/fixtures/client-vectors.json) (made by
`npm run vectors`, checked by `test/vectors.test.ts`):

- `registration`: the `pushToken`, its `pushTokenHash`, the device key pair (`devicePublicKey` is the
  451-character PEM; the private key is a throwaway test key), the server's answer (`publicKey`,
  `deviceIdentifier`, `signature`) and the exact `/devices` request.
- `pushes`: ten pushes recorded from the real server (test push, chat messages, a call, single and
  multiple deletes), each with what the server sent, the APNs request the relay makes of it (`token`,
  headers, payload), the FCM message, and the `decrypted` JSON the app must get.
- `deleteAll`: a `delete-all` push (not in the recording), with its own user and device keys.

A unit test in the app: for every entry of `pushes`, take `apns.payload.subject` and `.signature`,
verify with `registration.serverAnswer.publicKey`, decrypt with `registration.devicePrivateKey`, and
compare with `decrypted`. Also check that verifying against `deleteAll.userPublicKey` fails (wrong
account) and that the hash of `registration.pushToken` is `registration.pushTokenHash`.

For example, the call push in the vectors is sent to the PushKit token
`15b13a6c…cb553` with the headers `apns-topic: io.github.tobberydberg.hubbub.voip`,
`apns-push-type: voip`, `apns-priority: 10`, and decrypts to
`{"nid":811,"app":"spreed","subject":"Bob Test would like to talk with you","type":"call","id":"ujh9u97q",…}`.

## Checklist

- [ ] RSA 2048 key per account, 450/451-character SPKI PEM, private key shared with the extension
- [ ] APNs and PushKit tokens (iPhone) / FCM token (Android) in the relay's format; SHA-512 lowercase hex
- [ ] Register with the server (app password, own User-Agent); store `publicKey`, `deviceIdentifier`, `signature`
- [ ] Register with the relay on `201` and when anything changed; retry with backoff
- [ ] Notification Service Extension: verify (PKCS#1 v1.5 SHA-512), decrypt (OAEP SHA-1, then PKCS#1 v1.5), show
- [ ] Background deletes remove shown notifications; reconcile on app start
- [ ] PushKit → CallKit on every VoIP push, even undecryptable ones; stop ringing when the call ends
- [ ] Re-register on token change and at app start; never from the background
- [ ] Sign-out: server `DELETE`, relay `DELETE`, delete the keys — before revoking the app password
- [ ] Unit tests with `client-vectors.json`
- [ ] App built with the relay URL; bundle ID = the relay's `APNS_TOPIC`; the right APNs environment per build
