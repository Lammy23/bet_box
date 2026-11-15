import type { Ref } from 'react'
import type { Bet } from '../core/bet.ts'
import { formatShort } from '../core/durations.ts'
import type { Fault } from '../core/vault-file.ts'
import { finishedOn, liveBets } from '../vault/store.ts'
import { BetCard } from './BetCard.tsx'
import { Composer, type ComposerHandle } from './Composer.tsx'
import { useUi } from './doing.ts'
import { Inline } from './text.tsx'

/** Each file the program could not use, with what is wrong and where. The rest of the vault is loaded. */
export function Faults({ faults }: { faults: readonly Fault[] }) {
  if (faults.length === 0) return null
  return (
    <section className="faults" aria-labelledby="faults-title">
      <h2 id="faults-title">{faults.length === 1 ? 'One file could not be read' : `${faults.length} files could not be read`}</h2>
      <ul className="selectable">
        {faults.map((fault) => (
          <li key={fault.path}>
            <b className="path">
              {fault.path}
              {fault.line === undefined ? '' : `, line ${fault.line}`}
            </b>
            <span>{fault.message}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** How a finished bet is named in a row, in lower case. */
export const OUTCOME_SHORT = { won: 'won', overtime: 'overtime', gaveUp: 'gave up' } as const

/** A finished bet on one line: what it was, the estimate against what it took, and how it ended. */
export function FinishedRow({ bet, onOpen }: { bet: Bet; onOpen?: (bet: Bet) => void }) {
  return (
    <li
      className="finished"
      data-row
      tabIndex={0}
      data-outcome={bet.outcome}
      onClick={() => onOpen?.(bet)}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' && onOpen) {
          event.preventDefault()
          onOpen(bet)
        } else if (event.key === 'Escape') event.currentTarget.blur()
      }}
    >
      <span className="finished-text selectable">
        <Inline text={bet.text} />
      </span>
      <span className="soft num">
        {formatShort(bet.allocated)}, {bet.outcome === 'gaveUp' ? 'stopped at' : 'took'} {formatShort(bet.actual ?? 0)}
      </span>
      <span className="finished-outcome">{bet.outcome ? OUTCOME_SHORT[bet.outcome] : ''}</span>
    </li>
  )
}

/** The Bets tab: the composer, the bets that are live, and what finished today. */
export function BetsPage({ composer, onOpenFinished }: { composer?: Ref<ComposerHandle>; onOpenFinished?: (bet: Bet) => void }) {
  const { vault, now } = useUi()
  const live = liveBets(vault)
  const today = finishedOn(vault, now)

  return (
    <main className="screen bets" data-arrow-nav>
      <Faults faults={vault.faults} />
      <Composer ref={composer} />

      {live.length > 0 && (
        <ul className="cards" aria-label="Live bets">
          {live.map((bet) => (
            <BetCard key={bet.id} bet={bet} />
          ))}
        </ul>
      )}

      {today.length > 0 && (
        <section className="group" aria-labelledby="today-title">
          <h2 id="today-title">Finished today</h2>
          <ul className="rows">
            {today.map((bet) => (
              <FinishedRow key={bet.id} bet={bet} onOpen={onOpenFinished} />
            ))}
          </ul>
        </section>
      )}

      {live.length === 0 && today.length === 0 && <p className="soft">No bet is running. Say what you could do, and in how long.</p>}
    </main>
  )
}
