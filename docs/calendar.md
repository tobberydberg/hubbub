# Calendar

![The calendar week with a meeting open](screenshots/calendar-dark.png)

Calendar shows your Nextcloud calendars, with the same calendars, colours and sharing as Nextcloud
Calendar, by **day**, **week**, **month** or as an **agenda** for the next two weeks. Changes made elsewhere
show up within half a minute (at once with live updates on the server).

## Moving around

Use **Today** and the arrows at the top, or the small month in the sidebar. Click a day's heading to see
that day. With the keyboard:

| Key | Does |
| --- | --- |
| <kbd>T</kbd> | Go to today |
| <kbd>J</kbd> or <kbd>→</kbd> / <kbd>K</kbd> or <kbd>←</kbd> | Next / previous day, week or month |
| <kbd>D</kbd>, <kbd>W</kbd>, <kbd>M</kbd>, <kbd>A</kbd> | Day, week, month, agenda |
| <kbd>C</kbd> | New event |
| <kbd>?</kbd> | All the keys |

In the sidebar you can hide calendars, change a calendar's colour (it changes in Nextcloud too), import and
export `.ics` files, and see the invitations you haven't answered. Click a group's heading (**My calendars**,
**Shared with me**, **Microsoft**, **Other calendars**, …) to fold it away; the events of its calendars still
show. Under **Shared with me** the calendars are grouped by the person who shared them, people A to Z and
each one's calendars A to Z. Each person's name folds on its own, and a folded name says how many calendars it
holds. A calendar shared from another Nextcloud server is under **Another server**. A lock beside a shared
calendar means you may only view it. Hubbub remembers what you folded, for each server. Week numbers, weekends in the week view and tasks with a due date can be shown (Settings → Calendar →
View and tasks).

## Events

- **New event**, click a free time in the day or week view, press <kbd>C</kbd>, or drop a mail, a message, a
  file or a person on a time.
- The form, top to bottom: the title; when, on one line (start date and time, end time and date), with
  **All day** at its end; three small buttons for how it **repeats**, the **calendar** (with its colour)
  and the **reminder**, each with its menu. **Custom…** in the repeat menu shows the full rule below: every
  few days, weeks, months or years, on chosen days, ending never, after a number of times or on a date.
