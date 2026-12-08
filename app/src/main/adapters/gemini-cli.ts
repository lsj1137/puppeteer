import { spawn, type ChildProcessByStdio } from 'node:child_process'
import { existsSync } from 'node:fs'
import type { Readable, Writable } from 'node:stream'
import type { SessionEvent, SessionStatus } from '@shared/session'
import { buildRunnerCommand, type StartOptions } from './claude-cli'
import { buildCodexPrompt } from './codex-cli'
import { prepareGeminiHome } from '../gemini-home'
import { homedir } from 'node:os'

/**
 * Gemini CLI 어댑터. `gemini --output-format stream-json` 의 JSONL 을 앱 이벤트로 정규화한다.
 *
 * 실측(gemini-cli 0.72.1)으로 확인한 것만 적는다.
 *
 * - 이벤트는 `init`·`message`·`tool_use`·`tool_result`·`error`·`result` 다.
 * - **assistant 답변은 조각(`delta: true`)으로 온다.** 모아 두었다가 도구 호출이 오거나 턴이 끝날 때 한 메시지로 낸다.
 * - 프롬프트는 stdin 으로 넣으면 된다(파이프면 헤드리스로 돈다). 이어가기는 `--resume <session_id>` 가 된다.
 * - **비용(USD)을 주지 않는다.** `result.stats` 의 토큰만 싣는다.
 * - 사내 TLS 검사 프록시 뒤에서는 Node 가 회사 인증서를 믿지 않아 `generativelanguage.googleapis.com` 접속이
 *   `fetch failed`(SELF_SIGNED_CERT_IN_CHAIN)로 끊긴다. `--use-system-ca` 로 OS 인증서 저장소를 믿게 한다.
 * - 승인 훅을 실행 인자로 받지 않는다. 앱 전용 Gemini 홈(`GEMINI_CLI_HOME`)의 설정 파일에 `BeforeTool` 훅을 걸고,
 *   세션별 승인 폴더는 환경변수 `PP_GEMINI_APPROVAL_DIR` 로 넘긴다(`gemini-home.ts`, `approve-gemini.ps1`).
 *   훅이 걸리면 CLI 자체 확인은 끄고(`yolo`) 훅이 앱 승인 카드로 묻는다 — Claude 의 bypass + PreToolUse 와 같은 구조다.
 *   훅을 못 거는 환경(WSL 등)은 자동 승인 `yolo`, 그 밖은 `default`(헤드리스라 승인이 필요한 도구가 막힌다). 보조 run 은 `plan`.
 */
export class GeminiCliAdapter {
  private child?: ChildProcessByStdio<Writable, Readable, Readable>
  private stdoutBuf = ''
  private stderrBuf = ''
  private settled = false
  private cwd = ''
  private model?: string
  /** 아직 내보내지 않은 assistant 답변 조각 */
  private pending = ''
  private segment = 0
  /** 결과가 오면 file-changed 를 내기 위해 쓰기 도구의 대상 경로를 기억한다 */
  private writes = new Map<string, string>()

  constructor(private readonly emit: (e: SessionEvent) => void) {}

