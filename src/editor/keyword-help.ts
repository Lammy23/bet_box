import { type NoteKind, parseNotes } from '../core/notes-outline.ts'
import { caretLine, completeKeyword, type Edit, edit, keywordCompletion, KIND_KEYWORDS, toggleKind } from './outline-editing.ts'

/** What the keyword tooltip shows, and what picking from it writes. */

export interface KeywordHelp {
  kinds: NoteKind[]
  /** Whether choosing one writes it on the line. */
  pickable: boolean
}

function lineAt(value: Edit) {
  const index = value.text.slice(0, value.head).split('\n').length - 1
  // The whole text is read, so a line inside a code block stays code.
  return parseNotes(value.text)[index]
}

/** The line's own keyword, or the whole list on a line without one. Null in code. */
export function helpAt(value: Edit): KeywordHelp | null {
  const line = lineAt(value)
  if (line.code) return null
  if (line.hasKeyword && line.kind !== 'heading') return { kinds: [line.kind], pickable: false }
  return { kinds: [...KIND_KEYWORDS.keys()], pickable: line.kind !== 'heading' }
}

/** Whether a space just typed here asks for the list: the caret ends a line with nothing but its indent and bullet. */
export function offersKeywords(value: Edit): boolean {
  if (value.anchor !== value.head) return false
  const { line, end } = caretLine(value)
  return value.head === end && !lineAt(value).code && !line.hasKeyword && line.body === ''
}

/** Write `kind` on the caret's line: in place of letters begun, or in front of what the line says. */
export function pickKeyword(value: Edit, kind: NoteKind): Edit {
  const keyword = KIND_KEYWORDS.get(kind)!
  const completion = keywordCompletion(value)
  if (completion) return completeKeyword(value, { ...completion, kind, keyword })
  const { line, start, end } = caretLine(value)
  const bare = line.isBlank || (line.hasBullet && line.body === '')
  if (!bare) return toggleKind(value, kind)
  // The space that asked for the list is not half a level of indent.
  const written = line.hasBullet ? `${line.raw.trimEnd()} ${keyword}` : `${line.indent.slice(0, line.indent.length - (line.indent.length % 2))}- ${keyword}`
  return edit(value.text.slice(0, start) + written + value.text.slice(end), start + written.length)
}
