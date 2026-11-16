import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { handleLine, notification, type ServerInfo } from '../src/mcp/protocol.ts'
import { VaultStore } from '../src/vault/store.ts'
import { agentTools, clientName, INSTRUCTIONS } from './agent-tools.ts'
import { handOverKey, nextWaiting, watchWaiting } from './listen.ts'
import { NodeFiles } from './node-files.ts'

/**
 * The I bet I could command line. It needs only Node, so the program writes
 * it into a vault as `.ibeticould/ibeticould.mjs` for an agent to run.
 */
const HELP = `I bet I could, from the command line

  ibeticould mcp [vault]
      Serve a vault to an agent over the Model Context Protocol, on standard
      input and output. An agent can read the bets, projects, tickets and
      ledger, add tickets, and run bets of its own: start one on a ticket,
      write in its scratchpad, and finish it or give it up. The program, if
      it is open, shows each change as it lands. The vault is the folder that
      holds bets/, projects/ and pool/. Left out, it is the folder the
      command is run from.

  ibeticould wait [vault] [--minutes N]
      Wait until the person hands a ticket to an agent, then print it and
      end. It ends at once if one is waiting already. In Claude Code, run it
      in the background: when it ends, the agent is woken to take the
      ticket. With --minutes it gives up after that long and ends with 3.

  ibeticould check [vault] [--json]
      Read every file in a vault and name any the program could not use,
      with what is wrong and on which line. For after editing files by hand.
      Exits with 0 when every file can be used, and 1 when one cannot.
`

export async function main(argv: readonly string[]): Promise<number> {
  const [command, ...rest] = argv
  const flags = new Set(rest.filter((arg) => arg.startsWith('--')))
  const args = rest.filter((arg) => !arg.startsWith('--'))
  if (command === 'mcp') return mcp(args[0] ?? '.')
  if (command === 'check') return check(args[0] ?? '.', flags)
  if (command === 'wait') return wait(rest)
  if (command === undefined || command === 'help' || command === '--help' || command === '-h') return print(HELP)
  process.stderr.write(`ibeticould: "${argv.join(' ')}" is not a command.\n\n${HELP}`)
  return 2
}

function print(text: string): number {
  process.stdout.write(text.endsWith('\n') ? text : `${text}\n`)
  return 0
}

function fail(message: string): number {
  process.stderr.write(`ibeticould: ${message}\n`)
  return 2
}

function vaultAt(target: string): string | null {
  const folder = resolve(target)
  return existsSync(folder) && statSync(folder).isDirectory() ? folder : null
}

async function check(target: string, flags: ReadonlySet<string>): Promise<number> {
  const folder = vaultAt(target)
  if (!folder) return fail(`${resolve(target)} is not a folder.`)
  const unknown = [...flags].filter((flag) => flag !== '--json')
  if (unknown.length > 0) return fail(`check does not take ${unknown.join(', ')}. It takes --json.`)
  const state = (await VaultStore.open(new NodeFiles(folder))).getState()
  const counts = { bets: state.bets.size, projects: state.projects.size, pool: state.pool.size }
  if (flags.has('--json')) {
    print(JSON.stringify({ ok: state.faults.length === 0, ...counts, faults: state.faults }, null, 2))
  } else {
    const read = `${counts.bets} bets, ${counts.projects} projects and ${counts.pool} pool lines can be used.`
    const faults = state.faults.map((fault) => `  ${fault.path}${fault.line === undefined ? '' : `, line ${fault.line}`}: ${fault.message}`)
    print(faults.length === 0 ? `${state.name}: every file can be used. ${read}` : `${state.name}: ${faults.length === 1 ? 'one file' : `${faults.length} files`} cannot be used.\n${faults.join('\n')}\n${read}`)
  }
  return state.faults.length === 0 ? 0 : 1
}

async function wait(rest: readonly string[]): Promise<number> {
  const at = rest.indexOf('--minutes')
  const minutes = at === -1 ? null : Number(rest[at + 1])
  if (minutes !== null && !(minutes > 0)) return fail('--minutes takes a number of minutes, such as --minutes 30.')
  const others = rest.filter((_arg, index) => !(at !== -1 && (index === at || index === at + 1)))
  const unknown = others.filter((arg) => arg.startsWith('--'))
  if (unknown.length > 0) return fail(`wait does not take ${unknown.join(', ')}. It takes --minutes.`)
  const folder = vaultAt(others[0] ?? '.')
  if (!folder) return fail(`${resolve(others[0] ?? '.')} is not a folder.`)
  process.stderr.write(`ibeticould: waiting for a ticket in ${folder}\n`)
  // A day at most when no limit is given: a timer has to have some end.
  const found = await nextWaiting(folder, (minutes ?? 24 * 60) * 60_000)
  if (!found) {
    print(`No ticket was handed to an agent in ${minutes ?? 24 * 60} minutes.`)
    return 3
  }
  print(found.words)
  return 0
}

/**
 * Serve a vault over MCP until standard input closes. One JSON-RPC message
 * comes in on each line and each reply goes out on one line. Nothing else is
 * ever written to standard output, which belongs to the protocol.
 */
function mcp(target: string): number {
  const vault = vaultAt(target)
  if (!vault) return fail(`${resolve(target)} is not a folder.`)
  // The calling program's name, from its handshake, goes on the bets it starts.
  let agent = 'An agent'
  // Declared as a Claude Code channel, so a session that loads it as one is told when a ticket is handed over.
  const server: ServerInfo = { name: 'ibeticould', version: '0.1.0', instructions: INSTRUCTIONS, tools: agentTools(vault, () => agent), experimental: { 'claude/channel': {} } }
  const send = (message: Record<string, unknown>) => process.stdout.write(`${JSON.stringify(message)}\n`)
  // Each hand-over is told once. Handing a ticket over again is a new one.
  const told = new Set<string>()
  let listening: (() => void) | null = null
  const listen = () => {
    listening = watchWaiting(vault, (waiting) => {
      for (const found of waiting) {
        const key = handOverKey(found.item)
        if (told.has(key)) continue
        told.add(key)
        const meta: Record<string, string> = { ticket_id: found.item.id! }
        if (found.project) meta.project = found.project
        if (found.item.kind) meta.kind = found.item.kind
        send(notification('notifications/claude/channel', { content: found.words, meta }))
      }
    })
  }
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity })
  // Messages are answered in the order they came, one at a time.
  let last: Promise<void> = Promise.resolve()
  lines.on('line', (line) => {
    last = last.then(async () => {
      try {
        const named = clientName(JSON.parse(line))
        if (named) agent = named
      } catch {
        // Not JSON: handleLine answers that.
      }
      const reply = await handleLine(server, line)
      if (reply !== null) process.stdout.write(`${reply}\n`)
      // The client has spoken and been answered, so it can be told things now.
      if (!listening) listen()
    })
  })
  // A closed input is the client saying it is done.
  lines.on('close', () =>
    void last.then(() => {
      listening?.()
      process.exit(0)
    }),
  )
  process.stderr.write(`ibeticould: serving ${vault} over MCP\n`)
  return 0
}

void main(process.argv.slice(2)).then((code) => {
  if (code !== 0 || process.argv[2] !== 'mcp') process.exitCode = code
})
