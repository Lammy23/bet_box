import { useId, useState } from 'react'
import { TICKET_KINDS, type TicketKind } from '../core/bet.ts'
import { isTicket, makePoolItem, type PoolItem } from '../core/pool-item.ts'
import { attemptOf } from '../core/pool-standing.ts'
import type { Project } from '../core/project.ts'
import type { VaultState } from '../vault/store.ts'
import { Panel } from './Confirm.tsx'
import { useUi } from './doing.ts'
import { ProjectField } from './fields.tsx'

export const KIND_WORDS: Record<TicketKind, string> = { task: 'Task', feature: 'Feature', bug: 'Bug' }

/** What a pool line is besides its words, in a line: "Bug, Capstone, attempt 2, added by an agent". */
export function lineAbout(item: PoolItem, vault: VaultState): string {
  const project = item.projectId === undefined ? undefined : vault.projects.get(item.projectId)
  const parts = [item.kind ? KIND_WORDS[item.kind] : '', project?.name ?? '']
  if ((item.attempts ?? 0) > 0) parts.push(`attempt ${attemptOf(item)}`)
  if (item.assigned !== undefined) parts.push('waiting for an agent')
  if (item.addedBy === 'agent') parts.push('added by an agent')
  return parts.filter((part) => part !== '').join(', ')
}

/** The projects a line can belong to: every one that is not done, and the one it is on already. */
function projectsFor(vault: VaultState, current: string | null): Project[] {
  return [...vault.projects.values()].filter((project) => project.state !== 'done' || project.id === current).sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * Make a ticket on a project, or change a pool line: its words, the project
 * it belongs to, its kind and what it is about. A line with a project and a
 * kind is a ticket. Saving a line an agent added makes it the person's own.
 */
export function LineForm({ item, projectId, onClose }: { item: PoolItem | null; projectId?: string; onClose: () => void }) {
  const { store, vault } = useUi()
  const id = useId()
  const kindId = useId()
  const [text, setText] = useState(item?.text ?? '')
  const [project, setProject] = useState<string | null>(item ? (item.projectId ?? null) : (projectId ?? null))
  const [kind, setKind] = useState<TicketKind | null>(item ? (item.kind ?? null) : projectId ? 'task' : null)
  const [description, setDescription] = useState(item?.description ?? '')
  const [problem, setProblem] = useState<string | null>(null)
  const owner = project === null ? undefined : vault.projects.get(project)
  const canSave = text.trim() !== ''

  const save = async () => {
    if (!canSave) return
    const words = text.trim()
    const about = description.trim()
    const shape = (line: PoolItem): PoolItem => {
      const { projectId: _p, kind: _k, description: _d, addedBy: _a, ...rest } = line
      return { ...rest, text: words, ...(project === null ? {} : { projectId: project }), ...(project !== null && kind !== null ? { kind } : {}), ...(about === '' ? {} : { description: about }) }
    }
    try {
      if (item?.id === undefined) await store.addPoolItem(shape(makePoolItem({ text: words, createdAt: new Date() })))
      else await store.changePoolItem(item.id, (current) => ({ ...shape(current), touchedAt: new Date() }))
      onClose()
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : String(failure))
    }
  }

  const title = item === null ? (owner ? `New ticket on ${owner.name}` : 'New line') : isTicket(item) ? 'Edit ticket' : 'Edit this line'
  return (
    <Panel className="confirm" labelledBy={id} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <h2 id={id}>{title}</h2>
        <label className="field">
          <span>{owner ? 'What needs doing' : 'The line'}</span>
          <input name="line" autoComplete="off" data-autofocus value={text} onChange={(event) => setText(event.target.value)} />
        </label>
        <ProjectField projects={projectsFor(vault, project)} value={project} onChange={setProject} onEnter={() => void save()} />
        {project !== null && (
          <div className="field">
            <span id={kindId}>Kind</span>
            <div className="choices" role="group" aria-labelledby={kindId}>
              <button type="button" className="btn" aria-pressed={kind === null} onClick={() => setKind(null)}>
                Not a ticket
              </button>
              {TICKET_KINDS.map((each) => (
                <button key={each} type="button" className="btn" aria-pressed={kind === each} onClick={() => setKind(each)}>
                  {KIND_WORDS[each]}
                </button>
              ))}
            </div>
          </div>
        )}
        <label className="field">
          <span>What it is about, if there is more to say</span>
          <textarea name="description" rows={4} value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        {item?.addedBy === 'agent' && <p className="soft">An agent added this line. Saving it makes it yours.</p>}
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={!canSave}>
            Save
          </button>
        </div>
      </form>
    </Panel>
  )
}
