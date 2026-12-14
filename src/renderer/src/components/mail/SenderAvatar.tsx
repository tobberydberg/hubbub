import { useEffect, useRef, useState } from 'react'
import type { MailAddress } from '@shared/mail'
import { colorFor, initials } from '@renderer/lib/messages'
import { useSenderPicture } from '@renderer/sync/mail-senders'

// A sender's picture in Mail (see sync/mail-senders.ts): their initials at once, with the picture over them
// once it's found, so nothing moves. Looked up when it comes on screen.

export function SenderAvatar({
  accountId,
  address,
  name,
  size = 36
}: {
  accountId: string
  address: MailAddress | undefined
  /** As shown: the initials are made from it */
  name: string
  size?: number
}) {
  const ref = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || visible) return
    if (typeof IntersectionObserver === 'undefined') return setVisible(true)
    const seen = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setVisible(true)
    })
    seen.observe(el)
    return () => seen.disconnect()
  }, [visible])
  const url = useSenderPicture(accountId, address?.email, visible)
  const [failed, setFailed] = useState<string | null>(null)
  return (
    <span ref={ref} className="avatar sender-avatar" style={{ width: size, height: size }} aria-hidden>
      <span className="avatar-fallback" style={{ background: colorFor(name), fontSize: size * 0.4 }}>
        {initials(name)}
      </span>
      {url && failed !== url && <img src={url} alt="" draggable={false} onError={() => setFailed(url)} />}
    </span>
  )
}
