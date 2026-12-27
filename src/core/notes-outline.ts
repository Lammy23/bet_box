import { parseDuration, readTrailingTime } from './durations.ts'
import type { Duration } from './time.ts'

/**
 * Reading the scratchpad: a markdown outline where a keyword after the
 * bullet says what a line is about.
 *
 *   - step: download the capstone repo
 *     - problem: invite expired
 *       - try: ask for the invite again
 *         - result: no answer yet
 *       - solution: clone instead of forking
 *   -- TODO --> write the debug protocol
 *   - btw: renew the domain
 *   - next: write the tests in 30m
 *
 * The editor colours these parts as they are typed; the outline view and
 * the ledger draw them as a tree. A project's notes are read the same way,
 * with headings for sections and fenced code for commands worth keeping.
 */

/** What a line is about. `attempt` is written `try:`. `btw` is a task on the side, not part of the bet. */
export const NOTE_KINDS = ['plain', 'heading', 'step', 'problem', 'solution', 'todo', 'attempt', 'result', 'next', 'question', 'idea', 'decision', 'learned', 'win', 'btw'] as const
export type NoteKind = (typeof NOTE_KINDS)[number]

/** The keyword a kind is written with, as people type it. */
export function kindWord(kind: NoteKind): string {
  if (kind === 'todo') return 'TODO'
  if (kind === 'attempt') return 'try'
  return kind
}

// Bullets: `-`, `--`, `*`, `+`, `•`, `1.` or `1)`, followed by a space or
// the end of the line. `-5` and `---` are text.
const MARKER = /^(--?|[*+•]|\d{1,3}[.)])(?:[ \t]+|$)/
const CHECKBOX = /^\[([ xX])\](?:[ \t]+|$)/
const HEADING = /^#{1,6}(?:[ \t]+|$)/
const RULE = /^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/

// Three or more backticks open a code block, with its language after them
// if it has one; three or more by themselves close it.
const OPENING_FENCE = /^[ \t]*`{3,}[^`]*$/
const CLOSING_FENCE = /^[ \t]*`{3,}[ \t]*$/
const BACKTICKS = /^`+/

// `step:`, `problem:`, `try:` and the other keywords in any case, with a colon.
const NAMED_KEYWORD = /^(step|problem|solution|todo|try|result|next|question|idea|decision|learned|win|btw)[ \t]*:[ \t]*/i

// `TODO` and `DONE` in capitals need no colon: `TODO --> call Sam`.
const SHOUTED_KEYWORD = /^(TODO|DONE)\b[ \t]*(?:-+>|=>|→|—|–|:|-(?=[ \t]))?[ \t]*/

const KINDS: Record<string, NoteKind> = {
  step: 'step',
  problem: 'problem',
  solution: 'solution',
  todo: 'todo',
  try: 'attempt',
  result: 'result',
  next: 'next',
  question: 'question',
  idea: 'idea',
  decision: 'decision',
  learned: 'learned',
  win: 'win',
  btw: 'btw',
}

/** Every keyword that names a kind, as it is typed after a bullet: `step`, `try`, `TODO` and the rest. */
export const KEYWORDS: readonly string[] = Object.keys(KINDS).map((word) => (word === 'todo' ? 'TODO' : word))

interface NoteLineParts {
  index: number
  offset: number
  raw: string
  depth: number
  indentEnd: number
  markerStart: number
  markerEnd: number
  checkboxStart: number
  checkboxEnd: number
  checked: boolean | null
  kind: NoteKind
  keywordStart: number
  keywordEnd: number
  bodyStart: number
  code?: boolean
  fence?: boolean
}

/**
 * One line, split into the parts the editor colours. Offsets are counted
 * from the start of the line, and -1 means the part is not there.
 */
