import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { NodeFiles } from '../cli/node-files.ts'
import { giveUpBet } from './core/bet-machine.ts'
import { makePoolItem } from './core/pool-item.ts'
import { makeProject } from './core/project.ts'
import { duration } from './core/time.ts'
import { VaultStore } from './vault/store.ts'

/**
 * The MCP server as an agent meets it: the real command, started on a vault
 * and spoken to over standard input, one JSON-RPC message to a line, with a
 * handshake first that names the agent.
 */
const root = join(import.meta.dirname, '..')
const vault = mkdtempSync(join(tmpdir(), 'ibeticould-mcp-'))
afterAll(() => rmSync(vault, { recursive: true, force: true }))

interface Reply {
  id: number
  result?: { content: { text: string }[]; structuredContent?: Record<string, unknown>; isError: boolean; [key: string]: unknown }
  error?: { code: number; message: string }
}

function run(...args: string[]) {
  return spawnSync(process.execPath, [join(root, 'cli', 'ibeticould.ts'), ...args], { encoding: 'utf8', cwd: root })
}

/** Start the server, shake hands as Claude Code, send it requests and collect the replies to them. */
function talk(...requests: [string, Record<string, unknown>?][]): Reply[] {
  const hello = { jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'Claude Code', version: '2' } } }
  const input = [hello, ...requests.map(([method, params], index) => ({ jsonrpc: '2.0', id: index + 1, method, ...(params ? { params } : {}) }))].map((message) => JSON.stringify(message)).join('\n')
  const done = spawnSync(process.execPath, [join(root, 'cli', 'ibeticould.ts'), 'mcp', vault], { input: `${input}\n`, encoding: 'utf8', cwd: root })
  expect(done.status, done.stderr).toBe(0)
  return done.stdout
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Reply)
    // Replies only: not the handshake's, and not a notification the server pushed of its own accord.
    .filter((reply) => typeof reply.id === 'number' && reply.id > 0)
}
const call = (name: string, args: Record<string, unknown> = {}) => talk(['tools/call', { name, arguments: args }])[0].result!
const data = (name: string, args: Record<string, unknown> = {}) => call(name, args).structuredContent as Record<string, unknown>

const store = () => VaultStore.open(new NodeFiles(vault))
let waiting = ''
let plain = ''

beforeAll(async () => {
  const opened = await store()
  await opened.addProject(makeProject({ id: 'capstone', name: 'Capstone', goal: 'A working debug protocol', notes: '## How to run it\n- npm test\n', createdAt: new Date() }))
  waiting = (await opened.addPoolItem({ ...makePoolItem({ text: 'Fix the login redirect', createdAt: new Date(), projectId: 'capstone', kind: 'bug', description: 'It loops after a timeout.' }), assigned: duration({ minutes: 30 }) })).id!
  plain = (await opened.addPoolItem(makePoolItem({ text: 'Write the export', createdAt: new Date(), projectId: 'capstone', kind: 'feature' }))).id!
})

