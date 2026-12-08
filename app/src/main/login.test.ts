import { describe, expect, it } from 'vitest'
import type { DetectedRunner } from '@shared/session'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { geminiAuthStatus, loginArgs, loginCommand, parseAuthStatus, statusArgs } from './login'

const runner = (over: Partial<DetectedRunner> = {}): DetectedRunner => ({
  id: 'win:claude-cli',
  kind: 'windows-native',
  provider: 'claude-cli',
  executable: 'C:\\tools\\claude.exe',
  installMethod: 'unknown',
  available: true,
  ...over,
})
const codex = runner({ id: 'win:codex-cli', provider: 'codex-cli', executable: 'C:\\tools\\codex.exe' })

describe('로그인 명령', () => {
  it('Claude 는 끝나면 종료하는 `auth login`, Console 을 고르면 --console', () => {
    expect(loginArgs(runner())).toEqual(['auth', 'login'])
    expect(loginArgs(runner(), { method: 'console' })).toEqual(['auth', 'login', '--console'])
    expect(statusArgs(runner())).toEqual(['auth', 'status', '--json'])
  })

  it('Codex 는 `login`, 기기 코드를 고르면 --device-auth', () => {
    expect(loginArgs(codex)).toEqual(['login'])
    expect(loginArgs(codex, { deviceAuth: true })).toEqual(['login', '--device-auth'])
    expect(statusArgs(codex)).toEqual(['login', 'status'])
  })

  it('WSL 은 세션과 같은 `-e bash -lc` 로 감싼다 — 셸이 인자를 다시 해석하지 않게', () => {
    const command = loginCommand(runner({ kind: 'wsl', distro: 'Ubuntu', executable: '/usr/bin/claude' }), 'C:\\proj')
    expect(command.file).toBe('wsl.exe')
    expect(command.args).toEqual(['-d', 'Ubuntu', '--cd', 'C:\\proj', '-e', 'bash', '-lc', 'exec "$0" "$@"', '/usr/bin/claude', 'auth', 'login'])
  })

  it.runIf(process.platform === 'win32')('Windows .cmd 는 cmd.exe 명령행을 문자열 그대로 넘긴다', () => {
    const command = loginCommand(runner({ executable: 'C:\\npm\\claude.cmd' }), 'C:\\proj')
    expect(command.file.toLowerCase()).toContain('cmd')
    expect(typeof command.args).toBe('string')
    expect(command.args).toContain('/d /s /c')
  })

  it('Ollama 실행 환경은 로그인하지 않는다', () => {
    expect(() => loginCommand(runner({ backend: 'ollama' }), 'C:\\proj')).toThrow('Ollama')
  })
})

describe('parseAuthStatus', () => {
  // 실측 모양(Claude Code 2.1.286 `auth status --json`)
  it('Claude JSON 에서 로그인 여부와 계정을 읽는다', () => {
    const stdout = JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', email: 'me@example.com' })
    expect(parseAuthStatus(runner(), 0, stdout, '')).toEqual({ loggedIn: true, detail: 'me@example.com · claude.ai' })
    expect(parseAuthStatus(runner(), 1, '{"loggedIn": false}', '')).toEqual({ loggedIn: false, detail: undefined })
  })

  it('auth 명령이 없는 예전 Claude 는 «확인 못 함»', () => {
    expect(parseAuthStatus(runner(), 1, '', "error: unknown command 'auth'")).toMatchObject({ loggedIn: false, unknown: true })
  })

  it('Codex 는 종료 코드로 판정한다', () => {
    expect(parseAuthStatus(codex, 0, 'Logged in using ChatGPT\n', '')).toEqual({ loggedIn: true, detail: 'Logged in using ChatGPT' })
    expect(parseAuthStatus(codex, 1, 'Not logged in\n', '')).toMatchObject({ loggedIn: false })
  })
})

describe('gemini login status', () => {
  const home = (files: Record<string, unknown>): string => {
    const dir = mkdtempSync(join(tmpdir(), 'gemini-home-'))
    mkdirSync(join(dir, '.gemini'))
    for (const [name, value] of Object.entries(files)) writeFileSync(join(dir, '.gemini', name), JSON.stringify(value))
    return dir
  }

  it('counts a chosen auth method as logged in (API keys may live in the OS keychain)', () => {
    expect(geminiAuthStatus(home({ 'settings.json': { security: { auth: { selectedType: 'gemini-api-key' } } } }), {})).toEqual({
      loggedIn: true,
      detail: 'API 키',
    })
  })

  it('prefers the active Google account and environment keys', () => {
    expect(geminiAuthStatus(home({ 'google_accounts.json': { active: 'a@b.c', old: [] } }), {})).toMatchObject({ detail: 'a@b.c' })
    expect(geminiAuthStatus(undefined, { GEMINI_API_KEY: 'x' })).toMatchObject({ loggedIn: true })
  })

  it('reports logged out when nothing is configured', () => {
    expect(geminiAuthStatus(home({ 'google_accounts.json': { active: null, old: [] } }), {})).toEqual({ loggedIn: false })
  })

  it('opens plain gemini for login, which shows the auth picker', () => {
    expect(loginArgs({ provider: 'gemini-cli' } as DetectedRunner)).toEqual([])
  })
})
