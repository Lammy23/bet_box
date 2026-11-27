import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { KEY_SECTIONS, sectionsFor } from './key-list.ts'

/**
 * Every screen can be walked with Up and Down, or J and K. A screen opts in
 * by putting `data-arrow-nav` on its root (see keys.ts), and forgetting it
 * is easy. This reads each screen's source and fails for any screen that is
 * neither opted in nor listed below with the reason it does not need to be.
 */
const EXEMPT: Record<string, string> = {
  opening: 'shows "Opening…" for a moment and has no controls',
}

const dir = join(import.meta.dirname, '.')
const sources = readdirSync(dir)
  .filter((file) => file.endsWith('.tsx'))
  .map((file) => ({ file, source: readFileSync(join(dir, file), 'utf8') }))
const screens = sources.flatMap(({ file, source }) =>
  [...source.matchAll(/<main\s+className="(?:screen |focus ?)([\w-]*)"([^>]*)>/g)].map((match) => ({
    file,
    name: match[1] === '' ? 'focus' : match[1],
    navigable: /\bdata-arrow-nav\b/.test(match[2]),
  })),
)

describe('keyboard navigation on every screen', () => {
  it('finds the screens', () => {
    expect(screens.map((screen) => screen.name)).toEqual(expect.arrayContaining(['first-run', 'bets', 'projects', 'pool', 'ledger', 'focus', 'notes-page']))
  })

  it.each(screens.map((screen) => [screen.name, screen] as const))('%s can be walked with J and K', (name, screen) => {
    if (EXEMPT[name]) {
      expect(screen.navigable, `${name} is exempt (${EXEMPT[name]}) but also opts in; drop one`).toBe(false)
      return
    }
    expect(screen.navigable, `<main className="… ${name}"> in ${screen.file} needs data-arrow-nav`).toBe(true)
  })

  it('lists no exemption for a screen that no longer exists', () => {
    for (const name of Object.keys(EXEMPT)) expect(screens.map((screen) => screen.name)).toContain(name)
  })
})

/**
 * A panel over the window is a dialog, not a screen, so the test above does
 * not see it. The ones with controls to walk have to opt in too.
 */
describe('keyboard navigation in the panels', () => {
  it.each(['ResultSheet.tsx', 'BetDetails.tsx'])('%s can be walked with J and K', (file) => {
    expect(readFileSync(join(dir, file), 'utf8')).toMatch(/className="sheet-body"[^>]*data-arrow-nav\b/s)
  })

  it('uses the kit settings panel for navigation', () => {
    expect(readFileSync(join(dir, 'SettingsPanel.tsx'), 'utf8')).toContain('KitSettingsPanel')
    expect(readFileSync(join(dir, '..', 'lammy-kit', 'SettingsPanel.tsx'), 'utf8')).toContain('data-arrow-nav')
  })

  it('takes the keyboard through one way of opening: every panel is drawn by Panel', () => {
    for (const { file, source } of sources) {
      expect(source, `${file} opens a dialog of its own`).not.toMatch(/<dialog\b/)
      if (file !== 'Panel.tsx') expect(source, `${file} takes the kit's Dialog for itself`).not.toContain('lammy-kit/ui/dialog')
    }
  })
})

/**
 * Every key is listed in one place. A row is something a person looks up,
 * so each says what it does and names at least one key.
 */
describe('the list of every key', () => {
  it('names a key and what it does on every row', () => {
    for (const section of KEY_SECTIONS) {
      expect(section.rows.length, section.title).toBeGreaterThan(0)
      for (const row of section.rows) {
        expect(row.keys.length, row.does).toBeGreaterThan(0)
        expect(row.does.trim()).not.toBe('')
      }
    }
  })

  it('has one section for each place, and each place once', () => {
    const places = KEY_SECTIONS.map((section) => section.place)
    expect(new Set(places).size).toBe(places.length)
  })

  it('lists the four keys from any program in the order Settings keeps them, with the keys they start as', () => {
    // settings.ts needs a page to load, so its list is read as text.
    const settings = readFileSync(join(dir, '..', 'settings.ts'), 'utf8')
    const fallbacks = [...settings.matchAll(/fallback: '([^']+)'/g)].map((match) => match[1])
    expect(fallbacks).toHaveLength(4)
    const global = KEY_SECTIONS.find((section) => section.place === 'global')
    expect(global?.rows.map((row) => row.keys[0])).toEqual(fallbacks)
  })

  it('puts the keys of the place you are in first, and still lists the rest', () => {
    const sections = sectionsFor(['focus', 'scratchpad'])
    expect(sections.slice(0, 2).map((section) => section.place)).toEqual(['focus', 'scratchpad'])
    expect(sections).toHaveLength(KEY_SECTIONS.length)
  })

  it('lists the keys this plan gives to every place in the column', () => {
    const all = KEY_SECTIONS.flatMap((section) => section.rows.flatMap((row) => row.keys))
    for (const key of ['Ctrl+K', 'Ctrl+P', '1', '4', '/', 'N', 'F', 'P', 'F1', 'Ctrl+/', '?', 'Ctrl+,', ',', 'Ctrl+=', 'Ctrl+-', 'Ctrl+0', 'J', 'K', '↓', '↑', 'Enter', 'B', 'E', 'X', 'Space', 'D', 'G', 'Esc', 'Tab', 'Shift+Tab', 'W', 'S', 'F2', 'Ctrl+W', 'Ctrl+Q', 'Ctrl+Alt+B', 'Ctrl+Alt+P', 'Ctrl+Alt+D', 'Ctrl+Alt+Space']) {
      expect(all, `${key} is in the list of keys`).toContain(key)
    }
  })
})
