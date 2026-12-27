import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react'
import { formatShort, parseDuration } from '../core/durations.ts'
import { describeEstimateRun, estimateRun } from '../core/ledger-stats.ts'
import { matchByName } from '../core/name-match.ts'
import type { Project } from '../core/project.ts'
import { type Duration, MINUTE } from '../core/time.ts'
import { useUi } from './doing.ts'

/**
 * How the chosen project's estimates run, in soft ink under the estimate:
 * "In Capstone, bets take about 1.4× the estimate." It says nothing until
 * the project has five finished bets of your own, nor when they run close.
 */
export function EstimateRun({ projectId }: { projectId: string | null | undefined }) {
  const { vault } = useUi()
  const project = projectId ? vault.projects.get(projectId) : undefined
  const ratio = useMemo(() => (project?.id === undefined ? null : estimateRun(vault.bets.values(), project.id, vault.settings.ledgerWindow)), [project?.id, vault.bets, vault.settings.ledgerWindow])
  if (!project || ratio === null) return null
  return <p className="soft estimate-run">{describeEstimateRun(project.name, ratio)}</p>
}

/** What an estimate typed into a field comes to: a length, or why it is not one yet. */
export function readEstimate(text: string, max: Duration): { length: Duration | null; error: string | null } {
  if (text.trim() === '') return { length: null, error: null }
  const length = parseDuration(text)
  if (length === null) return { length: null, error: 'Try 45m, 1h 30m or 25.' }
  if (length > max) return { length: null, error: `Your longest bet is ${formatShort(max)}. Split it, or make it a project.` }
  return { length, error: null }
}

const QUICK_PICKS = [5, 15, 25, 45].map((minutes) => minutes * MINUTE)

/** One field for an estimate ("45m", "1h 30m", "25"), with a few to pick with the mouse. */
export function EstimateField({
  value,
  onChange,
  max,
  quickPicks = false,
  autoFocus = false,
  onKeyDown,
  note,
  ref,
}: {
  value: string
  onChange: (text: string) => void
  max: Duration
  quickPicks?: boolean
  /** Whether the panel this is in puts the caret here when it opens. */
  autoFocus?: boolean
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void
  /** Said beside the field's name, such as where its value came from. */
  note?: ReactNode
  ref?: Ref<HTMLInputElement>
}) {
  const id = useId()
  const { error } = readEstimate(value, max)
  return (
    <div className="field estimate-field">
      <span>
        <label htmlFor={id}>In how long</label>
        {note}
      </span>
      <div className="field-row">
        <input
          ref={ref}
          id={id}
          name="estimate"
          autoComplete="off"
          spellCheck={false}
          placeholder="45m"
          data-autofocus={autoFocus || undefined}
          value={value}
          aria-invalid={error !== null}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
        />
        {quickPicks &&
          QUICK_PICKS.filter((pick) => pick <= max).map((pick) => (
            // For the mouse. Tab goes past them, straight to the next field.
            <button key={pick} type="button" className="btn btn-quiet" tabIndex={-1} onClick={() => onChange(formatShort(pick))}>
              {formatShort(pick)}
            </button>
          ))}
      </div>
      {error && (
        <p className="problem" id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

/**
 * The project a bet belongs to, picked by typing a few letters of its name.
 * The best match shows in grey after the caret. Tab or Enter takes it, Up
 * and Down pick another, and Esc puts back the project there was. Emptied,
 * the bet belongs to none.
 */
export function ProjectField({
  projects,
  value,
  onChange,
  onEnter,
  ref,
}: {
  projects: readonly Project[]
  value: string | null
  onChange: (projectId: string | null) => void
  /** Enter with nothing left to take: the form's own Enter. */
  onEnter?: () => void
  ref?: Ref<HTMLInputElement>
}) {
  const id = useId()
  const chosen = projects.find((project) => project.id === value) ?? null
  // What is being typed, while it is. Null when the field shows the chosen project.
  const [typed, setTyped] = useState<string | null>(null)
  const [picked, setPicked] = useState(0)
  const mirror = useRef<HTMLSpanElement>(null)
  const matches = useMemo(() => (typed === null ? [] : matchByName(typed, projects, (project) => project.name)), [typed, projects])
  const at = Math.min(picked, Math.max(0, matches.length - 1))
  const best = typed !== null && typed.trim() !== '' ? matches[at] : undefined

  const take = (project: Project | null) => {
    onChange(project?.id ?? null)
    setTyped(null)
    setPicked(0)
  }
  // What shows in grey: the rest of the name where what is typed starts it, or else the whole name after a gap.
  const ghost = best === undefined || typed === null ? '' : best.name.toLowerCase().startsWith(typed.toLowerCase()) ? best.name.slice(typed.length) : `  ${best.name}`

  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (typed === null) {
      if (event.key === 'Enter') {
        // The key is used up here, so it cannot also land in whatever has the focus next.
        event.preventDefault()
        onEnter?.()
      }
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (matches.length === 0) return
      event.preventDefault()
      setPicked((at + (event.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length)
    } else if (event.key === 'Tab' && !event.shiftKey && best) {
      // Tab takes the match and stays, so the next Tab moves on with the project in place.
      event.preventDefault()
      take(best)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (typed.trim() === '') take(null)
      else if (best) take(best)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setTyped(null)
      setPicked(0)
    }
  }

  return (
    <div className="field project-field">
      <span>
        <label htmlFor={id}>Project</label>
      </span>
      <div className="ghosted">
        <input
          ref={ref}
          id={id}
          name="project"
          role="combobox"
          aria-expanded={typed !== null && matches.length > 0}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          placeholder="None, or type to pick one"
          value={typed ?? chosen?.name ?? ''}
          data-escape-draft={typed !== null || undefined}
          onChange={(event) => {
            setTyped(event.target.value)
            setPicked(0)
          }}
          onFocus={(event) => event.target.select()}
          onBlur={() => {
            // Leaving with the field emptied means no project. Leaving part way through a name puts back the one there was.
            if (typed !== null && typed.trim() === '') take(null)
            else setTyped(null)
          }}
          onKeyDown={onKey}
        />
        {ghost !== '' && (
          <span className="ghost-line" aria-hidden="true">
            <span className="ghost-typed" ref={mirror}>
              {typed}
            </span>
            <span className="n-ghost">{ghost}</span>
            <kbd>Tab</kbd>
          </span>
        )}
      </div>
      {typed !== null && matches.length > 0 && (
        <ul className="picks" id={`${id}-list`} role="listbox" aria-label="Projects">
          {matches.map((project, index) => (
            <li
              key={project.id}
              role="option"
              aria-selected={index === at && typed.trim() !== ''}
              // The field must not lose the focus to the list before the click lands.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => take(project)}
            >
              {project.name}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