export class NoteLine {
  /** Line number, from 0. */
  readonly index: number
  /** Where the line starts in the whole text. */
  readonly offset: number
  readonly raw: string
  /**
   * Nesting level, from 0, worked out from the indentation of the lines
   * above it, so two-space, four-space and tab indents all nest.
   */
  readonly depth: number
  readonly indentEnd: number
  readonly markerStart: number
  readonly markerEnd: number
  readonly checkboxStart: number
  readonly checkboxEnd: number
  /** Null when the line has neither a checkbox nor a DONE keyword. */
  readonly checked: boolean | null
  readonly kind: NoteKind
  readonly keywordStart: number
  readonly keywordEnd: number
  readonly bodyStart: number
  /**
   * Part of a fenced code block, the ``` lines included. Nothing else is
   * read from it, so a `- step:` in a snippet stays a snippet.
   */
  readonly code: boolean
  /** The ``` line that opens or closes a code block. */
  readonly fence: boolean

  constructor(parts: NoteLineParts) {
    this.index = parts.index
    this.offset = parts.offset
    this.raw = parts.raw
    this.depth = parts.depth
    this.indentEnd = parts.indentEnd
    this.markerStart = parts.markerStart
    this.markerEnd = parts.markerEnd
    this.checkboxStart = parts.checkboxStart
    this.checkboxEnd = parts.checkboxEnd
    this.checked = parts.checked
    this.kind = parts.kind
    this.keywordStart = parts.keywordStart
    this.keywordEnd = parts.keywordEnd
    this.bodyStart = parts.bodyStart
    this.code = parts.code ?? false
    this.fence = parts.fence ?? false
  }

  get isBlank(): boolean {
    return this.raw.trim() === ''
  }

  get hasBullet(): boolean {
    return this.markerStart >= 0
  }

  get hasCheckbox(): boolean {
    return this.checkboxStart >= 0
  }

  get hasKeyword(): boolean {
    return this.keywordStart >= 0
  }

  get indent(): string {
    return this.raw.slice(0, this.indentEnd)
  }

  get marker(): string | null {
    return this.hasBullet ? this.raw.slice(this.markerStart, this.markerEnd) : null
  }

  get body(): string {
    return this.raw.slice(this.bodyStart)
  }

  /** An unfinished TODO with something to do in it. */
  get isOpenTodo(): boolean {
    return this.kind === 'todo' && this.checked !== true && this.body.trim() !== ''
  }

  /** 1 for `#`, 2 for `##` and so on; 0 for a line that is not a heading. */
  get headingLevel(): number {
    return this.kind === 'heading' ? this.raw.slice(this.keywordStart, this.keywordEnd).trimEnd().length : 0
  }

  /** `---`, `***` or `___` on a line of its own. */
  get isRule(): boolean {
    return !this.code && RULE.test(this.raw)
  }

  /** A line quoted with `>`. */
  get isQuote(): boolean {
    return !this.code && !this.hasBullet && this.kind === 'plain' && this.body.startsWith('>')
  }

  /** What a quoted line says, without the `>`. */
  get quoted(): string {
    return this.isQuote ? this.body.slice(1).trimStart() : this.body
  }

  /** The language named after an opening ```, such as `bash`. */
  get fenceInfo(): string {
    return this.fence ? this.raw.trim().replace(BACKTICKS, '').trim() : ''
  }
}

export function parseNotes(text: string): NoteLine[] {
  const lines: NoteLine[] = []
  const indents: number[] = []
  // The depth of the code block being read, while inside one. Its lines
  // all sit at the depth of its opening fence, whatever their indent.
  let codeDepth: number | null = null
  let offset = 0
  let index = 0
  for (const raw of text.split('\n')) {
    if (codeDepth !== null) {
      const closing = CLOSING_FENCE.test(raw)
      lines.push(codeLine(raw, index, offset, codeDepth, closing))
      if (closing) codeDepth = null
    } else if (OPENING_FENCE.test(raw)) {
      const depth = indentation(raw, indents)[1]
      lines.push(codeLine(raw, index, offset, depth, true))
      codeDepth = depth
    } else {
      lines.push(parseLine(raw, index, offset, indents))
    }
    offset += raw.length + 1
    index++
  }
  return lines
}

