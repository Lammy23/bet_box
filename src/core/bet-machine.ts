import { type Bet, elapsed, isActive, isPaused, makeBet } from './bet.ts'
import { between, type Duration } from './time.ts'

/**
 * Every step in the life of a bet, in one place, and each a plain function.
 *
 * A step that makes no sense (pausing a finished bet, resuming a running
 * one, finishing twice) gives the bet back unchanged and does not throw, so
 * a second key press or a stale button cannot spoil anything. Starting a
 * bet with no text or no time does throw: the caller should have had the
 * button disabled.
 */

/** Starts a new bet at `now`. */
export function startBet(start: {
  text: string
  allocated: Duration
  now: Date
  projectId?: string
  previousBetId?: string
  attempt?: number
  notes?: string
}): Bet {
  const text = start.text.trim()
  if (text === '') throw new RangeError('A bet needs a text')
  if (!(start.allocated > 0)) throw new RangeError('A bet needs an estimate longer than nothing')
  const bet = makeBet({ text, allocated: start.allocated, startedAt: start.now, attempt: Math.max(1, start.attempt ?? 1) })
  if (start.projectId !== undefined) bet.projectId = start.projectId
  if (start.previousBetId !== undefined) bet.previousBetId = start.previousBetId
  if ((start.notes ?? '').trim() !== '') bet.notes = start.notes
  return bet
}

export function pauseBet(bet: Bet, now: Date): Bet {
  if (!isActive(bet) || isPaused(bet)) return bet
  return { ...bet, pausedAt: now, pauseCount: bet.pauseCount + 1 }
}

export function resumeBet(bet: Bet, now: Date): Bet {
  if (!isActive(bet) || bet.pausedAt === undefined) return bet
  const { pausedAt, ...running } = bet
  return { ...running, pausedTotal: bet.pausedTotal + Math.max(0, between(pausedAt, now)), resumedAt: now }
}

/**
 * The earliest moment a finish can be recorded at: the bet's start, or the
 * last time it came out of a pause. Any earlier and a pause that was
 * recorded would have to be undone.
 */
export function earliestFinish(bet: Bet): Date {
  return bet.resumedAt ?? bet.startedAt
}

/**
 * The bet as it stood at `at`, a moment no later than `now` and no earlier
 * than `earliestFinish`: running, with a pause that was opened after `at`
 * taken back, or still paused if the pause was already open then.
 */
function asItStood(bet: Bet, at: Date): Bet {
  if (bet.pausedAt === undefined || bet.pausedAt.getTime() <= at.getTime()) return bet
  const { pausedAt: _, ...running } = bet
  return { ...running, pauseCount: Math.max(0, bet.pauseCount - 1) }
}

function clampFinish(bet: Bet, now: Date, at: Date | undefined): Date {
  const earliest = earliestFinish(bet).getTime()
  const wanted = at === undefined ? now.getTime() : at.getTime()
  return new Date(Math.min(Math.max(wanted, earliest), Math.max(now.getTime(), earliest)))
}

/**
 * Ends the bet as done: `won` within the estimate, otherwise `overtime`. An
 * open pause is closed first so it is not counted as work.
 *
 * With `at`, the finish is recorded at that earlier moment, with the
 * outcome the clock gave then, for a bet that was done before Done was
 * pressed. It is kept between `earliestFinish` and `now`.
 */
export function finishBet(bet: Bet, now: Date, at?: Date): Bet {
  if (!isActive(bet)) return bet
  const moment = clampFinish(bet, now, at)
  const running = resumeBet(asItStood(bet, moment), moment)
  const actual = elapsed(running, moment)
  // The resume above was only to close the pause. It is not a point the bet went on from.
  const closed = bet.resumedAt === undefined ? withoutResume(running) : { ...running, resumedAt: bet.resumedAt }
  return { ...closed, finishedAt: moment, actual, outcome: actual <= bet.allocated ? 'won' : 'overtime' }
}

export function giveUpBet(bet: Bet, now: Date): Bet {
  if (!isActive(bet)) return bet
  const running = resumeBet(bet, now)
  const closed = bet.resumedAt === undefined ? withoutResume(running) : { ...running, resumedAt: bet.resumedAt }
  return { ...closed, finishedAt: now, actual: elapsed(running, now), outcome: 'gaveUp' }
}

function withoutResume(bet: Bet): Bet {
  const { resumedAt: _, ...rest } = bet
  return rest
}

/**
 * When a finish is to be recorded, from what was typed in the field that
 * asks: nothing or "now" is now, and a length such as "10m" is that long
 * ago. Null when what was typed is neither.
 */
export function finishMoment(typed: string, now: Date, parse: (text: string) => Duration | null): Date | null {
  const text = typed.trim().toLowerCase()
  if (text === '' || text === 'now') return now
  const ago = parse(text.replace(/\s*ago$/, ''))
  return ago === null ? null : new Date(now.getTime() - ago)
}

/**
 * When the estimate of a running bet runs out, or null for one that is
 * paused or finished: the alarm rings for a clock that is counting.
 */
export function runsOutAt(bet: Bet): Date | null {
  if (!isActive(bet) || isPaused(bet)) return null
  return new Date(bet.startedAt.getTime() + bet.pausedTotal + bet.allocated)
}

/**
 * A fresh bet with the same text, linked to `previous` as the next attempt.
 * The estimate can be changed; left alone, it is the one before. The
 * scratchpad comes along, so the new attempt starts where the last one got
 * stuck. The old bet keeps its own copy.
 */
export function retryBet(previous: Bet, now: Date, allocated?: Duration): Bet {
  const bet = startBet({
    text: previous.text,
    allocated: allocated ?? previous.allocated,
    now,
    projectId: previous.projectId,
    previousBetId: previous.id,
    attempt: previous.attempt + 1,
    notes: previous.notes,
  })
  if (previous.ticketKind !== undefined) bet.ticketKind = previous.ticketKind
  if (previous.poolId !== undefined) bet.poolId = previous.poolId
  return bet
}

/**
 * Counts time away from the keyboard as a pause, after the fact: the time
 * from `from` to `to` comes out of the working time and one pause is
 * recorded. It is for a bet that kept running while nobody was there.
 *
 * Only a running bet can take it. The time counted starts no earlier than
 * the bet's start or its last resume, and a stretch with no length changes
 * nothing.
 */
export function countAway(bet: Bet, from: Date, to: Date): Bet {
  if (!isActive(bet) || isPaused(bet)) return bet
  const start = Math.max(from.getTime(), earliestFinish(bet).getTime())
  const away = to.getTime() - start
  if (!(away > 0)) return bet
  return { ...bet, pausedTotal: bet.pausedTotal + away, pauseCount: bet.pauseCount + 1, resumedAt: to }
}
