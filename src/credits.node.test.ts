import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FONTS, MADE_WITH } from './app/credits.ts'

// The first promise: anything bundled under another licence is named with its licence.
const root = join(import.meta.dirname, '..')
const list = readFileSync(join(root, 'THIRD-PARTY.md'), 'utf8')
const rows = [...list.matchAll(/^\| (\S+) \| (\S+) \| (.+) \|$/gm)].filter((row) => row[1] !== 'Name' && row[1] !== '---')
const named = new Set(MADE_WITH.flatMap((credit) => credit.spdx))

/** Whether About names enough of a licence expression: one choice in each part that has to be met. */
function covered(expression: string): boolean {
  return expression
    .replace(/[()]/g, '')
    .split(/\s+AND\s+/)
    .every((part) => part.split(/\s+OR\s+|\s*\/\s*/).some((id) => named.has(id.trim())))
}

describe('what ships with the program', () => {
  it('lists every dependency of the window in THIRD-PARTY.md (npm run licences writes it)', () => {
    const dependencies = Object.keys(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).dependencies)
    const listed = new Set(rows.map((row) => row[1]))
    expect(dependencies.filter((name) => !listed.has(name))).toEqual([])
  })

  it('lists the Rust crates too', () => {
    expect(rows.some((row) => row[1] === 'tauri')).toBe(true)
  })

  it('names in About every licence THIRD-PARTY.md holds', () => {
    expect(rows.filter((row) => !covered(row[3])).map((row) => `${row[1]}: ${row[3]}`)).toEqual([])
  })

  it('names in About every font that ships', () => {
    const fonts = rows.filter((row) => row[1].startsWith('@fontsource'))
    expect(fonts.length).toBe(FONTS.length)
    const words = (name: string) => name.toLowerCase().replace(/[^a-z]/g, '')
    for (const font of fonts) expect(FONTS.map(words), font[1]).toContain(words(font[1].split('/')[1]))
  })
})