/**
 * Where the indentation of `raw` ends and the nesting level it puts the
 * line at, given the indents of the lines above it, which it updates.
 */
function indentation(raw: string, indents: number[]): [number, number] {
  let pos = 0
  let columns = 0
  while (pos < raw.length && (raw[pos] === ' ' || raw[pos] === '\t')) {
    columns += raw[pos] === '\t' ? 4 : 1
    pos++
  }
  if (pos === raw.length) {
    // A blank line keeps the level of the line above it.
    return [pos, indents.length === 0 ? 0 : indents.length - 1]
  }
  while (indents.length > 0 && indents[indents.length - 1] > columns) indents.pop()
  if (indents.length === 0 || indents[indents.length - 1] < columns) indents.push(columns)
  return [pos, indents.length - 1]
}

function codeLine(raw: string, index: number, offset: number, depth: number, fence: boolean): NoteLine {
  let indentEnd = 0
  while (indentEnd < raw.length && (raw[indentEnd] === ' ' || raw[indentEnd] === '\t')) indentEnd++
  return new NoteLine({
    index,
    offset,
    raw,
    depth,
    indentEnd,
    markerStart: -1,
    markerEnd: -1,
    checkboxStart: -1,
    checkboxEnd: -1,
    checked: null,
    kind: 'plain',
    keywordStart: -1,
    keywordEnd: -1,
    bodyStart: indentEnd,
    code: true,
    fence,
  })
}

function parseLine(raw: string, index: number, offset: number, indents: number[]): NoteLine {
  const [indentEnd, depth] = indentation(raw, indents)
  let pos = indentEnd

  let markerStart = -1
  let markerEnd = -1
  const marker = MARKER.exec(raw.slice(pos))
  if (marker) {
    markerStart = pos
    markerEnd = pos + marker[1].length
    pos += marker[0].length
  }

  let checkboxStart = -1
  let checkboxEnd = -1
  let checked: boolean | null = null
  if (marker) {
    const box = CHECKBOX.exec(raw.slice(pos))
    if (box) {
      checkboxStart = pos
      checkboxEnd = pos + 3
      checked = box[1] !== ' '
      pos += box[0].length
    }
  }

  let kind: NoteKind = 'plain'
  let keywordStart = -1
  let keywordEnd = -1
  const rest = raw.slice(pos)
  const heading = marker ? null : HEADING.exec(rest)
  const named = heading ? null : NAMED_KEYWORD.exec(rest)
  const shouted = heading || named ? null : SHOUTED_KEYWORD.exec(rest)
  if (heading) {
    kind = 'heading'
    keywordStart = pos
    keywordEnd = pos + heading[0].length
  } else if (named) {
    kind = KINDS[named[1].toLowerCase()]
    keywordStart = pos
    keywordEnd = pos + named[0].length
  } else if (shouted) {
    kind = 'todo'
    keywordStart = pos
    keywordEnd = pos + shouted[0].length
    if (shouted[1] === 'DONE') checked ??= true
  }

  return new NoteLine({
    index,
    offset,
    raw,
    depth,
    indentEnd,
    markerStart,
    markerEnd,
    checkboxStart,
    checkboxEnd,
    checked,
    kind,
    keywordStart,
    keywordEnd,
    bodyStart: keywordEnd >= 0 ? keywordEnd : pos,
  })
}

/**
 * One line for a card: the headings of the text, or else its first line,
 * with the markup taken out. Empty when there is nothing to show.
 */
export function notesPeek(text: string | null | undefined): string {
  const lines = parseNotes(text ?? '').filter((line) => !line.isBlank && !line.code && !line.isRule)
  const headings = lines
    .filter((line) => line.kind === 'heading')
    .map((line) => plainInline(line.body.trim()))
    .filter((heading) => heading !== '')
  if (headings.length > 0) return headings.join(' · ')
  for (const line of lines) {
    const words = plainInline(line.quoted.trim())
    if (words !== '') return words
  }
  return ''
}

