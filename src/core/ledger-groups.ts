import type { Bet, BetOutcome } from './bet.ts'
import type { Duration } from './time.ts'

/** How a stretch of the ledger is folded. */
export type LedgerSpan = 'day' | 'week' | 'month'

/**
 * Finished bets that share a day, a week or a month. Days are shown in
 * full; weeks and months fold into a one-line summary until opened, so the
 * ledger stays short however long it gets.
 */
export interface LedgerGroup {
  span: LedgerSpan
  /**
   * Local midnight of the first and the last day covered. A week or month
   * that borders a finer span is cut short there, so its range says exactly
   * which days it holds.
   */
  first: Date
  last: Date
  /** Newest first. */
  bets: Bet[]
}

export function groupKey(group: LedgerGroup): string {
  return `${group.span}:${group.first.getFullYear()}-${group.first.getMonth() + 1}-${group.first.getDate()}`
}

export function countOutcome(group: LedgerGroup, outcome: BetOutcome): number {
  return group.bets.filter((bet) => bet.outcome === outcome).length
}

/** Working time across the group, bets that were given up included. */
export function worked(group: LedgerGroup): Duration {
  return group.bets.reduce((sum, bet) => sum + (bet.actual ?? 0), 0)
}

const day = (moment: Date) => new Date(moment.getFullYear(), moment.getMonth(), moment.getDate())
const shifted = (from: Date, days: number) => new Date(from.getFullYear(), from.getMonth(), from.getDate() + days)

/**
 * Groups finished bets, newest first, by age: the last `recentDays` days
 * one group to a day, then one group to a week (Monday first) for `weeks`
 * weeks, then one to a month.
 */
export function groupLedger(finished: readonly Bet[], now: Date, recentDays = 7, weeks = 12): LedgerGroup[] {
  const today = day(now)
  const recentFrom = shifted(today, -(recentDays - 1))
  const weeksFrom = shifted(today, -7 * weeks)
  const lastWeekDay = shifted(recentFrom, -1)
  const lastMonthDay = shifted(weeksFrom, -1)

  const groups: LedgerGroup[] = []
  for (const bet of finished) {
    if (!bet.finishedAt) continue
    const on = day(bet.finishedAt)
    let span: LedgerSpan
    let first: Date
    let last: Date
    if (on >= recentFrom) {
      span = 'day'
      first = on
      last = on
    } else if (on >= weeksFrom) {
      span = 'week'
      // Monday is the first day of a week. getDay() counts from Sunday.
      const monday = shifted(on, -((on.getDay() + 6) % 7))
      const sunday = shifted(monday, 6)
      first = monday < weeksFrom ? weeksFrom : monday
      last = sunday > lastWeekDay ? lastWeekDay : sunday
    } else {
      span = 'month'
      const monthEnd = new Date(on.getFullYear(), on.getMonth() + 1, 0)
      first = new Date(on.getFullYear(), on.getMonth(), 1)
      last = monthEnd > lastMonthDay ? lastMonthDay : monthEnd
    }
    const current = groups[groups.length - 1]
    if (current && current.span === span && current.first.getTime() === first.getTime()) current.bets.push(bet)
    else groups.push({ span, first, last, bets: [bet] })
  }
  return groups
}

// The program's words are English, so the names of days and months are written out here.
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

const shortMonth = (date: Date) => MONTHS[date.getMonth()].slice(0, 3)
const dayAndMonth = (date: Date) => `${date.getDate()} ${shortMonth(date)}`

/** "Sat 19 Sep", with the year when it is not this one. */
export function dayLabel(date: Date, now: Date): string {
  const label = `${WEEKDAYS[date.getDay()]} ${dayAndMonth(date)}`
  return date.getFullYear() === now.getFullYear() ? label : `${label} ${date.getFullYear()}`
}

/** "6 – 12 Oct", "29 Sep – 5 Oct" or "August", with the year when it is not this one. */
export function groupLabel(group: LedgerGroup, now: Date): string {
  const { first, last } = group
  const year = last.getFullYear() === now.getFullYear() ? '' : ` ${last.getFullYear()}`
  if (group.span === 'month') return `${MONTHS[first.getMonth()]}${year}`
  if (first.getTime() === last.getTime()) return `${WEEKDAYS[first.getDay()]} ${dayAndMonth(first)}${year}`
  const from = first.getMonth() === last.getMonth() ? String(first.getDate()) : dayAndMonth(first)
  return `${from} – ${dayAndMonth(last)}${year}`
}
