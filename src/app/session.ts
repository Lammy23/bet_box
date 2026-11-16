import { useSyncExternalStore } from 'react'
import { writeAgentFiles } from '../vault/agent-files.ts'
import type { KitResult } from '../vault/agent-kit.ts'
import { MemoryFiles, type VaultFiles } from '../vault/files.ts'
import { isDesktop, rememberedVault, rememberVault } from '../vault/index.ts'
import { sampleFiles } from '../vault/sample.ts'
import { VaultStore, type VaultState } from '../vault/store.ts'
import { FolderFiles, stopWatching } from '../vault/tauri.ts'

// The clock every screen reads. It lives on its own, so the pill can have it without the vault.
export { useNow } from './now.ts'

/**
 * Which vault is open, if any, for the whole program. There is one at a
 * time. In a browser tab, where there is no folder to open, a vault of
 * sample bets held in memory stands in for one.
 */
export type Session = { status: 'closed'; error: string | null } | { status: 'opening'; path: string } | { status: 'open'; store: VaultStore }

let session: Session = { status: 'closed', error: null }
const listeners = new Set<() => void>()
let unwatch: (() => void) | null = null
/** The folder of the vault that is open, for writing the files for agents into it. Null for the sample. */
let folder: VaultFiles | null = null

function set(next: Session): void {
  session = next
  for (const listener of [...listeners]) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getSession(): Session {
  return session
}

/** The session, kept up to date wherever it is shown. */
export function useSession(): Session {
  return useSyncExternalStore(subscribe, getSession)
}

/** Open a folder as the vault. If it cannot be opened, no vault is open and the reason is kept to show. */
export async function openVault(path: string): Promise<void> {
  await closeVault()
  set({ status: 'opening', path })
  try {
    const files = await FolderFiles.open(path)
    const store = await VaultStore.open(files)
    folder = files
    unwatch = store.watch()
    rememberVault(path)
    set({ status: 'open', store })
    // The files for agents, kept up to date. A vault that cannot take them still opens.
    void writeAgentFiles(files).catch((failure) => console.warn('The files for agents could not be written:', failure))
  } catch (failure) {
    set({ status: 'closed', error: failure instanceof Error ? failure.message : String(failure) })
  }
}

/** Write the files for agents into the open vault's folder again, leaving alone any the person changed. Null for the sample. */
export function writeAgentFilesNow(): Promise<KitResult> | null {
  return folder ? writeAgentFiles(folder) : null
}

/** Open the sample vault that the preview in a browser tab shows. */
export async function openSample(): Promise<void> {
  const store = await VaultStore.open(new MemoryFiles('Sample vault', sampleFiles()))
  unwatch = store.watch()
  set({ status: 'open', store })
}

/** Close the vault and go back to choosing one. The folder is not touched. */
export async function closeVault(): Promise<void> {
  folder = null
  unwatch?.()
  unwatch = null
  if (session.status === 'open' && isDesktop) await stopWatching().catch(() => {})
  if (session.status !== 'closed') set({ status: 'closed', error: null })
}

/** Leave the vault that is open and forget that it was, so the program starts at the choice of vaults. */
export async function switchVault(): Promise<void> {
  rememberVault(null)
  await closeVault()
}

/** At start: open the vault that was open last time, or the sample in a browser tab. */
export async function openAtStart(): Promise<void> {
  if (!isDesktop) return openSample()
  const last = rememberedVault()
  if (last) await openVault(last)
}

/** Everything in the open vault, kept up to date as it changes. */
export function useVault(store: VaultStore): VaultState {
  return useSyncExternalStore(store.subscribe, store.getState)
}
