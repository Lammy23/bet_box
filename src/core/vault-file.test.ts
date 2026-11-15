import { describe, expect, it } from 'vitest'
import { makeBet, type Bet } from './bet.ts'
import { finishBet, pauseBet, resumeBet, startBet } from './bet-machine.ts'
import { DEFAULT_SETTINGS } from './bet-settings.ts'
import { describeImport, planImport, usersInExport, type VaultContents } from './import.ts'
import { makePoolItem, type PoolItem } from './pool-item.ts'
import { finishProject, makeProject, withNextBet } from './project.ts'
import { after, duration } from './time.ts'
import {
  betPath,
  freePath,
  kindOfPath,
  newBetId,
  newPoolId,
  newProjectId,
  poolPath,
  projectPath,
  readBetFile,
  readPoolFile,
  readProjectFile,
  readSettingsFile,
  slugOf,
  writeBetFile,
  writePoolFile,
  writeProjectFile,
  writeSettingsFile,
} from './vault-file.ts'

const t0 = new Date('2026-11-15T14:32:05.000Z')
const minutes = (count: number) => duration({ minutes: count })

// The three files as plan.html draws them.
const BET_FILE = `---
id: b-20261115-143205
text: "Write the importer for the old bets"
allocatedSeconds: 2700
startedAt: 2026-11-15T14:32:05.000Z
pausedTotalSeconds: 120
pauseCount: 1
finishedAt: 2026-11-15T15:20:41.000Z
outcome: overtime
actualSeconds: 2796
attempt: 1
projectId: i-bet-i-could
ticketKind: feature
artifact: "src/vault/import.ts"
---
- step: read the export
  - problem: dates are strings
    - solution: already UTC, parse and keep
- learned: the old ids are worth keeping
- next: write the import tests in 30m
`

const POOL_FILE = `---
id: p-20261115-101500
text: "Overtime colour is too close to the gold"
createdAt: 2026-11-15T10:15:00.000Z
touchedAt: 2026-11-15T10:15:00.000Z
projectId: i-bet-i-could
kind: bug
---
Seen on a live card in the brand theme.
The clock should read as overtime at a glance.
`

const PROJECT_FILE = `---
id: i-bet-i-could
name: "I bet I could"
goal: "A native program I use every day"
state: live
createdAt: 2026-11-15T09:00:00.000Z
nextBetText: "Port the duration parser"
nextBetAllocatedSeconds: 1800
---
## How to run it
npm run tauri dev
`

const value = <T>(read: { ok: true; value: T } | { ok: false; fault: { message: string } }): T => {
  if (!read.ok) throw new Error(read.fault.message)
  return read.value
}
const fault = (read: { ok: boolean; fault?: { line?: number; message: string } }) => {
  expect(read.ok).toBe(false)
  return read.fault!
}

