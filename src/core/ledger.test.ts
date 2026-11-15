import { describe, expect, it } from 'vitest'
import { makeBet, type Bet, type BetOutcome } from './bet.ts'
import { finishBet, giveUpBet, startBet } from './bet-machine.ts'
import { countOutcome, dayLabel, groupKey, groupLabel, groupLedger, worked } from './ledger-groups.ts'
import { agentBets, describeEstimateRun, estimateRun, ledgerNumbers, ledgerStats, ownBets } from './ledger-stats.ts'
import { after, duration } from './time.ts'

const minutes = (count: number) => duration({ minutes: count })

// The cases of test/bets/domain/ledger_stats_test.dart, with the same inputs and the same expected values.
describe('ledger stats', () => {
  const t0 = new Date(2026, 8, 1, 9)

  /** A finished bet started `index` hours after t0, taking `actual` minutes against an estimate of `allocated` minutes. */
  const finished = (index: number, allocated: number, actual: number, gaveUp = false, more: Partial<Bet> = {}): Bet => {
    const start = after(t0, duration({ hours: index }))
    const bet = startBet({ text: `bet ${index}`, allocated: minutes(allocated), now: start })
    const end = after(start, minutes(actual))
    return { ...(gaveUp ? giveUpBet(bet, end) : finishBet(bet, end)), id: `b${index}`, ...more }
  }

  it('empty ledger has zero counts and no medians', () => {
    const stats = ledgerStats([])
    expect(stats.counted).toBe(0)
    expect(stats.won).toBe(0)
    expect(stats.medianRatio).toBeNull()
    expect(stats.medianOverrun).toBeNull()
  })

  it('counts outcomes and ignores active bets', () => {
    const active = startBet({ text: 'live', allocated: minutes(5), now: t0 })
    const stats = ledgerStats([finished(0, 30, 20), finished(1, 30, 45), finished(2, 30, 10, true), active])
    expect(stats.counted).toBe(3)
    expect(stats.won).toBe(1)
    expect(stats.overtime).toBe(1)
    expect(stats.gaveUp).toBe(1)
    expect(stats.finished).toBe(2)
  })

  it('median ratio covers won and overtime bets, median overrun only overtime', () => {
    const stats = ledgerStats([
      finished(0, 30, 30), // 1.0
      finished(1, 30, 45), // 1.5, +15m
      finished(2, 30, 60), // 2.0, +30m
      finished(3, 30, 5, true), // ignored
    ])
    expect(stats.medianRatio).toBe(1.5)
    expect(stats.medianOverrun).toBe(duration({ minutes: 22, seconds: 30 }))
  })

  it('the window keeps only the most recently finished bets', () => {
    const bets = Array.from({ length: 10 }, (_, i) => finished(i, 30, i < 5 ? 10 : 40))
    const stats = ledgerStats(bets, 5)
    expect(stats.counted).toBe(5)
    // The five most recent (indices 5..9) all ran over.
    expect(stats.overtime).toBe(5)
    expect(stats.won).toBe(0)
    const wide = ledgerStats(bets, 20)
    expect(wide.won).toBe(5)
    expect(wide.overtime).toBe(5)
  })

  it('even-length medians average the middle pair', () => {
    const stats = ledgerStats([finished(0, 10, 10), finished(1, 10, 20)])
    expect(stats.medianRatio).toBe(1.5)
  })

  describe('new: numbers that leave out agents\' bets', () => {
    const agent = { by: 'agent', agent: 'Claude Code' } as const
    const bets = [finished(0, 30, 30), finished(1, 30, 30), finished(2, 30, 90, false, agent), finished(3, 30, 120, false, agent), finished(4, 30, 5, true, agent)]

    it('tells the person\'s bets from the agents\'', () => {
      expect(ownBets(bets).map((bet) => bet.id)).toEqual(['b0', 'b1'])
      expect(agentBets(bets).map((bet) => bet.id)).toEqual(['b2', 'b3', 'b4'])
    })

    it('keeps an agent\'s overruns out of the person\'s forecast', () => {
      const { yours, agents } = ledgerNumbers(bets)
      expect(yours.counted).toBe(2)
      expect(yours.medianRatio).toBe(1)
      expect(yours.overtime).toBe(0)
      expect(agents.counted).toBe(3)
      expect(agents.medianRatio).toBe(3.5)
      expect(agents.overtime).toBe(2)
      expect(agents.gaveUp).toBe(1)
      // All of them together would have said 2.
      expect(ledgerStats(bets).medianRatio).toBe(2)
    })

    it('gives each a window of its own', () => {
      const many = [...Array.from({ length: 6 }, (_, i) => finished(i, 30, 30)), ...Array.from({ length: 6 }, (_, i) => finished(10 + i, 30, 60, false, agent))]
      const { yours, agents } = ledgerNumbers(many, 5)
      expect(yours.counted).toBe(5)
      expect(agents.counted).toBe(5)
    })
  })

  describe('new: how a project\'s estimates run', () => {
    const inProject = (index: number, allocated: number, actual: number, more: Partial<Bet> = {}) => finished(index, allocated, actual, false, { projectId: 'capstone', ...more })

    it('is the median of actual over estimate across the project\'s finished bets', () => {
      const bets = [inProject(0, 30, 30), inProject(1, 30, 42), inProject(2, 30, 42), inProject(3, 30, 60), inProject(4, 30, 45)]
      expect(estimateRun(bets, 'capstone')).toBe(1.4)
      expect(describeEstimateRun('Capstone', 1.4)).toBe('In Capstone, bets take about 1.4× the estimate.')
    })

    it('says nothing until the project has five finished bets of the person\'s own', () => {
      const four = [inProject(0, 30, 60), inProject(1, 30, 60), inProject(2, 30, 60), inProject(3, 30, 60)]
      expect(estimateRun(four, 'capstone')).toBeNull()
      expect(estimateRun([...four, finished(4, 30, 60, true, { projectId: 'capstone' })], 'capstone'), 'a bet given up is not a finished one').toBeNull()
      expect(estimateRun([...four, inProject(4, 30, 60, { by: 'agent' })], 'capstone'), 'an agent\'s bet is not the person\'s').toBeNull()
      expect(estimateRun([...four, finished(4, 30, 60, false, { projectId: 'other' })], 'capstone'), 'a bet in another project does not count').toBeNull()
      expect(estimateRun([...four, inProject(4, 30, 60)], 'capstone')).toBe(2)
    })

    it('says nothing when estimates hold, between 0.9 and 1.1', () => {
      const run = (actual: number) =>
        estimateRun(
          Array.from({ length: 5 }, (_, i) => inProject(i, 100, actual)),
          'capstone',
        )
      expect(run(100)).toBeNull()
      expect(run(90)).toBeNull()
      expect(run(110)).toBeNull()
      expect(run(80)).toBe(0.8)
      expect(run(120)).toBe(1.2)
    })

    it('looks only at the last bets in the window', () => {
      const bets = [...Array.from({ length: 5 }, (_, i) => inProject(i, 30, 90)), ...Array.from({ length: 5 }, (_, i) => inProject(10 + i, 30, 45))]
      expect(estimateRun(bets, 'capstone', 5)).toBe(1.5)
    })
  })
})

