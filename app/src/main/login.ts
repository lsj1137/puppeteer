import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { AuthStatus, DetectedRunner, LoginOptions } from '@shared/session'
import { buildRunnerCommand, type RunnerCommand } from './adapters/claude-cli'

/**
 * CLI 로그인. 세션은 비대화형(`-p`)이라 로그인 프롬프트를 띄울 수 없다 — 대화형 로그인은 터미널 탭의 PTY 에서 돌린다.
 *
 * 실측(Claude Code 2.1.286, codex-cli 0.166):
 * - `claude auth login` 은 브라우저 인증을 마치면 스스로 끝난다. `claude auth status` 는 `{"loggedIn": …}` JSON.
 *   (`claude /login` 은 대화형 세션 안에서 돌아 로그인 뒤에도 끝나지 않는다.)
 * - `codex login` 도 끝나면 종료한다. `codex login status` 는 로그인돼 있을 때만 종료 코드 0.
 * - Gemini(0.72.1)는 로그인 전용 명령도 상태 명령도 없다. 그냥 `gemini` 를 띄우면 인증 방식을 고르는 화면이 나온다.
 *   상태는 `~/.gemini/settings.json` 의 인증 방식·`google_accounts.json`·API 키 환경변수로 본다. API 키는 OS
 *   자격 증명 저장소에 들어가 파일에 없을 수 있어(실측) «방식이 골라져 있으면» 로그인된 것으로 본다.
 */
export function loginArgs(runner: DetectedRunner, options: LoginOptions = {}): string[] {
  if (runner.provider === 'gemini-cli') return []
  if (runner.provider === 'codex-cli') return ['login', ...(options.deviceAuth ? ['--device-auth'] : [])]
  return ['auth', 'login', ...(options.method === 'console' ? ['--console'] : [])]
}

export function statusArgs(runner: DetectedRunner): string[] {
  return runner.provider === 'codex-cli' ? ['login', 'status'] : ['auth', 'status', '--json']
}

/** 로그인 상태 출력 해석. Claude 는 JSON, Codex 는 종료 코드가 정본이다. */
export function parseAuthStatus(runner: DetectedRunner, exitCode: number, stdout: string, stderr: string): AuthStatus {
  const text = (stdout.trim() || stderr.trim()).split(/\r?\n/).slice(0, 3).join(' ')
  if (runner.provider === 'codex-cli') return { loggedIn: exitCode === 0 && !/not logged in/i.test(stdout), detail: text || undefined }
  try {
    const json = JSON.parse(stdout.slice(stdout.indexOf('{'))) as { loggedIn?: boolean; email?: string; authMethod?: string }
    if (typeof json.loggedIn === 'boolean') {
      return { loggedIn: json.loggedIn, detail: json.loggedIn ? [json.email, json.authMethod].filter(Boolean).join(' · ') || undefined : undefined }
    }
  } catch {
    // 예전 CLI 는 `auth` 명령이 없다 — 아래에서 «확인 못 함» 으로 돌려준다.
  }
  return { loggedIn: false, unknown: true, detail: text || undefined }
}

/** PTY 로 띄울 명령. node-pty 는 Windows 에서 문자열 인자를 명령행 그대로 쓴다(cmd 인용을 보존). */
export function ptyCommand(command: RunnerCommand): { file: string; args: string[] | string } {
  return { file: command.command, args: command.windowsVerbatimArguments ? command.args.join(' ') : command.args }
}

export function loginCommand(runner: DetectedRunner, cwd: string, options?: LoginOptions): { file: string; args: string[] | string } {
  if (runner.backend === 'ollama') throw new Error('Ollama 로 도는 실행 환경은 로그인이 필요 없습니다.')
  return ptyCommand(buildRunnerCommand(runner, cwd, loginArgs(runner, options)))
}

/** Gemini 로그인 상태. 파일에서 읽으므로 CLI 를 띄우지 않는다. */
export function geminiAuthStatus(home: string | undefined, env: NodeJS.ProcessEnv = process.env): AuthStatus {
  if (env.GEMINI_API_KEY || env.GOOGLE_API_KEY) return { loggedIn: true, detail: 'API 키(환경변수)' }
  if (!home) return { loggedIn: false, unknown: true }
  const read = (name: string): Record<string, unknown> | undefined => {
    try {
      return JSON.parse(readFileSync(join(home, '.gemini', name), 'utf8')) as Record<string, unknown>
    } catch {
      return undefined
    }
  }
  const account = read('google_accounts.json')?.active
  if (typeof account === 'string' && account) return { loggedIn: true, detail: account }
  const settings = read('settings.json') as { security?: { auth?: { selectedType?: string } } } | undefined
  const type = settings?.security?.auth?.selectedType
  if (type) return { loggedIn: true, detail: GEMINI_AUTH_LABEL[type] ?? type }
  return { loggedIn: false }
}

const GEMINI_AUTH_LABEL: Record<string, string> = {
  'gemini-api-key': 'API 키',
  'oauth-personal': 'Google 계정',
  'vertex-ai': 'Vertex AI',
}

export function checkAuth(runner: DetectedRunner, cwd: string): Promise<AuthStatus> {
  if (runner.backend === 'ollama') return Promise.resolve({ loggedIn: true, detail: 'Ollama' })
  if (runner.provider === 'gemini-cli') {
    return Promise.resolve(geminiAuthStatus(runner.kind === 'wsl' ? runner.home : homedir()))
  }
  const command = buildRunnerCommand(runner, cwd, statusArgs(runner))
  return new Promise((resolve) => {
    execFile(
      command.command,
      command.args,
      { cwd, timeout: 20_000, windowsHide: true, windowsVerbatimArguments: command.windowsVerbatimArguments },
      (error, stdout, stderr) => {
        const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0
        if (error && typeof error.code !== 'number') {
          resolve({ loggedIn: false, unknown: true, detail: error.message })
          return
        }
        resolve(parseAuthStatus(runner, code, String(stdout), String(stderr)))
      },
    )
  })
}
