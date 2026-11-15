import { betFromJson, type Bet } from './bet.ts'
import { settingsFromJson } from './bet-settings.ts'
import { poolItemFromJson } from './pool-item.ts'
import { projectFromJson } from './project.ts'
import { readDate } from './time.ts'
import { betPath, freePath, poolPath, projectPath, SETTINGS_FILE, writeBetFile, writePoolFile, writeProjectFile, writeSettingsFile } from './vault-file.ts'

/**
 * Bringing in the web app's bets. The web app kept everything in a Firebase
 * Realtime Database, under `users/<id>/`: `bets`, `projects`, `pool` and
 * `settings/bets`. The person exports that database as one JSON file, by
 * hand, once, and this turns it into the files of a vault.
 *
 * Ids are kept, so a retry still points at the bet it retried and a bet at
 * its project. An id already in the vault is skipped, so bringing the same
 * file in twice writes nothing the second time.
 */

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)
const BRANCHES = ['bets', 'projects', 'pool', 'settings'] as const
const isUser = (value: unknown): boolean => isObject(value) && BRANCHES.some((branch) => isObject(value[branch]))

/** One person's data in an export, and how much of it there is. */
export interface ExportUser {
  /** The id under `users`, or empty when the file is one person's data and names nobody. */
  id: string
  bets: number
  projects: number
  pool: number
}

/**
 * The people an export holds. The file may be the whole database, the
 * `users` branch, or one person's branch.
 */
export function usersInExport(exported: unknown): ExportUser[] {
  return Object.entries(usersOf(exported)).map(([id, user]) => ({
    id,
    bets: count(user.bets),
    projects: count(user.projects),
    pool: count(user.pool),
  }))
}

function usersOf(exported: unknown): Record<string, Json> {
  if (!isObject(exported)) return {}
  if (isUser(exported)) return { '': exported }
  const branch = isObject(exported.users) ? exported.users : exported
  const users: Record<string, Json> = {}
  for (const [id, user] of Object.entries(branch)) {
    if (isObject(user) && isUser(user)) users[id] = user
  }
  return users
}

const count = (branch: unknown) => (isObject(branch) ? Object.keys(branch).length : 0)

/** What is already in the vault, so nothing is brought in twice and no file is written over. */
export interface VaultContents {
  betIds: ReadonlySet<string>
  projectIds: ReadonlySet<string>
  poolIds: ReadonlySet<string>
  /** Every path in use, lower case. */
  paths: ReadonlySet<string>
  hasSettings: boolean
}

export interface ImportCount {
  /** How many the export holds. */
  found: number
  /** How many are to be written. */
  written: number
  /** How many are in the vault already, and so are left alone. */
  already: number
}

/** What bringing an export in would do: the files to write, and what to tell the person. */
export interface ImportPlan {
  files: { path: string; text: string }[]
  bets: ImportCount
  projects: ImportCount
  pool: ImportCount
  /** Whether the rules of bets come in too. They do only when the vault has none of its own. */
  settings: 'written' | 'kept' | 'none'
  /** Each thing that could not be read, by name, with why. */
  unreadable: string[]
}

/**
 * Works out what bringing one person's data in would write. Nothing is
 * written here: the caller writes `files`.
 */
export function planImport(exported: unknown, userId: string, vault: VaultContents): ImportPlan {
  const user = usersOf(exported)[userId]
  const plan: ImportPlan = {
    files: [],
    bets: { found: 0, written: 0, already: 0 },
    projects: { found: 0, written: 0, already: 0 },
    pool: { found: 0, written: 0, already: 0 },
    settings: 'none',
    unreadable: [],
  }
  if (!user) return plan

  const taken = new Set(vault.paths)
  const place = (wanted: string, text: string) => {
    const path = freePath(wanted, (candidate) => taken.has(candidate.toLowerCase()))
    taken.add(path.toLowerCase())
    plan.files.push({ path, text })
  }
  const each = (branch: unknown, counts: ImportCount, have: ReadonlySet<string>, name: string, write: (id: string, record: Json) => void) => {
    if (!isObject(branch)) return
    for (const [id, record] of Object.entries(branch)) {
      counts.found++
      if (have.has(id)) {
        counts.already++
        continue
      }
      try {
        if (!isObject(record)) throw new Error('it is not a record')
        write(id, record)
        counts.written++
      } catch (error) {
        plan.unreadable.push(`${name} ${id}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
  }

  each(user.bets, plan.bets, vault.betIds, 'Bet', (id, record) => {
    if (typeof record.text !== 'string' || record.text.trim() === '') throw new Error('it has no text')
    if (!(Number(record.allocatedSeconds) > 0)) throw new Error('it has no estimate')
    if (!readDate(record.startedAt)) throw new Error('it has no start time')
    const bet: Bet = betFromJson(id, record)
    if (bet.finishedAt && !bet.outcome) throw new Error('it is finished and has no outcome')
    place(betPath(bet), writeBetFile(bet))
  })
  each(user.projects, plan.projects, vault.projectIds, 'Project', (id, record) => {
    if (typeof record.name !== 'string' || record.name.trim() === '') throw new Error('it has no name')
    const project = projectFromJson(id, record)
    place(projectPath(project), writeProjectFile(project))
  })
  each(user.pool, plan.pool, vault.poolIds, 'Pool line', (id, record) => {
    if (typeof record.text !== 'string' || record.text.trim() === '') throw new Error('it has no text')
    const item = poolItemFromJson(id, record)
    place(poolPath(item), writePoolFile(item))
  })

  const settings = isObject(user.settings) ? user.settings.bets : undefined
  if (isObject(settings)) {
    if (vault.hasSettings) plan.settings = 'kept'
    else {
      plan.settings = 'written'
      plan.files.push({ path: SETTINGS_FILE, text: writeSettingsFile(settingsFromJson(settings)) })
    }
  }
  return plan
}

/** What was brought in, in sentences for the person. */
export function describeImport(plan: ImportPlan): string[] {
  const line = (counts: ImportCount, one: string, many: string) => {
    if (counts.found === 0) return []
    const word = (n: number) => `${n} ${n === 1 ? one : many}`
    const already = counts.already > 0 ? `, and ${counts.already} already here` : ''
    return [`${word(counts.written)} brought in of ${counts.found} in the file${already}.`]
  }
  const lines = [...line(plan.bets, 'bet', 'bets'), ...line(plan.projects, 'project', 'projects'), ...line(plan.pool, 'pool line', 'pool lines')]
  if (plan.settings === 'written') lines.push('The rules of your bets came in too.')
  if (plan.settings === 'kept') lines.push('This vault has rules of its own, so the web app\'s were left out.')
  if (lines.length === 0) lines.push('The file has no bets, projects or pool lines in it.')
  return lines
}
