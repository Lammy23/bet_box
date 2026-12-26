import { useMemo, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { kindWord, type NoteLine, parseNotes } from '../core/notes-outline.ts'
import { Inline } from '../app/text.tsx'
import { edit, flipCheckbox } from './outline-editing.ts'
import { kindFamily } from './style-runs.ts'

/**
 * The notes drawn as they read: a tree whose branches fold, with each
 * kind of line in its colour, headings as headings, boxes that tick, and
 * code set apart. It changes nothing but a ticked box.
 */

interface Block {
  /** The line this block is drawn from. For code, the opening fence. */
  line: NoteLine
  /** The lines of a code block, without its fences. */
  code?: string[]
  /** Whether lines under this one sit deeper, or, for a heading, belong to its section. */
  parent: boolean
  /** The lines hidden when this one is folded: from `index + 1` up to this. */
  until: number
}

function blocksOf(text: string): Block[] {
  const lines = parseNotes(text)
  const blocks: Block[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line.code) {
      const code: string[] = []
      let end = i
      for (let j = i + 1; j < lines.length && lines[j].code; j++) {
        end = j
        if (lines[j].fence) break
        code.push(lines[j].raw.slice(Math.min(line.indentEnd, lines[j].indentEnd)))
      }
      blocks.push({ line, code, parent: false, until: i })
      i = end
      continue
    }
    if (line.isBlank) continue
    blocks.push({ line, parent: false, until: i })
  }
  // A line owns the deeper lines after it. A heading owns everything up to the next heading at its level or above.
  blocks.forEach((block, index) => {
    let until = index
    for (let j = index + 1; j < blocks.length; j++) {
      const next = blocks[j].line
      const inside = block.line.kind === 'heading' ? !(next.kind === 'heading' && next.headingLevel <= block.line.headingLevel) : next.depth > block.line.depth && next.kind !== 'heading'
      if (!inside) break
      until = j
    }
    block.parent = until > index
    block.until = until
  })
  return blocks
}

export function OutlineView({ text, onChange, empty }: { text: string; onChange?: (text: string) => void; empty: string }) {
  const blocks = useMemo(() => blocksOf(text), [text])
  const [folded, setFolded] = useState<ReadonlySet<number>>(new Set())
  // The code block that was just copied, so its button can say so for a moment.
  const [copied, setCopied] = useState<number | null>(null)
  const copy = (block: Block) => {
    void navigator.clipboard.writeText((block.code ?? []).join('\n')).then(
      () => {
        setCopied(block.line.index)
        setTimeout(() => setCopied((now) => (now === block.line.index ? null : now)), 2000)
      },
      () => {},
    )
  }

  if (blocks.length === 0) return <p className="outline-empty soft">{empty}</p>

  const hidden = new Set<number>()
  blocks.forEach((block, index) => {
    if (folded.has(block.line.index) && !hidden.has(index)) for (let j = index + 1; j <= block.until; j++) hidden.add(j)
  })
  const fold = (line: number, to?: boolean) =>
    setFolded((now) => {
      const next = new Set(now)
      if (to ?? !next.has(line)) next.add(line)
      else next.delete(line)
      return next
    })
  const tick = (line: NoteLine) => onChange?.(flipCheckbox(edit(text), line.index).text)

  return (
    <ul className="outline selectable" role="tree" aria-label="Outline">
      {blocks.map((block, index) => {
        if (hidden.has(index)) return null
        const { line } = block
        const isFolded = folded.has(line.index)
        const onKey = (event: KeyboardEvent<HTMLLIElement>) => {
          if (event.target !== event.currentTarget) return
          if (event.key === 'ArrowRight' && block.parent && isFolded) fold(line.index, false)
          else if (event.key === 'ArrowLeft' && block.parent && !isFolded) fold(line.index, true)
          else if (event.key === 'Enter' || event.key === ' ') {
            if (block.code) copy(block)
            else if (line.hasCheckbox && onChange) tick(line)
            else if (block.parent) fold(line.index)
            else return
          } else return
          event.preventDefault()
        }
        const depth = line.kind === 'heading' ? 0 : line.depth
        return (
          <li
            key={line.index}
            role="treeitem"
            aria-expanded={block.parent ? !isFolded : undefined}
            aria-level={depth + 1}
            data-row
            tabIndex={0}
            className={`outline-line${depth > 0 ? ' n-guides' : ''}${line.kind === 'heading' ? ` outline-heading outline-h${Math.min(line.headingLevel, 3)}` : ''}${line.checked === true ? ' outline-done' : ''}`}
            style={{ '--depth': depth, paddingLeft: `calc(var(--gutter) + ${depth} * var(--level))` } as CSSProperties}
            onKeyDown={onKey}
          >
            {block.parent ? (
              <button type="button" className="outline-fold" tabIndex={-1} aria-label={isFolded ? 'Unfold' : 'Fold'} onClick={() => fold(line.index)}>
                <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
                  <path d={isFolded ? 'M2 1l4 3-4 3z' : 'M1 2l3 4 3-4z'} fill="currentColor" />
                </svg>
              </button>
            ) : (
              <span className="outline-fold" aria-hidden="true" />
            )}
            {block.code ? (
              <div className="outline-code">
                <pre>
                  <code>{block.code.join('\n')}</code>
                </pre>
                <button type="button" className="btn btn-quiet" tabIndex={-1} title="Copy the code (Enter)" onClick={() => copy(block)}>
                  {copied === line.index ? 'Copied' : 'Copy'}
                </button>
              </div>
            ) : line.isRule ? (
              <hr className="outline-rule" />
            ) : (
              <span className={line.isQuote ? 'outline-text outline-quote' : 'outline-text'}>
                {line.hasCheckbox && (
                  <input type="checkbox" className="outline-box" tabIndex={-1} checked={line.checked === true} disabled={!onChange} aria-label={line.checked === true ? 'Done' : 'Not done'} onChange={() => tick(line)} />
                )}
                {line.hasKeyword && line.kind !== 'heading' && <span className={`n-keyword n-kind-${line.kind === 'todo' && line.checked === true ? 'done' : kindFamily(line.kind)}`}>{kindWord(line.kind)} </span>}
                <Inline text={(line.isQuote ? line.quoted : line.body).trim()} />
                {isFolded && <span className="soft"> …</span>}
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}
