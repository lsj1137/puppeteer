import type { DetectedRunner, ProviderId } from '@shared/session'

/**
 * 보조 Agent 를 Lead 와 다른 모델(Claude·Codex·Gemini)에 맡기는 «교차 위임».
 *
 * 실행 환경이 있는 다른 모델은 늘 쓸 수 있다. 지침이 «사용자가 요청할 때만» 쓰게 한다(`delegate.ts`).
 */

/** 교차 위임에 쓸 수 있는 실행 환경 */
export const CROSS_PROVIDERS: ProviderId[] = ['claude-cli', 'codex-cli', 'gemini-cli']

/**
 * 다른 모델의 실행 환경을 고른다. Lead 와 같은 곳(같은 WSL 배포판·Windows)에서 도는 것을 먼저 고른다 —
 * 작업 폴더 경로를 그대로 넘길 수 있다. Ollama 로 돌리는 러너는 뺀다(교차 검토 목적과 다르다).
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
