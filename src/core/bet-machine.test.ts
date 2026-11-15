import { describe, expect, it } from 'vitest'
import { betFromJson, betOutcomeFromName, betToJson, elapsed, isActive, isFinished, isOvertime, isPaused, overrun, remaining, type Bet } from './bet.ts'
import { countAway, earliestFinish, finishBet, giveUpBet, pauseBet, resumeBet, retryBet, startBet } from './bet-machine.ts'
import { after, duration, writeDate } from './time.ts'

// The cases of test/bets/domain/bet_machine_test.dart, with the same inputs
// and the same expected values, and after them the rules that are new here.
const t0 = new Date(2026, 8, 19, 10, 0)
const at = (minutes: number, seconds = 0) => after(t0, duration({ minutes, seconds }))
const minutes = (count: number) => duration({ minutes: count })

describe('start', () => {
  it('creates an active, unpaused bet with the trimmed text', () => {
    const bet = startBet({ text: '  finish the mockup ', allocated: minutes(45), now: t0, projectId: 'p1' })
    expect(bet.text).toBe('finish the mockup')
    expect(isActive(bet)).toBe(true)
    expect(isPaused(bet)).toBe(false)
    expect(bet.attempt).toBe(1)
    expect(bet.projectId).toBe('p1')
    expect(remaining(bet, t0)).toBe(minutes(45))
  })

  it('rejects blank text and non-positive estimates', () => {
    expect(() => startBet({ text: '  ', allocated: minutes(5), now: t0 })).toThrow(RangeError)
    expect(() => startBet({ text: 'x', allocated: 0, now: t0 })).toThrow(RangeError)
  })
})

describe('timing', () => {
  it('remaining counts down and goes negative in overtime', () => {
    const bet = startBet({ text: 'read', allocated: minutes(30), now: t0 })
    expect(remaining(bet, at(10))).toBe(minutes(20))
    expect(isOvertime(bet, at(29, 59))).toBe(false)
    expect(isOvertime(bet, at(30, 1))).toBe(true)
    expect(remaining(bet, at(35))).toBe(minutes(-5))
  })

  it('a clock that runs behind the start never yields negative elapsed time', () => {
    const bet = startBet({ text: 'read', allocated: minutes(30), now: t0 })
    expect(elapsed(bet, after(t0, minutes(-5)))).toBe(0)
  })
})

describe('pause and resume', () => {
  it('paused time is excluded from elapsed time', () => {
    let bet = startBet({ text: 'read', allocated: minutes(30), now: t0 })
    bet = pauseBet(bet, at(10))
    expect(isPaused(bet)).toBe(true)
    expect(bet.pauseCount).toBe(1)
    // While paused the clock stands still.
    expect(elapsed(bet, at(25))).toBe(minutes(10))
    bet = resumeBet(bet, at(25))
    expect(isPaused(bet)).toBe(false)
    expect(bet.pausedTotal).toBe(minutes(15))
    expect(elapsed(bet, at(30))).toBe(minutes(15))
    expect(remaining(bet, at(30))).toBe(minutes(15))
  })

  it('pausing twice or resuming a running bet is a no-op', () => {
    let bet = startBet({ text: 'read', allocated: minutes(30), now: t0 })
    expect(resumeBet(bet, at(1))).toBe(bet)
    bet = pauseBet(bet, at(10))
    expect(pauseBet(bet, at(12))).toBe(bet)
  })
})

describe('finish', () => {
  it('within the estimate is won, with the actual recorded', () => {
    const bet = startBet({ text: 'read', allocated: minutes(30), now: t0 })
    const done = finishBet(bet, at(20))
    expect(done.outcome).toBe('won')
    expect(done.actual).toBe(minutes(20))
    expect(done.finishedAt).toEqual(at(20))
    expect(isFinished(done)).toBe(true)
    expect(overrun(done)).toBe(0)
    // Elapsed is frozen at the recorded actual afterwards.
    expect(elapsed(done, at(60))).toBe(minutes(20))
  })

  it('after the estimate is done in overtime, with the overrun', () => {
    const bet = startBet({ text: 'read', allocated: minutes(30), now: t0 })
    const done = finishBet(bet, at(42))
    expect(done.outcome).toBe('overtime')
    expect(overrun(done)).toBe(minutes(12))
  })

  it('exactly on the estimate counts as won', () => {
    const bet = startBet({ text: 'read', allocated: minutes(30), now: t0 })
    expect(finishBet(bet, at(30)).outcome).toBe('won')
  })

  it('finishing while paused closes the pause and does not count it', () => {
    let bet = startBet({ text: 'read', allocated: minutes(30), now: t0 })
    bet = pauseBet(bet, at(10))
    const done = finishBet(bet, at(50))
    expect(done.outcome).toBe('won')
    expect(done.actual).toBe(minutes(10))
    expect(isPaused(done)).toBe(false)
    expect(done.pausedTotal).toBe(minutes(40))
  })

  it('finishing a finished bet is a no-op', () => {
    const bet = startBet({ text: 'read', allocated: minutes(30), now: t0 })
    const done = finishBet(bet, at(20))
    expect(finishBet(done, at(25))).toBe(done)
    expect(giveUpBet(done, at(25))).toBe(done)
    expect(pauseBet(done, at(25))).toBe(done)
  })
})

