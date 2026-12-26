import { KeysPanel as KitKeysPanel } from '../lammy-kit/KeysPanel.tsx'
import { GLOBAL_KEYS, getSettings, globalKeys, HELP_KEY } from '../settings.ts'
import { type KeySection, type Place, sectionsFor } from './key-list.ts'

/** The keys that work from any program, as they are set now: each can be changed or switched off in Settings. */
function asSetNow(section: KeySection): KeySection {
  if (section.place === 'scratchpad') {
    const { helpKey } = getSettings()
    return { ...section, rows: section.rows.map((row) => (row.keys[0] === HELP_KEY ? { ...row, keys: [helpKey ?? 'Off'] } : row)) }
  }
  if (section.place !== 'global') return section
  const chords = globalKeys(getSettings())
  return {
    ...section,
    rows: section.rows.map((row, index) => {
      const chord = chords[GLOBAL_KEYS[index].id]
      return chord === null ? { keys: ['Off'], does: `${row.does}. Switched off in Settings, under Keys` } : { ...row, keys: [chord] }
    }),
  }
}

/**
 * Every key, listed in one place that opens from anywhere with F1. The keys
 * of the place you are in come first. Single keys act only while you are
 * not typing in a field.
 */
export function KeysPanel({ places, onClose }: { places: readonly Place[]; onClose: () => void }) {
  const sections = sectionsFor(places).map(asSetNow)
  return (
    <KitKeysPanel
      title="Every key"
      sections={sections.map((section, index) => ({
        title: section.title,
        here: index < places.length,
        // A row's keys are shown side by side, as one run of caps: any one of them does it.
        rows: section.rows.map((row) => ({ keys: row.keys.map((key) => [key]), does: row.does })),
      }))}
      footer="A single key acts only while you are not typing in a field."
      closesOn={(event) => event.key === 'F1'}
      onClose={onClose}
    />
  )
}
