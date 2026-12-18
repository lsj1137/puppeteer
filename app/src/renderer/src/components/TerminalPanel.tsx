import { useCallback, useEffect, useRef, useState } from 'react'
import { Plus, SquareTerminal, X } from 'lucide-react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import type { TerminalEvent, TerminalInfo, TerminalShell } from '@shared/session'
import { chunksAfter, terminalShortcut, terminalTheme } from '../lib/terminal'
import { useTheme } from '../lib/theme'

const SHELL_KEY = 'ws.terminalShell'

/**
 * Artifacts 패널의 «터미널» 탭. 셸은 main 의 PTY 에서 돌고, 이 화면은 붙었다 떨어졌다 한다 —
 * 탭을 바꾸거나 패널을 접어도 셸은 계속 돌고, 다시 열면 지금까지의 출력을 받아 잇는다.
 */
export default function TerminalPanel({ rootPath }: { rootPath?: string }) {
  const [shells, setShells] = useState<TerminalShell[]>([])
  const [terminals, setTerminals] = useState<TerminalInfo[]>([])
  const [activeId, setActiveId] = useState<string>()
  const [shellId, setShellId] = useState(() => localStorage.getItem(SHELL_KEY) ?? undefined)
  const [error, setError] = useState<string>()

  useEffect(() => {
    void window.api.terminalShells().then(setShells).catch(() => setShells([]))
  }, [])

  useEffect(() => {
    setTerminals([])
    setActiveId(undefined)
    setError(undefined)
    if (!rootPath) return
    let cancelled = false
    void window.api.listTerminals(rootPath).then((list) => {
      if (cancelled) return
      setTerminals(list)
      setActiveId(list.at(-1)?.id)
    })
    return () => { cancelled = true }
  }, [rootPath])

  useEffect(() => window.api.onTerminalEvent((event) => {
    if (event.t !== 'exit') return
    setTerminals((list) => list.map((item) => (item.id === event.id ? { ...item, exitCode: event.exitCode } : item)))
  }), [])

  const open = async (nextShell = shellId): Promise<void> => {
    if (!rootPath) return
    setError(undefined)
    try {
      const info = await window.api.createTerminal(rootPath, nextShell, 80, 24)
      setTerminals((list) => [...list, info])
      setActiveId(info.id)
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))
    }
  }

  const close = (id: string): void => {
    void window.api.closeTerminal(id)
    const next = terminals.filter((item) => item.id !== id)
    setTerminals(next)
    if (id === activeId) setActiveId(next.at(-1)?.id)
  }

  const chooseShell = (id: string): void => {
    setShellId(id)
    localStorage.setItem(SHELL_KEY, id)
  }

  const selectedShell = shells.find((shell) => shell.id === shellId) ?? shells[0]

  if (!rootPath) {
    return <div className="p-3 text-[12px] text-overlay1">프로젝트를 열면 터미널을 쓸 수 있습니다.</div>
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col px-1.5 pb-1.5">
      <div className="mb-1.5 flex min-w-0 items-center gap-1">
        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
          {terminals.map((item) => (
            <div
              key={item.id}
              className={`group flex shrink-0 items-center rounded-md text-[11px] ${
                item.id === activeId ? 'bg-surface0 text-text' : 'text-overlay1 hover:bg-surface0/50 hover:text-subtext1'
              }`}
            >
              <button type="button" onClick={() => setActiveId(item.id)} title={item.root} className="flex items-center gap-1 py-1 pl-2 pr-1">
                <SquareTerminal className={`h-3 w-3 shrink-0 ${item.exitCode === undefined ? 'text-green' : 'text-overlay0'}`} />
                <span className="max-w-[9rem] truncate">{item.label}</span>
              </button>
              <button type="button" onClick={() => close(item.id)} title="터미널 닫기" className="mr-0.5 rounded p-0.5 opacity-60 hover:bg-surface1 hover:opacity-100">
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
        {shells.length > 1 && (
          <select
            value={selectedShell?.id}
            onChange={(e) => chooseShell(e.target.value)}
            title="새 터미널의 셸"
            aria-label="새 터미널의 셸"
            className="max-w-[8.5rem] shrink-0 rounded-md bg-surface0/60 px-1.5 py-1 text-[11px] text-subtext1 outline-none"
          >
            {shells.map((shell) => <option key={shell.id} value={shell.id}>{shell.label}</option>)}
          </select>
        )}
        <button
          type="button"
          onClick={() => void open()}
          disabled={!selectedShell}
          title={selectedShell ? `새 터미널 (${selectedShell.label})` : '띄울 수 있는 셸이 없습니다'}
          className="shrink-0 rounded-md p-1.5 text-overlay1 hover:bg-surface0 hover:text-text disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      {error && <div className="mb-1.5 rounded-md bg-red/10 px-2 py-1.5 text-[12px] text-red">터미널을 열지 못했습니다: {error}</div>}

      {activeId ? (
        <TerminalView key={activeId} id={activeId} exited={terminals.find((item) => item.id === activeId)?.exitCode} />
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-lg bg-base/40 p-4 text-center">
          <SquareTerminal className="h-6 w-6 text-overlay0" />
          <div className="text-[12px] text-overlay1">작업 폴더에서 셸을 엽니다.</div>
          <div className="flex flex-wrap justify-center gap-1.5">
            {shells.map((shell) => (
              <button
                key={shell.id}
                type="button"
                onClick={() => {
                  chooseShell(shell.id)
                  void open(shell.id)
                }}
                className="rounded-md bg-surface0/70 px-2.5 py-1 text-[12px] text-subtext1 hover:bg-surface0 hover:text-text"
              >
                {shell.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function exitLine(code: number): string {
  return `\r\n\x1b[2m[종료되었습니다 · 코드 ${code}]\x1b[0m\r\n`
}

export function TerminalView({ id, exited }: { id: string; exited?: number }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | undefined>(undefined)
  const theme = useTheme()

  const applyTheme = useCallback(() => {
    if (termRef.current) termRef.current.options.theme = terminalTheme(getComputedStyle(document.documentElement))
  }, [])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const term = new Terminal({
      fontFamily: "'Cascadia Mono', Consolas, 'D2Coding', Menlo, monospace",
      fontSize: 12,
      lineHeight: 1.15,
      cursorBlink: true,
      scrollback: 5000,
      allowProposedApi: false,
      theme: terminalTheme(getComputedStyle(document.documentElement)),
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(host)
    termRef.current = term

    // 붙는 동안 온 조각은 모았다가, 지금까지의 출력을 그린 뒤 그 뒤 것만 잇는다.
    let pending: Extract<TerminalEvent, { t: 'data' }>[] | undefined = []
    let end = 0
    const off = window.api.onTerminalEvent((event) => {
      if (event.id !== id) return
      if (event.t === 'exit') {
        // 붙는 중이면 snapshot 이 종료 여부를 알려 준다 — 두 번 찍지 않는다.
        if (!pending) term.write(exitLine(event.exitCode))
        return
      }
      if (pending) pending.push(event)
      else if (event.end > end) {
        term.write(chunksAfter([event], end).join(''))
        end = event.end
      }
    })
    void window.api.terminalSnapshot(id).then((snapshot) => {
      if (!snapshot) return
      term.write(snapshot.buffer)
      for (const chunk of chunksAfter(pending ?? [], snapshot.end)) term.write(chunk)
      end = Math.max(snapshot.end, ...(pending ?? []).map((chunk) => chunk.end))
      pending = undefined
      if (snapshot.info.exitCode !== undefined) term.write(exitLine(snapshot.info.exitCode))
    })

    term.attachCustomKeyEventHandler((event) => {
      const action = terminalShortcut(event, term.hasSelection())
      if (!action) return true
      event.preventDefault()
      if (action === 'copy') {
        void navigator.clipboard.writeText(term.getSelection())
        term.clearSelection()
      } else {
        void navigator.clipboard.readText().then((text) => text && term.paste(text))
      }
      return false
    })
    const input = term.onData((data) => window.api.writeTerminal(id, data))
    const resize = (): void => {
      if (!host.clientWidth || !host.clientHeight) return
      fit.fit()
      window.api.resizeTerminal(id, term.cols, term.rows)
    }
    const observer = new ResizeObserver(() => resize())
    observer.observe(host)
    resize()
    term.focus()

    return () => {
      observer.disconnect()
      input.dispose()
      off()
      term.dispose()
      termRef.current = undefined
    }
  }, [id])

  useEffect(() => applyTheme(), [applyTheme, theme])

  return (
    <div className="relative min-h-0 flex-1 overflow-hidden rounded-lg bg-crust p-1.5">
      <div ref={hostRef} className="h-full w-full" />
      {exited !== undefined && (
        <div className="pointer-events-none absolute right-2 top-2 rounded bg-surface0/80 px-1.5 py-0.5 text-[10px] text-overlay1">
          종료됨 · {exited}
        </div>
      )}
    </div>
  )
}
