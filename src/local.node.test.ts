import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Promise 2 of the house rules: the program makes no request to anything
 * but this machine. These read the source and fail when a page, a stylesheet
 * or a script has been given a way to ask for something from outside.
 */
const root = join(import.meta.dirname, '..')
const src = join(root, 'src')

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? filesUnder(path) : [path]
  })
}

const name = (path: string) => relative(root, path).replaceAll('\\', '/')
const sources = filesUnder(src).filter((path) => /\.(ts|tsx|css)$/.test(path) && !/\.test\.ts$/.test(path))

describe('nothing is asked of another machine', () => {
  it('finds the source', () => {
    expect(sources.map(name)).toEqual(expect.arrayContaining(['src/main.tsx', 'src/app/styles.css']))
  })

  it.each(['index.html', 'pill.html'])('loads no script, stylesheet, font or picture from an address in %s', (file) => {
    const page = readFileSync(join(root, file), 'utf8')
    const loaded = [...page.matchAll(/\b(?:src|href)\s*=\s*["']([^"']*)["']/g)].map((match) => match[1])
    expect(loaded.length).toBeGreaterThan(0)
    for (const address of loaded) expect(address, `${file} loads ${address}`).toMatch(/^\/(?!\/)/)
  })

  it('names no address in a stylesheet', () => {
    for (const path of sources.filter((file) => file.endsWith('.css'))) {
      expect(readFileSync(path, 'utf8'), `${name(path)} reaches for an address`).not.toMatch(/https?:|url\(\s*["']?\/\/|@import/i)
    }
  })

  it('has no call that sends or fetches', () => {
    const calls = /\bfetch\s*\(|XMLHttpRequest|\bWebSocket\b|\bEventSource\b|sendBeacon|\bimport\s*\(\s*["'`]https?:/
    // The checks of the house rules (src/app/checks.ts) name these calls in order to look for them, and are never run in the program.
    for (const path of sources.filter((file) => !file.endsWith('.css') && name(file) !== 'src/app/checks.ts')) {
      expect(readFileSync(path, 'utf8'), `${name(path)} can make a request`).not.toMatch(calls)
    }
  })
})