- Then one row with the **place**, the **Talk** switch and **Guest password** (in a narrow window they wrap
  under the place). **Talk** makes the meeting's conversation; it's on to start with when your server has
  Talk (**Settings → Calendar → Meetings → Add a Talk conversation to new events**), and you can switch it off
  per event. With a place, the conversation's link goes into the description. **Guest password** shows a
  [password](calls.md#meeting-passwords-and-guests), made up for you, which × takes away again; where your
  server asks for one it's always there.
- **Book a room**, right under that row when your server has rooms (set up by an administrator with
  Nextcloud's Calendar Resource Management), lists the rooms by office, with each office's address and each
  room's size, number, floor and equipment. Narrow them down by size, by what they have (video, screen,
  projector, whiteboard, phone, wheelchair access) or by name. Rooms busy at that time are marked
  **Busy**. The room is invited like a person, and Nextcloud accepts or declines for it, so it can't be
  double-booked.
- **Invite** people of your server or anyone by email address (or drop a person on the field); Nextcloud
  sends the invitations, updates and cancellations. **Find a time** shows when everyone is busy, with a
  button for the next time all are free. Then the description and files, and with people invited whether
  they may forward it or propose a new time.
- **When shared** says what people you share the calendar with see of the event: **Show all**; **Busy
  only**, where people who may only view the calendar (and its public link) see the time as busy, with no
  title, place or notes, while people who may edit it see everything (that's Nextcloud's rule); or
  **Hidden**, where they don't see it at all, though people booking a meeting with you still see the time
  as busy. You always see your own events in full. Such events have a small lock in the calendar. In a
  Microsoft 365 calendar the choice is Outlook's **Private**.
- **Addresses from OpenStreetMap**: turn on **Settings → Calendar → Places → Look up addresses with
  OpenStreetMap**, then type an address in the place and press <kbd>Enter</kbd> (or the search button in the
  field). Pick one of the addresses found: the place gets the address, and the event keeps where it is on the
  map. Hubbub searches only when you ask (never as you type), and what you typed in the place is all that's
  sent, to openstreetmap.org. Typing in the place again forgets the position.
- **Open in map**, in an event's panel and its right-click menu, shows its place on a map in your browser:
  OpenStreetMap unless you choose Google Maps or Apple Maps in **Settings → Calendar → Places**.
- **Attach files** from your computer or your Nextcloud; people invited get a view-only link.
- **Save** closes the form at once: the event shows in the calendar straight away, striped with a small
  spinner, while Hubbub shares the files, makes the Talk conversation, saves it and sends the invitations
  (which can take a while); the button top right says **Saving 1 event** meanwhile. When it's done a
  message says so, with **Open**. If it couldn't be saved it stays with a red edge and **Retry** and
  **Edit**: Edit opens the form again with everything as you typed it. A change to an event shows its
  new values the same way while it's saved. A Talk conversation is offered for events in your Nextcloud
  calendars (a Microsoft 365 calendar has Teams).
- **Delete** takes the event away at once, with **Undo** for a few seconds before it's really deleted;
  if deleting fails it comes back and a message says why (with the server's own reason). Offline, saves
  and deletes wait with your other changes. Any event in a calendar you can change can be deleted.
- **Remove from calendar** is Delete for a meeting someone else organizes (an invitation, or one you
  added from a mail): it goes from your calendar, this occurrence or all of them, and can't be edited. Where
  it's so, the question says the organizer is told you declined: Nextcloud tells them itself when you're
  among the invited people at an address your Nextcloud account has; in a Microsoft 365 calendar Hubbub
  declines it first (removing alone tells the organizer nothing there), unless the organizer asked for no
  answers. Untick **Tell (the organizer) you declined** to remove it without telling them.
- **Nextcloud's trash bin**: a deleted event stays in Nextcloud's calendar trash bin for a while (restore
  it in Nextcloud Calendar). Nextcloud refuses to delete an event while an older deleted copy of the same
  name is in the trash bin; Hubbub then deletes that copy for good, when it's certainly the same event
  from the same calendar of yours, and deletes the event. **Settings → Calendar → Deleted events → Delete
  for good** takes events you delete in Hubbub out of the trash bin straight away; they can't be restored
  then.
- **Drag an event** to another time or day (in the day, week and month views); a click that doesn't move
  still opens it. Hovering shows grips on its top and bottom edges: drag one to change when it starts or
  ends. In the month view and the all-day row, drag the end of an all-day or multi-day event to make it
  longer or shorter. Times snap to quarter hours, the new time shows beside the pointer, and **Esc** puts
  it back. Dropping a **repeating** event asks whether to move **this one** (it becomes a changed
  occurrence) or **all of them** (the whole series moves as much, also to another weekday; occurrences
  left out or changed on their own move along); **Cancel** puts it back. That's for Nextcloud and
  Microsoft 365 calendars alike. Meetings someone else organizes and events in read-only calendars can't
  be dragged: the pointer says why.
- **Right-click** an event to answer it, edit it, move it to another calendar, cut, copy or duplicate it,
  email or message the people invited, copy its details, forward the invitation, open it in Nextcloud
  Calendar, or delete it (one occurrence or the whole series; **Remove from calendar** for someone else's
  meeting). Right-click a free time to paste.

An event you change keeps its own time zone, so a series keeps its hour through summer time wherever you
are.

## Invitations

Answer with **Yes**, **Maybe** or **No** in the event, the sidebar, Today or the mail it came in; the
organizer is told. A repeating invitation can be answered for every occurrence or just one. Unanswered
invitations are counted on the Calendar button.

When the organizer moves a meeting to another time, it waits for your answer again: you may not be free
then. Hubbub notices this also when the organizer's calendar app passed your old answer on with the new
time (as Nextcloud Calendar does), and sets it to unanswered without telling the organizer anything. When
you move a meeting you organize, the people invited are asked to answer again.

**Invitations from mail**: Hubbub can add meeting invitations that arrive by mail (from Teams, Outlook, Google
and others) to your calendar, and follow their updates and cancellations, while the mails stay unread. Turn it
on in **Settings → Mail → Invitations and rules**, and choose which folders it looks in. An update or
cancellation changes your calendar by itself only when it really comes from the meeting's organizer; otherwise
the mail says so and offers **Apply to calendar**.

## Calendars from elsewhere

Add a calendar link (Google's secret address, an iCloud public calendar, an Outlook published calendar), an
iCloud account or another CalDAV server from the calendar's sidebar or **Settings → Calendar → Calendars →
Calendars from elsewhere**. Hubbub reads them on your computer, so private calendars never go through
Nextcloud. They're read-only. Optionally, the busy times from such a calendar are copied into a Nextcloud
calendar of your choice (see below).

Meetings in a calendar from elsewhere don't start [focus time](notifications.md#which-calendars-start-focus-time)
unless you turn on **Focus time in its meetings** in its settings; neither do subscriptions. Your own
Nextcloud calendars and Microsoft calendars do, unless you turn it off in theirs.

A Microsoft 365 account's calendars show here too (see [Accounts](accounts.md#microsoft-365-and-outlookcom)).

## Busy time in Nextcloud

Colleagues booking a meeting with you see only your Nextcloud calendars. To have them see the time you're
busy in a private calendar or a Microsoft 365 calendar too, turn on **Block the time in Nextcloud**:

- for a calendar from elsewhere, in its settings (the gear next to it under **Other calendars**);
- for a Microsoft calendar, in its settings (the gear next to it under **Microsoft** in the sidebar).

Choose the Nextcloud calendar the busy time goes into, and what the copies are called (**Shown as**, "Busy"
unless you change it). From today and 60 days ahead, each event becomes an event in that Nextcloud calendar
with only its time and that title: no names, places, notes or people invited, so nobody is sent anything,
and a private event is copied like any other. The copies follow the calendar: moved, added or deleted
events move, come or go with it whenever Hubbub checks the calendar. All-day events are copied only if you
tick **All-day events too**.

What doesn't block anything: events marked as free, cancelled events and invitations you declined. In a
Microsoft calendar also events shown as **Working elsewhere**; **Tentative** and **Away** do block time, as
they do in Outlook. Busy copies Hubbub itself makes are never copied back.

In Hubbub you see the event itself, not its copy, while the calendar it comes from shows with the same
server (a Microsoft account shown as its own hub doesn't). The settings say how many busy times are in
Nextcloud, and the sidebar says when something went wrong. Turned off, the copies are removed from
Nextcloud again; so they are when you remove a calendar from elsewhere, sign out of the Microsoft account,
move it to another server or turn its calendars off, or when the Microsoft calendar is deleted (or no longer
shared with you). While Hubbub may not change your calendar (see below), the copying is paused.

## Busy time in Microsoft 365

The other way round: colleagues booking a meeting in Outlook or Teams see only your Microsoft 365 calendar.
To have them see the time you're busy in Nextcloud or in a calendar from elsewhere, open a Microsoft
calendar's settings (the gear next to it under **Microsoft** in the sidebar) and turn on **Block the time in
Microsoft 365**. Choose the calendars to copy from: your own Nextcloud calendars and your calendars from
elsewhere. Calendars others share with you, subscriptions and your contacts' birthdays aren't your busy
time and aren't offered.

From today and 60 days ahead, each event becomes an event in the Microsoft calendar with only its time and
the title you chose: shown as busy, private, without a reminder and without anyone invited, so Microsoft
sends nobody anything. They follow your calendars like the copies in Nextcloud do, and the same events
don't block anything: free, cancelled and declined ones, and all-day events unless you tick **All-day events
too**. A meeting that's in the Microsoft calendar already (you were invited there too) isn't copied again.

Busy copies Hubbub makes are never copied on, either way: with busy time copied from a Microsoft calendar
into Nextcloud and back into the same Microsoft calendar, each event is copied once. Turned off, the copies
are removed from the Microsoft calendar again, and so they are when you sign out of the Microsoft account,
move it to another server or turn its calendars off. The copying is paused while Hubbub may not change your
calendar (see below), and when the Microsoft calendar is one Hubbub can't change.

## What Hubbub may change

**Settings → Calendar → Calendars → What Hubbub may do** sets, per server, whether Hubbub may **view and
change** your calendars (the default), **view and answer invitations**, only **view**, or not show the
calendar at all.

## Offline

Your calendars are kept from a month back to three months ahead, and what you change offline is sent when
you're back. See [Working offline](offline.md).
