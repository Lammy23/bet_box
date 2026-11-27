import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { type Project, withNotes } from '../core/project.ts'
import { OutlineView } from '../editor/OutlineView.tsx'
import { Scratchpad, type ScratchpadHandle } from '../editor/Scratchpad.tsx'
import { onSaveNow, useUi } from './doing.ts'
import { isTyping } from './keys.ts'
import { panelOpen } from './keys.ts'
import { Inline } from './text.tsx'

/**
 * A project's notes, for its whole life: how to run it, links, decisions,
 * what keeps going wrong. They open as they read, as an outline that
 * folds. W writes in them, O goes back to reading, and Esc leaves the
 * notes and then the page.
 */
export function NotesPage({ project, write, onClose }: { project: Project; write: boolean; onClose: () => void }) {
  const { store } = useUi()
  const [writing, setWriting] = useState(write)
  const editor = useRef<ScratchpadHandle>(null)
  const root = useRef<HTMLElement>(null)
  const saving = useRef<Promise<unknown>>(Promise.resolve())
  const text = project.notes ?? ''

  const save = (next: string) => {
    saving.current = store.changeProject(project.id!, (current) => withNotes(current, next.trim() === '' ? null : next))
  }

  useEffect(
    () =>
      onSaveNow(async () => {
        editor.current?.flush()
        await saving.current
      }),
    [],
  )

  const writeNow = () => {
    flushSync(() => setWriting(true))
    editor.current?.focus()
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
      if (panelOpen() || isTyping(event.target)) return
      const key = event.key.toLowerCase()
      if (key === 'w') writeNow()
      else if (key === 'o') setWriting(false)
      else if (event.key === 'Escape') onClose()
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <main className="focus notes-page" ref={root} tabIndex={-1} data-arrow-nav>
      {project.goal !== '' && (
        <p className="notes-goal soft selectable">
          <Inline text={project.goal} />
        </p>
      )}
      <div className="focus-actions">
        <button type="button" className="btn" aria-pressed={!writing} title="Read them as an outline (O)" onClick={() => setWriting(false)}>
          Read
        </button>
        <button type="button" className="btn" aria-pressed={writing} title="Write in them (W)" onClick={writeNow}>
          Write
        </button>
      </div>
      <div className="focus-notes">
        {writing ? (
          <Scratchpad ref={editor} value={text} onSave={save} onEscape={() => root.current?.focus()} placeholder="## How to run it" label={`Notes for ${project.name}`} autoFocus={write} />
        ) : (
          <OutlineView text={text} empty="Nothing is written yet. Press W to write what the whole project needs to remember." onChange={save} />
        )}
      </div>
    </main>
  )
}
