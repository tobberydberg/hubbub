<p align="center">
  <img src="build/icon.png" width="96" alt="Hubbub icon" />
</p>

<h1 align="center">Hubbub</h1>

<p align="center">
  A desktop app for Nextcloud with a Mattermost-style interface: chat and calls, mail, calendar, tasks, notes,
  files and contacts in one window.<br/>
  macOS · Windows · Linux · <a href="https://tobberydberg.github.io/hubbub/">Documentation</a>
</p>

![Hubbub: a channel with a thread open](docs/screenshots/chat-light.png)

Hubbub brings your Nextcloud into one desktop app that feels like Mattermost or Slack. Everything stays on your
own server: Hubbub talks to Nextcloud directly, works side by side with Nextcloud on the web and on phones, and
has no cloud of its own.

## What it does

- **Chat**: Nextcloud Talk with channels, direct messages and collapsed threads, mentions, reactions, polls,
  reminders, sending later, slash commands, and <kbd>Ctrl/⌘</kbd>+<kbd>K</kbd> to jump to any conversation.
- **Calls and meetings**: audio and video calls, screen sharing, background blur, whiteboards on the stage,
  and a meeting hub with each meeting's notes, mail, chat and files.
- **Mail**: through Nextcloud Mail or straight from your mail server, with OpenPGP and S/MIME, Sieve rules, an
  Outbox, and keys for almost everything.
- **Calendar, Tasks and Notes** from your Nextcloud, with invitations, shared task lists and notes written
  together, live.
- **Files, Contacts, whiteboards and office documents**, opened inside Hubbub.
- **Today, Activity and Follow up**: your day at a glance, and what you said you'd come back to.
- **Search across everything**, and your server's **Assistant**.
- **Several Nextcloud servers** side by side, and **Microsoft 365 / Outlook.com accounts** for mail, calendar
  and contacts (Beta).
- **Works offline**: Mail, Calendar, Tasks and Notes stay readable, and changes are sent when you're back
  (Beta).
- **A real desktop app**: notifications and focus time, a menu bar icon with your next meeting, `hubbub://`
  links, drag and drop between parts, and passwords kept in your system's keychain.

Read the **[documentation](https://tobberydberg.github.io/hubbub/)** for how it all works, and the
**[keyboard shortcuts](docs/keyboard-shortcuts.md)** (or press <kbd>Ctrl/⌘</kbd>+<kbd>/</kbd> in Hubbub).

![A call with the People panel open](docs/screenshots/call-dark.png)

## Requirements

A Nextcloud server with the **Talk** app. Calls inside Hubbub need Talk's High-Performance Backend; without
it they open in your browser. Mail, Notes, Whiteboard, office documents and the Assistant need their apps on
the server, and Hubbub shows only what your server has. See
[What you need](https://tobberydberg.github.io/hubbub/getting-started/#what-you-need).

## Install

Download the installer for your system. The links always point to the latest release; older versions and
release notes are on the [Releases page](https://github.com/tobberydberg/hubbub/releases).

| Platform                            | Download                                                                                                                                                                                                      |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| macOS, Apple Silicon (M1 and later) | [Hubbub-mac-arm64.dmg](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-mac-arm64.dmg)                                                                                                  |
| macOS, Intel                        | [Hubbub-mac-x64.dmg](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-mac-x64.dmg)                                                                                                      |
| Windows (x64)                       | [Hubbub-Setup-x64.exe](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-Setup-x64.exe)                                                                                                  |
| Windows (ARM)                       | [Hubbub-Setup-arm64.exe](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-Setup-arm64.exe)                                                                                              |
| Linux AppImage (x64 / ARM)          | [x86_64](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-linux-x86_64.AppImage) · [arm64](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-linux-arm64.AppImage) |
| Debian, Ubuntu (x64 / ARM)          | [amd64.deb](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-linux-amd64.deb) · [arm64.deb](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-linux-arm64.deb)     |
| Fedora, openSUSE (x64)              | [x86_64.rpm](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-linux-x86_64.rpm)                                                                                                         |

> **Not signed by Apple or Microsoft:** Hubbub has no paid code-signing certificate, so your system asks
> before running it the first time.
>
> - **macOS:** open Hubbub once and close the warning, then go to **System Settings → Privacy & Security**,
>   scroll down and click **Open Anyway** next to the message about Hubbub. (Or run
>   `xattr -dr com.apple.quarantine /Applications/Hubbub.app` in Terminal.) Hubbub is signed with its own
>   certificate, so macOS keeps permissions like Screen Recording across updates, and Hubbub only installs
>   updates signed with that same certificate or with Hubbub's Apple Developer ID.
> - **Windows:** choose **More info → Run anyway** in the SmartScreen prompt.

Open Hubbub, click **Add a server**, enter your Nextcloud address, and approve access in the browser window
that opens. Hubbub keeps itself up to date. More in
[Getting started](https://tobberydberg.github.io/hubbub/getting-started/).

## Development

You need Node.js 22.12 or newer.

```bash
npm install
npm run mock-server   # optional: a fake Talk server on http://localhost:8686 (login "alice", any password)
npm run dev           # start the app with hot reload
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the architecture, checks, the documentation and the release
process.

## Privacy

Hubbub talks only to the servers you add, plus GitHub to check for updates. There is no telemetry or analytics,
and passwords are kept in your system's keychain. See
[Privacy and security](https://tobberydberg.github.io/hubbub/privacy/) and [SECURITY.md](SECURITY.md).

## Disclaimer

Hubbub is an independent open-source project. It is not affiliated with or endorsed by Nextcloud GmbH or
Mattermost, Inc. "Nextcloud" and "Mattermost" are trademarks of their respective owners.

## License

[Apache License 2.0](LICENSE)
