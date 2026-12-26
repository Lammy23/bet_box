import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { type Bet, isActive, isAgentBet, isOvertime, isPaused, remaining } from '../core/bet.ts'
import { suggestBets } from '../core/bet-suggestions.ts'
import { formatRemaining } from '../core/durations.ts'
import { plainInline } from '../core/notes-outline.ts'
import { hasNextBet } from '../core/project.ts'
import { Frame as KitFrame } from '../lammy-kit/Frame.tsx'
import { Icon } from '../lammy-kit/icons.tsx'
import { Button } from '../lammy-kit/ui/button.tsx'
import { type GlobalKeyId, globalKeys } from '../settings.ts'
import { isDesktop } from '../vault/index.ts'
import { finishedBets, liveBets, poolLines, projectsIn, type VaultStore } from '../vault/store.ts'
import { answeredAway, awayFor, useAway } from './away.ts'
import { ownRunning, pillBetOf, pillState, useAlarm, useAwayWatch } from './being-there.ts'
import { BetDetails } from './BetDetails.tsx'
import { BetsPage } from './BetsPage.tsx'
import { bringBack, closeColumn, columnHasFocus, columnIsAway, onCloseAsked, onPillAction, type PillAction, type PillState, putAway, quit, showPill, useColumnAway } from './column.ts'
import type { ComposerHandle } from './Composer.tsx'
import { Confirm } from './Confirm.tsx'
import { countAwayNow, finishNow, giveUpNow, type PanelName, parkThought, saveNow, type StartFrom, TABS, type TabId, togglePause, type Ui, UiContext } from './doing.ts'
import { ConfirmEnd } from './EndBet.tsx'
import { FocusPage } from './FocusPage.tsx'
import { Tabs } from './Tabs.tsx'
import { registerGlobalKeys, releaseGlobalKeys } from './global-keys.ts'
import { ImportDialog } from './importing.tsx'
import type { Place } from './key-list.ts'
import { isTyping } from './keys.ts'
import { panelOpen } from './keys.ts'
import { KeysPanel } from './KeysPanel.tsx'
import { LedgerPage } from './LedgerPage.tsx'
import { NotesPage } from './NotesPage.tsx'
import { type Found, Palette } from './Palette.tsx'
import { ParkThought } from './ParkThought.tsx'
import { PoolPage } from './PoolPage.tsx'
import { ProjectsPage } from './ProjectsPage.tsx'
import { ResultSheet } from './ResultSheet.tsx'
import { useNow, useVault } from './session.ts'
import { SettingsPanel, useSettings } from './SettingsPanel.tsx'
import { StartBet } from './StartBet.tsx'
import { openLink } from './text.tsx'
import { downloadPage, useUpdate } from './update.ts'
import { Wordmark } from './WindowBar.tsx'
import { canZoom, resetZoom, zoomBy, zoomKey } from './zoom.ts'

/** A panel open over the window. There is one at a time, apart from the list of keys, which opens over anything. */
type Over = { kind: 'end'; id: string; done: boolean } | { kind: 'result'; id: string } | { kind: 'park' } | { kind: 'start'; from: StartFrom } | { kind: 'details'; id: string } | { kind: 'quit' } | { kind: PanelName } | null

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
 * the one page that scrolls, and the status bar. Focus mode, and a
 * project's notes, take the tabs' and the status bar's place.
 */
