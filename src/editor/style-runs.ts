import { type NoteKind, parseInline, parseNotes } from '../core/notes-outline.ts'

/**
 * How the scratchpad is coloured as it is typed: bullets fade back,
 * keywords take their kind's colour, finished items are struck through.
 * Only styles change, never characters, so the caret and the selection
 * behave exactly as in a plain field.
 */

/** A styled stretch of the text. `style` is one or more class names, each drawn by the stylesheet from the theme's tokens. */
export interface StyleRun {
  start: number
  end: number
  style: string
}

/**
 * The colour family of each kind of line, shared by the editor and the
 * outline. Kinds that belong together share a family, so a dozen kinds stay
 * a few colours. A `next:` line takes the accent.
 */
export function kindFamily(kind: NoteKind): string {
  switch (kind) {
    case 'step':
      return 'step'
    case 'problem':
      return 'problem'
    case 'attempt':
    case 'result':
      return 'attempt'
    case 'solution':
    case 'win':
      return 'solution'
    case 'todo':
      return 'todo'
    case 'btw':
      return 'btw'
    case 'question':
    case 'idea':
      return 'question'
    case 'decision':
    case 'learned':
      return 'record'
    case 'next':
      return 'next'
    default:
      return 'plain'
  }
}

/**
 * The styled stretches of the text, in order and never overlapping. Text
 * between them keeps the editor's own style.
 */
export function notesStyleRuns(text: string): StyleRun[] {
  const runs: StyleRun[] = []
  for (const line of parseNotes(text)) {
    if (line.raw === '') continue
    const add = (from: number, to: number, style: string) => {
      if (to > from && style !== '') runs.push({ start: line.offset + from, end: line.offset + to, style })
    }

    if (line.code) {
      // Code is left as typed, keywords and all. Its fences fade back.
      add(line.indentEnd, line.raw.length, line.fence ? 'n-muted' : 'n-code')
      continue
    }
    if (line.isRule) {
      add(line.indentEnd, line.raw.length, 'n-muted')
      continue
    }

    const done = line.checked === true
    const body = done ? 'n-done' : line.kind === 'heading' ? 'n-heading' : line.isQuote ? 'n-quote' : ''
    const withBody = (style: string) => (body === '' ? style : `${body} ${style}`)
    if (line.hasBullet) add(line.markerStart, line.markerEnd, 'n-muted')
    if (line.hasCheckbox) add(line.checkboxStart, line.checkboxEnd, done ? 'n-box n-box-done' : 'n-box')
    if (line.hasKeyword) {
      const style = line.kind === 'heading' ? 'n-muted' : line.kind === 'todo' && done ? 'n-keyword n-muted' : `n-keyword n-kind-${kindFamily(line.kind)}`
      add(line.keywordStart, line.keywordEnd, style)
    }
    let from = line.bodyStart
    if (line.isQuote) {
      const quoted = from + line.body.length - line.quoted.length
      add(from, quoted, 'n-muted')
      from = quoted
    }
    for (const run of parseInline(line.raw.slice(from))) {
      const s = from + run.start
      const e = from + run.end
      if (run.kind === 'text') add(s, e, body)
      else if (run.kind === 'bold') {
        add(s, s + 2, 'n-muted')
        add(s + 2, e - 2, withBody('n-bold'))
        add(e - 2, e, 'n-muted')
      } else if (run.kind === 'italic') {
        add(s, s + 1, 'n-muted')
        add(s + 1, e - 1, withBody('n-italic'))
        add(e - 1, e, 'n-muted')
      } else if (run.kind === 'url') add(s, e, withBody('n-link'))
      else if (run.kind === 'code') add(s, e, withBody('n-code'))
      else if (run.kind === 'link') {
        const labelEnd = from + run.innerEnd
        add(s, s + 1, 'n-muted')
        add(s + 1, labelEnd, withBody('n-link'))
        add(labelEnd, e, 'n-muted')
      } else add(s, e, withBody('n-todo-word'))
    }
  }
  return runs
}
