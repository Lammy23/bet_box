import { useMemo, useState, type KeyboardEvent } from 'react'
import type { Bet } from '../core/bet.ts'
import { formatShort } from '../core/durations.ts'
import { countOutcome, dayLabel, groupKey, groupLabel, groupLedger, type LedgerGroup, worked } from '../core/ledger-groups.ts'
import { type LedgerStats, ledgerNumbers } from '../core/ledger-stats.ts'
import { finishedBets } from '../vault/store.ts'
import { betFacts } from './BetDetails.tsx'
import { OUTCOME_SHORT } from './BetsPage.tsx'
import { useUi } from './doing.ts'
import { isTyping } from './keys.ts'
import { Inline } from './text.tsx'
import { KIND_WORDS } from './TicketForm.tsx'

/** "Today", "Yesterday", then "Wed 17 Sep", with the year when it is not this one. */
export function dayTitle(day: Date, now: Date): string {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const days = Math.round((today.getTime() - day.getTime()) / 86_400_000)
  if (days === 0) return 'Today'
  if (days === 1) return 'Yesterday'
  return dayLabel(day, now)
}

/** How estimates run against what happened, in a sentence. */
function forecast(stats: LedgerStats): string {
  if (stats.medianRatio === null) return 'Finish a bet to see how your estimates run.'
  if (Math.abs(stats.medianRatio - 1) < 0.05) return 'Your estimates are spot on.'
  const percent = Math.round(Math.abs(stats.medianRatio - 1) * 100)
  const overrun = stats.medianOverrun === null ? '' : ` A usual overrun is ${formatShort(stats.medianOverrun)}.`
  return `Work runs about ${percent}% ${stats.medianRatio > 1 ? 'longer' : 'shorter'} than you bet.${overrun}`
}

/** One small mark for each bet in a group, in the colour of how it ended. */
function Strip({ group }: { group: LedgerGroup }) {
  return (
    <span className="strip" aria-hidden="true">
      {[...group.bets].reverse().map((bet) => (
        <span key={bet.id} data-outcome={bet.outcome} />
      ))}
    </span>
  )
}

/** The rolling numbers: the last so many finished bets, and never a lifetime total. */
function Numbers({ stats, whose }: { stats: LedgerStats; whose?: string }) {
  return (
    <section className="numbers" aria-label={whose ?? 'Your last bets'}>
      <h2>
        {whose ? `${whose}: ` : ''}
        {stats.counted === 0 ? `Last ${stats.window} bets` : `Last ${stats.counted} of ${stats.window} bets`}
      </h2>
      <dl className="num">
        <div data-outcome="won">
          <dd>{stats.won}</dd>
          <dt>won</dt>
        </div>
        <div data-outcome="overtime">
          <dd>{stats.overtime}</dd>
          <dt>in overtime</dt>
        </div>
        <div data-outcome="gaveUp">
          <dd>{stats.gaveUp}</dd>
          <dt>gave up</dt>
        </div>
      </dl>
      <p className="soft">{forecast(stats)}</p>
    </section>
  )
}

/**
 * The ledger: every finished bet, newest first, under the rolling numbers.
 * The last seven days are listed in full, by day. Older weeks, and after
 * twelve weeks whole months, fold into one line each and open with Enter.
 *
 * On a bet, Enter opens it and B bets on the same words again.
 */
export function LedgerPage() {
  const ui = useUi()
  const { vault, now } = ui
  const finished = useMemo(() => finishedBets(vault), [vault])
  const numbers = useMemo(() => ledgerNumbers(finished, vault.settings.ledgerWindow), [finished, vault.settings.ledgerWindow])
  const groups = useMemo(() => groupLedger(finished, now), [finished, now.getFullYear(), now.getMonth(), now.getDate()])
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const toggle = (key: string) =>
    setOpen((was) => {
      const next = new Set(was)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  const again = (bet: Bet) => ui.startFrom(bet.outcome === 'gaveUp' ? { kind: 'retry', bet } : { kind: 'again', bet })

  const row = (bet: Bet) => {
    const project = bet.projectId === undefined ? undefined : vault.projects.get(bet.projectId)
    const onKey = (event: KeyboardEvent<HTMLLIElement>) => {
      if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return
      const key = event.key.toLowerCase()
      if (event.key === 'Enter') ui.openDetails(bet.id!)
      else if (key === 'b') again(bet)
      else if (event.key === 'Escape') event.currentTarget.blur()
      else return
      event.preventDefault()
    }
    return (
      <li key={bet.id} className="finished" data-row tabIndex={0} data-outcome={bet.outcome} onKeyDown={onKey} onClick={() => ui.openDetails(bet.id!)}>
        <span className="finished-text selectable">
          <Inline text={bet.text} />
        </span>
        <span className="soft num">{[bet.ticketKind ? KIND_WORDS[bet.ticketKind] : '', betFacts(bet), project?.name, bet.by === 'agent' ? (bet.agent ?? 'an agent') : ''].filter((part) => part !== undefined && part !== '').join(', ')}</span>
        <span className="finished-outcome">{bet.outcome ? OUTCOME_SHORT[bet.outcome] : ''}</span>
        {bet.artifact && (
          <span className="finished-artifact soft selectable">
            <Inline text={bet.artifact} />
          </span>
        )}
      </li>
    )
  }

  return (
    <main className="screen ledger" data-arrow-nav>
      <Numbers stats={numbers.yours} />
      {numbers.agents.counted > 0 && <Numbers stats={numbers.agents} whose="Agents" />}

      {finished.length === 0 && <p className="soft">Nothing has finished yet. The ledger fills up one bet at a time.</p>}

      {groups.map((group) => {
        const key = groupKey(group)
        if (group.span === 'day') {
          return (
            <section key={key} className="group">
              <h2>
                {dayTitle(group.first, now)} <span className="soft num">{formatShort(worked(group))}</span>
              </h2>
              <ul className="rows">{group.bets.map(row)}</ul>
            </section>
          )
        }
        const isOpen = open.has(key)
        const count = group.bets.length
        return (
          <section key={key} className="group">
            <button type="button" className="fold fold-wide" aria-expanded={isOpen} onClick={() => toggle(key)}>
              <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
                <path d={isOpen ? 'M1 2l3 4 3-4z' : 'M2 1l4 3-4 3z'} fill="currentColor" />
              </svg>
              {groupLabel(group, now)}
              <Strip group={group} />
              <span className="soft num">
                {count === 1 ? '1 bet' : `${count} bets`}, {formatShort(worked(group))}
                <span className="visually-hidden">
                  , {countOutcome(group, 'won')} won, {countOutcome(group, 'overtime')} in overtime, {countOutcome(group, 'gaveUp')} gave up
                </span>
              </span>
            </button>
            {isOpen && <ul className="rows">{group.bets.map(row)}</ul>}
          </section>
        )
      })}
    </main>
  )
}
