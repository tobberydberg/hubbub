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

## Releasing

1. Update `CHANGELOG.md` and bump the version: `npm version 0.2.0 --no-git-tag-version`.
2. Commit, then tag and push: `git tag v0.2.0 && git push origin main v0.2.0`.
3. The **Release** workflow builds macOS, Windows and Linux installers and uploads them to a **draft**
   GitHub Release. Check the draft, add release notes, and publish it. Publishing is what makes
   auto-update pick it up.

### Code signing (optional, recommended)

Without these repository secrets the installers are built unsigned:

| Secret                                                  | Purpose                                                               |
| ------------------------------------------------------- | --------------------------------------------------------------------- |
| `MAC_CERTS`, `MAC_CERTS_PASSWORD`                       | Base64 "Developer ID Application" `.p12` certificate and its password |
| `APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER` | App Store Connect API key for notarization                            |
| `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD`                  | Base64 Windows code-signing `.pfx` and its password                   |

Updates come from the release's `latest*.yml` manifests. Signed macOS builds use macOS's own updater; unsigned
ones (signed ad hoc, so Apple Silicon opens them) download the release zip, check its SHA-512 and signature,
and swap their app bundle when quitting (`src/main/mac-update.ts`). Windows, the Linux AppImage and deb/rpm use
electron-updater. Updater activity is logged to stdout as `[updates] …`.

## License

Hubbub is licensed under the [Apache License 2.0](LICENSE). By submitting a contribution you agree that it is
licensed under the same terms (see section 5 of the license).
