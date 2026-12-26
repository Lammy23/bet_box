import { type Extension, Prec, StateEffect, StateField, type Transaction } from '@codemirror/state'
import { EditorView, keymap, showTooltip, type Tooltip } from '@codemirror/view'
import { kindWord, type NoteKind } from '../core/notes-outline.ts'
import { appChordOf } from '../app/chords.ts'
import { getSettings } from '../settings.ts'
import { helpAt, type KeywordHelp, offersKeywords, pickKeyword } from './keyword-help.ts'
import { type Edit, KEYWORD_HELP } from './outline-editing.ts'
import { kindFamily } from './style-runs.ts'

/**
 * The tooltip that says what keywords are for. The help key opens it on the
 * caret's line, and a space on an empty item opens the whole list. It never
 * holds typing up: any other change or move of the caret puts it away. An
 * arrow chooses in the list, and only then do Enter and Tab take the choice.
 */

interface Shown extends KeywordHelp {
  at: number
  /** The line of the list chosen, or -1 for none. */
  chosen: number
}

const show = StateEffect.define<Shown | null>()

export function keywordTooltip(editOf: (view: EditorView) => Edit, write: (view: EditorView, next: Edit) => void): Extension {
  const pick = (view: EditorView, kind: NoteKind) => {
    write(view, pickKeyword(editOf(view), kind))
    view.focus()
  }

  // How far the list was scrolled, kept while an arrow walks it: each step draws it again.
  let scrolled = 0

  const draw = (shown: Shown): Tooltip => ({
    pos: shown.at,
    create: (view) => {
      const dom = document.createElement('ul')
      dom.className = 'keyword-help'
      dom.setAttribute('role', shown.pickable ? 'listbox' : 'status')
      dom.setAttribute('aria-label', 'Keywords')
      shown.kinds.forEach((kind, index) => {
        const row = document.createElement('li')
        if (shown.pickable) {
          row.setAttribute('role', 'option')
          row.setAttribute('aria-selected', String(index === shown.chosen))
          row.addEventListener('mousedown', (event) => {
            event.preventDefault()
            pick(view, kind)
          })
        }
        const word = row.appendChild(document.createElement('span'))
        word.className = `n-keyword n-kind-${kindFamily(kind)}`
        word.textContent = kindWord(kind)
        row.appendChild(document.createElement('span')).textContent = KEYWORD_HELP.get(kind)!
        dom.appendChild(row)
      })
      return {
        dom,
        mount: () => {
          if (shown.chosen >= 0) dom.scrollTop = scrolled
          dom.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
        },
      }
    },
  })

  const spaceTyped = (transaction: Transaction) => {
    if (!transaction.isUserEvent('input.type')) return false
    let typed = ''
    transaction.changes.iterChanges((_fromA, _toA, _fromB, _toB, inserted) => (typed += inserted.toString()))
    return typed === ' '
  }

  const field = StateField.define<Shown | null>({
    create: () => null,
    update(value, transaction) {
      for (const effect of transaction.effects) if (effect.is(show)) return effect.value
      if (!transaction.docChanged && !transaction.selection) return value
      const { main } = transaction.state.selection
      const now = { text: transaction.state.doc.toString(), anchor: main.anchor, head: main.head }
      return spaceTyped(transaction) && offersKeywords(now) ? { ...helpAt(now)!, at: main.head, chosen: -1 } : null
    },
    provide: (self) => showTooltip.from(self, (shown) => shown && draw(shown)),
  })

  const close = (view: EditorView) => {
    if (!view.state.field(field)) return false
    view.dispatch({ effects: show.of(null) })
    return true
  }
  const walk = (step: 1 | -1) => (view: EditorView) => {
    const shown = view.state.field(field)
    if (!shown?.pickable) return false
    const count = shown.kinds.length
    const chosen = shown.chosen < 0 ? (step > 0 ? 0 : count - 1) : (shown.chosen + step + count) % count
    scrolled = view.dom.querySelector('.keyword-help')?.scrollTop ?? 0
    view.dispatch({ effects: show.of({ ...shown, chosen }) })
    return true
  }
  const take = (view: EditorView) => {
    const shown = view.state.field(field)
    if (!shown || shown.chosen < 0) return false
    pick(view, shown.kinds[shown.chosen])
    return true
  }

  return Prec.highest([
    field,
    keymap.of([
      { key: 'ArrowDown', run: walk(1) },
      { key: 'ArrowUp', run: walk(-1) },
      { key: 'Enter', run: take },
      { key: 'Tab', run: take },
      { key: 'Escape', run: close },
    ]),
    EditorView.domEventHandlers({
      keydown: (event, view) => {
        const key = getSettings().helpKey
        if (key === null || appChordOf(event).chord !== key) return false
        event.preventDefault()
        if (close(view)) return true
        const help = helpAt(editOf(view))
        if (help) view.dispatch({ effects: show.of({ ...help, at: view.state.selection.main.head, chosen: -1 }), scrollIntoView: true })
        return true
      },
      blur: (_event, view) => {
        close(view)
        return false
      },
    }),
  ])
}
