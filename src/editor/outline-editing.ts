import { type NoteKind, type NoteLine, parseNotes } from '../core/notes-outline.ts'

/**
 * Edits on the scratchpad's text that make writing an outline fast: Enter
 * continues the list, Tab and Shift+Tab move lines in and out, and Tab
 * finishes a keyword begun after a bullet. Each is a plain function from
 * the text and where the caret is to the text and caret after it, so the
 * editor's keys are these and nothing else.
 */

/** The text of a scratchpad and its selection. With nothing selected, `anchor` and `head` are both the caret. */
export interface Edit {
  text: string
  anchor: number
  head: number
}

/** The text with the caret at `caret`, or at its end. */
export function edit(text: string, caret: number = text.length): Edit {
  return { text, anchor: caret, head: caret }
}

/** One level of indentation. Spaces and not a tab, so every level shows the same width everywhere the notes are drawn. */
export const INDENT = '  '

/**
 * What Tab writes for each kind, in the order completion tries them:
 * `- s` is a step, `- t` a TODO, `- tr` a try.
 */
export const KIND_KEYWORDS: ReadonlyMap<NoteKind, string> = new Map([
  ['step', 'step: '],
  ['problem', 'problem: '],
  ['solution', 'solution: '],
  ['todo', 'TODO: '],
  ['attempt', 'try: '],
  ['result', 'result: '],
  ['next', 'next: '],
  ['question', 'question: '],
  ['idea', 'idea: '],
  ['decision', 'decision: '],
  ['learned', 'learned: '],
  ['win', 'win: '],
  ['btw', 'btw: '],
])

/** What each keyword is for, as the tooltip says it. Kept beside what writes them. */
export const KEYWORD_HELP: ReadonlyMap<NoteKind, string> = new Map([
  ['step', 'Something you are doing to move the bet on.'],
  ['problem', 'What is in the way.'],
  ['solution', 'What fixed a problem.'],
  ['todo', 'Still to do. Open ones are offered to the pool when the bet ends. DONE ticks one off.'],
  ['attempt', 'An attempt, when you are not sure it will work.'],
  ['result', 'What came of a try.'],
  ['next', "The next bet. “in 30m” at the end is its estimate. It is proposed when this one ends."],
  ['question', 'Something to find out. Offered to the pool when the bet ends.'],
  ['idea', 'For later. You can send it to the pool when the bet ends.'],
  ['decision', 'What you chose, so you do not argue it again.'],
  ['learned', "A lesson. On a project's bet, you can keep it in the project's notes."],
  ['win', 'Something that went well. Shown again when the bet ends.'],
  ['btw', 'A side task, not part of this bet. Offered to the pool when the bet ends.'],
])

const start = (value: Edit) => Math.min(value.anchor, value.head)
const end = (value: Edit) => Math.max(value.anchor, value.head)

function lineStart(text: string, offset: number): number {
  return offset <= 0 ? 0 : text.lastIndexOf('\n', offset - 1) + 1
}

/** How many leading characters make up one level of indent at `at`. */
function indentToRemove(text: string, at: number): number {
  if (text[at] === '\t') return 1
  let count = 0
  while (count < INDENT.length && text[at + count] === ' ') count++
  return count
}

/**
 * Replaces `removed` characters at `at` with `inserted`. A caret at or after
 * the edit moves with the text. One inside the removed part lands at the
 * end of what was put in.
 */
function replace(value: Edit, at: number, removed: number, inserted: string): Edit {
  const map = (offset: number) => {
    if (offset < at) return offset
    if (offset >= at + removed) return offset - removed + inserted.length
    return at + inserted.length
  }
  return { text: value.text.slice(0, at) + inserted + value.text.slice(at + removed), anchor: map(value.anchor), head: map(value.head) }
}

/** The line holding the caret, read, with where it starts and ends in the text. */
export function caretLine(value: Edit): { line: NoteLine; start: number; end: number } {
  const from = lineStart(value.text, Math.min(Math.max(value.head, 0), value.text.length))
  const newline = value.text.indexOf('\n', from)
  const to = newline === -1 ? value.text.length : newline
  return { line: parseNotes(value.text.slice(from, to))[0], start: from, end: to }
}

/** Indents every line the selection touches. */
export function indentLines(value: Edit): Edit {
  return shiftLines(value, true)
}

/** Outdents every line the selection touches by one level, if it has one. */
export function outdentLines(value: Edit): Edit {
  return shiftLines(value, false)
}

