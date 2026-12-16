# Contacts

Contacts shows your Nextcloud address books and the people on your server, grouped A to Z, with search and
your contact groups.

- **All contacts** lists everyone together: the people on your server, the contacts in your address
  books, and those in Nextcloud's **Recently contacted** that are neither (marked with a small clock).
  Someone who is in more than one shows once.
- The sidebar keeps each part apart: the people on your server, each address book, **Recently contacted**
  and your groups. Groups made in Apple Contacts (on a Mac or an iPhone syncing with Nextcloud) are groups
  here too, with their members; they're shown, not changed.
- Every card in your address books is listed. One without a name shows by its nickname, company, email
  address or phone number. A card Hubbub can't read at all is never left out silently: the list says how
  many cards in which address book couldn't be read, so you can look at them in Nextcloud Contacts.
- Search finds people by name, email, company, and phone number however it's written (`070 111 22`
  finds `+46 70 111 22 33`).
- **Message**, **call**, **email** or **invite** someone to a meeting from their card.
- **Mail rules for** someone: their card lists the [mail rules](mail.md#rules) that name one of their
  addresses as the sender. **Edit** opens the rule in **Settings → Mail → Invitations and rules → Rules**;
  **Remove** takes them out of it. When they're the only sender in a rule, it would act on other mail
  without them, so Hubbub asks to delete the rule instead.
- **Add, edit and delete** contacts. Hubbub keeps everything in a card it doesn't show (pictures and other
  fields), and a contact changed elsewhere meanwhile is shown as it is now instead of being overwritten.
- **VIPs**: the crown on a contact (or a profile card) marks a VIP. It's kept as the group "VIP" in your
  Nextcloud address book, so it's the same on your other devices.
- Drop a mail's sender on Contacts to start a new contact.

## Suggested from mail

Turn on **Settings → Mail → Invitations and rules → Suggested contacts from mail**, and **Contacts → Suggested
from mail** lists people who send you mail and aren't in your contacts yet, the most mails first. Add one with
the name and address filled in, or say no to them. Only who sent each mail is read, from your inbox of the
last six months, on this computer. You can also add senders from here to a [mail rule](mail.md#rules).

## Microsoft contacts

A Microsoft 365 or Outlook.com account's contacts show as **Microsoft contacts**, and in All contacts. They
can be added, changed and deleted. See [Accounts](accounts.md#microsoft-365-and-outlookcom).

## Company directory

With a Microsoft 365 work or school account and its **Company directory** turned on (see
[Accounts](accounts.md#company-directory)), the sidebar's Microsoft section has your organization's
directory, for example **Contoso directory**. It lists everyone in the organization by name: the first
people at once and more as you scroll, so a large organization is never read all at once. Type in the
search box to find someone by their name or address.

Click someone to see what the directory tells of them, with their picture (or the initials of their name).
From there you can **email** them, invite them to a **meeting**, and **message** or **call** them when they
are on your Nextcloud server too (found by their email address). The directory is read-only: to keep
someone, add them as a contact of your own.

!!! note "What the directory shows"
    The permission Hubbub uses (`User.ReadBasic.All`) gives names, email addresses and pictures only. Job
    title, department, office and phone numbers show for the people you work with, which Microsoft tells
    Hubbub with `People.Read`. For others they aren't shown: Hubbub doesn't ask for the broader permissions
    that would read them.

When you write mail, invite people to an event or use **Find a time**, the directory adds suggestions after
your own contacts: first the people you work with, then everyone else who matches, each address once.

## Offline

Contacts need the connection: they aren't kept on this computer.
