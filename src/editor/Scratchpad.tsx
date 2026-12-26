import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { EditorState, Prec, StateEffect, StateField, type Extension } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, keymap, placeholder as placeholderOf, ViewPlugin, type ViewUpdate, WidgetType } from '@codemirror/view'
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react'
import { parseNotes } from '../core/notes-outline.ts'
import { indentGuides } from './indent-guides.ts'
import { keywordTooltip } from './keyword-tooltip.ts'
import { completeKeyword, type Edit, indentLines, type KeywordCompletion, keywordCompletion, outdentLines, pressEnter } from './outline-editing.ts'
import { notesStyleRuns } from './style-runs.ts'

/**
 * The scratchpad: a markdown outline, coloured as it is typed. Enter
 * continues the list, Tab and Shift+Tab move lines in and out, and the
 * first letters of a keyword after a bullet show the rest in grey, which
 * Tab takes and Esc waves off. What the keys do is in outline-editing.ts;
 * this hands them to CodeMirror.
 */

const editOf = (state: EditorState): Edit => ({ text: state.doc.toString(), anchor: state.selection.main.anchor, head: state.selection.main.head })

/** Put an edit into the editor as the smallest change that makes it, so undo steps back one edit at a time. */
function apply(view: EditorView, next: Edit, userEvent: string): boolean {
  const now = view.state.doc.toString()
  let from = 0
  const most = Math.min(now.length, next.text.length)
  while (from < most && now[from] === next.text[from]) from++
  let tail = 0
  while (tail < most - from && now[now.length - 1 - tail] === next.text[next.text.length - 1 - tail]) tail++
  view.dispatch({
    changes: { from, to: now.length - tail, insert: next.text.slice(from, next.text.length - tail) },
    selection: { anchor: next.anchor, head: next.head },
    scrollIntoView: true,
    userEvent,
  })
  return true
}

/** The rest of a keyword, in grey after the caret. */
class Ghost extends WidgetType {
  readonly rest: string
  constructor(rest: string) {
    super()
    this.rest = rest
  }
  eq(other: Ghost): boolean {
    return other.rest === this.rest
  }
  toDOM(): HTMLElement {
    const span = document.createElement('span')
    span.className = 'n-ghost'
    span.textContent = this.rest
    span.setAttribute('aria-hidden', 'true')
    return span
  }
  ignoreEvent(): boolean {
    return true
  }
}

/** Esc waves a keyword off. It stays waved off until the text or the caret changes. */
const waveOff = StateEffect.define<Edit | null>()

interface Drawn {
  decorations: DecorationSet
  /** The keyword Tab would finish now, unless it was waved off. */
  completion: KeywordCompletion | null
  wavedOff: Edit | null
}

function draw(state: EditorState, wavedOff: Edit | null): Drawn {
  const value = editOf(state)
  const still = wavedOff && wavedOff.text === value.text && wavedOff.head === value.head ? wavedOff : null
  const completion = still ? null : keywordCompletion(value)
  const marks = notesStyleRuns(value.text).map((run) => Decoration.mark({ class: run.style }).range(run.start, run.end))
  const ghost = completion && completion.rest !== '' ? [Decoration.widget({ widget: new Ghost(completion.rest), side: 1 }).range(completion.end)] : []
  return { decorations: Decoration.set([...marks, ...ghost], true), completion, wavedOff: still }
}

const drawn = StateField.define<Drawn>({
  create: (state) => draw(state, null),
  update(value, transaction) {
    let wavedOff = value.wavedOff
    for (const effect of transaction.effects) if (effect.is(waveOff)) wavedOff = effect.value
    if (!transaction.docChanged && !transaction.selection && wavedOff === value.wavedOff) return value
    return draw(transaction.state, wavedOff)
  },
  provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
})

/**
 * Each level of the outline is drawn the same width, with a line down it,
 * whatever was typed to indent it. And a line too long for the window carries
 * on under its own words, not back at the margin, so a nested outline keeps
 * its shape when it wraps. Both are measured in the editor's own face.
 */
