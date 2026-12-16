# Getting started

## What you need

- A **Nextcloud server**. With the **Talk** app you get the chat and calls; without it, Hubbub shows the
  rest of what the server has (Files, Calendar, Contacts, Mail, Notes, …).
- Your Nextcloud user name and password, or an app password.

Some parts need more on the server. Hubbub finds out what your server has, and shows only what works there:

| For | The server needs |
| --- | --- |
| Chat, calls and Threads | The **Talk** app. Without it they don't show for that server; see [Servers without Talk](accounts.md#servers-without-talk) |
| Calls inside Hubbub | Talk's **High-Performance Backend** (signaling server with a media server). Without it, calls open in your browser. |
| Mail | The **Mail** app (Nextcloud Mail), or you connect Hubbub [straight to your mail server](accounts.md#mail-accounts) |
| Notes | The **Notes** app; writing a note together, live, also needs **Text** |
| Tasks and Calendar | Nextcloud's calendars (the **Calendar** and **Tasks** apps on the web are optional) |
| Whiteboards | The **Whiteboard** app (drawing together live also needs its collaboration server) |
| Office documents inside Hubbub | **Nextcloud Office**, **Euro-Office** or **ONLYOFFICE** |
| Assistant, summaries, translation | An **AI provider** set up on the server, such as Nextcloud Assistant |
| Instant updates | The **notify_push** app (optional: without it Hubbub asks the server more often, and notifications and calls can come later) |

Your administrator can read more in [For administrators](admin.md).

## Install Hubbub

Download the installer for your computer. These links always point to the latest version; older versions
and release notes are on the [Releases page](https://github.com/tobberydberg/hubbub/releases).

| Computer | Download |
| --- | --- |
| macOS, Apple Silicon (M1 and later) | [Hubbub-mac-arm64.dmg](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-mac-arm64.dmg) |
| macOS, Intel | [Hubbub-mac-x64.dmg](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-mac-x64.dmg) |
| Windows (x64) | [Hubbub-Setup-x64.exe](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-Setup-x64.exe) |
| Windows (ARM) | [Hubbub-Setup-arm64.exe](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-Setup-arm64.exe) |
| Linux AppImage | [x86_64](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-linux-x86_64.AppImage) · [arm64](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-linux-arm64.AppImage) |
| Debian, Ubuntu | [amd64.deb](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-linux-amd64.deb) · [arm64.deb](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-linux-arm64.deb) |
| Fedora, openSUSE | [x86_64.rpm](https://github.com/tobberydberg/hubbub/releases/latest/download/Hubbub-linux-x86_64.rpm) |

### Opening it the first time

Hubbub has no paid code-signing certificate from Apple or Microsoft, so your computer asks before it runs
Hubbub the first time. That's expected.

=== "macOS"

    1. Open the `.dmg` and drag Hubbub into **Applications**.
    2. Open Hubbub. macOS says it can't check it: close that message.
    3. Go to **System Settings → Privacy & Security**, scroll down, and click **Open Anyway** next to the
       message about Hubbub. Confirm once more.

    (Or, in Terminal: `xattr -dr com.apple.quarantine /Applications/Hubbub.app`)

    Hubbub is signed with its own certificate, so macOS keeps permissions such as the camera, the
    microphone and Screen Recording across updates, and Hubbub only installs updates signed with that same
    certificate or with Hubbub's Apple Developer ID.

=== "Windows"

    Run the installer. When Windows SmartScreen says it protected your PC, choose **More info**, then
    **Run anyway**.

=== "Linux"

    - **AppImage**: make the file executable (`chmod +x Hubbub-linux-*.AppImage`, or tick "Allow executing
      file as program" in its properties) and open it. It needs nothing else installed: no libfuse2, which
      older versions of Hubbub needed. It opens itself with FUSE, which desktop distributions set up (the
      fuse3 or fuse package). Where FUSE can't be used, such as in a container, it says so: start it with
      `--appimage-extract-and-run` there.
    - **.deb / .rpm**: install it with your package manager, for example
      `sudo apt install ./Hubbub-linux-amd64.deb`.

    Hubbub keeps your passwords in the system keychain: GNOME Keyring or KWallet must be running. If
    neither is, Settings → Accounts says so (see [Privacy and security](privacy.md#passwords)).

### Updates

Hubbub looks for a new version when it starts and every few hours (or when you click **Settings → About →
Check for updates**). It downloads it in the background and installs it when you click **Restart now** or
quit Hubbub.

Hubbub always goes straight to the newest version, however many versions behind you are: from 0.14.0 an
update takes you to the newest in one step, not through each version in between. **Settings → About** says
which version you have and which the update takes you to, and lists what's new since your version, one
version at a time (the newest open; click a version to open or close it). When an update brings several
versions, the update bar at the top of the window says so, and **What's new** opens that list.

- **macOS**: keep Hubbub in your Applications folder. Run from the disk image or from Downloads, it can
  only tell you that a new version is out.
- **Windows** and the **Linux AppImage**: fully automatic.
- **Linux .deb and .rpm**: installs on **Restart now**, and asks for your password, like a package manager.

## Add your server

1. Click **Add a server** (or **File → Add Server…**).
2. Type your Nextcloud's address, for example `https://cloud.example.com`, and optionally a name to show
   for it. Click **Connect**.
3. Your browser opens your Nextcloud's sign-in page. Sign in and grant access. Hubbub gets an app password
   of its own; your Nextcloud password never reaches Hubbub.

If your server doesn't allow the browser sign-in, choose **Sign in with an app password instead**. Make one
in Nextcloud under **Personal settings → Security → Devices & sessions**, and type your login name and that
app password.

!!! note "Servers with their own certificate"
    A server with a self-signed or company-internal certificate works too: Hubbub shows the certificate
    (who it's issued to and by, how long it's valid, its SHA-256 fingerprint) and asks before trusting
    exactly that certificate for that server. Check the fingerprint with your administrator if you're
    unsure. You can take the trust back in **Settings → Advanced → Trusted certificates**.

!!! warning "http instead of https"
    An address starting with `http://` isn't encrypted, and Hubbub warns you before using it.

You can add as many servers as you like: see [Accounts](accounts.md).

## Finding your way around

- **The left bar** has a button for each part of Hubbub: Today, Chat, Mail, Calendar, Activity, Tasks,
  Notes, Files, Contacts, the Assistant and more, each with its name and a red count of what's unread or
  waiting on it. Drag them into the order you like. Your servers are round avatars at the bottom of the
  bar, with **+** to add one; switch with ⌘1…9 (Ctrl+1…9).
- **Activity** gathers what happened on your server (the activity feed), **Follow up**, **Calls** (the calls
  you made, took and missed) and a way to your **Whiteboards** (they're in Files too), in a sidebar of its
  own. It opens where you were last, and its count adds up the calls you missed and what's due in Follow up.
- **Two styles**: in **Settings → Appearance → Left bar and list → Style**, choose **Bar with names** (the
  bar at the far left, the usual) or **Dock under the sidebar**: no bar, the server and its switcher at the
  top of the sidebar and the apps in a dock at its bottom. See [The left bar's two styles](#the-left-bars-two-styles).
- **The sidebar** next to it lists the conversations, mail folders, calendars or lists of the part you're
  in. Hide it for more room with the sidebar button at the left end of the top bar, or ⌘⇧D
  (Ctrl+Shift+D); each part remembers its own. While it's hidden, the part's New button (New message, New
  event, New task, …, Files' and the chat's New menus) shows in the top bar next to the sidebar button.
  Drag its right edge to make it wider or narrower (double-click the edge for the usual width). In a narrow
  window it gives way, leaving what's beside it at least 480 px, and the width you chose comes back as the
  window grows.
- **The middle** shows what you opened, and **the side panel** on the right shows threads, members, details
  and search results.
- **The top bar** has the sidebar button at its left end, the search across Hubbub in the middle, and your
  notifications, downloads, and the changes waiting to be sent when you've worked offline on the right.

Parts you don't use can be switched off in **Settings → Features**: they then don't show anywhere.

### The left bar's two styles

**Bar with names**: the apps on a bar at the far left, each with its name under it (turn **Names under the
buttons** off for icons only, or on **Larger buttons**). Anything you rarely use can go under **More** (the
grid button): switch it off under **What's on the bar** in Settings, or right-click it and choose **Move
under More**. More opens the apps and shortcuts put there; the pin on one puts it back on the bar. With
everything on the bar there's no More button.

**Dock under the sidebar**: there's no bar at the far left. The server you're in sits at the top of the
sidebar with its name and address, in place of the sidebar's own header; click it to switch to another
server (or to a Microsoft 365 account shown as a hub of its own), to open the server's settings, to add one,
or for what the header's menu had (Chat settings, Talk in the browser, a new category, signing out). The
header's buttons sit beside it: Chat's **+** for a new conversation, and each app's settings. The apps are a dock at the bottom
of the sidebar, in your order: the first ones that fit at the sidebar's width are in the dock and the rest
go under **More** (**⋯**), so a wider sidebar fits more. **What's in the dock** in Settings shows the order
with a line where the dock ends at the sidebar's width now. With the sidebar hidden, the server's switcher
and the dock move into the top bar, next to the sidebar button. The names under the buttons, larger buttons
and the simple bar for one server are for the bar only.

In both, right-click a button to **Move under More** (or back to the bar or the dock), **Move up** and
**Move down** (left and right in the dock), or **Customise…**, which opens these settings. From the keyboard,
⌥↑ ⌥↓ (Alt+↑ Alt+↓) moves a button on the bar, and ⌥← ⌥→ (Alt+← Alt+→) in the dock.

**Shortcuts in the left bar**: a mail folder, a list in Files, a file, a whiteboard, a note, a conversation
or a web link can have a button of its own. Choose **Add to the left bar** in its menu, or right-click the
left bar and choose **Add a link…**. A page of your Nextcloud (a Deck board, a table, a form) opens inside
Hubbub.

**The menu bar icon** (the tray icon on Windows and Linux) shows how long until your next meeting, with
Join, the rest of today, what's unread and your status. It's on by default on macOS; turn it on elsewhere in
**Settings → Desktop**.
