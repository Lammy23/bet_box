import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (file: string) => readFileSync(join(import.meta.dirname, file), 'utf8')

describe('the index the search in Settings reads', () => {
  it('knows every setting by the label Settings shows it with', () => {
    const panel = read('SettingsPanel.tsx')
    const labels = [...read('settings-search.ts').matchAll(/label: ("[^"]+"|'[^']+')/g)].map((match) => match[1].slice(1, -1))
    expect(labels.length).toBeGreaterThan(15)
    for (const label of labels) expect(panel, label).toContain(`label=${JSON.stringify(label)}`)
  })
})
