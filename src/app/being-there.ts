import { useEffect, useRef } from 'react'
import { type Bet, betToJson, isAgentBet, isPaused, remaining } from '../core/bet.ts'
import { earliestFinish, runsOutAt } from '../core/bet-machine.ts'
import type { BetSettings } from '../core/bet-settings.ts'
import { keepAwayFor, noteAway, type Stretch } from './away.ts'
import { onAwayBack, type PillState, setAlarm, watchAway } from './column.ts'

/**
 * Being there while the column is out of sight: the alarm, the watch for
 * time away, and what the pill shows. Rust keeps the time and plays the
 * sound, so these only tell it what changed.
 */

/** The person's own live bets. An agent's bet never rings, never pauses and is never asked about time away. */
export function ownBets(live: readonly Bet[]): Bet[] {
  return live.filter((bet) => !isAgentBet(bet))
}

/** The person's own bet that the keys from any program act on: the one running, or else the one paused. */
export function ownRunning(live: readonly Bet[]): Bet | undefined {
  const own = ownBets(live)
  return own.find((bet) => !isPaused(bet)) ?? own[0]
}

/** The bet the pill shows: the person's own, or, when only agents' bets are live, the one that runs out soonest. */
export function pillBetOf(live: readonly Bet[], now: Date): Bet | undefined {
  const own = ownRunning(live)
  if (own) return own
  return [...live].sort((a, b) => remaining(a, now) - remaining(b, now))[0]
}

/** What the pill is told: the bet as its file's header gives it, without the notes, which it does not show. */
export function pillState(mode: PillState['mode'], bet: Bet | undefined, away: PillState['away']): PillState {
  if (mode === 'park') return { mode, bet: null, away: null }
  if (!bet || mode === 'off') return { mode: 'off', bet: null, away: null }
  const { notes: _, ...json } = betToJson(bet)
  return { mode, bet: { ...json, id: bet.id }, away }
}

/** Tell Rust when each of the person's running bets runs out, how often to ring again, and whether sound is on. */
export function useAlarm(live: readonly Bet[], settings: BetSettings): void {
  const runOuts = ownBets(live)
    .map(runsOutAt)
    .filter((moment): moment is Date => moment !== null)
    .map((moment) => moment.getTime())
    .sort((a, b) => a - b)
  const key = runOuts.join(',')
  useEffect(() => {
    setAlarm(key === '' ? [] : key.split(',').map(Number), settings.alarmRepeatMinutes, settings.alarm)
  }, [key, settings.alarmRepeatMinutes, settings.alarm])
}

/**
 * Have Rust watch for time away while one of the person's bets is running,
 * and ask about each stretch on the bets that ran through it. A question on
 * a bet that has stopped running is forgotten.
 */
export function useAwayWatch(live: readonly Bet[], settings: BetSettings): void {
  const running = ownBets(live).filter((bet) => !isPaused(bet) && bet.id !== undefined)
  const ids = running.map((bet) => bet.id!).join(',')
  const seconds = running.length > 0 ? settings.awayMinutes * 60 : 0
  const latest = useRef(running)
  latest.current = running

  useEffect(() => watchAway(seconds), [seconds])
  useEffect(() => keepAwayFor(new Set(ids === '' ? [] : ids.split(','))), [ids])
  useEffect(
    () =>
      onAwayBack((stretch) => {
        for (const bet of latest.current) {
          const part = awayDuring(bet, stretch)
          if (part) noteAway([bet.id!], part)
        }
      }),
    [],
  )
}

/**
 * The part of a stretch away that a bet was running through: none of it
 * before the bet started or last came out of a pause. Null when that leaves
 * nothing.
 */
export function awayDuring(bet: Bet, stretch: Stretch): Stretch | null {
  const since = Math.max(stretch.since, earliestFinish(bet).getTime())
  return stretch.until > since ? { since, until: stretch.until } : null
}
