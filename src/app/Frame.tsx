import { useState } from 'react'
import { isOvertime, isPaused, remaining } from '../core/bet.ts'
import { formatRemaining } from '../core/durations.ts'
import { plainInline } from '../core/notes-outline.ts'
import { liveBets, type VaultStore } from '../vault/store.ts'
import { BetsPage } from './BetsPage.tsx'
import { useNow, useVault } from './session.ts'
import { WindowBar, Wordmark } from './WindowBar.tsx'

/** The four views, in the order of their tabs and of the keys 1 to 4. */
export const TABS = [
  { id: 'bets', label: 'Bets' },
  { id: 'projects', label: 'Projects' },
  { id: 'pool', label: 'Pool' },
  { id: 'ledger', label: 'Ledger' },
] as const
export type TabId = (typeof TABS)[number]['id']

/**
 * The window with a vault open: the bar it is dragged by, the row of tabs,
 * the one page that scrolls, and the status bar.
 */
export function Frame({ store }: { store: VaultStore }) {
  const vault = useVault(store)
  const [tab, setTab] = useState<TabId>('bets')
  const live = liveBets(vault)
  const now = useNow(live.length > 0)
  // The bet whose clock the status bar carries: the first one that is running, or else the first that is paused.
  const running = live.find((bet) => !isPaused(bet)) ?? live[0]

  return (
    <div className="frame">
      <WindowBar>
        <Wordmark />
      </WindowBar>

      <nav className="tabs" role="tablist" aria-label="Views">
        {TABS.map((entry) => (
          <button key={entry.id} type="button" role="tab" className="tab" aria-selected={tab === entry.id} onClick={() => setTab(entry.id)}>
            {entry.label}
          </button>
        ))}
      </nav>

      <div className="page">
        {tab === 'bets' ? (
          <BetsPage vault={vault} now={now} />
        ) : (
          <main className="screen" data-arrow-nav>
            <p className="soft">{TABS.find((entry) => entry.id === tab)!.label} is not built yet.</p>
          </main>
        )}
      </div>

      <footer className="status">
        <span className="status-name" title={vault.path ?? undefined}>
          {vault.name}
        </span>
        {running && tab !== 'bets' && (
          <span className="status-clock num" data-overtime={isOvertime(running, now) || undefined} data-paused={isPaused(running) || undefined} title={plainInline(running.text)}>
            {formatRemaining(remaining(running, now))}
            {isPaused(running) ? ' paused' : ''}
          </span>
        )}
        <span className="status-gap" />
        <span className="mark" translate="no">
          10K
        </span>
      </footer>
    </div>
  )
}
