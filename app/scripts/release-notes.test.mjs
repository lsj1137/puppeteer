import { describe, expect, it } from 'vitest'
import { notesForVersion } from './release-notes.mjs'

const doc = `# 진행상황

## 판별

### v0.7.5 — 첫 번째 고친 것

본문 1

### v0.7.5 — 두 번째 고친 것

본문 2

### v0.7.4 (게시 완료) — 이전 판

옛 본문
`

describe('notesForVersion', () => {
  it('collects every section of the version as ## headings', () => {
    expect(notesForVersion(doc, '0.7.5')).toBe('## 첫 번째 고친 것\n\n본문 1\n\n## 두 번째 고친 것\n\n본문 2')
  })

  it('reads headings that carry a status suffix', () => {
    expect(notesForVersion(doc, '0.7.4')).toBe('## 이전 판\n\n옛 본문')
  })

  it('returns an empty string for an unknown version', () => {
    expect(notesForVersion(doc, '9.9.9')).toBe('')
  })
})
