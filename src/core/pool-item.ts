import { type TicketKind, ticketKindFromName } from './bet.ts'
import { between, type Duration, inSeconds, readDate, readInt, readText, SECOND, writeDate } from './time.ts'

/**
 * One line in the pool: something that could become a bet.
 *
 * The pool is a menu, not a queue. Lines have no dates, no order and no
 * counts. A line that goes untouched for a while fades out of the usual
 * view but is never deleted by the program.
 *
 * A line with a project and a kind is a ticket. It may have a description,
 * and it may be handed to an agent with a time allotted.
 */
export interface PoolItem {
  id?: string
  text: string
  createdAt: Date
  /** The last time the line was added, edited or looked at on purpose. */
  touchedAt: Date
  projectId?: string
  kind?: TicketKind
  /** What a ticket is about, at more length. In the file it is the body. */
  description?: string
  /** The time allotted when handing it to an agent. */
  assigned?: Duration
  /** Set on a line an agent added, until the person touches it. */
  addedBy?: 'agent'
  /** The bet now running on it. While that bet is live the line is hidden. */
  betId?: string
  /** How many bets on it were given up. */
  attempts?: number
  /** The last bet on it that was given up, so the next one brings its notes along. */
  lastBetId?: string
}

export function makePoolItem(fields: Partial<PoolItem> & Pick<PoolItem, 'text' | 'createdAt'>): PoolItem {
  return { touchedAt: fields.createdAt, ...fields }
}

export function isFaded(item: PoolItem, now: Date, fadeAfter: Duration): boolean {
  return between(item.touchedAt, now) > fadeAfter
}

/** A ticket is a pool line that belongs to a project and has a kind. */
export function isTicket(item: PoolItem): boolean {
  return item.projectId !== undefined && item.kind !== undefined
}

/** A pool line as a file's header gives it. `description` is the file's body, and is passed in with the rest. */
export function poolItemFromJson(id: string, json: Record<string, unknown>): PoolItem {
  const createdAt = readDate(json.createdAt) ?? new Date()
  const item: PoolItem = {
    id,
    text: readText(json.text) ?? '',
    createdAt,
    touchedAt: readDate(json.touchedAt) ?? createdAt,
  }
  for (const key of ['projectId', 'description', 'betId', 'lastBetId'] as const) {
    const value = readText(json[key])
    if (value !== undefined) item[key] = value
  }
  const kind = ticketKindFromName(json.kind)
  if (kind) item.kind = kind
  if (json.assignedSeconds !== undefined && json.assignedSeconds !== null) item.assigned = readInt(json.assignedSeconds) * SECOND
  if (json.addedBy === 'agent') item.addedBy = 'agent'
  const attempts = readInt(json.attempts)
  if (attempts > 0) item.attempts = attempts
  return item
}

export function poolItemToJson(item: PoolItem): Record<string, unknown> {
  const json: Record<string, unknown> = {
    text: item.text,
    createdAt: writeDate(item.createdAt),
    touchedAt: writeDate(item.touchedAt),
  }
  if (item.projectId !== undefined) json.projectId = item.projectId
  if (item.kind !== undefined) json.kind = item.kind
  if (item.assigned !== undefined) json.assignedSeconds = inSeconds(item.assigned)
  if (item.addedBy !== undefined) json.addedBy = item.addedBy
  if (item.betId !== undefined) json.betId = item.betId
  if (item.attempts !== undefined && item.attempts > 0) json.attempts = item.attempts
  if (item.lastBetId !== undefined) json.lastBetId = item.lastBetId
  if (item.description !== undefined) json.description = item.description
  return json
}
