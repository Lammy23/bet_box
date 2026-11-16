import cli from 'virtual:ibeticould-cli'
import { type KitIO, syncKit, type KitResult } from './agent-kit.ts'
import type { VaultFiles } from './files.ts'

/** Everything under the repository's agent-files/ folder, as text. */
const sources = import.meta.glob<string>('../../agent-files/*', { query: '?raw', import: 'default', eager: true })

/** Where the skill goes in a vault. Claude Code looks for skills here by itself. */
export const SKILL_FOLDER = '.claude/skills/ibeticould'
/** The server and checker in one file, which needs only Node. */
export const SERVER_FILE = '.ibeticould/ibeticould.mjs'

/**
 * The files for agents as they are written into a vault: each path inside
 * the vault, with the text that belongs there.
 *
 * - `AGENTS.md` tells any agent opened in the folder what a vault is and its rules.
 * - The skill tells it how to work a ticket.
 * - `.ibeticould/ibeticould.mjs` is the MCP server and the checker.
 */
export function agentFiles(): Record<string, string> {
  const files: Record<string, string> = {}
  for (const [key, raw] of Object.entries(sources)) {
    // Git may have checked the file out with either kind of line ending. A vault gets one kind.
    const text = raw.replace(/\r\n/g, '\n')
    if (key.endsWith('/AGENTS.md')) files['AGENTS.md'] = text
    else if (key.endsWith('/SKILL.md')) files[`${SKILL_FOLDER}/SKILL.md`] = text
  }
  files[SERVER_FILE] = cli
  return files
}

/** Reading and writing a vault's files by their paths inside it, for the files for agents. */
export function kitIO(files: VaultFiles): KitIO {
  return {
    read: async (path) => (await files.read(path))?.text ?? null,
    write: (path, text) => files.write(path, text),
  }
}

/** Bring the files for agents in a vault on disk up to date, leaving alone any the person changed. */
export function writeAgentFiles(files: VaultFiles): Promise<KitResult> {
  return syncKit(kitIO(files), agentFiles())
}

/** The lines to paste into an agent's MCP settings, for the vault in this folder. */
export function mcpConfig(vaultPath: string): string {
  const folder = vaultPath.replaceAll('\\', '/')
  return JSON.stringify({ mcpServers: { ibeticould: { command: 'node', args: [`${folder}/${SERVER_FILE}`, 'mcp', folder] } } }, null, 2)
}
