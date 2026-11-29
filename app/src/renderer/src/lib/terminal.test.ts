import { describe, expect, it } from 'vitest'
import { chunksAfter } from './terminal'

const chunk = (data: string, end: number) => ({ id: 't', t: 'data' as const, data, end })

describe('chunksAfter', () => {
  it('snapshot 에 이미 담긴 조각은 버리고 뒤의 것만 잇는다', () => {
    expect(chunksAfter([chunk('ab', 2), chunk('cd', 4), chunk('ef', 6)], 4)).toEqual(['ef'])
  })

  it('snapshot 끝에 걸친 조각은 겹친 만큼 잘라낸다', () => {
    expect(chunksAfter([chunk('cdef', 6)], 4)).toEqual(['ef'])
  })
})
