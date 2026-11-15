import { type Bet, betFromJson, betToJson, BET_OUTCOMES, TICKET_KINDS } from './bet.ts'
import { type BetSettings, settingsFromJson, settingsToJson } from './bet-settings.ts'
import { plainInline } from './notes-outline.ts'
import { type PoolItem, poolItemFromJson, poolItemToJson } from './pool-item.ts'
import { type Project, projectFromJson, projectToJson, PROJECT_STATES } from './project.ts'
import { readDate } from './time.ts'

/**
 * The files of a vault, as text in and an object out, and back.
 *
 * A file is a header and a body. The header sits between two lines of
 * `---`, one `key: value` to a line and nothing nested. Words a person
 * wrote are JSON strings in double quotes, so the header is valid YAML for
 * any other tool and this small reader is enough. The body is markdown: a
 * bet's scratchpad, a project's notes, a pool line's description.
 *
 * A header line the program does not know is kept and written back as it
 * was. A file that cannot be read is reported with what is wrong and on
 * which line, and never guessed at.
 */

/** A file the program could not use: where it is, what is wrong with it, and on which line when it is one line's doing. */
export interface Fault {
  path: string
  line?: number
  message: string
}

/** What reading a file gives: the thing, with the header lines the program did not know, or the reason it could not be read. */
export type FileRead<T> = { ok: true; value: T; extra: string[] } | { ok: false; fault: Fault }

const FENCE = '---'
const KEY_VALUE = /^([A-Za-z_][\w-]*)[ \t]*:(?:[ \t]+(.*))?$/

interface Header {
  values: Map<string, string>
  /** The line each key was on, counted from 1 in the file. */
  lines: Map<string, number>
  /** Each key's line as it was written. */
  raw: Map<string, string>
  /** Comments, in the order they came. */
  comments: string[]
}

class FileFault extends Error {
  readonly line: number | undefined
  constructor(message: string, line?: number) {
    super(message)
    this.line = line
  }
}

function tidy(text: string): string {
  return text.replace(/^﻿/, '').replace(/\r\n?/g, '\n')
}

/** Splits a file into its header, if it has one, and its body. */
function split(text: string): { header: Header | null; body: string } {
  const clean = tidy(text)
  const lines = clean.split('\n')
  if (lines[0].trimEnd() !== FENCE) return { header: null, body: stripOneNewline(clean) }
  const close = lines.findIndex((line, index) => index > 0 && line.trimEnd() === FENCE)
  if (close < 0) throw new FileFault('The header is not closed. Put a line of --- after its last field.', 1)

  const header: Header = { values: new Map(), lines: new Map(), raw: new Map(), comments: [] }
  for (let index = 1; index < close; index++) {
    const line = lines[index]
    const number = index + 1
    if (line.trim() === '') continue
    if (line.trimStart().startsWith('#')) {
      header.comments.push(line)
      continue
    }
    const match = KEY_VALUE.exec(line.trimEnd())
    if (!match) throw new FileFault('This line is not "key: value". Each line of the header is one field.', number)
    const key = match[1]
    if (header.values.has(key)) throw new FileFault(`"${key}" is written twice. Keep one of them.`, number)
    header.values.set(key, readValue(match[2] ?? '', key, number))
    header.lines.set(key, number)
    header.raw.set(key, line)
  }
  return { header, body: stripOneNewline(lines.slice(close + 1).join('\n')) }
}

function stripOneNewline(text: string): string {
  return text.endsWith('\n') ? text.slice(0, -1) : text
}

function readValue(written: string, key: string, line: number): string {
  const value = written.trim()
  if (value.startsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(value)
      if (typeof parsed === 'string') return parsed
    } catch {
      // Reported below.
    }
    throw new FileFault(`The quotes round "${key}" are not closed, or a quote inside them has no backslash before it.`, line)
  }
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1).replaceAll("''", "'")
  return value
}

