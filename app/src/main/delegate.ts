/**
 * 멀티 Agent 위임 신호.
 *
 * Lead 가 구조화 블록으로 "이 일을 보조에게 맡기겠다"를 알리면 앱이 그 블록을 걷어내고
 * 보조 run 을 직접 실행한 뒤, 결과를 다음 턴 프롬프트로 Lead 에 돌려준다.
 * Claude 전용 하위 Agent 기능에 기대지 않으므로 Codex 에서도 같은 방식으로 동작한다.
 * 신호 규약은 `memory-proposal` 과 같은 모양이다.
 */

import type { ProviderId } from '@shared/session'

/** 위임 블록의 provider 이름 → 실행 환경. 모델이 쓰기 쉬운 짧은 이름을 받는다. */
const PROVIDER_ALIASES: Record<string, ProviderId> = {
  claude: 'claude-cli',
  'claude-cli': 'claude-cli',
  codex: 'codex-cli',
  gpt: 'codex-cli',
  'codex-cli': 'codex-cli',
  gemini: 'gemini-cli',
  'gemini-cli': 'gemini-cli',
}

/** 지침에 적는 이름 */
const PROVIDER_LABEL: Partial<Record<ProviderId, string>> = {
  'claude-cli': 'claude',
  'codex-cli': 'codex',
  'gemini-cli': 'gemini',
}

export function parseProvider(value: unknown): ProviderId | undefined {
  return typeof value === 'string' ? PROVIDER_ALIASES[value.trim().toLowerCase()] : undefined
}

/** 한 턴에 띄울 수 있는 보조 run 수. 넘으면 자르되 몇 건을 버렸는지 알린다. */
export const MAX_SUB_RUNS = 3

/**
 * 보조 run 하나가 물고 있을 수 있는 최대 시간.
 * 넘기면 프로세스를 끊고 실패로 돌린다 — Lead 가 영원히 기다리면 대화가 멈춘 것처럼 보인다.
 */
export const SUB_RUN_TIMEOUT_MS = 10 * 60 * 1000

/**
 * 위임 지침. **쓸 수 있는 Puppeteer 에이전트 이름을 그대로 적어 준다.**
 *
 * 예전에는 «사용할 수 있는 Agent 이름일 때만» 이라고만 했다. 그런데 모델의 시스템 프롬프트에는
 * CLI 에 내장된 서브에이전트 목록(Explore·general-purpose·Plan 등)이 따로 있어서, 모델이 그 이름을
 * 적었고 보조 3개가 «찾지 못했습니다» 로 모두 실패했다(2026-11). 목록을 주고 내장 이름은 막는다.
 */
export function delegateInstruction(agentNames: string[], otherProviders: ProviderId[] = []): string {
  const others = otherProviders.map((provider) => PROVIDER_LABEL[provider]).filter(Boolean)
  // 실행 환경이 있는 다른 모델만 알린다. 쓸지는 사용자가 정한다 — 모델이 스스로 고르지 않게 «요청 시에만» 으로 묶는다.
  const providerRule = others.length
    ? `\n- provider에 ${others.join(', ')} 를 적으면 그 모델이 보조를 맡습니다. **사용자가 다른 모델을 쓰라고 하거나 교차 검토를 요청했을 때만** 적으세요. 평소에는 생략합니다(지금과 같은 모델).`
    : ''
  const agentRule = agentNames.length
    ? `- agent에는 다음 Puppeteer 에이전트 이름만 쓸 수 있습니다: ${agentNames.join(', ')}. 마땅한 것이 없으면 생략하세요.`
    : '- 지금 쓸 수 있는 Puppeteer 에이전트가 없습니다. agent는 생략하세요.'
  return `조사·확인처럼 병렬로 나눌 수 있는 일이 있으면 직접 하지 말고 보조 Agent에게 위임할 수 있습니다. 위임하려면 응답 끝에 아래 블록을 추가하세요.
\`\`\`delegate
{"runs":[{"agent":"에이전트 이름 또는 생략",${others.length ? '"provider":"모델 또는 생략",' : ''}"task":"보조가 할 일을 자세히"}]}
\`\`\`
- 블록은 사용자에게 보이지 않습니다. 위임할 때는 무엇을 맡겼는지 응답 본문에도 한 줄로 적으세요.
- 보조는 읽기 전용입니다. 파일 수정·명령 실행이 필요한 일은 위임하지 말고 직접 하세요.
- 한 번에 ${MAX_SUB_RUNS}개까지 위임할 수 있고 서로 동시에 실행됩니다. 서로의 결과에 의존하지 않도록 나누세요. 결과는 다음 턴에 전달되며, 그때 최종 답변을 하세요.
${agentRule}${providerRule}
- CLI 에 내장된 서브에이전트 이름(Explore, general-purpose, Plan 등)은 여기서 쓸 수 없습니다.
- 스스로 답할 수 있는 일은 위임하지 마세요.`
}

