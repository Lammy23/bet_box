import { type Bet, hasNotes, isActive } from './bet.ts'
import { startBet } from './bet-machine.ts'
import { isTicket, type PoolItem } from './pool-item.ts'
import type { Duration } from './time.ts'

/**
 * Where a pool line stands, given the bets. There is no status to set:
 * which of these a line is in is worked out from the files each time the
 * vault is read, so a crash half-way cannot leave a line lost.
 *
 * - `open`: it can be bet on. It has no bet, or its bet was given up, or
 *   its bet cannot be found.
 * - `running`: a live bet is on it. It is hidden until that bet ends.
 * - `spent`: its bet was finished, won or in overtime. It is to be removed.
 */
export type PoolStanding = 'open' | 'running' | 'spent'

export function poolStanding(item: PoolItem, bets: ReadonlyMap<string, Bet>): PoolStanding {
  if (item.betId === undefined) return 'open'
  const bet = bets.get(item.betId)
  if (!bet) return 'open'
  if (isActive(bet)) return 'running'
  return bet.outcome === 'gaveUp' ? 'open' : 'spent'
}

/** What reading the vault finds has to be done about a pool line. */
export type PoolSettlement = { action: 'keep'; item: PoolItem } | { action: 'update'; item: PoolItem } | { action: 'remove'; item: PoolItem }

/**
 * Brings a pool line up to date with the bet that was on it.
 *
 * A line whose bet was finished is removed. A line whose bet was given up
 * goes back to the pool: its count of attempts goes up and it remembers
 * that bet, so the next bet on it is the next attempt and brings the notes
 * along. A line whose bet cannot be found goes back as it was. Anything
 * else is kept. Doing this twice changes nothing the second time.
 */
export function settlePoolItem(item: PoolItem, bets: ReadonlyMap<string, Bet>): PoolSettlement {
  if (item.betId === undefined) return { action: 'keep', item }
  const bet = bets.get(item.betId)
  const { betId: _, ...released } = item
  if (!bet) return { action: 'update', item: released }
  if (isActive(bet)) return { action: 'keep', item }
  if (bet.outcome !== 'gaveUp') return { action: 'remove', item }
  return { action: 'update', item: { ...released, attempts: (item.attempts ?? 0) + 1, lastBetId: item.betId } }
}

/** The lines that can be bet on now: the pool as it is shown. */
export function openPool(pool: Iterable<PoolItem>, bets: ReadonlyMap<string, Bet>): PoolItem[] {
  return [...pool].filter((item) => poolStanding(item, bets) === 'open')
}

/** A project's open tickets: its pool lines that have a kind and can be bet on now. */
export function openTickets(projectId: string, pool: Iterable<PoolItem>, bets: ReadonlyMap<string, Bet>): PoolItem[] {
  return openPool(pool, bets).filter((item) => item.projectId === projectId && isTicket(item))
}

/**
 * The lines waiting for an agent, the longest waiting first: lines the
 * person handed over with a time, that can be bet on now. A line an agent
 * gave up on stops waiting until the person hands it over again, so an
 * agent that keeps failing does not keep taking it. A line an agent added
 * waits only once the person has handed it over, which makes it theirs.
 */
export function waitingForAgent(pool: Iterable<PoolItem>, bets: ReadonlyMap<string, Bet>): PoolItem[] {
  return openPool(pool, bets)
    .filter((item) => {
      if (item.assigned === undefined || item.addedBy === 'agent') return false
      const last = item.lastBetId === undefined ? undefined : bets.get(item.lastBetId)
      const agentGaveUp = last !== undefined && last.by === 'agent' && last.outcome === 'gaveUp' && last.finishedAt !== undefined
      return !agentGaveUp || item.touchedAt.getTime() > last.finishedAt!.getTime()
    })
    .sort((a, b) => a.touchedAt.getTime() - b.touchedAt.getTime())
}

/** Which attempt the next bet on a line would be: 1, or one more than the bets on it that were given up. */
export function attemptOf(item: PoolItem): number {
  return (item.attempts ?? 0) + 1
}

/** The heading a ticket's description sits under at the top of its bet's scratchpad. */
export const TICKET_HEADING = '## Ticket'

/**
 * The bet made on a pool line. It carries the line's text, project and
 * kind. Its scratchpad starts with the notes of the last attempt when there
 * was one, or else with the line's description under a "Ticket" heading.
 */
export function betOnPoolItem(item: PoolItem, allocated: Duration, now: Date, lastAttempt?: Bet): Bet {
  const description = (item.description ?? '').trim()
  const notes = lastAttempt && hasNotes(lastAttempt) ? lastAttempt.notes : description === '' ? undefined : `${TICKET_HEADING}\n${description}\n`
  const bet = startBet({
    text: item.text,
    allocated,
    now,
    projectId: item.projectId,
    previousBetId: item.lastBetId,
    attempt: attemptOf(item),
    notes,
  })
  if (item.id !== undefined) bet.poolId = item.id
  if (item.kind !== undefined) bet.ticketKind = item.kind
  return bet
}

/** The pool line while a bet runs on it: it names the bet, and is hidden. */
export function heldBy(item: PoolItem, betId: string): PoolItem {
  return { ...item, betId }
}
