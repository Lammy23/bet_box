import { useId, useMemo, useState, type KeyboardEvent } from 'react'
import type { Bet } from '../core/bet.ts'
import { formatShort } from '../core/durations.ts'
import { ledgerStats, ownBets } from '../core/ledger-stats.ts'
import { notesPeek } from '../core/notes-outline.ts'
import type { PoolItem } from '../core/pool-item.ts'
import { attemptOf, openTickets } from '../core/pool-standing.ts'
import { canGoLive, finishProject, hasNextBet, makeProject, parkProject, type Project, reopenProject, unparkProject, withNextBet } from '../core/project.ts'
import { IconButton } from '../kit/icons.tsx'
import { finishedBets, projectsIn } from '../vault/store.ts'
import { Confirm, Panel } from './Confirm.tsx'
import { useUi } from './doing.ts'
import { EstimateField, readEstimate } from './fields.tsx'
import { isTyping } from './keys.ts'
import { dayTitle } from './LedgerPage.tsx'
import { Inline } from './text.tsx'
import { agentWords, approveLine, HandOver, KIND_WORDS, LineForm, PROPOSED_WORDS } from './TicketForm.tsx'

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

/** Finish a project: what it produced, in a line. Tickets still open stay in the pool, and it says how many. */
function FinishProject({ project, onClose }: { project: Project; onClose: () => void }) {
  const { store, vault } = useUi()
  const id = useId()
  const [closing, setClosing] = useState('')
  const open = openTickets(project.id!, vault.pool.values(), vault.bets).length
  const finish = async () => {
    await store.changeProject(project.id!, (current) => finishProject(current, closing, new Date()))
    onClose()
  }
  return (
    <Panel className="confirm" labelledBy={id} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          void finish()
        }}
      >
        <h2 id={id}>Finish {project.name}?</h2>
        <label className="field">
          <span>What it produced, in a line</span>
          <input name="closing" autoComplete="off" data-autofocus placeholder="A link or a note, if you like" value={closing} onChange={(event) => setClosing(event.target.value)} />
        </label>
        <p className="soft">
          {open === 0 ? 'It folds away under Done with its bets, and can be brought back.' : `${open === 1 ? 'One ticket is' : `${open} tickets are`} still open on it. ${open === 1 ? 'It stays' : 'They stay'} in the pool.`}
        </p>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            Finish it
          </button>
        </div>
      </form>
    </Panel>
  )
}

/** "today", "yesterday", or the day, for the line under a done project. */
function finishedOnDay(at: Date): string {
  const now = new Date()
  const title = dayTitle(new Date(at.getFullYear(), at.getMonth(), at.getDate()), now)
  return title === 'Today' || title === 'Yesterday' ? title.toLowerCase() : title
}

/** What a done project came to: its bets, the time worked, how they ended, and how the estimates ran. */
function DoneSummary({ project, bets }: { project: Project; bets: readonly Bet[] }) {
  const worked = bets.reduce((sum, bet) => sum + (bet.actual ?? 0), 0)
  const ratio = ledgerStats(ownBets(bets), Math.max(1, bets.length)).medianRatio
  return (
    <>
      {project.closing && (
        <p className="selectable">
          <Inline text={project.closing} />
        </p>
      )}
      <p className="soft num">
        {[bets.length === 1 ? '1 bet' : `${bets.length} bets`, `${formatShort(worked)} worked`, project.completedAt ? `finished ${finishedOnDay(project.completedAt)}` : ''].filter((part) => part !== '').join(', ')}
      </p>
      {bets.length > 0 && (
        <span className="strip" aria-hidden="true">
          {[...bets].reverse().map((bet) => (
            <span key={bet.id} data-outcome={bet.outcome} />
          ))}
        </span>
      )}
      {ratio !== null && <p className="soft">{Math.abs(ratio - 1) < 0.05 ? 'Its estimates were spot on.' : `Its bets took about ${ratio.toFixed(1)}× the estimate.`}</p>}
    </>
  )
}

/**
 * Projects: goals too big for one bet. A project is never broken down up
 * front. It holds one next bet at a time, notes for its whole life, and the
 * tickets still open on it. Only a few are live at once. The rest are
 * parked out of sight, or done.
 *
 * On a project, Enter or B starts its next bet, T makes a ticket on it, E
 * edits it, W opens its notes, Space parks it or brings it back, C finishes
 * it after asking, and X deletes it after asking. On a ticket, Enter or B
 * bets on it, A hands it to an agent with a time, E edits it and X
 * deletes it after asking.
 */