/** The unfinished TODOs, as text ready to become pool lines. */
export function openTodos(text: string | null | undefined): string[] {
  return parseNotes(text ?? '')
    .filter((line) => line.isOpenTodo)
    .map((line) => line.body.trim())
}

/** The lines of one kind with something in them that are not ticked off, as text. */
export function linesOf(text: string | null | undefined, kind: NoteKind): string[] {
  return parseNotes(text ?? '')
    .filter((line) => line.kind === kind && line.checked !== true && line.body.trim() !== '')
    .map((line) => line.body.trim())
}

// A `next:` line may also end in a plain number of minutes: "tidy up in 30".
const TRAILING_MINUTES = /^(.*\S)\s+in\s+(\d+)$/i

/**
 * The bet a `next:` line proposes, from the last one in the text: its
 * words, and its estimate when the line ends with one.
 */
export function nextBetIn(text: string | null | undefined): { text: string; estimate: Duration | null } | null {
  const lines = linesOf(text, 'next')
  if (lines.length === 0) return null
  const words = lines[lines.length - 1]
  const timed = readTrailingTime(words)
  if (timed) return { text: timed.words, estimate: timed.time }
  const match = TRAILING_MINUTES.exec(words)
  const estimate = match ? parseDuration(match[2]) : null
  if (!match || estimate === null) return { text: words, estimate: null }
  return { text: match[1], estimate }
}

/**
 * Lines the notes have for the pool: open TODOs and questions, the `next:`
 * line when no project is there to hold it, and ideas. A `btw:` line has
 * nothing to do with the bet, so it stays in the notes.
 */
export function linesForPool(text: string | null | undefined, hasProject: boolean): { kind: NoteKind; words: string }[] {
  const of = (kind: NoteKind) => linesOf(text, kind).map((words) => ({ kind, words }))
  const next = hasProject ? null : nextBetIn(text)
  return [
    ...openTodos(text).map((words) => ({ kind: 'todo' as const, words })),
    ...of('question'),
    ...(next ? [{ kind: 'next' as const, words: next.text }] : []),
    ...of('idea'),
  ]
}

/**
 * The notes with each lesson added as a `learned:` line at the end of their
 * "Learned" section, which starts at the end when there is none.
 */
export function withLearned(notes: string | null | undefined, learned: readonly string[]): string {
  const text = (notes ?? '').trimEnd()
  const items = learned.map((words) => `- learned: ${words}`)
  const lines = parseNotes(text)
  const heading = lines.findIndex((line) => line.kind === 'heading' && plainInline(line.body.trim()).toLowerCase() === 'learned')
  if (heading < 0) return [...(text === '' ? [] : [`${text}\n`]), '## Learned', ...items].join('\n')
  // The section runs to the next heading at its level or above.
  const level = lines[heading].headingLevel
  let end = lines.length
  for (let i = heading + 1; i < lines.length; i++) {
    if (lines[i].kind === 'heading' && lines[i].headingLevel <= level) {
      end = i
      break
    }
  }
  while (end > heading + 1 && lines[end - 1].isBlank) end--
  const all = text.split('\n')
  all.splice(end, 0, ...items)
  return all.join('\n')
}

/** How much of each kind a scratchpad holds, for one-line summaries. */
export interface NotesSummary {
  steps: number
  problems: number
  solutions: number
  openTodos: number
  questions: number
  wins: number
  /** Side tasks not ticked off. */
  btws: number
}

export function summariseNotes(text: string | null | undefined): NotesSummary {
  const summary: NotesSummary = { steps: 0, problems: 0, solutions: 0, openTodos: 0, questions: 0, wins: 0, btws: 0 }
  for (const line of parseNotes(text ?? '')) {
    if (line.kind === 'step') summary.steps++
    else if (line.kind === 'problem') summary.problems++
    else if (line.kind === 'solution') summary.solutions++
    else if (line.kind === 'todo' && line.isOpenTodo) summary.openTodos++
    else if (line.kind === 'question') summary.questions++
    else if (line.kind === 'win') summary.wins++
    else if (line.kind === 'btw' && line.checked !== true && line.body.trim() !== '') summary.btws++
  }
  return summary
}