  start(opts: StartOptions): void {
    this.cwd = opts.cwd
    this.model = opts.model
    let env = geminiEnv(process.env)
    if (opts.gemini && opts.approvalDirHost) {
      try {
        prepareGeminiHome(opts.gemini.home, homedir(), opts.gemini.hookCommand)
        env = {
          ...env,
          GEMINI_CLI_HOME: opts.gemini.home,
          PP_GEMINI_APPROVAL_DIR: opts.approvalDirHost,
          // 앱이 연 작업 폴더다. 신뢰 확인 화면을 띄울 수 없는 헤드리스라 신뢰로 둔다.
          GEMINI_CLI_TRUST_WORKSPACE: 'true',
        }
      } catch (err) {
        this.settle('failed', `Gemini 승인 설정을 준비하지 못했습니다: ${(err as Error).message}`)
        return
      }
    }
    // 없는 폴더를 `--include-directories` 로 넘기면 Gemini 는 경고가 아니라 «critical error» 로 죽는다(실측:
    // 아직 안 만든 skills 폴더 하나로 세션이 시작도 못 함). Claude·Codex 는 무시한다. 있는 폴더만 넘긴다.
    // WSL 경로는 여기서 확인할 수 없어 그대로 둔다.
    const addDirs = opts.runner.kind === 'wsl' ? opts.addDirs : opts.addDirs?.filter((dir) => existsSync(dir))
    const { command, args, windowsVerbatimArguments } = buildRunnerCommand(
      opts.runner,
      opts.cwd,
      buildGeminiArgs({ ...opts, addDirs }),
    )
    this.emit({ t: 'status', status: 'starting' })

    try {
      this.child = spawn(command, args, {
        cwd: opts.runner.kind === 'wsl' ? undefined : opts.cwd,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        windowsVerbatimArguments,
        env,
      })
    } catch (err) {
      this.settle('failed', `실행 실패: ${(err as Error).message} (${command})`)
      return
    }

    this.child.stdin.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code !== 'EPIPE') this.settle('failed', error.message)
    })
    this.child.stdin.end(buildCodexPrompt(opts))

    this.child.stdout.setEncoding('utf8')
    this.child.stdout.on('data', (chunk: string) => this.onStdout(chunk))
    this.child.stderr.setEncoding('utf8')
    this.child.stderr.on('data', (chunk: string) => {
      this.stderrBuf += chunk
    })
    this.child.on('error', (err) => this.settle('failed', err.message))
    this.child.on('exit', () => {
      this.flush()
      const reason = cleanGeminiStderr(this.stderrBuf)
      if (looksLikeGeminiAuthError(reason)) this.settle('auth-required', reason)
      else this.settle('failed', reason || '응답 없이 종료되었습니다')
    })
  }

  stop(): void {
    this.child?.kill()
    this.settle('stopped')
  }

  private onStdout(chunk: string): void {
    this.stdoutBuf += chunk
    const lines = this.stdoutBuf.split('\n')
    this.stdoutBuf = lines.pop() ?? ''
    for (const line of lines) {
      const text = line.trim()
      if (!text.startsWith('{')) continue
      try {
        this.handle(JSON.parse(text) as GeminiEvent)
      } catch {
        // 깨진 줄은 버린다
      }
    }
  }

  /** 테스트용 — 한 줄씩 넣어 본다 */
  handleLine(line: string): void {
    this.onStdout(`${line}\n`)
  }

  private handle(e: GeminiEvent): void {
    switch (e.type) {
      case 'init':
        if (e.session_id) {
          this.emit({
            t: 'session-meta',
            meta: {
              cliSessionId: e.session_id,
              cwd: this.cwd,
              model: e.model && e.model !== 'auto' ? e.model : this.model ?? e.model ?? '',
              permissionMode: '',
              cliVersion: '',
              apiKeySource: '',
              tools: [],
            },
          })
        }
        this.emit({ t: 'status', status: 'running' })
        return

      case 'message':
        if (e.role === 'assistant' && typeof e.content === 'string') {
          // delta 가 아니면 통째 답변이다 — 앞에 모은 조각을 덮는다
          this.pending = e.delta ? this.pending + e.content : e.content
        }
        return

      case 'tool_use': {
        this.flush()
        const id = e.tool_id ?? `tool-${Date.now()}`
        const name = TOOL_LABEL[e.tool_name ?? ''] ?? e.tool_name ?? 'Tool'
        const path = writePath(e.tool_name, e.parameters)
        if (path) this.writes.set(id, path)
        this.emit({ t: 'tool-use', toolUseId: id, name, input: toolInput(e.tool_name, e.parameters) })
        return
      }

      case 'tool_result': {
        const id = e.tool_id ?? ''
        const ok = e.status === 'success'
        this.emit({
          t: 'tool-result',
          toolUseId: id,
          ok,
          preview: (e.output ?? e.error?.message ?? '').slice(0, 2000),
        })
        const path = this.writes.get(id)
        this.writes.delete(id)
        if (ok && path) this.emit({ t: 'file-changed', path })
        return
      }

      case 'error':
        // 재시도 같은 중간 경고는 세션을 죽이지 않는다. 오류만 본문에 남긴다.
        if (e.severity !== 'warning' && e.message) {
          this.emit({ t: 'message', role: 'assistant', messageId: `err-${Date.now()}`, text: e.message, isError: true })
        }
        return

      case 'result': {
        this.flush()
        const s = e.stats
        if (s) {
          this.emit({
            t: 'usage',
            usage: {
              inputTokens: s.input ?? s.input_tokens ?? 0,
              outputTokens: s.output_tokens ?? 0,
              cacheReadTokens: s.cached ?? 0,
              cacheCreationTokens: 0,
              // Gemini 는 비용을 주지 않는다. 추측값을 넣지 않고 0 으로 둔다.
              totalCostUsd: 0,
            },
          })
        }
        if (e.status === 'success') this.settle('completed')
        else {
          const reason = e.error?.message ?? '턴이 실패했습니다'
          this.settle(looksLikeGeminiAuthError(reason) ? 'auth-required' : 'failed', reason)
        }
        return
      }

      default:
        return
    }
  }

  /** 모은 답변 조각을 한 메시지로 낸다 */
  private flush(): void {
    const text = this.pending.trim()
    this.pending = ''
    if (!text) return
    this.emit({ t: 'message', role: 'assistant', messageId: `gemini-${this.segment++}`, text })
  }

  private settle(status: SessionStatus, reason?: string): void {
    if (this.settled) return
    this.settled = true
    this.emit({ t: 'status', status, reason })
  }
}

