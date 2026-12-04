import { describe, expect, it } from 'vitest'
import { peekLayout, type PeekInput } from './tab-peek'

const edges = (widths: number[], index: number): [number, number] => {
  const left = widths.slice(0, index).reduce((a, b) => a + b, 0)
  return [left, left + widths[index]]
}

/** 펼친 뒤에도 그 탭이 원래 자리를 덮는다 = 커서가 그 탭 안에 남는다 */
function keepsCursorInside(input: PeekInput): void {
  const before = edges(input.widths, input.index)
  const out = peekLayout(input)
  const after = edges(out, input.index)
  expect(after[0]).toBeLessThanOrEqual(before[0] + 0.01)
  expect(after[1]).toBeGreaterThanOrEqual(before[1] - 0.01)
  expect(out.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(input.budget + 0.5)
  out.forEach((w, i) => expect(w).toBeGreaterThanOrEqual(input.mins[i] - 0.01))
}

const base = (over: Partial<PeekInput>): PeekInput => {
  const widths = over.widths ?? [136, 60, 60, 60, 60, 60, 60, 60]
  return {
    widths,
    mins: over.mins ?? widths.map((_, i) => (i === 0 ? 136 : 36)),
    max: 220,
    budget: over.budget ?? widths.reduce((a, b) => a + b, 0),
    index: over.index ?? 2,
    need: over.need ?? 230,
  }
}

describe('peekLayout', () => {
  it('grows to the right and keeps the tabs on the left as they are', () => {
    const input = base({ widths: [136, 80, 80, 80, 80, 80, 80, 80], index: 2 })
    const out = peekLayout(input)
    expect(out.slice(0, 2)).toEqual([136, 80])
    expect(out[2]).toBe(230)
    keepsCursorInside(input)
  })

  it('takes from the left only when the right side cannot give enough, and still covers the old spot', () => {
    const input = base({ index: 6, need: 300 })
    const out = peekLayout(input)
    expect(out[6]).toBeGreaterThan(60)
    expect(out[7]).toBe(36)
    keepsCursorInside(input)
  })

  it('moving to the right neighbour of an open tab keeps the neighbour under the cursor', () => {
    const first = peekLayout(base({ index: 2 }))
    const second = base({ widths: first, index: 3, need: 220 })
    keepsCursorInside(second)
  })

  it('moving to the left neighbour of an open tab keeps it under the cursor', () => {
    const first = peekLayout(base({ index: 4 }))
    const second = base({ widths: first, index: 3, need: 220 })
    keepsCursorInside(second)
  })

  it('does not shrink a tab whose title already fits', () => {
    const input = base({ index: 2, need: 40 })
    expect(peekLayout(input)[2]).toBe(60)
    keepsCursorInside(input)
  })

  it('holds the invariant for every tab and many need values', () => {
    for (let index = 0; index < 8; index++) {
      for (const need of [50, 120, 200, 260, 340]) {
        keepsCursorInside(base({ index, need }))
        const opened = peekLayout(base({ index: (index + 3) % 8, need: 250 }))
        keepsCursorInside(base({ widths: opened, index, need }))
      }
    }
  })
})
