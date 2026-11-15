import { useEffect, useMemo, useRef, useState } from 'react'
import { type Findable, paletteMatches } from '../core/name-match.ts'
import { Panel } from './Confirm.tsx'
import { Inline } from './text.tsx'

/** One thing the box can find: an action, a running bet, a project, a pool line, a past bet. */
export interface Found extends Findable {
  id: string
  /** The key that does the same from the window, if there is one. */
  keys?: string
  run: () => void
}

/**
 * One box for anything: type a few letters of an action, a running bet, a
 * project's notes or next bet, a pool line or a past bet, move with Up and
 * Down, and Enter does it. With nothing typed it lists what is running and
 * every action, each with its key. It never animates: it is opened a
 * hundred times a day.
 */
export function Palette({ entries, onClose }: { entries: readonly Found[]; onClose: () => void }) {
  const listRef = useRef<HTMLOListElement>(null)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState(0)
  // With nothing typed, every action is listed, so each can be found by its key. Typing narrows to the nine closest.
  const found = useMemo(() => paletteMatches(query, entries, query.trim() === '' ? entries.length : 9), [entries, query])
  const at = Math.min(picked, Math.max(0, found.length - 1))

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [at, found])

  const run = (entry: Found | undefined) => {
    if (!entry) return
    onClose()
    entry.run()
  }

  return (
    <Panel className="palette" label="Find anything" onClose={onClose} light>
      <input
        className="palette-input"
        type="text"
        name="find"
        data-autofocus
        autoComplete="off"
        spellCheck={false}
        placeholder="Find an action, a bet, a pool line, a project…"
        aria-label="Find anything"
        role="combobox"
        aria-expanded
        aria-controls="palette-list"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value)
          setPicked(0)
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            if (found.length > 0) setPicked((at + (event.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length)
          } else if (event.key === 'Enter') {
            event.preventDefault()
            run(found[at])
          }
        }}
      />
      <ol className="palette-list" id="palette-list" role="listbox" ref={listRef}>
        {found.map((entry, index) => (
          <li key={entry.id} role="option" aria-selected={index === at} onMouseMove={() => setPicked(index)} onClick={() => run(entry)}>
            <span className="palette-name">{entry.kind === 'Action' ? entry.label : <Inline text={entry.label} />}</span>
            <span className="palette-kind soft">{entry.kind === 'Action' ? '' : entry.kind}</span>
            {entry.keys && <kbd>{entry.keys}</kbd>}
          </li>
        ))}
        {found.length === 0 && <li className="soft">Nothing by that name.</li>}
      </ol>
    </Panel>
  )
}
