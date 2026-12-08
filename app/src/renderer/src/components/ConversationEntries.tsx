import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  FileCode2,
  Loader2,
  ShieldAlert,
  Sparkles,
  Users,
  X,
} from 'lucide-react'
import type { MemoryProposal } from '@shared/session'
import type { DelegationRun, SessionView } from '../lib/session-view'
import { COLLAPSED_ATTR, PREVIEW_LINES, REVEAL_EVENT, isLongInput, lineTotal } from '../lib/collapse'
import { entryDomId } from '../lib/scroll'
import { artifactTitle, lineCount } from './ArtifactPanel'
import Markdown from './Markdown'
import ToolEntry from './ToolEntry'

interface Props {
  selectedArtifact?: string
  view: SessionView
  /** 승인 카드가 떠 있는 보조 run. 위임 카드에서 어느 보조가 멈춰 있는지 보여준다. */
  waitingRunIds?: string[]
  onSelectArtifact: (id: string) => void
  onOpenMemory?: () => void
}

/** 세션의 충돌 경고와 사용자·도구·assistant 메시지를 순서대로 렌더링한다. */
export default function ConversationEntries({
  selectedArtifact,
  view,
  waitingRunIds = [],
  onSelectArtifact,
  onOpenMemory,
}: Props) {
  return (
    <>
      {view.conflicts.map((conflict) => (
        <div
          key={conflict.path}
          className="flex gap-2 rounded-lg border border-yellow/50 bg-yellow/10 p-3 text-[12px]"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-yellow" />
          <div>
            <div className="font-semibold text-text">동시 수정 감지</div>
            <div className="mt-0.5 text-subtext1">
              <span className="font-mono">{conflict.path}</span> 를 다른 세션(
              <span className="text-subtext0">{conflict.otherTitle}</span>)도 수정했습니다. 한쪽을
              중지하거나 결과를 확인하세요.
            </div>
          </div>
        </div>
      ))}

      {view.entries.map((entry) => {
        if (entry.kind === 'user') {
          return <UserMessage key={entry.id} id={entry.id} text={entry.text} />
        }
        if (entry.kind === 'tool') {
          return (
            <div id={entryDomId(entry.id)} key={entry.id} className="min-w-0">
              <ToolEntry entry={entry} />
            </div>
          )
        }
        if (entry.kind === 'delegation') {
          return (
            <div id={entryDomId(entry.id)} key={entry.id} className="min-w-0">
              <DelegationCard runs={entry.runs} waitingRunIds={waitingRunIds} />
            </div>
          )
        }
        if (entry.kind === 'memory-proposal') {
          return (
            <div id={entryDomId(entry.id)} key={entry.id} className="min-w-0">
              <MemoryProposalCard proposal={entry.proposal} onOpenMemory={onOpenMemory} />
            </div>
          )
        }
        if (entry.kind === 'notice') {
          if (entry.title === '자동 커밋·병합 완료') {
            return null
          }
          if (entry.title === '승인 요청 시간 초과') {
            return (
              <div id={entryDomId(entry.id)} key={entry.id} className="flex w-fit items-center gap-1.5 rounded-md bg-yellow/10 px-2 py-1 text-[12px] text-yellow">
                <AlertTriangle className="h-3 w-3 shrink-0 text-yellow" />
                <span>승인 요청 시간 초과</span>
              </div>
            )
          }
          return (
            <div id={entryDomId(entry.id)} key={entry.id} className="min-w-0">
              <NoticeCard level={entry.level} title={entry.title} text={entry.text} />
            </div>
          )
        }
        if (entry.isError) {
          return (
            <div
              id={entryDomId(entry.id)}
              key={entry.id}
              className="flex gap-2 rounded-lg border border-red/50 bg-red/5 p-3 text-[12px] text-red"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <div>
                <div className="font-semibold">API 오류</div>
                <div className="mt-0.5 whitespace-pre-wrap text-red/90">{view.statusReason}</div>
                <div className="mt-1.5 text-[11px] text-overlay1">
                  서버 측 일시 오류입니다. 잠시 후 같은 지시를 다시 보내면 됩니다.
                </div>
              </div>
            </div>
          )
        }
        return (
          <div id={entryDomId(entry.id)} key={entry.id} className="min-w-0 max-w-full px-0.5">
            {entry.segments.map((segment, index) => {
              if (segment.type === 'md') return <Markdown key={index}>{segment.text}</Markdown>
              const artifact = view.artifacts.find(({ id }) => id === segment.artifactId)
              if (!artifact) return null
              return (
                <button
                  key={index}
                  onClick={() => onSelectArtifact(artifact.id)}
                  className={`my-2 flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-[12px] ${
                    selectedArtifact === artifact.id
                      ? 'bg-sapphire/20'
                      : 'bg-surface0/60 hover:bg-surface0'
                  }`}
                >
                  <FileCode2 className="h-4 w-4 shrink-0 text-sapphire" />
                  <span className="flex-1 truncate text-subtext1">{artifactTitle(artifact)}</span>
                  <span className="shrink-0 font-mono text-[11px] text-overlay1">
                    {lineCount(artifact.content)}L
                  </span>
                </button>
              )
            })}
          </div>
        )
      })}
    </>
  )
}