// The cases of test/bets/domain/ledger_groups_test.dart, with the same inputs and the same expected values.
describe('ledger groups', () => {
  // A Saturday. Seven days back is Sunday 13 Sep; twelve weeks back is Saturday 27 Jun.
  const now = new Date(2026, 8, 19, 10)

  const done = (id: string, at: Date, outcome: BetOutcome = 'won'): Bet =>
    makeBet({ id, text: id, allocated: minutes(30), startedAt: after(at, minutes(-20)), finishedAt: at, outcome, actual: minutes(20) })

  it('the last seven days by day, then weeks, then months', () => {
    const bets = [
      done('today', new Date(2026, 8, 19, 9)),
      done('sun', new Date(2026, 8, 13, 18)),
      done('sat', new Date(2026, 8, 12, 18)),
      done('mon', new Date(2026, 8, 7, 8), 'overtime'),
      done('prev-sun', new Date(2026, 8, 6, 8), 'gaveUp'),
      done('edge', new Date(2026, 5, 27, 8)),
      done('june-late', new Date(2026, 5, 26, 8)),
      done('june-early', new Date(2026, 5, 3, 8)),
      done('may', new Date(2026, 4, 30, 8)),
    ]
    const groups = groupLedger(bets, now)
    expect(groups.map((g) => g.span)).toEqual(['day', 'day', 'week', 'week', 'week', 'month', 'month'])
    expect(groups.map((g) => g.bets.map((b) => b.id).join(','))).toEqual(['today', 'sun', 'sat,mon', 'prev-sun', 'edge', 'june-late,june-early', 'may'])
    expect(groups.map((g) => groupLabel(g, now))).toEqual(['Sat 19 Sep', 'Sun 13 Sep', '7 – 12 Sep', '31 Aug – 6 Sep', '27 – 28 Jun', 'June', 'May'])
    const week = groups[2]
    expect(countOutcome(week, 'won')).toBe(1)
    expect(countOutcome(week, 'overtime')).toBe(1)
    expect(countOutcome(week, 'gaveUp')).toBe(0)
    expect(worked(week)).toBe(minutes(40))
    expect(new Set(groups.map(groupKey)).size).toBe(groups.length)
  })

  it('a month from another year says so', () => {
    const groups = groupLedger([done('old', new Date(2025, 11, 3))], now)
    expect(groups).toHaveLength(1)
    expect(groups[0].span).toBe('month')
    expect(groupLabel(groups[0], now)).toBe('December 2025')
  })

  it('nothing finished, nothing grouped', () => {
    expect(groupLedger([], now)).toEqual([])
  })

  it('a day says its year when it is not this one', () => {
    expect(dayLabel(new Date(2026, 8, 19), now)).toBe('Sat 19 Sep')
    expect(dayLabel(new Date(2025, 11, 3), now)).toBe('Wed 3 Dec 2025')
  })
})
