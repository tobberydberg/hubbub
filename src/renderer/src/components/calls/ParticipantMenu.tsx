import type { MouseEvent, ReactNode } from 'react'
import { Maximize, MicOff, Minimize, Pin, PinOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { muteParticipant, pinToStage } from '@renderer/calls/call'
import { useApp } from '@renderer/store/app'
import { useCall } from '@renderer/store/call'
import { canModerate } from '@renderer/sync/moderation'
import { Menu, MenuItem, MenuSeparator, MenuTitle, useMenuState } from '../common/Menu'

// Right-click someone in a call (their tile, the speaker on the stage, their name in the People panel), a
// shared screen or the whiteboard: pin it to your stage or let go of it, show it in full screen, and mute
// someone (moderators).

export interface CallPerson {
  /** Their session in the call */
  id: string
  self?: boolean
  name: string
  muted: boolean
}

/** What can be pinned: a person, a screen (its stream key) or the whiteboard ('board'), as named in the menu */
export interface StageTarget {
  key: string
  name: string
  person?: CallPerson
}

interface MenuData extends StageTarget {
  /** The window it was opened in, for full screen (the main one or the popped-out call) */
  doc: Document
}

/** "Pinned" on the stage: what you pinned there, only for you; a click lets go of it */
export function PinnedTag() {
  const { t } = useTranslation('calls')
  return (
    <button className="cv-pinned" title={t('stage.pinnedTitle')} onClick={() => pinToStage(null)}>
      <Pin size={13} />
      {t('stage.pinned')}
    </button>
  )
}

/** Holds it on the stage and fills the screen with the call (the whole window, so its menus still show) */
export function pinFullScreen(key: string, doc: Document): void {
  pinToStage(key)
  if (!doc.fullscreenElement) void doc.documentElement.requestFullscreen().catch(() => undefined)
}

export function useParticipantMenu(
  accountId: string,
  token: string
): {
  mayMute: boolean
  onContextMenu: (p: CallPerson) => (e: MouseEvent) => void
  onStageMenu: (target: StageTarget) => (e: MouseEvent) => void
  menu: ReactNode
} {
  const { t } = useTranslation('calls')
  const room = useApp((s) => s.accounts[accountId]?.rooms[token])
  const pinned = useCall((s) => s.active?.pinned ?? null)
  const mayMute = canModerate(room)
  const { state, open, close } = useMenuState<MenuData>()
  const onStageMenu =
    (target: StageTarget) =>
    (e: MouseEvent): void => {
      e.preventDefault()
      e.stopPropagation()
      open({ x: e.clientX, y: e.clientY }, { ...target, doc: (e.currentTarget as Element).ownerDocument })
    }
  const onContextMenu =
    (p: CallPerson) =>
    (e: MouseEvent): void => {
      if (p.self) return
      onStageMenu({ key: p.id, name: p.name, person: p })(e)
    }
  const data = state?.data
  const isPinned = !!data && pinned === data.key
  const inFullScreen = !!data?.doc.fullscreenElement && isPinned
  const menu = state && data && (
    <Menu anchor={state.anchor} onClose={close}>
      <MenuTitle>{data.name}</MenuTitle>
      <MenuItem
        icon={isPinned ? <PinOff size={16} /> : <Pin size={16} />}
        label={isPinned ? t('stage.unpin') : t('stage.pin')}
        hint={isPinned ? undefined : t('stage.onlyYou')}
        onClick={() => {
          pinToStage(isPinned ? null : data.key)
          close()
        }}
      />
      <MenuItem
        icon={inFullScreen ? <Minimize size={16} /> : <Maximize size={16} />}
        label={inFullScreen ? t('view.leaveFullScreen') : t('view.fullScreen')}
        onClick={() => {
          if (inFullScreen) void data.doc.exitFullscreen().catch(() => undefined)
          else pinFullScreen(data.key, data.doc)
          close()
        }}
      />
      {data.person && (
        <>
          <MenuSeparator />
          <MenuItem
            icon={<MicOff size={16} />}
            label={data.person.muted ? t('person.muted') : t('controls.mute')}
            hint={mayMute ? undefined : t('person.moderatorsOnly')}
            disabled={!mayMute || data.person.muted}
            onClick={() => {
              muteParticipant(data.person!.id)
              close()
            }}
          />
        </>
      )}
    </Menu>
  )
  return { mayMute, onContextMenu, onStageMenu, menu }
}
