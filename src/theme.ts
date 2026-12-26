/**
 * Themes. The shape of one, the brand's colours, the font themes and what
 * puts a theme on the page are the kit's (lammy-kit/theme.ts). This program
 * adds colours of its own to each theme it offers: a clock past its estimate
 * and the kinds of line in a scratchpad. Adding a theme means adding the
 * program's colours for one of the kit's. No component and no stylesheet has
 * to change: every colour in the program is one of these tokens or is worked
 * out from them.
 */
import { THEME_COLORS as HOUSE_COLORS, THEMES as HOUSE_THEMES, themeOf as houseThemeOf, type Theme as HouseTheme } from './lammy-kit/theme.ts'

export { colorsOf, contrast, DEFAULT_FONTS, FONT_THEMES, type FontTheme, fontsOf, fontsReady, isHexColor, readableOn, showFonts, showTheme } from './lammy-kit/theme.ts'

/** This program's own colours. */
const OWN_COLORS = [
  /** A clock that has run past its estimate, and a bet done in overtime. */
  'overtime',
  /**
   * The kinds of line in a scratchpad. `attempt` is for `try:` and `result:`,
   * `solution` also for `win:`, `question` also for `idea:`, and `record` for
   * `decision:` and `learned:`. A `next:` line takes the accent.
   */
  'step',
  'problem',
  'attempt',
  'solution',
  'todo',
  'btw',
  'question',
  'record',
] as const

type OwnColor = (typeof OWN_COLORS)[number]

/** The colours a theme gives. Each becomes a CSS variable of the same name: `--ground`, `--overtime` and so on. */
export const THEME_COLORS = [...HOUSE_COLORS, ...OWN_COLORS] as const

export type ThemeColor = (typeof THEME_COLORS)[number]

export type Theme = HouseTheme<OwnColor>

/** The themes this program offers, by the kit's ids, each with the program's own colours. */
const OWN: Record<string, Record<OwnColor, string>> = {
  lammy: {
    // Redder than the web app's ember, and TODO moved from amber to violet: both sat too close to the gold.
    overtime: '#ff8a4c',
    step: '#8ec5f7',
    problem: '#fda4af',
    attempt: '#e0a7b2',
    solution: '#86efac',
    todo: '#c4a7ff',
    // As deep a grey as still reads on a raised surface.
    btw: '#86868e',
    question: '#67d7ec',
    record: '#b8c2d1',
  },
  paper: {
    overtime: '#c2410c',
    step: '#1d6fb8',
    problem: '#be123c',
    attempt: '#a3485d',
    solution: '#15803d',
    todo: '#6d3fc4',
    btw: '#45454d',
    question: '#0e7490',
    record: '#475569',
  },
}

export const THEMES: readonly Theme[] = HOUSE_THEMES.filter((theme) => theme.id in OWN).map((theme) => ({ ...theme, colors: { ...theme.colors, ...OWN[theme.id] } }))

export const DEFAULT_THEME = THEMES[0].id

/** The theme by that id, or the default if there is none. */
export function themeOf(id: string): Theme {
  return houseThemeOf(id, THEMES)
}
