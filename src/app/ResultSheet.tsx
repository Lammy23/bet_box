import { useId, useMemo, useState } from 'react'
import { type Bet, hasNotes } from '../core/bet.ts'
import { formatDelta, formatShort } from '../core/durations.ts'
import { describeSummary, kindWord, linesOf, nextBetIn, type NoteKind, openTodos, summariseNotes, summaryIsEmpty, withLearned } from '../core/notes-outline.ts'
import { makePoolItem, type PoolItem } from '../core/pool-item.ts'
import { openTickets } from '../core/pool-standing.ts'
import { withNextBet, withNotes } from '../core/project.ts'
import { BusyButton } from '../lammy-kit/BusyButton.tsx'
import { Panel } from './Panel.tsx'
import { retryNow, startBetNow, useUi } from './doing.ts'
import { EstimateField, EstimateRun, readEstimate } from './fields.tsx'
import { BetText, Inline } from './text.tsx'
import { KIND_WORDS } from './TicketForm.tsx'

/** What each outcome is called, everywhere. */
export const OUTCOME_WORDS = { won: 'Won', overtime: 'Done in overtime', gaveUp: 'Gave up' } as const

/** A list of lines to tick, with one button that acts on the ticked ones. */
function Chosen({ title, lines, chosen, onToggle, action, done, onAction }: { title: string; lines: { key: string; words: string; kind?: NoteKind }[]; chosen: ReadonlySet<number>; onToggle: (index: number) => void; action: string; done: string | null; onAction: () => Promise<void> }) {
  const id = useId()
  return (
    <section className="group" aria-labelledby={id}>
      <h3 id={id}>{title}</h3>
      <ul className="ticks">
        {lines.map((line, index) => (
          <li key={line.key}>
            <label>
              <input type="checkbox" checked={chosen.has(index)} disabled={done !== null} onChange={() => onToggle(index)} />
              <span className="selectable">
                {line.kind && <span className="soft">{kindWord(line.kind)}: </span>}
                <Inline text={line.words} />
              </span>
            </label>
          </li>
        ))}
      </ul>
      {done ? (
        <p className="soft" role="status">
          {done}
        </p>
      ) : (
        <div className="actions actions-start">
          <BusyButton onClick={onAction} disabled={chosen.size === 0}>
            {action}
          </BusyButton>
        </div>
      )}
    </section>
  )
}

/**
 * Shown right after a bet ends: the outcome, the estimate against what it
 * took, the wins the scratchpad noted, a place for the artifact, what the
 * notes have for the pool and, while it is all still warm, the next bet on
 * the same project, with the lessons worth keeping in the project's notes.
 */
