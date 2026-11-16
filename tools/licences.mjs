// Writes THIRD-PARTY.md: every piece that ships inside the program besides
// its own code, with its version and its licence. The pieces in the window
// come from package.json's dependencies and theirs, read from node_modules.
// The pieces in the program around it are the Rust crates Cargo builds for
// Windows. Run it with `npm run licences` after changing a dependency; a test
// fails while a dependency is missing from the list.
//
// Cargo is asked with --offline, so this makes no request.

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))

/** A package's own package.json, looked for beside the one that needs it first, as Node looks for it. */
function findPackage(name, from) {
  for (let folder = from; ; folder = dirname(folder)) {
    const path = join(folder, 'node_modules', name, 'package.json')
    if (existsSync(path)) return { path, json: readJson(path) }
    if (folder === root || dirname(folder) === folder) throw new Error(`${name} is not installed. Run npm install first.`)
  }
}

function licenceOf(json) {
  if (typeof json.license === 'string') return json.license
  if (json.license?.type) return json.license.type
  if (Array.isArray(json.licenses)) return json.licenses.map((each) => each.type ?? each).join(' OR ')
  return 'unknown'
}

/** Every package the window loads: the dependencies, and theirs, but not the tools that only build or test it. */
function windowPackages() {
  const found = new Map()
  const walk = (name, from) => {
    const { path, json } = findPackage(name, from)
    const key = `${json.name}@${json.version}`
    if (found.has(key)) return
    found.set(key, { name: json.name, version: json.version, licence: licenceOf(json) })
    for (const dependency of Object.keys(json.dependencies ?? {})) walk(dependency, dirname(path))
  }
  for (const dependency of Object.keys(readJson(join(root, 'package.json')).dependencies ?? {})) walk(dependency, root)
  return [...found.values()]
}

/** Every crate built into the program for Windows, reached from the program's own crate through normal dependencies. */
function programCrates() {
  const meta = JSON.parse(
    execFileSync('cargo', ['metadata', '--format-version', '1', '--offline', '--filter-platform', 'x86_64-pc-windows-msvc'], {
      cwd: join(root, 'src-tauri'),
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    }),
  )
  const nodes = new Map(meta.resolve.nodes.map((node) => [node.id, node]))
  const reached = new Set()
  const waiting = [meta.resolve.root]
  while (waiting.length > 0) {
    const id = waiting.pop()
    if (reached.has(id)) continue
    reached.add(id)
    for (const dependency of nodes.get(id).deps) if (dependency.dep_kinds.some((kind) => kind.kind === null)) waiting.push(dependency.pkg)
  }
  return meta.packages
    .filter((crate) => reached.has(crate.id) && crate.id !== meta.resolve.root)
    .map((crate) => ({ name: crate.name, version: crate.version, licence: crate.license ?? 'unknown' }))
}

const byName = (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version)
const table = (rows) => ['| Name | Version | Licence |', '| --- | --- | --- |', ...rows.sort(byName).map((row) => `| ${row.name} | ${row.version} | ${row.licence} |`)].join('\n')

const window = windowPackages()
const crates = programCrates()
const unknown = [...window, ...crates].filter((row) => row.licence === 'unknown')
if (unknown.length > 0) throw new Error(`No licence found for ${unknown.map((row) => row.name).join(', ')}`)

const text = `# What ships with I bet I could

I bet I could is under the MIT licence, in [LICENSE](LICENSE). It is built with the pieces below, each under its own licence. Settings, under About, sums this list up.

Written by \`npm run licences\`. Run it again after changing a dependency: a test fails while one is missing here.

## In the window

The packages the page loads, from \`package.json\` and the packages they need. ${window.length} in all.

${table(window)}

## In the program around it

The Rust crates built into the program for Windows, from \`src-tauri/Cargo.lock\`. ${crates.length} in all.

${table(crates)}
`

writeFileSync(join(root, 'THIRD-PARTY.md'), text)
console.log(`THIRD-PARTY.md: ${window.length} packages in the window, ${crates.length} crates in the program.`)
