import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { type Bet, isPaused } from '../core/bet.ts'
import { withNotes } from '../core/project.ts'
import { OutlineView } from '../editor/OutlineView.tsx'
import { Scratchpad, type ScratchpadHandle } from '../editor/Scratchpad.tsx'
import { AwayAsk } from './AwayAsk.tsx'
import { Clock, TimeLine } from './Clock.tsx'
import { onSaveNow, saveNotes, togglePause, useUi } from './doing.ts'
import { isTyping } from './keys.ts'

/**
 * Focus mode: one bet, its clock and its scratchpad, with the window to
 * themselves. The clock is the one large thing in the program. Under it the
 * scratchpad can be swapped for the project's notes and back, and either
 * can be drawn as an outline that folds.
 *
 * Space pauses or resumes, D and G end the bet after asking, W writes in
 * the notes, S swaps to the project's notes, O draws the outline, and Esc
 * leaves the notes and then focus mode. The keys of the tabs are off here,
 * so a stray key cannot pull you out.
 */
export function FocusPage({ bet, write, nudge = 0 }: { bet: Bet; write: boolean; nudge?: number }) {
  const ui = useUi()
  const { store, vault, now } = ui
  const id = bet.id!
  const project = bet.projectId === undefined ? undefined : vault.projects.get(bet.projectId)
  const [showing, setShowing] = useState<'scratchpad' | 'project'>('scratchpad')
  const [outline, setOutline] = useState(false)
  const editor = useRef<ScratchpadHandle>(null)
  const root = useRef<HTMLElement>(null)
  // The last save that was asked for, so ending the bet can wait for it to be in the file.
  const saving = useRef<Promise<unknown>>(Promise.resolve())
  const ofProject = showing === 'project' && project !== undefined

  // Which text a save is for is fixed when the editor is drawn, so notes typed in one never land in the other.
  const saveTo = (target: 'project' | 'bet', text: string) => {
    saving.current = target === 'project' && project ? store.changeProject(project.id!, (current) => withNotes(current, text.trim() === '' ? null : text)) : saveNotes(store, id, text)
  }
  const target = ofProject ? 'project' : 'bet'

  useEffect(
    () =>
      onSaveNow(async () => {
        editor.current?.flush()
        await saving.current
      }),
    [],
  )

  const writeNow = () => {
    // The editor is drawn at once in place of the outline, so the next key typed lands in it.
    flushSync(() => setOutline(false))
    editor.current?.focus()
  }
  const swap = () => {
    if (!project) return
    editor.current?.flush()
    setShowing((now) => (now === 'project' ? 'scratchpad' : 'project'))
  }

  // Asked for the scratchpad again while focus mode is already open on this bet, by the pill or a key from
  // another program: the caret goes back into it.
  useEffect(() => {
    if (nudge > 0 && write) writeNow()
    // writeNow only reads refs.
  }, [nudge])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
      // A panel over the window has the keyboard, and so does anything being typed in.
      if (document.querySelector('dialog[open]') || isTyping(event.target)) return
      const onButton = event.target instanceof HTMLElement && event.target.closest('button, a, input, select, [data-row]') !== null
      const key = event.key.toLowerCase()
      if (event.key === ' ' && !onButton) void togglePause(store, bet)
      else if (key === 'd') ui.askEnd(id, true)
      else if (key === 'g') ui.askEnd(id, false)
      else if (key === 'w') writeNow()
      else if (key === 's' && project) swap()
      else if (key === 'o') setOutline((now) => !now)
      else if (event.key === 'Escape') ui.leaveFocus()
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const text = ofProject ? (project.notes ?? '') : (bet.notes ?? '')

  return (
    <main className="focus" ref={root} tabIndex={-1} data-arrow-nav>
      <div className="focus-clock">
        <Clock bet={bet} now={now} className="clock-big" />
        <TimeLine bet={bet} now={now} />
        <AwayAsk bet={bet} />
      </div>

      <div className="focus-actions">
        <button type="button" className="btn" onClick={() => void togglePause(store, bet)}>
          {isPaused(bet) ? 'Resume' : 'Pause'}
        </button>
        <button type="button" className="btn" onClick={() => ui.askEnd(id, true)}>
          Done
        </button>
        <button type="button" className="btn" onClick={() => ui.askEnd(id, false)}>
          Give up
        </button>
        <span className="card-gap" />
        {project && (
          <button type="button" className="btn btn-quiet" aria-pressed={ofProject} title="Swap to the project's notes and back (S)" onClick={swap}>
            {ofProject ? 'Scratchpad' : `${project.name} notes`}
          </button>
        )}
        <button type="button" className="btn btn-quiet" aria-pressed={outline} title="Draw the notes as an outline, and back (O)" onClick={() => setOutline((now) => !now)}>
          {outline ? 'Write' : 'Outline'}
        </button>
      </div>

      <div className="focus-notes">
        {outline ? (
          <OutlineView text={text} empty={ofProject ? 'This project has no notes yet. Press W to write some.' : 'Nothing is written yet. Press W to write.'} onChange={(next) => saveTo(target, next)} />
        ) : (
          <Scratchpad
            // The scratchpad and the project's notes are two texts: each gets an editor of its own.
            key={ofProject ? `project-${project.id}` : `bet-${id}`}
            ref={editor}
            value={text}
            onSave={(next) => saveTo(target, next)}
            onEscape={() => root.current?.focus()}
            placeholder={ofProject ? '## How to run it' : '- step: the first thing you do'}
            label={ofProject ? `Notes for ${project.name}` : 'Scratchpad'}
            autoFocus={write}
          />
        )}
      </div>
    </main>
  )
}
