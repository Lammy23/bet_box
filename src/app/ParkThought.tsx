import { useId, useState } from 'react'
import { Panel } from './Confirm.tsx'
import { parkThought, useUi } from './doing.ts'

/**
 * Park a thought: one line that goes into the pool, so a stray idea is out
 * of your head and you stay where you are. Enter saves it, Esc lets it go.
 */
export function ParkThought({ onClose }: { onClose: () => void }) {
  const ui = useUi()
  const id = useId()
  const [text, setText] = useState('')
  const [problem, setProblem] = useState<string | null>(null)

  const park = async () => {
    if (text.trim() === '') return
    try {
      await parkThought(ui.store, text)
      onClose()
      ui.say('Parked in the pool.')
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : String(failure))
    }
  }

  return (
    <Panel className="confirm park" labelledBy={id} onClose={onClose} light>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          void park()
        }}
      >
        <h2 id={id}>Park a thought</h2>
        <input className="park-input" name="thought" aria-labelledby={id} autoComplete="off" data-autofocus placeholder="It waits in the pool, and you stay here" value={text} onChange={(event) => setText(event.target.value)} />
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={text.trim() === ''}>
            Park it
          </button>
        </div>
      </form>
    </Panel>
  )
}
