import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The rules have no interface. Nothing in src/core may import React, the
 * DOM or Tauri, or reach for the page, so that the same rules run in the
 * program, in the command-line tool and in plain Node. This reads the
 * source and fails when that has stopped being true.
 */
const dir = import.meta.dirname
const files = readdirSync(dir).filter((file) => file.endsWith('.ts'))
const sources = files.filter((file) => !file.endsWith('.test.ts'))

describe('src/core', () => {
  it('finds the rules', () => {
    expect(sources).toEqual(expect.arrayContaining(['bet.ts', 'bet-machine.ts', 'durations.ts', 'notes-outline.ts', 'ledger-stats.ts']))
  })

  it('imports nothing but its own files', () => {
    for (const file of files) {
      const imports = [...readFileSync(join(dir, file), 'utf8').matchAll(/\bfrom\s+['"]([^'"]+)['"]|\bimport\s+['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]/g)].map((match) => match[1] ?? match[2] ?? match[3])
      for (const name of imports) {
        const allowed = /^\.\/[\w-]+\.ts$/.test(name) || (file.endsWith('.test.ts') && (name === 'vitest' || name.startsWith('node:')))
        expect(allowed, `${file} imports ${name}`).toBe(true)
      }
    }
  })

  it('never reaches for the page or the shell', () => {
    for (const file of sources) {
      // A name followed by a dot, so that the ledger's rolling `window` is not taken for the page's.
      expect(readFileSync(join(dir, file), 'utf8'), `${file} uses something only a page has`).not.toMatch(/\b(document|window|localStorage|sessionStorage|navigator)\.\w|\bHTMLElement\b|__TAURI/)
    }
  })
})
