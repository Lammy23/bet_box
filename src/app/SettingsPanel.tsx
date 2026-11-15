import { useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react'
import { type BetSettings, SETTINGS_RANGE } from '../core/bet-settings.ts'
import { formatShort, parseDuration } from '../core/durations.ts'
import { getSettings, isBrandLook, onSettingsChange, resetLook, updateSettings } from '../settings.ts'
import { FONT_THEMES, isHexColor, themeOf, THEMES } from '../theme.ts'
import { isDesktop } from '../vault/index.ts'
import { Panel } from './Confirm.tsx'
import { useUi } from './doing.ts'
import { firstStop } from './keys.ts'
import { switchVault } from './session.ts'
import { canZoom, resetZoom, zoomBy } from './zoom.ts'

/** The choices kept on this machine, up to date wherever they are shown. */
export function useSettings() {
  return useSyncExternalStore(onSettingsChange, getSettings)
}

/** A setting: what it is on one line, a word about it under that, and its control beside or under them. */
function Setting({ label, about, stacked = false, children }: { label: string; about?: string; stacked?: boolean; children: (ids: { control: string; about: string | undefined }) => ReactNode }) {
  const control = useId()
  const aboutId = useId()
  return (
    <div className={stacked ? 'setting setting-stacked' : 'setting'}>
      <div className="setting-text">
        <label htmlFor={control}>{label}</label>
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

/** The folder everything is kept in. */
function Vault({ onClose }: { onClose: () => void }) {
  const ui = useUi()
  const { vault } = ui
  return (
    <>
      <Setting label="The folder" stacked>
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

const SECTIONS = [
  { id: 'bets', title: 'Bets', about: 'The longest bet, focus mode, live projects, the pool, the ledger' },
  { id: 'appearance', title: 'Appearance', about: 'Colours, accent, fonts, zoom' },
  { id: 'vault', title: 'Vault', about: "The folder, another vault, the web app's bets" },
] as const
type SectionId = (typeof SECTIONS)[number]['id']

/**
 * Settings: one column of sections. J and K walk them, Right or Enter
 * steps into one, and Esc steps back out, then closes the panel.
 */
export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const id = useId()
  const [section, setSection] = useState<SectionId | null>(null)
  const list = useRef<HTMLUListElement>(null)
  const controls = useRef<HTMLDivElement>(null)
  const last = useRef<SectionId>('bets')
  const open = SECTIONS.find((entry) => entry.id === section)

  // Stepping into a section puts the keyboard on its first control.
  useEffect(() => {
    if (section !== null) firstStop(controls.current)?.focus()
  }, [section])

  const stepOut = () => {
    if (section === null) return onClose()
    last.current = section
    setSection(null)
    // Back onto the section that was open, once the list is drawn again.
    requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-section="${last.current}"]`)?.focus())
  }
  const onRowKey = (event: KeyboardEvent<HTMLLIElement>, which: SectionId) => {
    if (event.key === 'Enter' || event.key === 'ArrowRight' || event.key === ' ') {
      event.preventDefault()
      setSection(which)
    }
  }

  return (
    <Panel className="sheet settings" labelledBy={id} onClose={stepOut}>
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
          <ul className="rows" ref={list}>
            {SECTIONS.map((entry, index) => (
              <li key={entry.id} data-row data-section={entry.id} data-autofocus={index === 0 || undefined} tabIndex={0} onClick={() => setSection(entry.id)} onKeyDown={(event) => onRowKey(event, entry.id)}>
                <span className="row-text">
                  <b>{entry.title}</b>
                  <span className="soft">{entry.about}</span>
                </span>
                <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true" className="soft">
                  <path d="M2 1l4 3-4 3z" fill="currentColor" />
                </svg>
              </li>
            ))}
          </ul>
        ) : (
          <div className="settings-section" key={open.id} ref={controls}>
            {open.id === 'bets' && <Bets />}
            {open.id === 'appearance' && <Appearance />}
            {open.id === 'vault' && <Vault onClose={onClose} />}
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
