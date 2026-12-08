import { describe, expect, it } from 'vitest'
import { geminiAnswer } from './cli-once'

describe('geminiAnswer', () => {
  it('joins the assistant delta chunks of a stream-json run', () => {
    const out = [
      '{"type":"init","session_id":"s"}',
      '{"type":"message","role":"user","content":"질문"}',
      '{"type":"message","role":"assistant","content":"{\\"agent\\":","delta":true}',
      '{"type":"message","role":"assistant","content":" null}","delta":true}',
      '{"type":"result","status":"success"}',
    ].join('\n')
    expect(geminiAnswer(out)).toBe('{"agent": null}')
  })

  it('returns the raw output when no answer was found', () => {
    expect(geminiAnswer('oops')).toBe('oops')
  })
})