describe('a bet\'s file', () => {
  it('reads the file the plan draws, and writes it back letter for letter', () => {
    const read = readBetFile('bets/2026-11/x.md', BET_FILE)
    const bet = value(read)
    expect(bet.id).toBe('b-20261115-143205')
    expect(bet.text).toBe('Write the importer for the old bets')
    expect(bet.allocated).toBe(minutes(45))
    expect(bet.startedAt).toEqual(t0)
    expect(bet.outcome).toBe('overtime')
    expect(bet.actual).toBe(duration({ seconds: 2796 }))
    expect(bet.projectId).toBe('i-bet-i-could')
    expect(bet.ticketKind).toBe('feature')
    expect(bet.artifact).toBe('src/vault/import.ts')
    expect(bet.notes).toBe('- step: read the export\n  - problem: dates are strings\n    - solution: already UTC, parse and keep\n- learned: the old ids are worth keeping\n- next: write the import tests in 30m')
    expect(writeBetFile(bet)).toBe(BET_FILE)
  })

  it('comes back the same through text, at every point in its life', () => {
    let bet: Bet = { ...startBet({ text: 'He said "wait": 5\\6 ünïcode — [link](https://x.y)', allocated: minutes(30), now: t0, projectId: 'p' }), id: 'b1' }
    const check = () => expect(value(readBetFile('x.md', writeBetFile(bet)))).toEqual(bet)
    check()
    bet = pauseBet(bet, after(t0, minutes(5)))
    check()
    bet = resumeBet(bet, after(t0, minutes(7)))
    check()
    bet = { ...finishBet(bet, after(t0, minutes(40))), artifact: 'a: b # not a comment', previousBetId: '-OabcDEF_123', attempt: 2, by: 'agent', agent: 'Claude Code', poolId: 'p-1' }
    check()
  })

  it('keeps notes exactly, with or without a last line break, and none at all', () => {
    for (const notes of ['- step: a', '- step: a\n', '\n\n- step: a\n\n', '---\nnot a header', '  indented first line']) {
      const bet = makeBet({ id: 'b', text: 't', allocated: minutes(5), startedAt: t0, notes })
      expect(value(readBetFile('x.md', writeBetFile(bet))).notes, JSON.stringify(notes)).toBe(notes)
    }
    const bare = makeBet({ id: 'b', text: 't', allocated: minutes(5), startedAt: t0 })
    expect(writeBetFile(bare).endsWith('---\n')).toBe(true)
    expect('notes' in value(readBetFile('x.md', writeBetFile(bare)))).toBe(false)
  })

  it('writes back a header line it does not know, as it was', () => {
    const text = BET_FILE.replace('attempt: 1\n', 'attempt: 1\nmood:   quite good\n# a note to self\n')
    const read = readBetFile('x.md', text)
    expect(read.ok && read.extra).toEqual(['# a note to self', 'mood:   quite good'])
    const again = writeBetFile(value(read), read.ok ? read.extra : [])
    expect(again).toContain('mood:   quite good\n')
    expect(again).toContain('# a note to self\n')
    expect(value(readBetFile('x.md', again))).toEqual(value(read))
  })

  it('reads a file saved with Windows line endings, single quotes or a byte order mark', () => {
    const windows = `﻿${BET_FILE.replaceAll('\n', '\r\n')}`
    expect(value(readBetFile('x.md', windows))).toEqual(value(readBetFile('x.md', BET_FILE)))
    const single = BET_FILE.replace('"Write the importer for the old bets"', "'It''s the importer'")
    expect(value(readBetFile('x.md', single)).text).toBe("It's the importer")
  })

  it('names what is wrong with a file it cannot use, and on which line', () => {
    expect(fault(readBetFile('x.md', 'just some words'))).toMatchObject({ line: 1 })
    expect(fault(readBetFile('x.md', '---\nid: b\ntext: "t"\n')).message).toContain('not closed')
    expect(fault(readBetFile('x.md', BET_FILE.replace('allocatedSeconds: 2700', 'allocatedSeconds 2700')))).toMatchObject({ line: 4 })
    expect(fault(readBetFile('x.md', BET_FILE.replace('2026-11-15T14:32:05.000Z', 'yesterday')))).toMatchObject({ line: 5, message: expect.stringContaining('"startedAt" is not a date') })
    expect(fault(readBetFile('x.md', BET_FILE.replace('allocatedSeconds: 2700', 'allocatedSeconds: lots')))).toMatchObject({ line: 4 })
    expect(fault(readBetFile('x.md', BET_FILE.replace('outcome: overtime', 'outcome: maybe')))).toMatchObject({ line: 9, message: expect.stringContaining('won, overtime or gaveUp') })
    expect(fault(readBetFile('x.md', BET_FILE.replace('text: "Write the importer for the old bets"', 'text: "Write the "importer"')))).toMatchObject({ line: 3 })
    expect(fault(readBetFile('x.md', BET_FILE.replace('attempt: 1', 'attempt: 1\nattempt: 2')))).toMatchObject({ line: 12, message: expect.stringContaining('twice') })
    expect(fault(readBetFile('x.md', BET_FILE.replace('id: b-20261115-143205\n', ''))).message).toContain('no "id"')
    expect(fault(readBetFile('x.md', BET_FILE.replace('outcome: overtime\n', ''))).message).toContain('no "outcome"')
    expect(fault(readBetFile('bets/a.md', 'x'))).toMatchObject({ path: 'bets/a.md' })
  })
})

