import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { open } from '@tauri-apps/plugin-dialog'
import type { VaultFile, VaultFiles } from './files.ts'

/**
 * A vault that is a folder on disk, reached through the shell. Every path
 * given to the shell is resolved inside the vault's folder there, so nothing
 * here can read or write anywhere else.
 */

/** A file as the shell gives it: times in milliseconds since 1970. */
interface ShellFile {
  path: string
  text: string | null
  error: string | null
  modified: number | null
  created: number | null
}

interface ShellVault {
  path: string
  name: string
  files: ShellFile[]
}

function fileOf(file: ShellFile): VaultFile {
  const entry: VaultFile = { path: file.path, text: file.text }
  if (file.error !== null) entry.error = file.error
  if (file.modified !== null) entry.modified = new Date(file.modified)
  if (file.created !== null) entry.created = new Date(file.created)
  return entry
}

/** What the shell says went wrong, as an error with those words. */
function failure(reason: unknown): Error {
  return reason instanceof Error ? reason : new Error(String(reason))
}

async function ask<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  try {
    return await invoke<T>(command, args)
  } catch (reason) {
    throw failure(reason)
  }
}

/** Whether two spellings of a folder on disk are the same folder: `C:\a\b` and `C:/a/b` are. */
export function samePath(a: string, b: string): boolean {
  return a.replaceAll('\\', '/') === b.replaceAll('\\', '/')
}

export class FolderFiles implements VaultFiles {
  readonly name: string
  readonly path: string
  private first: VaultFile[] | null

  private constructor(vault: ShellVault) {
    this.name = vault.name
    this.path = vault.path
    this.first = vault.files.map(fileOf)
  }

  /** Open a folder as a vault. The shell reads it and starts watching it. */
  static async open(path: string): Promise<FolderFiles> {
    return new FolderFiles(await ask<ShellVault>('vault_open', { path }))
  }

  async list(): Promise<VaultFile[]> {
    // Opening has already read every file once.
    if (this.first) {
      const files = this.first
      this.first = null
      return files
    }
    return (await ask<ShellVault>('vault_open', { path: this.path })).files.map(fileOf)
  }

  async read(path: string): Promise<VaultFile | null> {
    const file = await ask<ShellFile | null>('vault_read_file', { vault: this.path, inside: path })
    return file ? fileOf(file) : null
  }

  write(path: string, text: string): Promise<void> {
    return ask('vault_write_file', { vault: this.path, inside: path, text })
  }

  remove(path: string): Promise<void> {
    return ask('vault_remove_file', { vault: this.path, inside: path })
  }

  watch(onChange: (paths: string[]) => void): () => void {
    let stopped = false
    let stop = () => {}
    void listen<{ vault: string; paths: string[] }>('vault-changed', (event) => {
      // The shell may name the folder with the other slash than it was opened with: the same folder either way.
      if (samePath(event.payload.vault, this.path)) onChange(event.payload.paths)
    }).then((unlisten) => {
      if (stopped) unlisten()
      else stop = unlisten
    })
    return () => {
      stopped = true
      stop()
    }
  }
}

/** Stop the shell watching the vault that was open. */
export function stopWatching(): Promise<void> {
  return ask('vault_close')
}

/** The folder offered as the place for a new vault: Documents. */
export function defaultVaultParent(): Promise<string | null> {
  return ask<string | null>('default_vault_parent')
}

/** Make a new, empty vault and give its path. */
export function createVault(parent: string, name: string): Promise<string> {
  return ask<string>('vault_create', { parent, name })
}

/** Ask the person for a folder, with the system's own dialog. Null when they back out. */
export async function pickFolder(title: string, from?: string): Promise<string | null> {
  const picked = await open({ directory: true, multiple: false, title, defaultPath: from })
  return typeof picked === 'string' ? picked : null
}

/** Ask the person for the JSON file they exported from the web app's database. Null when they back out. */
export async function pickExport(): Promise<string | null> {
  const picked = await open({ multiple: false, title: 'Choose the file exported from Firebase', filters: [{ name: 'JSON', extensions: ['json'] }] })
  return typeof picked === 'string' ? picked : null
}

/** Read that file. It is read on this machine and goes nowhere else. */
export function readExport(path: string): Promise<string> {
  return ask<string>('export_read', { path })
}
