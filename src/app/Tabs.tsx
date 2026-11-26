import { type ReactNode, useLayoutEffect, useRef } from 'react'
import { Tabs as KitTabs, TabsContent, TabsList, TabsTrigger } from '../lammy-kit/ui/tabs.tsx'
import { TABS, type TabId } from './doing.ts'

/**
 * The row of views under the titlebar, and under it the page of the open
 * one, on the kit's Tabs. The page a tab opens is there at once, from the
 * keyboard too. Only the line under the open tab glides to it, in 150ms, as
 * a transition, so a fast hand turns it round midway.
 *
 * The line is one element for the whole row, moved to the open tab and
 * stretched to its width with a transform, so nothing is laid out again.
 * When the row is first drawn, or a tab changes width (another font, the
 * zoom), it is put in place without gliding.
 */
export function Tabs({ open, onOpen, children }: { open: TabId; onOpen: (tab: TabId) => void; children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null)
  const line = useRef<HTMLSpanElement>(null)
  const shown = useRef<TabId | null>(null)

  useLayoutEffect(() => {
    const list = row.current
    const mark = line.current
    if (!list || !mark) return
    const place = (glide: boolean) => {
      const tab = list.querySelector<HTMLElement>(`[data-tab="${open}"]`)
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
    for (const tab of list.querySelectorAll('[role="tab"]')) watch.observe(tab)
    return () => watch.disconnect()
  }, [open])

  return (
    // The root draws no box of its own: the row and the page are parts of the frame's grid.
    <KitTabs className="views" value={open} onValueChange={(value) => onOpen(value as TabId)}>
      <TabsList aria-label="Views" ref={row}>
        {TABS.map((entry) => (
          <TabsTrigger key={entry.id} value={entry.id} data-tab={entry.id}>
            {entry.label}
          </TabsTrigger>
        ))}
        <span className="tab-line" ref={line} aria-hidden="true" />
      </TabsList>
      {/* The page is not a stop of its own: Tab goes from the row to what is on it. */}
      <TabsContent value={open} className="page" tabIndex={-1}>
        {children}
      </TabsContent>
    </KitTabs>
  )
}