describe('a project\'s file', () => {
  it('reads the file the plan draws, and writes it back letter for letter', () => {
    const project = value(readProjectFile('projects/i-bet-i-could.md', PROJECT_FILE))
    expect(project).toEqual(
      withNextBet(
        makeProject({ id: 'i-bet-i-could', name: 'I bet I could', goal: 'A native program I use every day', createdAt: new Date('2026-11-15T09:00:00.000Z'), notes: '## How to run it\nnpm run tauri dev' }),
        'Port the duration parser',
        minutes(30),
      ),
    )
    expect(writeProjectFile(project)).toBe(PROJECT_FILE)
  })

  it('comes back the same when done, and reads the old parked switch', () => {
    const done = finishProject(makeProject({ id: 'p', name: 'Rocket: "to orbit"', createdAt: t0 }), 'It flew.', after(t0, minutes(5)))
    expect(value(readProjectFile('x.md', writeProjectFile(done)))).toEqual(done)
    const parked = PROJECT_FILE.replace('state: live', 'parked: true')
    expect(value(readProjectFile('x.md', parked)).state).toBe('parked')
    expect(writeProjectFile(value(readProjectFile('x.md', parked)))).toContain('state: parked\n')
    expect(fault(readProjectFile('x.md', PROJECT_FILE.replace('state: live', 'state: asleep')))).toMatchObject({ line: 5 })
  })
})

describe('a pool line\'s file', () => {
  it('reads the ticket the plan draws, and writes it back letter for letter', () => {
    const item = value(readPoolFile('pool/x.md', POOL_FILE))
    expect(item).toEqual({
      id: 'p-20261115-101500',
      text: 'Overtime colour is too close to the gold',
      createdAt: new Date('2026-11-15T10:15:00.000Z'),
      touchedAt: new Date('2026-11-15T10:15:00.000Z'),
      projectId: 'i-bet-i-could',
      kind: 'bug',
      description: 'Seen on a live card in the brand theme.\nThe clock should read as overtime at a glance.',
    })
    expect(writePoolFile(item)).toBe(POOL_FILE)
  })

  it('comes back the same with everything a ticket can carry', () => {
    const ticket: PoolItem = { ...makePoolItem({ id: 'i', text: 'Fix it', createdAt: t0 }), projectId: 'p', kind: 'task', assigned: minutes(25), addedBy: 'agent', betId: 'b9', attempts: 2, lastBetId: 'b8' }
    expect(value(readPoolFile('x.md', writePoolFile(ticket)))).toEqual(ticket)
  })

  it('takes a file with no header as a pool line: first line the text, the rest the description, the dates the file\'s', () => {
    const created = new Date('2026-11-01T08:00:00.000Z')
    const modified = new Date('2026-11-02T09:00:00.000Z')
    const item = value(readPoolFile('pool/Call the Dentist.md', '\n# Call the dentist\n\nBefore the end of the month.\nAsk about the crown.\n', { created, modified }))
    expect(item).toEqual({ id: 'f-call-the-dentist', text: 'Call the dentist', createdAt: created, touchedAt: modified, description: 'Before the end of the month.\nAsk about the crown.' })
    expect(value(readPoolFile('pool/one.md', 'just one line')).text).toBe('just one line')
    expect('description' in value(readPoolFile('pool/one.md', 'just one line'))).toBe(false)
    // Once the program writes it, it has a header and the same id.
    expect(value(readPoolFile('pool/Call the Dentist.md', writePoolFile(item)))).toEqual(item)
    expect(fault(readPoolFile('pool/empty.md', '  \n\n')).message).toContain('empty')
  })
})

describe('settings.json', () => {
  it('comes back the same, and keeps a key it does not know', () => {
    const written = writeSettingsFile({ ...DEFAULT_SETTINGS, projectLimit: 6 }, { theme: 'mine', shortcutName: 'Bet timer' })
    const read = readSettingsFile(written)
    expect(read.ok && read.value).toEqual({ ...DEFAULT_SETTINGS, projectLimit: 6 })
    expect(read.ok && read.raw.theme).toBe('mine')
    expect(written).not.toContain('shortcutName')
    expect(written.endsWith('}\n')).toBe(true)
  })

  it('reports a file that is not an object of JSON', () => {
    expect(readSettingsFile('{ nope').ok).toBe(false)
    expect(readSettingsFile('[1, 2]').ok).toBe(false)
    expect(readSettingsFile('{}').ok).toBe(true)
  })
})

