import { useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react'
import { ALARM_REPEATS, type BetSettings, SETTINGS_RANGE } from '../core/bet-settings.ts'
import { formatShort, parseDuration } from '../core/durations.ts'
import { Icon } from '../lammy-kit/icons.tsx'
import { getSettings, GLOBAL_KEYS, type GlobalKeyId, globalKeys, isBrandLook, onSettingsChange, type PillWhen, resetLook, updateSettings } from '../settings.ts'
import { FONT_THEMES, isHexColor, themeOf, THEMES } from '../theme.ts'
import { mcpConfig } from '../vault/agent-files.ts'
import { isDesktop } from '../vault/index.ts'
import { playChime } from './column.ts'
import { Panel } from './Panel.tsx'
import { useUi } from './doing.ts'
import { globalChordOf, releaseGlobalKeys, retakeGlobalKeys, useGlobalKeyFaults } from './global-keys.ts'
import { firstStop } from './keys.ts'
import { version } from '../../package.json'
import { MADE_WITH } from './credits.ts'
import { findSettings, SECTIONS, type SectionId } from './settings-search.ts'
import { switchVault, writeAgentFilesNow } from './session.ts'
import { canZoom, resetZoom, zoomBy } from './zoom.ts'

/** The choices kept on this machine, up to date wherever they are shown. */
export function useSettings() {
  return useSyncExternalStore(onSettingsChange, getSettings)
}

/**
 * A setting: what it is on one line, a word about it under that, and its control beside or under them.
 * One that only tells (a folder, a version) has no control, and its name is not a label for one.
 */
function Setting({
  label,
  about,
  stacked = false,
  tells = false,
  children,
}: {
  label: string
  about?: string
  stacked?: boolean
  tells?: boolean
  children: (ids: { control: string; about: string | undefined }) => ReactNode
}) {
  const control = useId()
  const aboutId = useId()
  return (
    <div className={stacked ? 'setting setting-stacked' : 'setting'}>
      <div className="setting-text">
        {tells ? <span className="setting-name">{label}</span> : <label htmlFor={control}>{label}</label>}
        {about && <p id={aboutId}>{about}</p>}
      </div>
      <div className="setting-control">{children({ control, about: about ? aboutId : undefined })}</div>
    </div>
  )
}

/** A whole number within a range. It is kept when Enter is pressed or the field is left, and put back if it is not a number in range. */
function NumberSetting({ label, about, value, range, onChange }: { label: string; about?: string; value: number; range: { min: number; max: number }; onChange: (value: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null)
  const commit = () => {
    if (typed === null) return
    const next = Number(typed)
    if (/^\d+$/.test(typed.trim()) && next >= range.min && next <= range.max && next !== value) onChange(next)
    setTyped(null)
  }
  const wrong = typed !== null && !(/^\d+$/.test(typed.trim()) && Number(typed) >= range.min && Number(typed) <= range.max)
  return (
    <Setting label={label} about={wrong ? `A whole number from ${range.min} to ${range.max}.` : about}>
      {({ control, about: described }) => (
        <input
          id={control}
          className="setting-number num"
          inputMode="numeric"
          autoComplete="off"
          aria-describedby={described}
          aria-invalid={wrong}
          data-escape-draft={typed !== null || undefined}
          value={typed ?? String(value)}
          onChange={(event) => setTyped(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commit()
            else if (event.key === 'Escape' && typed !== null) {
              // The first Esc puts back what was there. The next one steps out.
              event.stopPropagation()
              event.preventDefault()
              setTyped(null)
            }
          }}
        />
      )}
    </Setting>
  )
}

/** The rules of bets. They are kept in the vault, in settings.json. */
function Bets() {
  const { store, vault } = useUi()
  const settings = vault.settings
  const [longest, setLongest] = useState<string | null>(null)
  const change = (next: Partial<BetSettings>) => void store.changeSettings((current) => ({ ...current, ...next }))
  const parsed = longest === null ? null : parseDuration(longest)
  const wrong = longest !== null && (parsed === null || parsed < SETTINGS_RANGE.maxBet.min || parsed > SETTINGS_RANGE.maxBet.max)
  const commitLongest = () => {
    if (longest !== null && parsed !== null && !wrong && parsed !== settings.maxBet) change({ maxBet: parsed })
    setLongest(null)
  }

  return (
    <>
      <Setting label="Longest bet" about={wrong ? 'A length such as 1h or 45m, up to 24h.' : 'Any length up to 24h. Past it, split the work or make it a project.'}>
        {({ control, about }) => (
          <input
            id={control}
            className="setting-number num"
            autoComplete="off"
            spellCheck={false}
            aria-describedby={about}
            aria-invalid={wrong}
            data-escape-draft={longest !== null || undefined}
            value={longest ?? formatShort(settings.maxBet)}
            onChange={(event) => setLongest(event.target.value)}
            onBlur={commitLongest}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commitLongest()
              else if (event.key === 'Escape' && longest !== null) {
                event.stopPropagation()
                event.preventDefault()
                setLongest(null)
              }
            }}
          />
        )}
      </Setting>
      <Setting label="Open focus mode when a bet starts" about="The bet takes the window, with its clock and its scratchpad.">
        {({ control, about }) => (
          <button id={control} type="button" role="switch" className="switch" aria-checked={settings.focusOnStart} aria-describedby={about} onClick={() => change({ focusOnStart: !settings.focusOnStart })}>
            <span />
          </button>
        )}
      </Setting>
      <NumberSetting label="Live projects at once" about="The rest are parked and out of sight." value={settings.projectLimit} range={SETTINGS_RANGE.projectLimit} onChange={(projectLimit) => change({ projectLimit })} />
      <NumberSetting label="Pool lines fade after, in days" about="A faded line folds away and is still found." value={settings.poolFadeDays} range={SETTINGS_RANGE.poolFadeDays} onChange={(poolFadeDays) => change({ poolFadeDays })} />
      <NumberSetting label="The ledger's numbers cover the last, in bets" about="A window, never a lifetime total." value={settings.ledgerWindow} range={SETTINGS_RANGE.ledgerWindow} onChange={(ledgerWindow) => change({ ledgerWindow })} />
    </>
  )
}

