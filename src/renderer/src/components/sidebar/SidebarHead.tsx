import { createContext, useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

// A part's sidebar header: the server's name and the part's buttons (its settings, Chat's +). In the dock
// style the server's switcher sits above the sidebar and names the server already, so the header doesn't
// show; its buttons go beside the switcher (SwitcherSlot), and what Chat's header menu offered is in the
// switcher's menu.

/** Where the buttons go beside the switcher, in the dock style; null elsewhere */
export const SwitcherSlot = createContext<HTMLElement | null>(null)

export function SidebarHead({ title, children }: { title: ReactNode; children?: ReactNode }) {
  const slot = useContext(SwitcherSlot)
  if (slot) return children ? createPortal(children, slot) : null
  return (
    <div className="sidebar-header">
      {title}
      {children}
    </div>
  )
}