/** 에이전트 목록 없이 쓰는 기본 지침(테스트·호환용) */
export const DELEGATE_INSTRUCTION = delegateInstruction([])

export interface ParsedDelegate {
  /** 적용할 Puppeteer Agent 이름. 없으면 역할 정본 없이 도는 보조 run 이다. */
  agent?: string
  /** 다른 모델에 맡길 때. 없으면 Lead 와 같은 실행 환경이다. */
  provider?: ProviderId
  task: string
}

export interface DelegateOutcome {
  agent?: string
  provider?: ProviderId
  task: string
  ok: boolean
  summary: string
}

const BLOCK = /```delegate\s*\n([\s\S]*?)```/gi

/** 구조화 블록을 걷어내고 유효한 위임만 반환한다. 잘못된 신호는 일반 텍스트로 남긴다. */
export function extractDelegates(text: string): { text: string; delegates: ParsedDelegate[] } {
  const delegates: ParsedDelegate[] = []
  const cleaned = text.replace(BLOCK, (whole, body: string) => {
    try {
      const value = JSON.parse(body.trim()) as Record<string, unknown>
      if (!Array.isArray(value.runs)) return whole

      const parsed: ParsedDelegate[] = []
      for (const item of value.runs) {
        const run = item as Record<string, unknown>
        if (typeof run?.task !== 'string' || !run.task.trim()) continue
        const agent = typeof run.agent === 'string' && run.agent.trim() ? run.agent.trim() : undefined
        const provider = parseProvider(run.provider)
        parsed.push({ agent, task: run.task.trim(), ...(provider ? { provider } : {}) })
      }
      // 하나도 못 건졌으면 신호로 보지 않고 원문을 남긴다.
      if (parsed.length === 0) return whole
      delegates.push(...parsed)
      return ''
    } catch {
      return whole
    }
  })
  return { text: cleaned.trimEnd(), delegates }
}

/** 보조 결과를 Lead 에게 돌려줄 다음 턴 프롬프트. 사용자 지시로 기록하지 않는다. */
export function buildDelegateResultPrompt(outcomes: DelegateOutcome[]): string {
  const blocks = outcomes.map((outcome, index) => {
    const tags = [outcome.agent, outcome.provider ? PROVIDER_LABEL[outcome.provider] : undefined].filter(Boolean)
    const who = tags.length ? `보조 ${index + 1} (${tags.join(' · ')})` : `보조 ${index + 1}`
    const head = outcome.ok ? `${who} 완료` : `${who} 실패`
    return `## ${head}\n맡긴 일: ${outcome.task}\n\n${outcome.summary.trim() || '(반환된 내용 없음)'}`
  })

  return [
    '위임한 보조 Agent의 결과입니다. 이 메시지는 앱이 전달한 것이며 사용자가 쓴 것이 아닙니다.',
    ...blocks,
    '이 결과를 반영해 사용자에게 최종 답변을 하세요. 확인되지 않은 내용은 확인되지 않았다고 밝히고, 실패한 보조가 있으면 그 사실도 알리세요.',
  ].join('\n\n')
}

/**
 * Lead 턴이 끝났을 때 세션을 실행 중으로 붙잡아 둘지.
 *
 * 위임이 남아 있으면 대화가 끝난 게 아니다. 세션을 종료 처리하면 완료 알림이 뜨고,
 * 그 사이 들어온 새 지시가 «다음 지시 예약» 이 아니라 곧바로 새 턴으로 나가 보조 결과와 엉킨다.
 */
export function shouldHoldForDelegation(
  status: string,
  isLead: boolean,
  hasPending: boolean,
): boolean {
  return status === 'completed' && isLead && hasPending
}

/**
 * 대기 중인 위임을 버려야 하는지.
 * Lead 가 실패·중지로 끝났으면 그 턴의 위임은 의미가 없다 — 남겨두면 다음 턴에 되살아난다.
 */
export function shouldDropPendingDelegations(status: string, isLead: boolean): boolean {
  return isLead && status !== 'completed'
}
