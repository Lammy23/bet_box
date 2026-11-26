import { Palette as KitPalette } from '../lammy-kit/Palette.tsx'
import { type Findable, paletteMatches } from '../core/name-match.ts'
import { Inline } from './text.tsx'

/** One thing the box can find: an action, a running bet, a project, a pool line, a past bet. */
export interface Found extends Findable {
  id: string
  /** The key that does the same from the window, if there is one. */
  keys?: string
  run: () => void
}

// With nothing typed, every action is listed, so each can be found by its key. Typing narrows to the nine closest.
const find = (entries: readonly Found[], query: string) => paletteMatches(query, entries, query.trim() === '' ? entries.length : 9)

/**
 * One box for anything: type a few letters of an action, a running bet, a
 * project's notes or next bet, a pool line or a past bet, move with Up and
 * Down, and Enter does it. With nothing typed it lists what is running and
 * every action, each with its key. It never animates: it is opened a
 * hundred times a day.
 */
export function Palette({ entries, onClose }: { entries: readonly Found[]; onClose: () => void }) {
  return (
    <KitPalette
      commands={entries}
      onClose={onClose}
      label="Find anything"
      fieldLabel="Find anything"
      placeholder="Find an action, a bet, a pool line, a project…"
      emptyText="Nothing by that name."
      find={find}
      renderName={(entry) => (entry.kind === 'Action' ? entry.label : <Inline text={entry.label} />)}
      renderNote={(entry) => (entry.kind === 'Action' ? '' : entry.kind)}
    />
  )
}