export function buildGeminiArgs(
  opts: Pick<StartOptions, 'model' | 'resumeSessionId' | 'approvalMode' | 'addDirs' | 'readOnly' | 'gemini'>,
): string[] {
  const args = ['--output-format', 'stream-json', '--approval-mode', geminiApprovalMode(opts)]
  if (opts.model) args.push('--model', opts.model)
  if (opts.resumeSessionId) args.push('--resume', opts.resumeSessionId)
  for (const dir of opts.addDirs ?? []) args.push('--include-directories', dir)
  return args
}

export function geminiApprovalMode(opts: Pick<StartOptions, 'approvalMode' | 'readOnly' | 'gemini'>): string {
  if (opts.readOnly) return 'plan'
  // 훅이 앱 승인 카드로 묻는다. CLI 자체 확인까지 켜 두면 헤드리스라 묻지 못하고 막힌다.
  if (opts.gemini) return 'yolo'
  return opts.approvalMode === 'auto' ? 'yolo' : 'default'
}

/** 회사 TLS 검사 프록시를 넘도록 OS 인증서 저장소를 믿게 한다. 이미 있는 NODE_OPTIONS 는 살린다. */
export function geminiEnv(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const current = base.NODE_OPTIONS ?? ''
  if (current.includes('--use-system-ca')) return base
  return { ...base, NODE_OPTIONS: `${current} --use-system-ca`.trim() }
}

export function cleanGeminiStderr(text: string): string {
  return text
    .split('\n')
    .map((line) => line.trim())
    // 색상·ripgrep 안내와 스택 줄은 사유가 아니다
    .filter((line) => line && !/256-color|Ripgrep is not available|^at |^\s*at /.test(line))
    .join('\n')
    .slice(-500)
}

export function looksLikeGeminiAuthError(text: string): boolean {
  return /login required|not authenticated|unauthenticated|401|invalid api key|api key not valid|please (re)?authenticate|GEMINI_API_KEY/i.test(
    text,
  )
}

const TOOL_LABEL: Record<string, string> = {
  run_shell_command: 'Bash',
  read_file: 'Read',
  read_many_files: 'Read',
  write_file: 'Write',
  replace: 'Edit',
  list_directory: 'LS',
  glob: 'Glob',
  search_file_content: 'Grep',
  grep: 'Grep',
  web_fetch: 'WebFetch',
  google_web_search: 'WebSearch',
  save_memory: 'Memory',
}

function writePath(tool: string | undefined, params: Record<string, unknown> | undefined): string | undefined {
  if (tool !== 'write_file' && tool !== 'replace') return undefined
  const path = params?.file_path ?? params?.absolute_path
  return typeof path === 'string' ? path : undefined
}

/** 화면의 도구 칩이 아는 키(command·file_path·pattern·query)로 맞춘다 */
function toolInput(tool: string | undefined, params: Record<string, unknown> = {}): unknown {
  if (tool === 'list_directory' && typeof params.dir_path === 'string') return { ...params, file_path: params.dir_path }
  if (tool === 'read_file' && typeof params.absolute_path === 'string') return { ...params, file_path: params.absolute_path }
  return params
}

interface GeminiEvent {
  type: string
  session_id?: string
  model?: string
  role?: 'user' | 'assistant'
  content?: string
  delta?: boolean
  tool_name?: string
  tool_id?: string
  parameters?: Record<string, unknown>
  status?: string
  output?: string
  severity?: string
  message?: string
  error?: { type?: string; message?: string }
  stats?: {
    input_tokens?: number
    output_tokens?: number
    cached?: number
    input?: number
  }
}
