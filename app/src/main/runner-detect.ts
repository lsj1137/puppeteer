import { execFile } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, posix } from 'node:path'
import { promisify } from 'node:util'
import type { DetectedRunner, InstallMethod, ProviderId } from '@shared/session'
import { OLLAMA_PORT, probeHost, withOllamaRunners } from './ollama'

const exec = promisify(execFile)

/** 실행 경로로 설치 방식을 추정한다. bun 설치본이 불안정한 사례가 있어 구분해 표시한다. */
/**
 * WSL 홈을 Windows 에서 접근할 수 있는 UNC 경로로.
 * `\\wsl.localhost\<배포판>\home\<user>` — Win10 이후에서 동작한다.
 */
async function wslHome(distro: string): Promise<string | undefined> {
  try {
    const { stdout } = await exec('wsl.exe', ['-d', distro, '--', 'sh', '-c', 'echo $HOME'])
    const home = stdout.trim().split(/\r?\n/)[0]
    if (!home?.startsWith('/')) return undefined
    return `\\\\wsl.localhost\\${distro}${home.replace(/\//g, '\\')}`
  } catch {
    return undefined
  }
}

function guessInstallMethod(executable: string): InstallMethod {
  const p = executable.toLowerCase()
  if (p.includes('.bun')) return 'bun'
  if (p.includes('npm') || p.includes('node_modules')) return 'npm'
  if (!p) return 'unknown'
  return 'native'
}

async function tryVersion(cmd: string, args: string[]): Promise<string | undefined> {
  try {
    const { stdout } = await exec(cmd, args, { timeout: 10_000, windowsHide: true })
    // "2.1.220 (Claude Code)" → "2.1.220"
    return stdout
      .trim()
      .split(/\s+/)
      .find((token) => /^v?\d+\.\d+/.test(token))
      ?.replace(/^v/, '')
  } catch {
    return undefined
  }
}

/** Windows PATH 상의 실행 파일 탐지 */
async function detectWindows(provider: ProviderId, bin: string): Promise<DetectedRunner[]> {
  if (process.platform !== 'win32') return []

  let executable: string | undefined
  try {
    const { stdout } = await exec('where', [bin], { timeout: 10_000, windowsHide: true })
    // where 는 셸 래퍼(claude)와 .cmd 를 함께 반환한다. 실행 가능한 .cmd 를 우선한다.
    const paths = stdout
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
    executable = paths.find((p) => p.toLowerCase().endsWith('.cmd')) ?? paths[0]
  } catch {
    // GUI 앱은 VS Code가 셸에 추가한 PATH를 물려받지 못할 수 있다.
  }

  executable ??= windowsFallbackExecutables(provider, bin).find((path) => existsSync(path))
  if (!executable) return []

  return [
    {
      id: `win:${provider}`,
      kind: 'windows-native',
      provider,
      executable,
      version: await tryVersion(executable, ['--version']),
      installMethod: guessInstallMethod(executable),
      available: true,
    },
  ]
}

/** 설치된 WSL 배포판 목록. wsl.exe -l -q 는 UTF-16LE 로 출력한다. */
export async function listWslDistros(): Promise<string[]> {
  if (process.platform !== 'win32') return []
  try {
    const { stdout } = await exec('wsl.exe', ['-l', '-q'], {
      timeout: 15_000,
      windowsHide: true,
      encoding: 'buffer',
    })
    return Buffer.from(stdout as unknown as Buffer)
      .toString('utf16le')
      .split(/\r?\n/)
      .map((s) => s.replace(/\0/g, '').trim())
      .filter(Boolean)
  } catch {
    return []
  }
}

