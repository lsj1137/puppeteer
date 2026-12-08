import type { DetectedRunner, ProviderId } from '@shared/session'

/**
 * 보조 Agent 를 Lead 와 다른 모델(Claude·Codex·Gemini)에 맡기는 «교차 위임».
 *
 * 프로젝트마다 켠다(기본 꺼짐). 켠 프로젝트에서만 위임 지침에 다른 모델을 알리고, 실행 때도 다시 확인한다.
 */
export const CROSS_PROVIDER_SETTING = 'cross_provider_projects'

/** 교차 위임에 쓸 수 있는 실행 환경 */
export const CROSS_PROVIDERS: ProviderId[] = ['claude-cli', 'codex-cli', 'gemini-cli']

const key = (path: string): string => path.replace(/[\\/]+$/, '').replace(/\//g, '\\').toLowerCase()

export function parseCrossProjects(raw: string | undefined): string[] {
  try {
    const value = JSON.parse(raw ?? '[]') as unknown
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

export function isCrossAllowed(projects: string[], projectPath: string): boolean {
  const target = key(projectPath)
  return projects.some((project) => key(project) === target)
}

/**
 * 다른 모델의 실행 환경을 고른다. Lead 와 같은 곳(같은 WSL 배포판·Windows)에서 도는 것을 먼저 고른다 —
 * 작업 폴더 경로를 그대로 넘길 수 있다. Ollama 로 돌리는 러너는 빼다(교차 검토 목적과 다르다).
 */
export function pickCrossRunner(
  runners: DetectedRunner[],
  provider: ProviderId,
  lead: DetectedRunner,
): DetectedRunner | undefined {
  const candidates = runners.filter(
    (runner) => runner.available && runner.provider === provider && runner.backend !== 'ollama',
  )
  const place = (runner: DetectedRunner): string => runner.id.slice(0, runner.id.lastIndexOf(':'))
  const leadPlace = place({ ...lead, id: lead.id.replace(/:ollama$/, '') })
  return candidates.find((runner) => place(runner) === leadPlace) ?? candidates[0]
}