/** A value that can be written without quotes: an id, a date, a number, a word. */
const BARE = /^-?[A-Za-z0-9][A-Za-z0-9_.:+-]*$/

type Field = [key: string, value: unknown, how: 'words' | 'plain']

function writeFile(fields: readonly Field[], extra: readonly string[], body: string | undefined): string {
  const lines = [FENCE]
  for (const [key, value, how] of fields) {
    if (value === undefined || value === null) continue
    const text = String(value)
    lines.push(`${key}: ${how === 'plain' && BARE.test(text) ? text : JSON.stringify(text)}`)
  }
  lines.push(...extra, FENCE)
  return `${lines.join('\n')}\n${body === undefined || body === '' ? '' : `${body}\n`}`
}

function failure(path: string, error: unknown): { ok: false; fault: Fault } {
  if (error instanceof FileFault) return { ok: false, fault: error.line === undefined ? { path, message: error.message } : { path, line: error.line, message: error.message } }
  return { ok: false, fault: { path, message: error instanceof Error ? error.message : String(error) } }
}

/** The header as the plain record the models read, with the body under `bodyKey` when there is one. */
function record(header: Header, known: ReadonlySet<string>, body: string, bodyKey: string): { json: Record<string, unknown>; extra: string[] } {
  const json: Record<string, unknown> = {}
  const extra = [...header.comments]
  for (const [key, value] of header.values) {
    if (known.has(key)) {
      if (value !== '') json[key] = value
    } else extra.push(header.raw.get(key)!)
  }
  if (body !== '') json[bodyKey] = body
  return { json, extra }
}

function need(header: Header, key: string): string {
  const value = header.values.get(key)
  if (value === undefined || value === '') throw new FileFault(`There is no "${key}" in the header. Add a line for it.`)
  return value
}

function checkDate(header: Header, key: string): void {
  const value = header.values.get(key)
  if (value === undefined || value === '') return
  if (!readDate(value)) throw new FileFault(`"${key}" is not a date. Write it like 2026-11-15T14:32:05.000Z.`, header.lines.get(key))
}

function checkCount(header: Header, key: string, least: number): void {
  const value = header.values.get(key)
  if (value === undefined || value === '') return
  if (!/^\d+$/.test(value) || Number(value) < least) {
    throw new FileFault(`"${key}" is not a whole number${least > 0 ? ` of ${least} or more` : ''}. It is a count of seconds or of times, such as 2700.`, header.lines.get(key))
  }
}

function checkOneOf(header: Header, key: string, allowed: readonly string[]): void {
  const value = header.values.get(key)
  if (value === undefined || value === '') return
  if (!allowed.includes(value)) throw new FileFault(`"${key}" is "${value}". It can be ${allowed.slice(0, -1).join(', ')} or ${allowed.at(-1)}.`, header.lines.get(key))
}

const BET_KEYS = new Set([
  'id',
  'text',
  'allocatedSeconds',
  'startedAt',
  'pausedTotalSeconds',
  'pauseCount',
  'pausedAt',
  'resumedAt',
  'finishedAt',
  'outcome',
  'actualSeconds',
  'attempt',
  'previousBetId',
  'projectId',
  'ticketKind',
  'poolId',
  'by',
  'agent',
  'artifact',
])

