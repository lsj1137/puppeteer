import { describe, expect, it } from 'vitest'
import type { SessionEvent } from '@shared/session'
import { buildGeminiArgs, cleanGeminiStderr, GeminiCliAdapter, geminiEnv, looksLikeGeminiAuthError } from './gemini-cli'

/** gemini-cli 0.72.1 실측 출력(도구 2번 호출 후 답변) */
const SUCCESS = [
  "{\"type\":\"init\",\"timestamp\":\"2026-12-08T02:57:06.597Z\",\"session_id\":\"f2b9bceb-644a-4bb2-8a7a-94c756d18320\",\"model\":\"gemini-3.5-flash-lite\"}",
  "{\"type\":\"message\",\"timestamp\":\"2026-12-08T02:57:06.598Z\",\"role\":\"user\",\"content\":\"README.md 파일 목록을 확인하고, 2+3을 계산해 숫자만 답해\"}",
  "{\"type\":\"tool_use\",\"timestamp\":\"2026-12-08T02:57:09.869Z\",\"tool_name\":\"list_directory\",\"tool_id\":\"list_directory__call_8680359729598263776\",\"parameters\":{\"dir_path\":\".\"}}",
  "{\"type\":\"tool_result\",\"timestamp\":\"2026-12-08T02:57:11.766Z\",\"tool_id\":\"list_directory__call_8680359729598263776\",\"status\":\"success\"}",
  "{\"type\":\"tool_use\",\"timestamp\":\"2026-12-08T02:57:12.987Z\",\"tool_name\":\"glob\",\"tool_id\":\"glob__call_40950014191565802\",\"parameters\":{\"pattern\":\"*README*\"}}",
  "{\"type\":\"tool_result\",\"timestamp\":\"2026-12-08T02:57:14.884Z\",\"tool_id\":\"glob__call_40950014191565802\",\"status\":\"success\",\"output\":\"No files found\"}",
  "{\"type\":\"message\",\"timestamp\":\"2026-12-08T02:57:15.994Z\",\"role\":\"assistant\",\"content\":\"5\",\"delta\":true}",
  "{\"type\":\"result\",\"timestamp\":\"2026-12-08T02:57:16.898Z\",\"status\":\"success\",\"stats\":{\"total_tokens\":50571,\"input_tokens\":49864,\"output_tokens\":35,\"cached\":28516,\"input\":21348,\"duration_ms\":10302,\"tool_calls\":2,\"models\":{\"gemini-3.5-flash-lite\":{\"total_tokens\":50571,\"input_tokens\":49864,\"output_tokens\":35,\"cached\":28516,\"input\":21348}}}}"
]

/** 실측: 사내 TLS 프록시에 막혀 실패한 턴 */
const FAILURE = [
  "{\"type\":\"init\",\"timestamp\":\"2026-12-08T02:47:24.443Z\",\"session_id\":\"ed4affdd-0a11-483b-b36d-76e9c31b39b6\",\"model\":\"auto\"}",
  "{\"type\":\"result\",\"timestamp\":\"2026-12-08T02:47:43.130Z\",\"status\":\"error\",\"error\":{\"type\":\"Error\",\"message\":\"[API Error: exception TypeError: fetch failed sending request]\"},\"stats\":{\"total_tokens\":0,\"input_tokens\":0,\"output_tokens\":0,\"cached\":0,\"input\":0,\"duration_ms\":0,\"tool_calls\":0,\"models\":{\"gemini-3.5-flash-lite\":{\"total_tokens\":0,\"input_tokens\":0,\"output_tokens\":0,\"cached\":0,\"input\":0},\"gemini-3.1-pro-preview-customtools\":{\"total_tokens\":0,\"input_tokens\":0,\"output_tokens\":0,\"cached\":0,\"input\":0}}}}"
]

function run(lines: string[]): SessionEvent[] {
  const events: SessionEvent[] = []
  const adapter = new GeminiCliAdapter((event) => events.push(event))
  for (const line of lines) adapter.handleLine(line)
  return events
}

