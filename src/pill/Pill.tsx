import { invoke } from '@tauri-apps/api/core'
import { emitTo, listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { type FormEvent, type PointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { awayQuestion } from '../app/away.ts'
import { Clock, TimeLine } from '../app/Clock.tsx'
import type { PillAction, PillState } from '../app/column.ts'
import { useNow } from '../app/now.ts'
import { betFromJson, betToJson, isAgentBet, isOvertime, isPaused, makeBet } from '../core/bet.ts'
import { plainInline } from '../core/notes-outline.ts'
import { MINUTE } from '../core/time.ts'
import { IconButton } from '../lammy-kit/icons.tsx'
import { getSettings, onSettingsChange, updateSettings } from '../settings.ts'
import { isDesktop } from '../vault/index.ts'

/**
 * The pill: a small window that stands in for the column while it is put
 * away. It shows the time left on the running bet and a line that empties.
 * Under the pointer it grows, from its corner, to the bet's words with
 * Pause, Done and Give up. A click brings the column back on the bet, and a drag moves it.
 *
 * It never has the keyboard, so nothing typed in another program is ever
 * taken, apart from the one-line box that parks a thought, which asks for
 * the keyboard and gives it back. What it shows comes from the column, and
 * what is pressed goes back there: the pill keeps no bets of its own.
 */

const OFF: PillState = { mode: 'off', bet: null, away: null }

/** How long the pill takes to grow under the pointer and to shrink back, in milliseconds. */
const GROW_MS = 180
const SHRINK_MS = 150
const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)'

/** The pill grows from its top right corner: a clip that shows only the part of it this size, pinned there. */
function clipTo(full: DOMRect, part: { width: number; height: number } | null): string {
  if (!part) return 'inset(0 0 0 0 round 6px)'
  return `inset(0 0 ${Math.max(0, full.height - part.height)}px ${Math.max(0, full.width - part.width)}px round 6px)`
}

function stillness(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Tell the column what was pressed. */
function tell(action: PillAction): void {
  if (isDesktop) void emitTo('main', 'pill-action', action).catch(() => {})
}

/** Calls to the shell, one at a time and in the order asked: a size before the keyboard, a show before a hide. */
let queue: Promise<unknown> = Promise.resolve()
function shell(command: string, args?: Record<string, unknown>): Promise<unknown> {
  if (!isDesktop) return queue
  queue = queue.then(() => invoke(command, args)).catch(() => {})
  return queue
}

/** Hear an event from the shell or the column for as long as the pill is drawn. */
function useHear<T>(event: string, handler: (payload: T) => void, then?: () => void): void {
  useEffect(() => {
    if (!isDesktop) return
    let over = false
    let stop = () => {}
    void listen<T>(event, (heard) => handler(heard.payload)).then((unlisten) => {
      if (over) return unlisten()
      stop = unlisten
      then?.()
    })
    return () => {
      over = true
      stop()
    }
    // The handlers only set state, so the first ones will do.
  }, [event])
}

/**
 * In a browser tab there is no column to be told by, so the pill shows a
 * made-up bet to look at. The address's hash picks how: #open, #paused,
 * #overtime, #away, #agent, #park.
 */
function sample(): PillState {
  const hash = location.hash
  if (hash.includes('park')) return { mode: 'park', bet: null, away: null }
  const now = Date.now()
  const bet = makeBet({ id: 'sample', text: 'Write the importer for the **web app** export', allocated: 25 * MINUTE, startedAt: new Date(now - (hash.includes('overtime') ? 31 : 12) * MINUTE) })
  if (hash.includes('paused')) bet.pausedAt = new Date(now - 2 * MINUTE)
  if (hash.includes('agent')) Object.assign(bet, { by: 'agent', agent: 'Claude Code' })
  return { mode: 'clock', bet: { ...betToJson(bet), id: bet.id }, away: hash.includes('away') ? { since: now - 23 * MINUTE, until: now - 4000 } : null }
}

export function Pill() {
  const [state, setState] = useState<PillState>(() => (isDesktop ? OFF : sample()))
  const settings = useSyncExternalStore(onSettingsChange, getSettings)
  const bet = useMemo(() => (state.bet ? betFromJson(String(state.bet.id ?? ''), state.bet) : null), [state.bet])
  const now = useNow(bet !== null)
  // Whether the pointer is over it. It stays grown a moment after the pointer leaves, so a pass across the edge does not flicker.
  const [pointer, setPointer] = useState(() => !isDesktop && location.hash.includes('open'))
  const [thought, setThought] = useState('')
  const box = useRef<HTMLElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const leaving = useRef(0)
  const press = useRef<{ x: number; y: number } | null>(null)
  // The corner the shell has the pill pinned at, so a drag that Settings is told of is not sent back.
  const pinned = useRef<string | null>(null)
  // How large it is at rest, so growing can start from there and shrinking end there, and the move doing either.
  const rest = useRef<{ width: number; height: number } | null>(null)
  const motion = useRef<Animation | null>(null)
  const shrinking = useRef(false)

  const mode = state.mode === 'clock' && bet === null ? 'off' : state.mode
  const away = mode === 'clock' ? state.away : null
  const open = mode === 'clock' && (pointer || away !== null)

  // Hear the column, and once listening, say so, so it sends what to show.
  useHear<PillState>('pill-state', setState, () => tell({ kind: 'ready' }))

  // A drag has moved it: keep the place on this machine.
  useHear<{ right: number; top: number }>('pill-moved', (corner) => {
    pinned.current = `${corner.right},${corner.top}`
    updateSettings({ pillPlace: corner })
  })

  // Pin it where it was left, or where it opens, and again when Settings puts it back.
  const place = settings.pillPlace
  useEffect(() => {
    const key = place ? `${place.right},${place.top}` : ''
    if (key === pinned.current) return
    pinned.current = key
    void shell('pill_corner', { corner: place })
  }, [place])

  // The window is exactly the size of what is drawn: the shell sizes it, pinned at its top right, and shows it.
  useLayoutEffect(() => {
    if (mode === 'off') {
      void shell('pill_hide')
      return
    }
    const element = box.current
    if (!element) return
    const fit = () => {
      const rect = element.getBoundingClientRect()
      const ratio = window.devicePixelRatio || 1
      void shell('pill_show', { width: Math.ceil(rect.width * ratio), height: Math.ceil(rect.height * ratio) })
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(element)
    return () => observer.disconnect()
  }, [mode])

  // The box that parks a thought takes the keyboard while it is open, and gives it back after.
  useEffect(() => {
    if (mode !== 'park') return
    setThought('')
    void shell('pill_take_keys').then(() => field.current?.focus())
    return () => void shell('pill_give_keys')
  }, [mode])

  useEffect(() => () => clearTimeout(leaving.current), [])

  // At rest, note its size. Grown, it was just at rest: it grows from that size to its own, from its top right corner.
  // The window is see-through, so the part of it the clip hides is not seen while the window catches up.
  useLayoutEffect(() => {
    const element = box.current
    if (!element || mode !== 'clock') return
    if (!open) {
      motion.current?.cancel()
      motion.current = null
      shrinking.current = false
      const rect = element.getBoundingClientRect()
      rest.current = { width: rect.width, height: rect.height }
      return
    }
    if (stillness() || !rest.current) return
    motion.current?.cancel()
    const full = element.getBoundingClientRect()
    const grow = element.animate([{ clipPath: clipTo(full, rest.current) }, { clipPath: clipTo(full, null) }], { duration: GROW_MS, easing: EASE_OUT })
    grow.onfinish = () => grow.cancel()
    motion.current = grow
  }, [open, mode])

  // Hidden, it is under no pointer: when it shows again, it shows at rest.
  useEffect(() => {
    if (mode === 'off') setPointer(false)
  }, [mode])

  const enter = () => {
    clearTimeout(leaving.current)
    // Back under the pointer while it shrinks: it grows again from where it has got to.
    const shrink = motion.current
    if (shrinking.current && shrink) {
      shrinking.current = false
      shrink.onfinish = () => shrink.cancel()
      shrink.reverse()
    }
    setPointer(true)
  }
  const shrinkBack = () => {
    const element = box.current
    // While it asks about time away it stays grown, so there is nothing to shrink.
    if (!element || !rest.current || away !== null || stillness()) return setPointer(false)
    motion.current?.cancel()
    const full = element.getBoundingClientRect()
    const shrink = element.animate([{ clipPath: clipTo(full, null) }, { clipPath: clipTo(full, rest.current) }], { duration: SHRINK_MS, easing: EASE_OUT, fill: 'forwards' })
    shrinking.current = true
    shrink.onfinish = () => setPointer(false)
    motion.current = shrink
  }
  const leave = () => {
    clearTimeout(leaving.current)
    leaving.current = window.setTimeout(shrinkBack, 250)
  }

  // A press that does not move is a click, which brings the column back. One that moves drags the pill.
  const down = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || (event.target instanceof Element && event.target.closest('button, input'))) return
    press.current = { x: event.screenX, y: event.screenY }
  }
  const move = (event: PointerEvent<HTMLElement>) => {
    const start = press.current
    if (!start || (event.buttons & 1) === 0) return
    if (Math.abs(event.screenX - start.x) + Math.abs(event.screenY - start.y) < 4) return
    press.current = null
    if (isDesktop) void getCurrentWindow().startDragging()
  }
  const up = () => {
    if (press.current) tell({ kind: 'open' })
    press.current = null
  }

  if (mode === 'park') {
    const park = (event: FormEvent) => {
      event.preventDefault()
      if (thought.trim() !== '') tell({ kind: 'park', text: thought.trim() })
    }
    return (
      <form ref={(element) => void (box.current = element)} className="pill pill-park" onSubmit={park}>
        <label htmlFor="thought">Park a thought</label>
        <input
          id="thought"
          ref={field}
          autoComplete="off"
          spellCheck={false}
          placeholder="It waits in the pool"
          value={thought}
          onChange={(event) => setThought(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return
            event.preventDefault()
            tell({ kind: 'park-cancel' })
          }}
        />
      </form>
    )
  }

  if (mode === 'off' || bet === null) return null

  const paused = isPaused(bet)
  const overtime = isOvertime(bet, now)
  const agent = isAgentBet(bet)
  const said = [paused ? 'Paused' : '', agent ? (bet.agent ?? 'An agent') : ''].filter((part) => part !== '').join(', ')
  // See-through while it rests, as Settings has it. Solid under the pointer, in overtime and while it asks something. Dimmer while paused.
  const opacity = open || overtime ? 1 : paused ? settings.pillOpacity * 0.7 : settings.pillOpacity

  return (
    <div
      ref={(element) => void (box.current = element)}
      className="pill"
      data-state={paused ? 'paused' : overtime ? 'overtime' : 'running'}
      data-open={open || undefined}
      style={{ opacity }}
      onPointerEnter={enter}
      onPointerLeave={leave}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
    >
      <div className="pill-top">
        <Clock bet={bet} now={now} className="pill-clock" />
        {open ? <span className="pill-text">{plainInline(bet.text)}</span> : said !== '' && <span className="pill-said">{said}</span>}
      </div>
      <TimeLine bet={bet} now={now} />
      {/* Grown, a pause shows in the clock and on Resume, so the buttons stay where they were. An agent is still named. */}
      {open && agent && <p className="pill-said">{bet.agent ?? 'An agent'}</p>}
      {away && <p className="pill-ask">{awayQuestion(away)}</p>}
      {open && (
        <div className="pill-actions">
          {away ? (
            <>
              <button type="button" className="btn" onClick={() => tell({ kind: 'count' })}>
                Count it
              </button>
              <button type="button" className="btn" onClick={() => tell({ kind: 'keep' })}>
                Keep the time
              </button>
            </>
          ) : (
            <>
              {!agent && <IconButton icon={paused ? 'resume' : 'pause'} label={paused ? 'Resume' : 'Pause'} onClick={() => tell({ kind: 'pause' })} />}
              <IconButton icon="done" label="Done" onClick={() => tell({ kind: 'done' })} />
              <IconButton icon="giveUp" label="Give up" onClick={() => tell({ kind: 'giveup' })} />
            </>
          )}
        </div>
      )}
    </div>
  )
}
