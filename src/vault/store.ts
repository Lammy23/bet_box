import { type Bet, isActive, isFinished } from '../core/bet.ts'
import { type BetSettings, DEFAULT_SETTINGS } from '../core/bet-settings.ts'
import { type ImportPlan, planImport, type VaultContents } from '../core/import.ts'
import type { PoolItem } from '../core/pool-item.ts'
import { openPool, settlePoolItem } from '../core/pool-standing.ts'
import type { Project } from '../core/project.ts'
import {
  betPath,
  type Fault,
  type FileRead,
  freePath,
  kindOfPath,
  newBetId,
  newPoolId,
  newProjectId,
  poolPath,
  projectPath,
  readBetFile,
  readPoolFile,
  readProjectFile,
  readSettingsFile,
  SETTINGS_FILE,
  writeBetFile,
  writePoolFile,
  writeProjectFile,
  writeSettingsFile,
} from '../core/vault-file.ts'
import type { VaultFile, VaultFiles } from './files.ts'

/**
 * Everything in a vault, as the screens see it. It is a snapshot: a change
 * makes a new one, and nothing in it is ever altered in place.
 */
export interface VaultState {
  name: string
  /** The folder on disk. Null in the browser preview. */
  path: string | null
  bets: ReadonlyMap<string, Bet>
  projects: ReadonlyMap<string, Project>
  pool: ReadonlyMap<string, PoolItem>
  settings: BetSettings
  /** Each file that could not be used, with what is wrong. The rest of the vault is loaded. */
  faults: readonly Fault[]
}

type Kind = 'bet' | 'project' | 'pool'
type Thing<K extends Kind> = K extends 'bet' ? Bet : K extends 'project' ? Project : PoolItem

interface Place {
  kind: Kind
  id: string
  /** The header lines the program did not know, to write back as they were. */
  extra: string[]
}

/**
 * A vault that is open: its files read into bets, projects and pool lines,
 * kept up to date as they change on disk, and written back one file at a
 * time.
 *
 * Before changing a file the store reads it again, so a change made a
 * moment ago by an editor or an agent is not lost. It ignores a change on
 * disk that matches what it just wrote. A file it cannot use is named in
 * `faults` and the rest of the vault loads.
 */
export class VaultStore {
  private readonly files: VaultFiles
  private readonly clock: () => Date
  private state: VaultState
  private readonly listeners = new Set<() => void>()

  private bets = new Map<string, Bet>()
  private projects = new Map<string, Project>()
  private pool = new Map<string, PoolItem>()
  private settings: BetSettings = DEFAULT_SETTINGS
  private settingsRaw: Record<string, unknown> = {}
  private hasSettings = false
  /** What each path holds, for the paths that hold something usable. */
  private readonly places = new Map<string, Place>()
  private readonly pathOf = { bet: new Map<string, string>(), project: new Map<string, string>(), pool: new Map<string, string>() }
  private readonly faults = new Map<string, Fault>()
  /** The text last written to each path, so the report of that write can be told from a change made outside. */
  private readonly written = new Map<string, string>()
  /** Every path in the vault, lower case, so a new file never takes a name in use. */
  private readonly taken = new Set<string>()
  /** Work on a path waits for the work before it on the same path. */
  private readonly queues = new Map<string, Promise<unknown>>()
  private unwatch: (() => void) | null = null

  private constructor(files: VaultFiles, clock: () => Date) {
    this.files = files
    this.clock = clock
    this.state = this.snapshot()
  }

  /** Open a vault: read every file in it. */
  static async open(files: VaultFiles, clock: () => Date = () => new Date()): Promise<VaultStore> {
    const store = new VaultStore(files, clock)
    await store.load()
    return store
  }

  getState = (): VaultState => this.state

  /** Be told when anything changes. Returns the way to stop being told. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Start following changes made on disk. Returns the way to stop. */
  watch(): () => void {
    this.unwatch ??= this.files.watch((paths) => void this.refresh(paths))
    return () => {
      this.unwatch?.()
      this.unwatch = null
    }
  }

