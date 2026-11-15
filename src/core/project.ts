import { type Duration, inSeconds, readDate, readInt, readText, SECOND, writeDate } from './time.ts'

/**
 * Where a project stands. A live one counts toward the limit of projects
 * that may be live at once. A parked one is out of sight until it is brought
 * back. A done one has produced what it was for.
 */
export const PROJECT_STATES = ['live', 'parked', 'done'] as const
export type ProjectState = (typeof PROJECT_STATES)[number]

/**
 * A goal that is too big for one bet.
 *
 * A project is never broken down up front. It holds exactly one next bet,
 * written right after the one before it finished, and the plan comes out of
 * the ledger.
 */
export interface Project {
  id?: string
  name: string
  goal: string
  nextBetText?: string
  nextBetAllocated?: Duration
  state: ProjectState
  createdAt: Date
  /**
   * Notes kept for the whole life of the project: links, decisions, how to
   * run it, what keeps going wrong. The same markdown as a bet's scratchpad.
   */
  notes?: string
  /** When a done project was finished. */
  completedAt?: Date
  /** What a done project produced, in a line, as a bet's artifact is. */
  closing?: string
}

/** A project from its parts. A new one is live and has no goal yet. */
export function makeProject(fields: Partial<Project> & Pick<Project, 'name' | 'createdAt'>): Project {
  return { goal: '', state: 'live', ...fields }
}

export function hasNextBet(project: Project): boolean {
  return (project.nextBetText ?? '').trim() !== ''
}

/** The project with this as its one next bet, or with none when the text is blank. */
export function withNextBet(project: Project, text: string | null | undefined, allocated: Duration | null | undefined): Project {
  const { nextBetText: _text, nextBetAllocated: _allocated, ...rest } = project
  const trimmed = (text ?? '').trim()
  if (trimmed === '') return rest
  return allocated === null || allocated === undefined ? { ...rest, nextBetText: trimmed } : { ...rest, nextBetText: trimmed, nextBetAllocated: allocated }
}

/** The project with these notes, or with none. */
export function withNotes<T extends { notes?: string }>(holder: T, notes: string | null | undefined): T {
  const { notes: _, ...rest } = holder
  return (notes === null || notes === undefined ? rest : { ...rest, notes }) as T
}

/** Put a live project out of sight, or bring a parked one back. A done project is not touched. */
export function parkProject(project: Project): Project {
  return project.state === 'live' ? { ...project, state: 'parked' } : project
}

export function unparkProject(project: Project): Project {
  return project.state === 'parked' ? { ...project, state: 'live' } : project
}

/**
 * Finish a project: it becomes done, with a closing line saying what it
 * produced. It keeps its next bet, in case it is brought back. A project
 * that is already done is not touched.
 */
export function finishProject(project: Project, closing: string, now: Date): Project {
  if (project.state === 'done') return project
  const { closing: _, ...rest } = project
  const line = closing.trim()
  return line === '' ? { ...rest, state: 'done', completedAt: now } : { ...rest, state: 'done', completedAt: now, closing: line }
}

/** Bring a done project back. It is live again and its closing line is gone. */
export function reopenProject(project: Project): Project {
  if (project.state !== 'done') return project
  const { completedAt: _at, closing: _closing, ...rest } = project
  return { ...rest, state: 'live' }
}

/** The projects that count toward the limit of live ones. */
export function liveProjects(projects: Iterable<Project>): Project[] {
  return [...projects].filter((project) => project.state === 'live')
}

/** Whether another project may be made live, with `limit` allowed at once. */
export function canGoLive(projects: Iterable<Project>, limit: number): boolean {
  return liveProjects(projects).length < limit
}

function stateFromJson(json: Record<string, unknown>): ProjectState {
  const named = PROJECT_STATES.find((state) => state === json.state)
  if (named) return named
  // The web app had a switch where there are now three states.
  return json.parked === true ? 'parked' : 'live'
}

/** A project as a file's header gives it. `notes` is the file's body, and is passed in with the rest. */
export function projectFromJson(id: string, json: Record<string, unknown>): Project {
  const project: Project = {
    id,
    name: readText(json.name) ?? '',
    goal: readText(json.goal) ?? '',
    state: stateFromJson(json),
    createdAt: readDate(json.createdAt) ?? new Date(),
  }
  const next = readText(json.nextBetText)
  if (next !== undefined) project.nextBetText = next
  if (json.nextBetAllocatedSeconds !== undefined && json.nextBetAllocatedSeconds !== null) {
    project.nextBetAllocated = readInt(json.nextBetAllocatedSeconds) * SECOND
  }
  const notes = readText(json.notes)
  if (notes !== undefined) project.notes = notes
  const completedAt = readDate(json.completedAt)
  if (completedAt) project.completedAt = completedAt
  const closing = readText(json.closing)
  if (closing !== undefined) project.closing = closing
  return project
}

export function projectToJson(project: Project): Record<string, unknown> {
  const json: Record<string, unknown> = {
    name: project.name,
    goal: project.goal,
    state: project.state,
    createdAt: writeDate(project.createdAt),
  }
  if (project.nextBetText !== undefined) json.nextBetText = project.nextBetText
  if (project.nextBetAllocated !== undefined) json.nextBetAllocatedSeconds = inSeconds(project.nextBetAllocated)
  if (project.completedAt) json.completedAt = writeDate(project.completedAt)
  if (project.closing !== undefined) json.closing = project.closing
  if (project.notes !== undefined) json.notes = project.notes
  return json
}
