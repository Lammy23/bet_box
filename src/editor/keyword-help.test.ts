import { describe, expect, it } from 'vitest'
import { edit as v } from './outline-editing.ts'
import { KEYWORD_HELP, KIND_KEYWORDS } from './outline-editing.ts'
import { helpAt, offersKeywords, pickKeyword } from './keyword-help.ts'

describe('keyword help', () => {
  it('has words for every keyword', () => {
    expect([...KEYWORD_HELP.keys()]).toEqual([...KIND_KEYWORDS.keys()])
  })

  it('explains the keyword of the line the caret is on', () => {
    expect(helpAt(v('- a\n- win: shipped'))).toEqual({ kinds: ['win'], pickable: false })
    expect(helpAt(v('- DONE call Sam'))).toEqual({ kinds: ['todo'], pickable: false })
  })

  it('lists them all on a line without one, and stays quiet in code', () => {
    expect(helpAt(v('- '))).toEqual({ kinds: [...KIND_KEYWORDS.keys()], pickable: true })
    expect(helpAt(v('## Plan'))?.pickable).toBe(false)
    expect(helpAt(v('```\n- '))).toBeNull()
  })

  it('a space offers the list on an empty line or an empty item only', () => {
    for (const text of [' ', '    ', '- ', '  - ', '- [ ] ']) expect(offersKeywords(v(text)), JSON.stringify(text)).toBe(true)
    for (const text of ['- a ', 'word ', '- step: ', '```\n ', '## ']) expect(offersKeywords(v(text)), JSON.stringify(text)).toBe(false)
    expect(offersKeywords(v('- ', 0)), 'caret not at the end').toBe(false)
  })

  it('picking writes the keyword and puts the caret after it', () => {
    const picked = (text: string) => pickKeyword(v(text), 'win')
    expect(picked('- ').text).toBe('- win: ')
    expect(picked('  -').text).toBe('  - win: ')
    expect(picked('').text).toBe('- win: ')
    expect(picked(' ').text).toBe('- win: ')
    expect(picked('   ').text).toBe('  - win: ')
    expect(picked('\t ').text).toBe('\t- win: ')
    expect(picked('- w').text).toBe('- win: ')
    expect(picked('- shipped').text).toBe('- win: shipped')
    expect(picked('- ').head).toBe(7)
  })
})
