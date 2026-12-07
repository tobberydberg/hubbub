# Swedish glossary

The words Hubbub's Swedish uses for its recurring terms, so that the same thing has the same name everywhere.
To change a term, change it here first, then in `sv/*.json` (search for the old word).

How Hubbub writes Swedish:

- **du**, never ni. Plain and friendly, like the English.
- **Sentence case**: "Nytt meddelande", not "Nytt Meddelande".
- **Swedish words** where a common one exists ("bilaga", not "attachment"; "länk", not "url"). Names of products
  and protocols stay as they are (Nextcloud, Talk, IMAP, OpenPGP, S/MIME, Microsoft 365).
- Terms follow **Nextcloud's Swedish translation** and **macOS/Windows in Swedish**. Where they differ, the choice
  is marked with ⚑.
- Ellipsis is "…", quotes are ”…” only in running text; buttons and menus have none.
- Dates, times and numbers are not translated by hand: they come from `Intl` in the locale of the language
  (`lib/locale.ts`).

## General

| English                    | Swedish               | Note                                                                      |
| -------------------------- | --------------------- | ------------------------------------------------------------------------- |
| Settings                   | Inställningar         |                                                                           |
| Appearance                 | Utseende              |                                                                           |
| Language                   | Språk                 |                                                                           |
| Theme                      | Tema                  |                                                                           |
| Features                   | Funktioner            |                                                                           |
| Advanced                   | Avancerat             |                                                                           |
| About                      | Om                    |                                                                           |
| Account                    | Konto                 |                                                                           |
| Server                     | Server                |                                                                           |
| Sign in / Sign out         | Logga in / Logga ut   |                                                                           |
| Password                   | Lösenord              |                                                                           |
| App password               | Applösenord           | Nextcloud: "Applösenord"                                                  |
| Notification               | Notis                 | ⚑ macOS/iOS say "notiser", Nextcloud "aviseringar", Windows "meddelanden" |
| Search                     | Sök                   |                                                                           |
| Sidebar                    | Sidofält              | macOS                                                                     |
| Left bar (the server rail) | Vänsterfältet         | ⚑ Hubbub's own term                                                       |
| Window                     | Fönster               |                                                                           |
| Today                      | Idag                  | ⚑ "i dag" is the stricter spelling; "idag" is accepted and usual in apps  |
| Tomorrow / Yesterday       | Imorgon / Igår        | ⚑ as "Idag"                                                               |
| Cancel                     | Avbryt                |                                                                           |
| Save                       | Spara                 |                                                                           |
| Delete / Remove            | Ta bort               | Both; "Radera" only where something is gone for good and that matters     |
| Close                      | Stäng                 |                                                                           |
| Undo / Redo                | Ångra / Gör om        |                                                                           |
| Apply                      | Verkställ             | macOS/Windows                                                             |
| Retry / Try again          | Försök igen           |                                                                           |
| Rename                     | Byt namn              |                                                                           |
| Move / Copy                | Flytta / Kopiera      |                                                                           |
| Share                      | Dela                  |                                                                           |
| Link                       | Länk                  |                                                                           |
| Upload / Download          | Ladda upp / Ladda ner | Nextcloud ("ladda ned" is also correct)                                   |
| Folder                     | Mapp                  |                                                                           |
| Favorite                   | Favorit               |                                                                           |
| Archive (verb / noun)      | Arkivera / Arkiv      |                                                                           |
| Offline                    | Offline               | "Utan anslutning" where a sentence reads better                           |
| Status: Online / Away      | Online / Borta        | Nextcloud                                                                 |
| Do not disturb             | Stör ej               | Nextcloud                                                                 |
| Invisible                  | Osynlig               | Nextcloud                                                                 |
| Out of office              | Frånvaro              | Nextcloud says "Frånvarande" for the status                               |
| Focus time                 | Fokustid              |                                                                           |
| Shortcut                   | Genväg                |                                                                           |
| Diagnostics                | Diagnostik            |                                                                           |
| Certificate                | Certifikat            |                                                                           |
| Assistant                  | Assistent             |                                                                           |

## Chat and calls (Talk)

