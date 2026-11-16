import { watch } from 'node:fs'
import type { PoolItem } from '../src/core/pool-item.ts'
import { waitingForAgent } from '../src/core/pool-standing.ts'
import { formatShort } from '../src/core/durations.ts'
import { VaultStore } from '../src/vault/store.ts'
import { NodeFiles } from './node-files.ts'

/** A ticket waiting for an agent, as words and data an agent can act on. */
export interface Waiting {
  item: PoolItem
  project?: string
  /** What an agent is told: what the ticket is, and how to take it. */
  words: string
}

/** How long the folder has to be quiet after a change before it is read. */
const SETTLE_MS = 250
/** How often it is read anyway, in case a change was not reported. */
const FALLBACK_MS = 15_000

/** The tickets waiting for an agent in the vault now, the longest waiting first. */
export async function waitingNow(folder: string): Promise<Waiting[]> {
  const state = (await VaultStore.open(new NodeFiles(folder))).getState()
  return waitingForAgent(state.pool.values(), state.bets).map((item) => {
    const project = item.projectId === undefined ? undefined : state.projects.get(item.projectId)?.name
    const about = [project, item.kind, item.assigned === undefined ? undefined : `${formatShort(item.assigned)} allotted`].filter(Boolean).join(', ')
    return {
      item,
      ...(project ? { project } : {}),
      words: `A ticket was handed to an agent: "${item.text}"${about ? ` (${about})` : ''}. Take it with start_bet, ticket ${item.id}, and work it as get_guide says.`,
    }
  })
}

/**
 * Be told each time the vault is read anew: when anything in the folder
 * changes, a moment after it goes quiet, and every so often in case a change
 * was missed. `onRead` gets the tickets waiting then. Returns the way to stop.
 */
export function watchWaiting(folder: string, onRead: (waiting: Waiting[]) => void): () => void {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let reading = false
  let again = false
  const read = async () => {
    if (reading) {
      again = true
      return
    }
    reading = true
    try {
      const waiting = await waitingNow(folder)
      if (!stopped) onRead(waiting)
    } catch {
      // A vault caught half-written is read again on the next change.
    } finally {
      reading = false
      if (again && !stopped) {
        again = false
        void read()
      }
    }
  }
  const soon = () => {
    clearTimeout(timer)
    timer = setTimeout(() => void read(), SETTLE_MS)
  }
  let watcher: ReturnType<typeof watch> | undefined
  try {
    watcher = watch(folder, { recursive: true }, (_event, name) => {
      const path = String(name ?? '').replaceAll('\\', '/')
      // Only the program's own folders say anything about tickets.
      if (path === '' || /^(pool|bets)\//.test(path)) soon()
    })
  } catch {
    // Without a watcher the folder is still read every so often.
  }
  const every = setInterval(() => void read(), FALLBACK_MS)
  void read()
  return () => {
    stopped = true
    clearTimeout(timer)
    clearInterval(every)
    watcher?.close()
  }
}

/**
 * Wait for a ticket to be waiting for an agent, for up to `ms`. Resolves with
 * the one waiting longest, at once if one already is, or null when the time
 * is up.
 */
export function nextWaiting(folder: string, ms: number): Promise<Waiting | null> {
  return new Promise((resolve) => {
    let done = false
    const finish = (found: Waiting | null) => {
      if (done) return
      done = true
      clearTimeout(limit)
      stop()
      resolve(found)
    }
    const limit = setTimeout(() => finish(null), ms)
    const stop = watchWaiting(folder, (waiting) => {
      if (waiting.length > 0) finish(waiting[0])
    })
  })
}

/** A key that changes when the person hands a ticket over again, so it is told about once each time. */
export function handOverKey(item: PoolItem): string {
  return `${item.id}@${item.touchedAt.toISOString()}`
}
