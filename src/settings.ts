import { DEFAULT_FONTS, DEFAULT_THEME, FONT_THEMES, fontsOf, isHexColor, showFonts, showTheme, themeOf, THEMES } from './theme.ts'

/**
 * The choices a person makes about this screen, kept on this computer. They
 * are about taste and not about bets, so they live beside the program and
 * not in the vault.
 */
export interface Settings {
  /** The colours of the program: the id of one of `THEMES`. */
  theme: string
  /** An accent colour of the person's own, as `#rrggbb`, in place of the theme's. Null keeps the theme's. */
  accent: string | null
  /** The faces of the program: the id of one of `FONT_THEMES`. */
  fonts: string
  /** How large the whole program is drawn, in percent: one of `ZOOM_LEVELS`. */
  zoom: number
}

/**
 * The sizes the whole program can be drawn at, in percent, as a browser
 * zooms: Ctrl+= and Ctrl+- step from one to the next.
 */
export const ZOOM_LEVELS = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200] as const

const KEY = 'ibeticould.settings'
const DEFAULTS: Settings = { theme: DEFAULT_THEME, accent: null, fonts: DEFAULT_FONTS, zoom: 100 }

const listeners = new Set<() => void>()
let current = load()

function load(): Settings {
  const settings = { ...DEFAULTS }
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<keyof Settings, unknown>>
    if (typeof saved.theme === 'string' && THEMES.some((theme) => theme.id === saved.theme)) settings.theme = saved.theme
    if (isHexColor(saved.accent)) settings.accent = saved.accent.toLowerCase()
    if (typeof saved.fonts === 'string' && FONT_THEMES.some((fonts) => fonts.id === saved.fonts)) settings.fonts = saved.fonts
    if (ZOOM_LEVELS.some((level) => level === saved.zoom)) settings.zoom = saved.zoom as number
  } catch {
    // No storage, or a damaged copy: the defaults will do.
  }
  return settings
}

export function getSettings(): Settings {
  return current
}

export function updateSettings(change: Partial<Settings>): void {
  current = { ...current, ...change }
  try {
    localStorage.setItem(KEY, JSON.stringify(current))
  } catch {
    // Without storage the choice lasts until the program is closed.
  }
  for (const listener of listeners) listener()
}

/** Be told when a setting changes. Returns the way to stop being told. */
export function onSettingsChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Whether the program looks as the brand made it: its theme, its accent and its fonts. */
export function isBrandLook(settings: Settings = current): boolean {
  return settings.theme === DEFAULT_THEME && settings.accent === null && settings.fonts === DEFAULT_FONTS
}

/** Put the program back to the brand's colours and fonts. Nothing else is touched. */
export function resetLook(): void {
  updateSettings({ theme: DEFAULT_THEME, accent: null, fonts: DEFAULT_FONTS })
}

/**
 * Put the settings that are about how the page looks onto the page itself,
 * as CSS variables, now and whenever they change. It is called before the
 * first screen is drawn, so the program never shows for a moment in another
 * theme than the one chosen.
 */
export function showSettingsOnPage(root: HTMLElement = document.documentElement): () => void {
  const apply = () => {
    showTheme(themeOf(current.theme), current.accent, root)
    showFonts(fontsOf(current.fonts), root)
  }
  apply()
  return onSettingsChange(apply)
}
