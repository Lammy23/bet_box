import { expect, it } from 'vitest'
import {
  describeSummary,
  kindWord,
  linesForPool,
  linesOf,
  nextBetIn,
  notesPeek,
  openTodos,
  parseInline,
  parseNotes,
  plainInline,
  summariseNotes,
  summaryIsEmpty,
  withLearned,
} from './notes-outline.ts'
import { duration } from './time.ts'

// The cases of test/bets/domain/notes_outline_test.dart, with the same inputs and the same expected values.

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

const one = (text: string) => {
  const lines = parseNotes(text)
  expect(lines).toHaveLength(1)
  return lines[0]
}

it('reads the example outline: the depth and kind of every line', () => {
  const lines = parseNotes(example)
  expect(lines.map((l) => l.depth)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4, 0, 0, 0])
  expect(lines.map((l) => l.kind)).toEqual(['step', 'problem', 'step', 'problem', 'step', 'step', 'problem', 'solution', 'step', 'plain', 'step', 'todo'])
  expect(lines.every((l) => l.hasBullet)).toBe(true)
  expect(lines[7].body).toBe('clone repo instead. make local changes.')
  expect(lines[11].marker).toBe('--')
  expect(lines[11].body).toBe('Create complete debug protocol using ai agent')
  expect(openTodos(example)).toEqual(['Create complete debug protocol using ai agent'])
})

it('offsets point back into the whole text', () => {
  for (const line of parseNotes(example)) {
    expect(example.slice(line.offset, line.offset + line.raw.length)).toBe(line.raw)
  }
})

it('two-space, four-space and tab indents nest the same way', () => {
  for (const unit of ['  ', '    ', '\t']) {
    const text = `- a\n${unit}- b\n${unit}${unit}- c\n${unit}- d\n- e`
    expect(
      parseNotes(text).map((l) => l.depth),
      `indent "${unit}"`,
    ).toEqual([0, 1, 2, 1, 0])
  }
  expect(
    parseNotes('- a\n\n  - b').map((l) => l.depth),
    'blank lines keep the level',
  ).toEqual([0, 0, 1])
})

it('checkboxes, DONE, headings and words that only look like keywords', () => {
  const ticked = one('- [x] write the intro')
  expect(ticked.hasCheckbox).toBe(true)
  expect(ticked.checked).toBe(true)
  expect(ticked.kind).toBe('plain')
  expect(ticked.body).toBe('write the intro')

  const openBox = one('- [ ] TODO: call Sam')
  expect(openBox.checked).toBe(false)
  expect(openBox.isOpenTodo).toBe(true)

  const done = one('- DONE: ship it')
  expect(done.kind).toBe('todo')
  expect(done.isOpenTodo).toBe(false)

  expect(one('# Plan').kind).toBe('heading')
  expect(one('# Plan').body).toBe('Plan')
  expect(one('- Problem: case does not matter').kind).toBe('problem')
  expect(one('step: no bullet needed').kind).toBe('step')
  expect(one('- todo list for later').kind, 'lower-case todo needs a colon').toBe('plain')
  expect(one('- steps to reproduce').kind).toBe('plain')
  expect(one('-5 degrees outside').hasBullet).toBe(false)
  expect(one('--- a rule').hasBullet).toBe(false)
  expect(one('1. first').marker).toBe('1.')
})

it('the summary counts each kind', () => {
  expect(describeSummary(summariseNotes(example))).toBe('6 steps · 3 problems · 1 solution · 1 TODO')
  expect(summaryIsEmpty(summariseNotes('just words'))).toBe(true)
  expect(describeSummary(summariseNotes(null))).toBe('')
})

it('inline markdown splits into runs that cover the text exactly', () => {
  const text = 'see **this** and `code` at [docs](https://x.y) TODO'
  const runs = parseInline(text)
  expect(runs.map((r) => r.kind)).toEqual(['text', 'bold', 'text', 'code', 'text', 'link', 'text', 'todoWord'])
  expect(runs.map((r) => text.slice(r.start, r.end)).join('')).toBe(text)
  const link = runs.find((r) => r.kind === 'link')!
  expect(text.slice(link.innerStart, link.innerEnd)).toBe('docs')
  expect(link.url).toBe('https://x.y')
  expect(parseInline('')).toEqual([])
})

