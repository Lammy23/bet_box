import { type Bet, isAgentBet, isFinished, overrun } from './bet.ts'
import { type Duration, inSeconds, SECOND } from './time.ts'

/**
 * Numbers over a rolling window of finished bets.
 *
 * A lifetime ratio never recovers from a bad week, so the ledger only ever
 * looks at the last `window` finished bets. The numbers are measurements to
 * read, not a score to push up: there is no total.
 */
export interface LedgerStats {
  window: number
  counted: number
  won: number
  overtime: number
  gaveUp: number
  /** Won and done in overtime together: the bets that were finished. */
  finished: number
  /**
   * The median of actual over estimate across the bets that were finished
   * (won or overtime). 1 means estimates are spot on; 1.3 means work takes
   * about a third longer than bet. Null until a bet has been finished.
   */
  medianRatio: number | null
  /** The median overrun over the overtime bets in the window. Null when there are none. */
  medianOverrun: Duration | null
}

export function ledgerStats(bets: Iterable<Bet>, window = 20): LedgerStats {
  const recent = [...bets].filter(isFinished).sort((a, b) => b.finishedAt!.getTime() - a.finishedAt!.getTime())
  const counted = recent.slice(0, window)
  let won = 0
  let overtime = 0
  let gaveUp = 0
  const ratios: number[] = []
  const overruns: number[] = []
  for (const bet of counted) {
    if (bet.outcome === 'won') won++
    else if (bet.outcome === 'overtime') {
      overtime++
      overruns.push(inSeconds(overrun(bet)))
    } else if (bet.outcome === 'gaveUp') gaveUp++
    if (bet.outcome !== 'gaveUp' && bet.actual !== undefined && bet.allocated > 0) {
      ratios.push(inSeconds(bet.actual) / inSeconds(bet.allocated))
    }
  }
  const overrunMedian = median(overruns)
  return {
    window,
    counted: counted.length,
    won,
    overtime,
    gaveUp,
    finished: won + overtime,
    medianRatio: median(ratios),
    medianOverrun: overrunMedian === null ? null : Math.round(overrunMedian) * SECOND,
  }
}

function median(values: readonly number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b)
  if (sorted.length === 0) return null
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/** The person's own bets: every bet that no agent ran. */
export function ownBets(bets: Iterable<Bet>): Bet[] {
  return [...bets].filter((bet) => !isAgentBet(bet))
}

/** The bets an agent ran. */
export function agentBets(bets: Iterable<Bet>): Bet[] {
  return [...bets].filter(isAgentBet)
}

/**
 * The ledger's numbers, the person's kept apart from the agents'. An
 * agent's overruns must not bend the person's own forecast, so each has a
 * window of its own.
 */
export function ledgerNumbers(bets: Iterable<Bet>, window = 20): { yours: LedgerStats; agents: LedgerStats } {
  const all = [...bets]
  return { yours: ledgerStats(ownBets(all), window), agents: ledgerStats(agentBets(all), window) }
}

/** The fewest finished bets a project needs before anything is said about how its estimates run. */
export const ESTIMATE_RUN_LEAST = 5

/**
 * How a project's estimates run: the median of actual over estimate across
 * the person's own last finished bets in it, the same sum the ledger does.
 * Null while the project has fewer than five such bets, and null when the
 * figure is between 0.9 and 1.1, where there is nothing worth saying.
 */
export function estimateRun(bets: Iterable<Bet>, projectId: string, window = 20): number | null {
  const stats = ledgerStats(
    ownBets(bets).filter((bet) => bet.projectId === projectId),
    window,
  )
  if (stats.finished < ESTIMATE_RUN_LEAST || stats.medianRatio === null) return null
  const ratio = Math.round(stats.medianRatio * 10) / 10
  return ratio >= 0.9 && ratio <= 1.1 ? null : ratio
}

/** "In Capstone, bets take about 1.4× the estimate." */
export function describeEstimateRun(projectName: string, ratio: number): string {
  return `In ${projectName}, bets take about ${ratio.toFixed(1)}× the estimate.`
}
