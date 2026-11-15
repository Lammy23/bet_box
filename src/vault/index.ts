import { isTauri } from '@tauri-apps/api/core'

/** True inside the desktop program, false in an ordinary browser tab. */
export const isDesktop = isTauri()

const VAULT_KEY = 'ibeticould.vault'
const KNOWN_KEY = 'ibeticould.vaults'

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function store(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // Without storage the choice lasts until the program is closed.
  }
}

/** The vault that was open last time, so the program can open it again. */
export function rememberedVault(): string | null {
  return stored(VAULT_KEY)
}

/** Remember which vault is open, or that none is. A vault that is opened joins the list of known ones. */
export function rememberVault(path: string | null): void {
  store(VAULT_KEY, path)
  if (path !== null) store(KNOWN_KEY, JSON.stringify([path, ...knownVaults().filter((known) => known !== path)]))
}

/**
 * Every vault that has been opened on this computer, the most recent first,
 * so one can be chosen from a list and need not be found again on disk. It
 * is a list of folders and nothing more: taking one off it leaves the folder
 * alone.
 */
export function knownVaults(): string[] {
  let known: string[] = []
  try {
    const kept: unknown = JSON.parse(stored(KNOWN_KEY) ?? '[]')
    if (Array.isArray(kept)) known = kept.filter((path): path is string => typeof path === 'string' && path !== '')
  } catch {
    // A list that cannot be read is started again.
  }
  return known
}

/** Take a vault off the list. Its folder is not touched. */
export function forgetVault(path: string): void {
  store(KNOWN_KEY, JSON.stringify(knownVaults().filter((known) => known !== path)))
  if (rememberedVault() === path) store(VAULT_KEY, null)
}

/** What a vault is called: the name of its folder. */
export function vaultName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path
}
