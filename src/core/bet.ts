import { type Duration, between, inSeconds, readDate, readInt, readText, SECOND, writeDate } from './time.ts'

/**
 * How a finished bet ended.
 *
 * - `won`: finished before the estimate ran out.
 * - `overtime`: finished, but after the estimate ran out. The bet is still
 *   done; the overrun is recorded, not punished.
 * - `gaveUp`: abandoned. A later retry links back through `previousBetId`.
 */
export const BET_OUTCOMES = ['won', 'overtime', 'gaveUp'] as const
export type BetOutcome = (typeof BET_OUTCOMES)[number]

export function betOutcomeFromName(name: unknown): BetOutcome | undefined {
  return BET_OUTCOMES.find((outcome) => outcome === name)
}

/** What a ticket is: the kind a pool line with a project carries, and the bet made on it. */
export const TICKET_KINDS = ['task', 'feature', 'bug'] as const
export type TicketKind = (typeof TICKET_KINDS)[number]

export function ticketKindFromName(name: unknown): TicketKind | undefined {
  return TICKET_KINDS.find((kind) => kind === name)
}

/**
 * A single "I bet I could ⟨text⟩ in ⟨allocated⟩".
 *
 * Time is worked out from timestamps, never from ticks, so a machine that
 * slept shows the right time as soon as it wakes. Pauses are taken out of
 * the elapsed time.
 */
export interface Bet {
  id?: string
  text: string
  /** The estimate the bet was made with. */
  allocated: Duration
  startedAt: Date
  /** Total time spent paused, leaving out a pause that is still open. */
  pausedTotal: Duration
  /** Set while the bet is paused. */
  pausedAt?: Date
  pauseCount: number
  /** When it last came out of a pause. A finish cannot be moved back before this. */
  resumedAt?: Date
  finishedAt?: Date
  outcome?: BetOutcome
  /** Working time at the moment the bet finished: elapsed less pauses. */
  actual?: Duration
  /** 1 for a first attempt, 2 for the retry of a bet that was given up, and so on. */
  attempt: number
  previousBetId?: string
  projectId?: string
  /** A link or a note pointing at what the bet produced. */
  artifact?: string
  /** The scratchpad written while the bet ran. Kept whatever the outcome. */
  notes?: string
  /** The kind of the ticket it was bet from. */
  ticketKind?: TicketKind
  /** The pool line it was bet from. */
  poolId?: string
  /** Set when an agent runs the bet. A bet with no `by` is the person's own. */
  by?: 'agent'
  /** The agent's name, such as "Claude Code". */
  agent?: string
}

/** A bet from its parts, with the counts a new one starts at. */
export function makeBet(fields: Partial<Bet> & Pick<Bet, 'text' | 'allocated' | 'startedAt'>): Bet {
  return { pausedTotal: 0, pauseCount: 0, attempt: 1, ...fields }
}

export function isActive(bet: Bet): boolean {
  return bet.finishedAt === undefined
}

export function isFinished(bet: Bet): boolean {
  return bet.finishedAt !== undefined
}

export function isPaused(bet: Bet): boolean {
  return isActive(bet) && bet.pausedAt !== undefined
}

export function hasNotes(bet: { notes?: string }): boolean {
  return (bet.notes ?? '').trim() !== ''
}

export function isAgentBet(bet: Bet): boolean {
  return bet.by === 'agent'
}

/** Working time so far, or the recorded `actual` once finished. */
export function elapsed(bet: Bet, now: Date): Duration {
  if (bet.actual !== undefined) return bet.actual
  const end = bet.pausedAt ?? bet.finishedAt ?? now
  return Math.max(0, between(bet.startedAt, end) - bet.pausedTotal)
}

/** Time left on the estimate. Negative once the bet is in overtime. */
export function remaining(bet: Bet, now: Date): Duration {
  return bet.allocated - elapsed(bet, now)
}

export function isOvertime(bet: Bet, now: Date): boolean {
  return remaining(bet, now) < 0
}

/** How far past the estimate a finished bet ran. Zero for a won bet. */
export function overrun(bet: Bet): Duration {
  return bet.actual === undefined ? 0 : Math.max(0, bet.actual - bet.allocated)
}

/** A bet as a file's header gives it. `notes` is the file's body, and is passed in with the rest. */
export function betFromJson(id: string, json: Record<string, unknown>): Bet {
  const bet: Bet = {
    id,
    text: readText(json.text) ?? '',
    allocated: readInt(json.allocatedSeconds) * SECOND,
    startedAt: readDate(json.startedAt) ?? new Date(),
    pausedTotal: readInt(json.pausedTotalSeconds) * SECOND,
    pauseCount: readInt(json.pauseCount),
    attempt: readInt(json.attempt, 1),
  }
  const pausedAt = readDate(json.pausedAt)
  if (pausedAt) bet.pausedAt = pausedAt
  const resumedAt = readDate(json.resumedAt)
  if (resumedAt) bet.resumedAt = resumedAt
  const finishedAt = readDate(json.finishedAt)
  if (finishedAt) bet.finishedAt = finishedAt
  const outcome = betOutcomeFromName(json.outcome)
  if (outcome) bet.outcome = outcome
  if (json.actualSeconds !== undefined && json.actualSeconds !== null) bet.actual = readInt(json.actualSeconds) * SECOND
  for (const key of ['previousBetId', 'projectId', 'artifact', 'notes', 'poolId', 'agent'] as const) {
    const value = readText(json[key])
    if (value !== undefined) bet[key] = value
  }
  const ticketKind = ticketKindFromName(json.ticketKind)
  if (ticketKind) bet.ticketKind = ticketKind
  if (json.by === 'agent') bet.by = 'agent'
  return bet
}

/** A bet as it is written to a file: the web app's field names, and the new ones after them. */
export function betToJson(bet: Bet): Record<string, unknown> {
  const json: Record<string, unknown> = {
    text: bet.text,
    allocatedSeconds: inSeconds(bet.allocated),
    startedAt: writeDate(bet.startedAt),
    pausedTotalSeconds: inSeconds(bet.pausedTotal),
    pauseCount: bet.pauseCount,
    attempt: bet.attempt,
  }
  if (bet.pausedAt) json.pausedAt = writeDate(bet.pausedAt)
  if (bet.resumedAt) json.resumedAt = writeDate(bet.resumedAt)
  if (bet.finishedAt) json.finishedAt = writeDate(bet.finishedAt)
  if (bet.outcome) json.outcome = bet.outcome
  if (bet.actual !== undefined) json.actualSeconds = inSeconds(bet.actual)
  for (const key of ['previousBetId', 'projectId', 'ticketKind', 'poolId', 'by', 'agent', 'artifact', 'notes'] as const) {
    if (bet[key] !== undefined) json[key] = bet[key]
  }
  return json
}
