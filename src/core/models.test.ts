import { describe, expect, it } from 'vitest'
import { betFromJson, betToJson, hasNotes, makeBet, type Bet } from './bet.ts'
import { finishBet, giveUpBet, retryBet, startBet } from './bet-machine.ts'
import { DEFAULT_SETTINGS, HARD_MAX_BET, SETTINGS_VERSION, settingsFromJson, settingsToJson } from './bet-settings.ts'
import { poolItemMatching, suggestBets, suggestFromPool } from './bet-suggestions.ts'
import { isFaded, makePoolItem, poolItemFromJson, poolItemToJson, type PoolItem } from './pool-item.ts'
import { hasNextBet, makeProject, projectFromJson, projectToJson, withNextBet, withNotes } from './project.ts'
import { after, duration, writeDate } from './time.ts'

// The cases of test/bets/domain/models_test.dart, with the same inputs and
// the same expected values. Two things differ on purpose, as the plan says:
// a project's `parked` switch is now one of three states, and the name of
// an iOS Shortcut is no longer a setting.
const t0 = new Date(2026, 8, 19, 10)
const minutes = (count: number) => duration({ minutes: count })
const days = (count: number) => duration({ days: count })

describe('Project', () => {
  it('round-trips json with and without a next bet', () => {
    const project = withNextBet(makeProject({ id: 'p', name: 'Rocket', goal: 'Reach orbit', createdAt: t0 }), '  buy tubing ', minutes(20))
    expect(hasNextBet(project)).toBe(true)
    expect(project.nextBetText).toBe('buy tubing')
    expect(projectFromJson('p', projectToJson(project))).toEqual(project)

    const cleared = withNextBet(project, '  ', minutes(5))
    expect(hasNextBet(cleared)).toBe(false)
    expect(cleared.nextBetAllocated).toBeUndefined()
    expect('nextBetText' in projectToJson(cleared)).toBe(false)
    expect(projectFromJson('p', projectToJson(cleared))).toEqual(cleared)
  })

  it('copyWith keeps the next bet and can park', () => {
    const project = withNextBet(makeProject({ id: 'p', name: 'Rocket', createdAt: t0 }), 'x', null)
    const parked = { ...project, state: 'parked' as const, goal: 'g' }
    expect(parked.state).toBe('parked')
    expect(parked.goal).toBe('g')
    expect(parked.nextBetText).toBe('x')
  })

  it('notes round-trip json and outlive edits, parking and next bets', () => {
    const project = makeProject({ id: 'p', name: 'Rocket', createdAt: t0, notes: '## Links\n- repo' })
    expect(hasNotes(project)).toBe(true)
    expect(projectFromJson('p', projectToJson(project))).toEqual(project)
    expect({ ...project, name: 'R', state: 'parked' as const }.notes).toBe('## Links\n- repo')
    expect(withNextBet(project, 'buy tubing', null).notes).toBe('## Links\n- repo')
    expect(withNextBet(project, null, null).notes).toBe('## Links\n- repo')

    const cleared = withNotes(project, null)
    expect(hasNotes(cleared)).toBe(false)
    expect('notes' in projectToJson(cleared)).toBe(false)
    expect(hasNotes(makeProject({ id: 'p', name: 'R', createdAt: t0, notes: '  ' }))).toBe(false)
  })

  it('reads the web app\'s parked switch as a state', () => {
    const fromWeb = { name: 'Rocket', goal: '', createdAt: writeDate(t0) }
    expect(projectFromJson('p', { ...fromWeb, parked: true }).state).toBe('parked')
    expect(projectFromJson('p', { ...fromWeb, parked: false }).state).toBe('live')
    expect(projectFromJson('p', fromWeb).state).toBe('live')
    expect(projectFromJson('p', { ...fromWeb, parked: true, state: 'done' }).state).toBe('done')
    expect('parked' in projectToJson(projectFromJson('p', { ...fromWeb, parked: true }))).toBe(false)
  })
})

