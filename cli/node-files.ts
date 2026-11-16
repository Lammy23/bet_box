import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { VaultFile, VaultFiles } from '../src/vault/files.ts'

/** The folders a vault keeps its own files in. Anything else in it (AGENTS.md, .claude, .ibeticould) is not read. */
const FOLDERS = ['bets', 'projects', 'pool']
const SETTINGS = 'settings.json'

/**
 * A vault's folder on disk, as the command line sees it, for the same store
 * the program uses. Every path is resolved inside the vault, and one that
 * would lead out of it is refused, as Type Card's resolve_inside does.
 *
 * It never deletes. When the rules say a file is done with (a pool line
 * whose bet was finished), the file is left where it is: the store hides it
 * all the same, and the program, which sends files to the Recycle Bin, takes
 * it away the next time it reads the vault.
 */
export class NodeFiles implements VaultFiles {
  readonly name: string
  readonly path: string

  constructor(folder: string) {
    this.path = resolve(folder)
    this.name = basename(this.path)
  }

  /** The file on disk for a path inside the vault. Throws for one that leads outside it. */
  inside(path: string): string {
    const full = resolve(this.path, path)
    const within = relative(this.path, full)
    if (within === '' || within.startsWith('..') || isAbsolute(within)) throw new Error(`${path} is not inside the vault.`)
    return full
  }

  async list(): Promise<VaultFile[]> {
    const found: VaultFile[] = []
    if (existsSync(join(this.path, SETTINGS))) found.push((await this.read(SETTINGS))!)
    for (const folder of FOLDERS) {
      const dir = join(this.path, folder)
      if (!existsSync(dir)) continue
      for (const name of readdirSync(dir, { recursive: true })) {
        const path = `${folder}/${String(name).split(sep).join('/')}`
        if (!path.endsWith('.md') || !statSync(join(this.path, path)).isFile()) continue
        const file = await this.read(path)
        if (file) found.push(file)
      }
    }
    return found.sort((a, b) => a.path.localeCompare(b.path))
  }

  async read(path: string): Promise<VaultFile | null> {
    const full = this.inside(path)
    if (!existsSync(full)) return null
    const stat = statSync(full)
    try {
      return { path, text: readFileSync(full, 'utf8').replace(/^﻿/, ''), modified: stat.mtime, created: stat.birthtime }
    } catch (error) {
      return { path, text: null, error: error instanceof Error ? error.message : String(error) }
    }
  }

  /** Written to a file beside it and moved into place, so nothing ever reads half of it. */
  async write(path: string, text: string): Promise<void> {
    const full = this.inside(path)
    mkdirSync(dirname(full), { recursive: true })
    const temporary = `${full}.${process.pid}.tmp`
    writeFileSync(temporary, text)
    renameSync(temporary, full)
  }

  async remove(_path: string): Promise<void> {
    // Never: see above.
  }

  watch(): () => void {
    // Each call reads the vault afresh, so there is nothing to watch for.
    return () => {}
  }
}