export function ProjectsPage() {
  const ui = useUi()
  const { store, vault } = ui
  const [form, setForm] = useState<{ project: Project | null } | null>(null)
  const [deleting, setDeleting] = useState<Project | null>(null)
  const [finishing, setFinishing] = useState<Project | null>(null)
  const [ticket, setTicket] = useState<{ item: PoolItem | null; projectId?: string } | null>(null)
  const [dropping, setDropping] = useState<PoolItem | null>(null)
  const [handing, setHanding] = useState<PoolItem | null>(null)
  const [showParked, setShowParked] = useState(false)
  const [showDone, setShowDone] = useState(false)
  const live = projectsIn(vault, 'live')
  const parked = projectsIn(vault, 'parked')
  const done = projectsIn(vault, 'done').sort((a, b) => (b.completedAt?.getTime() ?? 0) - (a.completedAt?.getTime() ?? 0))
  const finished = useMemo(() => finishedBets(vault), [vault])
  const limit = vault.settings.projectLimit
  const room = canGoLive(vault.projects.values(), limit)
  const full = `Park another project first. ${limit} are live, as Settings has it.`

  const bet = (project: Project) => {
    if (hasNextBet(project)) ui.startFrom({ kind: 'next', projectId: project.id!, text: project.nextBetText!, allocated: project.nextBetAllocated })
    else setForm({ project })
  }
  // Space: a live project is parked, and a parked or done one is brought back, if there is room.
  const togglePark = (project: Project) => {
    if (project.state !== 'live' && !room) return ui.say(full)
    void store.changeProject(project.id!, (current) => (current.state === 'done' ? reopenProject(current) : current.state === 'parked' ? unparkProject(current) : parkProject(current)))
  }

  const ticketRow = (item: PoolItem) => {
    const onKey = (event: KeyboardEvent<HTMLLIElement>) => {
      if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return
      const key = event.key.toLowerCase()
      if (event.key === 'Enter' || key === 'b') ui.startFrom({ kind: 'pool', item })
      else if (key === 'e') setTicket({ item })
      else if (key === 'x') setDropping(item)
      else if (key === 'a') setHanding(item)
      else if (key === 'y' && item.addedBy === 'agent') void approveLine(store, item)
      else if (event.key === 'Escape') event.currentTarget.blur()
      else return
      event.preventDefault()
    }
    const about = [item.kind ? KIND_WORDS[item.kind] : '', (item.attempts ?? 0) > 0 ? `attempt ${attemptOf(item)}` : '', agentWords(item, vault), item.addedBy === 'agent' ? PROPOSED_WORDS : ''].filter((part) => part !== '').join(', ')
    return (
      <li key={item.id} className="line ticket" data-row tabIndex={0} onKeyDown={onKey}>
        <span className="line-text selectable">
          <Inline text={item.text} />
          {about !== '' && <span className="line-about soft">{about}</span>}
        </span>
        {item.addedBy === 'agent' && <IconButton icon="done" label="Approve it" keys="Y" className="btn btn-quiet btn-icon" tabIndex={-1} onClick={() => void approveLine(store, item)} />}
        <IconButton icon="start" label="Bet on it" keys="B" className="btn btn-quiet btn-icon" tabIndex={-1} onClick={() => ui.startFrom({ kind: 'pool', item })} />
        <IconButton icon="handOver" label="Hand it to an agent" keys="A" className="btn btn-quiet btn-icon" tabIndex={-1} onClick={() => setHanding(item)} />
        <IconButton icon="edit" label="Edit" keys="E" className="btn btn-quiet btn-icon" tabIndex={-1} onClick={() => setTicket({ item })} />
        <IconButton icon="delete" label="Delete" keys="X" className="btn btn-quiet btn-icon" tabIndex={-1} onClick={() => setDropping(item)} />
      </li>
    )
  }

  const card = (project: Project) => {
    const isDone = project.state === 'done'
    const onKey = (event: KeyboardEvent<HTMLLIElement>) => {
      if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return
      const key = event.key.toLowerCase()
      if ((event.key === 'Enter' || key === 'b') && !isDone) bet(project)
      else if (key === 't' && !isDone) setTicket({ item: null, projectId: project.id })
      else if (key === 'c' && !isDone) setFinishing(project)
      else if (key === 'e') setForm({ project })
      else if (key === 'w') ui.openNotes(project.id!)
      else if (event.key === ' ') togglePark(project)
      else if (key === 'x') setDeleting(project)
      else if (event.key === 'Escape') event.currentTarget.blur()
      else return
      event.preventDefault()
    }
    const peek = notesPeek(project.notes)
    const tickets = isDone ? [] : openTickets(project.id!, vault.pool.values(), vault.bets).sort((a, b) => b.touchedAt.getTime() - a.touchedAt.getTime())
    return (
      <li key={project.id} className="card project" data-row tabIndex={0} data-state={project.state} onKeyDown={onKey}>
        <div className="card-head">
          <p className="card-text selectable">{project.name}</p>
        </div>
        {project.goal !== '' && (
          <p className="soft selectable">
            <Inline text={project.goal} />
          </p>
        )}
        {isDone && <DoneSummary project={project} bets={finished.filter((each) => each.projectId === project.id)} />}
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
        {tickets.length > 0 && (
          <ul className="rows tickets" aria-label={`Open tickets on ${project.name}`}>
            {tickets.map(ticketRow)}
          </ul>
        )}
        <div className="card-actions">
          {project.state === 'live' && (
            <IconButton icon={hasNextBet(project) ? 'start' : 'bet'} label={hasNextBet(project) ? 'Start the next bet' : 'Set the next bet'} keys="B" tabIndex={-1} onClick={() => bet(project)} />
          )}
          {!isDone && <IconButton icon="ticket" label="New ticket" keys="T" className="btn btn-quiet btn-icon" tabIndex={-1} onClick={() => setTicket({ item: null, projectId: project.id })} />}
          <IconButton icon="notes" label="Open its notes" keys="W" className="btn btn-quiet btn-icon" tabIndex={-1} onClick={() => ui.openNotes(project.id!)} />
          <IconButton icon="edit" label="Edit" keys="E" className="btn btn-quiet btn-icon" tabIndex={-1} onClick={() => setForm({ project })} />
          <IconButton icon={project.state === 'live' ? 'park' : 'bringBack'} label={project.state === 'live' ? 'Park it' : 'Bring it back'} keys="Space" className="btn btn-quiet btn-icon" tabIndex={-1} onClick={() => togglePark(project)} />
          {!isDone && <IconButton icon="done" label="Finish the project" keys="C" className="btn btn-quiet btn-icon" tabIndex={-1} onClick={() => setFinishing(project)} />}
          <span className="card-gap" />
          <IconButton icon="delete" label="Delete" keys="X" className="btn btn-quiet btn-icon" tabIndex={-1} onClick={() => setDeleting(project)} />
        </div>
      </li>
    )
  }

  const folded = (title: string, list: Project[], open: boolean, setOpen: (open: boolean) => void) =>
    list.length > 0 && (
      <section className="group">
        <button type="button" className="fold" aria-expanded={open} onClick={() => setOpen(!open)}>
          <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
            <path d={open ? 'M1 2l3 4 3-4z' : 'M2 1l4 3-4 3z'} fill="currentColor" />
          </svg>
          {title} ({list.length})
        </button>
        {open && <ul className="cards">{list.map(card)}</ul>}
      </section>
    )

  return (
    <main className="screen projects" data-arrow-nav>
      <div className="page-head">
        <h2>
          Live projects <span className="soft num">{live.length} of {limit}</span>
        </h2>
        <button type="button" className="btn" disabled={!room} title={room ? undefined : full} onClick={() => setForm({ project: null })}>
          New project
        </button>
      </div>

      {live.length === 0 && <p className="soft">No project is live. A project is a goal too big for one bet. It holds one next bet at a time, and the plan comes out of the ledger.</p>}
      {live.length > 0 && <ul className="cards">{live.map(card)}</ul>}

      {folded('Parked', parked, showParked, setShowParked)}
      {folded('Done', done, showDone, setShowDone)}

      {form && <ProjectForm project={form.project} onClose={() => setForm(null)} />}
      {finishing && <FinishProject project={finishing} onClose={() => setFinishing(null)} />}
      {ticket && <LineForm item={ticket.item} projectId={ticket.projectId} onClose={() => setTicket(null)} />}
      {handing && <HandOver item={handing} onClose={() => setHanding(null)} />}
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
      {dropping && (
        <Confirm
          title="Delete this ticket?"
          action="Delete"
          danger
          onCancel={() => setDropping(null)}
          onConfirm={async () => {
            await store.removePoolItem(dropping.id!)
            setDropping(null)
          }}
        >
          <p className="selectable">
            <Inline text={dropping.text} />
          </p>
          <p className="soft">It goes to the Recycle Bin.</p>
        </Confirm>
      )}
    </main>
  )
}
