import { describe, expect, it } from 'vitest'
import type { Bet } from '../core/bet.ts'
import { finishBet, giveUpBet, pauseBet, startBet } from '../core/bet-machine.ts'
import { DEFAULT_SETTINGS } from '../core/bet-settings.ts'
import { makePoolItem } from '../core/pool-item.ts'
import { betOnPoolItem } from '../core/pool-standing.ts'
import { makeProject } from '../core/project.ts'
import { after, duration } from '../core/time.ts'
import { readBetFile, writeBetFile, writePoolFile, writeProjectFile } from '../core/vault-file.ts'
import { MemoryFiles } from './files.ts'
import { finishedBets, finishedOn, liveBets, poolLines, projectsIn, VaultStore } from './store.ts'

const t0 = new Date(2026, 10, 15, 14, 32, 5)
const minutes = (count: number) => duration({ minutes: count })
const at = (count: number) => after(t0, minutes(count))
/** Let the reports of changes on disk be heard. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

const bet = (id: string, text: string, more: Partial<Bet> = {}): Bet => ({ ...startBet({ text, allocated: minutes(30), now: t0 }), id, ...more })

async function opened(seed: Record<string, string> = {}) {
  const files = new MemoryFiles('Test vault', seed, () => t0)
  const store = await VaultStore.open(files, () => t0)
  store.watch()
  return { files, store }
}

describe('opening a vault', () => {
  it('reads every bet, project and pool line, and the settings', async () => {
    const { store } = await opened({
      'bets/2026-11/a.md': writeBetFile(bet('b1', 'Read chapter 3')),
      'bets/2026-11/b.md': writeBetFile(finishBet(bet('b2', 'Sort the garage'), at(20))),
      'projects/rocket.md': writeProjectFile(makeProject({ id: 'rocket', name: 'Rocket', createdAt: t0 })),
      'pool/call.md': writePoolFile(makePoolItem({ id: 'p1', text: 'Call the dentist', createdAt: t0 })),
      'settings.json': '{ "projectLimit": 6, "mine": true }',
      'AGENTS.md': 'not the program\'s',
    })
    const state = store.getState()
    expect(state.name).toBe('Test vault')
    expect(liveBets(state).map((b) => b.id)).toEqual(['b1'])
    expect(finishedBets(state).map((b) => b.id)).toEqual(['b2'])
    expect(finishedOn(state, t0).map((b) => b.id)).toEqual(['b2'])
    expect(projectsIn(state, 'live').map((p) => p.name)).toEqual(['Rocket'])
    expect(poolLines(state).map((p) => p.text)).toEqual(['Call the dentist'])
    expect(state.settings).toEqual({ ...DEFAULT_SETTINGS, projectLimit: 6 })
    expect(state.faults).toEqual([])
  })

  it('names a file it cannot use, with what is wrong and on which line, and loads the rest', async () => {
    const good = writeBetFile(bet('b1', 'Read chapter 3'))
    const { store } = await opened({
      'bets/2026-11/good.md': good,
      'bets/2026-11/broken.md': good.replace('id: b1', 'id: b2').replace(/startedAt: .*/, 'startedAt: yesterday'),
      'pool/empty.md': '   \n',
      'settings.json': '{ nope',
    })
    const state = store.getState()
    expect([...state.bets.keys()]).toEqual(['b1'])
    expect(state.faults.map((fault) => fault.path)).toEqual(['bets/2026-11/broken.md', 'pool/empty.md', 'settings.json'])
    expect(state.faults[0]).toMatchObject({ line: 5, message: expect.stringContaining('"startedAt" is not a date') })
    expect(state.settings).toEqual(DEFAULT_SETTINGS)
  })

  it('reports a second file with an id that is taken, and keeps the first', async () => {
    const { store } = await opened({
      'bets/a.md': writeBetFile(bet('same', 'first')),
      'bets/b.md': writeBetFile(bet('same', 'second')),
    })
    const state = store.getState()
    expect(state.bets.get('same')!.text).toBe('first')
    expect(state.faults).toHaveLength(1)
    expect(state.faults[0]).toMatchObject({ path: 'bets/b.md', message: expect.stringContaining('bets/a.md') })
  })

  it('takes a note dropped into pool/ as a pool line, and gives it a header once it is changed', async () => {
    const { store, files } = await opened({ 'pool/Buy tubing.md': 'Buy tubing\nThe 12mm kind.' })
    const [line] = poolLines(store.getState())
    expect(line).toMatchObject({ id: 'f-buy-tubing', text: 'Buy tubing', description: 'The 12mm kind.' })
    await store.changePoolItem('f-buy-tubing', (item) => ({ ...item, text: 'Buy 12mm tubing' }))
    expect(files.text('pool/Buy tubing.md')).toContain('id: f-buy-tubing\ntext: "Buy 12mm tubing"\n')
    expect(files.text('pool/Buy tubing.md')!.endsWith('---\nThe 12mm kind.\n')).toBe(true)
  })
})