/** The same as --level in styles.css. */
const LEVEL = 28

const widths = new Map<string, number>()
let ruler: CanvasRenderingContext2D | null = null

function widthOf(text: string, font: string): number {
  const key = `${font}|${text}`
  let width = widths.get(key)
  if (width === undefined) {
    ruler ??= document.createElement('canvas').getContext('2d')
    if (!ruler) return 0
    ruler.font = font
    width = Math.round(ruler.measureText(text).width * 100) / 100
    widths.set(key, width)
  }
  return width
}

/** Draw one level's stretch of the indent `LEVEL` wide. Spaces are spread, so the caret steps evenly through them. */
function widened(text: string, font: string) {
  const style = text.includes('\t') ? `display: inline-block; width: ${LEVEL}px; text-indent: 0` : `letter-spacing: ${(LEVEL - widthOf(text, font)) / text.length}px`
  return Decoration.mark({ class: 'n-indent', attributes: { style } })
}

function hang(view: EditorView): DecorationSet {
  const style = getComputedStyle(view.contentDOM)
  const font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  const text = view.state.doc.toString()
  const lines = parseNotes(text)
  const hung = []
  for (const { index, offset, depth, levels } of indentGuides(text)) {
    const line = lines[index]
    for (const [from, to] of levels) if (to > from) hung.push(widened(line.raw.slice(from, to), font).range(offset + from, offset + to))
    const rules: string[] = []
    if (depth > 0) rules.push(`--depth: ${depth}`)
    const prefix = line.raw.slice(0, line.hasKeyword && line.kind !== 'heading' ? line.keywordStart : line.bodyStart)
    if (prefix !== '' && !line.code && !line.isBlank && line.kind !== 'heading') {
      const [first, last] = [levels[0]?.[0] ?? 0, levels[levels.length - 1]?.[1] ?? 0]
      const width = levels.length * LEVEL + widthOf(prefix.slice(0, first) + prefix.slice(last), font)
      if (width > 0) rules.push(`padding-left: calc(var(--gutter) + ${width}px)`, `text-indent: -${width}px`)
    }
    if (rules.length > 0) hung.push(Decoration.line({ attributes: { class: depth > 0 ? 'n-guides' : '', style: rules.join('; ') } }).range(offset))
  }
  return Decoration.set(hung, true)
}

const hanging = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = hang(view)
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.geometryChanged) this.decorations = hang(update.view)
    }
  },
  { decorations: (plugin) => plugin.decorations },
)

function outlineKeys(onEscape: () => void): Extension {
  return Prec.highest(
    keymap.of([
      { key: 'Enter', run: (view) => apply(view, pressEnter(editOf(view.state)), 'input') },
      {
        key: 'Tab',
        run: (view) => {
          const value = editOf(view.state)
          const { completion } = view.state.field(drawn)
          return apply(view, completion ? completeKeyword(value, completion) : indentLines(value), completion ? 'input.complete' : 'input.indent')
        },
      },
      { key: 'Shift-Tab', run: (view) => apply(view, outdentLines(editOf(view.state)), 'delete.dedent') },
      {
        key: 'Escape',
        run: (view) => {
          if (view.state.field(drawn).completion) view.dispatch({ effects: waveOff.of(editOf(view.state)) })
          else onEscape()
          return true
        },
      },
    ]),
  )
}

