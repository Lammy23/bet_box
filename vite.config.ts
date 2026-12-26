import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { cliBundle } from './tools/bundle-cli.ts'
import { FIRST_PORT } from './tools/dev-port.ts'

// Tauri sets this when the dev server has to be reachable from another device.
const host = process.env.TAURI_DEV_HOST

export default defineConfig({
  // The command line for agents, bundled into one file, which the program writes into a vault.
  plugins: [react(), cliBundle()],

  // Keep Rust compiler output visible when Vite starts under `tauri dev`.
  clearScreen: false,
  server: {
    // Taken? Vite moves to the next one. `npm run tauri dev` picks the port itself (tools/tauri.ts),
    // because the window has to be told the same one.
    port: FIRST_PORT,
    strictPort: false,
    host: host || false,
    hmr: host ? { protocol: 'ws', host, port: 1421 } : undefined,
    watch: { ignored: ['**/src-tauri/**'] },
  },

  // Two pages: the column, and the pill, which is a window of its own.
  build: {
    rolldownOptions: {
      input: { main: 'index.html', pill: 'pill.html' },
    },
  },

  test: {
    // The rules have no DOM, so their tests run in plain Node.
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
