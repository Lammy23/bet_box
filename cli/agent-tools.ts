import { type Bet, isActive, isAgentBet, isFinished, remaining, TICKET_KINDS, type TicketKind, ticketKindFromName } from '../src/core/bet.ts'
import { finishBet, giveUpBet, runsOutAt } from '../src/core/bet-machine.ts'
import { formatShort, parseDuration } from '../src/core/durations.ts'
import { ledgerNumbers } from '../src/core/ledger-stats.ts'
import { KEYWORDS, NOTE_KINDS, type NoteKind, kindWord } from '../src/core/notes-outline.ts'
import { makePoolItem, type PoolItem } from '../src/core/pool-item.ts'
import { betOnPoolItem, openTickets, poolStanding, waitingForAgent } from '../src/core/pool-standing.ts'
import type { Project } from '../src/core/project.ts'
import { finishedBets, liveBets, poolLines, projectsIn, VaultStore } from '../src/vault/store.ts'
import { type Tool, ToolError, type ToolResult } from '../src/mcp/protocol.ts'
import { nextWaiting } from './listen.ts'
import { NodeFiles } from './node-files.ts'

type Json = Record<string, unknown>

/** What the server says about itself when a client connects. */
export const INSTRUCTIONS = `This server is an I bet I could vault: bets on how long work will take, the projects they belong to, and a pool of tickets.
Call get_guide first. To work a ticket: start_bet, then note as you go, then finish_bet with what you produced or give_up with why. Every reply says how much time is left.
You may add tickets and write to bets an agent started. You cannot change the person's bets, a project's notes or the settings, and you cannot delete anything.
When the person hands a ticket to an agent, this server tells you: as a <channel source="ibeticould" ticket_id="..."> event in a Claude Code session that loaded it as a channel, or as the reply to wait_for_ticket. Take that ticket with start_bet and work it, then go back to listening if you were asked to.`

/** How a vault works and how to work a ticket, for get_guide. */
export const GUIDE = `# Working in an I bet I could vault

A bet is "I bet I could <do this> in <this long>". The clock starts when the bet starts. Finishing within the estimate wins it; finishing after is done in overtime; stopping is giving up. All three go in the ledger, which is how the person learns how long things really take.

## The parts

- A project is a goal too big for one bet. It holds one next bet, its notes, and its open tickets.
- A ticket is a line in the pool with a project and a kind: task, feature or bug. A plain pool line has no project. Either can be bet on.
- A ticket the person handed to an agent is "waiting for an agent" with the time they allotted (overview and list_tickets show it).

## Working a ticket

1. start_bet with the ticket's id. A ticket that was handed over uses the person's time. Any other needs your own estimate, such as "45m" or "1h30m". Be honest: the ledger records how it held.
2. note as you work, one line at a time, with a keyword: ${KEYWORDS.filter((word) => word !== 'heading').join(', ')}. btw marks a task on the side that is not part of this bet. depth nests a line under the one before (0 is the top). The person sees the scratchpad fill in as you go.
3. Watch the time. Every reply says what is left, and below zero is overtime. Your bet does not pause: time spent waiting for the person counts.
4. finish_bet with the artifact: a link, a path, a commit, or a line saying what now exists. Or give_up with the reason, which is kept as a problem line, and the ticket goes back to the pool for the next attempt with your notes.

## Listening for tickets

When the person hands a ticket to an agent in the program (A on a ticket), it can reach you at once:

- In a Claude Code session started with the server as a channel, it arrives as a <channel source="ibeticould" ticket_id="..."> event.
- In Claude Code without that, run \`node <vault>/.ibeticould/ibeticould.mjs wait <vault>\` in the background. It ends, printing the ticket, as soon as one is waiting. Work it, then run it again.
- Anywhere else, call wait_for_ticket, which returns when a ticket is waiting, and call it again after each one.

A ticket you give up stops waiting until the person hands it over again, so you are not handed the same failure twice.

Write what you learned as "learned" lines. The person can keep them in the project's notes when they review the bet.

## Rules

- You may add tickets (add_ticket) and write to bets an agent started. You cannot write to the person's bets, to a project's notes or to the settings, and you cannot delete anything.
- To propose work, add tickets: a bug you found on the way, what blocked you, an obvious next step. Nothing you add starts by itself. Each waits as proposed by an agent until the person approves it (Y) or rejects it (X).
- If the person ends your bet in the program (Done or Give up on its card), every tool that writes to it answers that it has ended. Stop then.
- Every path stays inside the vault. The server opens no socket.`

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (args: Json, key: string): string | undefined => (typeof args[key] === 'string' && args[key].trim() !== '' ? args[key].trim() : undefined)
const need = (args: Json, key: string, what: string): string => {
  const value = text(args, key)
  if (value === undefined) throw new ToolError(`${key} is needed: ${what}.`)
  return value
}