describe('writing', () => {
  it('gives a new bet an id and a file named for when it started and what it says', async () => {
    const { store, files } = await opened()
    const first = await store.addBet(startBet({ text: 'Write the importer', allocated: minutes(45), now: t0 }))
    const second = await store.addBet(startBet({ text: 'Write the importer', allocated: minutes(45), now: t0 }))
    expect(first.id).toMatch(/^b-\d{8}-\d{6}$/)
    expect(second.id).toBe(`${first.id}-2`)
    expect(files.paths()).toEqual(['bets/2026-11/2026-11-15-1432-write-the-importer-2.md', 'bets/2026-11/2026-11-15-1432-write-the-importer.md'])
    const read = readBetFile('x', files.text('bets/2026-11/2026-11-15-1432-write-the-importer.md')!)
    expect(read.ok && read.value).toEqual(first)
    expect(liveBets(store.getState())).toHaveLength(2)
  })

  it('reads a file again before changing it, so a change made outside a moment ago is kept', async () => {
    const { store, files } = await opened({ 'bets/a.md': writeBetFile(bet('b1', 'Read chapter 3')) })
    // An editor saves notes into the file, and before that is heard the program pauses the bet.
    const edited = writeBetFile(bet('b1', 'Read chapter 3', { notes: '- step: written in another editor' }))
    const paused = store.changeBet('b1', (current) => pauseBet(current, at(5)))
    files.outside('bets/a.md', edited)
    await paused
    await settle()
    const now = store.getState().bets.get('b1')!
    expect(now.pausedAt).toEqual(at(5))
    expect(now.notes).toBe('- step: written in another editor')
    expect(files.text('bets/a.md')).toContain('- step: written in another editor')
    expect(files.text('bets/a.md')).toContain('pauseCount: 1')
  })

  it('writes nothing for a change that changes nothing', async () => {
    const { store, files } = await opened({ 'bets/a.md': writeBetFile(finishBet(bet('b1', 'Read'), at(20))) })
    const before = files.writes.length
    await store.changeBet('b1', (current) => pauseBet(current, at(25)))
    expect(files.writes.length).toBe(before)
    expect(await store.changeBet('nobody', (current) => current)).toBeUndefined()
  })

  it('applies changes to one file in the order they were asked for', async () => {
    const { store } = await opened({ 'bets/a.md': writeBetFile(bet('b1', 'Read')) })
    await Promise.all([
      store.changeBet('b1', (current) => ({ ...current, notes: 'one' })),
      store.changeBet('b1', (current) => ({ ...current, notes: `${current.notes} two` })),
      store.changeBet('b1', (current) => ({ ...current, notes: `${current.notes} three` })),
    ])
    expect(store.getState().bets.get('b1')!.notes).toBe('one two three')
  })

  it('keeps a header line it does not know through a change', async () => {
    const text = writeBetFile(bet('b1', 'Read')).replace('attempt: 1\n', 'attempt: 1\nmood: good\n')
    const { store, files } = await opened({ 'bets/a.md': text })
    await store.changeBet('b1', (current) => pauseBet(current, at(5)))
    expect(files.text('bets/a.md')).toContain('mood: good\n')
  })

  it('keeps assignedSeconds and addedBy, which it no longer reads, through a change to a pool line', async () => {
    const written = writePoolFile(makePoolItem({ id: 'p1', text: 'Fix it', createdAt: t0 }), ['assignedSeconds: 1500', 'addedBy: agent'])
    const { files, store } = await opened({ 'pool/fix.md': written })
    await store.changePoolItem('p1', (item) => ({ ...item, text: 'Fix it properly' }))
    const text = (await files.read('pool/fix.md'))!.text
    expect(text).toContain('text: "Fix it properly"')
    expect(text).toContain('\nassignedSeconds: 1500\n')
    expect(text).toContain('\naddedBy: agent\n')
  })

  it('sends a deleted file to the bin and lets go of it', async () => {
    const { store, files } = await opened({ 'pool/a.md': writePoolFile(makePoolItem({ id: 'p1', text: 'Sort the garage', createdAt: t0 })) })
    await store.removePoolItem('p1')
    expect(files.removed).toEqual(['pool/a.md'])
    expect(store.getState().pool.size).toBe(0)
  })

  it('keeps the rules of bets in settings.json, with any key it does not know', async () => {
    const { store, files } = await opened({ 'settings.json': '{ "mine": true }' })
    await store.changeSettings((settings) => ({ ...settings, ledgerWindow: 30 }))
    expect(store.getState().settings.ledgerWindow).toBe(30)
    expect(JSON.parse(files.text('settings.json')!)).toMatchObject({ mine: true, ledgerWindow: 30, version: 2 })
  })

  it('gives projects and pool lines ids and files of their own', async () => {
    const { store, files } = await opened()
    const project = await store.addProject(makeProject({ name: 'I bet I could', createdAt: t0 }))
    const line = await store.addPoolItem(makePoolItem({ text: 'Overtime colour', createdAt: t0 }))
    expect(project.id).toBe('i-bet-i-could')
    expect(line.id).toMatch(/^p-\d{8}-\d{6}$/)
    expect(files.paths()).toEqual(['pool/overtime-colour.md', 'projects/i-bet-i-could.md'])
    await store.changeProject('i-bet-i-could', (current) => ({ ...current, goal: 'Use it every day' }))
    expect(files.text('projects/i-bet-i-could.md')).toContain('goal: "Use it every day"')
    await store.removeProject('i-bet-i-could')
    expect(store.getState().projects.size).toBe(0)
  })
})