/** Reads a bet's file. Its scratchpad is the body. */
export function readBetFile(path: string, text: string): FileRead<Bet> {
  try {
    const { header, body } = split(text)
    if (!header) throw new FileFault('There is no header. A bet\'s file starts with a line of ---, then its fields, then another ---.', 1)
    const id = need(header, 'id')
    need(header, 'text')
    need(header, 'allocatedSeconds')
    need(header, 'startedAt')
    checkCount(header, 'allocatedSeconds', 1)
    for (const key of ['pausedTotalSeconds', 'pauseCount', 'actualSeconds']) checkCount(header, key, 0)
    checkCount(header, 'attempt', 1)
    for (const key of ['startedAt', 'pausedAt', 'resumedAt', 'finishedAt']) checkDate(header, key)
    checkOneOf(header, 'outcome', BET_OUTCOMES)
    checkOneOf(header, 'ticketKind', TICKET_KINDS)
    checkOneOf(header, 'by', ['agent'])
    const finished = header.values.get('finishedAt')
    const outcome = header.values.get('outcome')
    if (finished && !outcome) throw new FileFault('The bet has a "finishedAt" and no "outcome". Add outcome: won, overtime or gaveUp.', header.lines.get('finishedAt'))
    if (outcome && !finished) throw new FileFault('The bet has an "outcome" and no "finishedAt". Add when it finished, or take the outcome out.', header.lines.get('outcome'))
    const { json, extra } = record(header, BET_KEYS, body, 'notes')
    return { ok: true, value: betFromJson(id, json), extra }
  } catch (error) {
    return failure(path, error)
  }
}

/** A bet as its file's text. `extra` is the header lines the program did not know when it read the file. */
export function writeBetFile(bet: Bet, extra: readonly string[] = []): string {
  const json = betToJson(bet)
  return writeFile(
    [
      ['id', bet.id, 'plain'],
      ['text', json.text, 'words'],
      ['allocatedSeconds', json.allocatedSeconds, 'plain'],
      ['startedAt', json.startedAt, 'plain'],
      ['pausedTotalSeconds', json.pausedTotalSeconds, 'plain'],
      ['pauseCount', json.pauseCount, 'plain'],
      ['pausedAt', json.pausedAt, 'plain'],
      ['resumedAt', json.resumedAt, 'plain'],
      ['finishedAt', json.finishedAt, 'plain'],
      ['outcome', json.outcome, 'plain'],
      ['actualSeconds', json.actualSeconds, 'plain'],
      ['attempt', json.attempt, 'plain'],
      ['previousBetId', json.previousBetId, 'plain'],
      ['projectId', json.projectId, 'plain'],
      ['ticketKind', json.ticketKind, 'plain'],
      ['poolId', json.poolId, 'plain'],
      ['by', json.by, 'plain'],
      ['agent', json.agent, 'words'],
      ['artifact', json.artifact, 'words'],
    ],
    extra,
    bet.notes,
  )
}

const PROJECT_KEYS = new Set(['id', 'name', 'goal', 'state', 'parked', 'createdAt', 'nextBetText', 'nextBetAllocatedSeconds', 'completedAt', 'closing'])

/** Reads a project's file. Its notes are the body. */
export function readProjectFile(path: string, text: string): FileRead<Project> {
  try {
    const { header, body } = split(text)
    if (!header) throw new FileFault('There is no header. A project\'s file starts with a line of ---, then its fields, then another ---.', 1)
    const id = need(header, 'id')
    need(header, 'name')
    need(header, 'createdAt')
    for (const key of ['createdAt', 'completedAt']) checkDate(header, key)
    checkOneOf(header, 'state', PROJECT_STATES)
    checkCount(header, 'nextBetAllocatedSeconds', 1)
    const { json, extra } = record(header, PROJECT_KEYS, body, 'notes')
    if (json.parked !== undefined) json.parked = json.parked === 'true'
    return { ok: true, value: projectFromJson(id, json), extra }
  } catch (error) {
    return failure(path, error)
  }
}

export function writeProjectFile(project: Project, extra: readonly string[] = []): string {
  const json = projectToJson(project)
  return writeFile(
    [
      ['id', project.id, 'plain'],
      ['name', json.name, 'words'],
      ['goal', json.goal, 'words'],
      ['state', json.state, 'plain'],
      ['createdAt', json.createdAt, 'plain'],
      ['nextBetText', json.nextBetText, 'words'],
      ['nextBetAllocatedSeconds', json.nextBetAllocatedSeconds, 'plain'],
      ['completedAt', json.completedAt, 'plain'],
      ['closing', json.closing, 'words'],
    ],
    extra,
    project.notes,
  )
}

