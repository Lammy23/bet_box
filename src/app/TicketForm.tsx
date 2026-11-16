import { type KeyboardEvent, useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { TICKET_KINDS, type TicketKind } from '../core/bet.ts'
import { formatShort } from '../core/durations.ts'
import { isTicket, makePoolItem, type PoolItem } from '../core/pool-item.ts'
import { attemptOf, waitingForAgent } from '../core/pool-standing.ts'
import type { Project } from '../core/project.ts'
import type { VaultState, VaultStore } from '../vault/store.ts'
import { Panel } from './Confirm.tsx'
import { useUi } from './doing.ts'
import { EstimateField, ProjectField, readEstimate } from './fields.tsx'
import { Inline } from './text.tsx'

export const KIND_WORDS: Record<TicketKind, string> = { task: 'Task', feature: 'Feature', bug: 'Bug' }

/** What a pool line is besides its words, in a line: "Bug, Capstone, attempt 2, added by an agent". */
export function lineAbout(item: PoolItem, vault: VaultState): string {
  const project = item.projectId === undefined ? undefined : vault.projects.get(item.projectId)
  const parts = [item.kind ? KIND_WORDS[item.kind] : '', project?.name ?? '']
  if ((item.attempts ?? 0) > 0) parts.push(`attempt ${attemptOf(item)}`)
  const agent = agentWords(item, vault)
  if (agent !== '') parts.push(agent)
  if (item.addedBy === 'agent') parts.push(PROPOSED_WORDS)
  return parts.filter((part) => part !== '').join(', ')
}

/** What a line an agent added says until the person approves it (Y) or deletes it (X). The keys are under the pointer and in the list of keys, not in the line. */
export const PROPOSED_WORDS = 'proposed by an agent'

/** Approve a line an agent proposed: it becomes the person's own, as if they had written it. */
export async function approveLine(store: VaultStore, item: PoolItem): Promise<void> {
  await store.changePoolItem(item.id!, (current) => {
    const { addedBy: _, ...rest } = current
    return { ...rest, touchedAt: new Date() }
  })
}

/** Where a line stands with agents: "waiting for an agent, 30m", or that an agent gave it up. A hands it over again. */
export function agentWords(item: PoolItem, vault: VaultState): string {
  if (item.assigned === undefined) return ''
  if (waitingForAgent([item], vault.bets).length > 0) return `waiting for an agent, ${formatShort(item.assigned)}`
  return 'an agent gave up'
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
  // Handing a new ticket to an agent in the same panel. Editing keeps A for that.
  const [toAgent, setToAgent] = useState(false)
  const [estimate, setEstimate] = useState('')
  const estimateRef = useRef<HTMLInputElement>(null)
  const owner = project === null ? undefined : vault.projects.get(project)
  const canHand = item === null && project !== null && kind !== null
  const handing = canHand && toAgent
  const read = readEstimate(estimate, vault.settings.maxBet)
  const canSave = text.trim() !== '' && (!handing || read.length !== null)

  const save = async () => {
    if (!canSave) return
    const words = text.trim()
    const about = description.trim()
    const shape = (line: PoolItem): PoolItem => {
      const { projectId: _p, kind: _k, description: _d, addedBy: _a, ...rest } = line
      return {
        ...rest,
        text: words,
        ...(project === null ? {} : { projectId: project }),
        ...(project !== null && kind !== null ? { kind } : {}),
        ...(about === '' ? {} : { description: about }),
        ...(handing && read.length !== null ? { assigned: read.length } : {}),
      }
    }
    try {
      if (item?.id === undefined) await store.addPoolItem(shape(makePoolItem({ text: words, createdAt: new Date() })))
      else await store.changePoolItem(item.id, (current) => ({ ...shape(current), touchedAt: new Date() }))
      onClose()
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : String(failure))
    }
  }

  // Alt+A flips the switch from anywhere in the panel, typing included, and turned on it puts the keyboard in the time.
  const onKey = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (!canHand || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.code !== 'KeyA') return
    event.preventDefault()
    const on = !toAgent
    flushSync(() => setToAgent(on))
    if (on) estimateRef.current?.focus()
  }

  const title = item === null ? (owner ? `New ticket on ${owner.name}` : 'New line') : isTicket(item) ? 'Edit ticket' : 'Edit this line'
  return (
    <Panel className="confirm" labelledBy={id} onClose={onClose} onKey={onKey}>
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
        {canHand && (
          <label className="switch-field">
            <button type="button" role="switch" className="switch" aria-checked={toAgent} aria-keyshortcuts="Alt+A" title="Hand it to an agent (Alt+A)" onClick={() => setToAgent((on) => !on)}>
              <span />
            </button>
            <span>Hand it to an agent</span>
          </label>
        )}
        {handing && <EstimateField ref={estimateRef} value={estimate} onChange={setEstimate} max={vault.settings.maxBet} quickPicks />}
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

/**
 * Hand a ticket to an agent: how long you bet it takes. The ticket then
 * waits for an agent with that time, and the agent's bet runs on it. One
 * already handed over can be taken back.
 */
export function HandOver({ item, onClose }: { item: PoolItem; onClose: () => void }) {
  const { store, vault } = useUi()
  const id = useId()
  const max = vault.settings.maxBet
  const [estimate, setEstimate] = useState(item.assigned !== undefined ? formatShort(item.assigned) : '')
  const read = readEstimate(estimate, max)
  const hand = async (allotted: number | null) => {
    await store.changePoolItem(item.id!, (current) => {
      // Handing a line over makes it the person's own, if an agent added it.
      const { assigned: _, addedBy: _added, ...rest } = current
      return { ...(allotted === null ? rest : { ...rest, assigned: allotted }), touchedAt: new Date() }
    })
    onClose()
  }
  return (
    <Panel className="confirm" labelledBy={id} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          if (read.length !== null) void hand(read.length)
        }}
      >
        <h2 id={id}>Hand it to an agent</h2>
        <p className="selectable">
          <Inline text={item.text} />
        </p>
        <EstimateField value={estimate} onChange={setEstimate} max={max} quickPicks autoFocus />
        <p className="soft">How long you bet it takes. The agent's clock starts with this time when it takes the ticket. Settings, under Agents, has the words to tell it to.</p>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          {item.assigned !== undefined && (
            <button type="button" className="btn" onClick={() => void hand(null)}>
              Take it back
            </button>
          )}
          <button type="submit" className="btn btn-primary" disabled={read.length === null}>
            Hand it over
          </button>
        </div>
      </form>
    </Panel>
  )
}