export function summaryIsEmpty(summary: NotesSummary): boolean {
  return summary.steps + summary.problems + summary.solutions + summary.openTodos + summary.questions + summary.wins + summary.btws === 0
}

/** "3 steps · 2 problems · 1 solution · 1 TODO · 1 win". Kinds with nothing are left out. */
export function describeSummary(summary: NotesSummary): string {
  const count = (n: number, one: string, many: string) => (n > 0 ? [`${n} ${n === 1 ? one : many}`] : [])
  return [
    ...count(summary.steps, 'step', 'steps'),
    ...count(summary.problems, 'problem', 'problems'),
    ...count(summary.solutions, 'solution', 'solutions'),
    ...count(summary.openTodos, 'TODO', 'TODOs'),
    ...count(summary.questions, 'question', 'questions'),
    ...count(summary.wins, 'win', 'wins'),
    ...count(summary.btws, 'btw', 'btw'),
  ].join(' · ')
}

/** Inline markdown inside a line's body. */
export type InlineKind = 'text' | 'bold' | 'italic' | 'code' | 'link' | 'url' | 'todoWord'

/**
 * A stretch of a body. For bold, italics, code and links `innerStart` to
 * `innerEnd` is the part shown once the markup is hidden (a link's label).
 * `url` is where a link or a bare address goes.
 */
export interface InlineRun {
  kind: InlineKind
  start: number
  end: number
  innerStart: number
  innerEnd: number
  url?: string
}

const INLINE = new RegExp(
  [
    String.raw`(\*\*(?=\S)([^*\n]+?)\*\*)`,
    '(`([^`\\n]+)`)',
    String.raw`(\[([^\]\n]+)\]\(([^)\s]+)\))`,
    // *Italics* and _italics_, but not the underscores inside snake_case.
    String.raw`(\*(?=[^\s*])[^*\n]+?\*)`,
    String.raw`(\b_(?=[^\s_])[^_\n]+?_\b)`,
    // A bare address, leaving out punctuation that ends a sentence after it.
    String.raw`(\bhttps?:\/\/[^\s<>()\[\]]*[^\s<>()\[\].,;:!?'"])`,
    String.raw`(\bTODO\b)`,
  ].join('|'),
  'g',
)

/** Splits the text into plain and marked-up runs that cover it exactly. */
export function parseInline(text: string): InlineRun[] {
  const runs: InlineRun[] = []
  let last = 0
  for (const m of text.matchAll(INLINE)) {
    const start = m.index
    const end = start + m[0].length
    if (start > last) runs.push({ kind: 'text', start: last, end: start, innerStart: last, innerEnd: start })
    if (m[1] !== undefined) {
      runs.push({ kind: 'bold', start, end, innerStart: start + 2, innerEnd: end - 2 })
    } else if (m[3] !== undefined) {
      runs.push({ kind: 'code', start, end, innerStart: start + 1, innerEnd: end - 1 })
    } else if (m[5] !== undefined) {
      runs.push({ kind: 'link', start, end, innerStart: start + 1, innerEnd: start + 1 + m[6].length, url: m[7] })
    } else if (m[8] !== undefined || m[9] !== undefined) {
      runs.push({ kind: 'italic', start, end, innerStart: start + 1, innerEnd: end - 1 })
    } else if (m[10] !== undefined) {
      runs.push({ kind: 'url', start, end, innerStart: start, innerEnd: end, url: m[10] })
    } else {
      runs.push({ kind: 'todoWord', start, end, innerStart: start, innerEnd: end })
    }
    last = end
  }
  if (last < text.length) runs.push({ kind: 'text', start: last, end: text.length, innerStart: last, innerEnd: text.length })
  return runs
}

/** The text with its inline markup taken out, as the outline shows it. */
export function plainInline(text: string): string {
  return parseInline(text)
    .map((run) => text.slice(run.innerStart, run.innerEnd))
    .join('')
}