describe('give up and retry', () => {
  it('give up records the outcome and the time spent', () => {
    const bet = startBet({ text: 'read', allocated: minutes(30), now: t0 })
    const gone = giveUpBet(bet, at(12))
    expect(gone.outcome).toBe('gaveUp')
    expect(gone.actual).toBe(minutes(12))
  })

  it('retry links back, bumps the attempt and keeps the project', () => {
    const bet: Bet = { ...startBet({ text: 'read', allocated: minutes(30), now: t0, projectId: 'p' }), id: 'b1' }
    const gone = giveUpBet(bet, at(12))
    const again = retryBet(gone, at(60))
    expect(again.text).toBe('read')
    expect(again.allocated).toBe(minutes(30))
    expect(again.attempt).toBe(2)
    expect(again.previousBetId).toBe('b1')
    expect(again.projectId).toBe('p')
    expect(isActive(again)).toBe(true)
    const shorter = retryBet(gone, at(60), minutes(20))
    expect(shorter.allocated).toBe(minutes(20))
  })
})

describe('json', () => {
  it('round-trips every field, including nulls', () => {
    let bet = startBet({ text: 'read', allocated: minutes(30), now: t0, projectId: 'p' })
    bet = pauseBet(bet, at(5))
    bet = resumeBet(bet, at(7))
    bet = { ...finishBet(bet, at(40)), id: 'b1', artifact: 'obsidian://x', previousBetId: 'b0', attempt: 2 }
    const back = betFromJson('b1', betToJson(bet))
    expect(back).toEqual(bet)

    const active: Bet = { ...startBet({ text: 'x', allocated: minutes(1), now: t0 }), id: 'a' }
    const json = betToJson(active)
    expect('finishedAt' in json).toBe(false)
    expect('outcome' in json).toBe(false)
    expect(betFromJson('a', json)).toEqual(active)
  })

  it('tolerates numbers arriving as doubles or strings', () => {
    const bet = betFromJson('x', { text: 't', allocatedSeconds: 1800.0, startedAt: writeDate(t0), attempt: '3' })
    expect(bet.allocated).toBe(minutes(30))
    expect(bet.attempt).toBe(3)
    expect(bet.startedAt).toEqual(t0)
  })

  it('unknown outcome names read as null', () => {
    expect(betOutcomeFromName('nope')).toBeUndefined()
    expect(betOutcomeFromName(null)).toBeUndefined()
    expect(betOutcomeFromName('overtime')).toBe('overtime')
  })

  it('round-trips the fields that are new here', () => {
    const bet: Bet = {
      ...startBet({ text: 'fix the colour', allocated: minutes(20), now: t0, projectId: 'p' }),
      id: 'b2',
      ticketKind: 'bug',
      poolId: 'pool-1',
      by: 'agent',
      agent: 'Claude Code',
    }
    expect(betFromJson('b2', betToJson(bet))).toEqual(bet)
    expect(betFromJson('b3', { text: 't', ticketKind: 'epic', by: 'someone' })).not.toHaveProperty('ticketKind')
    expect(betFromJson('b3', { text: 't', ticketKind: 'epic', by: 'someone' })).not.toHaveProperty('by')
  })
})

describe('new: the last resume is remembered', () => {
  it('resuming records when, and a bet never paused has no such moment', () => {
    let bet = startBet({ text: 'read', allocated: minutes(30), now: t0 })
    expect(bet.resumedAt).toBeUndefined()
    expect(earliestFinish(bet)).toEqual(t0)
    bet = resumeBet(pauseBet(bet, at(5)), at(8))
    expect(bet.resumedAt).toEqual(at(8))
    expect(earliestFinish(bet)).toEqual(at(8))
  })

  it('finishing while paused does not count as going on from there', () => {
    const paused = pauseBet(startBet({ text: 'read', allocated: minutes(30), now: t0 }), at(10))
    expect(finishBet(paused, at(50)).resumedAt).toBeUndefined()
    expect(giveUpBet(paused, at(50)).resumedAt).toBeUndefined()
    const again = pauseBet(resumeBet(paused, at(12)), at(20))
    expect(finishBet(again, at(50)).resumedAt).toEqual(at(12))
  })
})