describe('ibeticould mcp', () => {
  it('answers a handshake as a Claude Code channel, and lists its tools', () => {
    const handshake = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } } }
    const hello = spawnSync(process.execPath, [join(root, 'cli', 'ibeticould.ts'), 'mcp', vault], { input: `${JSON.stringify(handshake)}\n`, encoding: 'utf8', cwd: root })
    expect(JSON.parse(hello.stdout.split('\n')[0]).result.capabilities).toEqual({ tools: {}, experimental: { 'claude/channel': {} } })
    const [list] = talk(['tools/list'])
    expect((list.result as unknown as { tools: { name: string }[] }).tools.map((tool) => tool.name)).toEqual([
      'get_guide',
      'overview',
      'list_tickets',
      'read_project',
      'read_bet',
      'ledger',
      'add_ticket',
      'start_bet',
      'note',
      'time_left',
      'finish_bet',
      'give_up',
      'wait_for_ticket',
    ])
  })

  it('gives the guide and an overview with the ticket waiting for an agent', () => {
    expect(call('get_guide').content[0].text).toContain('# Working in an I bet I could vault')
    const overview = call('overview')
    expect(overview.content[0].text).toContain('Fix the login redirect (Capstone, 30m)')
    expect(data('list_tickets', { waiting: true }).tickets).toEqual([expect.objectContaining({ id: waiting, kind: 'bug', waitingForAgent: '30m' })])
  })

  it('needs an estimate for a ticket nobody allotted time to, and holds to the longest bet', () => {
    expect(call('start_bet', { ticket: plain }).content[0].text).toContain('an estimate is needed')
    expect(call('start_bet', { ticket: plain, estimate: '30h' }).content[0].text).toContain('longer than the longest bet')
  })

  let bet = ''
  it('starts a bet on the waiting ticket with the time allotted, as the agent, and hides the ticket', async () => {
    const started = call('start_bet', { ticket: waiting })
    expect(started.isError).toBe(false)
    expect(started.content[0].text).toContain('in 30m')
    expect(started.content[0].text).toContain("## Capstone's notes")
    bet = (started.structuredContent as { id: string }).id
    const live = (await store()).getState().bets.get(bet)!
    expect(live).toMatchObject({ by: 'agent', agent: 'Claude Code', allocated: duration({ minutes: 30 }), ticketKind: 'bug', poolId: waiting })
    expect(live.notes).toBe('## Ticket\nIt loops after a timeout.\n')
    expect(call('start_bet', { ticket: waiting }).content[0].text).toContain('already has a live bet')
    expect(data('list_tickets').tickets).toEqual([expect.objectContaining({ id: plain })])
  })

  it('writes notes into the scratchpad as the agent goes, and says the time left', async () => {
    const noted = call('note', { bet, kind: 'step', text: 'read the auth middleware' })
    expect(noted.content[0].text).toMatch(/^Noted\. \d+m( \d+s)? left\.$/)
    call('note', { bet, kind: 'problem', text: 'the cookie expires first', depth: 1 })
    expect((await store()).getState().bets.get(bet)!.notes).toBe('## Ticket\nIt loops after a timeout.\n- step: read the auth middleware\n  - problem: the cookie expires first\n')
    expect(call('read_bet', { bet }).content[0].text).toContain('- step: read the auth middleware')
  })

  it('takes a side task as a btw line', async () => {
    expect(call('note', { bet, kind: 'btw', text: 'the readme has a dead link' }).isError).toBe(false)
    expect((await store()).getState().bets.get(bet)!.notes).toContain('\n- btw: the readme has a dead link\n')
  })

  it("will not write to the person's own bets", async () => {
    const opened = await store()
    const mine = await opened.addBet({ text: 'Read chapter 3', allocated: duration({ minutes: 25 }), startedAt: new Date(), pausedTotal: 0, pauseCount: 0, attempt: 1 })
    expect(call('note', { bet: mine.id!, text: 'hello' }).content[0].text).toContain("is the person's own")
    expect(call('finish_bet', { bet: mine.id!, artifact: 'x' }).isError).toBe(true)
  })

  it('answers that the bet has ended once the person gives it up in the program', async () => {
    const opened = await store()
    await opened.changeBet(bet, (current) => giveUpBet(current, new Date()))
    const reply = call('note', { bet, text: 'one more thing' })
    expect(reply.isError).toBe(true)
    expect(reply.content[0].text).toContain('has ended')
    expect(call('time_left', { bet }).content[0].text).toContain('has ended')
    // The ticket is back in the pool as the next attempt, and waits for an agent again only once the person hands it over again.
    expect(data('list_tickets').tickets).toEqual(expect.arrayContaining([expect.objectContaining({ id: waiting, attempt: 2 })]))
    expect(data('list_tickets', { waiting: true }).tickets).toEqual([])
  })

  it('finishes a bet only with an artifact, and the ledger keeps it as an agent\'s', () => {
    const started = data('start_bet', { ticket: plain, estimate: '45m' })
    expect(call('finish_bet', { bet: started.id as string }).content[0].text).toContain('artifact is needed')
    const done = call('finish_bet', { bet: started.id as string, artifact: 'commit 1a2b3c' })
    expect(done.content[0].text).toMatch(/^Won: bet 45m, took /)
    const ledger = data('ledger', { project: 'Capstone' }) as { rows: { by: string; artifact?: string }[]; agents: { counted: number } }
    expect(ledger.rows[0]).toMatchObject({ by: 'Claude Code', artifact: 'commit 1a2b3c' })
    expect(ledger.agents.counted).toBe(2)
  })

  it('gives up with the reason as a problem line', async () => {
    const started = data('start_bet', { ticket: waiting })
    expect(call('give_up', { bet: started.id as string }).isError).toBe(true)
    expect(call('give_up', { bet: started.id as string, reason: 'needs the staging keys' }).content[0].text).toContain('the ticket is back in the pool')
    const ended = (await store()).getState().bets.get(started.id as string)!
    expect(ended.outcome).toBe('gaveUp')
    expect(ended.notes).toContain('- problem: needs the staging keys')
  })

  it('adds tickets marked as an agent\'s, which start nothing', async () => {
    const added = data('add_ticket', { text: 'Add a retry to the export', project: 'capstone', kind: 'task', description: 'Three tries, then give up.' })
    expect(added).toMatchObject({ addedBy: 'agent', project: 'Capstone', kind: 'task' })
    expect(call('add_ticket', { text: 'x', project: 'Nope', kind: 'task' }).content[0].text).toContain('There is no project "Nope"')
    const state = (await store()).getState()
    expect(state.pool.get(added.id as string)).toMatchObject({ addedBy: 'agent', description: 'Three tries, then give up.' })
  })
})

describe('ibeticould check', () => {
  it('says every file can be used, and names one that cannot', () => {
    const fine = run('check', vault)
    expect(fine.status).toBe(0)
    expect(fine.stdout).toContain('every file can be used')
    writeFileSync(join(vault, 'projects', 'broken.md'), '---\nname: [unclosed\n---\n')
    const broken = run('check', vault, '--json')
    expect(broken.status).toBe(1)
    expect(JSON.parse(broken.stdout).faults).toEqual([expect.objectContaining({ path: 'projects/broken.md' })])
    rmSync(join(vault, 'projects', 'broken.md'))
    expect(readFileSync(join(vault, 'projects', 'capstone.md'), 'utf8')).toContain('name: "Capstone"')
  })
})

describe('the name on an agent\'s bets', () => {
  it('is the program as a person would say it', async () => {
    const { agentName } = await import('../cli/agent-tools.ts')
    expect(agentName('local-agent-mode-ibeticould_sandbox')).toBe('Claude Code')
    expect(agentName('claude-code')).toBe('Claude Code')
    expect(agentName('LM Studio')).toBe('LM Studio')
  })
})
