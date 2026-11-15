import { useId, useState } from 'react'
import { type Bet, elapsed, remaining } from '../core/bet.ts'
import { formatShort } from '../core/durations.ts'
import { inMinutes, MINUTE } from '../core/time.ts'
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
 * Done is the answer most often wanted and is done many times a day, so the
 * focus starts on it: D then Enter marks a bet done, and neither key does
 * it alone. Giving up is rarer and loses the bet, so there the focus starts
 * on Keep going. Escape backs out of both.
 */
export function ConfirmEnd({ bet, done, now, onConfirm, onCancel }: { bet: Bet; done: boolean; now: Date; onConfirm: () => Promise<void>; onCancel: () => void }) {
  const id = useId()
  const [busy, setBusy] = useState(false)
  const left = remaining(bet, now)
  const timing = left < 0 ? `${roughly(elapsed(bet, now))} in, ${roughly(left)} over` : `${roughly(elapsed(bet, now))} in, ${roughly(left)} left`
  const confirm = () => {
    if (busy) return
    setBusy(true)
    void onConfirm().finally(() => setBusy(false))
  }

  return (
    <Panel className="confirm" labelledBy={id} onClose={onCancel}>
      <h2 id={id}>{done ? 'Mark this bet done?' : 'Give up on this bet?'}</h2>
      <div className="confirm-body stack">
        <p className="selectable">
          <BetText text={bet.text} />
        </p>
        <p className={left < 0 ? 'num overtime' : 'num soft'}>{timing}</p>
        {!done && <p>Your notes stay with it, and you can try again from the result.</p>}
      </div>
      <div className="actions">
        <button type="button" className="btn" data-autofocus={!done || undefined} onClick={onCancel}>
          {done ? 'Not yet' : 'Keep going'}
        </button>
        <button type="button" className={done ? 'btn btn-primary' : 'btn btn-danger'} data-autofocus={done || undefined} disabled={busy} onClick={confirm}>
          {done ? 'Mark done' : 'Give up'}
        </button>
      </div>
    </Panel>
  )
}