  /** Read the whole vault again. */
  async load(): Promise<void> {
    const files = await this.files.list()
    this.bets = new Map()
    this.projects = new Map()
    this.pool = new Map()
    this.settings = DEFAULT_SETTINGS
    this.settingsRaw = {}
    this.hasSettings = false
    this.places.clear()
    this.faults.clear()
    this.taken.clear()
    for (const map of Object.values(this.pathOf)) map.clear()
    for (const file of files) this.absorb(file)
    await this.settle()
    this.emit()
  }

  /** Read these files again, because something outside the program changed them. */
  async refresh(paths: readonly string[]): Promise<void> {
    let changed = false
    for (const path of paths) {
      if (kindOfPath(path) === null) continue
      const file = await this.files.read(path)
      if (file && file.text !== null && this.written.get(path) === file.text) continue
      this.written.delete(path)
      this.forget(path)
      if (file) this.absorb(file)
      changed = true
    }
    if (!changed) return
    await this.settle()
    this.emit()
  }

  // ---- bets ---------------------------------------------------------------

  /** Keep a new bet: it gets an id and a file. A bet made on a pool line hides that line while it runs. */
  async addBet(bet: Bet): Promise<Bet> {
    const stored: Bet = { ...bet, id: bet.id ?? newBetId(this.clock(), (id) => this.bets.has(id)) }
    await this.create('bet', stored, betPath(stored), writeBetFile(stored))
    if (stored.poolId !== undefined && isActive(stored)) await this.changePoolItem(stored.poolId, (item) => ({ ...item, betId: stored.id }))
    await this.settle()
    this.emit()
    return stored
  }

  /**
   * Change a bet. The file is read again first and `change` is given the
   * bet as it is on disk now. A change that gives the same bet back writes
   * nothing.
   */
  async changeBet(id: string, change: (bet: Bet) => Bet): Promise<Bet | undefined> {
    const next = await this.change('bet', id, change)
    if (next && isFinished(next)) await this.settle()
    this.emit()
    return next
  }

  async removeBet(id: string): Promise<void> {
    await this.remove('bet', id)
    await this.settle()
    this.emit()
  }

  // ---- projects -----------------------------------------------------------

  async addProject(project: Project): Promise<Project> {
    const stored: Project = { ...project, id: project.id ?? newProjectId(project.name, (id) => this.projects.has(id)) }
    await this.create('project', stored, projectPath(stored), writeProjectFile(stored))
    this.emit()
    return stored
  }

  async changeProject(id: string, change: (project: Project) => Project): Promise<Project | undefined> {
    const next = await this.change('project', id, change)
    this.emit()
    return next
  }

  async removeProject(id: string): Promise<void> {
    await this.remove('project', id)
    this.emit()
  }

  // ---- the pool -----------------------------------------------------------

  async addPoolItem(item: PoolItem): Promise<PoolItem> {
    const stored: PoolItem = { ...item, id: item.id ?? newPoolId(this.clock(), (id) => this.pool.has(id)) }
    await this.create('pool', stored, poolPath(stored), writePoolFile(stored))
    this.emit()
    return stored
  }

  async changePoolItem(id: string, change: (item: PoolItem) => PoolItem): Promise<PoolItem | undefined> {
    const next = await this.change('pool', id, change)
    this.emit()
    return next
  }

  async removePoolItem(id: string): Promise<void> {
    await this.remove('pool', id)
    this.emit()
  }

  // ---- settings and import ------------------------------------------------

  async changeSettings(change: (settings: BetSettings) => BetSettings): Promise<BetSettings> {
    await this.inTurn(SETTINGS_FILE, async () => {
      const file = await this.files.read(SETTINGS_FILE)
      if (file?.text) {
        const read = readSettingsFile(file.text)
        if (read.ok) {
          this.settings = read.value
          this.settingsRaw = read.raw
        }
      }
      const next = change(this.settings)
      await this.write(SETTINGS_FILE, writeSettingsFile(next, this.settingsRaw))
      this.settings = next
      this.hasSettings = true
      this.faults.delete(SETTINGS_FILE)
    })
    this.emit()
    return this.settings
  }