function shiftLines(value: Edit, indent: boolean): Edit {
  const { text } = value
  let to = end(value)
  // A selection of whole lines ends just after a line break. The line after it is not part of it.
  if (to > start(value) && text[to - 1] === '\n') to--

  const starts: number[] = []
  let from = lineStart(text, start(value))
  for (;;) {
    starts.push(from)
    const newline = text.indexOf('\n', from)
    if (newline === -1 || newline + 1 > to) break
    from = newline + 1
  }

  // Where, and how many characters were added or taken away there.
  const edits: [at: number, delta: number][] = []
  let shifted = ''
  let cursor = 0
  for (const at of starts) {
    shifted += text.slice(cursor, at)
    if (indent) {
      shifted += INDENT
      edits.push([at, INDENT.length])
      cursor = at
    } else {
      const remove = indentToRemove(text, at)
      edits.push([at, -remove])
      cursor = at + remove
    }
  }
  shifted += text.slice(cursor)

  const map = (offset: number) => {
    let moved = offset
    for (const [at, delta] of edits) {
      if (delta > 0) {
        if (offset >= at) moved += delta
      } else if (delta < 0) {
        const removedEnd = at - delta
        if (offset >= removedEnd) moved += delta
        else if (offset > at) moved -= offset - at
      }
    }
    return moved
  }
  return { text: shifted, anchor: map(value.anchor), head: map(value.head) }
}

/**
 * Makes the caret's line a `kind`, in place of another kind, or plain again
 * when it already is one. A line without a bullet gets one.
 */
export function toggleKind(value: Edit, kind: NoteKind): Edit {
  const { line, start: from } = caretLine(value)
  const keyword = KIND_KEYWORDS.get(kind) ?? ''
  if (line.hasKeyword && line.kind === kind) return replace(value, from + line.keywordStart, line.keywordEnd - line.keywordStart, '')
  if (line.hasKeyword && line.kind !== 'heading') return replace(value, from + line.keywordStart, line.keywordEnd - line.keywordStart, keyword)
  if (line.hasBullet || line.kind === 'heading') return replace(value, from + line.bodyStart, 0, keyword)
  return replace(value, from + line.indentEnd, 0, `- ${keyword}`)
}

/** Makes the caret's line a section heading, or plain text again when it already is one. A heading has no bullet, so the line loses its own. */
export function toggleHeading(value: Edit): Edit {
  const { line, start: from } = caretLine(value)
  if (line.kind === 'heading') return replace(value, from + line.keywordStart, line.keywordEnd - line.keywordStart, '')
  return replace(value, from, line.hasKeyword ? line.keywordStart : line.bodyStart, '## ')
}

/** Gives the caret's line a checkbox, or takes it away. A line without a bullet gets one. */
export function toggleCheckbox(value: Edit): Edit {
  const { line, start: from } = caretLine(value)
  const content = line.hasKeyword ? line.keywordStart : line.bodyStart
  if (line.hasCheckbox) return replace(value, from + line.checkboxStart, content - line.checkboxStart, '')
  if (line.hasBullet) {
    // A bullet alone at the end of the line has no space after it yet.
    const gap = content === line.markerEnd ? ' ' : ''
    return replace(value, from + content, 0, `${gap}[ ] `)
  }
  if (line.kind === 'heading') return replace(value, from + line.keywordStart, line.keywordEnd - line.keywordStart, '- [ ] ')
  return replace(value, from + line.indentEnd, 0, '- [ ] ')
}

/** A keyword part typed at the end of a bullet's line, such as the `s` of `- s`, and what Tab would make of it. */
export interface KeywordCompletion {
  kind: NoteKind
  /** Where the typed letters start and end in the whole text. The caret is at `end`. */
  start: number
  end: number
  /** What takes the typed letters' place: `step: `, `TODO: `. */
  keyword: string
  /** The part of the keyword still to come, which the editor shows in grey. */
  rest: string
}

const LETTERS = /^[A-Za-z]+$/

/**
 * The keyword the caret's line is part way through: letters straight after
 * a bullet, with the caret after them at the end of the line. The first
 * kind they start wins, so `- s` is a step and `- so` a solution. Null on
 * any other line, where Tab indents as usual.
 */
