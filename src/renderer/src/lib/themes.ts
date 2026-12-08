import { t } from '@renderer/i18n'
import type { ThemeName } from '@renderer/store/prefs'

// Colors follow Mattermost's built-in themes so the app feels familiar, plus Cleura's: cleura.com (navy,
// orange and blue) and the Cleura AI Inference dashboard in its light and night modes. White text on
// Cleura's orange (#ff6644) is hard to read, so buttons use a deeper shade of it.
export interface Theme {
  dark: boolean
  sidebarBg: string
  sidebarText: string
  sidebarUnreadText: string
  sidebarTextHoverBg: string
  sidebarTextActiveBorder: string
  sidebarTextActiveColor: string
  sidebarHeaderBg: string
  sidebarHeaderTextColor: string
  sidebarTeamBarBg: string
  onlineIndicator: string
  awayIndicator: string
  dndIndicator: string
  mentionBg: string
  mentionColor: string
  centerChannelBg: string
  centerChannelColor: string
  newMessageSeparator: string
  linkColor: string
  buttonBg: string
  buttonColor: string
  /**
   * A slightly deeper shade of buttonBg for buttons with text on them, where buttonColor on buttonBg is
   * below WCAG AA (4.5:1); icons, toggles and bars keep buttonBg. Applied as --button-text-bg.
   */
  buttonTextBg?: string
  errorTextColor: string
  mentionHighlightBg: string
  mentionHighlightLink: string
}

