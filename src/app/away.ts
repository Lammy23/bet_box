import { useSyncExternalStore } from 'react'
import { formatShort } from '../core/durations.ts'
import { MINUTE } from '../core/time.ts'

/** A stretch with no key or mouse, in milliseconds since 1970, as Rust tells it. */
export interface Stretch {
  since: number
  until: number
}

const pad = (value: number) => String(value).padStart(2, '0')

/** The time of day, as 14:02. */
export function clockTime(at: Date): string {
  return `${pad(at.getHours())}:${pad(at.getMinutes())}`
}

/** How long a stretch away was, in whole minutes. */
export function awayLength(stretch: Stretch): string {
  return formatShort(Math.max(1, Math.round((stretch.until - stretch.since) / MINUTE)) * MINUTE)
}

/** The question asked on coming back: "Away 23m, since 14:02. Count it as a pause?" */
export function awayQuestion(stretch: Stretch): string {
  return `Away ${awayLength(stretch)}, since ${clockTime(new Date(stretch.since))}. Count it as a pause?`
}

// ---- stretches waiting for an answer ----------------------------------------

/**
 * Each stretch away is asked about on the bets that were running through it,
 * and waits there, without a sound and without taking the keyboard, until
 * it is answered or the bet stops running. A second stretch before the
 * first is answered waits behind it.
 */
const waiting = new Map<string, Stretch[]>()
const listeners = new Set<() => void>()
const tell = () => {
  for (const listener of [...listeners]) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Ask about a stretch away on each of these bets. */
export function noteAway(betIds: readonly string[], stretch: Stretch): void {
  if (betIds.length === 0) return
  for (const id of betIds) waiting.set(id, [...(waiting.get(id) ?? []), stretch])
  tell()
}

/** The stretch a bet asks about now, if any. */
export function awayFor(betId: string | undefined): Stretch | null {
  return betId === undefined ? null : (waiting.get(betId)?.[0] ?? null)
}

/** The question on a bet has been answered: the next one, if any, takes its place. */
export function answeredAway(betId: string): void {
  const rest = (waiting.get(betId) ?? []).slice(1)
  if (rest.length > 0) waiting.set(betId, rest)
  else waiting.delete(betId)
  tell()
}

/** Forget what was asked on bets that are no longer running. */
export function keepAwayFor(runningIds: ReadonlySet<string>): void {
  let changed = false
  for (const id of [...waiting.keys()]) {
    if (!runningIds.has(id)) {
      waiting.delete(id)
      changed = true
    }
  }
  if (changed) tell()
}

/** The stretch a bet asks about, kept up to date wherever it is shown. */
export function useAway(betId: string | undefined): Stretch | null {
  return useSyncExternalStore(subscribe, () => awayFor(betId))
}
