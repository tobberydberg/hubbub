# Deck

Deck shows your kanban boards from Nextcloud Deck: lists of cards you move along as work gets done. They're
the same boards as in Deck on the web and in the Deck app on your phone. Deck shows in the left bar when your
server has the Deck app; turn it off in **Settings → Features** if you don't use it.

## Boards

The sidebar has **All boards** (your boards as tiles, in their colours) and each of your boards. A board shared
with you or by you is marked with the people icon.

- **New board** at the top of the sidebar, or the last tile in **All boards**.
- A board's menu (right-click it, or the **…** beside it) renames it, gives it another colour, archives or
  deletes it. Deleting asks first; Deck keeps a deleted board for a while, to bring back in Nextcloud.
- **Archived boards** at the bottom of the sidebar shows the boards you archived; bring one back from its
  menu.
- **Show in Calendar and Tasks** in a board's menu leaves that one board out of Calendar and Tasks, or
  brings it back (see [Calendar and Tasks](#calendar-and-tasks)).
- **Share** in the menu opens the board in Deck in Nextcloud, where sharing is done.

## A board

A board shows its lists side by side, each with its cards. A card shows its tags, its due date (in red when
it's overdue), whether it has a description, how many comments and attachments it has, and who it's
assigned to.

- **Add card** at the bottom of a list: type its title and press <kbd>Enter</kbd>. The field stays, to add
  the next one.
- **Add list** after the last list. A list's **…** renames or deletes it (deleting asks first, and its cards
  go with it).
- **Drag a card** to another place in its list, or to another list. A line shows where it goes.
- **Archived cards** in the board's heading shows the archived cards too, under the others in their lists.
- **Open in Nextcloud** opens the board in Deck on the web, for what Hubbub leaves to Deck (sharing,
  attachments, the board's tags and other settings).

If the board has a "done" list (set up in Deck on the web), a card moved into it is marked done, and one moved
out of it is no longer done, as in Deck.

### From the keyboard

<kbd>Tab</kbd> reaches the cards once; then:

| Key | Does |
| --- | --- |
| <kbd>↑</kbd> <kbd>↓</kbd> | The card above or below |
| <kbd>←</kbd> <kbd>→</kbd> | The card at the same height in the list beside |
| <kbd>Enter</kbd> or <kbd>Space</kbd> | Open the card's details |
| <kbd>Alt</kbd> + an arrow | Move the card up or down in its list, or to the list beside, as dragging does |

A screen reader hears where the card went ("Moved to In progress, place 3").

## A card

Click a card for its details beside the board:

- its **title**, and the box to mark it **done**;
- the **list** it's in (choosing another moves it there, last);
- the **due date** and time;
- **Tags**: click one of the board's tags to put it on the card, or take it off;
- **Assigned to**: click someone on the board to assign the card to them, or no longer;
- the **description**, in Markdown, formatted as you write as in Notes. It's saved a moment after you stop
  writing, and when you leave it;
- **Comments**: write one and press the send button (or <kbd>⌘</kbd>/<kbd>Ctrl</kbd>+<kbd>Enter</kbd>);
  delete your own with the bin beside it.

At the bottom: **Archive** (or **Bring back**), **Delete** (asks first), and open the card in Nextcloud.
A card's attachments are in Deck on the web; the card says how many there are, with a link there.

Deck can't tell Hubbub that a card changed since Hubbub read it, so Hubbub changes only what you changed, on
the card as it is on the server. If someone changed the same thing meanwhile (the title you renamed, say),
nothing is overwritten: Hubbub says so and shows the card as it is now.

## Calendar and Tasks

Deck shows each board as a task list of its cards in Nextcloud's Calendar and Tasks, and on your phone if it
syncs your calendars. In Hubbub they show in **Tasks** (as a list called "Deck: *board*") and, when tasks
with a due date show in the calendar, in **Calendar**. Deck's own lists show there as "List : *name*", with
their cards under them.

These lists are read-only: change a card in Deck. Ticking a card off in Tasks works, though: Hubbub marks it
done in Deck. A card's details in Tasks say which board it's on, with **Open the card**, and a card clicked
in the calendar opens in Deck.

**Settings → Calendar → Tasks → Show Deck boards in Calendar and Tasks** turns this on or off for all your boards.
It's Deck's own setting, the same as **Show boards in calendar/tasks** in Deck's settings on the web, so it
counts for your phone too. One board can be left out on its own, from its menu in Hubbub's Deck sidebar.

## Offline

The boards you opened are kept on this computer. New cards, changes to a card (title, description, due
date, done, archived), moving and deleting cards made offline show at once and are sent when you're back;
a change that clashes with one made elsewhere meanwhile isn't made, and is listed with the changes that
couldn't be sent. Boards, lists, tags, assigning people and comments need the connection. See
[Working offline](offline.md).

## Not in Hubbub yet

Sharing a board, attachments, making and editing a board's tags, moving lists, the "done" list setting,
card colours and start dates, and Deck's **Upcoming cards** view are in Deck on the web: **Open in
Nextcloud** takes you there.
