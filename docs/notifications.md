# Notifications and focus

## Desktop notifications

Hubbub shows desktop notifications and puts a badge on the Dock or taskbar icon. **Settings → Notifications →
General → Desktop notifications** turns them all on or off, **Notification sound** their sound, and **Send
test** checks that your system lets Hubbub notify you (and opens your system's notification settings when it
doesn't).

### What you're notified about

**Settings → Notifications → What you're notified about** turns each kind on or off:

| Kind | What it tells you | At first |
| --- | --- | --- |
| **Messages** | Direct messages, mentions, threads you follow, conversations set to notify for every message | On |
| **Incoming calls** | Rings and shows a notification when a call starts (not on Do not disturb) | On |
| **New mail** | Messages arriving in your inbox, also of a Microsoft 365 account; per mail account, all of it, only VIPs and replies to you, or none (see below) | On |
| **Event reminders** | The reminders of your events (see [Event reminders](#event-reminders)) | On |
| **New invitations** | Invitations from mail, when Hubbub adds them to your calendar | On |
| **Message reminders** | A "Remind me" you set on a message is due | On |
| **Call recordings** | A recording of a call is ready to share | On |
| **Deck** | Cards assigned to you, due, or commented on | Off |
| **Shared with you** | Files and folders others share with you | Off |
| **Mentions in comments and Text** | Someone mentions you in a file's comments or a Text document | Off |
| **Other Nextcloud notifications** | Everything else Nextcloud tells you about, such as app updates | Off |

The last four are Nextcloud's own notifications, which are in the bell's list either way; clicking one
opens what it's about and dismisses it there. Each conversation's own level, focus time and your VIPs still
decide on top of these switches.

Every notification says what it is: "Event reminder", "New mail", "Message", "Mention", "Incoming call",
"Invitation", "Reminder", "Call recording", "Deck", "Shared with you", … On macOS that's the line under the
title; on Windows and Linux it comes before the title ("New mail · Anna Berg"). Several new mails at once
are summed up in one notification ("4 new messages", from whom).

Under **New mail**, each mail account (Nextcloud Mail, your mail server, a Microsoft account, and the other
accounts in Mail) has its own choice of what notifies you:

- **All new mail in the inbox** (as before, and at first);
- **Only VIPs and replies to me**: mail from your VIPs (see [Focus time](#focus-time)), and answers to a
  message that have your address in To;
- **None**.

A [muted conversation](mail.md#muting-a-conversation) never notifies you. The unread counts in Mail stay as
they are either way. Turning **New mail** off turns it off for every
account; your choices are kept for when it's on again. Only the inbox is watched for new mail.

A notification of one new mail has buttons: **Mark read**, **Archive** and **Reply** (which opens Hubbub's
composer with the reply to it), so you can deal with it without opening Hubbub. Clicking the notification
itself opens the mail. On macOS the buttons are under **Options** when notifications for Hubbub are shown as
alerts (System Settings → Notifications → Hubbub); some Linux desktops don't show buttons on notifications at
all, and then there are none.

A ringing call also shows in a small window on top of your other apps while Hubbub isn't in front, with
**Join** and **Decline**, until it's answered or ends (see [Calls](calls.md#starting-and-joining)). **Settings
→ Notifications → What you're notified about → Incoming calls show** chooses **In a window over other apps**
(the default) or **As a notification only**.

Per conversation, the conversation's **Info** panel sets what notifies you (every message, mentions only, or
nothing). There you can also mark a conversation:

- **Important**: notifies you even on Do not disturb;
- **Sensitive**: notifications don't show the message text;
- without ringing for calls.

Notifications follow Mattermost's habits: group messages notify like direct messages, and a reply in a
thread you started or replied in notifies you. Unfollow a thread to stop that.

## Event reminders

When a reminder of one of your events is due, Hubbub tells you with a notification and puts it in the
**Reminders** window: a small window that floats over your other apps, also when Hubbub's window is hidden,
like Outlook's reminders and macOS Calendar's alerts. It stays until you handle each reminder:

- **Snooze**: 5, 10 or 15 minutes, an hour, or **Until it starts**. A snoozed reminder comes back.
- **Dismiss**: it's done, and never comes back, also after a restart. **Dismiss all** clears the window.
- **Open**: the event in Hubbub's calendar.
- **Join**: for an event with a Talk call, or a Teams, Zoom, Google Meet or Webex meeting.

Each reminder says when the event is ("In 5 minutes", "Now", "Started 3 minutes ago"), its time and where it
is. Drag the window by its top bar to put it elsewhere; it opens there next time.

Reminders come from your events' own reminders, in your Nextcloud calendars and your Microsoft 365
calendars, on time to the minute, and from Nextcloud's reminder notifications. The same reminder from both
shows once. Dismissing a reminder in Hubbub also dismisses Nextcloud's notification about it, in the
browser and on your phone; dismissing that notification elsewhere (or in Hubbub's bell) dismisses the
reminder in Hubbub. A reminder that came while Hubbub wasn't running shows when it starts, until the event
is over.

Calendars that others have shared with you don't remind you: they only show in the calendar, and their
events don't count in Today, Follow up, the meeting strip, the menu bar or your busy status. Nextcloud's own
reminders for them aren't shown either. To have them remind you too, turn on **Settings → Calendar →
Meetings → Reminders from calendars shared with you**.

The notification has **Snooze 5 minutes** and **Dismiss** buttons where your system shows them, and
clicking it brings the Reminders window forward.

**Settings → Notifications → What you're notified about → Event reminders stay** chooses:

- **Until dismissed** (the default): in the Reminders window, as above;
- **As a notification only**: a notification, which goes away as your system's notifications do. Clicking it
  opens the event.

!!! note "Notifications that stay on screen on macOS"
    A notification itself stays on screen only if your Mac shows Hubbub's notifications as **Alerts**:
    **System Settings → Notifications → Hubbub → Alert style: Alerts**. With **Banners** (the default) they
    slide away after a few seconds into Notification Center, and their **Snooze** and **Dismiss** buttons
    show when you point at one (**Options**). The Reminders window stays either way. That setting counts
    for all of Hubbub's notifications.

!!! note "The Reminders window and screen sharing"
    The Reminders window is kept out of your own screen share, so the people you share your screen with
    don't see what's on your calendar. So is the window of a ringing call.

## Focus time

During a meeting, a call, Do not disturb, or your quiet hours, **focus time** holds back everything except
your **VIPs** and calls (and mentions, if you like). The **Focus** chip in the top bar says it's focus time
and how much is held back, and when it ends one notification sums it up: "While you were focused: 5
messages in 2 conversations and 1 mail".

Click the chip to see what was held back: why it's focus time and since when, then **Chat** (one row per
conversation, with how many messages, who wrote the latest and what it says), **Mail** (sender and subject),
and **Invitations and Nextcloud** (invitations added to your calendar and Nextcloud's notifications, for
the kinds you have turned on). Click a row to open it, as its notification would have; it leaves the list.
**Clear** empties the list and the count. The list is kept only while Hubbub runs, never saved, and holds
the latest 100. The gear next to the chip, or **Focus settings…** at the bottom of the list, opens the
settings.

Set it up in **Settings → Notifications → Focus time**: in meetings, in calls, with Do not disturb, quiet
hours (from 18:00 to 08:00 unless you change them), whether mentions get through, and the summary.

### Which calendars start focus time

**In meetings** counts a meeting going on now that blocks the time: not all-day events, events marked as
free, cancelled ones or invitations you declined. Which calendars it looks in:

- **Your own Nextcloud calendars** and **Microsoft calendars**: yes, unless you turn one off.
- **Calendars shared with you**: only with **Reminders from calendars shared with you** on (Settings →
  Calendar), unless you turn one on or off yourself.
- **Calendars added from elsewhere** (a calendar link such as Google's secret address, iCloud, another
  CalDAV server) and **subscriptions** in Nextcloud Calendar: no, unless you turn one on. A private calendar
  you added to see your evenings doesn't silence your notifications.

Change it under **Calendars that start focus time**, right below **In meetings**: each server's calendars
with a switch each, and what kind of calendar each one is. The same switch, **Focus time in its meetings**,
is in each calendar's own settings (the gear next to it in the calendar's sidebar). With **In meetings**
off, no calendar starts focus time: the switches show, but can't be changed until you turn it on again. A
calendar hidden in the calendar's sidebar doesn't count while it's hidden.

**VIPs**: mark people with the crown on their profile card, in the person view or on their contact. VIPs
get a crown next to their name in the chat and in Mail.

## Your status

The menu under your picture sets **Online, Away, Busy, Do not disturb or Invisible**, and a status message
with an emoji that clears itself when you choose. `/status`, `/away` and `/dnd` in the message box do the
same. Others see you online while Hubbub runs, and away after five minutes without using the computer
(unless you chose a status yourself).

## Out of office

**Out of office** (in the menu under your picture, Settings → Notifications → When you're away, and Today
while one is set) sets everything in one step:

- the days you're away, a short and a longer message, and who to contact instead, as your Nextcloud
  absence;
- if you tick them: a mail auto-reply for those days, Do not disturb with the short message, and the days
  blocked in your calendar.

**End now** takes back everything Hubbub set. People see your absence on your profile card and above the
message box of a direct message with you.
