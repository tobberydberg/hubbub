# Calls and meetings

![A call with the People panel open](screenshots/call-dark.png)

## Before you start

Calls inside Hubbub need Talk's **High-Performance Backend** on your server (a signaling server with a media
server). Without it, and for end-to-end encrypted calls and calls in conversations on other servers, the
call opens in your browser instead, and Hubbub says why. Ask your administrator if you're not sure; see
[For administrators](admin.md#calls).

On macOS, Hubbub asks for the camera and microphone the first time, and for **Screen Recording** the first
time you share your screen.

## Starting and joining

- **Start or join** a call from the conversation's header. The **+** menu's **Start a call** calls one or
  more people right away.
- **Call options** come first: pick your camera, microphone and speaker, see yourself (with blur if you
  like), watch the microphone's level and play a test sound; start muted or with the camera on; and choose
  how the call shows: **in the sidebar**, **in the window** or **in its own window**. **Don't ring anyone**
  starts a silent call. Turn the options off in **Settings → Chat and calls**.
- **Incoming calls** ring within seconds, with **Join** and **Decline**, when the server has the push server
  (notify_push). Without it, a call rings within 15 to 30 seconds while Hubbub's window shows, and within 5
  minutes while it's hidden. Turn ringing off in **Settings → Notifications → What you're notified about**,
  or for one conversation in its Info panel.
- **When Hubbub isn't in front** (hidden, minimised, behind another app or on another desktop), a ringing
  call shows in a small window on top of your other apps, also over an app in full screen, with **Join**
  and **Decline**, until the call is answered or ends. Several calls at once are listed in it, the newest
  first. **Join** brings Hubbub forward with the call. The window opens in the top right corner of the
  screen (below the Reminders window when that is there); drag it elsewhere and it opens there next time.
  It doesn't take the keyboard from the app you're in, and it stays out of your own screen share. With
  Hubbub in front the call shows in Hubbub's window instead. **Settings → Notifications → What you're
  notified about → Incoming calls show → As a notification only** leaves it to the notification.
- Meetings in your calendar have **Join call** in the event, in Today, in the menu bar icon and in the chat
  sidebar shortly before they start. Teams, Zoom, Google Meet and Webex meetings get a button that opens them.

## During a call

- **Microphone and camera**: the arrows next to their buttons switch the microphone, speaker or camera, and
  blur your background (worked out on your own computer). **Push to talk**: while muted, hold
  <kbd>Space</kbd> to talk (Settings → Chat and calls → Audio and video).
- **Share your screen**: the whole screen or a single window, picked with live previews.
- **Raise your hand** and send **reactions**.
- **Grid or speaker view**, or go **full screen** (double-click a shared screen; <kbd>Esc</kbd> leaves it).
  Your own video is the last tile in the grid; **Settings → Chat and calls → Calls → Your own video in the
  grid** puts it first.
- **Your video in a small tile** floats in the bottom right corner of the call (while you share your screen,
  unless Settings says never or always). Drag it to another corner, or pick the corner in Settings.
- **Pin to the stage**: right-click a person, a shared screen or the whiteboard (its tile, or what's on the
  stage) and choose **Pin to the stage** to keep it large instead of following whoever speaks; only you see
  it so. A **Pinned** tag on the stage, or **Unpin** in the same menu, lets go; so does the grid button.
  **Full screen** in the menu pins it and fills the screen with the call. When several people share their
  screens at once, the newest is on the stage and the others are tiles among the people, each of which you
  can pin (or click **Show large**). Moderators also find **Mute** in that menu.
- **Where the people go** while a screen, a whiteboard or the speaker is shown large: the people button in
  the top bar puts them **below the screen**, **beside the screen** (a column on the right, so the screen
  keeps its full height), **only who's speaking** in a small box, or **hidden** for the largest view, with a
  line saying who's speaking. The small box shows whoever talks, and waits a moment before it turns to
  someone else, so a short "mm" doesn't move it. Drag it to any corner. Hubbub remembers your choice for
  the next calls.
- **While you're elsewhere in Hubbub** (in Mail, the calendar, another conversation), the call stays at hand
  at the bottom of the sidebar: compactly, with the conversation, the time, mute, camera, hang up and **Back
  to call**. Right-click mute or the camera for the microphone, speaker or camera to use. **Settings → Chat and
  calls → Calls → During a call** chooses: **Call controls** in the sidebar, **on the left bar** (a small
  card in a green frame just above your servers; point at it for the conversation's name), or off; and **In
  the sidebar**, **Compact** or **Full** (also the people, sharing and adding people). With the dock under
  the sidebar there's no left bar, so they show in the sidebar.
- **Pop the call out** into its own window and keep chatting in the main one. Closing that window puts the
  call back in the sidebar; it doesn't hang up.
- **The mini call window**: whenever you're in a call and neither Hubbub's window nor the popped-out call has
  the focus (you're working in another app, also when the call is still partly on screen behind it or on
  another screen), a small window floats on top with whoever is talking and the main buttons: mute, camera,
  stop sharing, raise your hand, back to the call and leave. Its **×** (always in the top right corner, faint
  until you point at the window) hides it without leaving the call; it shows again the next time you leave
  Hubbub after coming back to the main window or the popped-out call for a moment. **Settings → Chat and
  calls → Calls → Mini call window** switches it off.
- **The side panel** shows who is in the call (raised hands first) and the conversation's chat.
- **The People panel** also lists who was invited but isn't there yet, with their answers, so you can ring
  them. Add people to a running call, or ring members who aren't in it.
- **The info button** at the top copies the meeting's link, or all its details (what, when, the link and how
  to dial in) to paste into a mail.
- **Whiteboard**: puts one of the conversation's whiteboards on the stage, or a new one, for everyone in the
  call who uses Hubbub to draw on together. Anyone can take it off the stage again.
- **Recording** (moderators, with a recording server on Nextcloud) and **live captions** (with Nextcloud's
  live transcription), when your server has them. When a recording is ready, Hubbub tells you and offers to
  share it in the chat.
- **Moderators** can mute someone (right-click their tile or their name in the People panel, then
  **Mute**). Others can ask to become a moderator from the People panel.

If your network drops for a moment, the call reconnects by itself. If you unplug your microphone or
camera, the call goes on with another one when there is one, and says so.

## The Calls list

**Calls**, in the sidebar of **Activity** on the left bar, lists the calls you made, took and missed, by day,
with who, when and how long. Call back from there, or open the conversation. It counts the calls you missed
since you last looked, and so does Activity's button.

## The meeting hub

Every meeting can have a page of its own: **Open meeting hub** in the event, or in Today. It shows:

- the title, time, calendar, organizer, how long until it starts, with **Edit** and **Join call**;
- **meeting notes**, kept in Nextcloud Notes (category Meetings, from the template "Meeting notes": Agenda,
  Notes, Action items), saved as you type and found again for each occurrence of a repeating meeting. With
  Text on your server, everyone invited can write in them together, live (Settings → Calendar → Meetings →
  "Let everyone invited edit the notes");
- the **mail** about the meeting, the meeting's **chat** with a box to write in, its **files**, and the
  **people** invited with their answers;
- after the meeting: who joined the call, your open action items, and **Share the notes** in the meeting's
  chat or by mail to everyone invited.

Turn on **Settings → Calendar → Meetings → Create meeting notes automatically** to have notes made for every
meeting.

## Meeting passwords and guests

A new event with a Talk conversation, and a meeting scheduled from a conversation, can have a **password for
guests**: typed, or made up with **Generate**. With a password, guests without an account join by the link.

Moderators can change, remove or add the password later, from the event's details, the meeting hub, the
conversation's Info panel and the call's meeting details. Hubbub keeps the passwords it sets, encrypted with
your system's keychain, so you can see them again. "Include the password in the invitation" puts it in the
invitation people get.
