import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The rules that make this a desktop program and not a page, and the ones
 * that keep its colours in the theme. They are written down in
 * .claude/skills/lammy-10k, and each is easy to break without noticing: one
 * `cursor: pointer`, one hex value in a new rule. These read the source and
 * fail when that has happened.
 */
const dir = join(import.meta.dirname, '.')
const read = (file: string) => readFileSync(join(dir, file), 'utf8')
const sheets = ['styles.css', 'frame.css', 'screens.css', 'pages.css', '../pill/pill.css'].map((file) => ({ file, css: read(file) }))
const screens = [...readdirSync(dir).filter((file) => file.endsWith('.tsx')), '../pill/Pill.tsx', '../pill/main.tsx']

describe('the pointer', () => {
  it('is the pointing hand on a link to the web and on nothing else', () => {
    for (const { file, css } of sheets) {
      // The one rule that may have it is the one that draws a link.
      const rest = css.replace(/^\.link \{[^}]*\}/m, '')
      expect(rest, `${file} has cursor: pointer on something that is not a link`).not.toMatch(/cursor:\s*pointer/)
    }
    expect(read('screens.css')).toMatch(/^\.link \{[^}]*cursor: pointer;/m)
  })
})

describe('colour', () => {
  it('is named only in the theme tokens at the top of styles.css', () => {
    const tokensEnd = sheets[0].css.indexOf('*,\n*::before')
    expect(tokensEnd, 'the rules after the tokens were not found in styles.css').toBeGreaterThan(-1)
    for (const { file, css } of sheets) {
      // Everything after the two blocks of tokens.
      const rules = file === 'styles.css' ? css.slice(tokensEnd) : css
      const lines = rules.split('\n').filter((line) => /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i.test(line))
      expect(lines, `${file} names a colour outside the theme`).toEqual([])
    }
  })

  it('is never written into a component', () => {
    for (const file of screens) {
      expect(read(file), `${file} has a colour in it`).not.toMatch(/['"`]#[0-9a-f]{3,8}['"`]|rgba?\(/i)
    }
  })
})

describe('the window', () => {
  it('is dragged by its bar', () => {
    expect(read('WindowBar.tsx')).toMatch(/<header className=.*titlebar.* data-tauri-drag-region>/)
  })

  it('has a bar on every screen that takes the whole of it', () => {
    // The frame draws its own bar, and every page is drawn inside the frame.
    expect(read('Frame.tsx')).toContain('<WindowBar')
    // Everything else the program can show, before a vault is open, is wrapped in a Window, which gives it the bar.
    const app = read('App.tsx')
    const screens = [...app.matchAll(/<(main|VaultScreen)\b/g)]
    expect(screens.length, 'no screen was found in App.tsx').toBeGreaterThan(0)
    for (const screen of screens) {
      const before = app.slice(0, screen.index)
      expect(before.lastIndexOf('<Window>'), `<${screen[1]}> in App.tsx is not inside a Window`).toBeGreaterThan(before.lastIndexOf('</Window>'))
    }
  })

  it('never scrolls as a whole', () => {
    expect(sheets[0].css).toMatch(/html,\nbody \{[^}]*overflow: hidden;[^}]*overscroll-behavior: none;/)
  })
})

describe('motion', () => {
  it('names what it changes, and never changes everything', () => {
    for (const { file, css } of sheets) expect(css, `${file} has transition: all`).not.toMatch(/transition:\s*all\b/)
  })
})
