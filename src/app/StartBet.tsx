import { useId, useState } from 'react'
import type { Bet } from '../core/bet.ts'
import { formatShort } from '../core/durations.ts'
import { withNextBet } from '../core/project.ts'
import { finishedBets, projectsIn } from '../vault/store.ts'
import { Panel } from './Confirm.tsx'
import { retryNow, startBetNow, type StartFrom, useUi } from './doing.ts'
import { EstimateField, EstimateRun, ProjectField, readEstimate } from './fields.tsx'

/**
 * Start a bet that already has its words: all it asks is how long. The
 * estimate is filled in where one is known, and what the same words took
 * last time is said under it.
 */
export function StartBet({ from, onClose }: { from: StartFrom; onClose: () => void }) {
  const ui = useUi()
  const { store, vault } = ui
  const id = useId()
  const textId = useId()
  const max = vault.settings.maxBet
  const given = from.kind === 'pool' ? { text: from.item.text, allocated: undefined, projectId: from.item.projectId } : from.kind === 'next' ? { text: from.text, allocated: from.allocated, projectId: from.projectId } : { text: from.bet.text, allocated: from.bet.allocated, projectId: from.bet.projectId }
  const [text, setText] = useState(given.text)
  const [estimate, setEstimate] = useState(given.allocated !== undefined && given.allocated <= max ? formatShort(given.allocated) : '')
  const projects = projectsIn(vault, 'live')
  const [projectId, setProjectId] = useState<string | null>(given.projectId !== undefined && projects.some((project) => project.id === given.projectId) ? given.projectId : null)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const read = readEstimate(estimate, max)
  // What the same words took the last time they were finished.
  const last = finishedBets(vault).find((bet) => bet.text.trim().toLowerCase() === text.trim().toLowerCase() && bet.actual !== undefined && bet.outcome !== 'gaveUp')
  const canStart = text.trim() !== '' && read.length !== null && !busy

  const start = async () => {
    if (!canStart || read.length === null) return
    setBusy(true)
    setProblem(null)
    try {
      let bet: Bet
      if (from.kind === 'retry') bet = await retryNow(store, from.bet, read.length)
      else bet = await startBetNow(store, { text, allocated: read.length, projectId: projectId ?? undefined, from: from.kind === 'pool' ? from.item : undefined })
      // A project's next bet is used up by starting it.
      if (from.kind === 'next') await store.changeProject(from.projectId, (current) => withNextBet(current, null, null))
      onClose()
      ui.started(bet)
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : String(failure))
      setBusy(false)
    }
  }

  return (
    <Panel className="confirm" labelledBy={id} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          void start()
        }}
      >
        <h2 id={id}>{from.kind === 'retry' ? 'Try again' : 'Start a bet'}</h2>
        <label className="field" htmlFor={textId}>
          <span>I bet I could</span>
          <input id={textId} name="bet" autoComplete="off" value={text} readOnly={from.kind === 'retry'} onChange={(event) => setText(event.target.value)} />
        </label>
        <EstimateField value={estimate} onChange={setEstimate} max={max} quickPicks autoFocus />
        {last?.actual !== undefined && <p className="soft">Last time this took {formatShort(last.actual)}.</p>}
        {from.kind !== 'retry' && from.kind !== 'next' && projects.length > 0 && <ProjectField projects={projects} value={projectId} onChange={setProjectId} onEnter={() => void start()} />}
        <EstimateRun projectId={projectId ?? given.projectId} />
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={!canStart}>
            Start
          </button>
        </div>
      </form>
    </Panel>
  )
}