/** "24m left", or "6m into overtime". */
function left(bet: Bet, now: Date): string {
  const rest = remaining(bet, now)
  return rest >= 0 ? `${formatShort(rest)} left` : `${formatShort(-rest)} into overtime`
}

function timeOf(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

function who(bet: Bet): string {
  return isAgentBet(bet) ? (bet.agent ?? 'an agent') : 'the person'
}

function betData(bet: Bet, store: VaultStore, now: Date): Json {
  const project = bet.projectId === undefined ? undefined : store.getState().projects.get(bet.projectId)
  const data: Json = { id: bet.id, text: bet.text, estimate: formatShort(bet.allocated), startedAt: bet.startedAt.toISOString(), by: who(bet), attempt: bet.attempt }
  if (project) data.project = project.name
  if (bet.ticketKind) data.kind = bet.ticketKind
  if (isActive(bet)) {
    data.timeLeft = left(bet, now)
    data.paused = bet.pausedAt !== undefined
    const end = runsOutAt(bet)
    if (end) data.runsOutAt = end.toISOString()
  } else {
    data.outcome = bet.outcome
    data.took = formatShort(bet.actual ?? 0)
    if (bet.finishedAt) data.finishedAt = bet.finishedAt.toISOString()
    if (bet.artifact) data.artifact = bet.artifact
  }
  return data
}

function lineData(item: PoolItem, store: VaultStore): Json {
  const project = item.projectId === undefined ? undefined : store.getState().projects.get(item.projectId)
  const data: Json = { id: item.id, text: item.text }
  if (project) data.project = project.name
  if (item.kind) data.kind = item.kind
  if (item.description) data.description = item.description
  if (item.assigned !== undefined) data.waitingForAgent = formatShort(item.assigned)
  if ((item.attempts ?? 0) > 0) data.attempt = (item.attempts ?? 0) + 1
  if (item.addedBy === 'agent') data.addedBy = 'agent'
  return data
}

function findProject(store: VaultStore, named: string): Project {
  const projects = [...store.getState().projects.values()]
  const wanted = named.toLowerCase()
  const found = projects.find((project) => project.id === named) ?? projects.find((project) => project.name.toLowerCase() === wanted)
  if (!found) throw new ToolError(`There is no project "${named}". The projects are: ${projects.map((project) => `${project.name} (${project.id})`).join(', ') || 'none yet'}.`)
  return found
}

/** A bet an agent may write to: an agent's, and still live. */
function agentsLiveBet(store: VaultStore, id: string): Bet {
  const bet = store.getState().bets.get(id)
  if (!bet) throw new ToolError(`There is no bet ${id}.`)
  if (!isAgentBet(bet)) throw new ToolError(`Bet ${id} is the person's own. An agent writes only to bets an agent started.`)
  if (isFinished(bet)) throw new ToolError(`Bet ${id} has ended: ${bet.outcome === 'gaveUp' ? 'it was given up' : 'it was marked done'}${bet.finishedAt ? ` at ${timeOf(bet.finishedAt)}` : ''}. Stop working on it.`)
  return bet
}

const NOTE_WORDS = new Map<string, NoteKind>(NOTE_KINDS.filter((kind) => kind !== 'heading').map((kind) => [kindWord(kind).toLowerCase(), kind]))

/** One line of a scratchpad: "  - problem: the cookie expires first". */
export function noteLine(kind: NoteKind, words: string, depth: number): string {
  const indent = '  '.repeat(Math.max(0, Math.min(6, Math.floor(depth))))
  return `${indent}- ${kind === 'plain' ? '' : `${kindWord(kind)}: `}${words.replace(/\s+/g, ' ').trim()}`
}

function withLine(notes: string | undefined, line: string): string {
  const before = (notes ?? '').replace(/\s+$/, '')
  return `${before === '' ? '' : `${before}\n`}${line}\n`
}

/**
 * The twelve tools, over the vault at `folder`. Every call opens the vault
 * afresh, so what the person did in the program a moment ago is seen.
 * `agent` gives the name of the program calling, for the bets it starts.
 */
export function agentTools(folder: string, agent: () => string): Tool[] {
  const files = new NodeFiles(folder)
  const open = () => VaultStore.open(files)
  const result = (words: string, data?: Json): ToolResult => ({ text: words, ...(data ? { data } : {}) })

  return [
    {
      name: 'get_guide',
      title: 'How a vault works',
      description: 'How an I bet I could vault works, the scratchpad keywords, and the rules an agent works by. Read it first.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      readOnly: true,
      run: () => result(GUIDE),
    },
    {
      name: 'overview',
      title: 'What is going on',
      description: 'Live bets with their time left, live projects with their next bets, and tickets waiting for an agent.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      readOnly: true,
      async run() {
        const store = await open()
        const state = store.getState()
        const now = new Date()
        const live = liveBets(state).map((bet) => betData(bet, store, now))
        const projects = projectsIn(state, 'live').map((project) => ({ id: project.id, name: project.name, goal: project.goal, ...(project.nextBetText ? { nextBet: project.nextBetText } : {}), openTickets: openTickets(project.id!, state.pool.values(), state.bets).length }))
        const waiting = waitingForAgent(state.pool.values(), state.bets).map((item) => lineData(item, store))
        const words = [
          live.length === 0 ? 'No bet is live.' : `Live bets:\n${live.map((bet) => `- ${bet.text} (${bet.by}, ${bet.timeLeft}${bet.paused ? ', paused' : ''}) [${bet.id}]`).join('\n')}`,
          projects.length === 0 ? 'No project is live.' : `Live projects:\n${projects.map((project) => `- ${project.name} [${project.id}]${project.nextBet ? `, next: ${project.nextBet}` : ''}, ${project.openTickets} open tickets`).join('\n')}`,
          waiting.length === 0 ? 'No ticket is waiting for an agent.' : `Waiting for an agent:\n${waiting.map((item) => `- ${item.text} (${item.project ?? 'no project'}, ${item.waitingForAgent}) [${item.id}]`).join('\n')}`,
        ]
        return result(words.join('\n\n'), { liveBets: live, liveProjects: projects, waitingForAgent: waiting })
      },
    },
    {
      name: 'list_tickets',
      title: 'Tickets in the pool',
      description: 'The pool lines that can be bet on now: by project, by kind, or only those waiting for an agent.',
      inputSchema: {
        type: 'object',
        properties: {
          project: { type: 'string', description: "A project's name or id." },
          kind: { type: 'string', enum: [...TICKET_KINDS] },
          waiting: { type: 'boolean', description: 'Only tickets the person handed to an agent.' },
        },
        additionalProperties: false,
      },
      readOnly: true,
      async run(args) {
        const store = await open()
        const project = text(args, 'project') === undefined ? undefined : findProject(store, text(args, 'project')!)
        const kind = text(args, 'kind') === undefined ? undefined : ticketKindFromName(text(args, 'kind'))
        if (text(args, 'kind') !== undefined && !kind) throw new ToolError(`kind is one of ${TICKET_KINDS.join(', ')}.`)
        const state = store.getState()
        const waiting = new Set(waitingForAgent(state.pool.values(), state.bets).map((item) => item.id))
        const lines = poolLines(state).filter((item) => (!project || item.projectId === project.id) && (!kind || item.kind === kind) && (args.waiting !== true || waiting.has(item.id)))
        const data = lines.map((item) => lineData(item, store))
        const words = data.length === 0 ? 'No pool line matches.' : data.map((item) => `- ${item.text} [${item.id}]${[item.kind, item.project, item.waitingForAgent ? `waiting for an agent, ${item.waitingForAgent}` : ''].filter(Boolean).map((part) => `, ${part}`).join('')}`).join('\n')
        return result(words, { tickets: data })
      },
    },
    {
      name: 'read_project',
      title: 'Read a project',
      description: "A project's goal, notes, next bet, open tickets and its last finished bets.",
      inputSchema: { type: 'object', properties: { project: { type: 'string', description: "The project's name or id." } }, required: ['project'], additionalProperties: false },
      readOnly: true,
      async run(args) {
        const store = await open()
        const state = store.getState()
        const project = findProject(store, need(args, 'project', "the project's name or id"))
        const tickets = openTickets(project.id!, state.pool.values(), state.bets).map((item) => lineData(item, store))
        const recent = finishedBets(state)
          .filter((bet) => bet.projectId === project.id)
          .slice(0, 10)
          .map((bet) => betData(bet, store, new Date()))
        const data = { id: project.id, name: project.name, goal: project.goal, state: project.state, ...(project.nextBetText ? { nextBet: project.nextBetText } : {}), notes: project.notes ?? '', openTickets: tickets, lastFinished: recent }
        const words = [`# ${project.name} (${project.state})`, project.goal && `Goal: ${project.goal}`, project.nextBetText && `Next bet: ${project.nextBetText}`, `## Notes\n${project.notes?.trim() || '(none)'}`, `## Open tickets\n${tickets.map((item) => `- ${item.text} [${item.id}]`).join('\n') || '(none)'}`, `## Last finished bets\n${recent.map((bet) => `- ${bet.text}: ${bet.outcome}, bet ${bet.estimate}, took ${bet.took}`).join('\n') || '(none)'}`]
        return result(words.filter(Boolean).join('\n\n'), data)
      },
    },
    {
      name: 'read_bet',
      title: 'Read a bet',
      description: 'One bet, live or finished, with its scratchpad.',
      inputSchema: { type: 'object', properties: { bet: { type: 'string', description: "The bet's id." } }, required: ['bet'], additionalProperties: false },
      readOnly: true,
      async run(args) {
        const store = await open()
        const id = need(args, 'bet', "the bet's id")
        const bet = store.getState().bets.get(id)
        if (!bet) throw new ToolError(`There is no bet ${id}.`)
        const data: Json = { ...betData(bet, store, new Date()), notes: bet.notes ?? '' }
        return result(`${bet.text}\n${isActive(bet) ? data.timeLeft : `${data.outcome}, took ${data.took}`}, by ${data.by}\n\n${bet.notes?.trim() || '(an empty scratchpad)'}`, data)
      },
    },
    {
      name: 'ledger',
      title: 'The ledger',
      description: 'Finished bets with estimate, actual, outcome and who ran them, by project or by words in the text, with the rolling numbers kept apart for the person and for agents.',
      inputSchema: {
        type: 'object',
        properties: {
          project: { type: 'string', description: "A project's name or id." },
          words: { type: 'string', description: 'Words the bet text must contain.' },
          limit: { type: 'integer', minimum: 1, maximum: 200, description: 'How many rows, newest first. 20 when left out.' },
        },
        additionalProperties: false,
      },
      readOnly: true,
      async run(args) {
        const store = await open()
        const state = store.getState()
        const project = text(args, 'project') === undefined ? undefined : findProject(store, text(args, 'project')!)
        const words = text(args, 'words')?.toLowerCase()
        const limit = typeof args.limit === 'number' ? Math.max(1, Math.min(200, Math.floor(args.limit))) : 20
        const all = finishedBets(state)
        const rows = all.filter((bet) => (!project || bet.projectId === project.id) && (!words || bet.text.toLowerCase().includes(words))).slice(0, limit)
        const numbers = ledgerNumbers(all, state.settings.ledgerWindow)
        const ratio = (value: number | null) => (value === null ? 'not known yet' : `${value.toFixed(2)}× the estimate`)
        const data = { rows: rows.map((bet) => betData(bet, store, new Date())), person: numbers.yours, agents: numbers.agents }
        const lines = data.rows.map((bet) => `- ${bet.text}: ${bet.outcome}, bet ${bet.estimate}, took ${bet.took}, by ${bet.by}${bet.project ? `, ${bet.project}` : ''}`)
        return result(`${lines.join('\n') || 'No finished bet matches.'}\n\nThe person's last ${numbers.yours.counted} bets take ${ratio(numbers.yours.medianRatio)}. Agents' last ${numbers.agents.counted} take ${ratio(numbers.agents.medianRatio)}.`, data)
      },
    },
    {
      name: 'add_ticket',
      title: 'Add a ticket',
      description: 'A new pool line on a project, with a kind and a description, marked as added by an agent. It starts nothing: this is how an agent proposes work.',
      inputSchema: {
        type: 'object',
        properties: {
          text: { type: 'string', description: 'What needs doing, in a line.' },
          project: { type: 'string', description: "The project's name or id." },
          kind: { type: 'string', enum: [...TICKET_KINDS] },
          description: { type: 'string', description: 'More about it: steps, links, what done looks like.' },
        },
        required: ['text', 'project', 'kind'],
        additionalProperties: false,
      },
      readOnly: false,
      async run(args) {
        const store = await open()
        const project = findProject(store, need(args, 'project', "the project's name or id"))
        if (project.state === 'done') throw new ToolError(`${project.name} is done. Ask the person to bring it back first.`)
        const kind = ticketKindFromName(text(args, 'kind'))
        if (!kind) throw new ToolError(`kind is one of ${TICKET_KINDS.join(', ')}.`)
        const description = text(args, 'description')
        const item = await store.addPoolItem({ ...makePoolItem({ text: need(args, 'text', 'what needs doing'), createdAt: new Date(), projectId: project.id, kind: kind as TicketKind }), ...(description ? { description } : {}), addedBy: 'agent' })
        return result(`Added to ${project.name}: ${item.text} [${item.id}]. It waits in the pool, marked as added by an agent, and starts nothing.`, lineData(item, store))
      },
    },
    {
      name: 'start_bet',
      title: 'Bet on a ticket',
      description: "Start a bet on a pool line. A ticket handed to an agent uses the person's time; any other needs an estimate. Returns the bet's id, the ticket, the project's notes and when the time runs out.",
      inputSchema: {
        type: 'object',
        properties: {
          ticket: { type: 'string', description: "The pool line's id." },
          estimate: { type: 'string', description: 'How long you bet it takes, such as "45m" or "1h30m". Needed when the person allotted no time.' },
        },
        required: ['ticket'],
        additionalProperties: false,
      },
      readOnly: false,
      async run(args) {
        const store = await open()
        const state = store.getState()
        const id = need(args, 'ticket', "the pool line's id")
        const item = state.pool.get(id)
        if (!item) throw new ToolError(`There is no pool line ${id}. list_tickets shows what there is.`)
        const standing = poolStanding(item, state.bets)
        if (standing === 'running') throw new ToolError(`${item.text} already has a live bet (${item.betId}).`)
        if (standing === 'spent') throw new ToolError(`${item.text} was finished already.`)
        const typed = text(args, 'estimate')
        const estimate = typed === undefined ? undefined : parseDuration(typed)
        if (typed !== undefined && (estimate === null || estimate === undefined || estimate <= 0)) throw new ToolError(`"${typed}" is not a length. Write it like 45m or 1h30m.`)
        const allocated = item.assigned ?? estimate
        if (allocated === undefined || allocated === null) throw new ToolError('The person allotted no time to this one, so an estimate is needed, such as "45m". Be honest: the ledger records how it held.')
        if (allocated > state.settings.maxBet) throw new ToolError(`${formatShort(allocated)} is longer than the longest bet the person allows, ${formatShort(state.settings.maxBet)}. Split the work into tickets.`)
        const last = item.lastBetId === undefined ? undefined : state.bets.get(item.lastBetId)
        const now = new Date()
        const bet = await store.addBet({ ...betOnPoolItem(item, allocated, now, last), by: 'agent', agent: agent() })
        const project = bet.projectId === undefined ? undefined : state.projects.get(bet.projectId)
        const end = runsOutAt(bet)
        const data = { ...betData(bet, store, now), ticket: lineData(item, store), projectNotes: project?.notes ?? '', notes: bet.notes ?? '' }
        return result(
          `Started: I bet I could ${bet.text} in ${formatShort(allocated)}. Bet ${bet.id}. The time runs out at ${end ? timeOf(end) : 'the end of the estimate'}; ${left(bet, now)}.${project?.notes ? `\n\n## ${project.name}'s notes\n${project.notes.trim()}` : ''}${bet.notes ? `\n\n## The scratchpad so far\n${bet.notes.trim()}` : ''}`,
          data,
        )
      },
    },
    {
      name: 'note',
      title: 'Write in the scratchpad',
      description: 'Add one line to the scratchpad of a bet an agent started: a keyword, the words, and how deep it nests. Returns the time left.',
      inputSchema: {
        type: 'object',
        properties: {
          bet: { type: 'string', description: "The bet's id." },
          kind: { type: 'string', enum: [...NOTE_WORDS.keys()], description: 'The keyword. plain for a line without one.' },
          text: { type: 'string', description: 'The words of the line.' },
          depth: { type: 'integer', minimum: 0, maximum: 6, description: 'How far it nests under the line before. 0 when left out.' },
        },
        required: ['bet', 'text'],
        additionalProperties: false,
      },
      readOnly: false,
      async run(args) {
        const store = await open()
        const id = need(args, 'bet', "the bet's id")
        agentsLiveBet(store, id)
        const word = (text(args, 'kind') ?? 'plain').toLowerCase()
        const kind = NOTE_WORDS.get(word)
        if (!kind) throw new ToolError(`kind is one of ${[...NOTE_WORDS.keys()].join(', ')}.`)
        const line = noteLine(kind, need(args, 'text', 'the words of the line'), typeof args.depth === 'number' ? args.depth : 0)
        const changed = await store.changeBet(id, (current) => (isActive(current) ? { ...current, notes: withLine(current.notes, line) } : current))
        // The person may have ended it between the read and the write.
        if (!changed || !isActive(changed)) agentsLiveBet(await open(), id)
        return result(`Noted. ${left(changed!, new Date())}.`, { timeLeft: left(changed!, new Date()) })
      },
    },
    {
      name: 'time_left',
      title: 'Time left',
      description: 'The time left on a bet, below zero in overtime.',
      inputSchema: { type: 'object', properties: { bet: { type: 'string', description: "The bet's id." } }, required: ['bet'], additionalProperties: false },
      readOnly: true,
      async run(args) {
        const store = await open()
        const id = need(args, 'bet', "the bet's id")
        const bet = store.getState().bets.get(id)
        if (!bet) throw new ToolError(`There is no bet ${id}.`)
        if (!isActive(bet)) return result(`Bet ${id} has ended: ${bet.outcome}.`, { ended: true, outcome: bet.outcome })
        const now = new Date()
        return result(`${left(bet, now)}.`, { timeLeft: left(bet, now), secondsLeft: Math.round(remaining(bet, now) / 1000) })
      },
    },
    {
      name: 'finish_bet',
      title: 'Finish a bet',
      description: 'End a bet an agent started as done. The artifact is required. The clock decides between won and done in overtime.',
      inputSchema: {
        type: 'object',
        properties: { bet: { type: 'string', description: "The bet's id." }, artifact: { type: 'string', description: 'What it produced: a link, a path, a commit, or a line saying what now exists.' } },
        required: ['bet', 'artifact'],
        additionalProperties: false,
      },
      readOnly: false,
      async run(args) {
        const store = await open()
        const id = need(args, 'bet', "the bet's id")
        const artifact = need(args, 'artifact', 'what the bet produced')
        agentsLiveBet(store, id)
        const now = new Date()
        const done = await store.changeBet(id, (current) => (isActive(current) ? { ...finishBet(current, now), artifact } : current))
        if (!done || done.artifact !== artifact) agentsLiveBet(await open(), id)
        const words = done!.outcome === 'won' ? 'Won' : 'Done in overtime'
        return result(`${words}: bet ${formatShort(done!.allocated)}, took ${formatShort(done!.actual ?? 0)}. It is in the ledger as an agent's.`, betData(done!, store, now))
      },
    },
    {
      name: 'give_up',
      title: 'Give up a bet',
      description: 'End a bet an agent started as given up. The reason is required and is kept as a problem line. The ticket goes back to the pool for the next attempt.',
      inputSchema: {
        type: 'object',
        properties: { bet: { type: 'string', description: "The bet's id." }, reason: { type: 'string', description: 'Why, honestly, in a line.' } },
        required: ['bet', 'reason'],
        additionalProperties: false,
      },
      readOnly: false,
      async run(args) {
        const store = await open()
        const id = need(args, 'bet', "the bet's id")
        const reason = need(args, 'reason', 'why the bet is given up')
        agentsLiveBet(store, id)
        const now = new Date()
        const ended = await store.changeBet(id, (current) => (isActive(current) ? giveUpBet({ ...current, notes: withLine(current.notes, noteLine('problem', reason, 0)) }, now) : current))
        if (!ended || ended.outcome !== 'gaveUp') agentsLiveBet(await open(), id)
        return result(`Given up after ${formatShort(ended!.actual ?? 0)}. The reason is in the scratchpad${ended!.poolId ? ', and the ticket is back in the pool' : ''}.`, betData(ended!, store, now))
      },
    },
    {
      name: 'wait_for_ticket',
      title: 'Wait for a ticket',
      description: 'Wait until the person hands a ticket to an agent, and return it, at once if one is waiting already. For listening for work: take what it returns with start_bet, and call it again after.',
      inputSchema: {
        type: 'object',
        properties: { minutes: { type: 'number', minimum: 0, maximum: 30, description: 'How long to wait, up to 30. 5 when left out.' } },
        additionalProperties: false,
      },
      readOnly: true,
      async run(args) {
        const minutes = typeof args.minutes === 'number' ? Math.max(0, Math.min(30, args.minutes)) : 5
        const found = await nextWaiting(folder, minutes * 60_000)
        if (!found) return result(`No ticket was handed to an agent in ${formatShort(Math.round(minutes * 60) * 1000)}. Call wait_for_ticket again to keep listening.`, { waiting: false })
        return result(found.words, { waiting: true, ticket: { id: found.item.id, text: found.item.text, ...(found.project ? { project: found.project } : {}), ...(found.item.kind ? { kind: found.item.kind } : {}), ...(found.item.assigned !== undefined ? { allotted: formatShort(found.item.assigned) } : {}) } })
      },
    },
  ]
}

/** The client's name, from the handshake or a modern request's _meta, for the bets it starts. */
export function clientName(message: unknown): string | null {
  if (!isObject(message) || !isObject(message.params)) return null
  const params = message.params
  const info = isObject(params.clientInfo) ? params.clientInfo : isObject(params._meta) && isObject(params._meta['io.modelcontextprotocol/clientInfo']) ? params._meta['io.modelcontextprotocol/clientInfo'] : null
  return info && typeof info.name === 'string' && info.name.trim() !== '' ? agentName(info.name.trim()) : null
}

/** The names programs give themselves, as a person would say them: Claude Code's desktop app says "local-agent-mode-<server>". */
const KNOWN_CLIENTS: readonly [RegExp, string][] = [
  [/^local-agent-mode\b/i, 'Claude Code'],
  [/^claude[-_ ]?code\b/i, 'Claude Code'],
  [/^claude[-_ ]?(ai|desktop)\b/i, 'Claude'],
]

/** The name to put on an agent's bets. */
export function agentName(client: string): string {
  return KNOWN_CLIENTS.find(([pattern]) => pattern.test(client))?.[1] ?? client
}