describe('changes made outside the program', () => {
  it('shows a file changed in another editor', async () => {
    const { store, files } = await opened({ 'bets/a.md': writeBetFile(bet('b1', 'Read chapter 3')) })
    let told = 0
    store.subscribe(() => told++)
    files.outside('bets/a.md', writeBetFile(bet('b1', 'Read chapter 4')))
    await settle()
    expect(store.getState().bets.get('b1')!.text).toBe('Read chapter 4')
    expect(told).toBe(1)
  })

  it('takes in a new file, lets go of a deleted one, and names one that breaks', async () => {
    const { store, files } = await opened({ 'bets/a.md': writeBetFile(bet('b1', 'Read')) })
    files.outside('pool/new.md', 'A thought from the phone')
    await settle()
    expect(poolLines(store.getState()).map((line) => line.text)).toEqual(['A thought from the phone'])
    files.outside('bets/a.md', 'no longer a bet')
    await settle()
    expect(store.getState().bets.size).toBe(0)
    expect(store.getState().faults.map((fault) => fault.path)).toEqual(['bets/a.md'])
    files.outside('bets/a.md', null)
    await settle()
    expect(store.getState().faults).toEqual([])
  })

  it('ignores the report of what it just wrote itself', async () => {
    const { store } = await opened({ 'bets/a.md': writeBetFile(bet('b1', 'Read')) })
    await store.changeBet('b1', (current) => pauseBet(current, at(5)))
    const before = store.getState()
    await settle()
    expect(store.getState()).toBe(before)
  })
})

