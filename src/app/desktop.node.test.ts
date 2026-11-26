import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { componentColours, fontFamilies, layoutTransitions, listProblems, literalColours, pointerCursor, remoteRequests, type Source, transitionAll, unnamedIconButtons, windowPermissions, windowScroll } from './checks.ts'

/**
 * The rules that make this a desktop program and not a page, and the ones
 * that keep its colours and fonts in the theme. They are written down in the
 * lammy-10k skill, and most are checked by checks.ts beside this file. The
 * few below them are this program's own.
 */
const root = join(import.meta.dirname, '../..')
const dir = join(import.meta.dirname, '.')
const read = (file: string) => readFileSync(join(dir, file), 'utf8')

function filesUnder(path: string): string[] {
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? filesUnder(join(path, entry.name)) : [join(path, entry.name)]))
}
const source = (path: string): Source => ({ file: relative(root, path).replaceAll('\\', '/'), text: readFileSync(path, 'utf8') })
const all = filesUnder(join(root, 'src'))
  .filter((path) => !/\.test\.ts$/.test(path))
  .map(source)
const sheets = all.filter(({ file }) => file.endsWith('.css'))
const scripts = all.filter(({ file }) => /\.(ts|tsx)$/.test(file))
const pages = ['index.html', 'pill.html'].map((file) => source(join(root, file)))
const capability = (name: string) => source(join(root, 'src-tauri/capabilities', `${name}.json`))
const none = (problems: ReturnType<typeof literalColours>) => expect(listProblems(problems)).toEqual([])

describe('the house rules', () => {
  it('finds the stylesheets and the scripts', () => {
    expect(sheets.map(({ file }) => file)).toEqual(expect.arrayContaining(['src/app/styles.css', 'src/pill/pill.css', 'src/lammy-kit/icons.css', 'src/lammy-kit/theme.css']))
    expect(scripts.length).toBeGreaterThan(20)
  })

  // The themes are data: theme.ts is where their colours are written.
  it('names colour only in the theme tokens', () => none([...literalColours(sheets), ...componentColours(scripts.filter(({ file }) => file !== 'src/theme.ts' && file !== 'src/lammy-kit/theme.ts'))]))
  it('names fonts only in the font tokens', () => none(fontFamilies(sheets, scripts)))
  it('has the pointing hand on links to the web and nothing else', () => none(pointerCursor(sheets, /^\.link\b/)))
  it('names what a transition changes', () => none(transitionAll(sheets)))
  it('animates no size and no place', () => none(layoutTransitions(sheets)))
  it('never scrolls the window as a whole', () => none(windowScroll(sheets)))
  it('asks nothing of another machine', () => none(remoteRequests([...all, ...pages])))

  // The check above reads the source. The window's own policy refuses a request to another machine at run time, whatever asks for it.
  it('has a window that refuses requests to other machines', () => {
    const csp: Record<string, string> = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8')).app.security.csp
    expect(csp['default-src']).toBe("'self'")
    for (const [directive, sources] of Object.entries(csp)) expect(sources, directive).not.toMatch(/https?:\/\/(?!ipc\.localhost\b)|\*|wss?:/)
  })
  it('gives every icon button a name', () => none(unnamedIconButtons(scripts)))

  it('has a permission for every window command each window calls', () => {
    const pill = scripts.filter(({ file }) => file.startsWith('src/pill/'))
    const column = scripts.filter(({ file }) => !file.startsWith('src/pill/'))
    none([...windowPermissions(capability('default'), column), ...windowPermissions(capability('pill'), pill)])
  })
})

describe('the window', () => {
  it('is dragged by its bar', () => {
    expect(read('../lammy-kit/WindowBar.tsx')).toMatch(/<header className=.*titlebar.* data-tauri-drag-region>/)
  })

  it('has a bar on every screen that takes the whole of it', () => {
    // The frame draws its own bar, and every page is drawn inside the frame.
    expect(read('Frame.tsx')).toContain('<KitFrame')
    expect(read('../lammy-kit/Frame.tsx')).toContain('<WindowBar')
    // Everything else the program can show, before a vault is open, is wrapped in a Window, which gives it the bar.
    const app = read('App.tsx')
    const screens = [...app.matchAll(/<(main|VaultScreen)\b/g)]
    expect(screens.length, 'no screen was found in App.tsx').toBeGreaterThan(0)
    for (const screen of screens) {
      const before = app.slice(0, screen.index)
      expect(before.lastIndexOf('<Window>'), `<${screen[1]}> in App.tsx is not inside a Window`).toBeGreaterThan(before.lastIndexOf('</Window>'))
    }
  })

  it('has a button for Settings in its bar', () => {
    expect(read('Frame.tsx')).toMatch(/aria-label="Settings".*\n\s*<Icon name="settings" \/>/)
  })
})
