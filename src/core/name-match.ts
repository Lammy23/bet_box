/**
 * Matching what is typed against short names, loosely, so a few letters
 * find a project: "cap", "proj", "cp" and "cpst" all find "Capstone
 * project". Closer matches rank first, and a match on the start of the name
 * beats every other kind, so the best one can be completed in place.
 */

const WORD_BREAK = /[\s\-_/.:]+/

/**
 * How well `query` matches `name`, ignoring case: lower is better and null
 * is no match.
 *
 * 0. the whole name
 * 1. the start of the name
 * 2. the start of a later word
 * 3. the first letters of its words, as "cp" for "Capstone project"
 * 4. anywhere inside it
 * 5. its letters in order, with gaps
 */
export function nameMatchScore(query: string, name: string): number | null {
  const q = query.trim().toLowerCase()
  const n = name.trim().toLowerCase()
  if (q === '' || n === '') return null
  if (n === q) return 0
  if (n.startsWith(q)) return 1
  const words = n.split(WORD_BREAK).filter((word) => word !== '')
  if (words.slice(1).some((word) => word.startsWith(q))) return 2
  if (
    q.length > 1 &&
    words
      .map((word) => word[0])
      .join('')
      .startsWith(q)
  )
    return 3
  if (n.includes(q)) return 4
  return inOrder(q.replaceAll(' ', ''), n) ? 5 : null
}

function inOrder(letters: string, name: string): boolean {
  let at = 0
  for (const letter of letters) {
    at = name.indexOf(letter, at)
    if (at < 0) return false
    at += letter.length
  }
  return true
}

/**
 * The items whose name matches `query`, best first. Equally good matches
 * keep their order. A blank query matches everything.
 */
export function matchByName<T>(query: string, items: Iterable<T>, nameOf: (item: T) => string): T[] {
  const all = [...items]
  if (query.trim() === '') return all
  const scored: { score: number; index: number; item: T }[] = []
  all.forEach((item, index) => {
    const score = nameMatchScore(query, nameOf(item))
    if (score !== null) scored.push({ score, index, item })
  })
  scored.sort((a, b) => a.score - b.score || a.index - b.index)
  return scored.map((entry) => entry.item)
}

/** What the box that finds anything needs to know of an entry to rank it. */
export interface Findable {
  label: string
  /** "Action", "Running", "Pool" and so on. With nothing typed, only running bets and actions show. */
  kind: string
}

/**
 * What the box that finds anything shows for `query`: with nothing typed,
 * the running bets and then the actions; otherwise the closest matches of
 * everything.
 */
export function paletteMatches<T extends Findable>(query: string, entries: readonly T[], limit = 9): T[] {
  if (query.trim() === '') {
    return [...entries.filter((entry) => entry.kind === 'Running'), ...entries.filter((entry) => entry.kind === 'Action')].slice(0, limit)
  }
  const ranked = matchByName(query, entries, (entry) => entry.label)
  // Letters that are merely in order match too much of a long label to sit
  // beside closer matches. They show only when nothing closer does.
  const close = ranked.filter((entry) => nameMatchScore(query, entry.label)! < 5)
  return (close.length === 0 ? ranked : close).slice(0, limit)
}