async function detectWsl(provider: ProviderId, bin: string): Promise<DetectedRunner[]> {
  const distros = await listWslDistros()
  const found: DetectedRunner[] = []

  for (const distro of distros) {
    try {
      const { stdout } = await exec(
        'wsl.exe',
        ['-d', distro, '--', 'bash', '-lc', `command -v ${bin}`],
        { timeout: 15_000, windowsHide: true },
      )
      const executable = stdout.trim().split(/\r?\n/)[0]
      // WSL 은 Windows PATH 를 뒤에 붙인다. 배포판에 없으면 Windows 쪽 npm 래퍼(/mnt/c/…)가 잡히는데,
      // WSL 의 node 로 돌면 깨진다(실측: Windows 에만 깐 gemini 가 WSL 에서 문법 오류로 죽음). 배포판 안 설치만 친다.
      if (!executable || isWindowsInteropPath(executable)) continue

      // 이 배포판의 홈. Windows 쪽에서 파일을 직접 읽고 쓰려면 UNC 가 필요하다.
      const home = await wslHome(distro)

      let version: string | undefined
      try {
        const v = await exec(
          'wsl.exe',
          ['-d', distro, '--', 'bash', '-lc', `${bin} --version`],
          { timeout: 15_000, windowsHide: true },
        )
        version = v.stdout.trim().split(/\s+/)[0] || undefined
      } catch {
        version = undefined
      }

      found.push({
        id: `wsl:${distro}:${provider}`,
        kind: 'wsl',
        provider,
        distro,
        executable,
        home,
        version,
        installMethod: guessInstallMethod(executable),
        available: true,
      })
    } catch {
      // 해당 배포판에 미설치 — 무시
    }
  }
  return found
}

/** 리눅스/맥에서 앱을 직접 실행하는 경우 */
async function detectPosix(provider: ProviderId, bin: string): Promise<DetectedRunner[]> {
  if (process.platform === 'win32') return []
  for (const shell of posixShells()) {
    try {
      const { stdout } = await exec(shell, ['-lc', `command -v ${bin}`], { timeout: 10_000 })
      const executable = stdout.trim().split(/\r?\n/)[0]
      if (!executable) continue
      return [
        {
          id: `posix:${provider}`,
          kind: 'posix',
          provider,
          executable,
          version: await tryVersion(executable, ['--version']),
          installMethod: guessInstallMethod(executable),
          available: true,
        },
      ]
    } catch {
      // 다음 셸로 재시도한다. macOS 는 zsh 설정에만 CLI 경로가 잡힌 경우가 흔하다.
    }
  }

  for (const executable of posixFallbackExecutables(provider, bin)) {
    if (!existsSync(executable)) continue
    return [
      {
        id: `posix:${provider}`,
        kind: 'posix',
        provider,
        executable,
        version: await tryVersion(executable, ['--version']),
        installMethod: guessInstallMethod(executable),
        available: true,
      },
    ]
  }
  return []
}

export function posixShells(shell = process.env.SHELL): string[] {
  return [...new Set([shell, 'zsh', 'bash'].filter((s): s is string => !!s))]
}

export function posixFallbackExecutables(
  provider: ProviderId,
  bin: string,
  home = homedir(),
  platform = process.platform,
  arch = process.arch,
): string[] {
  const candidates = [
    posix.join(home, '.local', 'bin', bin),
    posix.join(home, '.npm-global', 'bin', bin),
    posix.join(home, '.bun', 'bin', bin),
    posix.join(home, '.cargo', 'bin', bin),
    posix.join(home, '.npm', 'bin', bin),
    `/opt/homebrew/bin/${bin}`,
    `/usr/local/bin/${bin}`,
  ]

  if (provider === 'codex-cli') {
    const platformDir = codexPlatformDir(platform, arch)
    if (platformDir) {
      for (const root of extensionRoots(home)) {
        candidates.push(...openAiExtensionDirs(root).map((dir) => join(dir, 'bin', platformDir, bin)))
      }
    }
  }

  return [...new Set(candidates)]
}

export function codexPlatformDir(platform: string, arch: string): string | undefined {
  if (platform === 'win32') return arch === 'arm64' ? 'windows-aarch64' : 'windows-x86_64'
  if (platform === 'darwin') return arch === 'arm64' ? 'macos-aarch64' : 'macos-x64'
  if (platform === 'linux') return arch === 'arm64' ? 'linux-aarch64' : 'linux-x64'
  return undefined
}

