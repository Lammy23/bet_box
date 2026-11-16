import { isRegistered, register, unregister } from '@tauri-apps/plugin-global-shortcut'
import { useSyncExternalStore } from 'react'
import { GLOBAL_KEYS, type GlobalKeyId, globalKeys } from '../settings.ts'
import { isDesktop } from '../vault/index.ts'

/**
 * The keys that work from any program. Windows gives a chord to one
 * program at a time, so registering can fail when another program holds
 * it. A key that failed is remembered with why, for Settings to say so
 * next to it.
 */

const held = new Map<GlobalKeyId, string>()
let failed: Partial<Record<GlobalKeyId, string>> = {}
const listeners = new Set<() => void>()
/** What a press does, as last given, so the keys can be taken again after a pause. */
let pressed: ((id: GlobalKeyId) => void) | null = null

/** Registering and letting go happen one at a time, in the order asked, so two never cross. */
let queue: Promise<unknown> = Promise.resolve()
function inTurn(work: () => Promise<void>): Promise<void> {
  const next = queue.then(work, work)
  queue = next.catch(() => {})
  return next
}

/** Why each key that could not be registered could not, by key. */
export function useGlobalKeyFaults(): Partial<Record<GlobalKeyId, string>> {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => failed,
  )
}

/**
 * Register the four keys as the settings have them now, letting go of any
 * that changed or were switched off. `press` is called with which key was
 * pressed, from whatever program the person is in.
 */
export function registerGlobalKeys(press: (id: GlobalKeyId) => void): Promise<void> {
  pressed = press
  return isDesktop ? inTurn(() => take(press)) : Promise.resolve()
}

async function take(press: (id: GlobalKeyId) => void): Promise<void> {
  const wanted = globalKeys()
  const faults: Partial<Record<GlobalKeyId, string>> = {}
  for (const { id } of GLOBAL_KEYS) {
    const chord = wanted[id]
    const now = held.get(id)
    if (now !== undefined && now !== chord) {
      await unregister(now).catch(() => {})
      held.delete(id)
    }
    if (chord === null || held.get(id) === chord) continue
    try {
      if (await isRegistered(chord)) await unregister(chord)
      await register(chord, (event) => {
        if (event.state === 'Pressed') press(id)
      })
      held.set(id, chord)
    } catch {
      faults[id] = `${chord} could not be taken. Another program may hold it. Pick another key, or switch this one off.`
    }
  }
  failed = faults
  for (const listener of [...listeners]) listener()
}

/** Let go of every key, when the vault closes, or while Settings listens for a new one. */
export function releaseGlobalKeys(): Promise<void> {
  if (!isDesktop) return Promise.resolve()
  return inTurn(async () => {
    for (const chord of held.values()) await unregister(chord).catch(() => {})
    held.clear()
  })
}

/** Take the keys again after `releaseGlobalKeys`, as they were last registered. */
export function retakeGlobalKeys(): Promise<void> {
  return pressed ? registerGlobalKeys(pressed) : Promise.resolve()
}

const MODIFIERS = new Set(['Control', 'Alt', 'Shift', 'Meta', 'AltGraph', 'CapsLock', 'OS'])

/**
 * The chord a key press makes, as the settings keep it: "Ctrl+Alt+B". Null
 * for a modifier pressed by itself. A key for any program needs Ctrl or Alt
 * with it, since a bare letter would be taken from everything typed.
 */
export function globalChordOf(event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>): { chord: string | null; problem: string | null } {
  if (MODIFIERS.has(event.key)) return { chord: null, problem: null }
  if (!event.ctrlKey && !event.altKey) return { chord: null, problem: 'Hold Ctrl or Alt with it, so it cannot be typed by accident.' }
  const parts: string[] = []
  if (event.ctrlKey) parts.push('Ctrl')
  if (event.altKey) parts.push('Alt')
  if (event.shiftKey) parts.push('Shift')
  // The place of the key on the keyboard, so that Alt does not change which key it is.
  const code = event.code
  const key = code.startsWith('Key') ? code.slice(3) : code.startsWith('Digit') ? code.slice(5) : code === 'Space' ? 'Space' : /^F\d{1,2}$/.test(code) ? code : null
  if (key === null) return { chord: null, problem: 'Use a letter, a digit, Space or a function key.' }
  return { chord: [...parts, key].join('+'), problem: null }
}