// Every colour and face here is one of the theme's tokens.
const look = EditorView.theme({
  '&': { height: '100%', color: 'var(--ink)', backgroundColor: 'transparent', fontSize: '13px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-body)', lineHeight: '1.6', overflow: 'auto', overscrollBehavior: 'contain' },
  '.cm-content': { padding: 'var(--s3) 0', caretColor: 'var(--accent-ink)' },
  '.cm-line': { padding: '0 var(--gutter)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent-ink)', borderLeftWidth: '2px' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': { backgroundColor: 'var(--selected)' },
  '.cm-placeholder': { color: 'var(--ink-soft)' },
})

export interface ScratchpadHandle {
  /** Put the caret in the notes, at their end. */
  focus: () => void
  /** Save now what has not been saved yet. */
  flush: () => void
  /** Whether something typed has not been saved yet. */
  unsaved: () => boolean
}

interface Props {
  /** The notes as the vault has them. */
  value: string
  /** Keep these notes. Called a moment after typing stops, and at once when leaving. */
  onSave: (text: string) => void
  /** Esc, with no keyword in grey to wave off: leave the notes. */
  onEscape: () => void
  /** What an empty scratchpad says would fill it. */
  placeholder: string
  /** What the notes are, for a screen reader: "Scratchpad", or a project's notes. */
  label: string
  autoFocus?: boolean
  ref?: Ref<ScratchpadHandle>
}

/** How long after the last key the notes are saved. */
const SAVE_AFTER = 700

export function Scratchpad({ value, onSave, onEscape, placeholder, label, autoFocus = false, ref }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  // What the vault is known to hold. Anything else in the editor has not been saved yet.
  const saved = useRef(value)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latest = useRef({ onSave, onEscape })
  latest.current = { onSave, onEscape }

  const flush = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const text = view.current?.state.doc.toString()
    if (text === undefined || text === saved.current) return
    saved.current = text
    latest.current.onSave(text)
  }
  const flushRef = useRef(flush)
  flushRef.current = flush

  useImperativeHandle(ref, () => ({
    focus: () => {
      const editor = view.current
      if (!editor) return
      editor.focus()
      editor.dispatch({ selection: { anchor: editor.state.doc.length }, scrollIntoView: true })
    },
    flush: () => flushRef.current(),
    unsaved: () => view.current !== null && view.current.state.doc.toString() !== saved.current,
  }))

  // Made before the screen is drawn, so the caret can be put in it in the same breath as it appears.
  useLayoutEffect(() => {
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: saved.current,
        extensions: [
          // Before the outline keys: while the list is open, its keys come first.
          keywordTooltip(
            (view) => editOf(view.state),
            (view, next) => apply(view, next, 'input.complete'),
          ),
          outlineKeys(() => latest.current.onEscape()),
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          drawn,
          hanging,
          look,
          EditorView.lineWrapping,
          EditorState.tabSize.of(2),
          // A tab that comes in with a paste is two spaces, as one typed is.
          EditorView.clipboardInputFilter.of((text) => text.replaceAll('\t', '  ')),
          placeholderOf(placeholder),
          EditorView.contentAttributes.of({ 'aria-label': label, spellcheck: 'true', autocapitalize: 'sentences' }),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return
            if (timer.current) clearTimeout(timer.current)
            timer.current = setTimeout(() => flushRef.current(), SAVE_AFTER)
          }),
          EditorView.domEventHandlers({
            blur: () => flushRef.current(),
            keydown: (event) => {
              // CodeMirror owns cursor movement and letters while editing.
              if (!event.ctrlKey && !event.metaKey && !event.altKey && ['j', 'k', 'ArrowUp', 'ArrowDown'].includes(event.key)) event.stopPropagation()
              return false
            },
          }),
        ],
      }),
    })
    view.current = editor
    if (autoFocus) {
      editor.focus()
      editor.dispatch({ selection: { anchor: editor.state.doc.length } })
    }
    return () => {
      // Leaving saves at once what the timer was waiting to save.
      flushRef.current()
      editor.destroy()
      view.current = null
    }
    // The editor is made once. What changes afterwards reaches it through the refs above and the effect below.
  }, [])

  // A change from outside, an agent or another editor, takes the place of the text only when nothing typed here is unsaved.
  useEffect(() => {
    const editor = view.current
    if (!editor) return
    const text = editor.state.doc.toString()
    if (value === text) {
      saved.current = value
      return
    }
    if (text !== saved.current) return
    saved.current = value
    const head = Math.min(editor.state.selection.main.head, value.length)
    editor.dispatch({ changes: { from: 0, to: text.length, insert: value }, selection: { anchor: head } })
  }, [value])

  return <div className="scratchpad" ref={host} />
}