  /** What is in the vault now, for working out what an import would add. */
  contents(): VaultContents {
    return {
      betIds: new Set(this.bets.keys()),
      projectIds: new Set(this.projects.keys()),
      poolIds: new Set(this.pool.keys()),
      paths: new Set(this.taken),
      hasSettings: this.hasSettings,
    }
  }

  /** Bring one person's data in from the web app's export. Gives what was done, for telling the person. */
  async importExport(exported: unknown, userId: string): Promise<ImportPlan> {
    const plan = planImport(exported, userId, this.contents())
    for (const file of plan.files) await this.write(file.path, file.text)
    if (plan.files.length > 0) await this.load()
    return plan
  }

  // ---- the work underneath ------------------------------------------------

  private map<K extends Kind>(kind: K): Map<string, Thing<K>> {
    return (kind === 'bet' ? this.bets : kind === 'project' ? this.projects : this.pool) as Map<string, Thing<K>>
  }

  private read<K extends Kind>(kind: K, file: VaultFile): FileRead<Thing<K>> {
    const text = file.text ?? ''
    if (kind === 'bet') return readBetFile(file.path, text) as FileRead<Thing<K>>
    if (kind === 'project') return readProjectFile(file.path, text) as FileRead<Thing<K>>
    return readPoolFile(file.path, text, { created: file.created, modified: file.modified }) as FileRead<Thing<K>>
  }

  private text<K extends Kind>(kind: K, value: Thing<K>, extra: readonly string[]): string {
    if (kind === 'bet') return writeBetFile(value as Bet, extra)
    if (kind === 'project') return writeProjectFile(value as Project, extra)
    return writePoolFile(value as PoolItem, extra)
  }

  /** Take one file into the state, or note what is wrong with it. */
  private absorb(file: VaultFile): void {
    const kind = kindOfPath(file.path)
    if (kind === null) return
    this.taken.add(file.path.toLowerCase())
    if (file.text === null) {
      this.faults.set(file.path, { path: file.path, message: file.error ?? 'The file could not be read.' })
      return
    }
    if (kind === 'settings') {
      const read = readSettingsFile(file.text)
      this.hasSettings = true
      if (read.ok) {
        this.settings = read.value
        this.settingsRaw = read.raw
        this.faults.delete(file.path)
      } else this.faults.set(file.path, read.fault)
      return
    }
    const read = this.read(kind, file)
    if (!read.ok) {
      this.faults.set(file.path, read.fault)
      return
    }
    const id = read.value.id!
    const other = this.pathOf[kind].get(id)
    if (other !== undefined && other !== file.path) {
      this.faults.set(file.path, { path: file.path, message: `Another file, ${other}, already has the id "${id}". Give one of them a different id, or delete the copy.` })
      return
    }
    this.faults.delete(file.path)
    this.map(kind).set(id, read.value)
    this.places.set(file.path, { kind, id, extra: read.extra })
    this.pathOf[kind].set(id, file.path)
  }

  /** Let go of whatever a path held, because the file is gone or is about to be read again. */
  private forget(path: string): void {
    this.faults.delete(path)
    this.taken.delete(path.toLowerCase())
    if (path === SETTINGS_FILE) {
      this.settings = DEFAULT_SETTINGS
      this.settingsRaw = {}
      this.hasSettings = false
      return
    }
    const place = this.places.get(path)
    if (!place) return
    this.places.delete(path)
    this.pathOf[place.kind].delete(place.id)
    this.map(place.kind).delete(place.id)
  }

  private async create<K extends Kind>(kind: K, value: Thing<K>, wanted: string, text: string): Promise<void> {
    const path = freePath(wanted, (candidate) => this.taken.has(candidate.toLowerCase()))
    this.taken.add(path.toLowerCase())
    await this.inTurn(path, async () => {
      await this.write(path, text)
      this.map(kind).set(value.id!, value)
      this.places.set(path, { kind, id: value.id!, extra: [] })
      this.pathOf[kind].set(value.id!, path)
    })
  }

