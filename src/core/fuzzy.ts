/**
 * Finding text that nearly matches what was typed: "garge" finds "Sort the
 * garage". The web app used a package for this. This is a small matcher
 * written for the program, scoring as that package did so the composer
 * suggests the same lines.
 *
 * A match is the typed words found somewhere in the text with a few
 * mistakes: a letter wrong, missing or extra. Its score is the share of
 * the letters that were mistakes, plus how far into the text it starts, a
 * hundredth for each character. 0 is the whole text exactly. The lower the
 * score the better, and anything over the threshold is no match.
 */

/** How loose a match may be. The composer's value. */
export const FUZZY_THRESHOLD = 0.4

/** A match that starts this many characters in costs as much as every letter being wrong. */
const DISTANCE = 100

/**
 * How well `pattern` is found in `text`, ignoring case: 0 for the whole
 * text exactly, rising with mistakes and with how far in the match starts.
 * Null when there is no match at or under `threshold`.
 */
export function fuzzyScore(pattern: string, text: string, threshold = FUZZY_THRESHOLD): number | null {
  const wanted = pattern.toLowerCase()
  const within = text.toLowerCase()
  if (wanted === '' || within === '') return null
  if (wanted === within) return 0

  const m = wanted.length
  const n = within.length
  // The fewest mistakes with which the pattern matches text starting at each
  // place. Worked backwards from the end of both: `row[j]` is the fewest for
  // the pattern from `i` on against text starting at `j`, ending anywhere.
  let row = new Array<number>(n + 1).fill(0)
  for (let i = m - 1; i >= 0; i--) {
    const next = new Array<number>(n + 1)
    next[n] = m - i
    for (let j = n - 1; j >= 0; j--) {
      const swap = row[j + 1] + (wanted[i] === within[j] ? 0 : 1)
      next[j] = Math.min(swap, row[j] + 1, next[j + 1] + 1)
    }
    row = next
  }

  let best: number | null = null
  for (let start = 0; start < n; start++) {
    const score = row[start] / m + start / DISTANCE
    if (score <= threshold && (best === null || score < best)) best = score
  }
  return best
}

/**
 * The items whose text nearly matches `query`, best first. Equally good
 * matches keep their order.
 */
export function fuzzyFilter<T>(query: string, items: readonly T[], textOf: (item: T) => string, threshold = FUZZY_THRESHOLD): T[] {
  const scored: { item: T; score: number; index: number }[] = []
  items.forEach((item, index) => {
    const text = textOf(item)
    if (text === '') return
    const score = fuzzyScore(query, text, threshold)
    if (score !== null) scored.push({ item, score, index })
  })
  scored.sort((a, b) => a.score - b.score || a.index - b.index)
  return scored.map((entry) => entry.item)
}
