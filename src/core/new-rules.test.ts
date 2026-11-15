import { describe, expect, it } from 'vitest'
import { hasNotes, type Bet } from './bet.ts'
import { finishBet, giveUpBet, startBet } from './bet-machine.ts'
import { isTicket, makePoolItem, type PoolItem } from './pool-item.ts'
import { betOnPoolItem, heldBy, openPool, openTickets, poolStanding, settlePoolItem } from './pool-standing.ts'
import { canGoLive, finishProject, liveProjects, makeProject, parkProject, projectFromJson, projectToJson, reopenProject, unparkProject, withNextBet } from './project.ts'
import { after, duration } from './time.ts'

// Rules that are new in the native program and have no case in the web app's tests.
const t0 = new Date(2026, 10, 15, 9)
const minutes = (count: number) => duration({ minutes: count })
const at = (count: number) => after(t0, minutes(count))

describe('a project\'s three states', () => {
  const project = withNextBet(makeProject({ id: 'p', name: 'Rocket', goal: 'Reach orbit', createdAt: t0, notes: '## Links' }), 'buy tubing', minutes(20))

  it('is live when made, and can be parked and brought back', () => {
    expect(project.state).toBe('live')
    const parked = parkProject(project)
    expect(parked.state).toBe('parked')
    expect(unparkProject(parked)).toEqual(project)
    expect(unparkProject(project)).toBe(project)
    expect(parkProject(parked)).toBe(parked)
  })

  it('is done with a closing line, and keeps its notes and its next bet', () => {
    const done = finishProject(project, '  github.com/x/rocket  ', at(60))
    expect(done.state).toBe('done')
    expect(done.completedAt).toEqual(at(60))
    expect(done.closing).toBe('github.com/x/rocket')
    expect(done.notes).toBe('## Links')
    expect(done.nextBetText).toBe('buy tubing')
    expect(projectFromJson('p', projectToJson(done))).toEqual(done)
  })

  it('can be finished with nothing to say, and from parked', () => {
    const done = finishProject(parkProject(project), '  ', at(60))
    expect(done.state).toBe('done')
    expect('closing' in done).toBe(false)
  })

  it('can be brought back: live again, with the closing line gone', () => {
    const back = reopenProject(finishProject(project, 'shipped', at(60)))
    expect(back).toEqual(project)
    expect(reopenProject(project)).toBe(project)
  })

  it('is not finished twice, parked or unparked once done', () => {
    const done = finishProject(project, 'shipped', at(60))
    expect(finishProject(done, 'again', at(90))).toBe(done)
    expect(parkProject(done)).toBe(done)
    expect(unparkProject(done)).toBe(done)
  })

  it('stops counting toward the live limit once parked or done', () => {
    const named = (id: string) => makeProject({ id, name: id, createdAt: t0 })
    const projects = [named('a'), named('b'), parkProject(named('c')), finishProject(named('d'), '', at(1))]
    expect(liveProjects(projects).map((p) => p.id)).toEqual(['a', 'b'])
    expect(canGoLive(projects, 2)).toBe(false)
    expect(canGoLive(projects, 3)).toBe(true)
    expect(canGoLive([finishProject(named('a'), '', at(1)), named('b')], 2)).toBe(true)
  })
})

