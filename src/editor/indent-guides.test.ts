import { describe, expect, it } from 'vitest'
import { indentGuides } from './indent-guides.ts'

const depths = (text: string) => indentGuides(text).map((line) => line.depth)
const widened = (text: string) => indentGuides(text).map((line) => line.levels.map(([from, to]) => text.split('\n')[line.index].slice(from, to)))

describe('indent guides', () => {
  it('give each level its own stretch of the indent', () => {
    expect(depths('- a\n  - b\n    - c\n- d')).toEqual([0, 1, 2, 0])
    expect(widened('- a\n  - b\n    - c')).toEqual([[], ['  '], ['  ', '  ']])
  })

  it('count each tab, and each two spaces, as a level', () => {
    expect(widened('- a\n    - b\n\t\t- c')).toEqual([[], ['  ', '  '], ['\t', '\t']])
  })

  it('widen the first line when Tab moves it, with nothing above', () => {
    expect(depths('  - x')).toEqual([1])
    expect(widened('  - x')).toEqual([['  ']])
  })

  it('add a level for every Tab, even past the line above', () => {
    expect(depths('- a\n  - x\n- a\n    - x')).toEqual([0, 1, 0, 2])
    expect(widened('- a\n      - x')[1]).toEqual(['  ', '  ', '  '])
  })

  it('widen an indented empty line, as Tab leaves it', () => {
    expect(widened('- a\n  ')[1]).toEqual(['  '])
  })

  it('run through an empty line inside a branch, and stop after its end', () => {
    expect(depths('- a\n  - b\n\n  - c')).toEqual([0, 1, 1, 1])
    expect(depths('- a\n  - b\n\n- c')).toEqual([0, 1, 0, 0])
  })

  it('keep a code block at the level of its fence, with its own indent as typed', () => {
    const text = '- a\n  ```\n      x\n  ```'
    expect(depths(text)).toEqual([0, 1, 1, 1])
    expect(widened(text)[2]).toEqual(['  '])
  })
})
