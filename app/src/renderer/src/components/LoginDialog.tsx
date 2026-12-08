import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, KeyRound, Loader2, RefreshCw, RotateCcw, X } from 'lucide-react'
import type { AuthStatus, DetectedRunner, LoginOptions } from '@shared/session'
import { runnerEnvironmentLabel } from '@shared/runner'
import { TerminalView } from './TerminalPanel'

const PROVIDER_LABEL: Record<string, string> = { 'claude-cli': 'Claude', 'codex-cli': 'Codex', 'gemini-cli': 'Gemini' }

type Phase = 'checking' | 'idle' | 'running' | 'verifying'

interface Props {
  runners: DetectedRunner[]
  initialRunnerId?: string
  /** 로그인 명령을 띄울 작업 폴더. 없으면 홈 폴더에서 띄운다. */
  root?: string
  onClose: () => void
  /** 로그인 필요로 멈춘 세션에서 열었을 때 — 성공하면 같은 지시를 다시 보낸다. */
  onRetry?: () => void
}

/**
 * CLI 로그인 창. 세션은 비대화형이라 로그인 프롬프트를 못 띄우므로, 로그인 명령(`claude auth login`·`codex login`)을
 * 창 안의 터미널(PTY)에서 돌리고, 끝나면 상태 명령으로 실제 로그인됐는지 확인한다.
 */
