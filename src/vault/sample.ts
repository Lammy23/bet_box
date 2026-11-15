import type { Bet } from '../core/bet.ts'
import { finishBet, giveUpBet, pauseBet, resumeBet, startBet } from '../core/bet-machine.ts'
import { makePoolItem } from '../core/pool-item.ts'
import { makeProject, parkProject, withNextBet } from '../core/project.ts'
import { after, duration } from '../core/time.ts'
import { betPath, poolPath, projectPath, writeBetFile, writePoolFile, writeProjectFile } from '../core/vault-file.ts'

/**
 * A vault's worth of files to look at, for the preview in a browser tab,
 * where there is no folder to open. It is made afresh each time, with its
 * bets set against the present moment, and nothing in it is kept.
 */
export function sampleFiles(now: Date = new Date()): Record<string, string> {
  const minutes = (count: number) => duration({ minutes: count })
  const ago = (count: number) => after(now, -minutes(count))
  const daysAgo = (days: number, hour = 10) => {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days, hour, 0, 0)
    return day
  }
  const files: Record<string, string> = {}
  const taken = new Set<string>()
  const place = (wanted: string, text: string) => {
    let path = wanted
    for (let count = 2; taken.has(path); count++) path = wanted.replace(/\.md$/, `-${count}.md`)
    taken.add(path)
    files[path] = text
  }
  let nextId = 1
  const keep = (bet: Bet) => {
    const stored = { ...bet, id: `b-sample-${nextId++}` }
    place(betPath(stored), writeBetFile(stored))
    return stored
  }

  const capstone = withNextBet(
    makeProject({
      id: 'capstone',
      name: 'Capstone',
      goal: 'Hand in a working debug protocol by December',
      createdAt: daysAgo(40),
      notes: '## How to run it\n```bash\nnpm run dev\n```\n\n## Links\n- [The repo](https://github.com/example/capstone)\n\n## Learned\n- learned: clone the repo, do not fork it',
    }),
    'Write the debug protocol',
    minutes(30),
  )
  const native = makeProject({ id: 'i-bet-i-could', name: 'I bet I could', goal: 'A native program I use every day', createdAt: daysAgo(3) })
  const garden = parkProject(makeProject({ id: 'garden', name: 'Garden', goal: 'Beds dug before the frost', createdAt: daysAgo(90) }))
  for (const project of [capstone, native, garden]) place(projectPath(project), writeProjectFile(project))

  // A live bet, a paused one, and what finished today.
  keep({
    ...startBet({ text: 'Write the importer for the old bets', allocated: minutes(45), now: ago(12), projectId: 'i-bet-i-could' }),
    notes: '- step: read the export\n  - problem: dates are strings\n    - solution: already UTC, parse and keep\n- TODO: ask which user when there are two\n- next: write the import tests in 30m',
  })
  keep(pauseBet(startBet({ text: 'Read **chapter 3** of the textbook', allocated: minutes(25), now: ago(50) }), ago(41)))
  keep(finishBet(startBet({ text: 'Port the duration parser', allocated: minutes(25), now: ago(140), projectId: 'i-bet-i-could' }), ago(118)))
  keep({ ...finishBet(startBet({ text: 'Read the Tauri docs on windows', allocated: minutes(15), now: ago(110), projectId: 'i-bet-i-could' }), ago(79)), artifact: 'https://tauri.app/reference/config/' })

  // The ledger: a few weeks of bets on the Capstone, most of which ran long.
  const past: [daysAgo: number, text: string, allocated: number, actual: number, gaveUp?: boolean][] = [
    [1, 'Find a cheat sheet on dev containers', 20, 34],
    [1, 'Download the capstone repo', 15, 12],
    [2, 'Ask for the invite again', 10, 10],
    [3, 'Check whether forking a closed project is allowed', 20, 31],
    [5, 'Clone the repo and make it build', 45, 71],
    [9, 'Go through the readme', 30, 28],
    [16, 'Sort out the login 401', 40, 18, true],
    [30, 'Sketch the debug protocol', 30, 44],
    [100, 'Pick a capstone topic', 30, 30],
  ]
  for (const [days, text, allocated, actual, gaveUp] of past) {
    const start = daysAgo(days)
    const bet = startBet({ text, allocated: minutes(allocated), now: start, projectId: 'capstone' })
    const paused = days === 5 ? resumeBet(pauseBet(bet, after(start, minutes(10))), after(start, minutes(18))) : bet
    const end = after(start, minutes(actual + (days === 5 ? 8 : 0)))
    keep(gaveUp ? { ...giveUpBet(paused, end), notes: '- problem: login 401s\n  - try: clear the cookies\n    - result: still 401' } : finishBet(paused, end))
  }

  const lines = [
    makePoolItem({ id: 'p-sample-1', text: 'Overtime colour is too close to the gold', createdAt: ago(200), projectId: 'i-bet-i-could', kind: 'bug', description: 'Seen on a live card in the brand theme.\nThe clock should read as overtime at a glance.' }),
    makePoolItem({ id: 'p-sample-2', text: 'Call the dentist', createdAt: daysAgo(2) }),
    makePoolItem({ id: 'p-sample-3', text: 'Sort the garage', createdAt: daysAgo(12) }),
    makePoolItem({ id: 'p-sample-4', text: 'Learn the NATO alphabet', createdAt: daysAgo(70) }),
  ]
  for (const line of lines) place(poolPath(line), writePoolFile(line))

  return files
}
