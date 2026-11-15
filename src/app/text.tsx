import { openUrl } from '@tauri-apps/plugin-opener'
import type { ReactNode } from 'react'
import { parseInline } from '../core/notes-outline.ts'
import { isDesktop } from '../vault/index.ts'

/**
 * Open a link in the person's own browser. Nothing from outside is ever
 * shown inside the program's window, and the program itself asks nothing of
 * the address: the browser does.
 */
export function openLink(url: string): void {
  if (!/^https?:\/\//i.test(url)) return
  if (isDesktop) void openUrl(url).catch(() => {})
  else window.open(url, '_blank', 'noopener,noreferrer')
}

/** A link to the web. It is the one thing in the program that takes the pointing hand. */
function Link({ url, children }: { url: string; children: ReactNode }) {
  return (
    <a
      className="link"
      href={url}
      title={url}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        openLink(url)
      }}
      onKeyDown={(event) => {
        // Enter on a link opens the link, and not the row it sits in.
        if (event.key === 'Enter') event.stopPropagation()
      }}
    >
      {children}
    </a>
  )
}

/**
 * What a person wrote, with its inline markdown drawn: bold, italics, code,
 * links and bare addresses. A bet, a pool line, a next bet, a goal and an
 * artifact can all hold it.
 */
export function Inline({ text }: { text: string }) {
  return (
    <>
      {parseInline(text).map((run) => {
        const inner = text.slice(run.innerStart, run.innerEnd)
        const key = `${run.start}-${run.kind}`
        if (run.kind === 'bold') return <strong key={key}>{inner}</strong>
        if (run.kind === 'italic') return <em key={key}>{inner}</em>
        if (run.kind === 'code') return <code key={key}>{inner}</code>
        if (run.kind === 'link' || run.kind === 'url')
          return (
            <Link key={key} url={run.url ?? inner}>
              {inner}
            </Link>
          )
        if (run.kind === 'todoWord')
          return (
            <span key={key} className="n-todo-word">
              {inner}
            </span>
          )
        return <span key={key}>{inner}</span>
      })}
    </>
  )
}

/** "I bet I could" in soft ink, then what was bet. */
export function BetText({ text }: { text: string }) {
  return (
    <>
      <span className="soft">I bet I could </span>
      <Inline text={text} />
    </>
  )
}