describe('names and ids', () => {
  it('makes a file\'s name from a few words of the text', () => {
    expect(slugOf('Write the importer', 'bet')).toBe('write-the-importer')
    expect(slugOf('  Read **chapter 3** of [the book](https://x.y)!  ', 'bet')).toBe('read-chapter-3-of-the-book')
    expect(slugOf('Café déjà vu', 'bet')).toBe('cafe-deja-vu')
    expect(slugOf('one two three four five six seven eight nine', 'bet')).toBe('one-two-three-four-five-six-seven')
    expect(slugOf('???', 'bet')).toBe('bet')
    expect(slugOf('a'.repeat(80), 'bet')).toHaveLength(48)
  })

  it('puts a bet in a folder for its month, named with the local date and time', () => {
    const bet = { text: 'Write the importer', startedAt: new Date(2026, 10, 5, 9, 7) }
    expect(betPath(bet)).toBe('bets/2026-11/2026-11-05-0907-write-the-importer.md')
    expect(projectPath({ name: 'I bet I could' })).toBe('projects/i-bet-i-could.md')
    expect(poolPath({ text: 'Overtime colour is too close to the gold' })).toBe('pool/overtime-colour-is-too-close-to-the.md')
  })

  it('never takes a name that is in use', () => {
    const taken = new Set(['pool/a.md', 'pool/a-2.md'])
    expect(freePath('pool/a.md', (path) => taken.has(path))).toBe('pool/a-3.md')
    expect(freePath('pool/b.md', (path) => taken.has(path))).toBe('pool/b.md')
  })

  it('makes ids that say when, and are never used twice', () => {
    expect(newBetId(t0, () => false)).toBe('b-20261115-143205')
    expect(newBetId(t0, (id) => id === 'b-20261115-143205')).toBe('b-20261115-143205-2')
    expect(newPoolId(t0, () => false)).toBe('p-20261115-143205')
    expect(newProjectId('I bet I could', () => false)).toBe('i-bet-i-could')
    expect(newProjectId('I bet I could', (id) => id === 'i-bet-i-could')).toBe('i-bet-i-could-2')
  })

  it('tells what a path holds from the folder it is in', () => {
    expect(kindOfPath('bets/2026-11/x.md')).toBe('bet')
    expect(kindOfPath('bets/x.md')).toBe('bet')
    expect(kindOfPath('projects/x.md')).toBe('project')
    expect(kindOfPath('pool/x.MD')).toBe('pool')
    expect(kindOfPath('settings.json')).toBe('settings')
    expect(kindOfPath('pool/x.txt')).toBeNull()
    expect(kindOfPath('pool/deeper/x.md')).toBeNull()
    expect(kindOfPath('AGENTS.md')).toBeNull()
    expect(kindOfPath('.ibeticould/kit.json')).toBeNull()
  })
})