describe('pool lines and the bets on them', () => {
  const line = makePoolItem({ id: 'p1', text: 'Fix the overtime colour', createdAt: t0 })

  it('hides a line while its bet runs, and removes it when the bet is finished', async () => {
    const { store, files } = await opened({ 'pool/fix.md': writePoolFile(line) })
    const made = await store.addBet(betOnPoolItem(line, minutes(25), t0))
    expect(store.getState().pool.get('p1')!.betId).toBe(made.id)
    expect(poolLines(store.getState())).toEqual([])
    await store.changeBet(made.id!, (current) => finishBet(current, at(20)))
    expect(store.getState().pool.size).toBe(0)
    expect(files.removed).toEqual(['pool/fix.md'])
  })

  it('brings a line back when its bet is given up, as the next attempt', async () => {
    const { store } = await opened({ 'pool/fix.md': writePoolFile(line) })
    const made = await store.addBet(betOnPoolItem(line, minutes(25), t0))
    await store.changeBet(made.id!, (current) => giveUpBet(current, at(10)))
    const back = poolLines(store.getState())
    expect(back).toHaveLength(1)
    expect(back[0]).toMatchObject({ attempts: 1, lastBetId: made.id })
    expect('betId' in back[0]).toBe(false)
  })

  it('works a line out again on opening, so a crash half-way loses nothing', async () => {
    // The bet was finished, and the program stopped before the line was removed.
    const done = finishBet(bet('b1', line.text, { poolId: 'p1' }), at(20))
    const { store } = await opened({ 'pool/fix.md': writePoolFile({ ...line, betId: 'b1' }), 'bets/a.md': writeBetFile(done) })
    expect(store.getState().pool.size).toBe(0)
    // The bet's file was deleted by hand: the line comes back as it was.
    const lost = await opened({ 'pool/fix.md': writePoolFile({ ...line, betId: 'gone' }) })
    expect(poolLines(lost.store.getState()).map((item) => item.id)).toEqual(['p1'])
  })

  it('leaves a line alone while a bet\'s file cannot be read, since the missing bet may be that file', async () => {
    const { store } = await opened({ 'pool/fix.md': writePoolFile({ ...line, betId: 'b1' }), 'bets/a.md': 'half written' })
    expect(store.getState().pool.get('p1')!.betId).toBe('b1')
  })
})

describe('bringing in the web app\'s export', () => {
  const exported = {
    users: {
      lammyDev: {
        bets: { '-Ob1': { text: 'Read chapter 3', allocatedSeconds: 1800, startedAt: '2026-09-19T08:00:00.000Z', pausedTotalSeconds: 0, pauseCount: 0, attempt: 1 } },
        projects: { '-Op1': { name: 'Capstone', goal: '', parked: true, createdAt: '2026-09-01T08:00:00.000Z' } },
        pool: { '-Ol1': { text: 'Sort the garage', createdAt: '2026-09-02T08:00:00.000Z', touchedAt: '2026-09-03T08:00:00.000Z' } },
        settings: { bets: { projectLimit: 3 } },
      },
    },
  }

  it('writes one file for each and shows them, and writes nothing the second time', async () => {
    const { store, files } = await opened()
    const plan = await store.importExport(exported, 'lammyDev')
    expect(plan.bets.written + plan.projects.written + plan.pool.written).toBe(3)
    const state = store.getState()
    expect([...state.bets.keys()]).toEqual(['-Ob1'])
    expect(projectsIn(state, 'parked').map((project) => project.id)).toEqual(['-Op1'])
    expect(poolLines(state).map((item) => item.id)).toEqual(['-Ol1'])
    expect(state.settings.projectLimit).toBe(3)

    const writes = files.writes.length
    const again = await store.importExport(exported, 'lammyDev')
    expect(again.files).toEqual([])
    expect(again.bets).toEqual({ found: 1, written: 0, already: 1 })
    expect(files.writes.length).toBe(writes)
  })
})