const POOL_KEYS = new Set(['id', 'text', 'createdAt', 'touchedAt', 'projectId', 'kind', 'assignedSeconds', 'addedBy', 'betId', 'attempts', 'lastBetId'])

/** What the folder says about a file, for one that says nothing about itself. */
export interface FileDates {
  created?: Date
  modified?: Date
}

/**
 * Reads a pool line's file. Its description is the body.
 *
 * A file with no header is still a pool line, so a note saved from any
 * editor lands in the pool: its first line is the text, the rest is the
 * description, its dates are the file's, and its id comes from its name.
 */
export function readPoolFile(path: string, text: string, dates: FileDates = {}): FileRead<PoolItem> {
  try {
    const { header, body } = split(text)
    if (!header) return { ok: true, value: looseNote(path, body, dates), extra: [] }
    const id = need(header, 'id')
    need(header, 'text')
    for (const key of ['createdAt', 'touchedAt']) checkDate(header, key)
    checkOneOf(header, 'kind', TICKET_KINDS)
    checkOneOf(header, 'addedBy', ['agent'])
    checkCount(header, 'assignedSeconds', 1)
    checkCount(header, 'attempts', 0)
    const { json, extra } = record(header, POOL_KEYS, body, 'description')
    const item = poolItemFromJson(id, json)
    if (json.createdAt === undefined) {
      item.createdAt = dates.created ?? dates.modified ?? item.createdAt
      if (json.touchedAt === undefined) item.touchedAt = dates.modified ?? item.createdAt
    }
    return { ok: true, value: item, extra }
  } catch (error) {
    return failure(path, error)
  }
}

