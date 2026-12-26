// Runs Tauri's own command line. `npm run tauri dev` first finds a free port, so a second copy of
// the program can run beside the first. Every other command goes through as it was typed.

import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { devArguments, FIRST_PORT, freePort } from './dev-port.ts'

const typed = process.argv.slice(2)
let args = typed
if (typed[0] === 'dev' && !typed.includes('--help') && !typed.includes('-h')) {
  const port = await freePort()
  if (port !== FIRST_PORT) console.log(`Port ${FIRST_PORT} is taken, using ${port}.`)
  args = devArguments(typed, port)
}

const tauri = spawn(process.execPath, [join(import.meta.dirname, '../node_modules/@tauri-apps/cli/tauri.js'), ...args], { stdio: 'inherit' })
// Ctrl+C reaches Tauri too. Wait for it to stop its own processes, then end with its code.
process.on('SIGINT', () => {})
tauri.on('error', (error) => {
  console.error(error.message)
  process.exitCode = 1
})
tauri.on('exit', (code) => {
  process.exitCode = code ?? 1
})
