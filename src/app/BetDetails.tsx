import { useId, useState } from 'react'
import { type Bet, hasNotes } from '../core/bet.ts'
import { formatDelta, formatShort } from '../core/durations.ts'
import { dayLabel } from '../core/ledger-groups.ts'
import { OutlineView } from '../editor/OutlineView.tsx'
import { Panel } from './Confirm.tsx'
import { useUi } from './doing.ts'
import { OUTCOME_WORDS } from './ResultSheet.tsx'
import { BetText, Inline } from './text.tsx'

const pad = (value: number) => String(value).padStart(2, '0')

/** "Sat 19 Sep, 14:32": when a bet finished, in local time. */
export function whenFinished(bet: Bet, now: Date): string {
  const at = bet.finishedAt
  return at ? `${dayLabel(at, now)}, ${pad(at.getHours())}:${pad(at.getMinutes())}` : ''
}

/** "bet 30m, took 42m (+12m), attempt 2, paused once": a finished bet in a line. */
export function betFacts(bet: Bet): string {
  const actual = bet.actual ?? 0
  const parts = [bet.outcome === 'gaveUp' ? `bet ${formatShort(bet.allocated)}, stopped after ${formatShort(actual)}` : `bet ${formatShort(bet.allocated)}, took ${formatShort(actual)} (${formatDelta(actual, bet.allocated)})`]
  if (bet.attempt > 1) parts.push(`attempt ${bet.attempt}`)
  if (bet.pauseCount > 0) parts.push(`paused ${bet.pauseCount === 1 ? 'once' : `${bet.pauseCount} times`}`)
  return parts.join(', ')
}

/**
 * A finished bet, opened: when it was, how it went, what it produced, and
 * its notes drawn as an outline. B bets on the same words again, R reviews
 * it in the result sheet, and the artifact can be written or changed.
 */
export function BetDetails({ bet, onClose, onBetAgain }: { bet: Bet; onClose: () => void; onBetAgain: (bet: Bet) => void }) {
  const ui = useUi()
  const { store, vault, now } = ui
  const id = useId()
  const artifactId = useId()
  const project = bet.projectId === undefined ? undefined : vault.projects.get(bet.projectId)
  const [editing, setEditing] = useState(false)
  const [artifact, setArtifact] = useState(bet.artifact ?? '')

  const save = async () => {
    const words = artifact.trim()
    await store.changeBet(bet.id!, (current) => {
      const { artifact: _, ...rest } = current
      return words === '' ? rest : { ...rest, artifact: words }
    })
    setEditing(false)
  }

  return (
    <Panel
      className="sheet"
      labelledBy={id}
      onClose={onClose}
      light
      onKey={(event) => {
        if (event.ctrlKey || event.altKey || event.target instanceof HTMLInputElement) return
        const key = event.key.toLowerCase()
        if (key === 'b') onBetAgain(bet)
        else if (key === 'r') ui.showResult(bet.id!)
        else return
        event.preventDefault()
      }}
    >
      <div className="sheet-body" data-arrow-nav>
        <header className="stack">
          <h2 id={id} className="outcome" data-outcome={bet.outcome}>
            {bet.outcome ? OUTCOME_WORDS[bet.outcome] : 'Finished'}
          </h2>
          <p className="selectable">
            <BetText text={bet.text} />
          </p>
          <p className="num">{betFacts(bet)}</p>
          <p className="soft num">
            {[whenFinished(bet, now), project?.name, bet.by === 'agent' ? `run by ${bet.agent ?? 'an agent'}` : ''].filter((part) => part !== undefined && part !== '').join(', ')}
          </p>
        </header>

        <section className="group">
          <h3>What it produced</h3>
          {editing ? (
            <form
              className="field-row"
              onSubmit={(event) => {
                event.preventDefault()
                void save()
              }}
            >
              <input id={artifactId} name="artifact" aria-label="What did it produce?" autoComplete="off" placeholder="A link or a note" value={artifact} autoFocus onChange={(event) => setArtifact(event.target.value)} />
              <button type="submit" className="btn">
                Save
              </button>
            </form>
          ) : (
            <div className="field-row">
              <p className="selectable">{bet.artifact ? <Inline text={bet.artifact} /> : <span className="soft">Nothing noted.</span>}</p>
              <button type="button" className="btn btn-quiet" onClick={() => setEditing(true)}>
                {bet.artifact ? 'Edit' : 'Write'}
              </button>
            </div>
          )}
        </section>

        <section className="group">
          <h3>Scratchpad</h3>
          {hasNotes(bet) ? <OutlineView text={bet.notes ?? ''} empty="" /> : <p className="soft">No notes for this one.</p>}
        </section>
      </div>

      <div className="actions sheet-actions">
        <button type="button" className="btn" data-autofocus onClick={onClose}>
          Close
        </button>
        <button type="button" className="btn" title="What it came to, what goes to the pool, and what to keep in the project's notes (R)" onClick={() => ui.showResult(bet.id!)}>
          Review
        </button>
        <button type="button" className="btn" onClick={() => onBetAgain(bet)}>
          {bet.outcome === 'gaveUp' ? 'Try again' : 'Bet again'}
        </button>
      </div>
    </Panel>
  )
}