/**
 * 사용자 입력. 50줄을 넘으면 앞부분만 보이게 접는다.
 * 글자는 DOM 에 그대로 두고 높이만 자른다 — 대화 찾기가 접힌 부분도 찾고, 찾으면 `REVEAL_EVENT` 로 편다.
 */
/**
 * 접힌 입력의 끝을 흐린다. 색을 덮는 그라데이션은 반투명 말풍선 배경과 색이 어긋나 띠처럼 보였다 —
 * 글자 자체를 투명하게 지우는 마스크라 배경과 상관없이 자연스럽다.
 */
const FADE = 'linear-gradient(to bottom, #000 calc(100% - 4.5rem), transparent)'
const COLLAPSED_STYLE = {
  maxHeight: `${PREVIEW_LINES * 1.25}rem`,
  maskImage: FADE,
  WebkitMaskImage: FADE,
} as const

function UserMessage({ id, text }: { id: string; text: string }) {
  const long = isLongInput(text)
  const [open, setOpen] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  const collapsed = long && !open

  useEffect(() => {
    const node = body.current
    if (!node || !collapsed) return
    const reveal = (): void => setOpen(true)
    node.addEventListener(REVEAL_EVENT, reveal)
    return () => node.removeEventListener(REVEAL_EVENT, reveal)
  }, [collapsed])

  return (
    <div id={entryDomId(id)} className="min-w-0 max-w-full scroll-mt-6 rounded-lg bg-surface0/50 px-3.5 py-2.5">
      <div className="mb-1 flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-overlay1">
        <span>나</span>
        {long && <span className="font-mono normal-case tracking-normal">{lineTotal(text)}줄</span>}
      </div>
      <div
        ref={body}
        {...(collapsed ? { [COLLAPSED_ATTR]: 'true' } : {})}
        style={collapsed ? COLLAPSED_STYLE : undefined}
        className={`min-w-0 max-w-full whitespace-pre-wrap break-words text-sm leading-5 text-text [overflow-wrap:anywhere] ${
          collapsed ? 'overflow-hidden' : ''
        }`}
      >
        {text}
      </div>
      {long && (
        <button
          type="button"
          onClick={() => setOpen((current) => !current)}
          className="mt-1.5 flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-overlay1 hover:bg-surface0 hover:text-text"
        >
          {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          {open ? '접기' : `펼치기 · ${lineTotal(text) - PREVIEW_LINES}줄 더`}
        </button>
      )}
    </div>
  )
}

/**
 * 알림. 본문이 길면 기본으로 접어 대화를 밀어내지 않게 한다 —
 * 제목만으로 무슨 일인지 알 수 있고, 자세한 내용은 필요할 때만 편다.
 */
function NoticeCard({
  level,
  title,
  text,
}: {
  level: 'info' | 'warning' | 'error'
  title: string
  text: string
}) {
  const long = text.length > 80 || text.includes('\n')
  const [open, setOpen] = useState(false)
  const tone =
    level === 'error'
      ? 'border-red/50 bg-red/5 text-red'
      : level === 'warning'
        ? 'border-yellow/50 bg-yellow/10 text-yellow'
        : 'border-sapphire/40 bg-sapphire/10 text-sapphire'

  return (
    <div className={`rounded-lg border p-3 text-[12px] ${tone}`}>
      <button
        type="button"
        onClick={() => long && setOpen((current) => !current)}
        className={`flex w-full items-center gap-2 text-left ${long ? '' : 'cursor-default'}`}
      >
        <AlertTriangle className="h-4 w-4 shrink-0" />
        <span className="min-w-0 flex-1 font-semibold text-text">{title}</span>
        {long &&
          (open ? (
            <ChevronUp className="h-3.5 w-3.5 shrink-0 opacity-70" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
          ))}
      </button>
      {(!long || open) && (
        <div className="mt-1 whitespace-pre-wrap pl-6 text-subtext1">{text}</div>
      )}
    </div>
  )
}

/**
 * 위임 카드. 보조 run 의 대화 전체는 싣지 않고 상태·비용과 반환 요약만 접어서 보여준다.
 * 보조 메시지를 그대로 흘리면 Lead 가 말한 것처럼 보인다.
 */
function DelegationCard({ runs, waitingRunIds }: { runs: DelegationRun[]; waitingRunIds: string[] }) {
  const [openRunId, setOpenRunId] = useState<string>()
  const isWaiting = (run: DelegationRun): boolean => run.ok === undefined && waitingRunIds.includes(run.runId)
  const running = runs.filter((run) => run.ok === undefined).length
  const waiting = runs.filter(isWaiting).length
  const failed = runs.filter((run) => run.ok === false).length
  const cost = runs.reduce((sum, run) => sum + (run.costUsd ?? 0), 0)

  return (
    <div className="rounded-lg border border-mauve/35 bg-mauve/5 p-3 text-[12px]">
      <div className="mb-2 flex items-center gap-1.5">
        <Users className="h-3.5 w-3.5 shrink-0 text-mauve" />
        <span className="font-semibold text-text">보조 Agent {runs.length}</span>
        <span className="text-overlay1">
          {running > 0 ? `${running}개 실행 중` : failed > 0 ? `${failed}개 실패` : '완료'}
        </span>
        {waiting > 0 && <span className="text-peach">· {waiting}개 승인 대기</span>}
        {cost > 0 && <span className="ml-auto font-mono text-[11px] text-overlay1">${cost.toFixed(4)}</span>}
      </div>
      <div className="space-y-1">
        {runs.map((run) => {
          const open = openRunId === run.runId
          return (
            <div key={run.runId} className="rounded-md bg-base/50">
              <button
                type="button"
                onClick={() => setOpenRunId(open ? undefined : run.runId)}
                className="flex w-full items-start gap-2 px-2.5 py-2 text-left hover:bg-surface0/50"
              >
                {isWaiting(run) ? (
                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-peach" />
                ) : run.ok === undefined ? (
                  <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-mauve" />
                ) : run.ok ? (
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-green" />
                ) : (
                  <X className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-text">{run.task}</span>
                  <span className="block truncate text-[11px] text-overlay1">
                    {run.model ? `${run.model} · ` : ''}{run.agentName || 'Agent 없음'} · {isWaiting(run) ? '승인 대기 — 아래 승인 카드에서 결정' : run.status}
                  </span>
                </span>
              </button>
              {open && (
                <div className="whitespace-pre-wrap px-2.5 pb-2.5 text-[12px] leading-relaxed text-subtext1">
                  {run.summary || '아직 반환된 내용이 없습니다.'}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function MemoryProposalCard({
  proposal,
  onOpenMemory,
}: {
  proposal: MemoryProposal
  onOpenMemory?: () => void
}) {
  const [state, setState] = useState<'checking' | 'pending' | 'approved' | 'rejected' | 'error'>(
    'checking',
  )

  useEffect(() => {
    void window.api.memoryProposals().then((items) =>
      setState(items.some(({ id }) => id === proposal.id) ? 'pending' : 'approved'),
    )
  }, [proposal.id])

  async function decide(approve: boolean): Promise<void> {
    setState('checking')
    if (approve) {
      const ok = await window.api.approveMemoryProposal(proposal.id)
      setState(ok ? 'approved' : 'error')
    } else {
      await window.api.rejectMemoryProposal(proposal.id)
      setState('rejected')
    }
  }

  if (state === 'approved' || state === 'rejected') return null

  return (
    <div className="rounded-lg border border-mauve/40 bg-mauve/10 p-3 text-[12px]">
      <div className="flex items-start gap-2">
        <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-mauve" />
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-text">Memory에 추가할까요?</div>
          <div className="mt-0.5 text-subtext0">{proposal.reason}</div>
          {/* 상한이 없으면 긴 제안이 대화를 밀어내고 승인 버튼이 화면 밖으로 나간다. */}
          <div className="mt-2 max-h-[min(18rem,45vh)] overflow-auto overscroll-contain whitespace-pre-wrap break-words rounded-md bg-base px-2.5 py-2 font-mono text-[12px] leading-relaxed text-subtext1">
            {proposal.content}
          </div>
          <div className="mt-1.5 text-[10px] text-overlay1">
            {proposal.scope === 'project' ? 'Project Memory' : 'Agent Memory'} · 승인 전에는 정본 파일을 변경하지 않습니다.
          </div>
          {state === 'error' && (
            <div className="mt-1.5 text-[11px] text-red">적용하지 못했습니다. Memory 화면에서 정본과 파일 권한을 확인하세요.</div>
          )}
        </div>
      </div>
      <div className="mt-2 flex justify-end gap-1.5">
        <button
          type="button"
          onClick={onOpenMemory}
          className="rounded-md px-2.5 py-1.5 text-[11px] text-subtext1 hover:bg-surface0 hover:text-text"
        >
          Memory에서 검토
        </button>
        <button
          type="button"
          disabled={state === 'checking'}
          onClick={() => void decide(false)}
          className="flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] text-overlay1 hover:bg-red/10 hover:text-red disabled:opacity-40"
        >
          <X className="h-3.5 w-3.5" /> 거절
        </button>
        <button
          type="button"
          disabled={state === 'checking'}
          onClick={() => void decide(true)}
          className="flex items-center gap-1 rounded-md bg-green/15 px-2.5 py-1.5 text-[11px] font-medium text-green hover:bg-green/25 disabled:opacity-40"
        >
          {state === 'checking' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          승인해 추가
        </button>
      </div>
    </div>
  )
}