it('italics and bare addresses, but not snake_case or arithmetic', () => {
  const kinds = (text: string) =>
    parseInline(text)
      .map((r) => r.kind)
      .join(' ')
  expect(kinds('a *b* c')).toBe('text italic text')
  expect(kinds('a _b_ c')).toBe('text italic text')
  expect(kinds('**bold** then *it*')).toBe('bold text italic')
  expect(kinds('call snake_case_name')).toBe('text')
  expect(kinds('2 * 3 * 4')).toBe('text')

  const urls = parseInline('see https://x.y/a_b, then (https://z.w).')
    .filter((r) => r.kind === 'url')
    .map((r) => r.url)
  expect(urls, 'closing punctuation is not part of it').toEqual(['https://x.y/a_b', 'https://z.w'])
  const linkOnly = parseInline('[docs](https://x.y)')
  expect(linkOnly, 'a link is read once').toHaveLength(1)
  expect(linkOnly[0].kind).toBe('link')
  expect(plainInline('**Run** `make` at [docs](https://x.y) or https://z.w')).toBe('Run make at docs or https://z.w')
})

it('fenced code is code, whatever it looks like', () => {
  const text = '- step: deploy\n' + '  ```bash\n' + '  - step: not a step\n' + '  # not a heading\n' + '\n' + '  ```\n' + '- TODO: after'
  const lines = parseNotes(text)
  expect(lines.map((l) => l.code)).toEqual([false, true, true, true, true, true, false])
  expect(lines.map((l) => l.fence)).toEqual([false, true, false, false, false, true, false])
  expect(
    lines.map((l) => l.depth),
    'a block sits under its item',
  ).toEqual([0, 1, 1, 1, 1, 1, 0])
  expect(lines[1].fenceInfo).toBe('bash')
  expect(lines[2].hasBullet).toBe(false)
  expect(lines[2].kind).toBe('plain')
  expect(lines[3].headingLevel).toBe(0)
  expect(lines[6].kind, 'the block ends at its closing fence').toBe('todo')

  expect(openTodos('```\n- TODO: in a snippet\n```')).toEqual([])
  expect(parseNotes('```\nnever closed\n- step: x').every((l) => l.code)).toBe(true)
  expect(one('```inline```').code, 'backticks on both sides are inline code').toBe(false)
})

it('heading levels, rules and quotes', () => {
  expect(one('# Plan').headingLevel).toBe(1)
  expect(one('### Deep').headingLevel).toBe(3)
  expect(one('- # not a heading').headingLevel).toBe(0)
  expect(one('#hashtag').headingLevel).toBe(0)
  for (const rule of ['---', '***', '___', '- - -', ' * * * ']) {
    expect(one(rule).isRule, rule).toBe(true)
  }
  expect(one('--').isRule).toBe(false)
  expect(one('-- TODO --> x').isRule).toBe(false)
  const quote = one('> keep the API stable')
  expect(quote.isQuote).toBe(true)
  expect(quote.quoted).toBe('keep the API stable')
  expect(one('- > not a quote').isQuote).toBe(false)
})

it('a peek shows the headings, or else the first line', () => {
  expect(notesPeek('## How to run it\n- `npm run dev`\n## Links\n## **Decisions**')).toBe('How to run it · Links · Decisions')
  expect(notesPeek('\n- problem: build fails on *Windows*\n- more')).toBe('build fails on Windows')
  expect(notesPeek('---\n> keep it simple')).toBe('keep it simple')
  expect(notesPeek('```\ncode only\n```')).toBe('')
  expect(notesPeek(null)).toBe('')
})

it('every kind has its keyword, try included', () => {
  const notes =
    '- problem: login 401s\n' +
    '  - try: clear the cookies\n' +
    '    - Result: still 401\n' +
    '  - solution: refresh the token\n' +
    '- next: write the tests in 30m\n' +
    '- question: why five minutes?\n' +
    '- idea: a token health check\n' +
    '- decision: keep sessions short\n' +
    '- learned: tokens expire in 5m\n' +
    '- win: green build'
  expect(parseNotes(notes).map((line) => line.kind)).toEqual(['problem', 'attempt', 'result', 'solution', 'next', 'question', 'idea', 'decision', 'learned', 'win'])
  expect(one('- try: again').body).toBe('again')
  expect(kindWord('attempt')).toBe('try')
  expect(kindWord('todo')).toBe('TODO')
  expect(kindWord('question')).toBe('question')
  expect(linesOf(notes, 'question')).toEqual(['why five minutes?'])
  expect(describeSummary(summariseNotes(notes))).toBe('1 problem · 1 solution · 1 question · 1 win')
})