export function keywordCompletion(value: Edit): KeywordCompletion | null {
  const { text } = value
  if (value.anchor !== value.head) return null
  const caret = value.head
  if (caret < 0 || caret > text.length || (caret < text.length && text[caret] !== '\n')) return null
  const index = text.slice(0, lineStart(text, caret)).split('\n').length - 1
  // The whole text is read, so a line inside a code block stays code.
  const line = parseNotes(text)[index]
  if (line.code || !line.hasBullet || line.hasKeyword || !LETTERS.test(line.body)) return null
  const typed = line.body.toLowerCase()
  for (const [kind, keyword] of KIND_KEYWORDS) {
    if (keyword.toLowerCase().startsWith(typed)) {
      const from = line.offset + line.bodyStart
      return { kind, start: from, end: caret, keyword, rest: keyword.slice(caret - from) }
    }
  }
  return null
}

/** Finishes the keyword and puts the caret after it. */
export function completeKeyword(value: Edit, completion: KeywordCompletion): Edit {
  return replace(value, completion.start, completion.end - completion.start, completion.keyword)
}

/** Ticks or unticks the checkbox on line `index`, as a click on it does where the notes are drawn. */
export function flipCheckbox(value: Edit, index: number): Edit {
  const line = parseNotes(value.text)[index]
  if (!line || !line.hasCheckbox) return value
  return replace(value, line.offset + line.checkboxStart + 1, 1, line.checked === true ? ' ' : 'x')
}

/**
 * What typing makes of an edit: tabs become two spaces, and Enter continues
 * the list or, on an empty item, steps out of it. `before` is the text as
 * it was and `after` as it is with what was just typed.
 */
export function formatEdit(before: Edit, after: Edit): Edit {
  const value = after.text.includes('\t') ? expandTabs(after) : after
  const newline = insertedNewline(before, value)
  if (newline === null) return value
  return continueList(value, newline) ?? value
}

/** Enter, pressed with this text and selection: a line break, and then whatever the list makes of it. */
export function pressEnter(before: Edit): Edit {
  const from = start(before)
  const text = `${before.text.slice(0, from)}\n${before.text.slice(end(before))}`
  return formatEdit(before, edit(text, from + 1))
}

/**
 * Called with the text right after a line break was typed at `newline`.
 * Gives the text with the list carried on, or null to keep the plain line
 * break.
 */
export function continueList(value: Edit, newline: number): Edit | null {
  const { text } = value
  const from = lineStart(text, newline)
  const line = parseNotes(text.slice(from, newline))[0]
  const restEnd = text.indexOf('\n', newline + 1)
  const rest = text.slice(newline + 1, restEnd === -1 ? text.length : restEnd)

  if (line.hasBullet) {
    if (line.body.trim() === '' && !line.hasKeyword && rest.trim() === '') {
      // Enter on an empty item leaves the list one level at a time.
      const outdent = indentToRemove(line.raw, 0)
      const replacement = outdent > 0 ? line.raw.slice(outdent) : ''
      const caret = from + replacement.length
      return { text: text.slice(0, from) + replacement + text.slice(newline + 1), anchor: caret, head: caret }
    }
    let marker = line.marker!
    const number = /^\d+$/.test(marker.slice(0, -1)) ? Number(marker.slice(0, -1)) : null
    if (number !== null) marker = `${number + 1}${marker.at(-1)}`
    const prefix = `${line.indent}${marker} ${line.hasCheckbox ? '[ ] ' : ''}`
    // Text split off by the Enter loses its leading spaces to the bullet.
    const spaces = rest.length - rest.trimStart().length
    return replace(value, newline + 1, spaces, prefix)
  }
  if (line.indentEnd > 0 && !line.isBlank) return replace(value, newline + 1, 0, line.indent)
  return null
}

function expandTabs(value: Edit): Edit {
  const { text } = value
  const map = (offset: number) => {
    let tabs = 0
    for (let i = 0; i < offset && i < text.length; i++) {
      if (text[i] === '\t') tabs++
    }
    return offset + tabs * (INDENT.length - 1)
  }
  return { text: text.replaceAll('\t', INDENT), anchor: map(value.anchor), head: map(value.head) }
}

/**
 * Where a single line break was just typed, in place of any selection, or
 * null for every other edit, so a paste never sets off list continuation.
 */
function insertedNewline(before: Edit, after: Edit): number | null {
  if (after.anchor !== after.head) return null
  const from = start(before)
  const to = end(before)
  const { text } = after
  if (text.length !== before.text.length - (to - from) + 1) return null
  if (after.head !== from + 1) return null
  if (text[from] !== '\n') return null
  if (!text.startsWith(before.text.slice(0, from))) return null
  if (text.slice(from + 1) !== before.text.slice(to)) return null
  return from
}
