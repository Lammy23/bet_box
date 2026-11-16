import { type ChildProcessWithoutNullStreams, spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { NodeFiles } from '../cli/node-files.ts'
import { makePoolItem } from './core/pool-item.ts'
import { makeProject } from './core/project.ts'
import { duration } from './core/time.ts'
import { VaultStore } from './vault/store.ts'

/**
 * Listening for work: when the person hands a ticket to an agent, an agent
 * that is listening hears of it at once. Three ways, each tried on the real
 * command: pushed into a Claude Code session as a channel event, the end of
 * `ibeticould wait`, and the reply to `wait_for_ticket`.
 */
const root = join(import.meta.dirname, '..')
const command = join(root, 'cli', 'ibeticould.ts')
const vault = mkdtempSync(join(tmpdir(), 'ibeticould-listen-'))
afterAll(() => rmSync(vault, { recursive: true, force: true }))

const store = () => VaultStore.open(new NodeFiles(vault))
let ticket = ''

beforeAll(async () => {
  const opened = await store()
  await opened.addProject(makeProject({ id: 'bet-app', name: 'The bet app', createdAt: new Date() }))
  ticket = (await opened.addPoolItem(makePoolItem({ text: 'Make the pill blink in overtime', createdAt: new Date(), projectId: 'bet-app', kind: 'feature' }))).id!
})

/** Hand the ticket to an agent, as A in the program does: a time, and a touch. */
async function handOver(minutes = 20) {
  await (await store()).changePoolItem(ticket, (item) => ({ ...item, assigned: duration({ minutes }), touchedAt: new Date() }))
}
async function takeBack() {
  await (await store()).changePoolItem(ticket, ({ assigned: _, ...item }) => ({ ...item, touchedAt: new Date() }))
}

/** A process's output, line by line, with a way to wait for the line that matches. */
function lines(child: ChildProcessWithoutNullStreams) {
  const seen: string[] = []
  const waiters: { test: (line: string) => boolean; resolve: (line: string) => void }[] = []
  let rest = ''
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk: string) => {
    rest += chunk
    const parts = rest.split('\n')
    rest = parts.pop()!
    for (const line of parts.filter(Boolean)) {
      seen.push(line)
      for (const waiter of [...waiters]) if (waiter.test(line)) waiter.resolve(line)
    }
  })
  return {
    seen,
    next: (test: (line: string) => boolean, ms = 8000) =>
      new Promise<string>((resolve, reject) => {
        const found = seen.find(test)
        if (found) return resolve(found)
        const timer = setTimeout(() => reject(new Error(`nothing matched in ${ms}ms; saw ${seen.join(' | ') || 'nothing'}`)), ms)
        waiters.push({ test, resolve: (line) => (clearTimeout(timer), resolve(line)) })
      }),
  }
}

let running: ChildProcessWithoutNullStreams | null = null
afterEach(() => {
  running?.kill()
  running = null
})

describe('a Claude Code session listening on the channel', () => {
  it('is told when a ticket is handed over, once for each hand-over', async () => {
    await takeBack()
    running = spawn(process.execPath, [command, 'mcp', vault], { cwd: root })
    const out = lines(running)
    running.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'Claude Code', version: '2' } } })}\n`)
    await out.next((line) => JSON.parse(line).id === 1)
    // Nothing is waiting yet, so nothing is pushed.
    await new Promise((resolve) => setTimeout(resolve, 600))
    expect(out.seen.filter((line) => line.includes('notifications/claude/channel'))).toEqual([])

    await handOver()
    const event = JSON.parse(await out.next((line) => line.includes('notifications/claude/channel')))
    expect(event).toEqual({
      jsonrpc: '2.0',
      method: 'notifications/claude/channel',
      params: { content: expect.stringContaining('"Make the pill blink in overtime" (The bet app, feature, 20m allotted). Take it with start_bet, ticket'), meta: { ticket_id: ticket, project: 'The bet app', kind: 'feature' } },
    })

    // The same hand-over is not told twice. Handing it over again is told again.
    await new Promise((resolve) => setTimeout(resolve, 600))
    expect(out.seen.filter((line) => line.includes('notifications/claude/channel'))).toHaveLength(1)
    await handOver(25)
    await out.next((line) => line.includes('notifications/claude/channel') && line.includes('25m allotted'))
  })
})

describe('ibeticould wait', () => {
  it('ends at once, with the ticket, when one is waiting already', async () => {
    await handOver()
    const done = spawnSync(process.execPath, [command, 'wait', vault], { encoding: 'utf8', cwd: root })
    expect(done.status).toBe(0)
    expect(done.stdout).toContain(`Take it with start_bet, ticket ${ticket}`)
  })

  it('waits until a ticket is handed over, then ends with it', async () => {
    await takeBack()
    running = spawn(process.execPath, [command, 'wait', vault, '--minutes', '1'], { cwd: root })
    const out = lines(running)
    const ended = new Promise<number | null>((resolve) => running!.on('exit', resolve))
    await new Promise((resolve) => setTimeout(resolve, 800))
    expect(running.exitCode).toBe(null)
    await handOver()
    expect(await out.next((line) => line.includes('Make the pill blink'))).toContain(`ticket ${ticket}`)
    expect(await ended).toBe(0)
  })

  it('gives up after the minutes it was given, with 3', async () => {
    await takeBack()
    const done = spawnSync(process.execPath, [command, 'wait', vault, '--minutes', '0.02'], { encoding: 'utf8', cwd: root })
    expect(done.status).toBe(3)
    expect(done.stdout).toContain('No ticket was handed to an agent')
  })
})

describe('wait_for_ticket', () => {
  const call = (minutes: number) => {
    const input = [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } } },
      { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'wait_for_ticket', arguments: { minutes } } },
    ]
    const done = spawnSync(process.execPath, [command, 'mcp', vault], { input: input.map((message) => `${JSON.stringify(message)}\n`).join(''), encoding: 'utf8', cwd: root })
    return JSON.parse(done.stdout.split('\n').find((line) => line.includes('"id":2'))!).result
  }

  it('returns the waiting ticket, or says to call again when none came', async () => {
    await handOver()
    expect(call(1).structuredContent).toEqual({ waiting: true, ticket: { id: ticket, text: 'Make the pill blink in overtime', project: 'The bet app', kind: 'feature', allotted: '20m' } })
    await takeBack()
    expect(call(0.02).content[0].text).toContain('Call wait_for_ticket again')
  })
})
