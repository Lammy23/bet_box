import { describe, expect, it } from 'vitest'
import { type Bet, makeBet } from './bet.ts'
import { giveUpBet } from './bet-machine.ts'
import { makePoolItem, type PoolItem } from './pool-item.ts'
import { waitingForAgent } from './pool-standing.ts'
import { after, duration } from './time.ts'

const t0 = new Date(2026, 10, 16, 9, 0)
const minutes = (count: number) => duration({ minutes: count })
const at = (count: number) => after(t0, minutes(count))
const line = (id: string, more: Partial<PoolItem> = {}): PoolItem => ({ ...makePoolItem({ id, text: id, createdAt: t0, projectId: 'p', kind: 'task' }), ...more })
const agentBet = (id: string, more: Partial<Bet> = {}): Bet => ({ ...makeBet({ id, text: 'x', allocated: minutes(30), startedAt: at(1) }), by: 'agent', agent: 'Claude Code', ...more })
const ids = (pool: PoolItem[], bets: Bet[] = []) => waitingForAgent(pool, new Map(bets.map((bet) => [bet.id!, bet]))).map((item) => item.id)

describe('the tickets waiting for an agent', () => {
  it('are the lines handed over with a time, the longest waiting first', () => {
    expect(ids([line('a'), line('b', { assigned: minutes(30), touchedAt: at(5) }), line('c', { assigned: minutes(15), touchedAt: at(2) })])).toEqual(['c', 'b'])
  })

  it('leave out a line with a live bet on it', () => {
    expect(ids([line('a', { assigned: minutes(30), betId: 'b1' })], [agentBet('b1')])).toEqual([])
  })

  it('leave out a line an agent added until the person hands it over, which makes it theirs', () => {
    expect(ids([line('a', { assigned: minutes(30), addedBy: 'agent' })])).toEqual([])
  })

  it('leave out a line an agent gave up on, until the person hands it over again', () => {
    const gaveUp = giveUpBet(agentBet('b1'), at(10))
    const back = line('a', { assigned: minutes(30), touchedAt: at(0), attempts: 1, lastBetId: 'b1' })
    expect(ids([back], [gaveUp])).toEqual([])
    expect(ids([{ ...back, touchedAt: at(11) }], [gaveUp])).toEqual(['a'])
  })

  it('keep a line the person gave up on themselves', () => {
    const mine: Bet = giveUpBet(makeBet({ id: 'b1', text: 'x', allocated: minutes(30), startedAt: at(1) }), at(10))
    expect(ids([line('a', { assigned: minutes(30), attempts: 1, lastBetId: 'b1' })], [mine])).toEqual(['a'])
  })
})
