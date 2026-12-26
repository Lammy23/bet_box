import { fuzzyScore } from '../core/fuzzy.ts'
import { GLOBAL_KEYS } from '../settings.ts'

/** The sections of Settings, in the order they are listed. */
export const SECTIONS = [
  { id: 'bets', title: 'Bets', about: 'The longest bet, focus mode, live projects, the pool, the ledger' },
  { id: 'alarm', title: 'Alarm', about: 'The chime, how often it rings again, time away' },
  { id: 'pill', title: 'Pill', about: 'When it shows, how solid it is, where it sits' },
  { id: 'keys', title: 'Keys', about: 'The four that work from any program, and the keyword help' },
  { id: 'agents', title: 'Agents', about: 'Connecting one, what to tell it, the files it reads' },
  { id: 'appearance', title: 'Appearance', about: 'Colours, accent, fonts, zoom' },
  { id: 'vault', title: 'Vault', about: "The folder, another vault, the web app's bets" },
  { id: 'about', title: 'About', about: 'The version, updates, no data collected, the licences' },
] as const
export type SectionId = (typeof SECTIONS)[number]['id']

/** Every setting, by the label it is shown with, so the search can find it. `words` are other words it might be looked for by. */
export const FINDABLE: readonly { section: SectionId; label: string; words?: string }[] = [
  { section: 'bets', label: 'Longest bet', words: 'length estimate hours' },
  { section: 'bets', label: 'Open focus mode when a bet starts', words: 'scratchpad' },
  { section: 'bets', label: 'Live projects at once', words: 'max maximum limit number how many projects parked' },
  { section: 'bets', label: 'Pool lines fade after, in days', words: 'fade old faded' },
  { section: 'bets', label: "The ledger's numbers cover the last, in bets", words: 'stats window history' },
  { section: 'alarm', label: 'Sound', words: 'chime alarm mute ring audio' },
  { section: 'alarm', label: 'Hear the chime', words: 'test play sound' },
  { section: 'alarm', label: 'Ring again in overtime', words: 'repeat chime alarm' },
  { section: 'alarm', label: 'Ask about time away after, in minutes', words: 'idle away pause lock' },
  { section: 'pill', label: 'When the pill shows', words: 'always never away taskbar' },
  { section: 'pill', label: 'How solid it is at rest', words: 'opacity transparent see-through' },
  { section: 'pill', label: 'Where it sits', words: 'position place corner drag reset' },
  ...GLOBAL_KEYS.map((key) => ({ section: 'keys' as const, label: key.label, words: `shortcut hotkey global ${key.fallback}` })),
  { section: 'keys', label: 'Explain a keyword', words: 'shortcut hotkey tooltip help step decision win space notes scratchpad' },
  { section: 'agents', label: 'Connect an agent', words: 'mcp server claude code config json node' },
  { section: 'agents', label: 'Tell it to take a ticket', words: 'hand over prompt words sentence' },
  { section: 'agents', label: 'Have it listen for tickets', words: 'listen wait channel notify automatic hand over' },
  { section: 'agents', label: 'The files for agents', words: 'AGENTS.md skill write again' },
  { section: 'appearance', label: 'Colours', words: 'theme dark light color' },
  { section: 'appearance', label: 'Accent', words: 'colour color' },
  { section: 'appearance', label: 'Fonts', words: 'typeface type' },
  { section: 'appearance', label: 'Zoom', words: 'size bigger smaller scale' },
  { section: 'appearance', label: 'Back to the brand', words: 'reset default theme fonts' },
  { section: 'vault', label: 'The folder', words: 'path location' },
  { section: 'vault', label: 'Another vault', words: 'switch open' },
  { section: 'vault', label: "The web app's bets", words: 'import firebase json' },
  { section: 'about', label: 'Version', words: 'release build number' },
  { section: 'about', label: 'Check for updates', words: 'upgrade new version newer latest download install' },
  { section: 'about', label: 'Check by itself', words: 'automatic updates notify notification daily upgrade' },
  { section: 'about', label: 'No data is collected', words: 'privacy telemetry analytics tracking network offline internet' },
  { section: 'about', label: 'Licence', words: 'license mit open source code' },
  { section: 'about', label: 'Made with', words: 'credits fonts libraries third party licences licenses' },
]

/** The settings that match what was typed: every word of it found in the setting, its section or its other words, or, with five letters or more typed, the label nearly matched. */
export function findSettings(query: string): typeof FINDABLE {
  const typed = query.trim().toLowerCase()
  if (typed === '') return []
  const words = typed.split(/\s+/)
  const exact = FINDABLE.filter((entry) => {
    const section = SECTIONS.find((each) => each.id === entry.section)!
    const within = `${entry.label} ${section.title} ${entry.words ?? ''}`.toLowerCase()
    return words.every((word) => within.includes(word))
  })
  // A slip of the finger is forgiven once there is enough typed for it to be one: "dark" is not "park".
  if (typed.length < 5) return exact
  const near = FINDABLE.filter((entry) => !exact.includes(entry) && fuzzyScore(typed, entry.label, 0.25) !== null)
  return [...exact, ...near]
}
