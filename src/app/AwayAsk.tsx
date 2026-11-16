import { type Bet, isPaused } from '../core/bet.ts'
import { answeredAway, awayQuestion, useAway } from './away.ts'
import { countAwayNow, useUi } from './doing.ts'

/**
 * The question asked on a running bet after time away from the keyboard:
 * "Away 23m, since 14:02. Count it as a pause?" Count it takes the time out
 * of the working time and records a pause. Keep the time leaves the bet as
 * it was, which is right after reading on paper or talking it through. It
 * waits for an answer and takes the keyboard from nothing.
 */
export function AwayAsk({ bet }: { bet: Bet }) {
  const { store } = useUi()
  const stretch = useAway(bet.id)
  if (!stretch || bet.id === undefined || isPaused(bet)) return null
  const id = bet.id
  const count = async () => {
    answeredAway(id)
    await countAwayNow(store, id, new Date(stretch.since), new Date(stretch.until))
  }
  return (
    <div className="away" role="status">
      <p>{awayQuestion(stretch)}</p>
      <div className="card-actions">
        <button type="button" className="btn" onClick={() => void count()}>
          Count it
        </button>
        <button type="button" className="btn" onClick={() => answeredAway(id)}>
          Keep the time
        </button>
      </div>
    </div>
  )
}
