import { useId, useState, type KeyboardEvent } from 'react'
import { formatShort } from '../core/durations.ts'
import { notesPeek } from '../core/notes-outline.ts'
import { canGoLive, hasNextBet, makeProject, parkProject, type Project, unparkProject, withNextBet } from '../core/project.ts'
import { projectsIn } from '../vault/store.ts'
import { Confirm, Panel } from './Confirm.tsx'
import { useUi } from './doing.ts'
import { EstimateField, readEstimate } from './fields.tsx'
import { isTyping } from './keys.ts'
import { Inline } from './text.tsx'

/** Make a project, or change one: its name, what done looks like, and its one next bet. */
function ProjectForm({ project, onClose }: { project: Project | null; onClose: () => void }) {
  const { store, vault } = useUi()
  const id = useId()
  const [name, setName] = useState(project?.name ?? '')
  const [goal, setGoal] = useState(project?.goal ?? '')
  const [next, setNext] = useState(project?.nextBetText ?? '')
  const [estimate, setEstimate] = useState(project?.nextBetAllocated ? formatShort(project.nextBetAllocated) : '')
  const [problem, setProblem] = useState<string | null>(null)
  const read = readEstimate(estimate, vault.settings.maxBet)
  const canSave = name.trim() !== '' && read.error === null

  const save = async () => {
    if (!canSave) return
    try {
      if (project?.id === undefined) {
        await store.addProject(withNextBet(makeProject({ name: name.trim(), goal: goal.trim(), createdAt: new Date() }), next, read.length))
      } else {
        await store.changeProject(project.id, (current) => withNextBet({ ...current, name: name.trim(), goal: goal.trim() }, next, read.length))
      }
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
        <h2 id={id}>{project ? 'Edit project' : 'New project'}</h2>
        <label className="field">
          <span>Name</span>
          <input name="project-name" autoComplete="off" data-autofocus value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="field">
          <span>Goal: what done looks like</span>
          <input name="project-goal" autoComplete="off" value={goal} onChange={(event) => setGoal(event.target.value)} />
        </label>
        <label className="field">
          <span>Next bet: I bet I could</span>
          <input name="next-bet" autoComplete="off" placeholder="One bet, and no more than one" value={next} onChange={(event) => setNext(event.target.value)} />
        </label>
        {next.trim() !== '' && <EstimateField value={estimate} onChange={setEstimate} max={vault.settings.maxBet} />}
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
 * Projects: goals too big for one bet. A project is never broken down up
 * front. It holds one next bet at a time, and notes for its whole life.
 * Only a few are live at once, and the rest are parked out of sight.
 *
 * On a project, Enter or B starts its next bet, E edits it, W opens its
 * notes, Space parks it or brings it back, and X deletes it after asking.
 */
export function ProjectsPage() {
  const ui = useUi()
  const { store, vault } = ui
  const [form, setForm] = useState<{ project: Project | null } | null>(null)
  const [deleting, setDeleting] = useState<Project | null>(null)
  const [showParked, setShowParked] = useState(false)
  const live = projectsIn(vault, 'live')
  const parked = projectsIn(vault, 'parked')
  const limit = vault.settings.projectLimit
  const room = canGoLive(vault.projects.values(), limit)

  const bet = (project: Project) => {
    if (hasNextBet(project)) ui.startFrom({ kind: 'next', projectId: project.id!, text: project.nextBetText!, allocated: project.nextBetAllocated })
    else setForm({ project })
  }
  const togglePark = (project: Project) => {
    if (project.state === 'parked' && !room) {
      ui.say(`Park another project first. ${limit} are live.`)
      return
    }
    void store.changeProject(project.id!, (current) => (current.state === 'parked' ? unparkProject(current) : parkProject(current)))
  }

  const card = (project: Project) => {
    const onKey = (event: KeyboardEvent<HTMLLIElement>) => {
      if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return
      const key = event.key.toLowerCase()
      if (event.key === 'Enter' || key === 'b') bet(project)
      else if (key === 'e') setForm({ project })
      else if (key === 'w') ui.openNotes(project.id!)
      else if (event.key === ' ') togglePark(project)
      else if (key === 'x') setDeleting(project)
      else if (event.key === 'Escape') event.currentTarget.blur()
      else return
      event.preventDefault()
    }
    const peek = notesPeek(project.notes)
    return (
      <li key={project.id} className="card project" data-row tabIndex={0} onKeyDown={onKey}>
        <div className="card-head">
          <p className="card-text selectable">{project.name}</p>
        </div>
        {project.goal !== '' && (
          <p className="soft selectable">
            <Inline text={project.goal} />
          </p>
        )}
        {project.state === 'live' && (
          <p className="selectable">
            {hasNextBet(project) ? (
              <>
                <span className="soft">Next: I bet I could </span>
                <Inline text={project.nextBetText!} />
                {project.nextBetAllocated !== undefined && <span className="soft num"> in {formatShort(project.nextBetAllocated)}</span>}
              </>
            ) : (
              <span className="soft">No next bet yet.</span>
            )}
          </p>
        )}
        {peek !== '' && <p className="card-about soft">Notes: {peek}</p>}
        <div className="card-actions">
          {project.state === 'live' && (
            <button type="button" className="btn" tabIndex={-1} title={hasNextBet(project) ? 'Start the next bet (B)' : 'Set the next bet (B)'} onClick={() => bet(project)}>
              {hasNextBet(project) ? 'Start' : 'Set next bet'}
            </button>
          )}
          <button type="button" className="btn btn-quiet" tabIndex={-1} title="Open its notes (W)" onClick={() => ui.openNotes(project.id!)}>
            Notes
          </button>
          <button type="button" className="btn btn-quiet" tabIndex={-1} title="Edit (E)" onClick={() => setForm({ project })}>
            Edit
          </button>
          <button type="button" className="btn btn-quiet" tabIndex={-1} title={project.state === 'parked' ? 'Bring it back (Space)' : 'Park it (Space)'} onClick={() => togglePark(project)}>
            {project.state === 'parked' ? 'Bring back' : 'Park'}
          </button>
          <span className="card-gap" />
          <button type="button" className="btn btn-quiet" tabIndex={-1} title="Delete (X)" onClick={() => setDeleting(project)}>
            Delete
          </button>
        </div>
      </li>
    )
  }

  return (
    <main className="screen projects" data-arrow-nav>
      <div className="page-head">
        <h2>
          Live projects <span className="soft num">{live.length} of {limit}</span>
        </h2>
        <button type="button" className="btn" disabled={!room} title={room ? undefined : `Park another project first. ${limit} are live.`} onClick={() => setForm({ project: null })}>
          New project
        </button>
      </div>

      {live.length === 0 && <p className="soft">No project is live. A project is a goal too big for one bet. It holds one next bet at a time, and the plan comes out of the ledger.</p>}
      {live.length > 0 && <ul className="cards">{live.map(card)}</ul>}

      {parked.length > 0 && (
        <section className="group">
          <button type="button" className="fold" aria-expanded={showParked} onClick={() => setShowParked((open) => !open)}>
            <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
              <path d={showParked ? 'M1 2l3 4 3-4z' : 'M2 1l4 3-4 3z'} fill="currentColor" />
            </svg>
            Parked ({parked.length})
          </button>
          {showParked && <ul className="cards">{parked.map(card)}</ul>}
        </section>
      )}

      {form && <ProjectForm project={form.project} onClose={() => setForm(null)} />}
      {deleting && (
        <Confirm
          title={`Delete ${deleting.name}?`}
          action="Delete"
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={async () => {
            await store.removeProject(deleting.id!)
            setDeleting(null)
          }}
        >
          <p>The project, its next bet and its notes go to the Recycle Bin. Bets already made stay in the ledger.</p>
          <p className="soft">To put it out of sight and keep it, park it.</p>
        </Confirm>
      )}
    </main>
  )
}
