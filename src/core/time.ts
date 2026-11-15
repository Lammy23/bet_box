/**
 * Lengths of time. A length is a number of milliseconds, so that taking one
 * moment from another gives one. Files keep whole seconds: `inSeconds` drops
 * what is left over, as the web app did.
 */
export type Duration = number

export const SECOND: Duration = 1000
export const MINUTE: Duration = 60 * SECOND
export const HOUR: Duration = 60 * MINUTE
export const DAY: Duration = 24 * HOUR

/** A length from its parts: `duration({ hours: 1, minutes: 30 })`. */
export function duration(parts: { days?: number; hours?: number; minutes?: number; seconds?: number; milliseconds?: number }): Duration {
  return (parts.days ?? 0) * DAY + (parts.hours ?? 0) * HOUR + (parts.minutes ?? 0) * MINUTE + (parts.seconds ?? 0) * SECOND + (parts.milliseconds ?? 0)
}

/** Whole seconds, towards zero. */
export function inSeconds(length: Duration): number {
  return Math.trunc(length / SECOND)
}

/** Whole minutes, towards zero. */
export function inMinutes(length: Duration): number {
  return Math.trunc(length / MINUTE)
}

/** The moment `length` after `moment`, or before it for a negative length. */
export function after(moment: Date, length: Duration): Date {
  return new Date(moment.getTime() + length)
}

/** How long from one moment to another. Negative when `to` is the earlier. */
export function between(from: Date, to: Date): Duration {
  return to.getTime() - from.getTime()
}

/** Reads a whole number from a file, tolerating one written with a decimal point or as text. */
export function readInt(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value)
  if (typeof value === 'string' && /^[+-]?\d+$/.test(value.trim())) return Number.parseInt(value, 10)
  return fallback
}

/** Dates are kept as UTC ISO 8601 strings. */
export function readDate(value: unknown): Date | undefined {
  if (typeof value !== 'string' || value === '') return undefined
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? undefined : date
}

export function writeDate(date: Date): string {
  return date.toISOString()
}

/** Text from a file, or nothing when the field is absent. */
export function readText(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined
  return typeof value === 'string' ? value : String(value)
}
