import {
  Bookmark,
  BookOpen,
  Briefcase,
  CalendarDays,
  ClipboardList,
  Clock,
  Code,
  FileText,
  Folder,
  Globe,
  Heart,
  Home,
  Image,
  Inbox,
  KanbanSquare,
  LayoutDashboard,
  Link,
  type LucideIcon,
  Mail,
  Megaphone,
  MessagesSquare,
  Presentation,
  Rocket,
  Share2,
  Star,
  StickyNote,
  Table,
  Users
} from 'lucide-react'

// The icons a shortcut in the left bar can have, by name

export const SHORTCUT_ICONS: Record<string, { icon: LucideIcon; label: string }> = {
  folder: { icon: Folder, label: 'Folder' },
  file: { icon: FileText, label: 'Document' },
  whiteboard: { icon: Presentation, label: 'Whiteboard' },
  note: { icon: StickyNote, label: 'Note' },
  chat: { icon: MessagesSquare, label: 'Conversation' },
  globe: { icon: Globe, label: 'Web page' },
  link: { icon: Link, label: 'Link' },
  kanban: { icon: KanbanSquare, label: 'Board' },
  table: { icon: Table, label: 'Table' },
  dashboard: { icon: LayoutDashboard, label: 'Dashboard' },
  tasks: { icon: ClipboardList, label: 'Tasks' },
  calendar: { icon: CalendarDays, label: 'Calendar' },
  clock: { icon: Clock, label: 'Recent' },
  share: { icon: Share2, label: 'Shared' },
  book: { icon: BookOpen, label: 'Book' },
  image: { icon: Image, label: 'Pictures' },
  inbox: { icon: Inbox, label: 'Inbox' },
  mail: { icon: Mail, label: 'Mail' },
  users: { icon: Users, label: 'Team' },
  briefcase: { icon: Briefcase, label: 'Work' },
  home: { icon: Home, label: 'Home' },
  star: { icon: Star, label: 'Star' },
  bookmark: { icon: Bookmark, label: 'Bookmark' },
  heart: { icon: Heart, label: 'Heart' },
  rocket: { icon: Rocket, label: 'Rocket' },
  megaphone: { icon: Megaphone, label: 'Announcements' },
  code: { icon: Code, label: 'Code' }
}

export function ShortcutIcon({ name, size }: { name: string; size: number }) {
  const Icon = (SHORTCUT_ICONS[name] ?? SHORTCUT_ICONS.link).icon
  return <Icon size={size} strokeWidth={1.75} />
}