describe('PoolItem', () => {
  it('fades after the configured time and round-trips json', () => {
    const item = makePoolItem({ id: 'i', text: 'Sort the garage', createdAt: t0, touchedAt: t0 })
    expect(isFaded(item, after(t0, days(29)), days(30))).toBe(false)
    expect(isFaded(item, after(t0, days(31)), days(30))).toBe(true)
    expect(poolItemFromJson('i', poolItemToJson(item))).toEqual(item)
    const touched = { ...item, touchedAt: after(t0, days(40)) }
    expect(isFaded(touched, after(t0, days(41)), days(30))).toBe(false)
  })

  it('a missing touchedAt falls back to createdAt', () => {
    const item = poolItemFromJson('i', { text: 'x', createdAt: writeDate(t0) })
    expect(item.touchedAt).toEqual(t0)
  })

  it('round-trips the fields a ticket has', () => {
    const ticket: PoolItem = {
      id: 'i',
      text: 'Overtime colour is too close to the gold',
      createdAt: t0,
      touchedAt: t0,
      projectId: 'p',
      kind: 'bug',
      description: 'Seen on a live card in the brand theme.',
      assigned: minutes(25),
      addedBy: 'agent',
      betId: 'b9',
      attempts: 2,
      lastBetId: 'b8',
    }
    expect(poolItemFromJson('i', poolItemToJson(ticket))).toEqual(ticket)
    expect(poolItemFromJson('i', { text: 'x', createdAt: writeDate(t0), kind: 'epic', attempts: 0 })).toEqual(makePoolItem({ id: 'i', text: 'x', createdAt: t0 }))
  })
})

describe('BetSettings', () => {
  it('defaults, json round-trip and clamping', () => {
    const settings = DEFAULT_SETTINGS
    expect(settings.maxBet).toBe(duration({ hours: 1 }))
    expect(settings.focusOnStart).toBe(true)
    expect(settings.projectLimit).toBe(4)
    expect(settingsFromJson(settingsToJson(settings))).toEqual(settings)

    const wild = settingsFromJson({ maxBetSeconds: 999999, projectLimit: 0, poolFadeDays: 1000, ledgerWindow: 1, shortcutName: 'Bet timer' })
    expect(wild.maxBet).toBe(HARD_MAX_BET)
    expect(wild.projectLimit).toBe(1)
    expect(wild.poolFadeDays).toBe(365)
    expect(wild.ledgerWindow).toBe(5)
    // The iOS Shortcut went with the phone: its name is read past and not kept.
    expect('shortcutName' in wild).toBe(false)
    expect(settingsFromJson({})).toEqual(settings)
  })

  it('the old 8h default loads as the new 1h one; a chosen 8h stays', () => {
    expect(settingsFromJson({ maxBetSeconds: 8 * 3600 }).maxBet).toBe(duration({ hours: 1 }))
    expect(settingsFromJson({ maxBetSeconds: 2 * 3600 }).maxBet).toBe(duration({ hours: 2 }))
    const chosen = { ...DEFAULT_SETTINGS, maxBet: duration({ hours: 8 }), focusOnStart: false }
    expect(settingsToJson(chosen).version).toBe(SETTINGS_VERSION)
    expect(settingsFromJson(settingsToJson(chosen))).toEqual(chosen)
  })
})

describe('Bet notes', () => {
  it('round-trip through json and stay out of it when empty', () => {
    const bet = makeBet({
      id: 'b',
      text: 'set up dev containers',
      allocated: minutes(45),
      startedAt: t0,
      notes: '- step: read the docs\n  - problem: invite expired',
    })
    expect(hasNotes(bet)).toBe(true)
    expect(betFromJson('b', betToJson(bet))).toEqual(bet)
    const none = withNotes(bet, null)
    expect(hasNotes(none)).toBe(false)
    expect('notes' in betToJson(none)).toBe(false)
  })

  it('a retry starts from the notes of the attempt before it', () => {
    const first: Bet = {
      ...giveUpBet(startBet({ text: 'fork repo', allocated: minutes(20), now: t0 }), after(t0, minutes(5))),
      id: 'a',
      notes: '- problem: no reply',
    }
    const again = retryBet(first, after(t0, minutes(6)))
    expect(again.notes).toBe('- problem: no reply')
    expect(again.attempt).toBe(2)
    expect(startBet({ text: 'x', allocated: minutes(1), now: t0, notes: '  ' }).notes).toBeUndefined()
  })
})

