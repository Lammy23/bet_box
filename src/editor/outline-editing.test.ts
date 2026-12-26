import { describe, expect, it } from 'vitest'
import {
  completeKeyword,
  edit as v,
  flipCheckbox,
  formatEdit,
  indentLines,
  keywordCompletion,
  outdentLines,
  pressEnter,
  toggleCheckbox,
  toggleHeading,
  toggleKind,
  type Edit,
} from './outline-editing.ts'
import { notesStyleRuns } from './style-runs.ts'

// The cases of test/bets/ui/outline_editing_test.dart, with the same inputs
// and the same expected values, run against the functions the editor's keys
// call. The last Dart case is a Flutter widget test of its text controller
// and has nothing to stand against here: CodeMirror draws the document's own
// text, so what is coloured is what was typed.
const range = (text: string, start: number, end: number): Edit => ({ text, anchor: start, head: end })
const enter = pressEnter

/** The scratchpad from the request that started this feature, tabs and all. */
const example =
  '- step: download capstone repo onto pc\n' +
  '\t- problem: invite expired\n' +
  '\t- step: ask for invite again\n' +
  '\t\t- problem: no reply\n' +
  '\t\t- step: fork repo \n' +
  '\t\t\t- step: check with ai if forking repo on closed source project is okay\n' +
  '\t\t\t- problem: forking gives security issue in the closed source project in the long-run\n' +
  '\t\t\t\t- solution: clone repo instead. make local changes.\n' +
  '\t\t\t\t- step: clone repo\n' +
  '- go through the readme\n' +
  '- step: find a good resource/cheat sheet on dev containers.\n' +
  '-- TODO --> Create complete debug protocol using ai agent'

describe('keyword completion', () => {
  it('letters after a bullet complete to the first kind they start', () => {
    expect(keywordCompletion(v('- s'))?.kind).toBe('step')
    expect(keywordCompletion(v('- s'))?.rest).toBe('tep: ')
    expect(keywordCompletion(v('- so'))?.kind).toBe('solution')
    expect(keywordCompletion(v('  - Pro'))?.rest).toBe('blem: ')
    expect(keywordCompletion(v('- [ ] t'))?.rest).toBe('ODO: ')
    expect(keywordCompletion(v('- step'))?.rest).toBe(': ')
    expect(keywordCompletion(v('- step: clone\n- p'))?.kind).toBe('problem')
    expect(keywordCompletion(v('- s\n- next', 3))?.kind, 'at the end of a middle line').toBe('step')
    expect(keywordCompletion(v('- t'))?.kind, 'TODO comes before try').toBe('todo')
    expect(keywordCompletion(v('- tr'))?.rest).toBe('y: ')
    expect(keywordCompletion(v('- q'))?.kind).toBe('question')
    expect(keywordCompletion(v('- d'))?.kind).toBe('decision')
    expect(keywordCompletion(v('- w'))?.rest).toBe('in: ')
    expect(keywordCompletion(v('- b'))?.rest).toBe('tw: ')
  })

  it('anywhere else Tab is left to indent', () => {
    expect(keywordCompletion(v('s')), 'no bullet').toBeNull()
    expect(keywordCompletion(v('- ')), 'nothing typed yet').toBeNull()
    expect(keywordCompletion(v('- see')), 'not the start of a keyword').toBeNull()
    expect(keywordCompletion(v('- s ')), 'a space ends the word').toBeNull()
    expect(keywordCompletion(v('- step: s')), 'the line has its keyword').toBeNull()
    expect(keywordCompletion(v('- st\n', 3)), 'the caret is inside the word').toBeNull()
    expect(keywordCompletion(v('```\n- s')), 'code stays code').toBeNull()
    expect(keywordCompletion(range('- s', 2, 3)), 'a selection is not a caret').toBeNull()
  })

  it('Tab puts the keyword in place of the letters and the caret after it', () => {
    const value = v('- so\n- next', 4)
    const done = completeKeyword(value, keywordCompletion(value)!)
    expect(done.text).toBe('- solution: \n- next')
    expect(done).toMatchObject({ anchor: 12, head: 12 })
    const box = v('  - [ ] t')
    expect(completeKeyword(box, keywordCompletion(box)!).text).toBe('  - [ ] TODO: ')
  })
})

describe('Enter', () => {
  it('continues the list at the same depth', () => {
    const after = enter(v('  - step: clone repo'))
    expect(after.text).toBe('  - step: clone repo\n  - ')
    expect(after.head).toBe(after.text.length)
  })

  it('on an empty item steps out one level, then out of the list', () => {
    const once = enter(v('- a\n  - '))
    expect(once.text).toBe('- a\n- ')
    expect(once.head).toBe(once.text.length)
    const twice = enter(once)
    expect(twice.text).toBe('- a\n')
  })

  it('counts numbers up and carries an empty checkbox', () => {
    expect(enter(v('1. one')).text).toBe('1. one\n2. ')
    expect(enter(v('- [x] done')).text).toBe('- [x] done\n- [ ] ')
  })

  it('in the middle of a line moves the rest onto a new item', () => {
    const after = enter(v('- alpha beta', 7))
    expect(after.text).toBe('- alpha\n- beta')
    expect(after.head).toBe(10)
  })

  it('after plain indented text keeps the indent; after plain text does nothing', () => {
    expect(enter(v('  note')).text).toBe('  note\n  ')
    expect(enter(v('note')).text).toBe('note\n')
  })

  it('a paste of several lines is left alone', () => {
    const after = formatEdit(v('- a'), v('- a\nb\nc'))
    expect(after.text).toBe('- a\nb\nc')
  })
})