it('btw marks a side task, apart from the bet', () => {
  const notes = '- btw: renew the domain\n  - [x] BTW: already sent\n- [ ] Btw : water the plants\n- btw no colon'
  expect(parseNotes(notes).map((line) => line.kind)).toEqual(['btw', 'btw', 'btw', 'plain'])
  expect(kindWord('btw')).toBe('btw')
  expect(linesOf(notes, 'btw'), 'the ticked one is done').toEqual(['renew the domain', 'water the plants'])
  expect(openTodos(notes), "a side task is not one of the bet's TODOs").toEqual([])
  expect(describeSummary(summariseNotes(notes))).toBe('2 btw')
  expect(summaryIsEmpty(summariseNotes(notes))).toBe(false)
})

it('a side task is not offered to the pool', () => {
  expect(linesForPool('- btw: use the bathroom', false)).toEqual([])
  expect(linesForPool('- btw: use the bathroom\n- TODO: write it up', false)).toEqual([{ kind: 'todo', words: 'write it up' }])
})

it('offers the pool TODOs, questions, the next bet and ideas, in that order', () => {
  const notes = '- idea: a dark mode\n- next: ship it in 30m\n- question: why?\n- TODO: write it up'
  const offered = [
    { kind: 'todo', words: 'write it up' },
    { kind: 'question', words: 'why?' },
    { kind: 'next', words: 'ship it' },
    { kind: 'idea', words: 'a dark mode' },
  ]
  expect(linesForPool(notes, false)).toEqual(offered)
  expect(linesForPool(notes, true), 'a project holds the next bet itself').toEqual(offered.filter((line) => line.kind !== 'next'))
})

it('a next line proposes the next bet, with its estimate when it ends in one', () => {
  expect(nextBetIn('- next: write the tests in 30m')).toEqual({ text: 'write the tests', estimate: duration({ minutes: 30 }) })
  expect(nextBetIn('- next: log in to the server'), '"in" without an estimate after it is part of the words').toEqual({ text: 'log in to the server', estimate: null })
  expect(nextBetIn('- next: tidy up in 1h 30m')).toEqual({ text: 'tidy up', estimate: duration({ hours: 1, minutes: 30 }) })
  expect(nextBetIn('- next: first\n- next: second in 20m')?.text, 'the last one wins').toBe('second')
  expect(nextBetIn('- [x] next: done already'), 'a ticked one is spent').toBeNull()
  expect(nextBetIn('- step: no next here')).toBeNull()
  expect(nextBetIn('- next: tidy up in 30'), 'a plain number is still minutes here').toEqual({ text: 'tidy up', estimate: duration({ minutes: 30 }) })
  expect(nextBetIn('- next: write it in half an hour')).toEqual({ text: 'write it', estimate: duration({ minutes: 30 }) })
  expect(nextBetIn('- next: write it in 1.5 hours')).toEqual({ text: 'write it', estimate: duration({ minutes: 90 }) })
})

it('lessons join the Learned section, which starts at the end when there is none', () => {
  expect(withLearned(null, ['tokens expire'])).toBe('## Learned\n- learned: tokens expire')
  expect(withLearned('## Links\n- repo\n', ['a', 'b'])).toBe('## Links\n- repo\n\n## Learned\n- learned: a\n- learned: b')
  expect(withLearned('## Learned\n- learned: old\n\n## Links\n- repo', ['new']), 'added at the end of the section, before the blank line and the next heading').toBe(
    '## Learned\n- learned: old\n- learned: new\n\n## Links\n- repo',
  )
  expect(withLearned('# Rocket\n## Learned\n- learned: old\n### Detail\n- x', ['new']), 'a deeper heading is still inside the section').toBe(
    '# Rocket\n## Learned\n- learned: old\n### Detail\n- x\n- learned: new',
  )
})
