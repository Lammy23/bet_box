import { describe, expect, it } from 'vitest'
import { makePoolItem } from '../core/pool-item.ts'
import { canGoLive, finishProject, makeProject, reopenProject } from '../core/project.ts'
import { duration } from '../core/time.ts'
import { writeProjectFile } from '../core/vault-file.ts'
import { MemoryFiles } from '../vault/files.ts'
import { finishedBets, poolLines, VaultStore } from '../vault/store.ts'
import { finishNow, giveUpNow, retryNow, saveNotes, startBetNow } from './doing.ts'

/**
 * The life of a pool line that has a project and a description, worked
 * through the store the screens use. Old tickets are such lines, and their
 * files still say what kind they were: the program keeps those header lines.
 */
const t0 = new Date(2026, 10, 15, 14, 0)
const minutes = (count: number) => duration({ minutes: count })
const project = writeProjectFile(makeProject({ id: 'capstone', name: 'Capstone', createdAt: t0 }))

const OLD_LINE = `---
id: p-old
text: "Fix the login redirect"
createdAt: 2026-11-15T10:15:00.000Z
touchedAt: 2026-11-15T10:15:00.000Z
projectId: capstone
kind: bug
---
It loops after a timeout.
`

const OLD_BET = `---
id: b-old
text: "Fix the logout redirect"
allocatedSeconds: 1800
startedAt: 2026-11-15T10:15:00.000Z
pausedTotalSeconds: 0
pauseCount: 0
finishedAt: 2026-11-15T10:35:00.000Z
outcome: won
actualSeconds: 1200
attempt: 1
projectId: capstone
ticketKind: bug
---
`

async function vault() {
  const files = new MemoryFiles('Lines', { 'projects/capstone.md': project }, () => t0)
  const store = await VaultStore.open(files, () => t0)
  const line = await store.addPoolItem(makePoolItem({ text: 'Fix the login redirect', createdAt: t0, projectId: 'capstone', description: 'It loops after a timeout.' }))
  return { store, line }
}
const pool = (store: VaultStore) => poolLines(store.getState()).map((item) => item.id)
const holding = async (files: MemoryFiles, words: string) => {
  const paths = (await files.list()).map((file) => file.path)
  const texts = await Promise.all(paths.map(async (path) => (await files.read(path))!.text!))
  return texts.filter((text) => text.includes(words))
}

describe('a file from when there were tickets', () => {
  it('keeps the kind of a pool line that is edited', async () => {
    const files = new MemoryFiles('Lines', { 'projects/capstone.md': project, 'pool/p-old.md': OLD_LINE }, () => t0)
    const store = await VaultStore.open(files, () => t0)
    expect(pool(store)).toEqual(['p-old'])
    expect(store.getState().pool.get('p-old')).toMatchObject({ projectId: 'capstone', description: 'It loops after a timeout.' })

    await store.changePoolItem('p-old', (current) => ({ ...current, text: 'Fix the sign-in redirect' }))
    const [saved] = await holding(files, 'Fix the sign-in redirect')
    expect(saved).toContain('\nkind: bug\n')
  })

  it('keeps the ticketKind of a bet that is edited', async () => {
    const files = new MemoryFiles('Lines', { 'projects/capstone.md': project, 'bets/2026-11/b-old.md': OLD_BET }, () => t0)
    const store = await VaultStore.open(files, () => t0)
    await saveNotes(store, 'b-old', '- learned: keep the lines')
    const [saved] = await holding(files, '- learned: keep the lines')
    expect(saved).toContain('\nticketKind: bug\n')
  })
})

describe('a pool line on a project', () => {
  it('hides while a bet runs on it', async () => {
    const { store, line } = await vault()
    expect(pool(store)).toEqual([line.id])
    const bet = await startBetNow(store, { text: line.text, allocated: minutes(30), projectId: 'capstone', from: line })
    expect(bet.notes).toBe('## About\nIt loops after a timeout.\n')
    expect(pool(store)).toEqual([])
  })

  it('comes back as attempt two with the notes when given up, and trying again bets on it again', async () => {
    const { store, line } = await vault()
    const first = await startBetNow(store, { text: line.text, allocated: minutes(30), projectId: 'capstone', from: line })
    await saveNotes(store, first.id!, '- problem: the cookie expires first')
    await giveUpNow(store, first.id!)

    const back = store.getState().pool.get(line.id!)!
    expect(pool(store)).toEqual([line.id])
    expect(back.attempts).toBe(1)
    expect(back.lastBetId).toBe(first.id)

    const second = await retryNow(store, store.getState().bets.get(first.id!)!)
    expect(second.attempt).toBe(2)
    expect(second.poolId).toBe(line.id)
    expect(second.notes).toBe('- problem: the cookie expires first')
    expect(pool(store)).toEqual([])
  })

  it('is removed when its bet is finished', async () => {
    const { store, line } = await vault()
    const bet = await startBetNow(store, { text: line.text, allocated: minutes(30), projectId: 'capstone', from: line })
    await finishNow(store, bet.id!)
    expect(store.getState().pool.has(line.id!)).toBe(false)
    expect(finishedBets(store.getState()).map((each) => each.id)).toEqual([bet.id])
  })
})

describe('a project that finishes', () => {
  it('stops counting toward the live limit, keeps its lines in the pool, and can be brought back', async () => {
    const { store, line } = await vault()
    expect(canGoLive(store.getState().projects.values(), 1)).toBe(false)
    await store.changeProject('capstone', (current) => finishProject(current, 'Shipped the demo', t0))
    const done = store.getState().projects.get('capstone')!
    expect(done.state).toBe('done')
    expect(done.closing).toBe('Shipped the demo')
    expect(canGoLive(store.getState().projects.values(), 1)).toBe(true)
    expect(pool(store)).toEqual([line.id])

    await store.changeProject('capstone', reopenProject)
    expect(store.getState().projects.get('capstone')!.state).toBe('live')
  })
})
