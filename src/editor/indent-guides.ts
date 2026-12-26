import { parseNotes } from '../core/notes-outline.ts'

/**
 * Where each line sits in the outline, for drawing: how many guide lines it
 * has, and which stretches of its indent stand for one level each, so the
 * editor can draw every level equally wide whatever was typed there. The
 * text itself is not changed.
 */
export interface GuideLine {
  index: number
  /** Where the line starts in the whole text. */
  offset: number
  depth: number
  /** One `[from, to]` in the line's indent for each level, outermost first. */
  levels: [from: number, to: number][]
}

const widthOf = (char: string) => (char === '\t' ? 4 : 1)

/** How many characters of `indent` reach `columns`. */
function charsTo(indent: string, columns: number): number {
  let chars = 0
  for (let at = 0; chars < indent.length && at < columns; chars++) at += widthOf(indent[chars])
  return chars
}

export function indentGuides(text: string): GuideLine[] {
  let stack: number[] = []
  let fence: GuideLine | null = null
  const blank: number[] = []
  const guides = parseNotes(text).map((line): GuideLine => {
    const at = { index: line.index, offset: line.offset }
    if (line.code && !line.fence && fence) {
      return { ...at, depth: fence.depth, levels: fence.levels.filter(([, to]) => to <= line.indentEnd) }
    }
    const indent = line.indent
    const columns = [...indent].reduce((sum, char) => sum + widthOf(char), 0)
    const above = stack.filter((level) => level <= columns)
    if (above.length === 0 || above[above.length - 1] < columns) above.push(columns)
    const levels = above.slice(1).map((level, k): [number, number] => [charsTo(indent, above[k]), charsTo(indent, level)])
    const guide = { ...at, depth: above.length - 1, levels }
    // An empty line is drawn by its own indent, and does not end the branches around it.
    if (line.isBlank && !line.code) {
      if (indent === '') blank.push(line.index)
    } else stack = above
    if (line.fence) fence = fence ? null : guide
    return guide
  })
  // A line with nothing on it at all carries the guides that go on past it.
  for (const index of blank) {
    let after = index + 1
    while (blank.includes(after)) after++
    guides[index].depth = Math.min(guides[index - 1]?.depth ?? 0, guides[after]?.depth ?? 0)
  }
  return guides
}
