import { describe, expect, it } from 'vitest'
import { chunksAfter, terminalShortcut } from './terminal'

const chunk = (data: string, end: number) => ({ id: 't', t: 'data' as const, data, end })

describe('chunksAfter', () => {
  it('snapshot 에 이미 담긴 조각은 버리고 뒤의 것만 잇는다', () => {
    expect(chunksAfter([chunk('ab', 2), chunk('cd', 4), chunk('ef', 6)], 4)).toEqual(['ef'])
  })

  it('snapshot 끝에 걸친 조각은 겹친 만큼 잘라낸다', () => {
    expect(chunksAfter([chunk('cdef', 6)], 4)).toEqual(['ef'])
  })
})

describe('terminalShortcut', () => {
  const key = (k: string, extra: Partial<KeyboardEvent> = {}) =>
    ({ type: 'keydown', key: k, ctrlKey: true, shiftKey: false, altKey: false, metaKey: false, ...extra }) as KeyboardEvent

  it('copies with Ctrl+C only when text is selected, otherwise lets ^C reach the shell', () => {
    expect(terminalShortcut(key('c'), true)).toBe('copy')
    expect(terminalShortcut(key('c'), false)).toBeUndefined()
  })

  it('handles Ctrl+Shift+C and both paste shortcuts', () => {
    expect(terminalShortcut(key('C', { shiftKey: true }), true)).toBe('copy')
    expect(terminalShortcut(key('v'), false)).toBe('paste')
    expect(terminalShortcut(key('V', { shiftKey: true }), false)).toBe('paste')
  })

  it('ignores key releases and other combos', () => {
    expect(terminalShortcut(key('c', { type: 'keyup' }), true)).toBeUndefined()
    expect(terminalShortcut(key('c', { altKey: true }), true)).toBeUndefined()
    expect(terminalShortcut(key('x'), true)).toBeUndefined()
  })
})
