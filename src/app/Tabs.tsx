import { useLayoutEffect, useRef } from 'react'
import { TABS, type TabId } from './doing.ts'

/**
 * The row of views under the titlebar. The page a tab opens is there at
 * once, from the keyboard too. Only the line under the open tab glides to
 * it, in 150ms, as a transition, so a fast hand turns it round midway.
 *
 * The line is one element for the whole row, moved to the open tab and
 * stretched to its width with a transform, so nothing is laid out again.
 * When the row is first drawn, or a tab changes width (another font, the
 * zoom), it is put in place without gliding.
 */
export function Tabs({ open, onOpen }: { open: TabId; onOpen: (tab: TabId) => void }) {
  const row = useRef<HTMLElement>(null)
  const line = useRef<HTMLSpanElement>(null)
  const shown = useRef<TabId | null>(null)

  useLayoutEffect(() => {
    const nav = row.current
    const mark = line.current
    if (!nav || !mark) return
    const place = (glide: boolean) => {
      const tab = nav.querySelector<HTMLElement>('[aria-selected="true"]')
      if (!tab) return
      mark.toggleAttribute('data-glide', glide)
      mark.style.transform = `translateX(${tab.offsetLeft}px) scaleX(${tab.offsetWidth})`
    }
    place(shown.current !== null && shown.current !== open)
    shown.current = open

    // A resize observer reports once as soon as it starts watching; that one is not a change.
    let started = false
    const watch = new ResizeObserver(() => {
      if (started) place(false)
      started = true
    })
    for (const tab of nav.querySelectorAll('[role="tab"]')) watch.observe(tab)
    return () => watch.disconnect()
  }, [open])

  return (
    <nav className="tabs" role="tablist" aria-label="Views" ref={row}>
      {TABS.map((entry) => (
        <button key={entry.id} type="button" role="tab" className="tab" aria-selected={open === entry.id} onClick={() => onOpen(entry.id)}>
          {entry.label}
        </button>
      ))}
      <span className="tab-line" ref={line} aria-hidden="true" />
    </nav>
  )
}
