import type { MouseEvent, ReactNode } from 'react'
import { MicOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { muteParticipant } from '@renderer/calls/call'
import { useApp } from '@renderer/store/app'
import { canModerate } from '@renderer/sync/moderation'
import { Menu, MenuItem, MenuTitle, useMenuState } from '../common/Menu'

// Right-click someone in a call, on their tile or in the People panel: mute them (moderators).

export interface CallPerson {
  /** Their session in the call */
  id: string
  self?: boolean
  name: string
  muted: boolean
}

export function useParticipantMenu(
  accountId: string,
  token: string
): { mayMute: boolean; onContextMenu: (p: CallPerson) => (e: MouseEvent) => void; menu: ReactNode } {
  const { t } = useTranslation('calls')
  const room = useApp((s) => s.accounts[accountId]?.rooms[token])
  const mayMute = canModerate(room)
  const { state, open, close } = useMenuState<CallPerson>()
  const onContextMenu =
    (p: CallPerson) =>
    (e: MouseEvent): void => {
      if (p.self) return
      e.preventDefault()
      open({ x: e.clientX, y: e.clientY }, p)
    }
  const menu = state && (
    <Menu anchor={state.anchor} onClose={close}>
      <MenuTitle>{state.data.name}</MenuTitle>
      <MenuItem
        icon={<MicOff size={16} />}
        label={state.data.muted ? t('person.muted') : t('controls.mute')}
        hint={mayMute ? undefined : t('person.moderatorsOnly')}
        disabled={!mayMute || state.data.muted}
        onClick={() => {
          muteParticipant(state.data.id)
          close()
        }}
      />
    </Menu>
  )
  return { mayMute, onContextMenu, menu }
}