describe('where a pool line stands, given the bets', () => {
  const line: PoolItem = makePoolItem({ id: 'i', text: 'Fix the overtime colour', createdAt: t0 })
  const live: Bet = { ...startBet({ text: line.text, allocated: minutes(20), now: at(1) }), id: 'b1', poolId: 'i' }
  const betsOf = (...bets: Bet[]) => new Map(bets.map((bet) => [bet.id!, bet]))

  it('is open with no bet on it', () => {
    expect(poolStanding(line, betsOf())).toBe('open')
    expect(settlePoolItem(line, betsOf())).toEqual({ action: 'keep', item: line })
  })

  it('is hidden while a live bet is on it, paused or not', () => {
    const held = heldBy(line, 'b1')
    expect(held.betId).toBe('b1')
    expect(poolStanding(held, betsOf(live))).toBe('running')
    expect(settlePoolItem(held, betsOf(live))).toEqual({ action: 'keep', item: held })
    expect(openPool([held, makePoolItem({ id: 'j', text: 'other', createdAt: t0 })], betsOf(live)).map((item) => item.id)).toEqual(['j'])
  })

  it('is removed once its bet is finished, won or in overtime', () => {
    const held = heldBy(line, 'b1')
    for (const end of [10, 45]) {
      const done = finishBet(live, at(end))
      expect(poolStanding(held, betsOf(done))).toBe('spent')
      expect(settlePoolItem(held, betsOf(done)).action).toBe('remove')
    }
  })

  it('comes back when its bet is given up, as the next attempt', () => {
    const held = heldBy(line, 'b1')
    const gone = giveUpBet(live, at(12))
    expect(poolStanding(held, betsOf(gone))).toBe('open')
    const settled = settlePoolItem(held, betsOf(gone))
    expect(settled.action).toBe('update')
    expect(settled.item).toEqual({ ...line, attempts: 1, lastBetId: 'b1' })
    // Settling again changes nothing: the count does not go up twice.
    expect(settlePoolItem(settled.item, betsOf(gone))).toEqual({ action: 'keep', item: settled.item })
  })

  it('comes back as it was when its bet cannot be found', () => {
    const held = heldBy({ ...line, attempts: 1, lastBetId: 'b0' }, 'lost')
    expect(poolStanding(held, betsOf(live))).toBe('open')
    expect(settlePoolItem(held, betsOf(live))).toEqual({ action: 'update', item: { ...line, attempts: 1, lastBetId: 'b0' } })
  })

  it('a bet on a plain line carries its text and where it came from', () => {
    const bet = betOnPoolItem(line, minutes(25), at(5))
    expect(bet.text).toBe('Fix the overtime colour')
    expect(bet.allocated).toBe(minutes(25))
    expect(bet.poolId).toBe('i')
    expect(bet.attempt).toBe(1)
    expect(hasNotes(bet)).toBe(false)
    expect('ticketKind' in bet).toBe(false)
    expect('projectId' in bet).toBe(false)
  })

  it('a bet on a ticket carries its project and kind, and starts from its description', () => {
    const ticket: PoolItem = { ...line, projectId: 'p', kind: 'bug', description: 'Seen on a live card.\nThe clock should read as overtime at a glance.\n' }
    expect(isTicket(ticket)).toBe(true)
    expect(isTicket(line)).toBe(false)
    const bet = betOnPoolItem(ticket, minutes(25), at(5))
    expect(bet.projectId).toBe('p')
    expect(bet.ticketKind).toBe('bug')
    expect(bet.notes).toBe('## Ticket\nSeen on a live card.\nThe clock should read as overtime at a glance.\n')
  })

  it('the next bet on a line that was given up is attempt two and brings the notes along', () => {
    const gone: Bet = { ...giveUpBet(live, at(12)), notes: '- problem: the ember is the accent' }
    const back = settlePoolItem(heldBy({ ...line, description: 'Seen on a live card.' }, 'b1'), betsOf(gone)).item
    const again = betOnPoolItem(back, minutes(30), at(20), gone)
    expect(again.attempt).toBe(2)
    expect(again.previousBetId).toBe('b1')
    expect(again.notes).toBe('- problem: the ember is the accent')
    // With no notes from the last attempt, it starts from the description again.
    expect(betOnPoolItem(back, minutes(30), at(20), giveUpBet(live, at(12))).notes).toBe('## Ticket\nSeen on a live card.\n')
  })

  it('a project lists its open tickets, and not plain lines or ones being worked', () => {
    const ticket = (id: string, more: Partial<PoolItem> = {}): PoolItem => ({ ...makePoolItem({ id, text: id, createdAt: t0 }), projectId: 'p', kind: 'task', ...more })
    const pool = [ticket('a'), ticket('b', { betId: 'b1' }), ticket('c', { projectId: 'q' }), makePoolItem({ id: 'd', text: 'plain', createdAt: t0, projectId: 'p' }), ticket('e', { kind: 'feature' })]
    expect(openTickets('p', pool, betsOf(live)).map((item) => item.id)).toEqual(['a', 'e'])
  })
})

describe('when a finish is recorded, and when the alarm rings', () => {
  const parse = (text: string) => (/^(\d+)m$/.test(text) ? Number(text.slice(0, -1)) * 60_000 : null)

  it('reads nothing or "now" as now, and a length as that long ago', async () => {
    const { finishMoment } = await import('./bet-machine.ts')
    expect(finishMoment('', at(40), parse)).toEqual(at(40))
    expect(finishMoment(' Now ', at(40), parse)).toEqual(at(40))
    expect(finishMoment('10m', at(40), parse)).toEqual(at(30))
    expect(finishMoment('10m ago', at(40), parse)).toEqual(at(30))
    expect(finishMoment('soon', at(40), parse)).toBeNull()
  })

  it('rings when a running bet runs out, pauses taken into account, and never for one that is paused or finished', async () => {
    const { runsOutAt, pauseBet, resumeBet } = await import('./bet-machine.ts')
    const bet = startBet({ text: 'read', allocated: minutes(30), now: t0 })
    expect(runsOutAt(bet)).toEqual(at(30))
    const paused = pauseBet(bet, at(10))
    expect(runsOutAt(paused)).toBeNull()
    expect(runsOutAt(resumeBet(paused, at(15)))).toEqual(at(35))
    expect(runsOutAt(finishBet(bet, at(20)))).toBeNull()
  })

  it('keeps the alarm and the time away among the rules of bets', async () => {
    const { DEFAULT_SETTINGS, settingsFromJson, settingsToJson } = await import('./bet-settings.ts')
    expect(DEFAULT_SETTINGS).toMatchObject({ alarm: true, alarmRepeatMinutes: 10, awayMinutes: 5 })
    const chosen = { ...DEFAULT_SETTINGS, alarm: false, alarmRepeatMinutes: 30, awayMinutes: 0 }
    expect(settingsFromJson(settingsToJson(chosen))).toEqual(chosen)
    expect(settingsFromJson({ alarmRepeatMinutes: 7, awayMinutes: 9999 })).toMatchObject({ alarmRepeatMinutes: 10, awayMinutes: 240 })
  })
})
