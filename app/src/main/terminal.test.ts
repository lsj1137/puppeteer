import { tmpdir } from 'node:os'
import { describe, expect, it, vi } from 'vitest'
import type { TerminalEvent } from '@shared/session'
import { appendBuffer, listShells, shellEnv, TerminalManager, type PtyLike, type SpawnPty } from './terminal'

describe('listShells', () => {
  it('Windows 는 PowerShell·cmd 를 기본으로, 설치된 pwsh·Git Bash·WSL 배포판을 덧붙인다', () => {
    const shells = listShells({
      platform: 'win32',
      env: { SystemRoot: 'C:\\Windows', ProgramFiles: 'C:\\Program Files', ComSpec: 'C:\\Windows\\system32\\cmd.exe' },
      exists: (path) => path.endsWith('pwsh.exe') || path.endsWith('bash.exe'),
      distros: ['Ubuntu'],
    })
    expect(shells.map((shell) => shell.id)).toEqual(['pwsh', 'powershell', 'cmd', 'git-bash', 'wsl:Ubuntu'])
    expect(shells.at(-1)).toMatchObject({ args: ['-d', 'Ubuntu'] })
  })

  it('없는 셸은 목록에 올리지 않는다', () => {
    const shells = listShells({ platform: 'win32', env: {}, exists: () => false, distros: [] })
    expect(shells.map((shell) => shell.id)).toEqual(['powershell', 'cmd'])
  })

  it('macOS·Linux 는 $SHELL 을 앞에 두고 같은 셸은 한 번만', () => {
    const shells = listShells({ platform: 'darwin', env: { SHELL: '/bin/zsh' }, exists: (path) => path !== '/bin/sh', distros: [] })
    expect(shells.map((shell) => shell.file)).toEqual(['/bin/zsh', '/bin/bash'])
    expect(shells[0]).toMatchObject({ id: 'zsh', args: ['-l'] })
  })
})

describe('appendBuffer · shellEnv', () => {
  it('상한을 넘으면 앞부분부터 버린다', () => {
    expect(appendBuffer('abcd', 'ef', 4)).toBe('cdef')
    expect(appendBuffer('ab', 'c', 4)).toBe('abc')
  })

  it('앱 전용 환경 변수는 셸에 넘기지 않고 색 지원을 알린다', () => {
    const env = shellEnv({ PATH: '/bin', ELECTRON_RUN_AS_NODE: '1', AGENT_WORKSPACE_E2E: '1' })
    expect(env).toEqual({ PATH: '/bin', TERM: 'xterm-256color', COLORTERM: 'truecolor' })
  })
})

function fakePty(): { spawn: SpawnPty; pty: PtyLike & { emitData(d: string): void; emitExit(code: number): void } } {
  let onData: (d: string) => void = () => {}
  let onExit: (e: { exitCode: number }) => void = () => {}
  const pty = {
    onData: (cb: (d: string) => void) => { onData = cb },
    onExit: (cb: (e: { exitCode: number }) => void) => { onExit = cb },
    write: vi.fn(),
    resize: vi.fn(),
    kill: vi.fn(),
    emitData: (d: string) => onData(d),
    emitExit: (code: number) => onExit({ exitCode: code }),
  }
  return { spawn: vi.fn(() => pty), pty }
}

describe('TerminalManager', () => {
  const shells = () => [{ id: 'sh', label: 'sh', file: '/bin/sh', args: [] }]

  it('출력을 모아 다시 붙을 때 돌려주고, 실시간 조각에 누적 길이를 싣는다', () => {
    const { spawn, pty } = fakePty()
    const events: TerminalEvent[] = []
    const manager = new TerminalManager((event) => events.push(event), () => spawn, shells)
    const info = manager.create(tmpdir(), undefined, 100, 30)

    pty.emitData('hello ')
    pty.emitData('world')
    expect(events.at(-1)).toEqual({ id: info.id, t: 'data', data: 'world', end: 11 })
    expect(manager.snapshot(info.id)).toMatchObject({ buffer: 'hello world', end: 11 })
    expect(spawn).toHaveBeenCalledWith('/bin/sh', [], expect.objectContaining({ cwd: tmpdir(), cols: 100, rows: 30 }))
  })

  it('셸이 끝나도 닫기 전까지 남고, 실행 중 수에서는 빠진다', () => {
    const { spawn, pty } = fakePty()
    const manager = new TerminalManager(() => {}, () => spawn, shells)
    const info = manager.create(tmpdir(), 'sh', 80, 24)
    expect(manager.activeCount()).toBe(1)

    pty.emitExit(3)
    expect(manager.activeCount()).toBe(0)
    expect(manager.list(tmpdir())).toEqual([expect.objectContaining({ id: info.id, exitCode: 3 })])

    manager.close(info.id)
    expect(manager.list(tmpdir())).toEqual([])
  })

  it('닫으면 셸을 끝내고, 같은 셸을 또 열면 번호를 붙인다', () => {
    const { spawn, pty } = fakePty()
    const manager = new TerminalManager(() => {}, () => spawn, shells)
    const first = manager.create(tmpdir(), 'sh', 80, 24)
    const second = manager.create(tmpdir(), 'sh', 80, 24)
    expect(second.label).toBe('sh 2')
    manager.close(first.id)
    expect(pty.kill).toHaveBeenCalledTimes(1)
  })

  it('모두 닫을 때 셸이 끝나기를 기다린다', async () => {
    const { spawn, pty } = fakePty()
    const manager = new TerminalManager(() => {}, () => spawn, shells)
    manager.create(tmpdir(), 'sh', 80, 24)
    let done = false
    const closing = manager.closeAll(1000).then(() => { done = true })
    await Promise.resolve()
    expect(pty.kill).toHaveBeenCalled()
    expect(done).toBe(false)
    pty.emitExit(0)
    await closing
    expect(done).toBe(true)
  })

  it('로그인 같은 명령 터미널은 터미널 탭 목록에 나오지 않는다', () => {
    const { spawn } = fakePty()
    const manager = new TerminalManager(() => {}, () => spawn, shells)
    const login = manager.runCommand(tmpdir(), 'Claude 로그인', 'claude', ['auth', 'login'], 80, 24)
    expect(login.purpose).toBe('login')
    expect(manager.list(tmpdir())).toEqual([])
    expect(manager.snapshot(login.id)).toBeDefined()
    expect(manager.activeCount()).toBe(1)
  })

  it('없는 작업 폴더에서는 열지 않는다', () => {
    const { spawn } = fakePty()
    const manager = new TerminalManager(() => {}, () => spawn, shells)
    expect(() => manager.create('/definitely/not/here', 'sh', 80, 24)).toThrow('작업 폴더가 없습니다.')
    expect(spawn).not.toHaveBeenCalled()
  })
})
