import { describe, expect, it } from 'vitest'
import { makePoolItem } from '../core/pool-item.ts'
import { openTickets } from '../core/pool-standing.ts'
import { canGoLive, finishProject, makeProject, reopenProject } from '../core/project.ts'
import { duration } from '../core/time.ts'
import { writeProjectFile } from '../core/vault-file.ts'
import { MemoryFiles } from '../vault/files.ts'
import { finishedBets, poolLines, VaultStore } from '../vault/store.ts'
import { finishNow, giveUpNow, retryNow, saveNotes, startBetNow } from './doing.ts'

/**
 * M6's "done when", worked through the store the screens use: a ticket made
 * on a project shows there and in the pool; betting on it hides it; giving
 * up brings it back as attempt two with the notes, and trying again bets on
 * it again; finishing removes it, and the ledger row has its kind; a done
 * project stops counting toward the live limit and can be brought back.
 */
const t0 = new Date(2026, 10, 15, 14, 0)
const minutes = (count: number) => duration({ minutes: count })

async function vault() {
  const files = new MemoryFiles('Tickets', { 'projects/capstone.md': writeProjectFile(makeProject({ id: 'capstone', name: 'Capstone', createdAt: t0 })) }, () => t0)
  const store = await VaultStore.open(files, () => t0)
  const ticket = await store.addPoolItem(makePoolItem({ text: 'Fix the login redirect', createdAt: t0, projectId: 'capstone', kind: 'bug', description: 'It loops after a timeout.' }))
  return { store, ticket }
}
const tickets = (store: VaultStore) => openTickets('capstone', store.getState().pool.values(), store.getState().bets).map((item) => item.id)
const pool = (store: VaultStore) => poolLines(store.getState()).map((item) => item.id)

describe('a ticket on a project', () => {
  it('shows on the project and in the pool, and hides while a bet runs on it', async () => {
    const { store, ticket } = await vault()
    expect(tickets(store)).toEqual([ticket.id])
    expect(pool(store)).toEqual([ticket.id])

    const bet = await startBetNow(store, { text: ticket.text, allocated: minutes(30), projectId: 'capstone', from: ticket })
    expect(bet.ticketKind).toBe('bug')
    expect(bet.notes).toBe('## Ticket\nIt loops after a timeout.\n')
    expect(tickets(store)).toEqual([])
    expect(pool(store)).toEqual([])
  })

  it('comes back as attempt two with the notes when given up, and trying again bets on it again', async () => {
    const { store, ticket } = await vault()
    const first = await startBetNow(store, { text: ticket.text, allocated: minutes(30), projectId: 'capstone', from: ticket })
    await saveNotes(store, first.id!, '- problem: the cookie expires first')
    await giveUpNow(store, first.id!)

    const back = store.getState().pool.get(ticket.id!)!
    expect(tickets(store)).toEqual([ticket.id])
    expect(back.attempts).toBe(1)
    expect(back.lastBetId).toBe(first.id)

    const second = await retryNow(store, store.getState().bets.get(first.id!)!)
    expect(second.attempt).toBe(2)
    expect(second.poolId).toBe(ticket.id)
    expect(second.notes).toBe('- problem: the cookie expires first')
    expect(tickets(store)).toEqual([])
  })

  it('is removed when its bet is finished, and the ledger keeps its kind', async () => {
    const { store, ticket } = await vault()
    const bet = await startBetNow(store, { text: ticket.text, allocated: minutes(30), projectId: 'capstone', from: ticket })
    await finishNow(store, bet.id!)
    expect(store.getState().pool.has(ticket.id!)).toBe(false)
    expect(finishedBets(store.getState()).map((each) => each.ticketKind)).toEqual(['bug'])
  })
})

describe('a project that finishes', () => {
  it('stops counting toward the live limit, keeps its open tickets in the pool, and can be brought back', async () => {
    const { store, ticket } = await vault()
    expect(canGoLive(store.getState().projects.values(), 1)).toBe(false)
    await store.changeProject('capstone', (project) => finishProject(project, 'Shipped the demo', t0))
    const done = store.getState().projects.get('capstone')!
    expect(done.state).toBe('done')
    expect(done.closing).toBe('Shipped the demo')
    expect(canGoLive(store.getState().projects.values(), 1)).toBe(true)
    expect(pool(store)).toEqual([ticket.id])

    await store.changeProject('capstone', reopenProject)
    expect(store.getState().projects.get('capstone')!.state).toBe('live')
  })
})
