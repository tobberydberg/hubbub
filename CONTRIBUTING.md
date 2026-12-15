# Contributing to Hubbub

Thanks for helping out! Bug reports, feature ideas and pull requests are all welcome.

## Getting started

```bash
npm install
npm run dev
```

Without access to a Nextcloud server, run the bundled mock server in another terminal:

```bash
npm run mock-server                                   # http://localhost:8686
PORT=8687 MOCK_NAME="Partner Cloud" npm run mock-server   # a second server
MOCK_CHATTY=1 npm run mock-server                     # Bob replies to your direct messages
```

Add the server in Hubbub with login `alice` and any app password. The browser login flow works too: the
mock login page has a **Grant access** button.

The mock server also stands in for Microsoft 365 (sign-in and Microsoft Graph: contacts, a company
directory of a few hundred people, the people you work with, pictures, an empty mailbox) under `/ms/`. Point
a development build at it, then sign in in **Settings → Microsoft 365** with any client ID:

```bash
HUBBUB_MS_LOGIN_URL=http://127.0.0.1:8686/ms/login HUBBUB_MS_GRAPH_URL=http://127.0.0.1:8686/ms/graph/v1.0 npm run dev
```

`MOCK_MS_PERSONAL=1` makes it a personal (Outlook.com) account, `MOCK_MS_CONSENT=refuse` refuses the company
directory's permissions as a tenant without admin consent does, and `MOCK_MS_THROTTLE=n` throttles every
n-th directory request (see `scripts/mock-microsoft.mjs`).

To keep your development data separate from an installed Hubbub, set a separate profile directory:

```bash
HUBBUB_USER_DATA=/tmp/hubbub-dev npm run dev
```

An installed (packaged) Hubbub ignores `HUBBUB_USER_DATA`, so that no other program can start it on a profile
of its own making; to test a packaged build on a separate profile, say so with `HUBBUB_DEV=1` as well.

Files downloaded from the chat go to your Downloads folder; `HUBBUB_DOWNLOADS=/tmp/hubbub-downloads` sends them
elsewhere (development builds only).

A development build doesn't register itself for `hubbub://` links, which would take them from an installed
Hubbub. To try a link, start it with one: `HUBBUB_OPEN_LINK='hubbub://cloud.example.com/call/abc123' npm run dev`
(development builds only). Links are read in `src/renderer/src/lib/deep-link.ts` and opened in
`src/renderer/src/sync/deep-link.ts`.

## Checks

Run these before opening a pull request. CI runs them too:

```bash
npm run lint
npm run typecheck
npm test
npm run coverage        # the tests, failing when the code they cover drops (floors in vitest.config.mts)
npm run build && npm run e2e   # starts Hubbub against the mock server: sign in, open, send, Settings
```

`npm run format` formats the code with Prettier.

## Documentation

