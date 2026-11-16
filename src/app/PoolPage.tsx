import { useId, useState, type KeyboardEvent } from 'react'
import { isFaded, type PoolItem } from '../core/pool-item.ts'
import { poolFade } from '../core/bet-settings.ts'
import { IconButton } from '../kit/icons.tsx'
import { poolLines } from '../vault/store.ts'
import { Confirm, Panel } from './Confirm.tsx'
import { parkThought, useUi } from './doing.ts'
import { isTyping } from './keys.ts'
import { Inline } from './text.tsx'

/** Change the words of a pool line. */
function EditLine({ item, onClose }: { item: PoolItem; onClose: () => void }) {
  const { store } = useUi()
  const id = useId()
  const [text, setText] = useState(item.text)
  const save = async () => {
    const words = text.trim()
    if (words === '') return
    await store.changePoolItem(item.id!, (current) => ({ ...current, text: words, touchedAt: new Date() }))
    onClose()
  }
  return (
    <Panel className="confirm" labelledBy={id} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <h2 id={id}>Edit this line</h2>
        <input className="park-input" name="line" aria-labelledby={id} autoComplete="off" data-autofocus value={text} onChange={(event) => setText(event.target.value)} />
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={text.trim() === ''}>
            Save
          </button>
        </div>
      </form>
    </Panel>
  )
}

/**
 * The pool: a menu, not a queue. One line for each thing you might bet on,
 * with no dates, no order beyond how lately each was touched, and no
 * counts. Lines untouched for a while fold away under Faded and are still
 * found by the box that finds anything.
 *
 * On a line, Enter or B bets on it, E edits it, X deletes it after asking,
 * and on a faded line Space keeps it.
 */
export function PoolPage() {
  const ui = useUi()
  const { store, vault, now } = ui
  const [adding, setAdding] = useState('')
  const [editing, setEditing] = useState<PoolItem | null>(null)
  const [deleting, setDeleting] = useState<PoolItem | null>(null)
  const [showFaded, setShowFaded] = useState(false)
  const lines = poolLines(vault)
  const fade = poolFade(vault.settings)
  const fresh = lines.filter((item) => !isFaded(item, now, fade))
  const faded = lines.filter((item) => isFaded(item, now, fade))

  const add = async () => {
    if (adding.trim() === '') return
    await parkThought(store, adding)
    setAdding('')
  }
  const keep = (item: PoolItem) => store.changePoolItem(item.id!, (current) => ({ ...current, touchedAt: new Date() }))

  const row = (item: PoolItem, isFadedLine: boolean) => {
    const onKey = (event: KeyboardEvent<HTMLLIElement>) => {
      if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return
      const key = event.key.toLowerCase()
      if (event.key === 'Enter' || key === 'b') ui.startFrom({ kind: 'pool', item })
      else if (key === 'e') setEditing(item)
      else if (key === 'x') setDeleting(item)
      else if (event.key === ' ' && isFadedLine) void keep(item)
      else if (event.key === 'Escape') event.currentTarget.blur()
      else return
      event.preventDefault()
    }
    return (
      <li key={item.id} className="line" data-row tabIndex={0} onKeyDown={onKey}>
        <span className="line-text selectable">
          <Inline text={item.text} />
        </span>
        {isFadedLine && (
          <IconButton icon="keep" label="Keep it in the pool" keys="Space" className="btn btn-quiet btn-icon" tabIndex={-1} onClick={() => void keep(item)} />
        )}
        <IconButton icon="start" label="Bet on it" keys="B" className="btn btn-quiet btn-icon" tabIndex={-1} onClick={() => ui.startFrom({ kind: 'pool', item })} />
        <IconButton icon="edit" label="Edit" keys="E" className="btn btn-quiet btn-icon" tabIndex={-1} onClick={() => setEditing(item)} />
        <IconButton icon="delete" label="Delete" keys="X" className="btn btn-quiet btn-icon" tabIndex={-1} onClick={() => setDeleting(item)} />
      </li>
    )
  }

  return (
    <main className="screen pool" data-arrow-nav>
      <form
        className="composer-text"
        aria-label="Add to the pool"
        onSubmit={(event) => {
          event.preventDefault()
          void add()
        }}
      >
        <input className="composer-input" name="pool-line" aria-label="Something you might bet on" autoComplete="off" placeholder="Something you might bet on" value={adding} onChange={(event) => setAdding(event.target.value)} />
        <IconButton type="submit" icon="bet" label="Add to the pool" keys="Enter" className="btn btn-quiet btn-icon" tabIndex={-1} disabled={adding.trim() === ''} />
      </form>

      {lines.length === 0 && <p className="soft">Nothing is in the pool. Drop in anything you might bet on later. It never nags.</p>}

      {fresh.length > 0 && <ul className="rows">{fresh.map((item) => row(item, false))}</ul>}

      {faded.length > 0 && (
        <section className="group">
          <button type="button" className="fold" aria-expanded={showFaded} onClick={() => setShowFaded((open) => !open)}>
            <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
              <path d={showFaded ? 'M1 2l3 4 3-4z' : 'M2 1l4 3-4 3z'} fill="currentColor" />
            </svg>
            Faded ({faded.length})<span className="soft">untouched for over {vault.settings.poolFadeDays} days</span>
          </button>
          {showFaded && <ul className="rows">{faded.map((item) => row(item, true))}</ul>}
        </section>
      )}

      {editing && <EditLine item={editing} onClose={() => setEditing(null)} />}
      {deleting && (
        <Confirm
          title="Delete this line?"
          action="Delete"
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={async () => {
            await store.removePoolItem(deleting.id!)
            setDeleting(null)
          }}
        >
          <p className="selectable">
            <Inline text={deleting.text} />
          </p>
          <p className="soft">It goes to the Recycle Bin.</p>
        </Confirm>
      )}
    </main>
  )
}