describe('suggestFromPool', () => {
  const old = after(t0, days(-90))
  const pool = [
    makePoolItem({ id: 'p1', text: 'Fix the bike brakes', createdAt: t0, touchedAt: t0 }),
    makePoolItem({ id: 'p2', text: 'Call the dentist', createdAt: t0, touchedAt: t0 }),
    makePoolItem({ id: 'p3', text: 'Learn the NATO alphabet', createdAt: old, touchedAt: old }),
  ]
  const bets = [finishBet(startBet({ text: 'fix the bike brakes', allocated: minutes(40), now: t0 }), after(t0, minutes(55)))]

  it('matches pool lines, faded ones included, with their history', () => {
    const bike = suggestFromPool('bike', pool, bets)
    expect(bike.map((s) => s.text)).toEqual(['Fix the bike brakes'])
    expect(bike[0].history!.lastAllocated).toBe(minutes(40))
    expect(bike[0].history!.lastActual).toBe(minutes(55))
    expect(suggestFromPool('nato', pool, bets).map((s) => s.text)).toEqual(['Learn the NATO alphabet'])
    const dentist = suggestFromPool('dentist', pool, bets)
    expect(dentist).toHaveLength(1)
    expect(dentist[0].history).toBeNull()
  })

  it('suggests nothing for a blank query or an exact match', () => {
    expect(suggestFromPool('  ', pool, bets)).toEqual([])
    expect(suggestFromPool('call the dentist', pool, bets)).toEqual([])
  })

  it('a line typed out in full is found, whatever the case', () => {
    expect(poolItemMatching(' fix the BIKE brakes ', pool)!.id).toBe('p1')
    expect(poolItemMatching('fix', pool)).toBeNull()
    expect(poolItemMatching('', pool)).toBeNull()
  })
})

describe('suggestBets', () => {
  const bet = (text: string, hoursAgo: number, allocated = 30, actual?: number) => {
    const start = after(t0, duration({ hours: -hoursAgo }))
    const made = startBet({ text, allocated: minutes(allocated), now: start })
    return actual === undefined ? made : finishBet(made, after(start, minutes(actual)))
  }

  const bets = [bet('Finish the Figma mockup', 50, 60, 72), bet('Finish the Figma mockup', 5, 70), bet('Read chapter 3', 20, 30, 25), bet('Sort the garage', 100, 30, 40)]

  it('with a blank query lists distinct texts, most recent first, with last outcome', () => {
    const list = suggestBets('', bets)
    expect(list.map((s) => s.text)).toEqual(['Finish the Figma mockup', 'Read chapter 3', 'Sort the garage'])
    const figma = list[0]
    expect(figma.times).toBe(2)
    expect(figma.lastAllocated).toBe(minutes(70))
    expect(figma.lastActual).toBe(minutes(72))
  })

  it('filters fuzzily and hides an exact match of what is being typed', () => {
    expect(suggestBets('figma', bets).map((s) => s.text)).toEqual(['Finish the Figma mockup'])
    expect(suggestBets('garge', bets).map((s) => s.text)).toEqual(['Sort the garage'])
    expect(suggestBets('Read chapter 3', bets)).toEqual([])
    expect(suggestBets('zzzz', bets)).toEqual([])
  })

  it('respects the limit', () => {
    expect(suggestBets('', bets, 2)).toHaveLength(2)
  })

  it('a pasted link or any long query with regex characters does not throw', () => {
    const link = '[notes](https://d2l.ucalgary.ca/d2l/le/content/770483/viewcontent/7719032/view)'
    const withLink = [...bets, bet(`Read ${link}`, 1, 30, 10)]
    expect(suggestBets(link, withLink).map((s) => s.text)).toEqual([`Read ${link}`])
    expect(suggestBets(`Read ${link}`, withLink), 'exact match is hidden').toEqual([])
    expect(suggestBets('(((((((((((((((((((((((((((((((((((', withLink)).toEqual([])
    expect(suggestBets('[x](y', withLink), 'short queries are matched loosely').toEqual([])
  })
})