| English                | Swedish                                 | Note                 |
| ---------------------- | --------------------------------------- | -------------------- |
| Chat                   | Chatt                                   |                      |
| Conversation           | Konversation                            | Nextcloud Talk       |
| Message                | Meddelande                              |                      |
| Direct message         | Direktmeddelande                        |                      |
| Thread                 | Tråd                                    |                      |
| Reply                  | Svara (verb) / Svar (noun)              |                      |
| Reaction               | Reaktion                                |                      |
| Mention                | Omnämnande                              | Nextcloud            |
| Unread                 | Oläst                                   |                      |
| Mark as read           | Markera som läst                        |                      |
| Participant / Member   | Deltagare                               |                      |
| Guest                  | Gäst                                    |                      |
| Moderator              | Moderator                               |                      |
| Lobby                  | Lobby                                   | Nextcloud Talk       |
| Poll                   | Omröstning                              | Nextcloud Talk       |
| Call                   | Samtal                                  |                      |
| Start call / Join call | Starta samtal / Gå med i samtal         |                      |
| Leave call             | Lämna samtal                            |                      |
| Mute / Unmute          | Stäng av mikrofonen / Slå på mikrofonen |                      |
| Camera                 | Kamera                                  |                      |
| Share screen           | Dela skärm                              |                      |
| Recording              | Inspelning                              |                      |
| Transcript             | Transkription                           |                      |
| Summary                | Sammanfattning                          |                      |
| Push to talk           | Tryck för att tala                      |                      |
| Link preview           | Förhandsvisning av länk                 |                      |
| Whiteboard             | Whiteboard                              | Nextcloud's app name |

## Mail

| English        | Swedish                   | Note                                      |
| -------------- | ------------------------- | ----------------------------------------- |
| Mail (the app) | E-post                    |                                           |
| Email address  | E-postadress              |                                           |
| Message        | Meddelande                |                                           |
| New message    | Nytt meddelande           |                                           |
| Inbox          | Inkorg                    |                                           |
| Sent           | Skickat                   |                                           |
| Drafts / Draft | Utkast                    |                                           |
| Outbox         | Utkorg                    |                                           |
| Trash          | Papperskorg               |                                           |
| Junk / Spam    | Skräppost                 |                                           |
| Subject        | Ämne                      |                                           |
| To / Cc / Bcc  | Till / Kopia / Dold kopia | ⚑ macOS Mail; Outlook says "Hemlig kopia" |
| Attachment     | Bilaga                    |                                           |
| Reply all      | Svara alla                |                                           |
| Forward        | Vidarebefordra            |                                           |
| Signature      | Signatur                  |                                           |
| Template       | Mall                      |                                           |
| Read receipt   | Läskvitto                 |                                           |
| Rule / Filter  | Regel / Filter            |                                           |
| Send later     | Skicka senare             |                                           |
| Snooze         | Skjut upp                 |                                           |
| Follow up      | Följ upp                  |                                           |
| Signing        | Signering                 |                                           |
| Encryption     | Kryptering                |                                           |
| Key            | Nyckel                    |                                           |
| Passphrase     | Lösenfras                 |                                           |

## Calendar, tasks, notes, contacts, files

| English                     | Swedish                       | Note                          |
| --------------------------- | ----------------------------- | ----------------------------- |
| Calendar                    | Kalender                      |                               |
| Event                       | Händelse                      | Nextcloud and macOS           |
| Meeting                     | Möte                          |                               |
| Invitation                  | Inbjudan                      |                               |
| Accept / Maybe / Decline    | Tacka ja / Kanske / Tacka nej | macOS Calendar                |
| All day                     | Heldag                        |                               |
| Repeat                      | Upprepa                       |                               |
| Reminder                    | Påminnelse                    |                               |
| Attendee                    | Deltagare                     |                               |
| Organizer                   | Organisatör                   |                               |
| Location                    | Plats                         |                               |
| Busy / Free                 | Upptagen / Ledig              |                               |
| Day / Week / Month / Agenda | Dag / Vecka / Månad / Agenda  |                               |
| Week number                 | Veckonummer                   |                               |
| Meeting notes               | Mötesanteckningar             |                               |
| Task                        | Uppgift                       |                               |
| Task list                   | Uppgiftslista                 |                               |
| Due                         | Förfaller                     | "Förfallodatum" for the field |
| Priority                    | Prioritet                     |                               |
| Note                        | Anteckning                    |                               |
| Contact                     | Kontakt                       |                               |
| Address book                | Adressbok                     |                               |
| Files                       | Filer                         |                               |
| Shared with you             | Delat med dig                 |                               |

## Settled while translating

Terms the translation settled on as it went. Those marked ⚑ are choices worth a second look.