/** A row of buttons, one pressed: the choice among a few. */
function Choices<T extends string | number>({ label, options, value, onChange, describedBy, id }: { label: string; options: readonly { value: T; label: string }[]; value: T; onChange: (value: T) => void; describedBy?: string; id?: string }) {
  return (
    <div className="choices" id={id} role="group" aria-label={label} aria-describedby={describedBy}>
      {options.map((option) => (
        <button key={option.value} type="button" className="btn" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** The chime when a bet runs out, and the question after time away. They are kept in the vault, in settings.json. */
function Alarm() {
  const { store, vault } = useUi()
  const settings = vault.settings
  const change = (next: Partial<BetSettings>) => void store.changeSettings((current) => ({ ...current, ...next }))
  return (
    <>
      <Setting label="Sound" about="One soft chime when a bet of yours runs out. F2 turns it off and on from anywhere in the column.">
        {({ control, about }) => (
          <button id={control} type="button" role="switch" className="switch" aria-checked={settings.alarm} aria-describedby={about} onClick={() => change({ alarm: !settings.alarm })}>
            <span />
          </button>
        )}
      </Setting>
      <Setting label="Hear the chime" about="Plays it once, whether sound is on or not.">
        {({ control, about }) => (
          <button id={control} type="button" className="btn" aria-describedby={about} disabled={!isDesktop} onClick={playChime}>
            Play it
          </button>
        )}
      </Setting>
      <Setting label="Ring again in overtime" about="While the bet stays over its estimate." stacked>
        {({ control, about }) => (
          <Choices
            id={control}
            label="Ring again in overtime"
            describedBy={about}
            value={settings.alarmRepeatMinutes}
            options={ALARM_REPEATS.map((minutes) => ({ value: minutes, label: minutes === 0 ? 'Never' : `Every ${minutes}m` }))}
            onChange={(alarmRepeatMinutes) => change({ alarmRepeatMinutes })}
          />
        )}
      </Setting>
      <NumberSetting
        label="Ask about time away after, in minutes"
        about="With no key or mouse for this long while a bet runs, coming back asks whether to count it as a pause. A locked screen counts. 0 switches it off."
        value={settings.awayMinutes}
        range={SETTINGS_RANGE.awayMinutes}
        onChange={(awayMinutes) => change({ awayMinutes })}
      />
    </>
  )
}

const PILL_OPTIONS = [
  { value: 'away', label: 'While the column is away' },
  { value: 'always', label: 'Always' },
  { value: 'never', label: 'Never' },
] as const satisfies readonly { value: PillWhen; label: string }[]

const OPACITIES = [0.3, 0.45, 0.6, 0.8, 1] as const

/** The small window that stands in for the column. Kept on this machine. */
function PillSection() {
  const settings = useSettings()
  return (
    <>
      <Setting label="When the pill shows" about="While a bet is live. Closing the column then puts it on the taskbar. Its menu there quits." stacked>
        {({ control, about }) => <Choices id={control} label="When the pill shows" describedBy={about} value={settings.pill} options={PILL_OPTIONS} onChange={(pill) => updateSettings({ pill })} />}
      </Setting>
      <Setting label="How solid it is at rest" about="Under the pointer, in overtime and while it asks something, it is solid." stacked>
        {({ control, about }) => (
          <Choices
            id={control}
            label="How solid it is at rest"
            describedBy={about}
            value={OPACITIES.find((opacity) => Math.abs(opacity - settings.pillOpacity) < 0.01) ?? settings.pillOpacity}
            options={OPACITIES.map((opacity) => ({ value: opacity, label: `${Math.round(opacity * 100)}%` }))}
            onChange={(pillOpacity) => updateSettings({ pillOpacity })}
          />
        )}
      </Setting>
      <Setting label="Where it sits" about={settings.pillPlace ? 'Where you dragged it.' : 'The top right of the screen. Drag it anywhere.'}>
        {({ control, about }) => (
          <button id={control} type="button" className="btn" aria-describedby={about} disabled={settings.pillPlace === null} onClick={() => updateSettings({ pillPlace: null })}>
            Put it back
          </button>
        )}
      </Setting>
    </>
  )
}

/** The four keys that work from any program. Kept on this machine. */
function Keys() {
  const settings = useSettings()
  const faults = useGlobalKeyFaults()
  const chords = globalKeys(settings)
  // The key being listened for, and what was wrong with the last one pressed.
  const [listening, setListening] = useState<GlobalKeyId | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  const listen = (id: GlobalKeyId) => {
    setProblem(null)
    setListening(id)
    // While a new key is listened for, the program lets go of its keys, so pressing one of them reaches this page.
    void releaseGlobalKeys()
  }
  const stopListening = () => {
    setListening(null)
    setProblem(null)
    void retakeGlobalKeys()
  }
  const choose = (id: GlobalKeyId, chord: string | null) => {
    const next = { ...settings.globalKeys }
    if (chord === null) next[id] = null
    else if (chord === GLOBAL_KEYS.find((key) => key.id === id)?.fallback) delete next[id]
    else next[id] = chord
    updateSettings({ globalKeys: next })
  }
  const onListen = (event: KeyboardEvent<HTMLButtonElement>, id: GlobalKeyId) => {
    if (listening !== id || event.key === 'Tab') return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Escape' && !event.ctrlKey && !event.altKey) return stopListening()
    const { chord, problem: wrong } = globalChordOf(event.nativeEvent)
    if (wrong) return setProblem(wrong)
    if (chord === null) return
    const taken = GLOBAL_KEYS.find((key) => key.id !== id && chords[key.id]?.toLowerCase() === chord.toLowerCase())
    if (taken) return setProblem(`${chord} already does “${taken.label.toLowerCase()}”.`)
    choose(id, chord)
    setListening(null)
    setProblem(null)
    // The settings change registers the keys again, with the new one.
  }

  return (
    <>
      {GLOBAL_KEYS.map((key) => {
        const chord = chords[key.id]
        const here = listening === key.id
        const about = here ? (problem ?? 'Press the new keys, with Ctrl or Alt. Esc keeps the old ones.') : (faults[key.id] ?? key.about)
        return (
          <Setting key={key.id} label={key.label} about={about} stacked>
            {({ control, about: described }) => (
              <div className="choices">
                <button
                  id={control}
                  type="button"
                  className="btn key-chord"
                  aria-describedby={described}
                  aria-pressed={here}
                  data-escape-draft={here || undefined}
                  aria-invalid={faults[key.id] !== undefined}
                  onClick={() => (here ? stopListening() : listen(key.id))}
                  onKeyDown={(event) => onListen(event, key.id)}
                  onBlur={() => here && stopListening()}
                >
                  {here ? 'Press the keys' : (chord ?? 'Off')}
                </button>
                <button type="button" className="btn" onClick={() => choose(key.id, chord === null ? key.fallback : null)}>
                  {chord === null ? `Use ${key.fallback}` : 'Switch off'}
                </button>
              </div>
            )}
          </Setting>
        )
      })}
    </>
  )
}

/** How the program looks on this screen. These are kept on this machine and not in the vault. */
function Appearance() {
  const settings = useSettings()
  const theme = themeOf(settings.theme)
  return (
    <>
      <Setting label="Colours" stacked>
        {({ control }) => (
          <div className="choices" id={control} role="group" aria-label="Colours">
            {THEMES.map((option) => (
              <button key={option.id} type="button" className="btn" aria-pressed={settings.theme === option.id} onClick={() => updateSettings({ theme: option.id })}>
                <span className="swatch" style={{ background: option.colors.ground, borderColor: option.colors.ink }}>
                  <span style={{ background: option.colors.accent }} />
                </span>
                {option.name}
              </button>
            ))}
          </div>
        )}
      </Setting>
      <Setting label="Accent" about={settings.accent ? 'A colour of your own, made readable on this theme.' : "The theme's own."}>
        {({ control, about }) => (
          <div className="choices">
            <input
              id={control}
              type="color"
              className="accent-pick"
              aria-describedby={about}
              value={settings.accent ?? theme.colors.accent}
              onChange={(event) => {
                if (isHexColor(event.target.value)) updateSettings({ accent: event.target.value.toLowerCase() })
              }}
            />
            <button type="button" className="btn" disabled={settings.accent === null} onClick={() => updateSettings({ accent: null })}>
              Use the theme's
            </button>
          </div>
        )}
      </Setting>
      <Setting label="Fonts" stacked>
        {({ control }) => (
          <div className="choices" id={control} role="group" aria-label="Fonts">
            {FONT_THEMES.map((option) => (
              <button key={option.id} type="button" className="btn" aria-pressed={settings.fonts === option.id} style={{ fontFamily: option.body }} onClick={() => updateSettings({ fonts: option.id })}>
                {option.name}
              </button>
            ))}
          </div>
        )}
      </Setting>
      <Setting label="Zoom" about={canZoom ? 'Ctrl+= and Ctrl+- from anywhere. Ctrl+0 puts it back.' : 'In a browser tab the browser zooms, on the same keys.'}>
        {({ control, about }) => (
          <div className="choices" id={control} role="group" aria-label="Zoom" aria-describedby={about}>
            <button type="button" className="btn btn-square" aria-label="Zoom out" disabled={!canZoom} onClick={() => zoomBy(-1)}>
              −
            </button>
            <span className="num zoom-value">{settings.zoom}%</span>
            <button type="button" className="btn btn-square" aria-label="Zoom in" disabled={!canZoom} onClick={() => zoomBy(1)}>
              +
            </button>
            <button type="button" className="btn" disabled={!canZoom || settings.zoom === 100} onClick={resetZoom}>
              100%
            </button>
          </div>
        )}
      </Setting>
      <Setting label="Back to the brand" about="Lammy 10K's colours, accent and fonts. Nothing else is touched.">
        {({ control, about }) => (
          <button id={control} type="button" className="btn" aria-describedby={about} disabled={isBrandLook(settings)} onClick={resetLook}>
            Put them back
          </button>
        )}
      </Setting>
    </>
  )
}

/** What to tell an agent once a ticket is handed to it. */
export const HAND_OVER_WORDS = 'Take the ticket waiting for an agent in my I bet I could vault, and work it.'

/** What to tell an agent to take each ticket as it is handed over. */
export const LISTEN_WORDS = 'Listen for tickets in my I bet I could vault. Work each one as I hand it to you, then go back to listening.'

/** Claude Code with the vault's server as a channel, so a hand-over reaches the session by itself. A research preview of Claude Code's. */
export const LISTEN_COMMAND = 'claude --dangerously-load-development-channels server:ibeticould'

/** Connecting an agent to this vault, and what to tell it. */
function Agents() {
  const { vault } = useUi()
  const [copied, setCopied] = useState<string | null>(null)
  const [wrote, setWrote] = useState<string | null>(null)
  const config = vault.path ? mcpConfig(vault.path) : null
  const copy = (which: string, text: string) =>
    navigator.clipboard.writeText(text).then(
      () => setCopied(which),
      () => setCopied(null),
    )
  const writeAgain = async () => {
    const done = await writeAgentFilesNow()
    if (!done) return
    const kept = done.kept.length > 0 ? ` ${done.kept.length === 1 ? 'One you changed is' : `${done.kept.length} you changed are`} left as you made ${done.kept.length === 1 ? 'it' : 'them'}.` : ''
    setWrote(done.written.length === 0 ? `They were up to date.${kept}` : `Wrote ${done.written.join(', ')}.${kept}`)
  }
  return (
    <>
      <Setting label="Connect an agent" about={config ? "Paste these lines into the MCP settings of the agent's program, such as Claude Code. It needs Node." : 'This needs a vault in a folder. The sample vault is held in memory.'} stacked>
        {({ control, about }) => (
          <div className="stack">
            {config && <pre className="code-block selectable">{config}</pre>}
            <div className="choices">
              <button id={control} type="button" className="btn" aria-describedby={about} disabled={!config} onClick={() => config && void copy('config', config)}>
                {copied === 'config' ? 'Copied' : 'Copy the lines'}
              </button>
            </div>
          </div>
        )}
      </Setting>
      <Setting label="Tell it to take a ticket" about="Hand a ticket to an agent with A first, with the time you bet. Then say this to the agent." stacked>
        {({ control, about }) => (
          <div className="stack">
            <pre className="code-block selectable">{HAND_OVER_WORDS}</pre>
            <div className="choices">
              <button id={control} type="button" className="btn" aria-describedby={about} onClick={() => void copy('words', HAND_OVER_WORDS)}>
                {copied === 'words' ? 'Copied' : 'Copy the words'}
              </button>
            </div>
          </div>
        )}
      </Setting>
      <Setting label="Have it listen for tickets" about="Say this once, and the agent takes each ticket as you hand it over with A, then waits for the next. In Claude Code started with the command under it, a hand-over reaches it by itself." stacked>
        {({ control, about }) => (
          <div className="stack">
            <pre className="code-block selectable">{LISTEN_WORDS}</pre>
            <pre className="code-block selectable">{LISTEN_COMMAND}</pre>
            <div className="choices">
              <button id={control} type="button" className="btn" aria-describedby={about} onClick={() => void copy('listen', LISTEN_WORDS)}>
                {copied === 'listen' ? 'Copied' : 'Copy the words'}
              </button>
              <button type="button" className="btn" onClick={() => void copy('command', LISTEN_COMMAND)}>
                {copied === 'command' ? 'Copied' : 'Copy the command'}
              </button>
            </div>
          </div>
        )}
      </Setting>
      <Setting label="The files for agents" about={wrote ?? 'AGENTS.md, a skill and the server, in the vault\'s folder, kept up to date. A file you changed is left as it is.'}>
        {({ control, about }) => (
          <button id={control} type="button" className="btn" aria-describedby={about} disabled={!config} onClick={() => void writeAgain()}>
            Write them again
          </button>
        )}
      </Setting>
    </>
  )
}

/** The folder everything is kept in. */
function Vault({ onClose }: { onClose: () => void }) {
  const ui = useUi()
  const { vault } = ui
  return (
    <>
      <Setting label="The folder" tells stacked>
        {() => <p className="path selectable">{vault.path ?? 'A sample vault, held in memory. Nothing in it is kept.'}</p>}
      </Setting>
      <Setting label="Another vault" about="Closes this one and goes back to the choice of vaults. The folder is not touched.">
        {({ control, about }) => (
          <button
            id={control}
            type="button"
            className="btn"
            aria-describedby={about}
            disabled={!isDesktop}
            onClick={() => {
              onClose()
              void switchVault()
            }}
          >
            Switch vault
          </button>
        )}
      </Setting>
      <Setting label="The web app's bets" about="Reads the JSON file you exported from Firebase. An id already here is left alone.">
        {({ control, about }) => (
          <button
            id={control}
            type="button"
            className="btn"
            aria-describedby={about}
            onClick={() => {
              onClose()
              ui.open('import')
            }}
          >
            Bring them in
          </button>
        )}
      </Setting>
    </>
  )
}


/** What the program is, the promise that nothing is collected, and what it is made with. */
function About() {
  return (
    <>
      <Setting label="Version" tells>
        {() => <p className="num selectable">{version}</p>}
      </Setting>
      <Setting label="No data is collected" tells about="Nothing you do here is sent anywhere. No analytics, no crash reports, no update checks. Your bets stay in the vault folder you chose, as files you can read without the program.">
        {() => null}
      </Setting>
      <Setting label="Licence" tells about="MIT. The source is open: you may read it, change it and pass it on.">
        {() => null}
      </Setting>
      <Setting label="Made with" tells about="Each piece is named with its licence in THIRD-PARTY.md, beside the source." stacked>
        {() => (
          <ul className="made-with selectable">
            {MADE_WITH.map((credit) => (
              <li key={credit.what}>
                {credit.what}
                <span className="soft">{credit.licence}</span>
              </li>
            ))}
          </ul>
        )}
      </Setting>
    </>
  )
}

/** A row that opens a section, or a setting in one. */
function OpenRow({ title, about, data, onOpen }: { title: string; about: string; data: Record<string, string>; onOpen: () => void }) {
  return (
    <li
      data-row
      tabIndex={0}
      {...data}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === 'ArrowRight' || event.key === ' ') {
          event.preventDefault()
          onOpen()
        }
      }}
    >
      <span className="row-text">
        <b>{title}</b>
        <span className="soft">{about}</span>
      </span>
      <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true" className="soft">
        <path d="M2 1l4 3-4 3z" fill="currentColor" />
      </svg>
    </li>
  )
}

/**
 * Settings: a search, and under it one column of sections. It opens on the
 * sections. Up from the first, or Ctrl+F, reaches the search. Typing finds
 * a setting, Down steps to what was found, and Enter opens the first. J and K
 * walk the sections, Right or Enter steps into one, and Esc steps back out,
 * then clears the search, then closes the panel. Ctrl+F goes back to the
 * search from anywhere in it.
 */
export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const id = useId()
  const [section, setSection] = useState<SectionId | null>(null)
  const [query, setQuery] = useState('')
  // The setting the search led to, to put the keyboard on once its section is open.
  const [target, setTarget] = useState<string | null>(null)
  const list = useRef<HTMLUListElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const controls = useRef<HTMLDivElement>(null)
  // The row that was opened, to come back onto.
  const last = useRef<string>('[data-section="bets"]')
  const open = SECTIONS.find((entry) => entry.id === section)
  const found = findSettings(query)

  // Stepping into a section puts the keyboard on its first control, or on the setting that was searched for.
  useEffect(() => {
    if (section === null) return
    const root = controls.current
    const label = target === null ? undefined : [...(root?.querySelectorAll('.setting-text label') ?? [])].find((each) => each.textContent === target)
    const setting = label?.closest<HTMLElement>('.setting')
    if (setting) {
      setting.scrollIntoView({ block: 'nearest' })
      ;(firstStop(setting.querySelector<HTMLElement>('.setting-control')) ?? firstStop(setting))?.focus()
    } else firstStop(root)?.focus()
  }, [section, target])

  const go = (which: SectionId, setting: string | null = null) => {
    last.current = setting === null ? `[data-section="${which}"]` : `[data-found="${CSS.escape(setting)}"]`
    setTarget(setting)
    setSection(which)
  }
  const backToList = (then: () => void) => {
    setSection(null)
    setTarget(null)
    // Once the list is drawn again.
    requestAnimationFrame(then)
  }
  const stepOut = () => {
    if (section === null) {
      if (query === '') return onClose()
      // From what was found, Esc clears the search first, and leaves the keyboard in it.
      setQuery('')
      search.current?.focus()
      return
    }
    backToList(() => list.current?.querySelector<HTMLElement>(last.current)?.focus())
  }
  const onSearchKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && found.length > 0) {
      event.preventDefault()
      go(found[0].section, found[0].label)
    } else if (event.key === 'Escape' && query !== '') {
      // The first Esc clears the search. The next one closes the panel.
      event.preventDefault()
      event.stopPropagation()
      setQuery('')
    }
  }
  const onPanelKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'f') return
    event.preventDefault()
    const toSearch = () => {
      search.current?.focus()
      search.current?.select()
    }
    if (section === null) toSearch()
    else backToList(toSearch)
  }

  return (
    <Panel className="sheet settings" labelledBy={id} onClose={stepOut} onKey={onPanelKey}>
      <div className="sheet-body" data-arrow-nav>
        <header className="settings-head">
          {open && (
            <button type="button" className="icon-btn" aria-label="Back to the sections" title="Back to the sections (Esc)" onClick={stepOut}>
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                <path d="M6.5 1L2.5 5l4 4" stroke="currentColor" fill="none" />
              </svg>
            </button>
          )}
          <h2 id={id}>{open ? open.title : 'Settings'}</h2>
        </header>
        {open === undefined ? (
          <>
            <label className="settings-search">
              <Icon name="search" />
              <input
                ref={search}
                type="search"
                autoComplete="off"
                spellCheck={false}
                aria-label="Search settings"
                placeholder="Search settings"
                title="Search settings (Ctrl+F)"
                value={query}
                data-escape-draft={query !== '' || undefined}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={onSearchKey}
              />
            </label>
            {query.trim() === '' ? (
              <ul className="rows" ref={list}>
                {SECTIONS.map((entry, index) => (
                  // Settings opens on its sections, so J and K walk them at once. Up from the first reaches the search.
                  <OpenRow key={entry.id} title={entry.title} about={entry.about} data={index === 0 ? { 'data-section': entry.id, 'data-autofocus': '' } : { 'data-section': entry.id }} onOpen={() => go(entry.id)} />
                ))}
              </ul>
            ) : found.length === 0 ? (
              <p className="soft settings-none">No setting matches “{query.trim()}”.</p>
            ) : (
              <ul className="rows" ref={list} aria-label="Settings found">
                {found.map((entry) => (
                  <OpenRow
                    key={entry.label}
                    title={entry.label}
                    about={SECTIONS.find((each) => each.id === entry.section)!.title}
                    data={{ 'data-found': entry.label }}
                    onOpen={() => go(entry.section, entry.label)}
                  />
                ))}
              </ul>
            )}
          </>
        ) : (
          <div className="settings-section" key={open.id} ref={controls}>
            {open.id === 'bets' && <Bets />}
            {open.id === 'alarm' && <Alarm />}
            {open.id === 'pill' && <PillSection />}
            {open.id === 'keys' && <Keys />}
            {open.id === 'agents' && <Agents />}
            {open.id === 'appearance' && <Appearance />}
            {open.id === 'vault' && <Vault onClose={onClose} />}
            {open.id === 'about' && <About />}
          </div>
        )}
      </div>
      <div className="actions sheet-actions">
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      </div>
    </Panel>
  )
}