The user documentation is Markdown under `docs/`, built with [MkDocs](https://www.mkdocs.org/) and
[Material for MkDocs](https://squidfunk.github.io/mkdocs-material/) (`mkdocs.yml` lists the pages). To see it
while you write, in a Python virtual environment outside the repository:

```bash
python3 -m venv ~/.venvs/hubbub-docs
~/.venvs/hubbub-docs/bin/pip install -r requirements-docs.txt
~/.venvs/hubbub-docs/bin/mkdocs serve           # http://127.0.0.1:8000, reloads as you save
~/.venvs/hubbub-docs/bin/mkdocs build --strict  # what the Docs workflow runs: fails on a broken link
```

Write as the app does: plain, friendly English, the labels as they appear in Hubbub, and only what Hubbub
really does. A feature that changes what users see should change its page too.

**Keyboard shortcuts** have one list, `src/renderer/src/lib/keyboard-shortcuts.ts`: the in-app overlay
(⌘/ or Ctrl+/) shows it, and `docs/keyboard-shortcuts.md` is made from it. When you add or change a key, change
it there, then run `npm run docs:shortcuts` to write the page afresh (a test fails while the page and the list
differ). Calendar's, Tasks' and Notes' keys are read from the list in `components/keys/view-keys.ts`.

The site is published to GitHub Pages (https://tobberydberg.github.io/hubbub/) by the **Docs** workflow, which
only runs when started by hand (Actions → Docs → Run workflow).

## Architecture

```
src/
  main/       Electron main process: windows, menus, accounts, HTTP, auto-update
  preload/    The window.hubbub bridge between the UI and the main process
  renderer/   React UI
    api/        Typed wrapper around the Talk OCS API
    sync/       Polling engine (rooms, long-polling chat, notifications) and user actions
    store/      Zustand stores: app state (in memory) and preferences (localStorage)
    lib/        Pure helpers: message rendering, sidebar categories, themes (unit tested)
    components/ UI, laid out like Mattermost: server rail, sidebar, channel, right-hand panel, modals
  shared/     Types shared by main and renderer
scripts/      Mock server and icon generator
```

Key design points:

- **Credentials never reach the renderer.** The UI asks the main process to make a request for an
  `accountId` (`window.hubbub.ocs`). The main process adds authentication, and only allows paths on that
  account's own server. Each account uses its own Electron session, so cookies never mix between accounts.
- **Authenticated images** (avatars, file previews) are served through the `hubbub-media://` protocol,
  which the main process resolves with the account's credentials and caches in memory.
- **Sync:** the room list of every account is polled (every 10 s for the active server, 30 s for others).
  The open conversation, and the open thread, are long-polled the way the official Talk clients do it.
  Notifications are raised when the room list shows new messages in a conversation you are not looking at.
- **Feature detection:** use `hasFeature(account, 'threads')`, which reads the server's Talk capabilities.
  Always degrade gracefully on older servers.

## Testing calls

Calls go through Talk's High-Performance Backend, which the mock server doesn't have. A local Nextcloud with
Talk, signaling server, media server and TURN runs in Docker:

```bash
scripts/call-test-server/setup.sh   # prints app passwords for the users alice, bob and carol
```

Add `http://127.0.0.1:8090` in Hubbub with one of those app passwords (not the login password: Nextcloud then
renews the session on every request, and Talk loses track of the call session). Run a second copy of the app
with another profile and `HUBBUB_FAKE_MEDIA=1` for a fake microphone and camera:

```bash
HUBBUB_FAKE_MEDIA=1 HUBBUB_USER_DATA=/tmp/hubbub-bob npx electron-vite preview --skipBuild
```

To check that calls work with the official client, join the same call in a browser at `http://127.0.0.1:8090`,
or at `https://127.0.0.1:8443` (self-signed certificate) to share a screen from the browser, which Talk only
allows over https. With `HUBBUB_FAKE_MEDIA=1` the screen picker offers a test screen instead of your real ones,
so macOS doesn't ask for the Screen Recording permission.
`docker compose down -v` in `scripts/call-test-server` removes everything again.

## Taking screenshots

Development builds can capture a screenshot automatically, which is handy for UI changes and the README:

```bash
npm run build
HUBBUB_USER_DATA=/tmp/hubbub-dev HUBBUB_SCREENSHOT=/tmp/shot.png npx electron-vite preview --skipBuild
```

`HUBBUB_SCREENSHOT_JS` runs a snippet of JavaScript in the window before the capture (e.g. to click a
conversation), and `HUBBUB_SCREENSHOT_DELAY` sets the wait in milliseconds before it runs. While a snippet
runs, `window.__hubbubTrip('Mail')` makes that part of the window fail as a bug in it would (the names are in
`App.tsx`), to see it contained, and `HUBBUB_DIAGNOSTICS_FILE=/tmp/diagnostics.txt` saves Settings → About →
Export diagnostics there without asking. `HUBBUB_TEST_RESUME=5000` tells the window after that many
milliseconds that the computer woke from sleep (`app.onSystemResume`).

## Translations

Hubbub speaks English and Swedish (**Settings → Appearance → Language**). Every string the user sees lives in
`src/renderer/src/locales/<language>/<namespace>.json`, one namespace per part of Hubbub (`common`, `chat`,
`calls`, `mail`, `calendar`, `files`, `tasks`, `notes`, `contacts`, `today`, `assistant`, `settings`,
`modals`, `notices` for code outside the components, and `main` for the main process). English is the source;
other languages fall back to it.

### Adding a string

1. Add it to `locales/en/<namespace>.json` under a key that says what it is, not what it says
   (`"composer": { "send": "Send" }`), and the translation under the same key in every other language.
2. In a component: `const { t } = useTranslation('mail')`, then `t('composer.send')`; another namespace with
   `t('common:actions.cancel')`. Outside React (`sync/`, `lib/`, stores): `import { t } from '@renderer/i18n'`
   and call it when the text is shown, never at module load (so a change of language reaches it).
3. Write whole sentences with variables (`"{{name}} joined"` and `t('x', { name })`), never pieces glued
   together. Counts use plural forms: `"files_one": "{{count}} file"`, `"files_other": "{{count}} files"` and
   `t('files', { count })`. Markup inside a sentence uses `<Trans>` with named tags (`"Press <b>Enter</b>"`).
4. Dates, times and numbers aren't translated by hand: format them with `dateLocale()` from `lib/locale.ts`
   (`d.toLocaleDateString(dateLocale(), …)`), which follows the language and the region.
5. The main process (menus, tray, dialogs) uses `mt('menu.quit')` from `src/main/i18n.ts`, over `main.json`.

Keys are typed from the English files, so `npm run typecheck` fails on a key that doesn't exist. `npm test`
fails when a language lacks a key, has one too many, or differs in its `{{variables}}` or tags, and
`npm run lint` fails on text written straight into JSX in the parts already translated
(`i18next/no-literal-string`). Not translated: protocol values, slash commands, key names matched in code,
class names, test ids, and log messages.

Swedish follows `src/renderer/src/locales/GLOSSARY.md` (the terms, "du", sentence case). Change a term there
first, then in the files.

### Adding a language

1. Copy `locales/en` to `locales/<code>` and translate every file (keep the keys, `{{variables}}` and tags).
2. Import the files in `src/renderer/src/i18n/resources.ts` and in `src/main/i18n.ts`.
3. Add the language to `Language` and `LANGUAGES` in `src/renderer/src/lib/locale.ts` (by its own name), to
   `FALLBACK_LOCALE` there (the locale for its dates when the system's region doesn't fit), to
   `systemLanguage()` there and `mainLanguage()` in `src/main/i18n.ts` (to follow the system), to `MainLanguage`
   in `src/main/i18n.ts`, and to `language` in `DesktopSettings` (`src/shared/ipc.ts`).
4. Write a glossary for it next to `GLOSSARY.md`, and run `npm test`.

## Releasing

1. Update `CHANGELOG.md` and bump the version: `npm version 0.2.0 --no-git-tag-version`.
2. Commit, then tag and push: `git tag v0.2.0 && git push origin main v0.2.0`.
3. The **Release** workflow builds macOS, Windows and Linux installers and uploads them to a **draft**
   GitHub Release. Check the draft, add release notes, and publish it. Publishing is what makes
   auto-update pick it up.

### Code signing

The release workflow signs with what these repository secrets hold:

| Secret                                                     | Purpose                                                                                                                                                                    |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MAC_SELF_SIGNED_P12`, `MAC_SELF_SIGNED_PASSWORD`          | Hubbub's own self-signed "Hubbub Code Signing" certificate (base64 `.p12`) and its password: signs the macOS app when there is no Developer ID                             |
| `MAC_CERTS`, `MAC_CERTS_PASSWORD`                          | Base64 "Developer ID Application" `.p12` (certificate and private key) and its password. When set, the macOS app is signed with it and notarized, instead of the one above |
| `APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`    | App Store Connect API key for notarization: the contents of the `AuthKey_….p8` file, its key ID, and the issuer ID                                                         |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | Instead of the API key: an Apple ID, an app-specific password for it, and the team ID                                                                                      |
| `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD`                     | Base64 Windows code-signing `.pfx` and its password                                                                                                                        |

With `MAC_CERTS` but neither set of notarization credentials, the macOS build stops before anything is
uploaded. A Developer ID build is checked before it's uploaded: signed with Hubbub's Developer ID (team
`VGBA77JB93`), accepted by Gatekeeper as notarized, and with the notarization ticket stapled to the app, to the
app in the update zip, and to the disk image.

Updates come from the release's `latest*.yml` manifests. On macOS, a copy signed with the Developer ID uses
macOS's own updater (through electron-updater), which only installs updates signed with the same Developer ID.
A copy signed with Hubbub's own certificate (or ad hoc, built yourself) downloads the release zip, checks its
SHA-512 and its signature, and swaps its app bundle when quitting (`src/main/mac-update.ts`): it installs an
update signed with the same certificate as itself or with Hubbub's Developer ID (`DEVELOPER_ID_REQUIREMENT`).
Windows, the Linux AppImage and deb/rpm use electron-updater. Updater activity is logged to stdout as
`[updates] …`.

#### Moving the macOS app to the Developer ID

Copies of Hubbub only install updates signed like themselves, so the move takes two releases:

1. **The bridge release**, still signed with Hubbub's own certificate: the first version whose updater also
   takes updates signed with the Developer ID ("Ready for versions signed by Apple" in `CHANGELOG.md`).
   Release it as usual.
2. **Wait** until most people run it, a few weeks. Copies older than it can't install a Developer ID build;
   their users have to download Hubbub again from the README.
3. **Add the secrets**, in this order (`MAC_CERTS` last, as it is what switches the build over):
   1. Notarization. In [App Store Connect](https://appstoreconnect.apple.com/access/integrations/api), under
      **Users and Access → Integrations → App Store Connect API → Team Keys**, generate a key with
      **Developer** access, download its `AuthKey_<key id>.p8` (it can only be downloaded once) and note the
      key ID and the issuer ID. Then:
      `gh secret set APPLE_API_KEY < AuthKey_<key id>.p8`, `gh secret set APPLE_API_KEY_ID` and
      `gh secret set APPLE_API_ISSUER`. (Or, instead, `APPLE_ID`, an app-specific password from
      [account.apple.com](https://account.apple.com) as `APPLE_APP_SPECIFIC_PASSWORD`, and `APPLE_TEAM_ID`
      `VGBA77JB93`.)
   2. In Keychain Access, export the "Developer ID Application: TOBIAS CHRISTER RYDBERG (VGBA77JB93)"
      certificate with its private key as a `.p12` with a strong password:
      `gh secret set MAC_CERTS_PASSWORD`, then `base64 -i DeveloperID.p12 | gh secret set MAC_CERTS`. Delete
      the `.p12` file afterwards.
4. **Release the next version.** The macOS job signs with the Developer ID, notarizes the app and the disk
   images (this adds several minutes), and checks them ("Check that the macOS app is signed with Hubbub's
   Developer ID and notarized"). Check that step's log in the draft's run before publishing. The release
   notes say what people see once (see below).
5. **Afterwards**: update "Opening it the first time" in `README.md` and `docs/getting-started.md` (no more
   **Open Anyway**). `MAC_SELF_SIGNED_P12` and `MAC_SELF_SIGNED_PASSWORD` are no longer used; keep the
   certificate itself safe. Once a Developer ID build is published, don't go back to the self-signed
   certificate: copies signed with the Developer ID won't install those updates.

What people see after updating to the first Developer ID build, once: macOS asks for their login password so
that Hubbub can use its "Hubbub Safe Storage" keychain item (choose **Always Allow**; with **Deny** Hubbub
can't read its saved passwords and asks to sign in again), asks again for the camera and microphone at the
next call, and Screen Recording has to be turned on again under System Settings → Privacy & Security (turn
Hubbub off and on there if it still shows as on). Notifications, the mail app choice, Hubbub links and
Open at login stay. Later updates keep all of these, as updates signed with the same certificate did.

## License

Hubbub is licensed under the [Apache License 2.0](LICENSE). By submitting a contribution you agree that it is
licensed under the same terms (see section 5 of the license).
