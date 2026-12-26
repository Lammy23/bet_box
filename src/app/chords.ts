/**
 * A key held with others, as the settings keep it and as it is shown:
 * "Ctrl+Space". For keys heard inside the program; the ones heard from any
 * program are in global-keys.ts.
 */

const MODIFIERS = new Set(['Control', 'Alt', 'Shift', 'Meta', 'AltGraph', 'CapsLock', 'OS'])

/** Chords that already do something in the notes or the window. */
const TAKEN = new Set(['0', 'A', 'C', 'F', 'K', 'P', 'Q', 'V', 'W', 'X', 'Y', 'Z'].map((key) => `Ctrl+${key}`).concat('Ctrl+Shift+0', 'Ctrl+Shift+Z', 'Ctrl+Shift+K'))

export function appChordOf(event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>): { chord: string | null; problem: string | null } {
  if (MODIFIERS.has(event.key)) return { chord: null, problem: null }
  const code = event.code
  const named = /^F\d{1,2}$/.test(code) ? code : null
  const key = named ?? (code.startsWith('Key') ? code.slice(3) : code.startsWith('Digit') ? code.slice(5) : code === 'Space' ? 'Space' : null)
  if (!named && !event.ctrlKey && !event.altKey && !event.metaKey) return { chord: null, problem: 'Hold Ctrl, Alt or Win with it, or use a function key.' }
  if (key === null) return { chord: null, problem: 'Use a letter, a digit, Space or a function key.' }
  const chord = [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.metaKey && 'Win', event.shiftKey && 'Shift', key].filter(Boolean).join('+')
  if (TAKEN.has(chord) || chord === 'F1' || chord === 'F2') return { chord: null, problem: `${chord} already does something else.` }
  return { chord, problem: null }
}

/** Whether `chord` is one of those already given out. */
export function sameChord(chord: string, others: readonly (string | null)[]): boolean {
  return others.some((other) => other?.toLowerCase() === chord.toLowerCase())
}
