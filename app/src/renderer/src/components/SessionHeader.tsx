import { useEffect, useState, type RefObject } from 'react'
import {
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Flag,
  GitBranch,
  GitCommitHorizontal,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  MessageSquarePlus,
  Monitor,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
  WandSparkles,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react'
import type {
  AgentDef,
  ApprovalMode,
  ApprovalRequest,
  CliUpdatePlan,
  CliUpdateResult,
  DetectedRunner,
  ModelChoices,
  RunningSession,
  StoredSession,
} from '@shared/session'
import { runnerEnvironmentLabel } from '@shared/runner'
import { AUTO_AGENT } from '../lib/session-launch'
import { peekLayout } from '../lib/tab-peek'

const PROVIDER_LABEL: Record<string, string> = {
  'claude-cli': 'Claude',
  'codex-cli': 'Codex',
  'gemini-cli': 'Gemini',
  'claude-agent-sdk': 'Claude (SDK)',
}

const runnerLabel = (runner: DetectedRunner): string =>
  runnerEnvironmentLabel(runner) + (runner.version ? ` · ${runner.version}` : '')

const providerBadgeClass = (provider: string): string =>
  provider === 'codex-cli'
    ? 'bg-green/15 text-green'
    : provider === 'gemini-cli'
      ? 'bg-sapphire/15 text-sapphire'
      : 'bg-mauve/15 text-mauve'

const RunnerIcon = ({ runner, className }: { runner: DetectedRunner; className?: string }) =>
  runner.kind === 'wsl' ? <Terminal className={className} /> : <Monitor className={className} />

interface SessionHeaderProps {
  /** 그리드 칸 — 가로·세로 배치에서 차지하는 열·행이 다르다 */
  area: string
  tabBarRef: RefObject<HTMLDivElement | null>
  activeSessionId?: string
  visibleTabs: StoredSession[]
  overflowTabs: StoredSession[]
  allSessions: StoredSession[]
  hiddenSessions: StoredSession[]
  running: RunningSession[]
  approvals: ApprovalRequest[]
  tabMenuOpen: boolean
  onToggleTabMenu: () => void
  onCloseTabMenu: () => void
  onNewSession: () => void
  onOpenSession: (sessionId: string) => void
  onRenameSession: (sessionId: string, title: string) => void | Promise<void>
  onReorderSessions: (ids: string[]) => void | Promise<void>
  onHideSession: (session: StoredSession) => void | Promise<void>
  onRestoreSession: (session: StoredSession) => void | Promise<void>
  onDeleteSession: (session: StoredSession) => void
  selectedSession?: StoredSession
  onOpenWorktree: (sessionId: string) => void
  onCheckpoint: (sessionId: string) => void
}
const PROVIDER_ORDER = ['claude-cli', 'codex-cli', 'gemini-cli', 'claude-agent-sdk']

/** 세션 도구 모음에서 한 번에 하나만 열리는 오버레이 */
type ComposerPanel = 'runner' | 'agent' | 'approval' | 'model' | 'commit'

/** 모델 패널 안의 CLI 업데이트 진행. 실행 전에 무엇을 돌릴지 보여주고 확인을 받는다. */
type CliUpdateView =
  | { phase: 'confirm'; plan: CliUpdatePlan }
  | { phase: 'running' }
  | { phase: 'done'; result: CliUpdateResult; from?: string }

/** 프로젝트 화면 상단의 세션 탭과 세션별 실행 설정. */
export default function SessionHeader({
  area,
  tabBarRef,
  activeSessionId,
  visibleTabs,
  overflowTabs,
  allSessions,
  hiddenSessions,
  running,
  approvals,
  tabMenuOpen,
  onToggleTabMenu,
  onCloseTabMenu,
  onNewSession,
  onOpenSession,
  onRenameSession,
  onReorderSessions,
  onHideSession,
  onRestoreSession,
  onDeleteSession,
  selectedSession,
  onOpenWorktree,
  onCheckpoint,
}: SessionHeaderProps) {
  const worktree = selectedSession?.worktree
  const worktreeCleaned = Boolean(selectedSession?.worktreeCleaned && !worktree)
  const [editingSessionId, setEditingSessionId] = useState<string>()
  const [sessionTitleDraft, setSessionTitleDraft] = useState('')
  const [draggingSessionId, setDraggingSessionId] = useState<string>()
  const [dropSessionId, setDropSessionId] = useState<string>()
  /** 마우스를 올린 동안의 탭별 폭. 없으면 평소 배치(flex) */
  const [peek, setPeek] = useState<Record<string, number>>()
  const tabIds = visibleTabs.map(({ id }) => id).join('\n')
  // 탭이 늘거나 줄면 계산해 둔 폭이 어긋난다
  useEffect(() => setPeek(undefined), [tabIds])

  /** 마우스를 올린 탭을 펼친다. 커서 밑의 탭이 커서에서 벗어나지 않게 배치한다(`peekLayout`). */
  function openPeek(id: string): void {
    const bar = tabBarRef.current
    if (!bar) return
    const tabs = [...bar.querySelectorAll<HTMLElement>('[data-tab]')]
    const index = tabs.findIndex((tab) => tab.dataset.tab === id)
    if (index < 0) return
    const widths = tabs.map((tab) => peek?.[tab.dataset.tab ?? ''] ?? tab.getBoundingClientRect().width)
    const last = tabs[tabs.length - 1].getBoundingClientRect()
    const free = Math.max(0, bar.getBoundingClientRect().right - last.right - 2)
    const next = peekLayout({
      widths,
      mins: tabs.map((tab) => parseFloat(getComputedStyle(tab).minWidth) || 0),
      max: TAB_MAX,
      budget: widths.reduce((total, width) => total + width, 0) + free,
      index,
      need: tabWidthToFit(tabs[index]) ?? 0,
    })
    if (next.every((width, i) => Math.abs(width - widths[i]) < 0.5)) return
    setPeek(Object.fromEntries(tabs.map((tab, i) => [tab.dataset.tab ?? '', next[i]])))
  }

  const beginRename = (session: StoredSession): void => {
    setEditingSessionId(session.id)
    setSessionTitleDraft(session.title || '새 세션')
  }
  const finishRename = (session: StoredSession): void => {
    const title = sessionTitleDraft.trim()
    setEditingSessionId(undefined)
    if (title && title !== session.title) void onRenameSession(session.id, title)
  }

  return (
    <div className={`${area} z-20 flex min-w-0 items-end bg-mantle pl-2 pr-2 pt-1`}>
      {/*
        탭이 넘쳐도 **여기서 잘라낸다**. 넘침을 허용하면 오른쪽 버튼 묶음(체크포인트·
        Worktree)이 화면 밖으로 밀려 사라진다 — `shrink-0` 는 «줄이지 않는다» 일 뿐
        «밀리지 않는다» 가 아니다.
      */}
      <div
        ref={tabBarRef}
        onMouseLeave={() => setPeek(undefined)}
        className="flex min-w-0 flex-1 items-end gap-0.5 overflow-hidden"
      >
        <button
          onClick={onNewSession}
          title="새 세션"
          className={`flex shrink-0 items-center gap-1 rounded-t-lg px-2.5 py-1.5 text-[13px] ${
            activeSessionId === undefined ? 'bg-base text-text' : 'text-subtext0 hover:bg-surface0/60'
          }`}
        >
          <MessageSquarePlus className="h-4 w-4" />
        </button>

        {/* 탭이 많아 제목이 잘리면, 마우스를 올린 탭이 제목이 다 보일 만큼 펼쳐지고 나머지가 좁아진다. */}
        {visibleTabs.map((session) => {
          const active = session.id === activeSessionId
          const live = running.some((item) => item.id === session.id)
          const waiting = approvals.some((approval) => approval.sessionId === session.id)
          return (
            <div
              key={session.id}
              draggable={editingSessionId !== session.id}
              onDragStart={(event) => {
                setDraggingSessionId(session.id)
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('text/plain', session.id)
              }}
              onDragOver={(event) => {
                if (!draggingSessionId || draggingSessionId === session.id) return
                event.preventDefault()
                setDropSessionId(session.id)
              }}
              onDrop={(event) => {
                event.preventDefault()
                const source = draggingSessionId ?? event.dataTransfer.getData('text/plain')
                const ids = allSessions.map(({ id }) => id)
                const from = ids.indexOf(source)
                const to = ids.indexOf(session.id)
                if (from >= 0 && to >= 0 && from !== to) {
                  const [moved] = ids.splice(from, 1)
                  if (moved) ids.splice(to, 0, moved)
                  void onReorderSessions(ids)
                }
                setDraggingSessionId(undefined)
                setDropSessionId(undefined)
              }}
              onDragEnd={() => {
                setDraggingSessionId(undefined)
                setDropSessionId(undefined)
              }}
              data-tab={session.id}
              // 버튼이 group-hover 로 나타난 뒤에 재야 그 폭까지 셈에 든다. 접기는 탭 막대를 벗어날 때 한다.
              onMouseEnter={() => requestAnimationFrame(() => openPeek(session.id))}
              style={peek?.[session.id] !== undefined ? { flex: `0 0 ${peek[session.id]}px`, maxWidth: peek[session.id] } : undefined}
              onClick={() => onOpenSession(session.id)}
              onDoubleClick={(event) => {
                event.stopPropagation()
                beginRename(session)
              }}
              title={session.title ?? ''}
              className={`group flex max-w-[220px] flex-1 cursor-pointer items-center gap-1.5 overflow-hidden rounded-t-lg py-1.5 pl-3 pr-1.5 text-[13px] transition-[flex-basis,flex-grow,max-width] duration-150 ease-out ${
                // 선택된 탭은 버튼 3개를 늘 보여 준다. 다른 탭처럼 줄어들면 버튼이 탭 밖으로 튀어나왔다.
                active ? 'min-w-[8.5rem]' : 'min-w-9'
              } ${
                dropSessionId === session.id ? 'ring-1 ring-inset ring-sapphire/70' : ''
              } ${draggingSessionId === session.id ? 'opacity-50' : ''} ${
                active ? 'bg-base text-text' : 'text-subtext0 hover:bg-surface0/60'
              }`}
            >
              {live ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-green" />
              ) : waiting ? (
                <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-peach" />
              ) : (
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusColor(session)}`} />
              )}
              {editingSessionId === session.id ? (
                <input
                  autoFocus
                  value={sessionTitleDraft}
                  onClick={(event) => event.stopPropagation()}
                  onChange={(event) => setSessionTitleDraft(event.target.value)}
                  onBlur={() => finishRename(session)}
                  onKeyDown={(event) => {
                    event.stopPropagation()
                    if (event.key === 'Enter') finishRename(session)
                    if (event.key === 'Escape') setEditingSessionId(undefined)
                  }}
                  className="min-w-0 flex-1 rounded bg-crust/70 px-1.5 py-0.5 text-[12px] text-text outline-none ring-1 ring-sapphire/60"
                />
              ) : (
                <span data-tab-title className="flex-1 truncate">{session.title || '새 세션'}</span>
              )}
              {editingSessionId !== session.id && (
                <button
                  onClick={(event) => {
                    event.stopPropagation()
                    beginRename(session)
                  }}
                  title="세션 이름 변경"
                  className={`rounded p-0.5 text-overlay1 hover:bg-surface0 hover:text-text ${
                    active ? '' : 'hidden group-hover:block'
                  }`}
                >
                  <Pencil className="h-3 w-3" />
                </button>
              )}
              {!live && !waiting && (
                <button
                  onClick={(event) => {
                    event.stopPropagation()
                    void onHideSession(session)
                  }}
                  title="세션 숨기기"
                  className={`rounded p-0.5 text-overlay1 hover:bg-surface0 hover:text-subtext1 ${
                    active ? '' : 'hidden group-hover:block'
                  }`}
                >
                  <EyeOff className="h-3 w-3" />
                </button>
              )}
              <button
                onClick={(event) => {
                  event.stopPropagation()
                  onDeleteSession(session)
                }}
                title="세션 삭제"
                className={`rounded p-0.5 text-overlay1 hover:bg-red/20 hover:text-red ${
                  active ? '' : 'hidden group-hover:block'
                }`}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )
        })}

      </div>

      {/*
        넘침 버튼은 탭 목록 **밖**에 둔다. 안에 두면 두 가지가 깨진다.
        ① 탭과 함께 잘려 나가 «다른 세션» 으로 갈 길이 사라진다
        ② 목록을 열면 잘리는 영역에 갇혀 반쯤만 보인다
      */}
      {(overflowTabs.length > 0 || hiddenSessions.length > 0) && (
        <div className="relative shrink-0">
            <button
              onClick={onToggleTabMenu}
              title={`다른 세션 ${overflowTabs.length + hiddenSessions.length}개`}
              className="flex items-center gap-1 rounded-t-lg px-2 py-1.5 text-[12px] text-subtext0 hover:bg-surface0/60 hover:text-text"
            >
              <ChevronDown className="h-3.5 w-3.5" />
              {overflowTabs.length + hiddenSessions.length}
            </button>
            {tabMenuOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={onCloseTabMenu} />
                {/*
                  버튼이 오른쪽 끝에 붙으므로 **왼쪽으로 펼친다**. `left-0` 이면 목록이
                  창 밖으로 나가 잘린다. 폭·높이도 창 크기를 넘지 않게 묶는다.
                */}
                <div className="absolute right-0 top-full z-40 mt-1 max-h-[min(20rem,60vh)] w-[min(18rem,calc(100vw-2rem))] overflow-auto rounded-lg border border-surface1 bg-mantle py-1 shadow-lg">
                  {overflowTabs.map((session) => (
                    <button
                      key={session.id}
                      onClick={() => {
                        onCloseTabMenu()
                        onOpenSession(session.id)
                      }}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] text-subtext1 hover:bg-surface0 hover:text-text"
                    >
                      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusColor(session)}`} />
                      <span className="truncate">{session.title || '새 세션'}</span>
                    </button>
                  ))}
                  {/* 구분은 여백과 라벨로 한다 — 가로 선을 두지 않는다(기술스택 §13) */}
                  {hiddenSessions.length > 0 && (
                    <div className="mt-2">
                      <div className="px-3 py-1 text-[10px] font-medium uppercase tracking-wider text-overlay1">
                        숨긴 세션
                      </div>
                      {hiddenSessions.map((session) => (
                        <button
                          key={session.id}
                          onClick={() => void onRestoreSession(session)}
                          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] text-subtext0 hover:bg-surface0 hover:text-text"
                        >
                          <Eye className="h-3.5 w-3.5 shrink-0" />
                          <span className="flex-1 truncate">{session.title || '새 세션'}</span>
                          <span className="text-[10px] text-overlay1">복원</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
        </div>
      )}

      <div className="mb-1 flex shrink-0 items-center gap-1.5 pl-2">
        {worktree && selectedSession && (
          <button
            onClick={() => onOpenWorktree(selectedSession.id)}
            title={`격리 실행 중\n브랜치 ${worktree.branch}\n${worktree.path}`}
            className="flex min-w-0 max-w-[220px] items-center gap-1.5 rounded-md bg-teal/15 px-2 py-1 text-[11px] text-teal hover:bg-teal/25"
          >
            <GitBranch className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{worktree.branch}</span>
            <ChevronDown className="h-3 w-3 shrink-0" />
          </button>
        )}

        {worktreeCleaned && (
          <span
            title="기존 worktree가 정리되었습니다. 이 세션에 다시 지시하면 현재 원본 기준으로 새 worktree를 자동 생성합니다."
            className="flex min-w-0 max-w-[180px] items-center gap-1.5 rounded-md bg-surface0 px-2 py-1 text-[11px] text-subtext0"
          >
            <GitBranch className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Worktree 정리됨</span>
          </span>
        )}

        {selectedSession && (
          <button
            onClick={() => onCheckpoint(selectedSession.id)}
            title="이 세션의 작업 상태를 정리해 다른 세션으로 넘깁니다"
            className="flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] text-subtext0 hover:bg-surface0 hover:text-text"
          >
            <Flag className="h-3.5 w-3.5 text-teal" /> 체크포인트
          </button>
        )}

      </div>
    </div>
  )
}

function statusColor(session: StoredSession): string {
  if (session.status === 'failed') return 'bg-red'
  if (session.status === 'completed') return 'bg-surface2'
  return 'bg-yellow'
}

export function ComposerSettings({
  activeRunner,
  runnerLocked,
  runners,
  commitNotice,
  agentName,
  agents,
  approvalMode,
  approvalLocked,
  model,
  appliedModel,
  forceRunnerOpen,
  onChooseRunner,
  onRefreshRunners,
  onSelect,
  onEdit,
  onNew,
  onChangeApprovalMode,
  onChangeModel,
}: {
  activeRunner?: DetectedRunner
  runnerLocked: boolean
  runners: DetectedRunner[]
  commitNotice?: { id: string; title: string; text: string; status: 'success' | 'warning' }
  onChooseRunner: (runnerId: string) => void | Promise<void>
  agentName?: string
  agents: AgentDef[]
  approvalMode: ApprovalMode
  approvalLocked: boolean
  /** 이 세션에 지정한 모델. 비어 있으면 Agent 지정값이나 CLI 기본을 쓴다. */
  model?: string | null
  /** CLI가 session-meta로 알려준 실제 적용 모델 */
  appliedModel?: string
  forceRunnerOpen: boolean
  /** CLI 를 업데이트하면 버전·모델 목록이 바뀐다. 앱을 다시 켜지 않고 다시 탐지한다. */
  onRefreshRunners?: () => void | Promise<void>
  onSelect: (name?: string) => void
  onEdit: (agent: AgentDef) => void
  onNew: () => void
  onChangeApprovalMode: (mode: ApprovalMode) => void | Promise<void>
  onChangeModel: (model: string | null) => void | Promise<void>
}) {
  const [expanded, setExpanded] = useState(
    () => localStorage.getItem('ws.composerContextExpanded') !== 'false',
  )
  const [panel, setPanel] = useState<ComposerPanel>()
  const [commitExpanded, setCommitExpanded] = useState(false)
  const [modelChoices, setModelChoices] = useState<ModelChoices>()
  const [modelDraft, setModelDraft] = useState('')
  const [redetecting, setRedetecting] = useState(false)
  const [cliUpdate, setCliUpdate] = useState<CliUpdateView>()
  const hasBlockedModel = modelChoices?.options.some((option) => option.disabled) ?? false

  const loadModelChoices = (runner: DetectedRunner): Promise<void> =>
    window.api
      .listModels(runner)
      .then(setModelChoices)
      .catch((e: unknown) =>
        setModelChoices({
          options: [],
          note: `모델 목록을 불러오지 못했습니다: ${e instanceof Error ? e.message : String(e)}`,
        }),
      )

  const startCliUpdate = async (): Promise<void> => {
    if (!activeRunner) return
    setCliUpdate({ phase: 'confirm', plan: await window.api.cliUpdatePlan(activeRunner) })
  }

  const runCliUpdate = async (): Promise<void> => {
    if (!activeRunner) return
    const runner = activeRunner
    setCliUpdate({ phase: 'running' })
    const result = await window.api
      .updateCli(runner)
      .catch((e: unknown): CliUpdateResult => ({
        ok: false,
        command: '',
        output: e instanceof Error ? e.message : String(e),
      }))
    // 올라간 버전을 보여주려면 다시 탐지해야 한다. 모델 목록도 새 CLI 기준으로 다시 읽는다.
    if (result.ok) {
      await Promise.resolve(onRefreshRunners?.())
      await loadModelChoices(runner)
    }
    setCliUpdate({ phase: 'done', result, from: runner.version })
  }

  const refreshRunners = (): void => {
    if (!onRefreshRunners || redetecting) return
    setRedetecting(true)
    void Promise.resolve(onRefreshRunners()).finally(() => setRedetecting(false))
  }

  // 후보는 실행 환경마다 다르고 Codex는 CLI 캐시에서 읽으므로, 패널을 열 때 그때의 값을 받는다.
  useEffect(() => {
    if (panel !== 'model' || !activeRunner) return
    setModelDraft(model ?? '')
    setCliUpdate(undefined)
    let alive = true
    void window.api
      .listModels(activeRunner)
      .then((choices) => alive && setModelChoices(choices))
      .catch((e: unknown) =>
        alive &&
        setModelChoices({
          options: [],
          note: `모델 목록을 불러오지 못했습니다: ${e instanceof Error ? e.message : String(e)}`,
        }),
      )
    return () => {
      alive = false
    }
  }, [panel, activeRunner?.id, model])

  useEffect(() => {
    if (!forceRunnerOpen) return
    setExpanded(true)
    setPanel('runner')
  }, [forceRunnerOpen])

  useEffect(() => {
    if (!commitNotice) return setCommitExpanded(false)
    const key = `workspace:context-notice-seen:${commitNotice.id}`
    const unseen = localStorage.getItem(key) !== '1'
    setCommitExpanded(unseen)
    localStorage.setItem(key, '1')
  }, [commitNotice?.id])

  useEffect(() => {
    const collapse = (): void => setCommitExpanded(false)
    window.addEventListener('workspace:user-interaction', collapse)
    return () => window.removeEventListener('workspace:user-interaction', collapse)
  }, [])

  const toggleExpanded = (): void => {
    setExpanded((current) => {
      const next = !current
      localStorage.setItem('ws.composerContextExpanded', String(next))
      if (!next) setPanel(undefined)
      return next
    })
  }

  const togglePanel = (next: ComposerPanel): void => {
    setPanel((current) => current === next ? undefined : next)
    if (next === 'commit') setCommitExpanded(false)
  }

  return (
    <div className={`relative min-w-0 transition-[margin] duration-150 ${expanded ? 'mb-1.5' : 'mb-0'}`}>
      <div
        className={`grid min-w-0 transition-[grid-template-rows,opacity,transform] duration-150 ease-out motion-reduce:transition-none ${
          expanded
            ? 'grid-rows-[1fr] translate-y-0 opacity-100'
            : 'pointer-events-none grid-rows-[0fr] translate-y-1 opacity-0'
        }`}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="flex min-w-0 items-center gap-1">
          <button
            type="button"
            onClick={() => togglePanel('runner')}
            className={`flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1 text-[11px] ${
              panel === 'runner' ? 'bg-surface0 text-text' : 'text-subtext0 hover:bg-surface0/60'
            }`}
          >
            {activeRunner
              ? <RunnerIcon runner={activeRunner} className="h-3.5 w-3.5 shrink-0 text-sapphire" />
              : <Monitor className="h-3.5 w-3.5 shrink-0" />}
            <span className="truncate">{activeRunner ? (PROVIDER_LABEL[activeRunner.provider] ?? activeRunner.provider) : '실행환경'}</span>
            {runnerLocked && <Lock className="h-3 w-3 shrink-0 text-overlay1" />}
          </button>
          <button
            type="button"
            onClick={() => togglePanel('agent')}
            className={`flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1 text-[11px] ${
              panel === 'agent' ? 'bg-surface0 text-text' : 'text-subtext0 hover:bg-surface0/60'
            }`}
          >
            <Bot className="h-3.5 w-3.5 shrink-0 text-mauve" />
            <span className="truncate">
              {agentName === AUTO_AGENT ? '자동 선택' : (agentName ?? '에이전트 없음')}
            </span>
          </button>
          <button
            type="button"
            onClick={() => togglePanel('approval')}
            disabled={!approvalLocked}
            className={`flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1 text-[11px] disabled:cursor-not-allowed disabled:opacity-40 ${
              panel === 'approval' ? 'bg-surface0 text-text' : 'text-subtext0 hover:bg-surface0/60'
            }`}
          >
            {approvalMode === 'auto'
              ? <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-yellow" />
              : <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-sapphire" />}
            <span>{approvalMode === 'auto' ? '자동 승인' : '승인 확인'}</span>
          </button>
          <button
            type="button"
            onClick={() => togglePanel('model')}
            disabled={!activeRunner}
            title={appliedModel ? `실행 중 모델: ${appliedModel}` : '이 세션에 쓸 모델'}
            className={`flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1 text-[11px] disabled:cursor-not-allowed disabled:opacity-40 ${
              panel === 'model' ? 'bg-surface0 text-text' : 'text-subtext0 hover:bg-surface0/60'
            }`}
          >
            <Cpu className="h-3.5 w-3.5 shrink-0 text-teal" />
            <span className="truncate">{model || appliedModel || (activeRunner?.backend === 'ollama' ? '자동 (로컬)' : 'CLI 기본')}</span>
          </button>

        <button
          type="button"
          onClick={() => togglePanel('commit')}
          title={commitNotice?.title ?? '최근 자동 반영 내역'}
          className={`ml-auto flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] ${
            commitNotice?.status === 'success'
              ? 'text-green hover:bg-green/10'
              : commitNotice?.status === 'warning'
                ? 'text-yellow hover:bg-yellow/10'
                : 'text-overlay1 hover:bg-surface0/60 hover:text-subtext1'
          }`}
        >
          {commitNotice?.status === 'success'
            ? <CheckCircle2 className="h-4 w-4" />
            : commitNotice?.status === 'warning'
              ? <ShieldAlert className="h-4 w-4" />
              : <GitCommitHorizontal className="h-4 w-4" />}
          <span>반영 상태</span>
        </button>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={toggleExpanded}
        title={expanded ? '세션 도구 모음 접기' : '세션 도구 모음 펼치기'}
        className="absolute -top-4 left-1/2 z-10 flex h-4 w-12 -translate-x-1/2 items-center justify-center rounded-t-md bg-mantle text-overlay1 transition-colors hover:text-text"
      >
        {expanded
          ? <ChevronDown className="h-3 w-3" />
          : <ChevronUp className="h-3 w-3" />}
      </button>

      {commitNotice && commitExpanded && panel !== 'commit' && (
        <button
          type="button"
          onClick={() => setCommitExpanded(false)}
          className={`absolute bottom-full right-0 z-40 mb-1.5 flex w-[min(28rem,calc(100vw-2rem))] gap-2 rounded-xl border bg-mantle p-3 text-left shadow-xl ${
            commitNotice.status === 'success' ? 'border-green/40' : 'border-yellow/40'
          }`}
        >
          {commitNotice.status === 'success'
            ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green" />
            : <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-yellow" />}
          <span className="min-w-0">
            <span className="block text-[12px] font-semibold text-text">{commitNotice.title}</span>
            <span className="mt-0.5 block whitespace-pre-wrap text-[11px] leading-relaxed text-subtext1">
              {commitNotice.text}
            </span>
          </span>
        </button>
      )}

      {panel && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setPanel(undefined)} />
          {panel === 'runner' && (
          <div className="absolute bottom-full left-0 z-40 mb-1.5 max-h-[min(28rem,70vh)] w-[min(24rem,calc(100vw-2rem))] overflow-auto rounded-xl border border-surface1 bg-mantle p-2 shadow-xl">
            <div className="flex items-center gap-2 px-1.5 pb-1.5">
              <span className="text-[10px] font-medium uppercase tracking-wider text-overlay1">실행 환경</span>
              {onRefreshRunners && (
                <button
                  type="button"
                  onClick={refreshRunners}
                  disabled={redetecting}
                  title="CLI를 다시 탐지해 버전과 모델 목록을 갱신합니다"
                  className="ml-auto flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] text-overlay1 hover:bg-surface0 hover:text-subtext1 disabled:cursor-not-allowed"
                >
                  <RefreshCw className={`h-3 w-3 ${redetecting ? 'animate-spin' : ''}`} />
                  {redetecting ? '탐지 중' : '다시 탐지'}
                </button>
              )}
            </div>
            {runnerLocked && activeRunner ? (
              <div className="mb-2 flex items-center gap-2 rounded-lg bg-surface0/60 px-2.5 py-2 text-[12px] text-subtext1">
                <RunnerIcon runner={activeRunner} className="h-4 w-4 text-sapphire" />
                <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${providerBadgeClass(activeRunner.provider)}`}>
                  {PROVIDER_LABEL[activeRunner.provider] ?? activeRunner.provider}
                </span>
                <span className="min-w-0 flex-1 truncate">{runnerLabel(activeRunner)}</span>
                <Lock className="h-3.5 w-3.5 text-overlay1" />
              </div>
            ) : (
              <div className="mb-2 space-y-1">
                {PROVIDER_ORDER.flatMap((provider) => runners.filter((runner) => runner.provider === provider)).map((runner) => (
                  <button
                    key={runner.id}
                    onClick={() => {
                      void Promise.resolve(onChooseRunner(runner.id)).finally(() => setPanel(undefined))
                    }}
                    className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] ${
                      runner.id === activeRunner?.id ? 'bg-surface1 text-text' : 'text-subtext1 hover:bg-surface0'
                    }`}
                  >
                    <RunnerIcon runner={runner} className="h-4 w-4 text-sapphire" />
                    <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${providerBadgeClass(runner.provider)}`}>
                      {PROVIDER_LABEL[runner.provider] ?? runner.provider}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{runnerLabel(runner)}</span>
                  </button>
                ))}
                {runners.length === 0 && (
                  <div className="rounded-lg bg-yellow/10 px-2.5 py-2 text-[11px] text-yellow">
                    실행 가능한 CLI를 찾지 못했습니다.
                  </div>
                )}
              </div>
            )}
          </div>
          )}
          {panel === 'agent' && (
          <div className="absolute bottom-full left-0 z-40 mb-1.5 max-h-[min(28rem,70vh)] w-[min(22rem,calc(100vw-2rem))] overflow-auto rounded-xl border border-surface1 bg-mantle p-2 shadow-xl">
            <div className="px-1.5 pb-1.5 text-[10px] font-medium uppercase tracking-wider text-overlay1">에이전트</div>
            {/* 새 세션에서만 의미가 있다. 이어가는 턴은 세션에 저장된 Agent 가 정본이다. */}
            {!approvalLocked && (
              <button
                onClick={() => { onSelect(AUTO_AGENT); setPanel(undefined) }}
                className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] ${
                  agentName === AUTO_AGENT ? 'bg-surface1 text-text' : 'text-subtext1 hover:bg-surface0'
                }`}
              >
                <WandSparkles className="h-3.5 w-3.5 shrink-0 text-mauve" />
                <span className="min-w-0 flex-1">
                  자동 선택
                  <span className="block text-[11px] text-overlay1">지시 내용을 보고 고른 뒤 확인합니다</span>
                </span>
              </button>
            )}
            <button
              onClick={() => { onSelect(undefined); setPanel(undefined) }}
              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] ${
                agentName ? 'text-subtext1 hover:bg-surface0' : 'bg-surface1 text-text'
              }`}
            >
              에이전트 없이 실행
            </button>
            {agents.map((agent) => (
              <div
                key={agent.name}
                className={`group flex items-center gap-1 ${
                  agent.name === agentName ? 'rounded-lg bg-surface1' : 'rounded-lg hover:bg-surface0/60'
                }`}
              >
                <button onClick={() => { onSelect(agent.name); setPanel(undefined) }} className="min-w-0 flex-1 px-3 py-2 text-left">
                  <div className="flex items-center gap-1.5 text-[12px] text-text">
                    <Bot className="h-3.5 w-3.5 shrink-0 text-mauve" /> {agent.name}
                  </div>
                  {agent.description && (
                    <div className="truncate text-[11px] text-overlay1">{agent.description}</div>
                  )}
                </button>
                <button
                  onClick={() => { onEdit(agent); setPanel(undefined) }}
                  title="편집"
                  className="mr-2 hidden rounded p-1 text-overlay1 hover:text-text group-hover:block"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
            <button
              onClick={() => { onNew(); setPanel(undefined) }}
              className="mt-1 flex w-full items-center gap-1.5 rounded-lg px-2.5 py-2 text-left text-[12px] text-subtext1 hover:bg-surface0 hover:text-text"
            >
              <Plus className="h-3.5 w-3.5" /> 새 에이전트
            </button>
          </div>
          )}
          {panel === 'approval' && (
            <div className="absolute bottom-full left-0 z-40 mb-1.5 w-[min(24rem,calc(100vw-2rem))] rounded-xl border border-surface1 bg-mantle p-2 shadow-xl">
              <div className="px-1.5 pb-1.5 text-[11px] font-medium uppercase tracking-wider text-overlay1">이 세션의 승인 모드</div>
              <button
                onClick={() => { void Promise.resolve(onChangeApprovalMode('ask')); setPanel(undefined) }}
                className={`mb-1 w-full rounded-lg px-3 py-2 text-left ${approvalMode === 'ask' ? 'bg-surface1' : 'hover:bg-surface0'}`}
              >
                <span className="block text-[13px] font-medium text-text">매번 확인</span>
                <span className="mt-0.5 block text-[12px] text-overlay1">도구 실행 전에 승인 요청을 표시합니다.</span>
              </button>
              <button
                onClick={() => { void Promise.resolve(onChangeApprovalMode('auto')); setPanel(undefined) }}
                className={`w-full rounded-lg px-3 py-2 text-left ${approvalMode === 'auto' ? 'bg-yellow/15 ring-1 ring-yellow/30' : 'hover:bg-surface0'}`}
              >
                <span className="block text-[13px] font-medium text-yellow">자동 승인</span>
                <span className="mt-0.5 block text-[12px] leading-relaxed text-overlay1">이 세션의 모든 도구 요청을 자동 승인합니다. 신뢰할 수 있는 작업에서만 사용하세요.</span>
              </button>
            </div>
          )}
          {panel === 'model' && (
            <div className="absolute bottom-full left-0 z-40 mb-1.5 w-[min(26rem,calc(100vw-2rem))] rounded-xl border border-surface1 bg-mantle p-2 shadow-xl">
              <div className="px-1.5 pb-1.5 text-[11px] font-medium uppercase tracking-wider text-overlay1">
                이 세션의 모델
              </div>
              {activeRunner && (hasBlockedModel || cliUpdate) && (
                <div className="mb-2 rounded-lg bg-yellow/10 px-2.5 py-2 text-[12px] leading-relaxed">
                  {!cliUpdate && (
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 text-yellow">
                        이 실행 환경의 CLI{activeRunner.version ? `(${activeRunner.version})` : ''}가 낮아 못 쓰는 모델이 있습니다.
                      </span>
                      <button
                        type="button"
                        onClick={() => void startCliUpdate()}
                        className="shrink-0 rounded-md bg-yellow/20 px-2 py-1 text-[11px] font-medium text-yellow hover:bg-yellow/30"
                      >
                        CLI 업데이트
                      </button>
                    </div>
                  )}
                  {cliUpdate?.phase === 'confirm' && ('unsupported' in cliUpdate.plan ? (
                    <div className="flex items-start gap-2">
                      <span className="min-w-0 flex-1 text-yellow">{cliUpdate.plan.unsupported}</span>
                      <button type="button" onClick={() => setCliUpdate(undefined)} className="shrink-0 text-[11px] text-overlay1 hover:text-text">
                        닫기
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="text-subtext1">다음 명령으로 CLI를 올립니다.</div>
                      <div className="mt-1 break-all rounded bg-surface0/60 px-2 py-1 font-mono text-[11px] text-text">
                        {cliUpdate.plan.command}
                      </div>
                      <div className="mt-1 text-[11px] text-overlay1">
                        이 CLI로 도는 세션이 있으면 끝난 뒤에 하세요. Windows는 실행 중인 CLI 파일을 바꾸지 못합니다.
                      </div>
                      <div className="mt-1.5 flex justify-end gap-1.5">
                        <button type="button" onClick={() => setCliUpdate(undefined)} className="rounded-md px-2 py-1 text-[11px] text-overlay1 hover:text-text">
                          취소
                        </button>
                        <button
                          type="button"
                          onClick={() => void runCliUpdate()}
                          className="rounded-md bg-yellow/20 px-2.5 py-1 text-[11px] font-medium text-yellow hover:bg-yellow/30"
                        >
                          실행
                        </button>
                      </div>
                    </>
                  ))}
                  {cliUpdate?.phase === 'running' && (
                    <div className="flex items-center gap-1.5 text-subtext1">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> 업데이트 중… (최대 5분)
                    </div>
                  )}
                  {cliUpdate?.phase === 'done' && (cliUpdate.result.ok ? (
                    <>
                      <div className="flex items-center gap-1.5 font-medium text-green">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        업데이트했습니다{cliUpdate.from && activeRunner.version ? ` — ${cliUpdate.from} → ${activeRunner.version}` : ''}
                      </div>
                      {/* 모델 캐시는 CLI 가 실제 세션을 띄울 때만 갱신된다. 업데이트 직후엔 회색 항목이 남아 있을 수 있다. */}
                      <div className="mt-0.5 text-[11px] text-overlay1">
                        Opus·Sonnet 별칭은 바로 새 모델로 붙습니다. 회색 항목은 이 CLI로 세션을 한 번 실행하면 정리됩니다.
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex items-center gap-1.5 font-medium text-red">
                        <ShieldAlert className="h-3.5 w-3.5" /> 업데이트하지 못했습니다
                      </div>
                      {cliUpdate.result.output && (
                        <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-all rounded bg-surface0/60 px-2 py-1 font-mono text-[11px] text-subtext1">
                          {cliUpdate.result.output}
                        </pre>
                      )}
                    </>
                  ))}
                </div>
              )}
              <div className="max-h-64 overflow-auto">
                <button
                  onClick={() => { void Promise.resolve(onChangeModel(null)); setPanel(undefined) }}
                  className={`mb-1 w-full rounded-lg px-3 py-2 text-left ${!model ? 'bg-surface1' : 'hover:bg-surface0'}`}
                >
                  <span className="block text-[13px] font-medium text-text">
                    {activeRunner?.backend === 'ollama' ? '자동 (로컬 모델)' : 'CLI 기본'}
                  </span>
                  <span className="mt-0.5 block text-[12px] text-overlay1">
                    {/* Ollama 에는 별칭이 없다. 고른 모델이 없으면 받아 둔 로컬 모델 중 첫 번째로 돈다(ollama.ts). */}
                    {activeRunner?.backend === 'ollama'
                      ? 'Ollama에 받아 둔 로컬 모델 중 첫 번째를 씁니다. 클라우드 모델로는 넘어가지 않습니다.'
                      : 'Agent에 지정된 모델이 있으면 그것을, 없으면 CLI 기본값을 씁니다.'}
                  </span>
                </button>
                {/* 못 쓰는 모델의 value 는 자리표시자라 key 에 순번을 섞는다(서로 겹칠 수 있다). */}
                {modelChoices?.options.map((option, index) => (
                  <button
                    key={`${option.value}:${index}`}
                    disabled={option.disabled}
                    onClick={() => { void Promise.resolve(onChangeModel(option.value)); setPanel(undefined) }}
                    className={`mb-1 w-full rounded-lg px-3 py-2 text-left ${
                      option.disabled
                        ? 'cursor-not-allowed opacity-60'
                        : model === option.value ? 'bg-surface1' : 'hover:bg-surface0'
                    }`}
                  >
                    <span className="flex items-baseline gap-1.5">
                      <span className={`text-[13px] font-medium ${option.disabled ? 'text-subtext0' : 'text-text'}`}>
                        {option.label}
                      </span>
                      {option.disabled ? (
                        <span className="shrink-0 rounded bg-yellow/15 px-1.5 py-0.5 text-[10px] font-semibold text-yellow">
                          CLI 업데이트 필요
                        </span>
                      ) : (
                        <span className="truncate font-mono text-[12px] text-overlay1">{option.value}</span>
                      )}
                    </span>
                    {option.detail && (
                      <span className="mt-0.5 block text-[12px] leading-relaxed text-overlay1">{option.detail}</span>
                    )}
                  </button>
                ))}
              </div>
              {/* 목록을 못 읽었으면 후보를 지어내지 않고 이유를 그대로 보여준다. */}
              {modelChoices?.note && (
                <div className="mt-1 rounded-lg bg-yellow/10 px-2.5 py-1.5 text-[12px] leading-relaxed text-yellow">
                  {modelChoices.note}
                </div>
              )}
              <form
                className="mt-2.5 flex items-center gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault()
                  void Promise.resolve(onChangeModel(modelDraft.trim() || null))
                  setPanel(undefined)
                }}
              >
                <input
                  value={modelDraft}
                  onChange={(e) => setModelDraft(e.target.value)}
                  placeholder="슬러그 직접 입력"
                  spellCheck={false}
                  className="min-w-0 flex-1 rounded-md bg-surface0/60 px-2 py-1.5 font-mono text-[12px] text-text outline-none placeholder:text-overlay0 focus:bg-surface0"
                />
                <button type="submit" className="shrink-0 rounded-md bg-surface1 px-2.5 py-1.5 text-[12px] text-subtext1 hover:text-text">
                  적용
                </button>
              </form>
              {appliedModel && (
                <div className="px-1.5 pt-1.5 text-[12px] text-overlay1">
                  현재 실행 중인 모델: <span className="font-mono text-subtext1">{appliedModel}</span>
                </div>
              )}
              {modelChoices?.source && (
                <div className="truncate px-1.5 pt-1 font-mono text-[11px] text-overlay0" title={modelChoices.source}>
                  {modelChoices.source}
                </div>
              )}
            </div>
          )}
          {panel === 'commit' && (
            <div className="absolute bottom-full right-0 z-40 mb-1.5 w-[min(28rem,calc(100vw-2rem))] rounded-xl border border-surface1 bg-mantle p-3 shadow-xl">
              {commitNotice ? (
                <>
                <div className={`mb-1 flex items-center gap-1.5 text-[11px] font-medium ${
                  commitNotice.status === 'success' ? 'text-green' : 'text-yellow'
                }`}>
                  {commitNotice.status === 'success'
                    ? <CheckCircle2 className="h-3.5 w-3.5" />
                    : <ShieldAlert className="h-3.5 w-3.5" />}
                  {commitNotice.title}
                </div>
                <div className="whitespace-pre-wrap text-[11px] leading-relaxed text-subtext1">
                  {commitNotice.text}
                </div>
                </>
              ) : (
                <div className="flex items-center gap-2 text-[11px] text-overlay1">
                  <GitCommitHorizontal className="h-4 w-4" /> 아직 자동 반영 내역이 없습니다.
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}

/** 평소 탭의 최대 폭(`max-w-[220px]`) */
const TAB_MAX = 220

/** 펼친 탭의 최대 폭. 이보다 긴 제목은 펼쳐도 잘리고 툴팁으로 본다. */
const PEEK_MAX = 340

/** 제목이 잘린 탭이 다 보이는 데 필요한 폭. 이미 다 보이면 undefined — 괜히 옆 탭을 밀지 않는다. */
function tabWidthToFit(tab: HTMLElement): number | undefined {
  const title = tab.querySelector<HTMLElement>('[data-tab-title]')
  if (!title || title.scrollWidth <= title.clientWidth) return undefined
  // 탭 폭에서 빼고 더하는 식은 좁은 탭에서 버튼이 넘쳐 몇 px 씩 모자랐다. 구성 요소를 하나씩 더한다.
  const style = getComputedStyle(tab)
  const children = [...tab.children] as HTMLElement[]
  const others = children
    .filter((child) => child !== title)
    .reduce((sum, child) => sum + child.getBoundingClientRect().width, 0)
  const gaps = (parseFloat(style.columnGap) || 0) * Math.max(0, children.length - 1)
  const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
  return Math.min(PEEK_MAX, Math.ceil(padding + others + gaps + title.scrollWidth + 1))
}