| English                               | Swedish                                            | Note                                                         |
| ------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------ |
| Meeting hub                           | Möteshubb ("Öppna möteshubben")                    | ⚑ Hubbub's own term                                          |
| Find channel                          | Hitta kanal                                        | ⚑ "kanal" follows Mattermost; elsewhere it is "konversation" |
| Browse channels                       | Bläddra bland kanaler                              |                                                              |
| Public / open conversation            | Öppen kanal; Offentlig länk                        | ⚑ Talk may say "offentlig"                                   |
| Group conversation                    | Gruppmeddelande                                    |                                                              |
| Note to self                          | Anteckning till mig själv                          | ⚑ check against Talk's own Swedish name                      |
| Breakout room                         | Grupprum                                           |                                                              |
| Pin / Unpin                           | Fäst / Lossa                                       | ⚑ "Lossa"                                                    |
| Ban / Lift ban                        | Stäng av / Häv avstängning                         |                                                              |
| Permissions                           | Behörigheter                                       |                                                              |
| Mute (a conversation's notifications) | Stäng av notiser                                   | Not the microphone                                           |
| Decline (an incoming call)            | Avvisa                                             | Invitations: Tacka nej                                       |
| Raise / lower hand                    | Räck upp / Ta ner handen                           |                                                              |
| Speaker (layout / device)             | Talare / Högtalare                                 |                                                              |
| Blur background                       | Gör bakgrunden suddig                              |                                                              |
| Noise suppression                     | Brusreducering                                     |                                                              |
| Live captions                         | Direkttextning                                     | ⚑ one place says "livetextning"                              |
| Pop out (own window)                  | Eget fönster                                       |                                                              |
| Writing help                          | Skrivhjälp                                         |                                                              |
| Rephrase                              | Formulera om                                       |                                                              |
| Scheduled / schedule                  | Schemalagd / Schemalägg                            |                                                              |
| Snoozed / Unsnooze                    | Uppskjutna / Sluta skjuta upp                      |                                                              |
| Star / Unstar                         | Stjärnmärk / Ta bort stjärna                       |                                                              |
| Label (mail)                          | Etikett                                            |                                                              |
| Mailing list / Unsubscribe            | E-postlista / Avsluta prenumeration                |                                                              |
| Header (of a mail)                    | Rubrikfält                                         |                                                              |
| Discard (a draft)                     | Släng                                              |                                                              |
| Delete for good                       | Radera permanent                                   |                                                              |
| Source (of a message)                 | Källkod                                            |                                                              |
| Plain text                            | Oformaterad text                                   |                                                              |
| to mail (verb) / a mail               | mejla / e-postmeddelande                           | ⚑ "mejla" is used as the verb; the noun stays "e-post…"      |
| Downloads (folder)                    | Hämtade filer                                      | macOS/Windows                                                |
| Download (button)                     | Ladda ner                                          | ⚑ macOS says "Hämta"                                         |
| Dismiss                               | Avfärda                                            |                                                              |
| Clipboard                             | Urklipp                                            |                                                              |
| Quiet hours                           | Tysta timmar                                       |                                                              |
| Match system (theme)                  | Följ systemet                                      |                                                              |
| Menu bar icon / tray                  | Menyradssymbol / systemfältet                      |                                                              |
| System default (device)               | Systemets standard                                 |                                                              |
| Live updates                          | Liveuppdateringar                                  |                                                              |
| Next up                               | Härnäst                                            |                                                              |
| Action items                          | Åtgärdspunkter                                     |                                                              |
| Occurrence / repeating event          | Förekomst / återkommande händelse                  |                                                              |
| Weekday (Mon–Fri)                     | Vardag                                             |                                                              |
| View only / Can edit                  | Bara visa / Kan redigera                           | A read-only state is "skrivskyddad"                          |
| Read-only                             | Skrivskyddad                                       |                                                              |
| Subscription                          | Prenumeration                                      |                                                              |
| Busy time / Free/busy                 | Upptagen tid / Ledig/upptagen                      |                                                              |
| Offer times / Hold (times)            | Föreslå tider / Reservera (preliminärt)            |                                                              |
| Booking page                          | Bokningssida                                       |                                                              |
| Subtask                               | Deluppgift                                         |                                                              |
| Untitled task / event                 | Namnlös uppgift / Namnlös händelse                 |                                                              |
| Start / Due (fields)                  | Startdatum / Förfallodatum                         |                                                              |
| Suggested contacts                    | Föreslagna kontakter                               |                                                              |
| Public link / File drop               | Offentlig länk / Filinlämning                      |                                                              |
| Reshare                               | Dela vidare                                        |                                                              |
| Expires                               | Upphör                                             |                                                              |
| Item(s) (files)                       | Objekt                                             |                                                              |
| Keychain / key server / fingerprint   | Nyckelring / nyckelserver / fingeravtryck          |                                                              |
| Tenant / client ID (Microsoft)        | Klientorganisation / Program-ID (klient-ID)        | ⚑                                                            |
| Theme names                           | Denim, Safir, Kvarts, Indigo, Onyx, Cleura AI natt |                                                              |

## Menus (macOS and Windows)

| English                   | Swedish                         |
| ------------------------- | ------------------------------- |
| File                      | Arkiv                           |
| Edit                      | Redigera                        |
| View                      | Visa                            |
| Window                    | Fönster                         |
| Help                      | Hjälp                           |
| Quit Hubbub               | Avsluta Hubbub                  |
| Hide Hubbub / Hide others | Göm Hubbub / Göm övriga         |
| Show all                  | Visa alla                       |
| Cut / Copy / Paste        | Klipp ut / Kopiera / Klistra in |
| Select all                | Markera allt                    |
| Minimize                  | Minimera                        |
| Full screen               | Helskärm                        |
| Reload                    | Läs in igen                     |
