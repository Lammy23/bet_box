import type { Bet } from './bet.ts'
import { fuzzyFilter } from './fuzzy.ts'
import type { PoolItem } from './pool-item.ts'
import type { Duration } from './time.ts'

/**
 * A past bet's text offered while composing, with what happened last time.
 *
 * Seeing "last time: bet 45m, took 1h 5m" next to a suggestion is the
 * forecast being checked at the moment it matters.
 */
export interface BetSuggestion {
  text: string
  times: number
  lastAllocated: Duration
  lastActual: Duration | null
  lastAt: Date
}

/**
 * A pool line offered while composing. `history` is set when the same text
 * was bet on before, so the old estimate can come along with the pick.
 */
export interface PoolSuggestion {
  item: PoolItem
  text: string
  history: BetSuggestion | null
}

/** Where the composer draws its suggestions from. */
export type SuggestionSource = 'pool' | 'history'

const key = (text: string) => text.trim().toLowerCase()

/**
 * Distinct bet texts from the ledger, most recent first, filtered by
 * `query` with loose matching when it is not blank.
 */
export function suggestBets(query: string, bets: Iterable<Bet>, limit = 5): BetSuggestion[] {
  const suggestions = [...history(bets).values()].sort((a, b) => b.lastAt.getTime() - a.lastAt.getTime())
  const trimmed = query.trim()
  if (trimmed === '') return suggestions.slice(0, limit)
  return filterLoosely(trimmed, suggestions, (suggestion) => suggestion.text, limit)
}

/**
 * Pool lines matching `query`, best match first, each with its history if
 * it was bet on before. Faded lines are included: the pool promises they
 * stay findable. A blank query suggests nothing.
 */
export function suggestFromPool(query: string, pool: Iterable<PoolItem>, bets: Iterable<Bet>, limit = 5): PoolSuggestion[] {
  const trimmed = query.trim()
  if (trimmed === '') return []
  const items = [...pool].filter((item) => item.text.trim() !== '').sort((a, b) => b.touchedAt.getTime() - a.touchedAt.getTime())
  const matches = filterLoosely(trimmed, items, (item) => item.text, limit)
  if (matches.length === 0) return []
  const past = history(bets)
  return matches.map((item) => ({ item, text: item.text, history: past.get(key(item.text)) ?? null }))
}

/**
 * The pool line whose text is exactly `text`, ignoring case and the spaces
 * round it, so typing a pool line out in full still uses it up.
 */
export function poolItemMatching(text: string, pool: Iterable<PoolItem>): PoolItem | null {
  const wanted = key(text)
  if (wanted === '') return null
  for (const item of pool) {
    if (key(item.text) === wanted) return item
  }
  return null
}

function history(bets: Iterable<Bet>): Map<string, BetSuggestion> {
  const byText = new Map<string, Bet[]>()
  for (const bet of bets) {
    const text = key(bet.text)
    if (text === '') continue
    const group = byText.get(text)
    if (group) group.push(bet)
    else byText.set(text, [bet])
  }
  const suggestions = new Map<string, BetSuggestion>()
  for (const [text, group] of byText) {
    group.sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
    const latest = group[0]
    const lastFinished = group.find((bet) => bet.actual !== undefined)
    suggestions.set(text, {
      text: latest.text,
      times: group.length,
      lastAllocated: latest.allocated,
      lastActual: lastFinished?.actual ?? null,
      lastAt: latest.startedAt,
    })
  }
  return suggestions
}

/**
 * A query longer than this is matched as plain text, not loosely. It is
 * nearly always something pasted, such as a link, and a person pasting a
 * link expects exactly that link.
 */
const LOOSE_LIMIT = 32

/**
 * The filter both sources share. An exact match of what is being typed is
 * left out, since picking it would change nothing.
 */
function filterLoosely<T>(query: string, items: readonly T[], textOf: (item: T) => string, limit: number): T[] {
  const lower = query.toLowerCase()
  const notExact = (item: T) => key(textOf(item)) !== lower
  if (query.length > LOOSE_LIMIT) {
    return items
      .filter((item) => textOf(item).toLowerCase().includes(lower))
      .filter(notExact)
      .slice(0, limit)
  }
  return fuzzyFilter(query, items, (item) => textOf(item).trim())
    .slice(0, limit)
    .filter(notExact)
}
