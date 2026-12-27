import { useImperativeHandle, useMemo, useRef, useState, type KeyboardEvent, type Ref } from 'react'
import { flushSync } from 'react-dom'
import { type BetSuggestion, poolItemMatching, suggestBets, suggestFromPool } from '../core/bet-suggestions.ts'
import { formatShort, readTrailingTime } from '../core/durations.ts'
import type { PoolItem } from '../core/pool-item.ts'
import { finishedBets, poolLines, projectsIn } from '../vault/store.ts'
import { BusyButton } from '../lammy-kit/BusyButton.tsx'
import { startBetNow, useUi } from './doing.ts'
import { EstimateField, EstimateRun, ProjectField, readEstimate } from './fields.tsx'
import { Inline } from './text.tsx'

export interface ComposerHandle {
  /** Put the caret in the first field, ready for a new bet. */
  focus: () => void
}

/** "bet 45m, took 1h 5m, 3 times": what happened the last time these words were bet on. */
function lastTime(history: BetSuggestion): string {
  const parts = [`bet ${formatShort(history.lastAllocated)}`]
  if (history.lastActual !== null) parts.push(`took ${formatShort(history.lastActual)}`)
  parts.push(history.times === 1 ? 'once' : `${history.times} times`)
  return parts.join(', ')
}

interface Suggestion {
  key: string
  text: string
  about: string
  from?: PoolItem
  history: BetSuggestion | null
}

/**
 * "I bet I could ⟨text⟩ in ⟨estimate⟩". It starts as one line, and shows
 * the estimate once there are words, and the project and Start once there
 * is an estimate. A sentence that ends in a time, "in 15 mins", fills the
 * estimate in by itself, and Esc gives those words back. While typing, lines from the pool are suggested, and past
 * bets on request, each with what it took last time. Tab goes from field to
 * field, and Enter starts the bet from any of them.
 */