function looseNote(path: string, body: string, dates: FileDates): PoolItem {
  const lines = body.split('\n')
  const first = lines.findIndex((line) => line.trim() !== '')
  if (first < 0) throw new FileFault('The file is empty. Write a line in it, or delete it.')
  const text = lines[first].trim().replace(/^#{1,6}\s+/, '')
  const description = lines
    .slice(first + 1)
    .join('\n')
    .trim()
  const createdAt = dates.created ?? dates.modified ?? new Date()
  const item: PoolItem = { id: `f-${slugOf(fileStem(path), 'note')}`, text, createdAt, touchedAt: dates.modified ?? createdAt }
  if (description !== '') item.description = description
  return item
}

export function writePoolFile(item: PoolItem, extra: readonly string[] = []): string {
  const json = poolItemToJson(item)
  return writeFile(
    [
      ['id', item.id, 'plain'],
      ['text', json.text, 'words'],
      ['createdAt', json.createdAt, 'plain'],
      ['touchedAt', json.touchedAt, 'plain'],
      ['projectId', json.projectId, 'plain'],
      ['kind', json.kind, 'plain'],
      ['assignedSeconds', json.assignedSeconds, 'plain'],
      ['addedBy', json.addedBy, 'plain'],
      ['betId', json.betId, 'plain'],
      ['attempts', json.attempts, 'plain'],
      ['lastBetId', json.lastBetId, 'plain'],
    ],
    extra,
    item.description,
  )
}

/** The name of the file the rules of a person's bets are kept in, at the top of the vault. */
export const SETTINGS_FILE = 'settings.json'

/**
 * Reads `settings.json`. `raw` is everything the file held, so that a key
 * the program does not know is still there when the file is written again.
 */
export function readSettingsFile(text: string): { ok: true; value: BetSettings; raw: Record<string, unknown> } | { ok: false; fault: Fault } {
  try {
    const parsed: unknown = JSON.parse(tidy(text))
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('It has to be one JSON object, in curly brackets.')
    const raw = parsed as Record<string, unknown>
    return { ok: true, value: settingsFromJson(raw), raw }
  } catch (error) {
    return { ok: false, fault: { path: SETTINGS_FILE, message: `The settings could not be read, so the usual ones are in use. ${error instanceof Error ? error.message : String(error)}` } }
  }
}

export function writeSettingsFile(settings: BetSettings, raw: Record<string, unknown> = {}): string {
  const { shortcutName: _, ...kept } = raw
  return `${JSON.stringify({ ...kept, ...settingsToJson(settings) }, null, 2)}\n`
}

/** Which kind of thing a path in a vault holds, from the folder it is in. Null for a path that is none of the program's. */
export function kindOfPath(path: string): 'bet' | 'project' | 'pool' | 'settings' | null {
  if (path === SETTINGS_FILE) return 'settings'
  if (!path.toLowerCase().endsWith('.md')) return null
  if (path.startsWith('bets/')) return 'bet'
  if (/^projects\/[^/]+$/.test(path)) return 'project'
  if (/^pool\/[^/]+$/.test(path)) return 'pool'
  return null
}

function fileStem(path: string): string {
  const name = path.split('/').at(-1) ?? path
  return name.replace(/\.md$/i, '')
}

/**
 * A few words of a text, fit for a file's name: lower case, letters and
 * digits, joined by dashes. Markup is left out. `fallback` is used when the
 * text has no letter or digit in it.
 */
export function slugOf(text: string, fallback: string): string {
  const plain = plainInline(text)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
  const words = plain.split(/[^a-z0-9]+/).filter((word) => word !== '')
  let slug = ''
  for (const word of words.slice(0, 7)) {
    const next = slug === '' ? word : `${slug}-${word}`
    if (next.length > 48) break
    slug = next
  }
  return slug === '' ? (words[0]?.slice(0, 48) ?? fallback) : slug
}

const pad = (value: number, width = 2) => String(value).padStart(width, '0')

/** A path no file has yet: `wanted`, or `wanted` with -2, -3 and so on before its ending. Windows does not tell A from a in a name. */
export function freePath(wanted: string, taken: (path: string) => boolean): string {
  if (!taken(wanted)) return wanted
  const dot = wanted.lastIndexOf('.')
  const [stem, ending] = dot < 0 ? [wanted, ''] : [wanted.slice(0, dot), wanted.slice(dot)]
  for (let count = 2; ; count++) {
    const path = `${stem}-${count}${ending}`
    if (!taken(path)) return path
  }
}

/** Where a new bet's file goes: a folder for its month, and a name with the local date and time and a few words of its text. */
export function betPath(bet: Pick<Bet, 'text' | 'startedAt'>): string {
  const at = bet.startedAt
  const month = `${at.getFullYear()}-${pad(at.getMonth() + 1)}`
  return `bets/${month}/${month}-${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}-${slugOf(bet.text, 'bet')}.md`
}

export function projectPath(project: Pick<Project, 'name'>): string {
  return `projects/${slugOf(project.name, 'project')}.md`
}

export function poolPath(item: Pick<PoolItem, 'text'>): string {
  return `pool/${slugOf(item.text, 'line')}.md`
}

function stamp(at: Date): string {
  return `${at.getUTCFullYear()}${pad(at.getUTCMonth() + 1)}${pad(at.getUTCDate())}-${pad(at.getUTCHours())}${pad(at.getUTCMinutes())}${pad(at.getUTCSeconds())}`
}

function freeId(wanted: string, taken: (id: string) => boolean): string {
  if (!taken(wanted)) return wanted
  for (let count = 2; ; count++) {
    if (!taken(`${wanted}-${count}`)) return `${wanted}-${count}`
  }
}

/** An id for a new bet: `b-` and the moment it was made, in UTC. It never changes afterwards. */
export function newBetId(now: Date, taken: (id: string) => boolean): string {
  return freeId(`b-${stamp(now)}`, taken)
}

export function newPoolId(now: Date, taken: (id: string) => boolean): string {
  return freeId(`p-${stamp(now)}`, taken)
}

/** An id for a new project: a few words of its name. */
export function newProjectId(name: string, taken: (id: string) => boolean): string {
  return freeId(slugOf(name, 'project'), taken)
}
