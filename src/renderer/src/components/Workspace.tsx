import { ContactsSidebar } from './contacts/ContactsSidebar'
import { ContactsView } from './contacts/ContactsView'
import { FilesSidebar } from './files/FilesSidebar'
import { NotesSidebar } from './notes/NotesSidebar'
import { NotesView } from './notes/NotesView'
import { FilesView } from './files/FilesView'
import { WhiteboardView } from './whiteboard/WhiteboardView'
import { OfficeView } from './files/OfficeView'
import { PageView } from './sidebar/PageView'
import { CallsView } from './calls/CallsView'
import { ActivitySidebar } from './activity/ActivitySidebar'
import { Sidebar } from './sidebar/Sidebar'
import { MailSidebar } from './mail/MailSidebar'
import { MailView } from './mail/MailView'
import { TasksSidebar } from './tasks/TasksSidebar'
import { TasksView } from './tasks/TasksView'
import { DeckSidebar } from './deck/DeckSidebar'
import { DeckView } from './deck/DeckView'

// The views besides the chat, calendar and assistant: Mail, Files (and a whiteboard or document opened from it),
// Contacts, Notes, Tasks and Deck, each with its sidebar.

export type WorkspaceKind =
  'files' | 'whiteboard' | 'office' | 'contacts' | 'notes' | 'tasks' | 'deck' | 'page' | 'calls' | 'mail'

export function WorkspaceSidebar({ accountId, view }: { accountId: string; view: WorkspaceKind }) {
  switch (view) {
    case 'files':
    case 'whiteboard':
    case 'office':
      return <FilesSidebar accountId={accountId} />
    case 'page':
      return <Sidebar />
    case 'calls':
      return <ActivitySidebar accountId={accountId} />
    case 'contacts':
      return <ContactsSidebar accountId={accountId} />
    case 'notes':
      return <NotesSidebar accountId={accountId} />
    case 'tasks':
      return <TasksSidebar accountId={accountId} />
    case 'deck':
      return <DeckSidebar accountId={accountId} />
    case 'mail':
      return <MailSidebar accountId={accountId} />
    default:
      return null
  }
}

export function WorkspaceView({ accountId, view }: { accountId: string; view: WorkspaceKind }) {
  switch (view) {
    case 'files':
      return <FilesView accountId={accountId} />
    case 'whiteboard':
      return <WhiteboardView accountId={accountId} />
    case 'office':
      return <OfficeView accountId={accountId} />
    case 'page':
      return <PageView accountId={accountId} />
    case 'calls':
      return <CallsView accountId={accountId} />
    case 'contacts':
      return <ContactsView accountId={accountId} />
    case 'notes':
      return <NotesView accountId={accountId} />
    case 'tasks':
      return <TasksView accountId={accountId} />
    case 'deck':
      return <DeckView accountId={accountId} />
    case 'mail':
      return <MailView accountId={accountId} />
    default:
      return null
  }
}