export default function LoginDialog({ runners, initialRunnerId, root, onClose, onRetry }: Props) {
  const choices = runners.filter((runner) => runner.backend !== 'ollama' && PROVIDER_LABEL[runner.provider])
  const [runnerId, setRunnerId] = useState(() => choices.find((runner) => runner.id === initialRunnerId)?.id ?? choices[0]?.id)
  const runner = choices.find((item) => item.id === runnerId)
  const [status, setStatus] = useState<AuthStatus>()
  const [phase, setPhase] = useState<Phase>('checking')
  const [terminalId, setTerminalId] = useState<string>()
  const [exitCode, setExitCode] = useState<number>()
  const [error, setError] = useState<string>()
  const [claudeMethod, setClaudeMethod] = useState<'claudeai' | 'console'>('claudeai')
  const [deviceAuth, setDeviceAuth] = useState(false)

  const check = useCallback(async (): Promise<AuthStatus | undefined> => {
    if (!runnerId) return undefined
    setPhase((current) => (current === 'running' ? current : 'checking'))
    try {
      const next = await window.api.authStatus(runnerId, root)
      setStatus(next)
      return next
    } catch (e) {
      setError(errorText(e))
      return undefined
    } finally {
      setPhase((current) => (current === 'running' ? current : 'idle'))
    }
  }, [root, runnerId])

  useEffect(() => {
    setStatus(undefined)
    setError(undefined)
    void check()
  }, [check])

  // 로그인 명령이 끝나면 정말 로그인됐는지 상태 명령으로 확인한다 — 종료 코드만으로는 모른다.
  useEffect(() => window.api.onTerminalEvent((event) => {
    if (event.t !== 'exit' || event.id !== terminalId) return
    setExitCode(event.exitCode)
    setPhase('verifying')
    void check()
  }), [check, terminalId])

  const closeTerminal = (): void => {
    if (terminalId) void window.api.closeTerminal(terminalId)
  }

  const start = async (): Promise<void> => {
    if (!runner) return
    closeTerminal()
    setError(undefined)
    setExitCode(undefined)
    const options: LoginOptions = runner.provider === 'codex-cli' ? { deviceAuth } : { method: claudeMethod }
    try {
      const info = await window.api.startLogin(runner.id, root, options, 90, 20)
      setTerminalId(info.id)
      setPhase('running')
    } catch (e) {
      setError(errorText(e))
    }
  }

  const close = (): void => {
    closeTerminal()
    onClose()
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      // 터미널 안의 Esc 는 로그인 명령의 키다.
      if (event.key === 'Escape' && !(event.target as HTMLElement | null)?.closest?.('.xterm')) close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const loggedIn = status?.loggedIn === true
  const busy = phase === 'checking' || phase === 'verifying'
  const name = runner ? PROVIDER_LABEL[runner.provider] : 'CLI'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-crust/60 p-6 backdrop-blur-[2px]">
      <div className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-mantle shadow-2xl ring-1 ring-surface0">
        <div className="flex items-start gap-3 px-5 pb-1 pt-5">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-yellow/15">
            <KeyRound className="h-4 w-4 text-yellow" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] uppercase tracking-[0.14em] text-overlay1">로그인</div>
            <div className="mt-0.5 truncate text-[17px] text-text">{name} 계정 연결</div>
          </div>
          <button onClick={close} title="닫기" className="rounded-md p-1.5 text-overlay1 hover:bg-surface0 hover:text-text">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-auto px-5 pb-5 pt-3">
          {choices.length === 0 ? (
            <div className="rounded-lg bg-base p-3 text-[12px] text-overlay1">로그인할 수 있는 실행 환경을 찾지 못했습니다.</div>
          ) : (
            <>
              <div className="flex flex-wrap gap-1">
                {choices.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={phase === 'running'}
                    onClick={() => setRunnerId(item.id)}
                    className={`rounded-md px-2.5 py-1 text-[12px] disabled:opacity-50 ${
                      item.id === runnerId ? 'bg-surface0 text-text ring-1 ring-lavender/40' : 'bg-base text-subtext1 hover:bg-surface0/60'
                    }`}
                  >
                    {PROVIDER_LABEL[item.provider]} · {runnerEnvironmentLabel(item)}
                  </button>
                ))}
              </div>

              {/* 지금 상태 */}
              <div className="flex items-center gap-2 rounded-lg bg-base px-3 py-2.5 text-[12px]">
                {busy ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-blue" />
                ) : loggedIn ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-green" />
                ) : (
                  <KeyRound className="h-4 w-4 shrink-0 text-yellow" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-subtext1">
                    {busy
                      ? '로그인 상태를 확인하는 중…'
                      : loggedIn
                        ? '로그인되어 있습니다'
                        : status?.unknown
                          ? '로그인 상태를 확인하지 못했습니다'
                          : '로그인이 필요합니다'}
                  </div>
                  {status?.detail && <div className="truncate text-[11px] text-overlay1">{status.detail}</div>}
                </div>
                <button type="button" onClick={() => void check()} disabled={busy} title="상태 다시 확인" className="rounded-md p-1.5 text-overlay1 hover:bg-surface0 hover:text-text disabled:opacity-40">
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              </div>

              {loggedIn && phase !== 'running' ? (
                <div className="flex justify-end gap-2">
                  {terminalId === undefined && (
                    <button type="button" onClick={() => void start()} className="rounded-md px-3 py-1.5 text-[12px] text-overlay1 hover:bg-surface0 hover:text-text">
                      다른 계정으로 다시 로그인
                    </button>
                  )}
                  {onRetry ? (
                    <button
                      type="button"
                      onClick={() => {
                        close()
                        onRetry()
                      }}
                      className="flex items-center gap-1.5 rounded-md bg-green/20 px-3 py-1.5 text-[12px] text-green hover:bg-green/30"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> 지시 다시 보내기
                    </button>
                  ) : (
                    <button type="button" onClick={close} className="rounded-md bg-green/20 px-3 py-1.5 text-[12px] text-green hover:bg-green/30">
                      완료
                    </button>
                  )}
                </div>
              ) : phase !== 'running' && (
                <div className="space-y-2">
                  {runner?.provider === 'gemini-cli' ? (
                    <div className="rounded-md bg-base px-2.5 py-2 text-[12px] leading-relaxed text-subtext1">
                      터미널에서 Gemini 를 띄웁니다. 인증 방식(Google 계정 또는 API 키)을 고르고 마친 뒤 창을 닫으세요.
                    </div>
                  ) : runner?.provider === 'codex-cli' ? (
                    <Choice
                      value={deviceAuth ? 'device' : 'browser'}
                      onChange={(value) => setDeviceAuth(value === 'device')}
                      options={[
                        ['browser', 'ChatGPT 로그인', '이 PC 의 브라우저에서 인증'],
                        ['device', '기기 코드', '다른 기기 브라우저에서 코드를 입력'],
                      ]}
                    />
                  ) : (
                    <Choice
                      value={claudeMethod}
                      onChange={(value) => setClaudeMethod(value as 'claudeai' | 'console')}
                      options={[
                        ['claudeai', 'Claude 구독', 'Pro·Max 등 claude.ai 계정'],
                        ['console', 'Anthropic Console', 'API 사용량으로 과금'],
                      ]}
                    />
                  )}
                  <div className="flex items-center justify-end gap-2">
                    {exitCode !== undefined && !busy && (
                      <span className="mr-auto text-[12px] text-yellow">로그인이 확인되지 않았습니다. 다시 시도해 주세요.</span>
                    )}
                    <button
                      type="button"
                      onClick={() => void start()}
                      disabled={!runner || busy}
                      className="rounded-md bg-mauve/20 px-3 py-1.5 text-[12px] text-mauve hover:bg-mauve/30 disabled:opacity-40"
                    >
                      로그인 시작
                    </button>
                  </div>
                </div>
              )}

              {terminalId && (
                <div className="space-y-1.5">
                  {phase === 'running' && (
                    <p className="text-[11px] leading-relaxed text-overlay1">
                      브라우저가 열리면 인증을 마치세요. 브라우저가 코드를 보여주면 아래 터미널을 누르고 붙여넣은 뒤 Enter.
                      끝나면 자동으로 로그인 상태를 확인합니다.
                    </p>
                  )}
                  <div className="flex h-64 flex-col">
                    <TerminalView key={terminalId} id={terminalId} exited={exitCode} />
                  </div>
                </div>
              )}

              {error && <div className="rounded-md bg-red/10 px-2.5 py-2 text-[12px] text-red">{error}</div>}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function Choice({ value, onChange, options }: { value: string; onChange: (value: string) => void; options: [string, string, string][] }) {
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {options.map(([id, label, hint]) => (
        <button
          key={id}
          type="button"
          onClick={() => onChange(id)}
          className={`rounded-lg px-3 py-2 text-left ${value === id ? 'bg-surface0 ring-1 ring-lavender/40' : 'bg-base hover:bg-surface0/60'}`}
        >
          <div className="text-[12px] text-text">{label}</div>
          <div className="text-[11px] text-overlay1">{hint}</div>
        </button>
      ))}
    </div>
  )
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)
}
