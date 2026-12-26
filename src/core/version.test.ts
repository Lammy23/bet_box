import { describe, expect, it } from 'vitest'
import { isNewer, versionOf } from './version.ts'

describe('the version of a release', () => {
  it('is read from its tag', () => {
    expect(versionOf('v0.1.2')).toBe('0.1.2')
    expect(versionOf('1.0.0')).toBe('1.0.0')
  })

  it('is nothing for a tag that is not three numbers', () => {
    for (const tag of ['', 'latest', 'v1.0', 'v1.0.0-beta', 'v1.0.0/../x']) expect(versionOf(tag), tag).toBeNull()
  })

  it('is newer by its numbers, not by its letters', () => {
    expect(isNewer('0.1.2', '0.1.1')).toBe(true)
    expect(isNewer('0.10.0', '0.9.9')).toBe(true)
    expect(isNewer('1.0.0', '0.99.99')).toBe(true)
  })

  it('is not newer when it is the same or older', () => {
    expect(isNewer('0.1.1', '0.1.1')).toBe(false)
    expect(isNewer('0.1.0', '0.1.1')).toBe(false)
  })
})