  private async change<K extends Kind>(kind: K, id: string, change: (value: Thing<K>) => Thing<K>): Promise<Thing<K> | undefined> {
    const path = this.pathOf[kind].get(id)
    if (path === undefined) return undefined
    return this.inTurn(path, async () => {
      const place = this.places.get(path)
      let current = this.map(kind).get(id)
      if (!place || current === undefined) return undefined
      // Read it again: something else may have changed it a moment ago.
      const file = await this.files.read(path)
      if (file && file.text !== null && file.text !== this.written.get(path)) {
        const read = this.read(kind, file)
        if (read.ok && read.value.id === id) {
          current = read.value
          place.extra = read.extra
          this.map(kind).set(id, current)
        }
      }
      const next = change(current)
      if (next === current) return current
      await this.write(path, this.text(kind, next, place.extra))
      this.map(kind).set(id, next)
      return next
    })
  }

  private async remove(kind: Kind, id: string): Promise<void> {
    const path = this.pathOf[kind].get(id)
    if (path === undefined) return
    await this.inTurn(path, async () => {
      await this.files.remove(path)
      this.written.delete(path)
      this.forget(path)
    })
  }

  private async write(path: string, text: string): Promise<void> {
    this.written.set(path, text)
    this.taken.add(path.toLowerCase())
    await this.files.write(path, text)
  }

  private inTurn<T>(path: string, work: () => Promise<T>): Promise<T> {
    const before = this.queues.get(path) ?? Promise.resolve()
    const mine = before.then(work, work)
    const settled = mine.catch(() => {})
    this.queues.set(path, settled)
    void settled.then(() => {
      if (this.queues.get(path) === settled) this.queues.delete(path)
    })
    return mine
  }

  /**
   * Bring each pool line up to date with the bet that was on it: a line
   * whose bet was finished goes, and one whose bet was given up comes back.
   * While a bet's file cannot be read, a line whose bet is missing is left
   * alone, since the missing bet may be that file.
   */
  private async settle(): Promise<void> {
    const brokenBets = [...this.faults.keys()].some((path) => kindOfPath(path) === 'bet')
    for (const item of [...this.pool.values()]) {
      if (item.betId === undefined) continue
      if (brokenBets && !this.bets.has(item.betId)) continue
      const settled = settlePoolItem(item, this.bets)
      if (settled.action === 'remove') await this.remove('pool', item.id!)
      else if (settled.action === 'update') await this.change('pool', item.id!, () => settled.item)
    }
  }

  private snapshot(): VaultState {
    return {
      name: this.files.name,
      path: this.files.path,
      bets: new Map(this.bets),
      projects: new Map(this.projects),
      pool: new Map(this.pool),
      settings: this.settings,
      faults: [...this.faults.values()].sort((a, b) => a.path.localeCompare(b.path)),
    }
  }

  private emit(): void {
    this.state = this.snapshot()
    for (const listener of [...this.listeners]) listener()
  }
}

// ---- what the screens ask of a snapshot -------------------------------------

/** Live bets, oldest first, so the card started first stays on top. */
export function liveBets(state: VaultState): Bet[] {
  return [...state.bets.values()].filter(isActive).sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())
}

/** The ledger: finished bets, most recent first. */
export function finishedBets(state: VaultState): Bet[] {
  return [...state.bets.values()].filter(isFinished).sort((a, b) => b.finishedAt!.getTime() - a.finishedAt!.getTime())
}

/** Finished bets on the local calendar day of `day`. */
export function finishedOn(state: VaultState, day: Date): Bet[] {
  return finishedBets(state).filter((bet) => {
    const at = bet.finishedAt!
    return at.getFullYear() === day.getFullYear() && at.getMonth() === day.getMonth() && at.getDate() === day.getDate()
  })
}

/** Projects in one state, oldest first. */
export function projectsIn(state: VaultState, which: Project['state']): Project[] {
  return [...state.projects.values()].filter((project) => project.state === which).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
}

/** The pool as it is shown: lines that can be bet on now, most recently touched first. */
export function poolLines(state: VaultState): PoolItem[] {
  return openPool(state.pool.values(), state.bets).sort((a, b) => b.touchedAt.getTime() - a.touchedAt.getTime())
}
