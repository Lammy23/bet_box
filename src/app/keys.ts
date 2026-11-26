import { useEffect } from 'react'

/**
 * Moving about a screen with the keyboard alone.
 *
 * A screen that marks its root with `data-arrow-nav` gets Up and Down (and
 * K and J) to step through its stops in order, the way Tab does but without
 * leaving the screen. A stop is a row (`data-row`: a live bet, a pool line,
 * a ledger row, a project) or a control that is not inside a row. The
 * buttons inside a row are reached with Tab, and the row's own keys act on
 * it. Typing in a text field is never taken.
 */

const PLAIN = ['button:not(:disabled)', 'input:not(:disabled)', 'select:not(:disabled)', 'a[href]', '[tabindex]'].map((selector) => `${selector}:not([tabindex="-1"])`).join(', ')

/** Whether the focus could rest on this now. */
function usable(element: HTMLElement): boolean {
  return element.isConnected && !element.matches(':disabled') && element.offsetParent !== null && !element.closest('[inert]')
}

/** What Up and Down step through inside `root`: its rows, and its controls that are not part of a row. */
export function stopsIn(root: ParentNode): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(`[data-row], ${PLAIN}`)].filter((element) => {
    if (!usable(element)) return false
    if (element.matches('[data-row]')) return true
    return element.closest('[data-row]') === null
  })
}

/** The first stop inside `root`, if it has one. */
export function firstStop(root: HTMLElement | null): HTMLElement | null {
  return root ? (stopsIn(root)[0] ?? null) : null
}

/** What marks a panel open over the window: every one is on the kit's Dialog, which puts this on it. */
const PANEL = '[data-modal-content]'

/** Whether a panel is open over the window, so that the keys of what is behind it stand down. */
export function panelOpen(): boolean {
  return document.querySelector(PANEL) !== null
}

/** Whether what is typed here goes into text: a field, or the scratchpad. */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target instanceof HTMLTextAreaElement || target.isContentEditable) return true
  return target instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'button', 'submit', 'color'].includes(target.type)
}

/** Whether the arrows belong to what is being typed: text of more than one line. */
function ownsArrows(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target instanceof HTMLTextAreaElement || target.isContentEditable)
}

/** Which way a key steps: 1 for down, -1 for up, 0 if it is not a stepping key here. */
export function stepOf(event: KeyboardEvent): -1 | 0 | 1 {
  if (event.ctrlKey || event.metaKey || event.altKey) return 0
  if (ownsArrows(event.target)) return 0
  if (event.key === 'ArrowDown') return 1
  if (event.key === 'ArrowUp') return -1
  // Letters only step when they are not being typed into something.
  if (isTyping(event.target)) return 0
  const key = event.key.toLowerCase()
  return key === 'j' ? 1 : key === 'k' ? -1 : 0
}

/**
 * The part of the window the stepping keys walk just now, or null when they
 * are not for stepping. A panel open over the window takes them from what
 * is behind it.
 */
function navRoot(): HTMLElement | null {
  const roots = [...document.querySelectorAll<HTMLElement>('[data-arrow-nav]')]
  // The panels are in the order they were opened, so the last is the one on top.
  const dialogs = [...document.querySelectorAll(PANEL)]
  const dialog = dialogs.at(-1)
  return (dialog ? roots.findLast((candidate) => dialog.contains(candidate)) : roots.at(-1)) ?? null
}

/** The parts of the window the focus is kept within when what had it goes. */
const SCOPE = '[data-arrow-nav], [data-modal-content], [role="tablist"], footer, .titlebar'

/** What the focus was last on, the part of the window it was in, and that part's stops as they stood just before the last key or click. */
interface Kept {
  element: HTMLElement
  scope: HTMLElement
  stops: HTMLElement[]
}

/**
 * Where the focus goes when `kept.element` has gone, or been disabled, while
 * it had the focus. It takes the place the lost stop had: the next one after
 * it, or the one before it at the end of a list. Where the scope has nothing
 * left, the first stop of each part of the window around it is next.
 */
