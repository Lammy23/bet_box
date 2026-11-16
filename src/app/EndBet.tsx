import { type FormEvent, useId, useState } from 'react'
import { type Bet, elapsed, remaining } from '../core/bet.ts'
import { earliestFinish, finishBet, finishMoment } from '../core/bet-machine.ts'
import { formatShort, parseDuration } from '../core/durations.ts'
import { inMinutes, MINUTE } from '../core/time.ts'
import { clockTime, useAway } from './away.ts'
import { Panel } from './Confirm.tsx'
import { BetText } from './text.tsx'

/** Whole minutes once there is at least one, and seconds only before that. */
function roughly(length: number): string {
  const minutes = Math.abs(inMinutes(length))
  return minutes === 0 ? formatShort(length) : formatShort(minutes * MINUTE)
}

/**
 * Asks before a bet ends, so a stray key or click cannot end one.
 *
 * Done asks one more thing: when. It says now. A length such as 10m records
 * the bet as finished that long ago, with the outcome the clock gave then,
 * and the outcome it would get is shown as it is typed. The caret starts in
 * that field, so D then Enter marks a bet done now, and neither key does it
 * alone. After time away, the field offers the moment you left.
 *
 * Giving up is rarer and loses the bet, so there the focus starts on Keep
 * going. Escape backs out of both.
 */
export function ConfirmEnd({ bet, done, now, onConfirm, onCancel }: { bet: Bet; done: boolean; now: Date; onConfirm: (at?: Date) => Promise<void>; onCancel: () => void }) {
  const id = useId()
  const whenId = useId()
  const [busy, setBusy] = useState(false)
  const [when, setWhen] = useState('')
  const away = useAway(bet.id)
  const left = remaining(bet, now)
  const timing = left < 0 ? `${roughly(elapsed(bet, now))} in, ${roughly(left)} over` : `${roughly(elapsed(bet, now))} in, ${roughly(left)} left`

  const moment = done ? finishMoment(when, now, parseDuration) : now
  const earliest = earliestFinish(bet)
  const tooEarly = moment !== null && moment.getTime() < earliest.getTime()
  const outcome = moment === null ? null : finishBet(bet, now, moment)
  const said =
    outcome === null
      ? 'A length such as 10m, or now.'
      : `${outcome.outcome === 'won' ? 'Won' : 'Done in overtime'}, ${roughly(outcome.actual ?? 0)} of ${roughly(bet.allocated)}.${tooEarly ? ` It can go back no further than ${clockTime(earliest)}, when the bet ${bet.resumedAt ? 'last resumed' : 'started'}.` : ''}`
  // The time you left, as a length ago, offered after time away.
  const awayAgo = away ? Math.max(1, Math.floor((now.getTime() - away.since) / MINUTE)) : 0

  const confirm = (event?: FormEvent) => {
    event?.preventDefault()
    if (busy || (done && moment === null)) return
    setBusy(true)
    void onConfirm(done && when.trim() !== '' && moment !== null ? moment : undefined).finally(() => setBusy(false))
  }

  return (
    <Panel className="confirm" labelledBy={id} onClose={onCancel}>
      <form className="stack" onSubmit={confirm}>
        <h2 id={id}>{done ? 'Mark this bet done?' : 'Give up on this bet?'}</h2>
        <div className="confirm-body stack">
          <p className="selectable">
            <BetText text={bet.text} />
          </p>
          <p className={left < 0 ? 'num overtime' : 'num soft'}>{timing}</p>
          {!done && <p>Your notes stay with it, and you can try again from the result.</p>}
          {done && (
            <div className="when">
              <label className="field">
                <span>When</span>
                <input
                  id={whenId}
                  className="num"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="now"
                  data-autofocus
                  aria-describedby={`${whenId}-said`}
                  aria-invalid={moment === null}
                  value={when}
                  onChange={(event) => setWhen(event.target.value)}
                />
              </label>
              {away && (
                <button type="button" className="btn btn-quiet" onClick={() => setWhen(`${awayAgo}m`)}>
                  When you left, {clockTime(new Date(away.since))}
                </button>
              )}
              <p id={`${whenId}-said`} className={moment === null ? 'problem' : outcome?.outcome === 'overtime' ? 'overtime' : 'soft'} aria-live="polite">
                {said}
              </p>
            </div>
          )}
        </div>
        <div className="actions">
          <button type="button" className="btn" data-autofocus={!done || undefined} onClick={onCancel}>
            {done ? 'Not yet' : 'Keep going'}
          </button>
          <button type="submit" className={done ? 'btn btn-primary' : 'btn btn-danger'} disabled={busy || (done && moment === null)}>
            {done ? 'Mark done' : 'Give up'}
          </button>
        </div>
      </form>
    </Panel>
  )
}
