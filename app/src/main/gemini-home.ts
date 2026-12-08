import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * 앱 전용 Gemini 홈(`GEMINI_CLI_HOME`). 승인 훅을 걸기 위해 둔다.
 *
 * Gemini 는 승인 훅을 실행 인자로 받지 않는다. 설정 파일에만 쓸 수 있는데,
 * - 세션별 시스템 설정(`GEMINI_CLI_SYSTEM_SETTINGS_PATH`)은 경로의 **모든 상위 폴더**가 사용자 쓰기 불가여야 받아 준다
 *   (사용자 프로필 아래는 전부 «insecure» 로 건너뜀 — 실측). 관리자 권한 없이는 못 쓴다.
 * - 사용자 `~/.gemini/settings.json` 을 고치면 앱 밖에서 쓰는 Gemini 에도 훅이 붙는다.
 * 그래서 홈 자체를 앱 데이터 폴더로 돌리고, 띄울 때마다 사용자 설정·인증 파일을 복사해 그 위에 훅만 얹는다.
 * 사용자 원본은 건드리지 않는다. 대화 기록(이어가기용)도 이 홈에 쌓여 앱 세션끼리는 그대로 이어진다.
 */

/** 앱 승인 카드를 거칠 Gemini 도구(Claude 의 Bash·Write·Edit·WebFetch·WebSearch 에 해당) */
export const GEMINI_GATED_TOOLS = 'run_shell_command|write_file|replace|web_fetch|google_web_search'

/** 홈을 옮겨도 로그인이 유지되도록 함께 복사하는 인증 파일. API 키는 OS 자격 증명 저장소에 있어 복사할 필요가 없다. */
const AUTH_FILES = ['google_accounts.json', 'oauth_creds.json', 'gemini-credentials.json', 'installation_id']

/** 사용자 설정 위에 앱 승인 훅을 얹는다. 사용자가 건 다른 훅(같은 BeforeTool 포함)은 그대로 둔다. */
export function withApprovalHook(userSettings: Record<string, unknown>, hookCommand: string): Record<string, unknown> {
  const hooks = { ...((userSettings.hooks as Record<string, unknown> | undefined) ?? {}) }
  const before = Array.isArray(hooks.BeforeTool) ? (hooks.BeforeTool as unknown[]) : []
  hooks.BeforeTool = [
    ...before,
    // 사용자 응답을 오래 기다린다. 스크립트도 280초 뒤 스스로 «보류» 로 답한다.
    { matcher: GEMINI_GATED_TOOLS, hooks: [{ type: 'command', command: hookCommand, timeout: 300_000 }] },
  ]
  return { ...userSettings, hooks }
}

export function prepareGeminiHome(appHome: string, userHome: string, hookCommand: string): void {
  const target = join(appHome, '.gemini')
  const source = join(userHome, '.gemini')
  mkdirSync(target, { recursive: true })

  let settings: Record<string, unknown> = {}
  try {
    settings = JSON.parse(readFileSync(join(source, 'settings.json'), 'utf8')) as Record<string, unknown>
  } catch {
    // 사용자 설정이 없으면 훅만 든 설정으로 띄운다
  }
  // 여러 세션이 동시에 띄워도 반쯤 쓴 파일을 읽지 않게 임시 파일 → 이동
  const file = join(target, 'settings.json')
  writeFileSync(`${file}.tmp`, JSON.stringify(withApprovalHook(settings, hookCommand), null, 2), 'utf8')
  renameSync(`${file}.tmp`, file)

  for (const name of AUTH_FILES) {
    const from = join(source, name)
    if (existsSync(from)) copyFileSync(from, join(target, name))
  }
}
