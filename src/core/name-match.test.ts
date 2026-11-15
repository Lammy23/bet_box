import { describe, expect, it } from 'vitest'
import { fuzzyFilter, fuzzyScore } from './fuzzy.ts'
import { matchByName, nameMatchScore, paletteMatches } from './name-match.ts'

// The cases of test/bets/domain/name_match_test.dart, with the same inputs and the same expected values.
it('a few letters find a name, closest matches first', () => {
  const names = ['Chores', 'Capstone project', 'Rocket', 'Cooking club', 'Capstone']
  const match = (query: string) => matchByName(query, names, (name) => name)

  expect(match('capstone'), 'the whole name beats its start').toEqual(['Capstone', 'Capstone project'])
  expect(match('cap'), 'equal matches keep their order').toEqual(['Capstone project', 'Capstone'])
  expect(match('CAP'), 'case is ignored').toEqual(['Capstone project', 'Capstone'])
  expect(match('proj')).toEqual(['Capstone project'])
  expect(match('cp'), 'initials beat letters in order').toEqual(['Capstone project', 'Capstone'])
  expect(match('stone')).toEqual(['Capstone project', 'Capstone'])
  expect(match('rkt')).toEqual(['Rocket'])
  expect(match('xyz')).toEqual([])
  expect(match('  '), 'a blank query matches everything').toEqual(names)
})

it('each kind of match has its rank', () => {
  expect(nameMatchScore('rocket', 'Rocket')).toBe(0)
  expect(nameMatchScore('roc', 'Rocket')).toBe(1)
  expect(nameMatchScore('club', 'Cooking club')).toBe(2)
  expect(nameMatchScore('cc', 'Cooking club')).toBe(3)
  expect(nameMatchScore('ok', 'Cooking club')).toBe(4)
  expect(nameMatchScore('cgcb', 'Cooking club')).toBe(5)
  expect(nameMatchScore('z', 'Cooking club')).toBeNull()
  expect(nameMatchScore('', 'Cooking club')).toBeNull()
})

it('the palette leaves out scattered letters while closer matches exist', () => {
  const entry = (label: string, kind = 'Pool') => ({ label, kind })
  const entries = [entry('New bet', 'Action'), entry('Keyboard shortcuts', 'Action'), entry('sort the garage'), entry('wire the login form', 'Running')]
  const labels = (query: string) => paletteMatches(query, entries).map((e) => e.label)
  expect(labels(''), 'with nothing typed, running bets and then the actions').toEqual(['wire the login form', 'New bet', 'Keyboard shortcuts'])
  expect(labels('sort'), '"Keyboard shortcuts" only has the letters in order').toEqual(['sort the garage'])
  expect(labels('kbsc'), 'with nothing closer, scattered letters still find it').toEqual(['Keyboard shortcuts'])
})

// The matcher behind the composer's suggestions is written for this program. Its own cases.
describe('the loose matcher', () => {
  it('scores the whole text as 0 and a part of it by how far in it starts', () => {
    expect(fuzzyScore('Sort the garage', 'sort the garage')).toBe(0)
    expect(fuzzyScore('sort', 'Sort the garage')).toBe(0)
    expect(fuzzyScore('garage', 'Sort the garage')).toBeCloseTo(0.09)
  })

  it('allows a few mistakes: a letter wrong, missing or extra', () => {
    expect(fuzzyScore('garge', 'Sort the garage')).toBeCloseTo(1 / 5 + 0.09)
    expect(fuzzyScore('sorrt', 'Sort the garage')).toBeCloseTo(1 / 5)
    expect(fuzzyScore('sprt', 'Sort the garage')).toBeCloseTo(1 / 4)
  })

  it('finds nothing when too much is wrong, or the match starts too far in', () => {
    expect(fuzzyScore('zzzz', 'Sort the garage')).toBeNull()
    expect(fuzzyScore('sxxt', 'Sort the garage')).toBeNull()
    expect(fuzzyScore('end', `${'x'.repeat(50)} end`)).toBeNull()
    expect(fuzzyScore('', 'Sort the garage')).toBeNull()
    expect(fuzzyScore('sort', '')).toBeNull()
  })

  it('puts the best match first and keeps the order of equal ones', () => {
    const lines = ['Tidy the garage', 'garage door', 'Sort the garage', 'Call the dentist']
    expect(fuzzyFilter('garage', lines, (line) => line)).toEqual(['garage door', 'Tidy the garage', 'Sort the garage'])
  })
})
