import { describe, expect, it } from 'vitest'
import { type Bet, makeBet } from '../core/bet.ts'
import { MINUTE } from '../core/time.ts'
import { answeredAway, awayFor, awayLength, awayQuestion, clockTime, keepAwayFor, noteAway } from './away.ts'
import { awayDuring, ownRunning, pillBetOf, pillState } from './being-there.ts'

const T0 = new Date(2026, 10, 15, 14, 0)
const at = (minutes: number) => new Date(T0.getTime() + minutes * MINUTE)

function bet(id: string, fields: Partial<Bet> = {}): Bet {
  return makeBet({ id, text: `Bet ${id}`, allocated: 25 * MINUTE, startedAt: T0, ...fields })
}

describe('the question after time away', () => {
  it('says how long and since when, in whole minutes and the time of day', () => {
    const stretch = { since: at(2).getTime(), until: at(25).getTime() }
    expect(awayLength(stretch)).toBe('23m')
    expect(clockTime(at(2))).toBe('14:02')
    expect(awayQuestion(stretch)).toBe('Away 23m, since 14:02. Count it as a pause?')
  })

  it('never says an away of nothing', () => {
    expect(awayLength({ since: at(0).getTime(), until: at(0).getTime() + 20_000 })).toBe('1m')
  })

  it('waits on each bet that ran through it, one stretch after another, until answered', () => {
    const first = { since: at(1).getTime(), until: at(10).getTime() }
    const second = { since: at(20).getTime(), until: at(30).getTime() }
    noteAway(['a', 'b'], first)
    noteAway(['a'], second)
    expect(awayFor('a')).toEqual(first)
    expect(awayFor('b')).toEqual(first)
    answeredAway('a')
    expect(awayFor('a')).toEqual(second)
    answeredAway('a')
    expect(awayFor('a')).toBeNull()
    expect(awayFor('b')).toEqual(first)
  })

  it('reaches back no further than the bet started or last resumed', () => {
    const stretch = { since: at(-6).getTime(), until: at(3).getTime() }
    expect(awayDuring(bet('x'), stretch)).toEqual({ since: at(0).getTime(), until: at(3).getTime() })
    expect(awayDuring(bet('y', { resumedAt: at(2) }), stretch)).toEqual({ since: at(2).getTime(), until: at(3).getTime() })
    expect(awayDuring(bet('z', { startedAt: at(4) }), stretch)).toBeNull()
    expect(awayDuring(bet('w'), { since: at(1).getTime(), until: at(9).getTime() })).toEqual({ since: at(1).getTime(), until: at(9).getTime() })
  })

  it('is forgotten on a bet that stops running', () => {
    noteAway(['c', 'd'], { since: at(1).getTime(), until: at(10).getTime() })
    keepAwayFor(new Set(['d']))
    expect(awayFor('c')).toBeNull()
    expect(awayFor('d')).not.toBeNull()
    keepAwayFor(new Set())
    expect(awayFor('d')).toBeNull()
    expect(awayFor(undefined)).toBeNull()
  })
})

describe('the bet the pill and the keys from any program act on', () => {
  const running = bet('running')
  const paused = bet('paused', { pausedAt: at(5), pauseCount: 1 })
  const agentSoon = bet('agent-soon', { by: 'agent', agent: 'Claude Code', allocated: 10 * MINUTE })
  const agentLate = bet('agent-late', { by: 'agent', agent: 'Claude Code', allocated: 40 * MINUTE })

  it("is the person's running bet, then their paused one", () => {
    expect(ownRunning([paused, agentSoon, running])?.id).toBe('running')
    expect(ownRunning([agentSoon, paused])?.id).toBe('paused')
    expect(ownRunning([agentSoon])).toBeUndefined()
    expect(pillBetOf([agentSoon, paused, running], at(1))?.id).toBe('running')
  })

  it("is the agent's bet that runs out soonest when only agents' bets are live", () => {
    expect(pillBetOf([agentLate, agentSoon], at(1))?.id).toBe('agent-soon')
    expect(pillBetOf([], at(1))).toBeUndefined()
  })

  it('is told to the pill without its notes, and not at all while the pill is off or parks a thought', () => {
    const noted = bet('noted', { notes: '- step: a long scratchpad' })
    const told = pillState('clock', noted, null)
    expect(told.mode).toBe('clock')
    expect(told.bet).toMatchObject({ id: 'noted', text: 'Bet noted', allocatedSeconds: 1500 })
    expect(told.bet).not.toHaveProperty('notes')
    expect(pillState('off', noted, null)).toEqual({ mode: 'off', bet: null, away: null })
    expect(pillState('clock', undefined, null)).toEqual({ mode: 'off', bet: null, away: null })
    expect(pillState('park', noted, { since: 1, until: 2 })).toEqual({ mode: 'park', bet: null, away: null })
  })
})
