# Deck

Deck shows your kanban boards from Nextcloud Deck: lists of cards you move along as work gets done. They're
the same boards as in Deck on the web and in the Deck app on your phone. Deck shows in the left bar when your
server has the Deck app; turn it off in **Settings → Features** if you don't use it.

## Boards

The sidebar has **All boards** (your boards as tiles, in their colours) and each of your boards. A board shared
with you or by you is marked with the people icon.

- **New board** at the top of the sidebar, or the last tile in **All boards**.
- A board's menu (right-click it, or the **…** beside it) renames it, gives it another colour, edits its
  tags, archives or deletes it. Deleting asks first; Deck keeps a deleted board for a while, to bring back
  in Nextcloud.
- **Archived boards** at the bottom of the sidebar shows the boards you archived; bring one back from its
  menu.
- **Show in Calendar and Tasks** in a board's menu leaves that one board out of Calendar and Tasks, or
  brings it back (see [Calendar and Tasks](#calendar-and-tasks)).
- **Share** in the menu (or in the board's heading) shows whom the board is shared with; see
  [Sharing a board](#sharing-a-board).

## A board

A board shows its lists side by side, each with its cards. A card shows its tags, its due date (in red when
it's overdue), whether it has a description, how many comments and attachments it has, and who it's
assigned to.

- **Add card** at the bottom of a list: type its title and press <kbd>Enter</kbd>. The field stays, to add
  the next one.
- **Add list** after the last list. A list's **…** renames or deletes it (deleting asks first, and its cards
  go with it).
- **Drag a card** to another place in its list, or to another list. A line shows where it goes.
- **Move a list**: drag it by its heading to another place, or use **Move left** and **Move right** in its
  **…**. From the keyboard, <kbd>Tab</kbd> to the handle beside the list's name and press <kbd>←</kbd> or
  <kbd>→</kbd>; a screen reader hears where it went ("Moved the list Doing to place 1 of 3").
- **Archived cards** in the board's heading shows the archived cards too, under the others in their lists.
- **Open in Nextcloud** opens the board in Deck on the web, for what Hubbub leaves to Deck (see
  [Not in Hubbub yet](#not-in-hubbub-yet)).

Moving lists, the "done" list and the board's tags are for those who may manage the board.

### From the keyboard

<kbd>Tab</kbd> reaches the cards once; then:

| Key | Does |
| --- | --- |
| <kbd>↑</kbd> <kbd>↓</kbd> | The card above or below |
| <kbd>←</kbd> <kbd>→</kbd> | The card at the same height in the list beside |
| <kbd>Enter</kbd> or <kbd>Space</kbd> | Open the card's details |
| <kbd>Alt</kbd> + an arrow | Move the card up or down in its list, or to the list beside, as dragging does |

A screen reader hears where the card went ("Moved to In progress, place 3").

A list's handle (beside its name, for those who may manage the board) is a <kbd>Tab</kbd> stop of its own:
<kbd>←</kbd> and <kbd>→</kbd> move the list.

### The "done" list

**Done list** in a list's **…** makes it the board's "done" list (or no longer): Deck marks the cards in it
done, and a card moved into it is marked done, and one moved out of it is no longer done, as in Deck. A board
has one "done" list at most; choosing another moves it there. The option shows when the server's Deck has
"done" lists (Deck 1.19 has).

### Tags

**Tags…** in a board's menu, or **Edit tags** under a card's tags, lists the board's tags:

- rename one where its name is written (saved when you leave the field, or press <kbd>Enter</kbd>);
- click its colour for another of Deck's colours, or any colour;
- delete it with the bin. Hubbub asks first, and says how many cards have it: it comes off them;
- type a name at the bottom, pick its colour, and **Add tag** for a new one.

Two tags on a board can't have the same name. A change shows at once on every card with the tag.

## A card

Click a card for its details beside the board:

- its **title**, and the box to mark it **done**;
- the **list** it's in (choosing another moves it there, last);
- the **due date** and time;
- **Tags**: click one of the board's tags to put it on the card, or take it off (**Edit tags** beside them,
  if you may manage the board, opens the board's tags);
- **Assigned to**: click someone on the board to assign the card to them, or no longer;
- the **description**, in Markdown, formatted as you write as in Notes. It's saved a moment after you stop
  writing, and when you leave it;
- **Attachments** (see [Attachments](#attachments));
- **Comments**: write one and press the send button (or <kbd>⌘</kbd>/<kbd>Ctrl</kbd>+<kbd>Enter</kbd>);
  delete your own with the bin beside it.

At the bottom: **Archive** (or **Bring back**), **Delete** (asks first), and open the card in Nextcloud.

Deck can't tell Hubbub that a card changed since Hubbub read it, so Hubbub changes only what you changed, on
the card as it is on the server. If someone changed the same thing meanwhile (the title you renamed, say),
nothing is overwritten: Hubbub says so and shows the card as it is now.

### Attachments

A card's attachments show in its details, newest first, each with a picture (or the kind of file), its size,
who attached it and when.

- **Click one** to open it as Files does: a picture in Hubbub's viewer, a document in the server's office
  app, or in this computer's own app for the kinds you chose in **Settings → Files → Opening files**.
- Its **…** opens it the other way (**Open in** *the app*, or **Open in Hubbub**), **Download**s it to your
  Downloads folder, or **Take off the card**. Taking a file off the card asks first; the file stays in your
  Files, it's only no longer shared with the card.
- **Upload** adds files from this computer, or drop them onto the attachments. Deck keeps them in the
  **Deck** folder of your Files, shared with the card, as Deck on the web does.
- **From Files** picks files from your Nextcloud files, or drag a file there from Hubbub's Files. They stay
  where they are, shared with the card.

A file bigger than 1 GB, or bigger than your server takes in one upload, can't be uploaded from the card:
Hubbub says so. Put it in Files first (Files uploads big files in parts), then attach it **From Files**.

Cards from older versions of Deck can have attachments Deck keeps itself, not in anyone's Files (they say
"kept by Deck"): these are downloaded, to open from the downloads list.

Adding and taking off attachments needs permission to change cards on the board; whoever attached a file
can take their own off too.

## Sharing a board

**Share** in a board's heading or menu shows whom the board is shared with: its owner, then people, groups
and teams (where the server has teams), and what each may do.

If you may manage the board:

- type in **Add people, groups or teams…** and pick one from the list, the same search as sharing a file;
  they can see the board at first, as when sharing in Deck on the web;
- tick what each may do: **Can edit** (change cards and lists), **Can share** (share the board on),
  **Can manage** (change the board itself: its name, lists, tags and whom it's shared with);
- the bin stops sharing with them. Hubbub asks first; a person you stop sharing with is no longer assigned
  to the board's cards.

Others see whom the board is shared with and what they may do, without changing it.

## Calendar and Tasks

Deck shows each board as a task list of its cards in Nextcloud's Calendar and Tasks, and on your phone if it
syncs your calendars. In Hubbub they show in **Tasks** (as a list called "Deck: *board*") and, when tasks
with a due date show in the calendar, in **Calendar**. Deck's own lists show there as "List : *name*", with
their cards under them.

These lists are read-only: change a card in Deck. Ticking a card off in Tasks works, though: Hubbub marks it
done in Deck. A card's details in Tasks say which board it's on, with **Open the card**, and a card clicked
in the calendar opens in Deck.

**Settings → Calendar → View and tasks → Show Deck boards in Calendar and Tasks** turns this on or off for all
your boards. It's Deck's own setting, the same as **Show boards in calendar/tasks** in Deck's settings on the
web, so it counts for your phone too. One board can be left out on its own, from its menu in Hubbub's Deck
sidebar.

## Offline

The boards you opened are kept on this computer. New cards, changes to a card (title, description, due
date, done, archived), moving and deleting cards made offline show at once and are sent when you're back;
a change that clashes with one made elsewhere meanwhile isn't made, and is listed with the changes that
couldn't be sent. Boards, lists, tags, assigning people, comments, attachments and sharing need the
connection. See [Working offline](offline.md).

## Not in Hubbub yet

Card colours and start dates, a board's other settings (such as its notifications), and Deck's **Upcoming
cards** view are in Deck on the web: **Open in Nextcloud** takes you there.
