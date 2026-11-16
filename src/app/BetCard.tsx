import type { KeyboardEvent } from 'react'
import { type Bet, hasNotes, isAgentBet, isPaused } from '../core/bet.ts'
import { describeSummary, notesPeek, summariseNotes, summaryIsEmpty } from '../core/notes-outline.ts'
import { IconButton } from '../kit/icons.tsx'
import { AwayAsk } from './AwayAsk.tsx'
import { Clock, TimeLine } from './Clock.tsx'
import { togglePause, useUi } from './doing.ts'
import { isTyping } from './keys.ts'
import { BetText } from './text.tsx'

/**
 * A live bet: what was bet, the time left, a line that empties, and what
 * can be done with it. With the focus on the card, Enter opens focus mode,
 * Space pauses or resumes, and D and G end it after asking.
 */
export function BetCard({ bet }: { bet: Bet }) {
  const ui = useUi()
  const { store, vault, now } = ui
  const id = bet.id!
  const project = bet.projectId === undefined ? undefined : vault.projects.get(bet.projectId)
  const notes = summariseNotes(bet.notes)
  const peek = hasNotes(bet) ? (summaryIsEmpty(notes) ? notesPeek(bet.notes) : describeSummary(notes)) : ''

  const onKey = (event: KeyboardEvent<HTMLElement>) => {
    // The card's keys are for the card itself. A button inside it has its own Enter and Space.
    if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return
    const key = event.key.toLowerCase()
    if (event.key === 'Enter') ui.focusOn(id)
    else if (event.key === ' ') void togglePause(store, bet)
    else if (key === 'd') ui.askEnd(id, true)
    else if (key === 'g') ui.askEnd(id, false)
    else if (event.key === 'Escape') event.currentTarget.blur()
    else return
    event.preventDefault()
  }

  return (
    <li className="card" data-row tabIndex={0} data-paused={isPaused(bet) || undefined} aria-label={`${bet.text}, ${isPaused(bet) ? 'paused' : 'running'}`} onKeyDown={onKey}>
      <div className="card-head">
        <p className="card-text selectable">
          <BetText text={bet.text} />
        </p>
        <Clock bet={bet} now={now} className="card-clock" />
      </div>
      <TimeLine bet={bet} now={now} />
      {(project || bet.attempt > 1 || bet.by === 'agent' || peek !== '' || isPaused(bet)) && (
        <p className="card-about soft">
          {[isPaused(bet) ? 'Paused' : '', project?.name, bet.attempt > 1 ? `Attempt ${bet.attempt}` : '', bet.by === 'agent' ? (bet.agent ?? 'An agent') : '', peek].filter((part) => part !== undefined && part !== '').join(', ')}
        </p>
      )}
      <AwayAsk bet={bet} />
      <div className="card-actions">
        {/* An agent's bet does not pause. */}
        {!isAgentBet(bet) && <IconButton icon={isPaused(bet) ? 'resume' : 'pause'} label={isPaused(bet) ? 'Resume' : 'Pause'} keys="Space" onClick={() => void togglePause(store, bet)} />}
        <IconButton icon="done" label="Done" keys="D" onClick={() => ui.askEnd(id, true)} />
        <IconButton icon="giveUp" label="Give up" keys="G" onClick={() => ui.askEnd(id, false)} />
        <span className="card-gap" />
        <IconButton icon="focus" label="Focus" keys="Enter" className="btn btn-quiet btn-icon" onClick={() => ui.focusOn(id)} />
      </div>
    </li>
  )
}
