import { createServer } from 'node:net'

/** Where the page is served while working on the program, unless something else has it. */
export const FIRST_PORT = 1420

/** Every address a dev server may be on. A port held on any one of them is taken. */
const ADDRESSES = ['127.0.0.1', '::1', '0.0.0.0', '::']

function canListen(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer()
    // A machine without IPv6 has no such address, which says nothing about the port.
    server.once('error', (error: NodeJS.ErrnoException) => resolve(error.code === 'EADDRNOTAVAIL' || error.code === 'EAFNOSUPPORT'))
    server.listen({ port, host, exclusive: true }, () => server.close(() => resolve(true)))
  })
}

/** The first port from `from` up that nothing is listening on. */
export async function freePort(from = FIRST_PORT): Promise<number> {
  for (let port = from; port < from + 100; port++) {
    let free = true
    for (const host of ADDRESSES) free &&= await canListen(port, host)
    if (free) return port
  }
  throw new Error(`No free port from ${from} to ${from + 99}.`)
}

/**
 * The arguments for `tauri dev`, with the window and the page's server on the same port. The page's
 * server may not pick another one here: the window would then show whatever holds the port it was told.
 * A --config of the person's own comes after this one, so it wins.
 */
export function devArguments(args: readonly string[], port: number): string[] {
  const config = { build: { devUrl: `http://localhost:${port}`, beforeDevCommand: `npm run dev -- --port ${port} --strictPort` } }
  return ['dev', '--config', JSON.stringify(config), ...args.slice(1)]
}
