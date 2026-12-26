import { createServer, type Server } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { devArguments, freePort } from '../tools/dev-port.ts'

const held: Server[] = []
const hold = (port: number, host: string) =>
  new Promise<number>((resolve, reject) => {
    const server = createServer()
    held.push(server)
    server.once('error', reject)
    server.listen(port, host, () => resolve((server.address() as { port: number }).port))
  })

afterEach(async () => {
  await Promise.all(held.splice(0).map((server) => new Promise((resolve) => server.close(resolve))))
})

describe('the port for working on the program', () => {
  it.each(['127.0.0.1', '0.0.0.0'])('goes past one that is taken on %s', async (host) => {
    const taken = await hold(0, host)
    expect(await freePort(taken)).toBeGreaterThan(taken)
  })

  it('gives the window and the server the same port, and lets a --config of your own win', () => {
    const args = devArguments(['dev', '--no-watch', '--config', 'mine.json'], 1423)
    expect(args.slice(0, 2)).toEqual(['dev', '--config'])
    expect(JSON.parse(args[2])).toEqual({ build: { devUrl: 'http://localhost:1423', beforeDevCommand: 'npm run dev -- --port 1423 --strictPort' } })
    expect(args.slice(3)).toEqual(['--no-watch', '--config', 'mine.json'])
  })
})
