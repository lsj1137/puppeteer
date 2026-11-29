import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import type { TerminalEvent, TerminalInfo, TerminalShell, TerminalSnapshot } from '@shared/session'

/**
 * Artifacts 패널의 터미널. 셸은 PTY 로 띄운다 — 파이프로 띄우면 프롬프트·색·대화형 프로그램이 안 된다.
 *
 * node-pty 는 네이티브 모듈인데 이 환경에서는 직접 빌드가 막힌다(`기술스택.md` §15).
 * `@lydell/node-pty` 는 플랫폼별 N-API 바이너리를 npm 레지스트리로 받으므로 빌드도, Electron 용 재빌드도 없다.
 * Windows·WSL 이 같은 node_modules 를 쓰므로(AGENTS.md) 처음 터미널을 열 때만 불러온다 — 테스트는 불러오지 않는다.
 */

export interface PtyLike {
  onData(cb: (data: string) => void): unknown
  onExit(cb: (event: { exitCode: number }) => void): unknown
  write(data: string): void
  resize(cols: number, rows: number): void
  kill(): void
}

export type SpawnPty = (
  file: string,
  /** Windows 에서 문자열이면 명령행 그대로 쓴다(cmd.exe 인용 보존) */
  args: string[] | string,
  options: { name: string; cols: number; rows: number; cwd: string; env: Record<string, string> },
) => PtyLike

/** 다시 붙을 때 돌려줄 출력 상한. 넘으면 앞부분부터 버린다. */
export const BUFFER_LIMIT = 512 * 1024

export function appendBuffer(buffer: string, chunk: string, limit = BUFFER_LIMIT): string {
  const next = buffer + chunk
  return next.length > limit ? next.slice(next.length - limit) : next
}

interface ShellProbe {
  platform: NodeJS.Platform
  env: NodeJS.ProcessEnv
  exists: (path: string) => boolean
  distros: string[]
}

/** 이 PC 에서 띄울 수 있는 셸. 첫 항목이 기본값이다. */
export function listShells({ platform, env, exists, distros }: ShellProbe): TerminalShell[] {
  const shells: TerminalShell[] = []
  if (platform === 'win32') {
    const systemRoot = env['SystemRoot'] ?? 'C:\\Windows'
    const programFiles = env['ProgramFiles'] ?? 'C:\\Program Files'
    const pwsh = join(programFiles, 'PowerShell', '7', 'pwsh.exe')
    if (exists(pwsh)) shells.push({ id: 'pwsh', label: 'PowerShell 7', file: pwsh, args: ['-NoLogo'] })
    shells.push({
      id: 'powershell',
      label: 'Windows PowerShell',
      file: join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      args: ['-NoLogo'],
    })
    shells.push({ id: 'cmd', label: '명령 프롬프트', file: env['ComSpec'] ?? join(systemRoot, 'System32', 'cmd.exe'), args: [] })
    const gitBash = join(programFiles, 'Git', 'bin', 'bash.exe')
    if (exists(gitBash)) shells.push({ id: 'git-bash', label: 'Git Bash', file: gitBash, args: ['--login', '-i'] })
    for (const distro of distros) {
      // 작업 폴더는 PTY 의 cwd 로 넘긴다 — wsl.exe 가 Windows 경로를 /mnt/… 로 옮겨 시작한다.
      shells.push({ id: `wsl:${distro}`, label: `WSL · ${distro}`, file: join(systemRoot, 'System32', 'wsl.exe'), args: ['-d', distro] })
    }
    return shells
  }
  const candidates = [env['SHELL'], '/bin/zsh', '/bin/bash', '/bin/sh'].filter((path): path is string => Boolean(path))
  for (const file of candidates) {
    if (!exists(file) || shells.some((shell) => shell.file === file)) continue
    const name = file.split('/').at(-1) ?? file
    shells.push({ id: name, label: name, file, args: ['-l'] })
  }
  return shells
}

export function shellEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const next: Record<string, string> = {}
  for (const [key, value] of Object.entries(env)) {
    // 앱 자신을 위한 값은 넘기지 않는다. 셸에서 띄운 electron·node 가 엉뚱하게 동작한다.
    if (value === undefined || key === 'ELECTRON_RUN_AS_NODE' || key.startsWith('AGENT_WORKSPACE_')) continue
    next[key] = value
  }
  next['TERM'] = 'xterm-256color'
  next['COLORTERM'] = 'truecolor'
  return next
}

/**
 * 설치본에서는 asar 밖(`app.asar.unpacked`)의 실제 파일에서 불러온다. 패키지가 `__dirname` 으로
 * conpty 워커·OpenConsole.exe 를 찾는데, asar 안 경로로는 띄울 수 없다.
 */
export function loadPty(resourcesPath?: string): SpawnPty {
  const require = createRequire(__filename)
  const id = resourcesPath
    ? join(resourcesPath, 'app.asar.unpacked', 'node_modules', '@lydell', 'node-pty')
    : '@lydell/node-pty'
  const pty = require(id) as { spawn: SpawnPty }
  return pty.spawn
}