/** GUI 프로세스 PATH에 잡히지 않는 Windows용 VS Code/Cursor 번들 Codex. */
export function windowsFallbackExecutables(
  provider: ProviderId,
  bin: string,
  home = homedir(),
  arch = process.arch,
  localAppData = process.env.LOCALAPPDATA,
): string[] {
  if (provider !== 'codex-cli') return []
  const platformDir = codexPlatformDir('win32', arch)
  if (!platformDir) return []

  const extensionBinaries = extensionRoots(home).flatMap((root) =>
    openAiExtensionDirs(root).map((dir) => join(dir, 'bin', platformDir, `${bin}.exe`)),
  )
  const desktopBinaries = codexDesktopAppBinDirs(localAppData).map((dir) => join(dir, `${bin}.exe`))

  return [...new Set([...extensionBinaries, ...desktopBinaries])]
}

function extensionRoots(home: string): string[] {
  return [
    join(home, '.vscode', 'extensions'),
    join(home, '.vscode-insiders', 'extensions'),
    join(home, '.cursor', 'extensions'),
    join(home, '.windsurf', 'extensions'),
  ]
}

function openAiExtensionDirs(root: string): string[] {
  try {
    return readdirSync(root)
      .filter((name) => name.startsWith('openai.chatgpt-'))
      .map((name) => join(root, name))
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
  } catch {
    return []
  }
}

function codexDesktopAppBinDirs(localAppData?: string): string[] {
  if (!localAppData) return []
  const root = join(localAppData, 'OpenAI', 'Codex', 'bin')
  try {
    return readdirSync(root)
      .map((name) => join(root, name))
      .filter((path) => statSync(path).isDirectory())
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
  } catch {
    return []
  }
}

const TARGETS: Array<{ provider: ProviderId; bin: string }> = [
  { provider: 'claude-cli', bin: 'claude' },
  { provider: 'codex-cli', bin: 'codex' },
  { provider: 'gemini-cli', bin: 'gemini' },
]

/**
 * WSL 배포판 안에서 Ollama 포트에 붙어지는지. 호스트에서 보이는 것과 다르다 —
 * 기본 NAT 모드에서는 Windows 에 띄운 Ollama 가 WSL 의 127.0.0.1 로 안 보인다.
 * curl 이 없는 배포판도 있어 bash 의 `/dev/tcp` 로 연결만 본다(고정 문자열, 셸 평가할 입력 없음).
 */
async function wslReachesOllama(distro: string): Promise<boolean> {
  try {
    await exec('wsl.exe', ['-d', distro, '-e', 'bash', '-c', `exec 3<>/dev/tcp/127.0.0.1/${OLLAMA_PORT}`], {
      timeout: 5_000,
      windowsHide: true,
    })
    return true
  } catch {
    return false
  }
}

export async function detectRunners(): Promise<DetectedRunner[]> {
  // Ollama 확인은 CLI 탐지와 겹쳐 돌린다. smoke 는 탐지가 끝나야 마커를 찍으므로 탐지를 늘리면 안 된다.
  const hostOllama = probeHost()
  const results = await Promise.all(
    TARGETS.flatMap(({ provider, bin }) => [
      detectWindows(provider, bin),
      detectWsl(provider, bin),
      detectPosix(provider, bin),
    ]),
  )
  const runners = results.flat()

  const distros = [...new Set(runners.flatMap((runner) => (runner.kind === 'wsl' && runner.distro ? [runner.distro] : [])))]
  const [host, ...wsl] = await Promise.all([hostOllama, ...distros.map(wslReachesOllama)])
  const wslReach = new Map(distros.map((distro, i) => [distro, wsl[i]]))

  return withOllamaRunners(runners, (runner) =>
    runner.kind === 'wsl' ? wslReach.get(runner.distro ?? '') === true : host,
  )
}

/** WSL 안에서 보이는 Windows 쪽 경로(`/mnt/c/…`) */
export function isWindowsInteropPath(path: string): boolean {
  return /^\/mnt\/[a-z]\//i.test(path)
}