export function Frame({ store }: { store: VaultStore }) {
  const vault = useVault(store)
  const settings = useSettings()
  const [tab, setTab] = useState<TabId>('bets')
  // The bet in focus mode, and whether the caret goes straight into its scratchpad. It is kept between runs.
  // `nudge` counts each time the caret is asked into the scratchpad, so it goes there again when focus mode is open already.
  const [focus, setFocus] = useState<{ id: string; write: boolean; nudge: number } | null>(() => {
    const id = rememberedFocus()
    return id ? { id, write: false, nudge: 0 } : null
  })
  const nudges = useRef(0)
  const [notes, setNotes] = useState<{ projectId: string; write: boolean } | null>(null)
  const [over, setOver] = useState<Over>(null)
  const [keys, setKeys] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  // Whether the pill is the box that parks a thought, opened by the key that works from any program.
  const [parking, setParking] = useState(false)
  const composer = useRef<ComposerHandle>(null)
  const live = liveBets(vault)
  const now = useNow(live.length > 0)
  const columnAway = useColumnAway()
  const { newer } = useUpdate()
  // The bet whose clock the status bar carries: the first one that is running, or else the first that is paused.
  const running = live.find((bet) => !isPaused(bet)) ?? live[0]
  const focused = focus ? vault.bets.get(focus.id) : undefined
  const inFocus = focused !== undefined && isActive(focused)
  const noted = !inFocus && notes ? vault.projects.get(notes.projectId) : undefined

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
        void saveNow()
        setFocus(null)
        setNotes(null)
        setTab(next)
      },
      compose: () => {
        void saveNow()
        // The composer is drawn at once, so the next key typed lands in it and not on the page.
        flushSync(() => {
          setFocus(null)
          setNotes(null)
          setTab('bets')
        })
        composer.current?.focus()
      },
      focusOn: (id, write = false) => {
        setNotes(null)
        setFocus({ id, write, nudge: write ? ++nudges.current : 0 })
      },
      leaveFocus: () => {
        void saveNow()
        setFocus(null)
      },
      askEnd: (id, done) => setOver({ kind: 'end', id, done }),
      showResult: (id) => setOver({ kind: 'result', id }),
      park: () => setOver({ kind: 'park' }),
      started: (bet: Bet) => {
        if (vault.settings.focusOnStart && bet.id !== undefined) {
          setNotes(null)
          setFocus({ id: bet.id, write: true, nudge: 0 })
        }
      },
      startFrom: (from) => setOver({ kind: 'start', from }),
      openDetails: (id) => setOver({ kind: 'details', id }),
      openNotes: (projectId, write = false) => {
        void saveNow()
        setFocus(null)
        setNotes({ projectId, write })
      },
      open: (panel) => setOver({ kind: panel }),
      say: setSaid,
    }),
    [store, vault, now],
  )

  // ---- being there while the column is out of sight ----------------------------

  useAlarm(live, vault.settings)
  useAwayWatch(live, vault.settings)

  // Sound off and on, from F2 or the palette. It is the vault's setting, so Settings shows the same switch.
  const toggleSound = () => {
    const on = !vault.settings.alarm
    void store.changeSettings((current) => ({ ...current, alarm: on }))
    setSaid(on ? 'Sound on.' : 'Sound off. Nothing will ring.')
  }

  // What the pill shows: the clock while a bet is live and the column is out of sight (or always, or never, as
  // Settings has it), or the box that parks a thought.
  const pillBet = pillBetOf(live, now)
  const pillAway = useAway(pillBet?.id)
  const pillMode: PillState['mode'] = parking ? 'park' : pillBet && (settings.pill === 'always' || (settings.pill === 'away' && columnAway)) ? 'clock' : 'off'
  const told = pillState(pillMode, pillBet, pillAway)
  const latestPill = useRef(told)
  latestPill.current = told
  const toldKey = JSON.stringify(told)
  useEffect(() => void showPill(latestPill.current), [toldKey])

  // Come back to the column with the keyboard, on a bet's scratchpad or with a question about it.
  const backOn = (betId: string | undefined, then?: (id: string) => void) => {
    void bringBack()
    if (betId === undefined) return
    if (then) then(betId)
    else ui.focusOn(betId, true)
  }

  // What is pressed on the pill. The handler is heard once, and reads the latest of everything through a ref.
  const onPill = useRef<(action: PillAction) => void>(() => {})
  onPill.current = (action) => {
    const id = pillBet?.id
    switch (action.kind) {
      case 'ready':
        return void showPill(latestPill.current)
      case 'open':
        return backOn(id)
      case 'pause':
        if (pillBet && !isAgentBet(pillBet)) void togglePause(store, pillBet)
        return
      case 'done':
        return backOn(id, (betId) => ui.askEnd(betId, true))
      case 'giveup':
        return backOn(id, (betId) => ui.askEnd(betId, false))
      case 'count': {
        const stretch = awayFor(id)
        if (id === undefined || !stretch) return
        answeredAway(id)
        void countAwayNow(store, id, new Date(stretch.since), new Date(stretch.until))
        return
      }
      case 'keep':
        if (id !== undefined) answeredAway(id)
        return
      case 'park':
        setParking(false)
        void parkThought(store, action.text).then(
          () => setSaid('Parked in the pool.'),
          (failure: unknown) => setSaid(failure instanceof Error ? failure.message : String(failure)),
        )
        return
      case 'park-cancel':
        return setParking(false)
    }
  }
  useEffect(() => onPillAction((action) => onPill.current(action)), [])

  // Closing the column while a bet is live puts it away, and the pill and the alarm carry on. With the pill set to
  // never, it is minimised instead. With no bet live, closing quits.
  const liveCount = useRef(live.length)
  liveCount.current = live.length
  useEffect(
    () =>
      onCloseAsked(() => {
        // Asked while the column is away, the close came from the taskbar's menu: that one quits. The bet's clock
        // keeps counting in its file.
        if (liveCount.current === 0 || columnIsAway()) return true
        void putAway()
        return false
      }),
    [],
  )

  // The keys that work from any program. They are registered once, and read the latest of everything through a ref.
  const onGlobal = useRef<(id: GlobalKeyId) => void>(() => {})
  onGlobal.current = (id) => {
    const bet = ownRunning(live)
    if (id === 'pause') {
      if (bet) void togglePause(store, bet)
      return
    }
    if (id === 'done') {
      if (bet) backOn(bet.id, (betId) => ui.askEnd(betId, true))
      else {
        void bringBack()
        setSaid('No bet of yours is live.')
      }
      return
    }
    void columnHasFocus().then((here) => {
      if (id === 'park') {
        if (here && !columnAway) ui.park()
        else setParking(true)
        return
      }
      // The column: shown on the running bet's scratchpad, or put away when it is already in front.
      if (here && !columnAway) void putAway()
      else backOn(bet?.id)
    })
  }
  const chords = JSON.stringify(globalKeys(settings))
  useEffect(() => {
    void registerGlobalKeys((id) => onGlobal.current(id))
  }, [chords])
  useEffect(() => () => void releaseGlobalKeys(), [])

  // Where the keyboard is, for the list of keys to put first.
  const places: Place[] = inFocus ? ['focus', 'scratchpad'] : noted ? ['notes', 'scratchpad'] : over?.kind === 'settings' ? ['settings'] : tab === 'bets' ? ['composer', 'lists'] : tab === 'pool' ? ['pool', 'lists'] : tab === 'projects' ? ['projects', 'lists'] : ['ledger', 'lists']

  // The list of every key opens from anywhere, over whatever else is open. It is heard on the key's way
  // down, because the kit's questions and Find let no key travel on to the window.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const ctrl = (event.ctrlKey || event.metaKey) && !event.altKey
      if (event.key !== 'F1' && !(ctrl && (event.key === '/' || event.key === '?'))) return
      // While Settings listens for a new key, what is pressed is the answer to that.
      if (event.target instanceof Element && event.target.matches('.key-chord[aria-pressed="true"]')) return
      event.preventDefault()
      setKeys(true)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  // The keys that work anywhere in the column.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      const ctrl = (event.ctrlKey || event.metaKey) && !event.altKey
      const key = event.key.toLowerCase()
      if (panelOpen()) return

      // Keys that type nothing work while something is being typed too.
      const zoom = canZoom ? zoomKey(event) : null
      if (zoom) {
        event.preventDefault()
        if (zoom === 'reset') resetZoom()
        else zoomBy(zoom === 'in' ? 1 : -1)
        return
      }
      if (ctrl && (key === 'k' || key === 'p')) {
        event.preventDefault()
        ui.open('palette')
        return
      }
      if (ctrl && event.key === ',') {
        event.preventDefault()
        ui.open('settings')
        return
      }
      if (event.key === 'F2' && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault()
        toggleSound()
        return
      }
      if (ctrl && isDesktop && key === 'w') {
        event.preventDefault()
        closeColumn()
        return
      }
      if (ctrl && isDesktop && key === 'q') {
        event.preventDefault()
        if (live.length > 0) setOver({ kind: 'quit' })
        else quit()
        return
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return

      // A single key acts only while nothing is being typed.
      if (isTyping(event.target)) {
        // Esc steps out of a field, back to the screen it is on.
        if (event.key === 'Escape' && event.target instanceof HTMLElement) event.target.blur()
        return
      }
      if (key === 'p') ui.park()
      else if (event.key === '?') setKeys(true)
      else if (event.key === ',') ui.open('settings')
      // In focus mode and in a project's notes the keys of the tabs are off, so a stray key cannot pull you out.
      else if (inFocus || noted) return
      else if (/^[1-4]$/.test(event.key)) ui.goTo(TABS[Number(event.key) - 1].id)
      else if (key === '/' || key === 'n') ui.compose()
      else if (key === 'f' && running?.id !== undefined) ui.focusOn(running.id)
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ui, inFocus, noted, running, live.length, vault.settings.alarm])

  // Everything the box that finds anything can find, with the key each action has.
  const entries = useMemo<Found[]>(() => {
    const found: Found[] = [
      { id: 'a-new', label: 'New bet', kind: 'Action', keys: '/', run: ui.compose },
      ...TABS.map((entry, index) => ({ id: `a-tab-${entry.id}`, label: `Go to ${entry.label}`, kind: 'Action', keys: String(index + 1), run: () => ui.goTo(entry.id) })),
      { id: 'a-park', label: 'Park a thought', kind: 'Action', keys: 'P', run: ui.park },
    ]
    if (running?.id !== undefined) {
      const bet = running
      found.push(
        { id: 'a-focus', label: 'Focus on the running bet', kind: 'Action', keys: 'F', run: () => ui.focusOn(bet.id!) },
        { id: 'a-pause', label: isPaused(bet) ? 'Resume the running bet' : 'Pause the running bet', kind: 'Action', keys: 'Space', run: () => void togglePause(store, bet) },
        { id: 'a-done', label: 'Mark the running bet done', kind: 'Action', keys: 'D', run: () => ui.askEnd(bet.id!, true) },
        { id: 'a-giveup', label: 'Give up on the running bet', kind: 'Action', keys: 'G', run: () => ui.askEnd(bet.id!, false) },
      )
    }
    found.push({ id: 'a-sound', label: vault.settings.alarm ? 'Sound off' : 'Sound on', kind: 'Action', keys: 'F2', run: toggleSound })
    if (isDesktop) {
      found.push(
        { id: 'a-away', label: live.length > 0 ? 'Put the column away' : 'Close the column', kind: 'Action', keys: 'Ctrl+W', run: closeColumn },
        { id: 'a-quit', label: 'Quit', kind: 'Action', keys: 'Ctrl+Q', run: () => (live.length > 0 ? setOver({ kind: 'quit' }) : quit()) },
      )
    }
    found.push(
      { id: 'a-keys', label: 'Every key', kind: 'Action', keys: 'F1', run: () => setKeys(true) },
      { id: 'a-settings', label: 'Settings', kind: 'Action', keys: 'Ctrl+,', run: () => ui.open('settings') },
      ...(newer ? [{ id: 'a-update', label: `Get version ${newer}`, kind: 'Action', run: () => openLink(downloadPage(newer)) }] : []),
      { id: 'a-import', label: "Bring in the web app's bets", kind: 'Action', run: () => ui.open('import') },
    )
    if (canZoom) {
      found.push(
        { id: 'a-zoom-in', label: 'Zoom in', kind: 'Action', keys: 'Ctrl+=', run: () => zoomBy(1) },
        { id: 'a-zoom-out', label: 'Zoom out', kind: 'Action', keys: 'Ctrl+-', run: () => zoomBy(-1) },
        { id: 'a-zoom-reset', label: 'Zoom back to 100%', kind: 'Action', keys: 'Ctrl+0', run: resetZoom },
      )
    }
    for (const bet of live) found.push({ id: `r-${bet.id}`, label: bet.text, kind: 'Running', run: () => ui.focusOn(bet.id!) })
    for (const project of projectsIn(vault, 'live')) {
      if (hasNextBet(project)) found.push({ id: `n-${project.id}`, label: project.nextBetText!, kind: `Next bet, ${project.name}`, run: () => ui.startFrom({ kind: 'next', projectId: project.id!, text: project.nextBetText!, allocated: project.nextBetAllocated }) })
      found.push({ id: `p-${project.id}`, label: `${project.name} notes`, kind: 'Project', run: () => ui.openNotes(project.id!) })
    }
    for (const project of projectsIn(vault, 'parked')) found.push({ id: `p-${project.id}`, label: `${project.name} notes`, kind: 'Parked project', run: () => ui.openNotes(project.id!) })
    for (const item of poolLines(vault)) found.push({ id: `l-${item.id}`, label: item.text, kind: 'Pool', run: () => ui.startFrom({ kind: 'pool', item }) })
    const finished = finishedBets(vault)
    for (const past of suggestBets('', finished, 200)) {
      const bet = finished.find((candidate) => candidate.text === past.text)
      if (bet) found.push({ id: `b-${bet.id}`, label: past.text, kind: 'Past bet', run: () => ui.startFrom({ kind: 'again', bet }) })
    }
    return found
  }, [ui, vault, live, running, store, newer])

  const ending = over?.kind === 'end' ? vault.bets.get(over.id) : undefined
  const result = over?.kind === 'result' ? vault.bets.get(over.id) : undefined
  const details = over?.kind === 'details' ? vault.bets.get(over.id) : undefined
  const close = () => setOver(null)

  const end = async (bet: Bet, done: boolean, at?: Date) => {
    // What was typed a moment ago goes into the file before the bet ends.
    await saveNow()
    const finished = done ? await finishNow(store, bet.id!, at) : await giveUpNow(store, bet.id!)
    if (focus?.id === bet.id) setFocus(null)
    setOver(finished ? { kind: 'result', id: bet.id! } : null)
  }

  const back = (label: string, leave: () => void) => (
    <button type="button" className="icon-btn" aria-label={label} title={`${label} (Esc)`} onClick={leave}>
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
        <path d="M6.5 1L2.5 5l4 4" stroke="currentColor" fill="none" />
      </svg>
    </button>
  )
  const leaveNotes = () => {
    void saveNow()
    setNotes(null)
  }

  return (
    <UiContext value={ui}>
      <KitFrame
        desktop={isDesktop}
        data-focus={inFocus || noted !== undefined || undefined}
        bar={
          inFocus ? (
            <>
              {back('Leave focus mode', ui.leaveFocus)}
              <span className="titlebar-title">{plainInline(focused.text)}</span>
            </>
          ) : noted ? (
            <>
              {back('Leave the notes', leaveNotes)}
              <span className="titlebar-title">{noted.name} notes</span>
            </>
          ) : (
            <>
              <Wordmark />
              <button type="button" className="find" tabIndex={-1} aria-label="Find anything" title="Find anything (Ctrl+K)" onClick={() => ui.open('palette')}>
                Find
                <kbd>Ctrl+K</kbd>
              </button>
              <Button variant="chrome" className="icon-btn titlebar-settings" aria-label="Settings" title="Settings (Ctrl+,)" tabIndex={-1} onClick={() => ui.open('settings')}>
                <Icon name="settings" />
              </Button>
            </>
          )
        }
        // Focus mode and a project's notes have no status bar. The kit puts the maker's mark at its end.
        status={
          inFocus || noted ? undefined : (
            <>
              <span className="status-name" title={vault.path ?? undefined}>
                {vault.name}
              </span>
              {running && tab !== 'bets' && (
                <span className="status-clock num" data-overtime={isOvertime(running, now) || undefined} data-paused={isPaused(running) || undefined} title={plainInline(running.text)}>
                  {formatRemaining(remaining(running, now))}
                  {isPaused(running) ? ' paused' : ''}
                </span>
              )}
              <span className="status-said" role="status" aria-live="polite" title={said ?? undefined}>
                {said}
              </span>
              <span className="status-gap" />
              {newer && (
                <button type="button" className="status-update" title="Opens the download page in your browser" onClick={() => openLink(downloadPage(newer))}>
                  Get version {newer}
                </button>
              )}
              {!vault.settings.alarm && <span title="F2 turns it back on">Sound off</span>}
              {settings.zoom !== 100 && <span className="num">{settings.zoom}%</span>}
            </>
          )
        }
      >
        {inFocus ? (
          <FocusPage key={focused.id} bet={focused} write={focus?.write ?? false} nudge={focus?.nudge ?? 0} />
        ) : noted ? (
          <NotesPage key={noted.id} project={noted} write={notes?.write ?? false} onClose={leaveNotes} />
        ) : (
          <Tabs open={tab} onOpen={(id) => ui.goTo(id)}>
            {tab === 'bets' && <BetsPage composer={composer} onOpenFinished={(bet) => ui.openDetails(bet.id!)} />}
            {tab === 'projects' && <ProjectsPage />}
            {tab === 'pool' && <PoolPage />}
            {tab === 'ledger' && <LedgerPage />}
          </Tabs>
        )}
      </KitFrame>

      {ending && over?.kind === 'end' && isActive(ending) && <ConfirmEnd bet={ending} done={over.done} now={now} onConfirm={(at) => end(ending, over.done, at)} onCancel={close} />}
      {result && <ResultSheet bet={result} onClose={close} />}
      {details && <BetDetails bet={details} onClose={close} onBetAgain={(bet) => setOver({ kind: 'start', from: bet.outcome === 'gaveUp' ? { kind: 'retry', bet } : { kind: 'again', bet } })} />}
      {over?.kind === 'park' && <ParkThought onClose={close} />}
      {over?.kind === 'start' && <StartBet from={over.from} onClose={close} />}
      {over?.kind === 'palette' && <Palette entries={entries} onClose={close} />}
      {over?.kind === 'settings' && <SettingsPanel onClose={close} />}
      {over?.kind === 'import' && <ImportDialog store={store} onClose={close} />}
      {over?.kind === 'quit' && (
        <Confirm title="Quit I bet I could?" action="Quit" danger onConfirm={quit} onCancel={close}>
          <p>{live.length === 1 ? 'A bet is live. Its clock keeps counting in its file' : `${live.length} bets are live. Their clocks keep counting in their files`}, and nothing will ring until you open the program again.</p>
        </Confirm>
      )}
      {keys && <KeysPanel places={places} onClose={() => setKeys(false)} />}
    </UiContext>
  )
}
