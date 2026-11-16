import { invoke } from '@tauri-apps/api/core'
import { emitTo, listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useSyncExternalStore } from 'react'
import { isDesktop } from '../vault/index.ts'

/**
 * The column and the pill as windows. The column is the program's main
 * window. Put away, it is hidden and not destroyed, so the clock and the
 * alarm carry on, and the pill stands in for it. Everything here does
 * nothing in a browser tab, which has no windows to move.
 */

let hidden = false
let minimised = false
const listeners = new Set<() => void>()
const tell = () => {
  for (const listener of [...listeners]) listener()
}

async function readMinimised(): Promise<void> {
  const now = await getCurrentWindow()
    .isMinimized()
    .catch(() => false)
  if (now !== minimised) {
    minimised = now
    tell()
  }
}

let watching = false
function watch(): void {
  if (watching || !isDesktop) return
  watching = true
  const column = getCurrentWindow()
  void column.onResized(() => void readMinimised())
  void column.onFocusChanged(() => void readMinimised())
  document.addEventListener('visibilitychange', () => void readMinimised())
}

/** Whether the column is out of sight: put away, or minimised. */
export function useColumnAway(): boolean {
  return useSyncExternalStore(
    (listener) => {
      watch()
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => hidden || minimised,
  )
}

export function columnIsAway(): boolean {
  return hidden || minimised
}

/** Put the column away. Minimised, it stays on the taskbar: that is for when the pill is set never to show. */
export async function putAway(minimise = false): Promise<void> {
  if (!isDesktop) return
  if (minimise) await getCurrentWindow().minimize()
  else {
    await getCurrentWindow().hide()
    hidden = true
    tell()
  }
}

/** Bring the column back in front, with the keyboard. */
export async function bringBack(): Promise<void> {
  if (!isDesktop) return
  const column = getCurrentWindow()
  await column.show()
  await column.unminimize().catch(() => {})
  await column.setFocus().catch(() => {})
  hidden = false
  minimised = false
  tell()
}

/** Whether the column has the keyboard now. */
export function columnHasFocus(): Promise<boolean> {
  if (!isDesktop) return Promise.resolve(document.hasFocus())
  return getCurrentWindow()
    .isFocused()
    .catch(() => false)
}

/** Close the column, as its close button does. What that comes to is decided where the close is heard (`onCloseAsked`). */
export function closeColumn(): void {
  if (isDesktop) void getCurrentWindow().close()
}

/** Leave the program. A live bet's clock keeps counting in its file. */
export function quit(): void {
  if (isDesktop) void invoke('quit')
}

/** Tell the shell the first screen is drawn, so the window can be shown in its own theme. */
export async function columnReady(ground: string): Promise<void> {
  if (!isDesktop) return
  // The window's own colour is the theme's ground, so the moment before the page paints is not another colour.
  await getCurrentWindow()
    .setBackgroundColor(ground)
    .catch(() => {})
  await invoke('column_ready').catch(() => {})
}

/** Be asked before the window closes, by its button or by the system. `decide` says whether it may close. */
export function onCloseAsked(decide: () => boolean): () => void {
  if (!isDesktop) return () => {}
  let stopped = false
  let stop = () => {}
  void getCurrentWindow()
    .onCloseRequested((event) => {
      if (!decide()) event.preventDefault()
    })
    .then((unlisten) => {
      if (stopped) unlisten()
      else stop = unlisten
    })
  return () => {
    stopped = true
    stop()
  }
}

// ---- the pill -----------------------------------------------------------------

/** What the pill is told to show. */
export interface PillState {
  /** A clock for a live bet, the one-line box that parks a thought, or nothing. */
  mode: 'clock' | 'park' | 'off'
  /** The bet whose time it shows, as its file's header gives it, with its id. */
  bet: Record<string, unknown> | null
  /** A stretch away that is waiting for an answer, in milliseconds since 1970. */
  away: { since: number; until: number } | null
}

/** What the pill asks of the column. */
export type PillAction = { kind: 'ready' | 'open' | 'pause' | 'done' | 'giveup' | 'count' | 'keep' | 'park-cancel' } | { kind: 'park'; text: string }

/** Tell the pill what to show. The pill's own page sizes, shows and hides its window. */
export async function showPill(state: PillState): Promise<void> {
  if (isDesktop) await emitTo('pill', 'pill-state', state).catch(() => {})
}

/** Hear what the pill asks for. Returns the way to stop hearing. */
export function onPillAction(handler: (action: PillAction) => void): () => void {
  if (!isDesktop) return () => {}
  let stopped = false
  let stop = () => {}
  void listen<PillAction>('pill-action', (event) => handler(event.payload)).then((unlisten) => {
    if (stopped) unlisten()
    else stop = unlisten
  })
  return () => {
    stopped = true
    stop()
  }
}

/** Hear that the person has come back from being away. */
export function onAwayBack(handler: (stretch: { since: number; until: number }) => void): () => void {
  if (!isDesktop) return () => {}
  let stopped = false
  let stop = () => {}
  void listen<{ since: number; until: number }>('away-back', (event) => handler(event.payload)).then((unlisten) => {
    if (stopped) unlisten()
    else stop = unlisten
  })
  return () => {
    stopped = true
    stop()
  }
}

/** Say when each running bet runs out, how often to ring again in overtime, and whether sound is on. */
export function setAlarm(runOuts: number[], repeatMinutes: number, sound: boolean): void {
  if (isDesktop) void invoke('alarm_set', { runOuts, repeatMinutes, sound }).catch(() => {})
}

/** Play the chime once, to hear what it is. */
export function playChime(): void {
  if (isDesktop) void invoke('alarm_test').catch(() => {})
}

/** How long with no key or mouse counts as away, in seconds. 0 stops the watching. */
export function watchAway(seconds: number): void {
  if (isDesktop) void invoke('away_watch', { seconds }).catch(() => {})
}
