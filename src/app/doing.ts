import { createContext, useContext } from 'react'
import { type Bet, isAgentBet, isPaused } from '../core/bet.ts'
import { countAway, finishBet, giveUpBet, pauseBet, resumeBet, retryBet, startBet } from '../core/bet-machine.ts'
import { makePoolItem, type PoolItem } from '../core/pool-item.ts'
import { betOnPoolItem, poolStanding } from '../core/pool-standing.ts'
import { withNotes } from '../core/project.ts'
import type { Duration } from '../core/time.ts'
import type { VaultState, VaultStore } from '../vault/store.ts'

/**
 * What the screens do to the vault, each a plain call. The rules are in
 * src/core; these apply them to the files and give back what was written.
 */

/** Start a bet now. One made from a pool line carries the line's project, kind and notes, and hides the line while it runs. */
export function startBetNow(store: VaultStore, start: { text: string; allocated: Duration; projectId?: string; from?: PoolItem }): Promise<Bet> {
  const now = new Date()
  if (!start.from) return store.addBet(startBet({ text: start.text, allocated: start.allocated, now, projectId: start.projectId }))
  const last = start.from.lastBetId === undefined ? undefined : store.getState().bets.get(start.from.lastBetId)
  const bet = betOnPoolItem(start.from, start.allocated, now, last)
  // The words and the project are what the person has in the composer now, which may not be the line's.
  const made: Bet = { ...bet, text: start.text.trim() || bet.text }
  if (start.projectId !== undefined) made.projectId = start.projectId
  return store.addBet(made)
}

/** Pause a bet, or resume it. An agent's bet never pauses: time it spends waiting counts. */
export function togglePause(store: VaultStore, bet: Bet): Promise<Bet | undefined> {
  if (isAgentBet(bet)) return Promise.resolve(bet)
  return store.changeBet(bet.id!, (current) => (isPaused(current) ? resumeBet(current, new Date()) : pauseBet(current, new Date())))
}

/** Mark a bet done now, or, with `at`, at that earlier moment, with the outcome the clock gave then. */
export function finishNow(store: VaultStore, id: string, at?: Date): Promise<Bet | undefined> {
  return store.changeBet(id, (current) => finishBet(current, new Date(), at))
}

/** Count a stretch away from the keyboard as a pause: it comes out of the working time. */
export function countAwayNow(store: VaultStore, id: string, from: Date, to: Date): Promise<Bet | undefined> {
  return store.changeBet(id, (current) => countAway(current, from, to))
}

export function giveUpNow(store: VaultStore, id: string): Promise<Bet | undefined> {
  return store.changeBet(id, (current) => giveUpBet(current, new Date()))
}

/**
 * Bet again on a bet that was given up: the next attempt, with its notes. A
 * bet made on a ticket is tried again on the ticket, which holds the count
 * of attempts and is hidden again while the new bet runs.
 */
export function retryNow(store: VaultStore, previous: Bet, allocated?: Duration): Promise<Bet> {
  const state = store.getState()
  const line = previous.poolId === undefined ? undefined : state.pool.get(previous.poolId)
  if (line && line.lastBetId === previous.id && poolStanding(line, state.bets) === 'open') {
    return startBetNow(store, { text: line.text, allocated: allocated ?? previous.allocated, projectId: line.projectId, from: line })
  }
  return store.addBet(retryBet(previous, new Date(), allocated))
}

export function saveNotes(store: VaultStore, id: string, text: string): Promise<Bet | undefined> {
  return store.changeBet(id, (current) => withNotes(current, text.trim() === '' ? null : text))
}

/** Drop a thought into the pool, to be looked at later. */
export function parkThought(store: VaultStore, text: string): Promise<PoolItem> {
  return store.addPoolItem(makePoolItem({ text: text.trim(), createdAt: new Date() }))
}

// ---- what a screen can ask of the frame it sits in --------------------------

/** The four views, in the order of their tabs and of the keys 1 to 4. */
export const TABS = [
  { id: 'bets', label: 'Bets' },
  { id: 'projects', label: 'Projects' },
  { id: 'pool', label: 'Pool' },
  { id: 'ledger', label: 'Ledger' },
] as const
export type TabId = (typeof TABS)[number]['id']

/**
 * What a bet is about to be started from: a pool line, a project's next
 * bet, a past bet to make again, or a bet that was given up to try again.
 */
export type StartFrom =
  | { kind: 'pool'; item: PoolItem }
  | { kind: 'next'; projectId: string; text: string; allocated?: Duration }
  | { kind: 'again'; bet: Bet }
  | { kind: 'retry'; bet: Bet }

/** A panel that can be opened over the window from anywhere. */
export type PanelName = 'palette' | 'keys' | 'settings' | 'import'

export interface Ui {
  store: VaultStore
  vault: VaultState
  /** The present moment, told again each second while a bet is live. */
  now: Date
  goTo: (tab: TabId) => void
  /** Back to the known place: the Bets tab, with the caret in the composer. */
  compose: () => void
  /** Open focus mode on a bet. `write` puts the caret in its scratchpad. */
  focusOn: (betId: string, write?: boolean) => void
  leaveFocus: () => void
  /** Ask whether to end a bet, as done or as given up, and end it on a yes. */
  askEnd: (betId: string, done: boolean) => void
  /** Show what a finished bet came to, and what follows from it. */
  showResult: (betId: string) => void
  /** Open the one-line box that drops a thought into the pool. */
  park: () => void
  /** A bet has just been started: open it in focus mode if that is the setting. */
  started: (bet: Bet) => void
  /** Ask how long, and start a bet that already has its words. */
  startFrom: (from: StartFrom) => void
  /** Open a finished bet: when it was, how it went, and its notes. */
  openDetails: (betId: string) => void
  /** Open a project's notes, to read or to write. */
  openNotes: (projectId: string, write?: boolean) => void
  /** Open the box that finds anything, the list of every key, Settings, or bringing in the web app's bets. */
  open: (panel: PanelName) => void
  /** Say something in a line at the foot of the window for a moment, such as "Parked in the pool." */
  say: (words: string) => void
}

export const UiContext = createContext<Ui | null>(null)

export function useUi(): Ui {
  const ui = useContext(UiContext)
  if (!ui) throw new Error('This is drawn outside the frame.')
  return ui
}

/**
 * Things to be saved at once before a bet ends or a screen goes: the
 * scratchpad registers here, so what was typed a moment ago is in the file
 * before anything reads it.
 */
const savers = new Set<() => void | Promise<unknown>>()

export function onSaveNow(save: () => void | Promise<unknown>): () => void {
  savers.add(save)
  return () => savers.delete(save)
}

export async function saveNow(): Promise<void> {
  await Promise.all([...savers].map((save) => save()))
}