describe('GeminiCliAdapter', () => {
  it('maps a real stream: session, tools, joined answer, usage, completion', () => {
    const events = run(SUCCESS)
    expect(events[0]).toMatchObject({ t: 'session-meta', meta: { cliSessionId: 'f2b9bceb-644a-4bb2-8a7a-94c756d18320', model: 'gemini-3.5-flash-lite' } })
    const tools = events.filter((e) => e.t === 'tool-use')
    expect(tools.map((e) => e.t === 'tool-use' && e.name)).toEqual(['LS', 'Glob'])
    const results = events.filter((e) => e.t === 'tool-result')
    expect(results.every((e) => e.t === 'tool-result' && e.ok)).toBe(true)
    const answer = events.filter((e) => e.t === 'message' && e.role === 'assistant')
    expect(answer).toHaveLength(1)
    expect(answer[0]).toMatchObject({ text: '5' })
    expect(events.find((e) => e.t === 'usage')).toMatchObject({ usage: { outputTokens: 35, cacheReadTokens: 28516, totalCostUsd: 0 } })
    expect(events.at(-1)).toMatchObject({ t: 'status', status: 'completed' })
  })

  it('joins delta chunks into one message and splits around tool calls', () => {
    const events = run([
      '{"type":"message","role":"assistant","content":"앞 ","delta":true}',
      '{"type":"message","role":"assistant","content":"부분","delta":true}',
      '{"type":"tool_use","tool_name":"write_file","tool_id":"w1","parameters":{"file_path":"a.txt"}}',
      '{"type":"tool_result","tool_id":"w1","status":"success"}',
      '{"type":"message","role":"assistant","content":"끝","delta":true}',
      '{"type":"result","status":"success","stats":{}}',
    ])
    const texts = events.filter((e) => e.t === 'message').map((e) => e.t === 'message' && e.text)
    expect(texts).toEqual(['앞 부분', '끝'])
    expect(events).toContainEqual({ t: 'file-changed', path: 'a.txt' })
  })

  it('fails the turn with the API error from a real failed run', () => {
    const events = run(FAILURE)
    expect(events.at(-1)).toMatchObject({ t: 'status', status: 'failed', reason: expect.stringContaining('fetch failed') })
  })
})

describe('gemini launch options', () => {
  it('picks the approval mode from the session', () => {
    expect(buildGeminiArgs({ approvalMode: 'auto' })).toEqual(['--output-format', 'stream-json', '--approval-mode', 'yolo'])
    expect(buildGeminiArgs({ readOnly: true, approvalMode: 'auto' })).toContain('plan')
    // 승인 훅이 걸리면 CLI 확인은 끄고 훅이 앱 승인 카드로 묻는다
    expect(buildGeminiArgs({ approvalMode: 'ask', gemini: { home: 'h', hookCommand: 'c' } })).toContain('yolo')
    expect(buildGeminiArgs({ readOnly: true, gemini: { home: 'h', hookCommand: 'c' } })).toContain('plan')
    expect(buildGeminiArgs({ resumeSessionId: 's1', model: 'gemini-2.5-pro', addDirs: ['/a', '/b'] })).toEqual([
      '--output-format', 'stream-json', '--approval-mode', 'default',
      '--model', 'gemini-2.5-pro', '--resume', 's1', '--include-directories', '/a', '--include-directories', '/b',
    ])
  })

  it('trusts the OS certificate store and keeps existing NODE_OPTIONS', () => {
    expect(geminiEnv({}).NODE_OPTIONS).toBe('--use-system-ca')
    expect(geminiEnv({ NODE_OPTIONS: '--max-old-space-size=4096' }).NODE_OPTIONS).toBe('--max-old-space-size=4096 --use-system-ca')
    const already = { NODE_OPTIONS: '--use-system-ca' }
    expect(geminiEnv(already)).toBe(already)
  })

  it('drops terminal noise and stack lines from stderr', () => {
    const raw = 'Warning: 256-color support not detected.\nRipgrep is not available. Falling back to GrepTool.\nError: quota\n    at foo (x.js:1:1)'
    expect(cleanGeminiStderr(raw)).toBe('Error: quota')
    expect(looksLikeGeminiAuthError('API key not valid. Please pass a valid API key.')).toBe(true)
    expect(looksLikeGeminiAuthError('fetch failed')).toBe(false)
  })
})
