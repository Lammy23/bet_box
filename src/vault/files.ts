/**
 * The files of a vault, as text and nothing more. What they mean is worked
 * out by the store that sits on this. There are two of these: one that asks
 * the shell for a folder on disk, and one in memory for tests and for the
 * preview in a browser tab.
 */

/** One file of a vault. `text` is null when the file is there and could not be read as text; `error` says why. */
export interface VaultFile {
  /** Where it is inside the vault, with `/` between folders. */
  path: string
  text: string | null
  error?: string
  modified?: Date
  created?: Date
}

export interface VaultFiles {
  /** What the vault is called: the name of its folder. */
  readonly name: string
  /** The folder on disk. Null in the browser preview, which has no folder. */
  readonly path: string | null
  /** Every file of the vault: the settings, and each bet, project and pool line. */
  list(): Promise<VaultFile[]>
  /** One file as it is now, or null when there is none. */
  read(path: string): Promise<VaultFile | null>
  /** Write a file whole, making its folders. Nothing ever reads half of it. */
  write(path: string, text: string): Promise<void>
  /** Move a file to the Recycle Bin. */
  remove(path: string): Promise<void>
  /** Be told which files changed, a moment after the folder goes quiet. Returns the way to stop being told. */
  watch(onChange: (paths: string[]) => void): () => void
}

/** A vault held in memory. Nothing is kept when the page closes. */
export class MemoryFiles implements VaultFiles {
  readonly name: string
  readonly path = null
  private readonly files = new Map<string, { text: string; modified: Date; created: Date }>()
  private readonly watchers = new Set<(paths: string[]) => void>()
  private readonly clock: () => Date
  /** Every write the store asked for, in order, for tests to look at. */
  readonly writes: string[] = []
  /** Every file the store sent to the bin, in order. */
  readonly removed: string[] = []

  constructor(name = 'My vault', seed: Record<string, string> = {}, clock: () => Date = () => new Date()) {
    this.name = name
    this.clock = clock
    for (const [path, text] of Object.entries(seed)) this.files.set(path, { text, modified: clock(), created: clock() })
  }

  async list(): Promise<VaultFile[]> {
    return [...this.files.keys()].sort().map((path) => this.entry(path)!)
  }

  async read(path: string): Promise<VaultFile | null> {
    return this.entry(path)
  }

  async write(path: string, text: string): Promise<void> {
    this.writes.push(path)
    this.set(path, text)
    // A folder on disk reports the program's own writes too, so this does as well.
    this.tell([path])
  }

  async remove(path: string): Promise<void> {
    this.removed.push(path)
    this.files.delete(path)
    this.tell([path])
  }

  watch(onChange: (paths: string[]) => void): () => void {
    this.watchers.add(onChange)
    return () => this.watchers.delete(onChange)
  }

  /** A change made by something else: an editor, an agent, a sync tool. Null takes the file away. */
  outside(path: string, text: string | null): void {
    if (text === null) this.files.delete(path)
    else this.set(path, text)
    this.tell([path])
  }

  /** The text of a file as it stands, for tests. */
  text(path: string): string | undefined {
    return this.files.get(path)?.text
  }

  /** Every path in the vault, sorted. */
  paths(): string[] {
    return [...this.files.keys()].sort()
  }

  private set(path: string, text: string): void {
    const now = this.clock()
    this.files.set(path, { text, modified: now, created: this.files.get(path)?.created ?? now })
  }

  private entry(path: string): VaultFile | null {
    const file = this.files.get(path)
    return file ? { path, text: file.text, modified: file.modified, created: file.created } : null
  }

  private tell(paths: string[]): void {
    for (const watcher of [...this.watchers]) queueMicrotask(() => watcher(paths))
  }
}