function standIn(kept: Kept): HTMLElement | null {
  // A text field only if there is nothing else: in one, J and K are letters and no longer walk.
  const all = stopsIn(kept.scope)
  const keys = all.filter((stop) => !isTyping(stop))
  const now = keys.length > 0 ? keys : all
  if (now.length > 0 && kept.element.isConnected) {
    // Still on the page, only disabled or hidden: its neighbours are where they were.
    return now.find((stop) => kept.element.compareDocumentPosition(stop) & Node.DOCUMENT_POSITION_FOLLOWING) ?? now.at(-1)!
  }
  if (now.length > 0) {
    const at = kept.stops.indexOf(kept.element)
    const before = kept.stops.slice(0, Math.max(0, at)).findLast((stop) => now.includes(stop))
    if (!before) return now[0]
    return now[now.indexOf(before) + 1] ?? before
  }
  for (let outer = kept.scope.parentElement?.closest<HTMLElement>(SCOPE); outer; outer = outer.parentElement?.closest<HTMLElement>(SCOPE)) {
    const first = stopsIn(outer)[0]
    if (first) return first
  }
  return null
}

/**
 * Keeps the focus from being lost. A row that goes once acted on (a bet that
 * is finished, a pool line that is bet on), or a button that is disabled at
 * its limit, leaves the focus on nothing, where no key reaches any screen
 * and the keyboard has no way back in. The focus moves instead to what
 * stands in its place (see `standIn`). When the whole part of the window has
 * gone, a screen changing or a panel closing, the focus is left to whatever
 * comes next.
 */
function useFocusKeeper(): void {
  useEffect(() => {
    let kept: Kept | null = null

    const keep = (element: Element | null) => {
      if (!(element instanceof HTMLElement)) return
      const stop = element.closest<HTMLElement>(`[data-row], ${PLAIN}`)
      const scope = stop?.parentElement?.closest<HTMLElement>(SCOPE)
      kept = stop && scope ? { element: stop.closest<HTMLElement>('[data-row]') ?? stop, scope, stops: stopsIn(scope) } : null
    }
    const onFocusIn = (event: FocusEvent) => keep(event.target as Element | null)
    // What is around the focus is looked at again just before anything is done
    // that could change it, so the stops remembered are the ones that were there.
    const onAct = () => {
      if (kept && kept.element.contains(document.activeElement)) kept.stops = stopsIn(kept.scope)
    }

    const check = () => {
      if (!kept) return
      const active = document.activeElement
      // The focus went somewhere on purpose, or was put down by a click on nothing.
      if (active && active !== document.body && !kept.element.contains(active)) return
      if (active && active !== document.body && usable(kept.element)) return
      if (usable(kept.element) || !kept.scope.isConnected) return
      const next = standIn(kept)
      kept = null
      next?.focus()
    }

    // After every change to the page, once React has drawn it: what had the focus may be gone.
    const observer = new MutationObserver(check)
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled', 'hidden', 'inert', 'tabindex'] })
    document.addEventListener('focusin', onFocusIn)
    window.addEventListener('keydown', onAct, true)
    window.addEventListener('pointerdown', onAct, true)
    return () => {
      observer.disconnect()
      document.removeEventListener('focusin', onFocusIn)
      window.removeEventListener('keydown', onAct, true)
      window.removeEventListener('pointerdown', onAct, true)
    }
  }, [])
}

/** Listen once, for the whole program. Screens opt in with `data-arrow-nav`. */
export function useArrowNav(): void {
  useFocusKeeper()
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      const root = navRoot()
      if (!root) return

      const step = stepOf(event)
      if (step !== 0) {
        // J and K never land in a text field: there they would be letters, and the walk would end in it.
        // The arrows do, so a form can be walked through.
        const letters = event.key.length === 1
        const stops = stopsIn(root).filter((stop) => !letters || !isTyping(stop))
        if (stops.length === 0) return
        const active = document.activeElement as HTMLElement | null
        // The focus may be on a button inside a row: the row is where it is.
        const here = stops.findIndex((stop) => stop === active || (stop.matches('[data-row]') && stop.contains(active)))
        const next = here < 0 ? (step > 0 ? 0 : stops.length - 1) : Math.max(0, Math.min(stops.length - 1, here + step))
        stops[next].focus()
        stops[next].scrollIntoView({ block: 'nearest' })
        event.preventDefault()
        return
      }

      // A switch is flipped by the arrow that points the way it would go.
      const target = event.target
      if (target instanceof HTMLButtonElement && target.getAttribute('role') === 'switch') {
        const on = target.getAttribute('aria-checked') === 'true'
        if ((event.key === 'ArrowRight' && !on) || (event.key === 'ArrowLeft' && on)) {
          target.click()
          event.preventDefault()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