export function Composer({ ref }: { ref?: Ref<ComposerHandle> }) {
  const ui = useUi()
  const { store, vault } = ui
  const [text, setText] = useState('')
  const [estimate, setEstimate] = useState('')
  const [projectId, setProjectId] = useState<string | null>(null)
  // The pool line the words came from, when one was picked. Betting uses it up.
  const [from, setFrom] = useState<PoolItem | null>(null)
  const [source, setSource] = useState<'pool' | 'history'>('pool')
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState(-1)
  const [problem, setProblem] = useState<string | null>(null)
  // A time Esc gave back to the words. It is not read again until the sentence says another one.
  const [dismissed, setDismissed] = useState<number | null>(null)
  // Whether the project and Start have shown for these words. They stay, so nothing jumps while typing.
  const [stayed, setStayed] = useState(false)
  const textRef = useRef<HTMLInputElement>(null)
  const estimateRef = useRef<HTMLInputElement>(null)
  const starting = useRef(false)

  useImperativeHandle(ref, () => ({ focus: () => textRef.current?.focus() }))

  const projects = useMemo(() => projectsIn(vault, 'live'), [vault])
  const max = vault.settings.maxBet
  const found = readTrailingTime(text)
  // The time the words are giving the estimate, and the words without it.
  const timed = found && found.time !== dismissed ? found : null
  const words = timed ? timed.words : text
  const shown = timed ? formatShort(timed.time) : estimate
  const read = readEstimate(shown, max)
  const hasText = text.trim() !== ''
  const showEstimate = hasText || shown !== ''
  const showRest = showEstimate && (read.length !== null || projectId !== null || (stayed && hasText))
  if (stayed !== (hasText && showRest)) setStayed(hasText && showRest)

  const suggestions = useMemo<Suggestion[]>(() => {
    if (!open) return []
    if (source === 'history') return suggestBets(words, finishedBets(vault)).map((history) => ({ key: `h-${history.text}`, text: history.text, about: lastTime(history), history }))
    return suggestFromPool(words, poolLines(vault), finishedBets(vault)).map((found) => ({
      key: `p-${found.item.id}`,
      text: found.text,
      about: found.history ? `From the pool, ${lastTime(found.history)}` : 'From the pool',
      from: found.item,
      history: found.history,
    }))
  }, [open, source, words, vault])
  const at = picked >= 0 && picked < suggestions.length ? picked : -1

  /** Put the time back among the words, and empty the estimate. */
  const giveBack = () => {
    if (!timed) return
    setDismissed(timed.time)
    // The words changed back, which would bring up suggestions and put them in the way of the next Esc.
    setOpen(false)
    setPicked(-1)
  }

  /** The estimate field or a quick pick has the last word, so the time leaves the sentence. */
  const setByHand = (value: string) => {
    if (timed) {
      setText(timed.words)
      setDismissed(readTrailingTime(timed.words)?.time ?? null)
    }
    setEstimate(value)
  }

  const take = (suggestion: Suggestion) => {
    const own = readTrailingTime(suggestion.text)
    // A time already typed stays, and then one in a pool line is left out.
    const typed = timed !== null || estimate.trim() !== ''
    const base = suggestion.from && own && typed ? own.words : suggestion.text
    // Every field shows at once, so the estimate can take the caret and the next key lands in it.
    flushSync(() => {
      setText(timed ? `${base} ${timed.phrase}` : base)
      // A past bet keeps its words as they were saved, so no time is read from them.
      setDismissed(!timed && !suggestion.from && own ? own.time : null)
      setFrom(suggestion.from ?? null)
      setOpen(false)
      setPicked(-1)
    })
    if (suggestion.history && !typed && !(suggestion.from && own)) setEstimate(formatShort(Math.min(suggestion.history.lastAllocated, max)))
    if (suggestion.from?.projectId !== undefined && projects.some((project) => project.id === suggestion.from!.projectId)) setProjectId(suggestion.from.projectId)
    estimateRef.current?.focus()
  }

  const canStart = hasText && read.length !== null
  const start = async () => {
    // Enter and the button can both ask at once. One bet is started.
    if (!canStart || read.length === null || starting.current) return
    starting.current = true
    setProblem(null)
    try {
      // A pool line typed out in full is used up just as one that was picked, with its time or without.
      const line = from ?? poolItemMatching(text, poolLines(vault)) ?? poolItemMatching(words, poolLines(vault))
      const bet = await startBetNow(store, { text: words, allocated: read.length, projectId: projectId ?? undefined, from: line ?? undefined })
      setText('')
      setEstimate('')
      setFrom(null)
      setDismissed(null)
      setOpen(false)
      ui.started(bet)
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : String(failure))
    } finally {
      starting.current = false
    }
  }

  const onTextKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && suggestions.length > 0) {
      event.preventDefault()
      const count = suggestions.length
      setPicked(event.key === 'ArrowDown' ? (at + 1) % count : at <= 0 ? count - 1 : at - 1)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (at >= 0) take(suggestions[at])
      else if (canStart) void start()
      else if (hasText) estimateRef.current?.focus()
    } else if (event.key === 'Escape') {
      if (open && (suggestions.length > 0 || source === 'history')) {
        // The first Esc puts the suggestions away. The next one leaves the field.
        event.preventDefault()
        event.stopPropagation()
        setOpen(false)
        setPicked(-1)
      }
    } else if (event.key.toLowerCase() === 'h' && event.ctrlKey && !event.altKey && !event.shiftKey) {
      // Past bets, on request.
      event.preventDefault()
      setSource((now) => (now === 'history' && open ? 'pool' : 'history'))
      setOpen(true)
      setPicked(-1)
    }
  }

  return (
    <form
      className="composer"
      aria-label="New bet"
      onSubmit={(event) => {
        event.preventDefault()
        void start()
      }}
      onKeyDown={(event) => {
        // Esc that no field had a use for takes the time back before it leaves the field.
        if (event.key !== 'Escape' || event.defaultPrevented || !timed) return
        event.preventDefault()
        event.stopPropagation()
        giveBack()
      }}
    >
      <div className="composer-text">
        <input
          ref={textRef}
          className="composer-input"
          name="bet"
          aria-label="I bet I could"
          autoComplete="off"
          placeholder="I bet I could…"
          value={text}
          onChange={(event) => {
            const value = event.target.value
            const next = readTrailingTime(value)
            setText(value)
            if (!next) setDismissed(null)
            else if (next.time !== dismissed) {
              // A time newly typed replaces whatever the estimate held.
              setDismissed(null)
              setEstimate('')
            }
            setFrom(null)
            setSource('pool')
            setOpen(true)
            setPicked(-1)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onTextKey}
        />
        <button
          type="button"
          className="btn btn-quiet"
          tabIndex={-1}
          title="Past bets (Ctrl+H)"
          aria-pressed={open && source === 'history'}
          // The field keeps the focus, so the list stays open.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            setSource((now) => (now === 'history' && open ? 'pool' : 'history'))
            setOpen(true)
            textRef.current?.focus()
          }}
        >
          History
        </button>
      </div>

      {open && (suggestions.length > 0 || source === 'history') && (
        <ul className="picks" role="listbox" aria-label={source === 'history' ? 'Past bets' : 'From the pool'}>
          {suggestions.map((suggestion, index) => (
            <li key={suggestion.key} role="option" aria-selected={index === at} onMouseDown={(event) => event.preventDefault()} onMouseMove={() => setPicked(index)} onClick={() => take(suggestion)}>
              <span className="pick-text">
                <Inline text={suggestion.text} />
              </span>
              <span className="soft num">{suggestion.about}</span>
            </li>
          ))}
          {suggestions.length === 0 && <li className="soft">{finishedBets(vault).length === 0 ? 'No bet has finished yet.' : 'No past bet matches.'}</li>}
        </ul>
      )}

      {showEstimate && (
        <EstimateField
          ref={estimateRef}
          value={shown}
          onChange={setByHand}
          max={max}
          quickPicks
          note={
            timed && (
              // Esc does the same from the keyboard, so Tab goes past it.
              <button type="button" className="time-note" tabIndex={-1} title="Keep these words in the name (Esc)" onMouseDown={(event) => event.preventDefault()} onClick={giveBack}>
                from your words
              </button>
            )
          }
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              void start()
            }
          }}
        />
      )}

      {showRest && (
        <div className="composer-rest">
          <ProjectField projects={projects} value={projectId} onChange={setProjectId} onEnter={() => void start()} />
          <BusyButton type="submit" variant="primary" disabled={!canStart} onClick={() => {}}>
            Start
          </BusyButton>
        </div>
      )}
      {showRest && <EstimateRun projectId={projectId} />}

      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
    </form>
  )
}
