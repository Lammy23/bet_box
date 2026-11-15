import { isPaused, remaining } from '../core/bet.ts'
import { formatRemaining, formatShort } from '../core/durations.ts'
import { plainInline } from '../core/notes-outline.ts'
import type { Fault } from '../core/vault-file.ts'
import { finishedOn, liveBets, type VaultState } from '../vault/store.ts'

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

const OUTCOME_WORDS = { won: 'won', overtime: 'done in overtime', gaveUp: 'gave up' } as const

/** The Bets tab: what is live, and what finished today. */
export function BetsPage({ vault, now }: { vault: VaultState; now: Date }) {
  const live = liveBets(vault)
  const today = finishedOn(vault, now)

  return (
    <main className="screen bets" data-arrow-nav>
      <Faults faults={vault.faults} />

      {live.length > 0 && (
        <section className="group" aria-labelledby="live-title">
          <h2 id="live-title">Live</h2>
          <ul className="rows">
            {live.map((bet) => (
              <li key={bet.id} data-row tabIndex={0}>
                <span className="row-text selectable">{plainInline(bet.text)}</span>
                <span className="num">
                  {formatRemaining(remaining(bet, now))}
                  {isPaused(bet) ? ' paused' : ''}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {today.length > 0 && (
        <section className="group" aria-labelledby="today-title">
          <h2 id="today-title">Finished today</h2>
          <ul className="rows">
            {today.map((bet) => (
              <li key={bet.id} data-row tabIndex={0}>
                <span className="row-text selectable">{plainInline(bet.text)}</span>
                <span className="soft num">
                  {formatShort(bet.allocated)}, took {formatShort(bet.actual ?? 0)}
                </span>
                <span>{bet.outcome ? OUTCOME_WORDS[bet.outcome] : ''}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {live.length === 0 && today.length === 0 && vault.faults.length === 0 && <p className="soft">No bet is running, and none has finished today.</p>}
    </main>
  )
}
