import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, type Plugin } from 'vite'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * The command line as one JavaScript file with nothing to install: the MCP
 * server, the checker and every rule of the program's core they use. This
 * is the file the program writes into a vault as `.ibeticould/ibeticould.mjs`,
 * so an agent working there needs Node and nothing else. Adapted from Type
 * Card's tools/bundle-cli.ts.
 */
export async function bundleCli(): Promise<string> {
  const result = await build({
    root,
    configFile: false,
    logLevel: 'silent',
    // The whole of it goes into the one file, the program's own modules and all.
    ssr: { noExternal: true },
    build: {
      ssr: join(root, 'cli', 'ibeticould.ts'),
      write: false,
      minify: false,
      target: 'node20',
      rolldownOptions: { output: { format: 'es', codeSplitting: false } },
    },
  })
  const outputs = Array.isArray(result) ? result : [result]
  const chunks = outputs.flatMap((output) => ('output' in output ? output.output : [])).filter((file) => file.type === 'chunk')
  if (chunks.length !== 1) throw new Error(`expected the command line to bundle into one file, and got ${chunks.length}`)
  return `// I bet I could's server for agents, and its checker. The program wrote this file and replaces it when it updates.\n// Run it with Node:  node .ibeticould/ibeticould.mjs mcp <vault>\n${chunks[0].code}`
}

/**
 * Lets the program import the bundled command as text: `import cli from 'virtual:ibeticould-cli'`.
 * It is bundled once, when it is first asked for.
 */
export function cliBundle(): Plugin {
  const id = 'virtual:ibeticould-cli'
  let bundled: Promise<string> | null = null
  return {
    name: 'ibeticould-cli',
    resolveId: (source) => (source === id ? `\0${id}` : null),
    async load(resolved) {
      if (resolved !== `\0${id}`) return null
      bundled ??= bundleCli()
      return `export default ${JSON.stringify(await bundled)}`
    },
  }
}
