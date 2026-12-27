import { describe, expect, it } from 'vitest'
import { formatClock, formatDelta, formatRemaining, formatShort, parseDuration, readTrailingTime } from './durations.ts'
import { duration } from './time.ts'

// The cases of test/bets/domain/durations_test.dart, with the same inputs and the same expected values.
describe('parseDuration', () => {
  it('reads the ways people type an estimate', () => {
    expect(parseDuration('45')).toBe(duration({ minutes: 45 }))
    expect(parseDuration('45m')).toBe(duration({ minutes: 45 }))
    expect(parseDuration('45 min')).toBe(duration({ minutes: 45 }))
    expect(parseDuration('90 minutes')).toBe(duration({ minutes: 90 }))
    expect(parseDuration('1h')).toBe(duration({ hours: 1 }))
    expect(parseDuration('2 hours')).toBe(duration({ hours: 2 }))
    expect(parseDuration('1h30')).toBe(duration({ hours: 1, minutes: 30 }))
    expect(parseDuration('1h 30m')).toBe(duration({ hours: 1, minutes: 30 }))
    expect(parseDuration('1.5h')).toBe(duration({ minutes: 90 }))
    expect(parseDuration('30s')).toBe(duration({ seconds: 30 }))
    expect(parseDuration('2m 30s')).toBe(duration({ minutes: 2, seconds: 30 }))
    expect(parseDuration('1:30')).toBe(duration({ hours: 1, minutes: 30 }))
    expect(parseDuration('0:05:30')).toBe(duration({ minutes: 5, seconds: 30 }))
    expect(parseDuration('  25M ')).toBe(duration({ minutes: 25 }))
  })

  it('rejects nonsense, zero and stray words', () => {
    expect(parseDuration('')).toBeNull()
    expect(parseDuration('abc')).toBeNull()
    expect(parseDuration('0')).toBeNull()
    expect(parseDuration('0m')).toBeNull()
    expect(parseDuration('45 x')).toBeNull()
    expect(parseDuration('1h and 30m')).toBeNull()
    expect(parseDuration('10 20')).toBeNull()
  })
})

describe('formatting', () => {
  it('formatShort', () => {
    expect(formatShort(duration({ hours: 1, minutes: 30 }))).toBe('1h 30m')
    expect(formatShort(duration({ minutes: 45 }))).toBe('45m')
    expect(formatShort(duration({ seconds: 30 }))).toBe('30s')
    expect(formatShort(duration({ minutes: 2, seconds: 5 }))).toBe('2m 5s')
    expect(formatShort(duration({ hours: 2, seconds: 5 }))).toBe('2h')
    expect(formatShort(0)).toBe('0s')
    expect(formatShort(duration({ minutes: -7 }))).toBe('7m')
  })

  it('formatClock and formatRemaining', () => {
    expect(formatClock(duration({ minutes: 12, seconds: 34 }))).toBe('12:34')
    expect(formatClock(duration({ hours: 1, minutes: 2, seconds: 3 }))).toBe('1:02:03')
    expect(formatClock(duration({ seconds: 5 }))).toBe('00:05')
    expect(formatRemaining(duration({ minutes: 12, seconds: 34 }))).toBe('12:34')
    expect(formatRemaining(duration({ minutes: -1, seconds: -10 }))).toBe('+01:10')
    expect(formatRemaining(0)).toBe('00:00')
  })

  it('formatDelta', () => {
    expect(formatDelta(duration({ minutes: 52 }), duration({ minutes: 45 }))).toBe('+7m')
    expect(formatDelta(duration({ minutes: 40 }), duration({ minutes: 45 }))).toBe('-5m')
    expect(formatDelta(duration({ minutes: 45, seconds: 20 }), duration({ minutes: 45 }))).toBe('on time')
    expect(formatDelta(duration({ hours: 2 }), duration({ minutes: 45 }))).toBe('+1h 15m')
  })
})

describe('readTrailingTime', () => {
  const read = (typed: string) => {
    const found = readTrailingTime(typed)
    return found && [formatShort(found.time), found.words]
  }

  it.each([
    ['beat hackent tutorial in 15 mins', '15m', 'beat hackent tutorial'],
    ['write the parser in 1h30', '1h 30m', 'write the parser'],
    ['write it in 1.5 hours', '1h 30m', 'write it'],
    ['log in in 5m', '5m', 'log in'],
    ['write it in an hour', '1h', 'write it'],
    ['write it in half an hour', '30m', 'write it'],
    ['Write It IN 15 M ', '15m', 'Write It'],
    ['write it in Half An Hour', '30m', 'write it'],
    ['write it in 15 min', '15m', 'write it'],
  ])('%s', (typed, time, words) => {
    expect(read(typed)).toEqual([time, words])
  })

  it.each(['fix the bug in 2', 'translate it in 2 languages', 'explain it in 5 minutes to Sam', 'in 15 mins', 'write it in 15 mi', 'meet in 1:30', 'write it in 0m', 'sleep 15m', ''])('reads no time in "%s"', (typed) => {
    expect(readTrailingTime(typed)).toBeNull()
  })

  it('gives the phrase as it was typed', () => {
    expect(readTrailingTime('write it  In  15 Mins')?.phrase).toBe('In  15 Mins')
  })
})
