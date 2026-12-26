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
  /** When the pill shows: while a bet is live and the column is put away, always while a bet is live, or never. */
  pill: PillWhen
  /** How solid the pill is while it rests, from 0.3 to 1. Under the pointer and in overtime it is always solid. */
  pillOpacity: number
  /** Where the pill was dragged to: its top right corner, in the screen's own pixels. Null where it opens by itself. */
  pillPlace: { right: number; top: number } | null
  /** The keys that work from any program, where the person has changed one. Null switches a key off. */
  globalKeys: Partial<Record<GlobalKeyId, string | null>>
  /** Whether the program looks for a newer release by itself, at each start and once a day. Off until the person switches it on. */
  checkForUpdates: boolean
  /** The key that explains keywords in the notes. Null switches it off. */
  helpKey: string | null
}

/** Not Win+Space: Windows keeps that one for changing the keyboard's language. */
export const HELP_KEY = 'Ctrl+Space'

export const PILL_WHEN = ['away', 'always', 'never'] as const
export type PillWhen = (typeof PILL_WHEN)[number]

/** The four things a key can do from any program. */
export const GLOBAL_KEYS = [
  { id: 'column', label: 'Show the column, or put it away', about: "It comes up on the running bet's scratchpad.", fallback: 'Ctrl+Alt+B' },
  { id: 'park', label: 'Park a thought', about: 'A one-line box where the pill sits. Enter saves it to the pool.', fallback: 'Ctrl+Alt+P' },
  { id: 'done', label: 'Done on the running bet', about: 'The column comes up asking when.', fallback: 'Ctrl+Alt+D' },
  { id: 'pause', label: 'Pause or resume the running bet', about: 'Nothing else changes.', fallback: 'Ctrl+Alt+Space' },
] as const
export type GlobalKeyId = (typeof GLOBAL_KEYS)[number]['id']

/** The chord each of the four keys has now, or null for one that is switched off. */
export function globalKeys(settings: Settings = current): Record<GlobalKeyId, string | null> {
  return Object.fromEntries(GLOBAL_KEYS.map((key) => [key.id, key.id in settings.globalKeys ? (settings.globalKeys[key.id] ?? null) : key.fallback])) as Record<GlobalKeyId, string | null>
}

/**
 * The sizes the whole program can be drawn at, in percent, as a browser
 * zooms: Ctrl+= and Ctrl+- step from one to the next.
 */
export const ZOOM_LEVELS = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200] as const

const KEY = 'ibeticould.settings'
const DEFAULTS: Settings = { theme: DEFAULT_THEME, accent: null, fonts: DEFAULT_FONTS, zoom: 100, pill: 'away', pillOpacity: 0.6, pillPlace: null, globalKeys: {}, checkForUpdates: false, helpKey: HELP_KEY }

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
    if (typeof saved.checkForUpdates === 'boolean') settings.checkForUpdates = saved.checkForUpdates
    if (saved.helpKey === null || (typeof saved.helpKey === 'string' && saved.helpKey !== '')) settings.helpKey = saved.helpKey
    if (PILL_WHEN.some((when) => when === saved.pill)) settings.pill = saved.pill as PillWhen
    if (typeof saved.pillOpacity === 'number' && saved.pillOpacity >= 0.3 && saved.pillOpacity <= 1) settings.pillOpacity = saved.pillOpacity
    const place = saved.pillPlace as { right?: unknown; top?: unknown } | null | undefined
    if (place && typeof place.right === 'number' && typeof place.top === 'number') settings.pillPlace = { right: place.right, top: place.top }
    if (saved.globalKeys && typeof saved.globalKeys === 'object') {
      const chosen = saved.globalKeys as Partial<Record<GlobalKeyId, unknown>>
      settings.globalKeys = {}
      for (const key of GLOBAL_KEYS) {
        const chord = chosen[key.id]
        if (chord === null || (typeof chord === 'string' && chord !== '')) settings.globalKeys[key.id] = chord
      }
    }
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

// The pill is a window of its own, with its own copy of these. A change made in one window is taken up by the other.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== KEY) return
    current = load()
    for (const listener of listeners) listener()
  })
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