export const THEMES: Record<Exclude<ThemeName, 'system'>, Theme> = {
  denim: {
    dark: false,
    sidebarBg: '#1e325c',
    sidebarText: '#ffffff',
    sidebarUnreadText: '#ffffff',
    sidebarTextHoverBg: '#28427b',
    sidebarTextActiveBorder: '#5d89ea',
    sidebarTextActiveColor: '#ffffff',
    sidebarHeaderBg: '#192a4d',
    sidebarHeaderTextColor: '#ffffff',
    sidebarTeamBarBg: '#14213e',
    onlineIndicator: '#3db887',
    awayIndicator: '#ffbc1f',
    dndIndicator: '#d24b4e',
    mentionBg: '#ffffff',
    mentionColor: '#1e325c',
    centerChannelBg: '#ffffff',
    centerChannelColor: '#3f4350',
    newMessageSeparator: '#cc8f00',
    linkColor: '#386fe5',
    buttonBg: '#1c58d9',
    buttonColor: '#ffffff',
    errorTextColor: '#d24b4e',
    mentionHighlightBg: '#ffd470',
    mentionHighlightLink: '#1b1d22'
  },
  sapphire: {
    dark: false,
    sidebarBg: '#174ab5',
    sidebarText: '#ffffff',
    sidebarUnreadText: '#ffffff',
    sidebarTextHoverBg: '#2a58ba',
    sidebarTextActiveBorder: '#57b5f0',
    sidebarTextActiveColor: '#ffffff',
    sidebarHeaderBg: '#1542a2',
    sidebarHeaderTextColor: '#ffffff',
    sidebarTeamBarBg: '#133a91',
    onlineIndicator: '#3db887',
    awayIndicator: '#ffbc1f',
    dndIndicator: '#d24b4e',
    mentionBg: '#ffffff',
    mentionColor: '#174ab5',
    centerChannelBg: '#ffffff',
    centerChannelColor: '#3f4350',
    newMessageSeparator: '#15b7b7',
    linkColor: '#1c58d9',
    buttonBg: '#1c58d9',
    buttonColor: '#ffffff',
    errorTextColor: '#d24b4e',
    mentionHighlightBg: '#7ff0f0',
    mentionHighlightLink: '#0d6e6e'
  },
  quartz: {
    dark: false,
    sidebarBg: '#f4f4f6',
    sidebarText: '#090a0b',
    sidebarUnreadText: '#2d3039',
    sidebarTextHoverBg: '#dfe0e4',
    sidebarTextActiveBorder: '#32a4ec',
    sidebarTextActiveColor: '#2d3039',
    sidebarHeaderBg: '#e8e9ed',
    sidebarHeaderTextColor: '#2d3039',
    sidebarTeamBarBg: '#dddfe4',
    onlineIndicator: '#3db887',
    awayIndicator: '#f5ab00',
    dndIndicator: '#d24b4e',
    mentionBg: '#1c58d9',
    mentionColor: '#ffffff',
    centerChannelBg: '#ffffff',
    centerChannelColor: '#3f4350',
    newMessageSeparator: '#15b7b7',
    linkColor: '#1c58d9',
    buttonBg: '#1c58d9',
    buttonColor: '#ffffff',
    errorTextColor: '#d24b4e',
    mentionHighlightBg: '#7ff0f0',
    mentionHighlightLink: '#0d6e6e'
  },
  indigo: {
    dark: true,
    sidebarBg: '#151e32',
    sidebarText: '#ffffff',
    sidebarUnreadText: '#ffffff',
    sidebarTextHoverBg: '#222c3f',
    sidebarTextActiveBorder: '#1c58d9',
    sidebarTextActiveColor: '#ffffff',
    sidebarHeaderBg: '#11192a',
    sidebarHeaderTextColor: '#dddfe4',
    sidebarTeamBarBg: '#0b1121',
    onlineIndicator: '#3db887',
    awayIndicator: '#f5ab00',
    dndIndicator: '#d24b4e',
    mentionBg: '#1c58d9',
    mentionColor: '#ffffff',
    centerChannelBg: '#111827',
    centerChannelColor: '#dddfe4',
    newMessageSeparator: '#81a3ef',
    linkColor: '#5d89ea',
    buttonBg: '#1c58d9',
    buttonColor: '#ffffff',
    errorTextColor: '#d24b4e',
    mentionHighlightBg: '#133a91',
    mentionHighlightLink: '#a4f4f4'
  },
  onyx: {
    dark: true,
    sidebarBg: '#202228',
    sidebarText: '#ffffff',
    sidebarUnreadText: '#ffffff',
    sidebarTextHoverBg: '#25262a',
    sidebarTextActiveBorder: '#1592e0',
    sidebarTextActiveColor: '#ffffff',
    sidebarHeaderBg: '#24272d',
    sidebarHeaderTextColor: '#ffffff',
    sidebarTeamBarBg: '#1b1d22',
    onlineIndicator: '#3db887',
    awayIndicator: '#f5ab00',
    dndIndicator: '#d24b4e',
    mentionBg: '#1592e0',
    mentionColor: '#ffffff',
    centerChannelBg: '#191b1f',
    centerChannelColor: '#e3e4e8',
    newMessageSeparator: '#1adbdb',
    linkColor: '#1592e0',
    buttonBg: '#1592e0',
    buttonColor: '#ffffff',
    // White on #1592e0 is 3.4:1; on this 4.6:1
    buttonTextBg: '#127bbd',
    errorTextColor: '#da6c6e',
    mentionHighlightBg: '#0d6e6e',
    mentionHighlightLink: '#a4f4f4'
  },
  cleura: {
    dark: false,
    sidebarBg: '#000033',
    sidebarText: '#ffffff',
    sidebarUnreadText: '#ffffff',
    sidebarTextHoverBg: '#10104a',
    sidebarTextActiveBorder: '#ff6644',
    sidebarTextActiveColor: '#ffffff',
    sidebarHeaderBg: '#00002a',
    sidebarHeaderTextColor: '#ffffff',
    sidebarTeamBarBg: '#000022',
    onlineIndicator: '#3db887',
    awayIndicator: '#ffbc1f',
    dndIndicator: '#d24b4e',
    mentionBg: '#ff6644',
    mentionColor: '#000033',
    centerChannelBg: '#ffffff',
    centerChannelColor: '#272727',
    newMessageSeparator: '#ff6644',
    linkColor: '#2643ff',
    buttonBg: '#e8512f',
    buttonColor: '#ffffff',
    // White on #e8512f is 3.7:1; on this 4.6:1
    buttonTextBg: '#d93b18',
    errorTextColor: '#d24b4e',
    mentionHighlightBg: '#ffe0d6',
    mentionHighlightLink: '#a71000'
  },
  'cleura-ai': {
    dark: false,
    sidebarBg: '#f7f7f9',
    sidebarText: '#272727',
    sidebarUnreadText: '#000000',
    sidebarTextHoverBg: '#eaeaee',
    sidebarTextActiveBorder: '#ff6644',
    sidebarTextActiveColor: '#272727',
    sidebarHeaderBg: '#efeff2',
    sidebarHeaderTextColor: '#272727',
    sidebarTeamBarBg: '#e6e6eb',
    onlineIndicator: '#10b981',
    awayIndicator: '#f59e0b',
    dndIndicator: '#ef4444',
    mentionBg: '#e8512f',
    mentionColor: '#ffffff',
    centerChannelBg: '#ffffff',
    centerChannelColor: '#272727',
    newMessageSeparator: '#ff6644',
    linkColor: '#2563eb',
    buttonBg: '#e8512f',
    buttonColor: '#ffffff',
    buttonTextBg: '#d93b18',
    errorTextColor: '#dc2626',
    mentionHighlightBg: '#ffe4dc',
    mentionHighlightLink: '#a71000'
  },
  'cleura-ai-night': {
    dark: true,
    sidebarBg: '#0e121d',
    sidebarText: '#ffffff',
    sidebarUnreadText: '#ffffff',
    sidebarTextHoverBg: '#1a2133',
    sidebarTextActiveBorder: '#3b82f6',
    sidebarTextActiveColor: '#ffffff',
    sidebarHeaderBg: '#0b0e17',
    sidebarHeaderTextColor: '#e2e8f0',
    sidebarTeamBarBg: '#0a0a0f',
    onlineIndicator: '#10b981',
    awayIndicator: '#f59e0b',
    dndIndicator: '#ef4444',
    mentionBg: '#3b82f6',
    mentionColor: '#ffffff',
    centerChannelBg: '#121829',
    centerChannelColor: '#e2e8f0',
    newMessageSeparator: '#ff6644',
    linkColor: '#60a5fa',
    buttonBg: '#2563eb',
    buttonColor: '#ffffff',
    errorTextColor: '#f87171',
    mentionHighlightBg: '#1e3a8a',
    mentionHighlightLink: '#bfdbfe'
  }
}

function kebab(s: string): string {
  return s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
}

/** A theme's name as Settings shows it, in the language of the window ("system": Match system) */
export const themeLabel = (name: ThemeName): string => t(`settings:themes.${name}`)

export function resolveTheme(name: ThemeName): Theme {
  if (name === 'system') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? THEMES.onyx : THEMES.denim
  }
  return THEMES[name] ?? THEMES.denim
}

export function applyTheme(name: ThemeName): void {
  const theme = resolveTheme(name)
  const root = document.documentElement
  for (const [k, v] of Object.entries(theme)) {
    if (typeof v === 'string' && v.startsWith('#')) root.style.setProperty(`--${kebab(k)}`, v)
  }
  // Also for a theme without its own (switching from one that has it)
  root.style.setProperty('--button-text-bg', theme.buttonTextBg ?? theme.buttonBg)
  root.dataset.dark = theme.dark ? 'true' : 'false'
  root.style.colorScheme = theme.dark ? 'dark' : 'light'
}
