import { useId, useState } from 'react'
import type { PoolItem } from '../core/pool-item.ts'
import { attemptOf } from '../core/pool-standing.ts'
import type { Project } from '../core/project.ts'
import type { VaultState } from '../vault/store.ts'
import { Panel } from './Panel.tsx'
import { useUi } from './doing.ts'
import { ProjectField } from './fields.tsx'

/** What a pool line is besides its words, in a line: "Capstone, attempt 2". */
export function lineAbout(item: PoolItem, vault: VaultState): string {
  const project = item.projectId === undefined ? undefined : vault.projects.get(item.projectId)
  const parts = [project?.name ?? '']
  if ((item.attempts ?? 0) > 0) parts.push(`attempt ${attemptOf(item)}`)
  return parts.filter((part) => part !== '').join(', ')
}

/** The projects a line can belong to: every one that is not done, and the one it is on already. */
function projectsFor(vault: VaultState, current: string | null): Project[] {
  return [...vault.projects.values()].filter((project) => project.state !== 'done' || project.id === current).sort((a, b) => a.name.localeCompare(b.name))
}

/** Change a pool line: its words, the project it belongs to and what it is about. */
export function LineForm({ item, onClose }: { item: PoolItem; onClose: () => void }) {
  const { store, vault } = useUi()
  const id = useId()
  const [text, setText] = useState(item.text)
  const [project, setProject] = useState<string | null>(item.projectId ?? null)
  const [description, setDescription] = useState(item.description ?? '')
  const [problem, setProblem] = useState<string | null>(null)
  const canSave = text.trim() !== ''

  const save = async () => {
    if (!canSave) return
    const words = text.trim()
    const about = description.trim()
    const shape = (line: PoolItem): PoolItem => {
      const { projectId: _p, description: _d, ...rest } = line
      return {
        ...rest,
        text: words,
        ...(project === null ? {} : { projectId: project }),
        ...(about === '' ? {} : { description: about }),
      }
    }
    try {
      await store.changePoolItem(item.id!, (current) => ({ ...shape(current), touchedAt: new Date() }))
      onClose()
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : String(failure))
    }
  }

  return (
    <Panel className="confirm" labelledBy={id} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <h2 id={id}>Edit this line</h2>
        <label className="field">
          <span>The line</span>
          <input name="line" autoComplete="off" data-autofocus value={text} onChange={(event) => setText(event.target.value)} />
        </label>
        <ProjectField projects={projectsFor(vault, project)} value={project} onChange={setProject} onEnter={() => void save()} />
        <label className="field">
          <span>What it is about, if there is more to say</span>
          <textarea name="description" rows={4} value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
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
