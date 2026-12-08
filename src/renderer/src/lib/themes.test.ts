// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'

vi.mock('@renderer/i18n', () => ({ t: (k: string) => k }))
const { THEMES, applyTheme } = await import('./themes')

const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string): number => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

describe('button text', () => {
  it('reads at WCAG AA (4.5:1) on every theme’s buttons with text', () => {
    for (const [name, theme] of Object.entries(THEMES))
      expect(contrast(theme.buttonColor, theme.buttonTextBg ?? theme.buttonBg), name).toBeGreaterThanOrEqual(
        4.5
      )
  })

  it('has a shade of its own only where the brand colour falls short, and close to it', () => {
    for (const [name, theme] of Object.entries(THEMES)) {
      const short = contrast(theme.buttonColor, theme.buttonBg) < 4.5
      expect(!!theme.buttonTextBg, name).toBe(short)
      // The brand colour itself stays; the shade is no further below it than needed (within 4.5–5:1)
      if (theme.buttonTextBg) expect(contrast(theme.buttonColor, theme.buttonTextBg), name).toBeLessThan(5)
    }
    expect([THEMES.onyx.buttonBg, THEMES.cleura.buttonBg]).toEqual(['#1592e0', '#e8512f'])
  })

  it('is applied as --button-text-bg, also back to the brand colour on a theme without a shade', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    const root = document.documentElement
    applyTheme('onyx')
    expect(root.style.getPropertyValue('--button-text-bg')).toBe('#127bbd')
    expect(root.style.getPropertyValue('--button-bg')).toBe('#1592e0')
    applyTheme('denim')
    expect(root.style.getPropertyValue('--button-text-bg')).toBe(THEMES.denim.buttonBg)
  })
})