describe('bringing in the web app\'s export', () => {
  const empty: VaultContents = { betIds: new Set(), projectIds: new Set(), poolIds: new Set(), paths: new Set(), hasSettings: false }
  const user = {
    bets: {
      '-Ob1': { text: 'Read chapter 3', allocatedSeconds: 1800, startedAt: '2026-09-19T08:00:00.000Z', pausedTotalSeconds: 0, pauseCount: 0, attempt: 1, finishedAt: '2026-09-19T08:25:00.000Z', outcome: 'won', actualSeconds: 1500, projectId: '-Op1', notes: '- step: read\n- learned: skim first' },
      '-Ob2': { text: 'Read chapter 3', allocatedSeconds: 1800, startedAt: '2026-09-19T08:00:30.000Z', pausedTotalSeconds: 0, pauseCount: 0, attempt: 2, previousBetId: '-Ob1' },
      '-Ob3': { allocatedSeconds: 1800, startedAt: '2026-09-19T09:00:00.000Z' },
    },
    projects: { '-Op1': { name: 'Capstone', goal: 'Graduate', parked: true, createdAt: '2026-09-01T08:00:00.000Z', nextBetText: 'Read chapter 4', nextBetAllocatedSeconds: 1500, notes: '## Links' } },
    pool: { '-Ol1': { text: 'Sort the garage', createdAt: '2026-09-02T08:00:00.000Z', touchedAt: '2026-09-03T08:00:00.000Z' } },
    settings: { bets: { maxBetSeconds: 28800, projectLimit: 3, shortcutName: 'Bet timer' } },
    tasks: { old: 'ignored' },
  }
  const whole = { users: { lammyDev: user, other: { bets: {} } } }

  it('finds the people in a whole database, in the users branch, or in one person\'s branch', () => {
    expect(usersInExport(whole)).toEqual([
      { id: 'lammyDev', bets: 3, projects: 1, pool: 1 },
      { id: 'other', bets: 0, projects: 0, pool: 0 },
    ])
    expect(usersInExport(whole.users).map((found) => found.id)).toEqual(['lammyDev', 'other'])
    expect(usersInExport(user)).toEqual([{ id: '', bets: 3, projects: 1, pool: 1 }])
    expect(usersInExport('nonsense')).toEqual([])
    expect(usersInExport({ users: {} })).toEqual([])
  })

  it('writes one file for each, keeps ids, and counts what it did', () => {
    const plan = planImport(whole, 'lammyDev', empty)
    expect(plan.bets).toEqual({ found: 3, written: 2, already: 0 })
    expect(plan.projects).toEqual({ found: 1, written: 1, already: 0 })
    expect(plan.pool).toEqual({ found: 1, written: 1, already: 0 })
    expect(plan.unreadable).toEqual(['Bet -Ob3: it has no text'])
    const paths = plan.files.map((file) => file.path)
    expect(paths).toContain('projects/capstone.md')
    expect(paths).toContain('pool/sort-the-garage.md')
    expect(paths).toContain('settings.json')
    // Two bets with the same words, started in the same minute, get two names.
    const betPaths = paths.filter((path) => path.startsWith('bets/'))
    expect(betPaths).toHaveLength(2)
    expect(new Set(betPaths).size).toBe(2)
    expect(betPaths[1]).toBe(betPaths[0].replace('.md', '-2.md'))

    const first = value(readBetFile(betPaths[0], plan.files.find((file) => file.path === betPaths[0])!.text))
    expect(first.id).toBe('-Ob1')
    expect(first.projectId).toBe('-Op1')
    expect(first.notes).toBe('- step: read\n- learned: skim first')
    const retry = value(readBetFile(betPaths[1], plan.files.find((file) => file.path === betPaths[1])!.text))
    expect(retry.previousBetId).toBe('-Ob1')
  })

  it('maps what changed: parked is a state, the Shortcut is dropped, the old eight hours are one', () => {
    const plan = planImport(whole, 'lammyDev', empty)
    const project = value(readProjectFile('x.md', plan.files.find((file) => file.path === 'projects/capstone.md')!.text))
    expect(project.state).toBe('parked')
    expect(project.notes).toBe('## Links')
    const settings = plan.files.find((file) => file.path === 'settings.json')!.text
    expect(plan.settings).toBe('written')
    expect(settings).not.toContain('shortcutName')
    const read = readSettingsFile(settings)
    expect(read.ok && read.value).toEqual({ ...DEFAULT_SETTINGS, projectLimit: 3 })
  })

  it('writes nothing the second time', () => {
    const again = planImport(whole, 'lammyDev', {
      betIds: new Set(['-Ob1', '-Ob2']),
      projectIds: new Set(['-Op1']),
      poolIds: new Set(['-Ol1']),
      paths: new Set(),
      hasSettings: true,
    })
    expect(again.files).toEqual([])
    expect(again.bets).toEqual({ found: 3, written: 0, already: 2 })
    expect(again.settings).toBe('kept')
    expect(describeImport(again)).toContain('0 bets brought in of 3 in the file, and 2 already here.')
  })

  it('never writes over a file that is there', () => {
    const plan = planImport(whole, 'lammyDev', { ...empty, paths: new Set(['projects/capstone.md']) })
    expect(plan.files.map((file) => file.path)).toContain('projects/capstone-2.md')
  })

  it('says what it brought in', () => {
    expect(describeImport(planImport(whole, 'lammyDev', empty))).toEqual([
      '2 bets brought in of 3 in the file.',
      '1 project brought in of 1 in the file.',
      '1 pool line brought in of 1 in the file.',
      'The rules of your bets came in too.',
    ])
    expect(describeImport(planImport(whole, 'nobody', empty))).toEqual(['The file has no bets, projects or pool lines in it.'])
  })
})