interface Running {
  info: TerminalInfo
  pty?: PtyLike
  buffer: string
  end: number
  /** 셸이 실제로 끝나면 풀린다 */
  exited: Promise<void>
}

export class TerminalManager {
  private readonly terminals = new Map<string, Running>()
  private spawnPty?: SpawnPty

  constructor(
    private readonly emit: (event: TerminalEvent) => void,
    private readonly loadSpawn: () => SpawnPty,
    private readonly shells: () => TerminalShell[],
  ) {}

  create(root: string, shellId: string | undefined, cols: number, rows: number): TerminalInfo {
    const available = this.shells()
    const shell = available.find((item) => item.id === shellId) ?? available[0]
    if (!shell) throw new Error('띄울 수 있는 셸이 없습니다.')
    const sameShell = [...this.terminals.values()].filter((item) => item.info.root === root && item.info.shellId === shell.id).length
    return this.spawn(root, { shellId: shell.id, label: sameShell ? `${shell.label} ${sameShell + 1}` : shell.label }, shell.file, shell.args, cols, rows)
  }

  /** 셸이 아닌 명령 하나(로그인 등)를 PTY 로 띄운다. 터미널 탭 목록에는 나오지 않는다. */
  runCommand(root: string, label: string, file: string, args: string[] | string, cols: number, rows: number): TerminalInfo {
    return this.spawn(root, { shellId: 'command', label, purpose: 'login' }, file, args, cols, rows)
  }

  private spawn(
    root: string,
    meta: Pick<TerminalInfo, 'shellId' | 'label' | 'purpose'>,
    file: string,
    args: string[] | string,
    cols: number,
    rows: number,
  ): TerminalInfo {
    if (!existsSync(root)) throw new Error('작업 폴더가 없습니다.')
    this.spawnPty ??= this.loadSpawn()
    const id = randomUUID()
    const info: TerminalInfo = { id, root, ...meta }
    const pty = this.spawnPty(file, args, {
      name: 'xterm-256color',
      cols: clampSize(cols, 80),
      rows: clampSize(rows, 24),
      cwd: root,
      env: shellEnv(process.env),
    })
    let markExited = (): void => {}
    const exited = new Promise<void>((resolve) => { markExited = resolve })
    const running: Running = { info, pty, buffer: '', end: 0, exited }
    this.terminals.set(id, running)
    pty.onData((data) => {
      running.buffer = appendBuffer(running.buffer, data)
      running.end += data.length
      this.emit({ id, t: 'data', data, end: running.end })
    })
    pty.onExit(({ exitCode }) => {
      running.pty = undefined
      running.info = { ...running.info, exitCode }
      markExited()
      this.emit({ id, t: 'exit', exitCode })
    })
    return info
  }

  list(root: string): TerminalInfo[] {
    return [...this.terminals.values()].filter((item) => item.info.root === root && !item.info.purpose).map((item) => item.info)
  }

  snapshot(id: string): TerminalSnapshot | undefined {
    const running = this.terminals.get(id)
    return running && { info: running.info, buffer: running.buffer, end: running.end }
  }

  write(id: string, data: string): void {
    this.terminals.get(id)?.pty?.write(data)
  }

  resize(id: string, cols: number, rows: number): void {
    try {
      this.terminals.get(id)?.pty?.resize(clampSize(cols, 80), clampSize(rows, 24))
    } catch {
      // 끝나는 중인 셸은 크기 변경을 거부한다. 다음 출력이나 종료 이벤트가 상태를 알린다.
    }
  }

  close(id: string): void {
    const running = this.terminals.get(id)
    if (!running) return
    this.terminals.delete(id)
    try {
      running.pty?.kill()
    } catch {
      // 이미 끝난 셸
    }
  }

  /** 아직 셸이 살아 있는 터미널 수. 창을 닫을 때 «실행 중인 작업» 에 더한다. */
  activeCount(): number {
    return [...this.terminals.values()].filter((item) => item.pty).length
  }

  /**
   * 모두 닫고 셸이 끝나기를 기다린다(최대 `timeoutMs`). 셸이 살아 있는 채로 앱이 꺼지면
   * Windows conpty 가 앱 프로세스까지 비정상 종료시킨다(0xC0000409, smoke 에서 실측).
   */
  async closeAll(timeoutMs = 3000): Promise<void> {
    const waiting = [...this.terminals.values()].filter((item) => item.pty).map((item) => item.exited)
    for (const id of [...this.terminals.keys()]) this.close(id)
    if (waiting.length === 0) return
    await Promise.race([Promise.all(waiting), new Promise((resolve) => setTimeout(resolve, timeoutMs))])
  }
}

function clampSize(value: number, fallback: number): number {
  return Number.isFinite(value) && value >= 2 ? Math.min(Math.floor(value), 1000) : fallback
}
