import { parseNotes } from '../core/notes-outline.ts'
import { INDENT } from './outline-editing.ts'

/**
 * Where each line sits in the outline, for drawing: how many guide lines it
 * has, and which stretches of its indent stand for one level each, so the
 * editor can draw every level equally wide. A level is what one Tab writes,
 * or one tab character, whatever the lines above do, so every Tab moves a
 * line the same distance. The text itself is not changed.
 */
export interface GuideLine {
  index: number
  /** Where the line starts in the whole text. */
  offset: number
  depth: number
  /** One `[from, to]` in the line's indent for each level, outermost first. */
  levels: [from: number, to: number][]
}

function levelsOf(indent: string): [number, number][] {
  const levels: [number, number][] = []
  for (let at = 0; at < indent.length; ) {
    const length = indent[at] === '\t' ? 1 : indent.startsWith(INDENT, at) ? INDENT.length : 0
    if (length > 0) levels.push([at, at + length])
    at += length || 1
  }
  return levels
}

export function indentGuides(text: string): GuideLine[] {
  const lines = parseNotes(text)
  let fence: GuideLine | null = null
  const guides = lines.map((line): GuideLine => {
    const at = { index: line.index, offset: line.offset }
    // Code keeps its own indent as typed, past the level of its fence.
    if (line.code && !line.fence && fence) {
      return { ...at, depth: fence.depth, levels: fence.levels.filter(([, to]) => to <= line.indentEnd) }
    }
    const levels = levelsOf(line.indent)
    const guide = { ...at, depth: levels.length, levels }
    if (line.fence) fence = fence ? null : guide
    return guide
  })
  // A line with nothing on it at all carries the guides that go on past it.
  const empty = (index: number) => lines[index]?.raw === '' && !lines[index].code
  for (let index = 0; index < lines.length; index++) {
    if (!empty(index)) continue
    let after = index + 1
    while (empty(after)) after++
    guides[index].depth = Math.min(guides[index - 1]?.depth ?? 0, guides[after]?.depth ?? 0)
  }
  return guides
}
