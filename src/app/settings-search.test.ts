import { describe, expect, it } from 'vitest'
import { findSettings } from './settings-search.ts'

const labels = (query: string) => findSettings(query).map((entry) => entry.label)

describe('the search in Settings', () => {
  it('finds nothing for nothing typed', () => {
    expect(findSettings('')).toEqual([])
    expect(findSettings('   ')).toEqual([])
  })

  it('has nothing about agents', () => {
    expect(labels('mcp')).toEqual([])
    expect(labels('agent')).toEqual([])
  })

  it('finds a setting by its own words, in any case', () => {
    expect(labels('longest')).toEqual(['Longest bet'])
    expect(labels('ZOOM')).toEqual(['Zoom'])
  })

  it('finds a setting by the words it might be looked for by', () => {
    expect(labels('max')).toEqual(['Live projects at once'])
    expect(labels('max projects')).toEqual(['Live projects at once'])
    expect(labels('opacity')).toEqual(['How solid it is at rest'])
    expect(labels('dark')).toEqual(['Colours'])
  })

  it('finds every setting of a section by its name', () => {
    expect(labels('pill')).toEqual(['When the pill shows', 'How solid it is at rest', 'Where it sits'])
  })

  it('needs every word typed', () => {
    expect(labels('sound zoom')).toEqual([])
  })

  it('forgives a letter wrong in a label', () => {
    expect(labels('longset bet')).toContain('Longest bet')
  })
})
