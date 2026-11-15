import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { type Bet, isActive, isOvertime, isPaused, remaining } from '../core/bet.ts'
import { formatRemaining } from '../core/durations.ts'
import { plainInline } from '../core/notes-outline.ts'
import { liveBets, type VaultStore } from '../vault/store.ts'
import { BetsPage } from './BetsPage.tsx'
import type { ComposerHandle } from './Composer.tsx'
import { finishNow, giveUpNow, saveNow, TABS, type TabId, type Ui, UiContext } from './doing.ts'
import { ConfirmEnd } from './EndBet.tsx'
import { FocusPage } from './FocusPage.tsx'
import { isTyping } from './keys.ts'
import { ParkThought } from './ParkThought.tsx'
import { ResultSheet } from './ResultSheet.tsx'
import { useNow, useVault } from './session.ts'
import { WindowBar, Wordmark } from './WindowBar.tsx'

/** A panel open over the window. There is one at a time. */
type Over = { kind: 'end'; id: string; done: boolean } | { kind: 'result'; id: string } | { kind: 'park' } | null

const FOCUS_KEY = 'ibeticould.focus'

function rememberedFocus(): string | null {
  try {
    return localStorage.getItem(FOCUS_KEY)
  } catch {
    return null
  }
}

/**
 * The window with a vault open: the bar it is dragged by, the row of tabs,
 * the one page that scrolls, and the status bar. Focus mode takes the tabs'
 * and the status bar's place with one bet.
 */
export function Frame({ store }: { store: VaultStore }) {
  const vault = useVault(store)
  const [tab, setTab] = useState<TabId>('bets')
  // The bet in focus mode, and whether the caret goes straight into its scratchpad. It is kept between runs.
  const [focus, setFocus] = useState<{ id: string; write: boolean } | null>(() => {
    const id = rememberedFocus()
    return id ? { id, write: false } : null
  })
  const [over, setOver] = useState<Over>(null)
  const [said, setSaid] = useState<string | null>(null)
  const composer = useRef<ComposerHandle>(null)
  const live = liveBets(vault)
  const now = useNow(live.length > 0)
  // The bet whose clock the status bar carries: the first one that is running, or else the first that is paused.
  const running = live.find((bet) => !isPaused(bet)) ?? live[0]
  const focused = focus ? vault.bets.get(focus.id) : undefined
  const inFocus = focused !== undefined && isActive(focused)

  useEffect(() => {
    try {
      if (inFocus && focus) localStorage.setItem(FOCUS_KEY, focus.id)
      else localStorage.removeItem(FOCUS_KEY)
    } catch {
      // Without storage, focus mode is not kept between runs.
    }
  }, [inFocus, focus])

  useEffect(() => {
    if (said === null) return
    const timer = setTimeout(() => setSaid(null), 4000)
    return () => clearTimeout(timer)
  }, [said])

  const ui = useMemo<Ui>(
    () => ({
      store,
      vault,
      now,
      goTo: (next) => {
        setFocus(null)
        setTab(next)
      },
      compose: () => {
        // The composer is drawn at once, so the next key typed lands in it and not on the page.
        flushSync(() => {
          setFocus(null)
          setTab('bets')
        })
        composer.current?.focus()
      },
      focusOn: (id, write = false) => setFocus({ id, write }),
      leaveFocus: () => {
        void saveNow()
        setFocus(null)
      },
      askEnd: (id, done) => setOver({ kind: 'end', id, done }),
      showResult: (id) => setOver({ kind: 'result', id }),
      park: () => setOver({ kind: 'park' }),
      started: (bet: Bet) => {
        if (vault.settings.focusOnStart && bet.id !== undefined) setFocus({ id: bet.id, write: true })
      },
      say: setSaid,
    }),
    [store, vault, now],
  )

  // The keys that work anywhere in the column. A single key acts only while nothing is being typed.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector('dialog[open]')) return
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (isTyping(event.target)) {
        // Esc steps out of a field, back to the screen it is on.
        if (event.key === 'Escape' && event.target instanceof HTMLElement) event.target.blur()
        return
      }
      const key = event.key.toLowerCase()
      if (key === 'p') ui.park()
      else if (inFocus) return
      else if (/^[1-4]$/.test(event.key)) ui.goTo(TABS[Number(event.key) - 1].id)
      else if (key === '/' || key === 'n') ui.compose()
      else if (key === 'f' && running?.id !== undefined) ui.focusOn(running.id)
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ui, inFocus, running])

  const ending = over?.kind === 'end' ? vault.bets.get(over.id) : undefined
  const result = over?.kind === 'result' ? vault.bets.get(over.id) : undefined

  const end = async (bet: Bet, done: boolean) => {
    // What was typed a moment ago goes into the file before the bet ends.
    await saveNow()
    const finished = done ? await finishNow(store, bet.id!) : await giveUpNow(store, bet.id!)
    if (focus?.id === bet.id) setFocus(null)
    setOver(finished ? { kind: 'result', id: bet.id! } : null)
  }

  return (
    <UiContext value={ui}>
      <div className="frame" data-focus={inFocus || undefined}>
        <WindowBar>
          {inFocus ? (
            <>
              <button type="button" className="icon-btn" aria-label="Leave focus mode" title="Leave focus mode (Esc)" onClick={ui.leaveFocus}>
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                  <path d="M6.5 1L2.5 5l4 4" stroke="currentColor" fill="none" />
                </svg>
              </button>
              <span className="titlebar-title">{plainInline(focused.text)}</span>
            </>
          ) : (
            <Wordmark />
          )}
        </WindowBar>

        {inFocus ? (
          <FocusPage key={focused.id} bet={focused} write={focus?.write ?? false} />
        ) : (
          <>
            <nav className="tabs" role="tablist" aria-label="Views">
              {TABS.map((entry) => (
                <button key={entry.id} type="button" role="tab" className="tab" aria-selected={tab === entry.id} onClick={() => ui.goTo(entry.id)}>
                  {entry.label}
                </button>
              ))}
            </nav>

            <div className="page">
              {tab === 'bets' ? (
                <BetsPage composer={composer} />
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
              <span className="status-said" role="status" aria-live="polite">
                {said}
              </span>
              <span className="status-gap" />
              <span className="mark" translate="no">
                10K
              </span>
            </footer>
          </>
        )}
      </div>

      {ending && over?.kind === 'end' && isActive(ending) && <ConfirmEnd bet={ending} done={over.done} now={now} onConfirm={() => end(ending, over.done)} onCancel={() => setOver(null)} />}
      {result && <ResultSheet bet={result} onClose={() => setOver(null)} />}
      {over?.kind === 'park' && <ParkThought onClose={() => setOver(null)} />}
    </UiContext>
  )
}
