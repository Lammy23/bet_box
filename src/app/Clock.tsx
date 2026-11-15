import { type Bet, elapsed, isOvertime, isPaused, remaining } from '../core/bet.ts'
import { formatRemaining } from '../core/durations.ts'

/**
 * Time left on a bet, counting down, or `+` and the time over once the
 * estimate has run out. Each character sits in a cell of one width, so the
 * figures do not shift from side to side as they count, whatever the face.
 */
export function Clock({ bet, now, className = '' }: { bet: Bet; now: Date; className?: string }) {
  const text = formatRemaining(remaining(bet, now))
  const state = isPaused(bet) ? 'paused' : isOvertime(bet, now) ? 'overtime' : 'running'
  const said = `${isOvertime(bet, now) ? 'Over by ' : ''}${text.replace('+', '')}${isPaused(bet) ? ', paused' : isOvertime(bet, now) ? '' : ' left'}`
  return (
    <span className={`clock ${className}`} data-state={state} role="timer" aria-label={said}>
      {[...text].map((character, index) => (
        <span key={index} className={/\d/.test(character) ? 'clock-digit' : 'clock-mark'} aria-hidden="true">
          {character}
        </span>
      ))}
    </span>
  )
}

/** The line that empties as the time goes. In overtime it is full again, in the colour of overtime. */
export function TimeLine({ bet, now }: { bet: Bet; now: Date }) {
  const left = bet.allocated > 0 ? Math.max(0, Math.min(1, 1 - elapsed(bet, now) / bet.allocated)) : 0
  const state = isPaused(bet) ? 'paused' : isOvertime(bet, now) ? 'overtime' : 'running'
  return (
    <span className="timeline" data-state={state} aria-hidden="true">
      <span className="timeline-left" style={{ transform: `scaleX(${state === 'overtime' ? 1 : left})` }} />
    </span>
  )
}