export function ResultSheet({ bet, onClose }: { bet: Bet; onClose: () => void }) {
  const ui = useUi()
  const { store, vault } = ui
  const titleId = useId()
  const artifactId = useId()
  const nextId = useId()
  const project = bet.projectId === undefined ? undefined : vault.projects.get(bet.projectId)
  const max = vault.settings.maxBet

  // Lines the notes have for the pool: open TODOs, side tasks (btw) and questions, ticked to begin
  // with, and ideas, left for the person to choose. Without a project to hold it, the next bet goes there too.
  const forPool = useMemo(() => {
    const next = bet.projectId === undefined ? nextBetIn(bet.notes) : null
    return [
      ...openTodos(bet.notes).map((words) => ({ kind: 'todo' as NoteKind, words })),
      ...linesOf(bet.notes, 'btw').map((words) => ({ kind: 'btw' as NoteKind, words })),
      ...linesOf(bet.notes, 'question').map((words) => ({ kind: 'question' as NoteKind, words })),
      ...(next ? [{ kind: 'next' as NoteKind, words: next.text }] : []),
      ...linesOf(bet.notes, 'idea').map((words) => ({ kind: 'idea' as NoteKind, words })),
    ].map((line, index) => ({ ...line, key: `${index}-${line.words}` }))
  }, [bet.notes, bet.projectId])
  const learned = useMemo(() => (bet.projectId === undefined ? [] : linesOf(bet.notes, 'learned')).map((words, index) => ({ words, key: `${index}-${words}` })), [bet.notes, bet.projectId])
  const wins = useMemo(() => linesOf(bet.notes, 'win'), [bet.notes])
  const proposed = useMemo(() => (bet.projectId === undefined ? null : nextBetIn(bet.notes)), [bet.notes, bet.projectId])

  const [artifact, setArtifact] = useState(bet.artifact ?? '')
  const [poolChosen, setPoolChosen] = useState<ReadonlySet<number>>(() => new Set(forPool.flatMap((line, index) => (line.kind === 'idea' ? [] : [index]))))
  const [poolSent, setPoolSent] = useState(false)
  const [learnedChosen, setLearnedChosen] = useState<ReadonlySet<number>>(() => new Set(learned.map((_, index) => index)))
  const [learnedKept, setLearnedKept] = useState(false)
  const [nextText, setNextText] = useState(proposed?.text ?? project?.nextBetText ?? '')
  const [nextEstimate, setNextEstimate] = useState(proposed?.estimate ? formatShort(proposed.estimate) : project?.nextBetAllocated ? formatShort(project.nextBetAllocated) : '')
  // A ticket on the project chosen as the next bet, in place of writing one.
  const [ticket, setTicket] = useState<PoolItem | null>(null)
  const tickets = project?.id === undefined || project.state === 'done' ? [] : openTickets(project.id, vault.pool.values(), vault.bets).sort((a, b) => b.touchedAt.getTime() - a.touchedAt.getTime())
  const ticketsId = useId()
  const [problem, setProblem] = useState<string | null>(null)
  const next = readEstimate(nextEstimate, max)

  const toggle = (set: ReadonlySet<number>, index: number) => {
    const changed = new Set(set)
    if (changed.has(index)) changed.delete(index)
    else changed.add(index)
    return changed
  }
  const attempt = async (work: () => Promise<void>) => {
    setProblem(null)
    try {
      await work()
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : String(failure))
    }
  }
  const saveArtifact = async () => {
    const words = artifact.trim()
    if (words === (bet.artifact ?? '')) return
    await store.changeBet(bet.id!, (current) => {
      const { artifact: _, ...rest } = current
      return words === '' ? rest : { ...rest, artifact: words }
    })
  }
  const close = () => attempt(async () => (await saveArtifact(), onClose()))

  const sendToPool = () =>
    attempt(async () => {
      for (const index of [...poolChosen].sort((a, b) => a - b)) await store.addPoolItem(makePoolItem({ text: forPool[index].words, createdAt: new Date() }))
      setPoolSent(true)
    })
  const keepLearned = () =>
    attempt(async () => {
      const lessons = [...learnedChosen].sort((a, b) => a - b).map((index) => learned[index].words)
      await store.changeProject(bet.projectId!, (current) => withNotes(current, withLearned(current.notes, lessons)))
      setLearnedKept(true)
    })
  const startNext = () =>
    attempt(async () => {
      if (next.length === null || project?.id === undefined) return
      await saveArtifact()
      const started = await startBetNow(store, { text: nextText, allocated: next.length, projectId: project.id, from: ticket ?? undefined })
      // A ticket bet on leaves the project's own next bet where it was.
      if (!ticket) await store.changeProject(project.id, (current) => withNextBet(current, null, null))
      onClose()
      ui.started(started)
    })
  const saveNext = () =>
    attempt(async () => {
      if (project?.id === undefined) return
      await saveArtifact()
      await store.changeProject(project.id, (current) => withNextBet(current, nextText, next.length))
      onClose()
    })
  const tryAgain = () =>
    attempt(async () => {
      await saveArtifact()
      const again = await retryNow(store, bet)
      onClose()
      ui.started(again)
    })

  const actual = bet.actual ?? 0
  const summary = bet.outcome === 'gaveUp' ? `Bet ${formatShort(bet.allocated)}, stopped after ${formatShort(actual)}.` : `Bet ${formatShort(bet.allocated)}, took ${formatShort(actual)} (${formatDelta(actual, bet.allocated)}).`
  const notes = summariseNotes(bet.notes)
  const todoCount = forPool.filter((line) => line.kind === 'todo').length
  const poolTitle = todoCount === forPool.length ? (todoCount === 1 ? 'A TODO from your notes' : `${todoCount} TODOs from your notes`) : 'From your notes, for the pool'

  return (
    <Panel className="sheet" labelledBy={titleId} onClose={() => void close()}>
      <div className="sheet-body" data-arrow-nav>
        <header className="stack">
          <h2 id={titleId} className="outcome" data-outcome={bet.outcome}>
            {bet.outcome ? OUTCOME_WORDS[bet.outcome] : 'Finished'}
          </h2>
          <p className="selectable">
            <BetText text={bet.text} />
          </p>
          <p className="num">{summary}</p>
          {bet.pauseCount > 0 && (
            <p className="soft">
              Paused {bet.pauseCount === 1 ? 'once' : `${bet.pauseCount} times`} for {formatShort(bet.pausedTotal)}.
            </p>
          )}
        </header>

        {wins.length > 0 && (
          <ul className="wins selectable">
            {wins.map((win) => (
              <li key={win}>
                <span className="n-keyword n-kind-solution">win </span>
                <Inline text={win} />
              </li>
            ))}
          </ul>
        )}
        {hasNotes(bet) && <p className="soft">Notes saved with the bet{summaryIsEmpty(notes) ? '' : `: ${describeSummary(notes)}`}.</p>}

        {bet.outcome !== 'gaveUp' && (
          <label className="field" htmlFor={artifactId}>
            <span>What did it produce? A link or a note, if you like</span>
            <input id={artifactId} name="artifact" autoComplete="off" value={artifact} data-autofocus onChange={(event) => setArtifact(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && void close()} />
          </label>
        )}

        {forPool.length > 0 && (
          <Chosen
            title={poolTitle}
            lines={forPool}
            chosen={poolChosen}
            onToggle={(index) => setPoolChosen((now) => toggle(now, index))}
            action={poolChosen.size === 1 ? 'Send 1 to the pool' : `Send ${poolChosen.size} to the pool`}
            done={poolSent ? 'In the pool now.' : null}
            onAction={sendToPool}
          />
        )}

        {project && learned.length > 0 && (
          <Chosen
            title={learned.length === 1 ? 'Something you learned' : `${learned.length} things you learned`}
            lines={learned}
            chosen={learnedChosen}
            onToggle={(index) => setLearnedChosen((now) => toggle(now, index))}
            action={`Keep in ${project.name}'s notes`}
            done={learnedKept ? `In ${project.name}'s notes now.` : null}
            onAction={keepLearned}
          />
        )}

        {project && project.state !== 'done' && (
          <section className="group next-bet" aria-labelledby={nextId}>
            <h3 id={nextId}>Next bet on {project.name}</h3>
            {project.goal !== '' && (
              <p className="soft selectable">
                <Inline text={project.goal} />
              </p>
            )}
            <label className="field">
              <span>I bet I could</span>
              <input
                name="next-bet"
                autoComplete="off"
                placeholder="write the tests"
                value={nextText}
                onChange={(event) => {
                  setNextText(event.target.value)
                  // Words of its own are a bet of its own, not the ticket.
                  if (ticket && event.target.value.trim() !== ticket.text) setTicket(null)
                }}
              />
            </label>
            {tickets.length > 0 && (
              <div className="field">
                <span id={ticketsId}>Or one of its open tickets</span>
                <div className="choices" role="group" aria-labelledby={ticketsId}>
                  {tickets.map((each) => (
                    <button
                      key={each.id}
                      type="button"
                      className="btn ticket-pick"
                      aria-pressed={ticket?.id === each.id}
                      onClick={() => {
                        if (ticket?.id === each.id) return setTicket(null)
                        setTicket(each)
                        setNextText(each.text)
                      }}
                    >
                      {each.kind && <span className="soft">{KIND_WORDS[each.kind]}</span>}
                      <Inline text={each.text} />
                    </button>
                  ))}
                </div>
              </div>
            )}
            <EstimateField value={nextEstimate} onChange={setNextEstimate} max={max} />
            <EstimateRun projectId={project.id} />
          </section>
        )}

        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
      </div>

      <div className="actions sheet-actions">
        <button type="button" className="btn" data-autofocus={bet.outcome === 'gaveUp' || undefined} onClick={() => void close()}>
          Close
        </button>
        {bet.outcome === 'gaveUp' && (
          <BusyButton onClick={tryAgain}>
            Try again
          </BusyButton>
        )}
        {project && project.state !== 'done' && (
          <>
            <BusyButton onClick={saveNext} disabled={nextText.trim() === ''}>
              Save for later
            </BusyButton>
            <BusyButton variant="primary" onClick={startNext} disabled={nextText.trim() === '' || next.length === null}>
              Start now
            </BusyButton>
          </>
        )}
      </div>
    </Panel>
  )
}
