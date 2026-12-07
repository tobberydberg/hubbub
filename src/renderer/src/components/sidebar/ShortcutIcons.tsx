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

const ICONS = {
  folder: { icon: Folder },
  file: { icon: FileText },
  whiteboard: { icon: Presentation },
  note: { icon: StickyNote },
  chat: { icon: MessagesSquare },
  globe: { icon: Globe },
  link: { icon: Link },
  kanban: { icon: KanbanSquare },
  table: { icon: Table },
  dashboard: { icon: LayoutDashboard },
  tasks: { icon: ClipboardList },
  calendar: { icon: CalendarDays },
  clock: { icon: Clock },
  share: { icon: Share2 },
  book: { icon: BookOpen },
  image: { icon: Image },
  inbox: { icon: Inbox },
  mail: { icon: Mail },
  users: { icon: Users },
  briefcase: { icon: Briefcase },
  home: { icon: Home },
  star: { icon: Star },
  bookmark: { icon: Bookmark },
  heart: { icon: Heart },
  rocket: { icon: Rocket },
  megaphone: { icon: Megaphone },
  code: { icon: Code }
} satisfies Record<string, { icon: LucideIcon }>

/** An icon's name; its label is shortcut.icons.<name> in common.json */
export type ShortcutIconName = keyof typeof ICONS

export const SHORTCUT_ICONS: Record<string, { icon: LucideIcon }> = ICONS

export function ShortcutIcon({ name, size }: { name: string; size: number }) {
  const Icon = (SHORTCUT_ICONS[name] ?? SHORTCUT_ICONS.link).icon
  return <Icon size={size} strokeWidth={1.75} />
}
