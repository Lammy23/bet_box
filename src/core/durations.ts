import { type Duration, duration, inMinutes, inSeconds, SECOND } from './time.ts'

/** Reading and writing the lengths of time a bet is made with. */

// Longer spellings of a unit come first, so "hours" is not read as "h" and then "ours".
const PART = /(\d+(?:\.\d+)?)\s*(hours|hour|hrs|hr|h|minutes|minute|mins|min|m|seconds|second|secs|sec|s)?/gi
const CLOCK = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/

/**
 * Reads what a person types for an estimate.
 *
 * Takes `45`, `45m`, `1h`, `1h30`, `1h 30m`, `1.5h`, `90 min`, `2 hours`,
 * `30s` and clock forms such as `1:30` (hours and minutes) or `0:05:00`. A
 * bare number is minutes. Gives null when nothing sensible was typed or the
 * result is no time at all.
 */
export function parseDuration(input: string): Duration | null {
  const text = input.trim().toLowerCase()
  if (text === '') return null

  const clock = CLOCK.exec(text)
  if (clock) {
    const length = duration({ hours: Number(clock[1]), minutes: Number(clock[2]), seconds: clock[3] === undefined ? 0 : Number(clock[3]) })
    return length > 0 ? length : null
  }

  let seconds = 0
  let consumed = 0
  let sawBareNumber = false
  for (const match of text.matchAll(PART)) {
    const value = Number.parseFloat(match[1])
    if (Number.isNaN(value)) return null
    const unit = match[2]?.toLowerCase()
    if (unit === undefined) {
      // A bare number after an hours part means minutes ("1h30"), and so does one by itself.
      if (sawBareNumber) return null
      sawBareNumber = true
      seconds += value * 60
    } else if (unit.startsWith('h')) {
      seconds += value * 3600
    } else if (unit.startsWith('m')) {
      seconds += value * 60
    } else {
      seconds += value
    }
    consumed += match[0].length
  }
  // Anything left over that is not a space means the text was not a length of time.
  const leftover = text.replace(PART, '').trim()
  if (consumed === 0 || leftover !== '') return null
  const rounded = Math.round(seconds)
  return rounded > 0 ? rounded * SECOND : null
}

export interface TrailingTime {
  /** The sentence without the time. */
  words: string
  time: Duration
  /** The time as typed, with its "in": "in 15 mins". */
  phrase: string
}

// The last "in" of a sentence, with words before it.
const TRAILING = /^(.*\S)\s+(in\s+(.+))$/i

/**
 * The time a sentence ends with, as in "write the parser in 1h30". The
 * length needs a unit, so "fix the bug in 2" has no time in it.
 */
export function readTrailingTime(input: string): TrailingTime | null {
  const match = TRAILING.exec(input.trim())
  if (!match) return null
  const [, words, phrase, tail] = match
  const said = tail.toLowerCase().replace(/\s+/g, ' ')
  const length = said === 'an hour' ? '1h' : said === 'half an hour' ? '30m' : /[a-z]/.test(said) ? said : null
  const time = length === null ? null : parseDuration(length)
  return time === null ? null : { words, time, phrase }
}

function split(length: Duration): { h: number; m: number; s: number } {
  const total = Math.abs(inSeconds(length))
  return { h: Math.floor(total / 3600), m: Math.floor((total % 3600) / 60), s: total % 60 }
}

/** `1h 30m`, `45m`, `30s`, `1h`. Seconds are shown only when the whole length is under an hour. */
export function formatShort(length: Duration): string {
  const { h, m, s } = split(length)
  const parts: string[] = []
  if (h > 0) parts.push(`${h}h`)
  if (m > 0) parts.push(`${m}m`)
  if (s > 0 && h === 0) parts.push(`${s}s`)
  return parts.length === 0 ? '0s' : parts.join(' ')
}

/** `12:34` under an hour, `1:02:03` from an hour up. Never negative. */
export function formatClock(length: Duration): string {
  const { h, m, s } = split(length)
  const mm = String(m).padStart(2, '0')
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

/** The countdown as a card shows it: `12:34` while time remains, `+01:10` once the bet is in overtime. */
export function formatRemaining(remaining: Duration): string {
  const clock = formatClock(remaining)
  return remaining < 0 ? `+${clock}` : clock
}

/** `+7m` for a bet that ran seven minutes over, `-3m` for one that finished three minutes early, `on time` when equal to the minute. */
export function formatDelta(actual: Duration, allocated: Duration): string {
  const delta = actual - allocated
  if (inMinutes(delta) === 0 && Math.abs(inSeconds(delta)) < 60) return 'on time'
  return `${delta < 0 ? '-' : '+'}${formatShort(delta)}`
}
