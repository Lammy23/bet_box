import { describe, expect, it } from 'vitest'
import { appChordOf } from './chords.ts'

const press = (code: string, held: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>> = {}, key = code) =>
  appChordOf({ key, code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...held })

describe('a key heard inside the program', () => {
  it('is written with what is held', () => {
    expect(press('Space', { ctrlKey: true }).chord).toBe('Ctrl+Space')
    expect(press('Space', { metaKey: true }).chord).toBe('Win+Space')
    expect(press('F4').chord).toBe('F4')
  })

  it('is refused when it would be typed, or is already used', () => {
    expect(press('Space').chord).toBeNull()
    expect(press('KeyK', { ctrlKey: true }).problem).toContain('already')
    expect(press('ShiftLeft', { shiftKey: true }, 'Shift')).toEqual({ chord: null, problem: null })
  })
})
