import { describe, expect, it } from 'vitest'
import type { DetectedRunner } from '@shared/session'
import { isCrossAllowed, parseCrossProjects, pickCrossRunner } from './cross-provider'

const runner = (id: string, provider: DetectedRunner['provider'], extra: Partial<DetectedRunner> = {}): DetectedRunner =>
  ({ id, provider, kind: 'windows-native', executable: 'x', installMethod: 'unknown', available: true, ...extra }) as DetectedRunner

describe('cross provider delegation', () => {
  it('matches project paths regardless of case and slashes', () => {
    const projects = parseCrossProjects(JSON.stringify(['C:\\Users\\a\\puppeteer\\']))
    expect(isCrossAllowed(projects, 'c:/users/a/puppeteer')).toBe(true)
    expect(isCrossAllowed(projects, 'C:\\Users\\a\\kerp')).toBe(false)
  })

  it('treats a broken setting as nothing allowed', () => {
    expect(parseCrossProjects('{oops')).toEqual([])
    expect(parseCrossProjects(undefined)).toEqual([])
  })

  it('prefers the other model in the same place as the lead and skips Ollama runners', () => {
    const lead = runner('wsl:Ubuntu:claude-cli', 'claude-cli', { kind: 'wsl' } as Partial<DetectedRunner>)
    const runners = [
      runner('win:codex-cli', 'codex-cli'),
      runner('wsl:Ubuntu:codex-cli:ollama', 'codex-cli', { backend: 'ollama' }),
      runner('wsl:Ubuntu:codex-cli', 'codex-cli'),
    ]
    expect(pickCrossRunner(runners, 'codex-cli', lead)?.id).toBe('wsl:Ubuntu:codex-cli')
    expect(pickCrossRunner(runners.slice(0, 1), 'codex-cli', lead)?.id).toBe('win:codex-cli')
    expect(pickCrossRunner([], 'codex-cli', lead)).toBeUndefined()
  })
})