describe('new: a finish at an earlier time', () => {
  const bet = startBet({ text: 'read', allocated: minutes(30), now: t0 })

  it('records the finish then, with the outcome the clock gave then', () => {
    // Done is pressed at 40 minutes, for work that was finished ten minutes before.
    const done = finishBet(bet, at(40), at(30))
    expect(done.finishedAt).toEqual(at(30))
    expect(done.actual).toBe(minutes(30))
    expect(done.outcome).toBe('won')
    expect(finishBet(bet, at(40)).outcome).toBe('overtime')
    expect(finishBet(bet, at(40), at(31)).outcome).toBe('overtime')
  })

  it('is the same as now when no earlier time is given, or a later one is', () => {
    expect(finishBet(bet, at(20), at(20))).toEqual(finishBet(bet, at(20)))
    expect(finishBet(bet, at(20), at(25))).toEqual(finishBet(bet, at(20)))
  })

  it('goes back no further than the start', () => {
    const done = finishBet(bet, at(20), after(t0, minutes(-5)))
    expect(done.finishedAt).toEqual(t0)
    expect(done.actual).toBe(0)
  })

  it('goes back no further than the last resume, so recorded pauses stay true', () => {
    const resumed = resumeBet(pauseBet(bet, at(10)), at(15))
    const done = finishBet(resumed, at(40), at(12))
    expect(done.finishedAt).toEqual(at(15))
    expect(done.pausedTotal).toBe(minutes(5))
    expect(done.pauseCount).toBe(1)
    expect(done.actual).toBe(minutes(10))
  })

  it('takes back a pause that began after the finish', () => {
    // Paused at 25, and Done pressed at 40 for work that was finished at 20.
    const paused = pauseBet(bet, at(25))
    const done = finishBet(paused, at(40), at(20))
    expect(done.finishedAt).toEqual(at(20))
    expect(done.actual).toBe(minutes(20))
    expect(done.pauseCount).toBe(0)
    expect(done.pausedTotal).toBe(0)
    expect(done.pausedAt).toBeUndefined()
  })

  it('keeps a pause that was already open at the finish', () => {
    const paused = pauseBet(bet, at(10))
    const done = finishBet(paused, at(40), at(30))
    expect(done.finishedAt).toEqual(at(30))
    expect(done.actual).toBe(minutes(10))
    expect(done.pauseCount).toBe(1)
    expect(done.pausedTotal).toBe(minutes(20))
  })
})

describe('new: time away counted as a pause', () => {
  const bet = startBet({ text: 'read', allocated: minutes(30), now: t0 })

  it('takes the time away out of the working time and records one pause', () => {
    // Away from 14 minutes in until 37 minutes in.
    const counted = countAway(bet, at(14), at(37))
    expect(counted.pausedTotal).toBe(minutes(23))
    expect(counted.pauseCount).toBe(1)
    expect(elapsed(counted, at(40))).toBe(minutes(17))
    expect(remaining(counted, at(40))).toBe(minutes(13))
    expect(isPaused(counted)).toBe(false)
    expect(counted.resumedAt).toEqual(at(37))
  })

  it('leaves the bet as it was when the time is kept', () => {
    expect(elapsed(bet, at(40))).toBe(minutes(40))
  })

  it('counts no time from before the start or the last resume', () => {
    expect(countAway(bet, after(t0, minutes(-10)), at(5)).pausedTotal).toBe(minutes(5))
    const resumed = resumeBet(pauseBet(bet, at(10)), at(20))
    const counted = countAway(resumed, at(15), at(30))
    expect(counted.pausedTotal).toBe(minutes(20))
    expect(counted.pauseCount).toBe(2)
  })

  it('changes nothing for a paused bet, a finished one or a stretch with no length', () => {
    const paused = pauseBet(bet, at(10))
    expect(countAway(paused, at(12), at(20))).toBe(paused)
    const done = finishBet(bet, at(20))
    expect(countAway(done, at(5), at(10))).toBe(done)
    expect(countAway(bet, at(10), at(10))).toBe(bet)
    expect(countAway(bet, at(10), at(5))).toBe(bet)
  })
})