it('tabs become two spaces and the caret follows', () => {
  const after = formatEdit(v(''), v('\t\t- x'))
  expect(after.text).toBe('    - x')
  expect(after.head).toBe(7)
})

describe('indent and outdent', () => {
  it('move every selected line and keep the selection on the same text', () => {
    const text = '- a\n- b\n- c'
    const indented = indentLines(range(text, 2, 6))
    expect(indented.text).toBe('  - a\n  - b\n- c')
    expect(indented).toMatchObject({ anchor: 4, head: 10 })
    const back = outdentLines(indented)
    expect(back.text).toBe(text)
    expect(back).toMatchObject({ anchor: 2, head: 6 })
  })

  it('a selection ending just after a newline leaves the next line alone', () => {
    expect(indentLines(range('- a\n- b', 0, 4)).text).toBe('  - a\n- b')
  })

  it('outdent stops at the margin', () => {
    expect(outdentLines(v('- a')).text).toBe('- a')
    expect(outdentLines(v(' - a')).text).toBe('- a')
  })
})

describe('toggleKind', () => {
  it('adds, replaces and removes the keyword of the caret line', () => {
    let value = v('- fork repo')
    value = toggleKind(value, 'step')
    expect(value.text).toBe('- step: fork repo')
    expect(value.head).toBe(value.text.length)
    value = toggleKind(value, 'problem')
    expect(value.text).toBe('- problem: fork repo')
    value = toggleKind(value, 'problem')
    expect(value.text).toBe('- fork repo')
  })

  it('gives a bare line a bullet and fills an empty one', () => {
    expect(toggleKind(v('clone it'), 'solution').text).toBe('- solution: clone it')
    const empty = toggleKind(v('- a\n  - '), 'todo')
    expect(empty.text).toBe('- a\n  - TODO: ')
    expect(empty.head).toBe(empty.text.length)
  })

  it('works on the line holding the caret only, and on shouted keywords', () => {
    const value = toggleKind(v('- one\n- two', 2), 'step')
    expect(value.text).toBe('- step: one\n- two')
    expect(toggleKind(v('-- TODO --> call Sam'), 'todo').text).toBe('-- call Sam')
  })
})

describe('long-form tools', () => {
  it('the heading tool makes the caret line a section and back', () => {
    let value = toggleHeading(v('- Links'))
    expect(value.text).toBe('## Links')
    expect(value.head).toBe(value.text.length)
    value = toggleHeading(value)
    expect(value.text).toBe('Links')
    expect(toggleHeading(v('one\ntwo', 5)).text).toBe('one\n## two')
  })

  it('the checkbox tool adds and removes a box, bulleting a bare line', () => {
    expect(toggleCheckbox(v('- call Sam')).text).toBe('- [ ] call Sam')
    expect(toggleCheckbox(v('- TODO: call Sam')).text).toBe('- [ ] TODO: call Sam')
    expect(toggleCheckbox(v('call Sam')).text).toBe('- [ ] call Sam')
    expect(toggleCheckbox(v('-')).text).toBe('- [ ] ')
    expect(toggleCheckbox(v('## Plan')).text).toBe('- [ ] Plan')
    const removed = toggleCheckbox(v('  - [x] done'))
    expect(removed.text).toBe('  - done')
    expect(removed.head).toBe(removed.text.length)
  })

  it('a tap on a drawn box ticks or unticks that line only', () => {
    const text = '- [ ] one\n- two\n```\n- [ ] code\n```'
    expect(flipCheckbox(v(text), 0).text).toBe(text.replace('[ ]', '[x]'))
    expect(flipCheckbox(v('- [x] one'), 0).text).toBe('- [ ] one')
    expect(flipCheckbox(v(text), 1).text, 'no box on that line').toBe(text)
    expect(flipCheckbox(v(text), 3).text, 'a box in code is code').toBe(text)
    expect(flipCheckbox(v(text), 99).text).toBe(text)
  })
})

it('the editor colouring never overlaps and stays inside the text', () => {
  const longForm = '## How to run it\n' + '```bash\n' + '- step: not a step\n' + '```\n' + '> keep *it* simple\n' + '---\n' + '- see https://x.y and _this_'
  for (const text of [example, longForm]) {
    const runs = notesStyleRuns(text)
    expect(runs.length).toBeGreaterThan(0)
    let last = 0
    for (const run of runs) {
      expect(run.start).toBeGreaterThanOrEqual(last)
      expect(run.end).toBeGreaterThan(run.start)
      expect(run.end).toBeLessThanOrEqual(text.length)
      last = run.end
    }
  }
})

it('colours each part of a line by what it is', () => {
  const styled = (text: string) => notesStyleRuns(text).map((run) => `${text.slice(run.start, run.end)}=${run.style}`)
  expect(styled('- step: clone')).toEqual(['-=n-muted', 'step: =n-keyword n-kind-step'])
  expect(styled('- try: again')).toEqual(['-=n-muted', 'try: =n-keyword n-kind-attempt'])
  expect(styled('- btw: renew')).toEqual(['-=n-muted', 'btw: =n-keyword n-kind-btw'])
  expect(styled('- next: tests in 30m')).toEqual(['-=n-muted', 'next: =n-keyword n-kind-next'])
  expect(styled('- [x] TODO: call')).toEqual(['-=n-muted', '[x]=n-box n-box-done', 'TODO: =n-keyword n-muted', 'call=n-done'])
  expect(styled('## Links')).toEqual(['## =n-muted', 'Links=n-heading'])
  expect(styled('see **this**')).toEqual(['**=n-muted', 'this=n-bold', '**=n-muted'])
  expect(styled('```\n- step: x\n```')).toEqual(['```=n-muted', '- step: x=n-code', '```=n-muted'])
})
