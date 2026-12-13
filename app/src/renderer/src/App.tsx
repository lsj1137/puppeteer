import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowDown,
  Check,
  Brain,
  WandSparkles,
  Bot,
  KeyRound,
  Loader2,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  Paperclip,
  Settings2,
  ShieldAlert,
} from 'lucide-react'
import CommandPalette from './components/CommandPalette'
import { emptyAgent } from './components/AgentEditor'
import Overview from './components/Overview'
import AgentsScreen from './components/AgentsScreen'
import MemoryScreen from './components/MemoryScreen'
import SkillsScreen from './components/SkillsScreen'
import type { PromptInputHandle } from './components/PromptInput'
import { pathsForPrompt } from './lib/dropped-path'
import SessionComposer from './components/SessionComposer'
import WorkspaceLists from './components/WorkspaceLists'
import UsageSummary from './components/UsageSummary'
import { limitRows, staleText } from './lib/usage-limit'
import ConversationEntries from './components/ConversationEntries'
import ConversationSearch from './components/ConversationSearch'
import { MarkdownBaseContext } from './components/RichBlocks'
import { useConversationSearch } from './hooks/use-conversation-search'
import ApprovalCard from './components/ApprovalCard'
import LoginDialog from './components/LoginDialog'
import ArtifactSidebar from './components/ArtifactSidebar'
import WorkspaceDialogs from './components/WorkspaceDialogs'
import AppOverlays from './components/AppOverlays'
import SessionHeader from './components/SessionHeader'
import SessionCompletionToasts, {
  type SessionCompletionToast,
} from './components/SessionCompletionToasts'
import { toggleTheme, useTheme } from './lib/theme'
import type {
  ApprovalDecision,
  ApprovalMode,
  ApprovalRequest,
  DetectedRunner,
  RunningSession,
  SessionStatus,
  AgentDef,
  ChangedFile,
  CostTotals,
  RateLimitInfo,
  CheckpointDraft,
  RouteCandidate,
  RouteResult,
  StoredProject,
  StoredSession,
  WorktreeIntegrationMode,
} from '@shared/session'
import {
  EMPTY_SESSION_VIEW,
  ARTIFACT_SHEET_BAR_HEIGHT,
  artifactWidthCeiling,
  clampArtifactHeight,
  clampArtifactWidth,
  splitSessionTabs,
} from './lib/session-view'
import { useLayoutMode, useViewportSize } from './hooks/use-layout-mode'
import { useSessionViews } from './hooks/use-session-views'
import { useSessionRunner } from './hooks/use-session-runner'
import { useWorkspaceNavigation } from './hooks/use-workspace-navigation'
import { useWorkspaceCommands } from './hooks/use-workspace-commands'
import { approvalNavigationPath } from './lib/navigation'
import {
  anchoredScrollTop,
  entryDomId,
  isFollowingBottom,
  isScrollRestoreSatisfied,
  pickScrollAnchor,
  SCROLL_RESTORE_ATTEMPTS,
  shouldRetryScrollRestore,
  type ScrollAnchor,
} from './lib/scroll'
import { AUTO_AGENT, resolveSessionAgent, shouldRouteAgent } from './lib/session-launch'
import AgentRouteConfirm from './components/AgentRouteConfirm'
import type { AppUpdateState } from '@shared/app-update'
import puppeteerDarkIcon from './assets/icons/puppeteer-icon-128.png'
import puppeteerLightIcon from './assets/icons/puppeteer-icon-light-128.png'

const STATUS: Record<SessionStatus, { label: string; color: string }> = {
  starting: { label: '시작 중', color: 'text-sky' },
  running: { label: '실행 중', color: 'text-green' },
  background: { label: '백그라운드 작업 중', color: 'text-sky' },
  'waiting-input': { label: '입력 대기', color: 'text-yellow' },
  'approval-required': { label: '승인 대기', color: 'text-peach' },
  completed: { label: '완료', color: 'text-subtext0' },
  failed: { label: '실패', color: 'text-red' },
  stopped: { label: '중지됨', color: 'text-subtext0' },
  disconnected: { label: '연결 끊김', color: 'text-maroon' },
  'auth-required': { label: '로그인 필요', color: 'text-yellow' },
}

const RAIL_WIDTH = 264
/** 접힌 레일 — 아이콘 하나(32) + 좌우 여백이 들어가는 최소 폭 */
const RAIL_COLLAPSED_WIDTH = 52

const RAIL_SCREENS = [
  { id: 'agents', label: 'Agents', icon: Bot, tone: 'text-mauve' },
  { id: 'memory', label: 'Memory', icon: Brain, tone: 'text-teal' },
  { id: 'skills', label: 'Skills', icon: WandSparkles, tone: 'text-yellow' },
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, tone: 'text-sapphire' },
] as const

/**
 * 그리드 칸 배정.
 *
 * 가로는 3열(레일·대화·Artifact) × 3행, 세로는 2열(레일·본문) × 4행이고
 * Artifact 가 우측 칸에서 대화 아래 칸으로 내려간다. 좌표를 컴포넌트마다
 * 하드코딩하면 배치를 바꿀 때 한 군데만 빠뜨려도 겹쳐 그려진다.
 */
const GRID_AREAS = {
  landscape: {
    rail: 'col-start-1 row-start-1 row-end-4',
    header: 'col-start-2 col-end-4 row-start-1',
    home: 'col-start-2 col-end-4 row-start-1 row-end-4',
    conversation: 'col-start-2 row-start-2',
    artifact: 'col-start-3 row-start-2 row-end-4',
    composer: 'col-start-2 row-start-3',
  },
  portrait: {
    rail: 'col-start-1 row-start-1 row-end-5',
    header: 'col-start-2 row-start-1',
    home: 'col-start-2 row-start-1 row-end-5',
    // Artifact 를 대화와 입력창 사이에 끼우면 «읽고 바로 답한다» 는 흐름이 끊긴다.
    // 참고용 패널이므로 탭 바로 아래에 붙여 두고 대화·입력창은 그대로 이어 둔다.
    artifact: 'col-start-2 row-start-2',
    conversation: 'col-start-2 row-start-3',
    composer: 'col-start-2 row-start-4',
  },
} as const

/**
 * 큰 이미지는 `String.fromCharCode(...arr)` 로 한 번에 못 바꾼다.
 * 인자 개수 제한에 걸려 RangeError 가 난다(스크린샷 몇 MB면 바로 터짐).
 */
async function toBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let bin = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(bin)
}

export default function App() {
  const [runners, setRunners] = useState<DetectedRunner[]>([])
  const [projects, setProjects] = useState<StoredProject[]>([])
  const [active, setActive] = useState<string>()

  const [sessions, setSessions] = useState<StoredSession[]>([])
  const [hiddenSessions, setHiddenSessions] = useState<StoredSession[]>([])
  const [completionToasts, setCompletionToasts] = useState<SessionCompletionToast[]>([])
  const [activeSession, setActiveSession] = useState<string>()
  const [running, setRunning] = useState<RunningSession[]>([])

  const [approvals, setApprovals] = useState<ApprovalRequest[]>([])
  const approvalReturnRef = useRef<{
    projectPath?: string
    sessionId?: string
    scrollTop?: number
    anchor?: ScrollAnchor
    screen: 'project' | 'overview' | 'agents' | 'memory' | 'skills'
  } | undefined>(undefined)
  const [pendingPick, setPendingPick] = useState<string>()
  const [selectedArtifact, setSelectedArtifact] = useState<string>()
  const [artifactFocusRequest, setArtifactFocusRequest] = useState(0)
  const [confirmDrop, setConfirmDrop] = useState<string>()
  const [paletteOpen, setPaletteOpen] = useState(false)
  // 팔레트를 열 때마다 모든 프로젝트의 세션을 새로 받는다(세션 제목 검색).
  const [paletteSessions, setPaletteSessions] = useState<StoredSession[]>()
  useEffect(() => {
    if (!paletteOpen) return
    let alive = true
    void window.api.listAllSessions().then((all) => alive && setPaletteSessions(all))
    return () => {
      alive = false
    }
  }, [paletteOpen])
  const [changes, setChanges] = useState<ChangedFile[]>([])
  const [attachments, setAttachments] = useState<{ path: string; url: string; name: string }[]>([])
  const [dragOver, setDragOver] = useState(false)
  const [annotating, setAnnotating] = useState<number>()
  /** 프로젝트 화면 / 전역 화면(Overview·Agents) 전환 */
  const [screen, setScreen] = useState<'project' | 'overview' | 'agents' | 'memory' | 'skills'>('project')
  const showAgents = screen === 'agents'
  const showMemory = screen === 'memory'
  const showSkills = screen === 'skills'
  /** 프로젝트 화면이 아님 — 탭바·대화·Artifact 를 전부 감춘다 */
  const showHome = screen !== 'project'
  const [cost, setCost] = useState<CostTotals>({ today: 0, month: 0, all: 0 })
  const [rateLimit, setRateLimit] = useState<RateLimitInfo>()
  const [now, setNow] = useState(Date.now())
  /** 대화가 위로 스크롤됐는지 — 페이드·그림자를 그때만 보인다 */
  const [scrolled, setScrolled] = useState(false)
  const [showScrollToBottom, setShowScrollToBottom] = useState(false)
  const [agents, setAgents] = useState<AgentDef[]>([])
  /**
   * 새 세션 화면에서 이번에 고른 Agent. 세션이 열려 있으면 세션에 저장된 값이 정본이다.
   * 이동 경로마다 상태를 비우는 방식은 하나만 빠뜨려도 고른 적 없는 Agent 가 딸려간다.
   */
  const [pickedAgent, setPickedAgent] = useState<string>()
  /** 자동 선택을 태운 지시와 그 결과. 사용자가 확인해야 세션이 시작된다. */
  const [routeConfirm, setRouteConfirm] = useState<{ text: string; result?: RouteResult }>()
  /** 아직 세션이 없을 때 고른 모델. 세션이 생기면 그 행에 저장된 값이 정본이 된다. */
  const [pendingModel, setPendingModel] = useState<string>()
  const [tabMenu, setTabMenu] = useState(false)
  const [importing, setImporting] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  /** 로그인 창. `retry` 면 로그인 필요로 멈춘 세션에서 연 것 — 성공하면 마지막 지시를 다시 보낸다. */
  const [loginRequest, setLoginRequest] = useState<{ runnerId?: string; retry?: boolean }>()
  const [appUpdate, setAppUpdate] = useState<AppUpdateState>()
  const [checkpoint, setCheckpoint] = useState<CheckpointDraft>()
  const [worktreeOpen, setWorktreeOpen] = useState<string>()
  const [dismissedCommitNotices, setDismissedCommitNotices] = useState<Set<string>>(new Set())
  /**
   * 다음 지시를 보낼 러너. 세션마다 다를 수 있어 프로젝트 기본값과 따로 둔다.
   * 열어둔 세션이 있으면 그 세션이 쓰던 러너를 기본으로 잡는다.
   */
  const [nextRunnerId, setNextRunnerId] = useState<string>()
  const [defaultRunnerId, setDefaultRunnerId] = useState<string | undefined>(() =>
    localStorage.getItem('ws.defaultRunner') || undefined,
  )
  const [notify, setNotify] = useState(() => localStorage.getItem('ws.notify') !== 'off')
  const [worktreeIntegrationMode, setWorktreeIntegrationMode] =
    useState<WorktreeIntegrationMode>('suggest')
  /** 탭바 가용 폭 — 창 크기·Artifact 폭에 따라 바뀌므로 관찰한다 */
  const [tabRoom, setTabRoom] = useState(0)
  const [confirmDelSession, setConfirmDelSession] = useState<StoredSession>()
  const [sessionDeleteError, setSessionDeleteError] = useState<string>()
  const [editing, setEditing] = useState<{ agent: AgentDef; isNew: boolean }>()
  const [artifactsOpen, setArtifactsOpen] = useState(
    () => localStorage.getItem('ws.artifacts') !== 'closed',
  )
  const [artifactW, setArtifactW] = useState(
    () => clampArtifactWidth(Number(localStorage.getItem('ws.artifactW')) || 380),
  )
  const [artifactH, setArtifactH] = useState(
    () => clampArtifactHeight(Number(localStorage.getItem('ws.artifactH')) || 320),
  )
  const layout = useLayoutMode()
  const portrait = layout === 'portrait'
  const areas = GRID_AREAS[layout]
  /**
   * 레일 상태를 배치별로 따로 기억한다. 가로에서 펼쳐 두고 세로로 넘어가면
   * 좁은 창의 3분의 1을 레일이 먹는다 — 세로는 접힘에서 시작한다.
   */
  const [railOpenByLayout, setRailOpenByLayout] = useState(() => ({
    landscape: localStorage.getItem('ws.rail') !== 'closed',
    portrait: localStorage.getItem('ws.rail.portrait') === 'open',
  }))
  const railOpen = railOpenByLayout[layout]
  const railWidth = railOpen ? RAIL_WIDTH : RAIL_COLLAPSED_WIDTH
  /**
   * 저장된 폭은 그대로 두고 화면에 쓸 폭만 줄인다. 창을 좁혔다 다시 넓히면
   * 원래 폭으로 돌아와야 한다 — 저장값을 덮어쓰면 그 설정이 영영 사라진다.
   */
  const viewport = useViewportSize()
  const artifactCeiling = artifactWidthCeiling(viewport.width, railWidth)
  const artifactWidth = Math.min(artifactW, artifactCeiling)
  const artifactHeight = artifactsOpen
    ? clampArtifactHeight(artifactH, viewport.height)
    : ARTIFACT_SHEET_BAR_HEIGHT
  /** 크기를 끄는 동안에는 전환을 끈다 — 켜 두면 패널이 커서를 한 박자 늦게 쫓아온다. */
  const [artifactResizing, setArtifactResizing] = useState(false)

  const refresh = useCallback(async (projectPath?: string) => {
    const [nextRunning, nextCost] = await Promise.all([
      window.api.listRunningSessions(),
      window.api.costTotals(),
    ])
    setRunning(nextRunning)
    setCost(nextCost)
    if (projectPath) {
      const [visible, hidden] = await Promise.all([
        window.api.listSessions(projectPath),
        window.api.listHiddenSessions(projectPath),
      ])
      setSessions(visible)
      setHiddenSessions(hidden)
    }
  }, [])
  const handleSessionStatus = useCallback(async (
    projectPath: string | undefined,
    sessionId: string,
    status: SessionStatus,
  ): Promise<void> => {
    await refresh(projectPath)
    if (status !== 'completed') return
    const session = await window.api.getSession(sessionId)
    if (!session || session.hidden) return
    setCompletionToasts((current) => current.some(({ session: item }) => item.id === session.id)
      ? current
      : [{ session, closing: false, kind: 'completed' }, ...current])
  }, [refresh])

  /**
   * 예약한 지시가 나갔다고만 알린다. 화면을 그 세션으로 끌고 가지 않는다 —
   * 다른 것을 보던 중에 갑자기 바뀌면 사용자가 흐름을 잃는다.
   */
  const showQueuedSentToast = useCallback((session: StoredSession): void => {
    setCompletionToasts((current) => [
      { session, closing: false, kind: 'queued-sent' },
      ...current.filter(({ session: item }) => item.id !== session.id),
    ])
  }, [])
  const {
    views,
    addDiffArtifact,
    failSessionView,
    forgetSessionView,
    dismissWorktreeReviewNotices,
    restoreSessionView,
  } = useSessionViews(active, handleSessionStatus)

  function toggleArtifacts(): void {
    setArtifactsOpen((v) => {
      localStorage.setItem('ws.artifacts', v ? 'closed' : 'open')
      return !v
    })
  }
  function setRail(open: boolean): void {
    if (railOpen === open) return
    localStorage.setItem(
      layout === 'portrait' ? 'ws.rail.portrait' : 'ws.rail',
      open ? 'open' : 'closed',
    )
    setRailOpenByLayout((current) => ({ ...current, [layout]: open }))
  }
  function toggleRail(): void {
    setRail(!railOpen)
  }
  const theme = useTheme()

  const scrollRef = useRef<HTMLDivElement>(null)
  // 대화에서 찾기(Ctrl+F) — 열린 세션만 대상이다. 세션을 바꾸면 닫힌다.
  const conversationSearch = useConversationSearch(scrollRef, activeSession)
  const [searchFocus, setSearchFocus] = useState(0)
  /** 새 항목이 렌더되기 직전 사용자가 하단을 보고 있었는지. state는 렌더가 늦어 ref로 즉시 보존한다. */
  const followingBottomRef = useRef(true)
  const previousScrollSessionRef = useRef<string | undefined>(undefined)
  /** 승인 처리를 위해 잠시 떠났다가 복귀할 때만 적용할 대화 위치. */
  const pendingScrollRestoreRef = useRef<
    { sessionId: string; scrollTop: number; anchor?: ScrollAnchor; attemptsLeft: number } | undefined
  >(undefined)
  /** 같은 세션의 하단 승인 카드로 잠시 이동하기 전 읽던 위치. */
  const inlineApprovalReturnRef = useRef<
    { sessionId: string; scrollTop: number; anchor?: ScrollAnchor } | undefined
  >(undefined)
  const tabBarRef = useRef<HTMLDivElement>(null)
  const taRef = useRef<PromptInputHandle>(null)
  const focusPrompt = useCallback(() => taRef.current?.focus(), [])

  const view = (activeSession && views[activeSession]) || EMPTY_SESSION_VIEW
  const activeProject = projects.find((p) => p.path === active)
  const selected = sessions.find((s) => s.id === activeSession)
  /** 세션이 열려 있으면 그 세션의 Agent 가 정본, 새 세션 화면에서는 이번에 고른 값. */
  const agentName = resolveSessionAgent(selected, pickedAgent)
  const selectedSessionRunnerId = selected?.runnerId
  /** 지금 화면이 가리키는 러너 — 세션 것 > 사용자가 고른 것 > 프로젝트 기본값 */
  const activeRunnerId =
    nextRunnerId ?? selectedSessionRunnerId ?? activeProject?.runnerId ?? defaultRunnerId
  const activeRunner = runners.find((r) => r.id === activeRunnerId)
  /**
   * 슬래시 명령 자동완성 후보. CLI 가 세션 init 때 알려준 목록이 정본이다.
   * 새 세션은 아직 init 전이라, 같은 실행환경에서 마지막으로 받은 목록을 쓴다 —
   * WSL 과 Windows 는 설치된 Skill 이 달라 실행환경별로 따로 둔다.
   */
  const slashCommandsKey = activeRunnerId ? `ws.slashCommands.${activeRunnerId}` : undefined
  const liveSlashCommands = view.meta?.slashCommands
  const slashCommands = useMemo<string[]>(() => {
    if (activeRunner?.provider !== 'claude-cli') return []
    if (liveSlashCommands?.length) return liveSlashCommands
    try {
      const stored = JSON.parse(slashCommandsKey ? (localStorage.getItem(slashCommandsKey) ?? '[]') : '[]')
      return Array.isArray(stored) ? stored.filter((item): item is string => typeof item === 'string') : []
    } catch {
      return []
    }
  }, [activeRunner?.provider, liveSlashCommands, slashCommandsKey])
  useEffect(() => {
    if (slashCommandsKey && liveSlashCommands?.length)
      localStorage.setItem(slashCommandsKey, JSON.stringify(liveSlashCommands))
  }, [liveSlashCommands, slashCommandsKey])
  /**
   * 세션이 한 번 시작되면 실행 환경을 못 바꾼다.
   * 세션 기록이 러너 홈마다 따로라(WSL ~/.claude · Windows %USERPROFILE% · Codex ~/.codex)
   * 바꾸는 순간 이어가기가 끊긴다. 바꾸려면 새 세션을 연다.
   */
  const runnerLocked = !!selected
  /** 세션을 돌릴 수 있는 러너 전체. provider 를 가리지 않는다. */
  const usableRunners = runners.filter((r) => r.available)
  /** 홈 라우터 전용 — 라우팅 프롬프트가 Claude CLI 인자로 짜여 있다 */
  const claudeRunners = runners.filter((r) => r.provider === 'claude-cli')
  const routerRunner =
    activeRunner?.provider === 'claude-cli' ? activeRunner : claudeRunners[0]
  const { visible: visibleTabs, overflow: overflowTabs } = splitSessionTabs(
    sessions,
    activeSession,
    tabRoom,
  )
  /** 적용 대상·실행 환경이 모두 맞는 것만 */
  const usableAgents = agents.filter((a) => {
    const inScope =
      !a.workspace.projects?.length || (active ? a.workspace.projects.includes(active) : true)
    const provider = activeRunner?.provider
    const okProvider =
      !a.workspace.providers?.length || !provider || a.workspace.providers.includes(provider)
    return inScope && okProvider
  })
  /** 활성 세션이 실행 중일 때만 입력을 잠근다. 다른 세션은 계속 돌아도 된다. */
  const busy = running.some((r) => r.id === activeSession)
  const { chooseRunner, startFreshSession, submit, submitToSession } = useSessionRunner({
    activeProjectPath: active,
    activeProjectRunnerId: activeProject?.runnerId,
    activeSessionId: activeSession,
    // 자동은 표시용 값이라 CLI 로 넘기지 않는다. 실제 Agent 는 확인 카드에서 정해진다.
    agentName: agentName === AUTO_AGENT ? undefined : agentName,
    model: selected?.model ?? pendingModel ?? null,
    attachments,
    busy,
    defaultRunnerId,
    nextRunnerId,
    pendingPrompt: pendingPick,
    runners,
    selectedSession: selected,
    failSessionView,
    refresh,
    setActiveSessionId: setActiveSession,
    setAttachments,
    onQueuedSent: showQueuedSentToast,
    setNextRunnerId,
    setPendingPrompt: setPendingPick,
    setProjects,
    setSelectedArtifact,
  })
  const {
    dropProject,
    jumpTo,
    newSession,
    openSession,
    pickFolder,
    removeSession,
    selectProject,
  } = useWorkspaceNavigation({
    activeProjectPath: active,
    activeSessionId: activeSession,
    sessions,
    forgetSessionView,
    refresh,
    restoreSessionView,
    focusPrompt,
    setActiveProjectPath: setActive,
    setActiveSessionId: setActiveSession,
    setAttachments,
    setConfirmDrop,
    setConfirmDelete: setConfirmDelSession,
    setDeleteError: setSessionDeleteError,
    setNextRunnerId,
    setPendingPrompt: setPendingPick,
    setProjects,
    setScreen,
    setScrolled,
    setSelectedArtifact,
    setSessions,
  })

  const myApprovals = approvals.filter((a) => a.sessionId === activeSession)
  const otherApprovals = approvals.filter((a) => a.sessionId !== activeSession)
  // 한도는 계정 단위다. 지금 보는 세션이 아니라 어느 세션에서든 마지막으로 받은 값을 쓴다.
  // 예전에는 창이 «얼마나 지났나» 를 사용량처럼 보여줬다 — 실제 사용률은 CLI 가 따로 준다.
  const limits = limitRows(rateLimit, now)
  const limitStale = staleText(rateLimit?.receivedAt, now)

  const isEmpty = !active || (view.entries.length === 0 && myApprovals.length === 0 && !view.status)
  const latestCommitNotice = [...view.entries]
    .reverse()
    .find(
      (entry) =>
        entry.kind === 'notice' &&
        (entry.title === '자동 커밋·병합 완료' || entry.title === '커밋·병합 검토 필요'),
    )
  const commitNotice = latestCommitNotice && !dismissedCommitNotices.has(latestCommitNotice.id)
    ? latestCommitNotice
    : undefined

  // ── 초기 로드 ──
  useEffect(() => {
    void window.api.detectRunners().then(setRunners)
    void window.api.listProjects().then((ps) => {
      setProjects(ps)
      if (ps[0]) void selectProject(ps[0].path)
    })
    void window.api.listOpenApprovals().then(setApprovals)
  }, [selectProject])

  // 저장된 기본값이 사라졌거나 첫 실행이면 사용 가능한 첫 환경을 기본값으로 잡는다.
  useEffect(() => {
    if (!usableRunners.length) return
    if (defaultRunnerId && usableRunners.some((r) => r.id === defaultRunnerId)) return
    const id = usableRunners[0].id
    localStorage.setItem('ws.defaultRunner', id)
    setDefaultRunnerId(id)
  }, [runners, defaultRunnerId])

  /**
   * CLI 탐지는 앱을 켤 때 한 번만 한다. CLI 를 업데이트하면 버전도, 쓸 수 있는 모델도
   * 바뀌므로 앱을 다시 켜지 않고 다시 탐지할 길을 둔다.
   */
  async function redetectRunners(): Promise<void> {
    setRunners(await window.api.detectRunners())
  }

  function changeDefaultRunner(runnerId: string): void {
    if (!usableRunners.some((r) => r.id === runnerId)) return
    localStorage.setItem('ws.defaultRunner', runnerId)
    setDefaultRunnerId(runnerId)
  }

  useEffect(() => {
    void window.api.rateLimit().then(setRateLimit)
    return window.api.onRateLimit(setRateLimit)
  }, [])

  useEffect(() => {
    void window.api.appUpdateState().then(setAppUpdate)
    return window.api.onAppUpdateState(setAppUpdate)
  }, [])

  useEffect(() => {
    void window.api.worktreeIntegrationMode().then(setWorktreeIntegrationMode)
  }, [])

  function changeWorktreeIntegrationMode(mode: WorktreeIntegrationMode): void {
    setWorktreeIntegrationMode(mode)
    void window.api.setWorktreeIntegrationMode(mode)
  }

  // 한도 리셋까지 남은 시간 표시용
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    if (active) void refresh(active)
    else {
      setSessions([])
      setHiddenSessions([])
      void refresh()
    }
  }, [active, refresh])

  const reloadAgents = useCallback(async () => {
    setAgents(await window.api.listAgents())
  }, [])

  useEffect(() => {
    void reloadAgents()
  }, [active, reloadAgents])

  useEffect(() => {
    localStorage.setItem('ws.notify', notify ? 'on' : 'off')
    void window.api.setNotifyEnabled(notify)
  }, [notify])

  useLayoutEffect(() => {
    const el = tabBarRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setTabRoom(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [screen])

  useEffect(() => {
    return window.api.onApprovalRequest((req) => {
      setApprovals((prev) =>
        prev.some((a) => a.id === req.id)
          ? prev.map((a) => (a.id === req.id ? req : a))
          : [...prev, req],
      )
    })
  }, [])

  useEffect(() => {
    return window.api.onApprovalCleared((id) => {
      setApprovals((prev) => prev.filter((a) => a.id !== id))
    })
  }, [])

  useLayoutEffect(() => {
    const element = scrollRef.current
    if (!element) return
    const pendingRestore = pendingScrollRestoreRef.current
    if (activeSession && pendingRestore?.sessionId === activeSession) {
      // 기준 항목이 이미 그려졌으면 픽셀이 아니라 그 항목에 맞춘다. 위쪽 높이가 나중에 변해도
      // 읽던 자리를 잃지 않는다(코드 강조·접힌 카드 등으로 실제로 변한다).
      const anchorElement = pendingRestore.anchor
        ? document.getElementById(entryDomId(pendingRestore.anchor.entryId))
        : null
      let target = pendingRestore.scrollTop
      if (anchorElement && pendingRestore.anchor) {
        const entryTop =
          anchorElement.getBoundingClientRect().top - element.getBoundingClientRect().top
        target = anchoredScrollTop(element.scrollTop, entryTop, pendingRestore.anchor)
      }
      element.scrollTo({ top: target })
      // 대화가 아직 다 그려지지 않았으면 브라우저가 최대 스크롤로 잘라낸다.
      // 실제 도달 여부로 판단해야 «바닥 따라가기»로 잘못 넘어가지 않는다.
      const satisfied = isScrollRestoreSatisfied(target, element.scrollTop)
      if (shouldRetryScrollRestore(satisfied, pendingRestore.attemptsLeft)) {
        // 이벤트가 더 쌓이거나 코드 강조로 높이가 늘면 다음 렌더에서 다시 시도한다.
        pendingScrollRestoreRef.current = {
          ...pendingRestore,
          attemptsLeft: pendingRestore.attemptsLeft - 1,
        }
        previousScrollSessionRef.current = activeSession
        return
      }
      pendingScrollRestoreRef.current = undefined
      const following = isFollowingBottom(element)
      followingBottomRef.current = following
      setShowScrollToBottom(!following)
      previousScrollSessionRef.current = activeSession
      return
    }
    const changedSession = previousScrollSessionRef.current !== activeSession
    previousScrollSessionRef.current = activeSession
    if (!changedSession && !followingBottomRef.current) return
    element.scrollTo({ top: element.scrollHeight })
    followingBottomRef.current = true
    setShowScrollToBottom(false)
  }, [activeSession, view.entries, myApprovals.length])

  // 변경 파일은 세션이 바뀌거나 멈출 때 갱신한다
  useEffect(() => {
    if (!activeSession) return setChanges([])
    void window.api.listChanges(activeSession).then(setChanges)
  }, [activeSession, view.status])

  // 파일 드래그 — 창 전체에서 받는다.
  // 입력창에만 걸면 textarea 등 자식이 삼키고, preventDefault 를 놓치면
  // Electron 이 기본 동작으로 그 파일을 열어버린다.
  useEffect(() => {
    const hasFiles = (e: DragEvent): boolean =>
      Array.from(e.dataTransfer?.types ?? []).includes('Files')

    // 덮개는 «dragover 가 계속 오는 동안» 만 켠다. 창 위에 파일이 있는 동안 dragover 는 쉬지 않고 온다.
    // 예전엔 dragleave(relatedTarget === null) 로만 껐는데, 파일을 들고 창을 스쳐 지나가거나 다른 곳에 놓으면
    // 그 신호가 안 오거나 다른 값으로 와서 덮개가 남았다.
    let idle: ReturnType<typeof setTimeout> | undefined
    const clear = (): void => {
      clearTimeout(idle)
      setDragOver(false)
    }
    const onOver = (e: DragEvent): void => {
      if (!hasFiles(e)) return
      e.preventDefault()
      setDragOver(true)
      clearTimeout(idle)
      idle = setTimeout(clear, 300)
    }
    const onLeave = (e: DragEvent): void => {
      if (e.relatedTarget === null) clear()
    }
    const onDrop = (e: DragEvent): void => {
      if (!hasFiles(e)) return
      e.preventDefault()
      clear()
      if (e.dataTransfer?.files) void attachFiles(e.dataTransfer.files)
    }

    window.addEventListener('dragover', onOver)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('drop', onDrop)
    window.addEventListener('dragend', clear)
    window.addEventListener('blur', clear)
    return () => {
      clearTimeout(idle)
      window.removeEventListener('dragover', onOver)
      window.removeEventListener('dragleave', onLeave)
      window.removeEventListener('drop', onDrop)
      window.removeEventListener('dragend', clear)
      window.removeEventListener('blur', clear)
    }
  }, [active])

  // 클립보드 이미지 붙여넣기
  useEffect(() => {
    const onPaste = (e: ClipboardEvent): void => {
      const files = Array.from(e.clipboardData?.items ?? [])
        .filter((i) => i.kind === 'file' && i.type.startsWith('image/'))
        .map((i) => i.getAsFile())
        .filter((f): f is File => Boolean(f))
      if (files.length) {
        e.preventDefault()
        void attachFiles(files)
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [active])

  // Command Palette — Ctrl+Space · 사이드바 접기·펼치기 — Ctrl+B
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.ctrlKey && e.code === 'Space') {
        e.preventDefault()
        setPaletteOpen((v) => !v)
        return
      }
      // 터미널에서는 Ctrl+B·Ctrl+F 가 셸 키(커서 이동 등)다 — 앱이 가로채지 않는다.
      if ((e.target as HTMLElement | null)?.closest?.('.xterm')) return
      if (e.ctrlKey && !e.altKey && !e.shiftKey && e.code === 'KeyB') {
        e.preventDefault()
        toggleRail()
        return
      }
      // 대화 화면에서만 연다. 다시 누르면 입력칸으로 돌아가 검색어를 선택한다.
      if (e.ctrlKey && !e.altKey && !e.shiftKey && e.code === 'KeyF' && !showHome && activeSession) {
        e.preventDefault()
        conversationSearch.show()
        setSearchFocus((n) => n + 1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // toggleRail 은 현재 배치와 레일 상태를 읽는다 — 둘이 바뀌면 다시 건다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, railOpen, showHome, activeSession])
  // Alt+↑/↓ 프로젝트 이동 · Alt+←/→ 현재 프로젝트의 세션 이동
  useEffect(() => {
    const onNavigate = (event: KeyboardEvent): void => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return
      const projectDelta = event.code === 'ArrowUp' ? -1 : event.code === 'ArrowDown' ? 1 : 0
      const sessionDelta = event.code === 'ArrowLeft' ? -1 : event.code === 'ArrowRight' ? 1 : 0
      if (!projectDelta && !sessionDelta) return

      if (projectDelta && projects.length > 0) {
        event.preventDefault()
        const current = projects.findIndex(({ path }) => path === active)
        const start = current >= 0 ? current : projectDelta > 0 ? -1 : 0
        const next = (start + projectDelta + projects.length) % projects.length
        const project = projects[next]
        if (project) void selectProject(project.path)
        return
      }

      if (sessionDelta && sessions.length > 0 && !showHome) {
        event.preventDefault()
        const current = sessions.findIndex(({ id }) => id === activeSession)
        const start = current >= 0 ? current : sessionDelta > 0 ? -1 : 0
        const next = (start + sessionDelta + sessions.length) % sessions.length
        const session = sessions[next]
        if (session) void openSession(session.id)
      }
    }
    // capture 단계에서 받아 입력창·오버레이의 방향키 처리보다 먼저 실행한다.
    window.addEventListener('keydown', onNavigate, true)
    return () => window.removeEventListener('keydown', onNavigate, true)
  }, [active, activeSession, openSession, projects, selectProject, sessions, showHome])

  // ── 동작 ──
  /**
   * 이미지 파일은 프로젝트 내부 attachments 로 저장하고 미리보기를 만든다.
   * 그 밖의 파일·폴더는 경로만 입력창 커서 자리에 넣는다 — 에이전트가 경로로 직접 읽는다.
   */
  async function attachFiles(files: FileList | File[]): Promise<void> {
    if (!active) return
    const others = Array.from(files)
      .filter((f) => !f.type.startsWith('image/'))
      .map((f) => window.api.pathForFile(f))
      .filter(Boolean)
    if (others.length) taRef.current?.insertText(pathsForPrompt(others, activeRunner?.kind))
    for (const f of Array.from(files)) {
      if (!f.type.startsWith('image/')) continue
      const b64 = await toBase64(f)
      const saved = await window.api.saveAttachment(active, f.name || 'paste.png', b64)
      setAttachments((prev) => [
        ...prev,
        { path: saved, name: f.name || 'paste.png', url: URL.createObjectURL(f) },
      ])
    }
  }

  async function saveAnnotation(index: number, dataUrl: string): Promise<void> {
    if (!active) return
    const b64 = dataUrl.split(',')[1] ?? ''
    const saved = await window.api.saveAttachment(active, 'annotated.png', b64)
    setAttachments((prev) =>
      prev.map((a, i) => (i === index ? { ...a, path: saved, url: dataUrl, name: '주석 이미지' } : a)),
    )
    setAnnotating(undefined)
  }

  async function openDiff(path: string): Promise<void> {
    if (!activeSession) return
    const id = await addDiffArtifact(activeSession, path)
    setSelectedArtifact(id)
    setArtifactFocusRequest((request) => request + 1)
  }

  function focusArtifact(id: string): void {
    setSelectedArtifact(id)
    setArtifactsOpen(true)
    localStorage.setItem('ws.artifacts', 'open')
    setArtifactFocusRequest((request) => request + 1)
  }

  async function openApproval(approval: ApprovalRequest): Promise<void> {
    if (!approvalReturnRef.current && (approval.sessionId !== activeSession || screen !== 'project')) {
      approvalReturnRef.current = {
        projectPath: active,
        sessionId: activeSession,
        scrollTop: screen === 'project' ? scrollRef.current?.scrollTop : undefined,
        anchor: screen === 'project' ? currentScrollAnchor() : undefined,
        screen,
      }
    }
    await jumpTo(approval.sessionId, approvalNavigationPath(approval))
  }

  async function decide(id: string, decision: ApprovalDecision): Promise<void> {
    const decidedApproval = approvals.find((approval) => approval.id === id)
    await window.api.resolveApproval(id, decision)
    const remaining = await window.api.listOpenApprovals()
    const remainingInDecidedSession = Boolean(
      decidedApproval
      && remaining.some((approval) => approval.sessionId === decidedApproval.sessionId),
    )
    const inlineReturn = inlineApprovalReturnRef.current
    if (decidedApproval && inlineReturn?.sessionId === decidedApproval.sessionId) {
      if (!remainingInDecidedSession) {
        inlineApprovalReturnRef.current = undefined
        pendingScrollRestoreRef.current = { ...inlineReturn, attemptsLeft: SCROLL_RESTORE_ATTEMPTS }
      }
      setApprovals(remaining)
      return
    }
    setApprovals(remaining)

    const previous = approvalReturnRef.current
    if (!previous) return
    if (remainingInDecidedSession) return
    approvalReturnRef.current = undefined
    if (previous.sessionId && previous.projectPath) {
      if (previous.scrollTop !== undefined) {
        pendingScrollRestoreRef.current = {
          sessionId: previous.sessionId,
          scrollTop: previous.scrollTop,
          anchor: previous.anchor,
          attemptsLeft: SCROLL_RESTORE_ATTEMPTS,
        }
      }
      await jumpTo(previous.sessionId, previous.projectPath)
    } else if (previous.projectPath) {
      await selectProject(previous.projectPath, false)
    }
    setScreen(previous.screen)
  }

  /** 지금 화면 맨 위에 걸친 대화 항목. 픽셀보다 이게 정확한 기준이다. */
  function currentScrollAnchor(): ScrollAnchor | undefined {
    const element = scrollRef.current
    if (!element) return undefined
    const containerTop = element.getBoundingClientRect().top
    const boxes = view.entries.flatMap((entry) => {
      const node = document.getElementById(entryDomId(entry.id))
      if (!node) return []
      const rect = node.getBoundingClientRect()
      return [{ id: entry.id, top: rect.top - containerTop, bottom: rect.bottom - containerTop }]
    })
    return pickScrollAnchor(boxes)
  }

  function openInlineApprovals(): void {
    const element = scrollRef.current
    if (!activeSession || !element || myApprovals.length === 0) return
    inlineApprovalReturnRef.current = {
      sessionId: activeSession,
      scrollTop: element.scrollTop,
      anchor: currentScrollAnchor(),
    }
    followingBottomRef.current = true
    element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' })
  }

  async function renameSession(sessionId: string, title: string): Promise<void> {
    const renamed = await window.api.renameSession(sessionId, title)
    if (!renamed) return
    setSessions((current) => current.map((session) => session.id === sessionId ? renamed : session))
    setRunning((current) => current.map((session) =>
      session.id === sessionId ? { ...session, title: renamed.title || title } : session,
    ))
  }

  async function changeSessionApprovalMode(mode: ApprovalMode): Promise<void> {
    if (!activeSession) return
    const updated = await window.api.setSessionApprovalMode(activeSession, mode)
    if (!updated) return
    setSessions((current) => current.map((session) => session.id === updated.id ? updated : session))
  }

  /**
   * 자동 선택이 걸려 있으면 바로 보내지 않고 라우터를 먼저 태운다.
   * 새 세션의 첫 지시에서만 해당한다 — 이어가는 턴은 세션의 Agent 가 정본이다.
   */
  async function submitOrRoute(text: string): Promise<void> {
    if (!shouldRouteAgent(pickedAgent, activeSession, text)) {
      submit(text)
      return
    }
    setRouteConfirm({ text })
    const runner = runners.find((r) => r.id === activeRunnerId)
    if (!runner || !active) {
      setRouteConfirm({ text, result: { candidates: [], reason: '실행 환경을 찾지 못했습니다.' } })
      return
    }
    try {
      const result = await window.api.routeInstruction(text, runner, active)
      setRouteConfirm((current) => (current?.text === text ? { text, result } : current))
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e)
      setRouteConfirm((current) =>
        current?.text === text ? { text, result: { candidates: [], reason } } : current,
      )
    }
  }

  /**
   * 확인 카드에서 정한 Agent 로 새 세션을 시작한다.
   *
   * `자동 선택` 은 그대로 둔다 — 이번에 고른 Agent 로 덮으면 다음 새 세션이 그 Agent 로 고정돼
   * 한 번 쓰고 풀리는 설정이 된다. 시작된 세션의 Agent 는 세션 행에 저장되므로 화면에도 그게 뜬다.
   */
  async function startRouted(agent?: string): Promise<void> {
    const pending = routeConfirm
    setRouteConfirm(undefined)
    if (!pending || !active || !activeRunnerId) return
    await startFreshSession({
      runnerId: activeRunnerId,
      cwd: active,
      prompt: pending.text,
      agentName: agent,
    })
  }

  /** 세션이 있으면 그 세션의 정본을 바꾸고, 없으면 다음 세션에 쓸 값으로만 들고 있는다. */
  async function changeSessionAgent(name?: string): Promise<void> {
    setPickedAgent(name)
    if (!activeSession) return
    const updated = await window.api.setSessionAgent(activeSession, name ?? null)
    if (!updated) return
    setSessions((current) => current.map((session) => session.id === updated.id ? updated : session))
  }

  // 세션이 아직 없으면(첫 지시 전) 다음 세션에 쓸 값으로만 들고 있다가 start 시 함께 저장한다.
  async function changeSessionModel(model: string | null): Promise<void> {
    setPendingModel(model ?? undefined)
    if (!activeSession) return
    const updated = await window.api.setSessionModel(activeSession, model)
    if (!updated) return
    setSessions((current) => current.map((session) => session.id === updated.id ? updated : session))
  }

  function reorderSessions(ids: string[]): void {
    if (!active) return
    setSessions((current) => {
      const byId = new Map(current.map((session) => [session.id, session]))
      return ids.flatMap((id) => byId.get(id) ? [byId.get(id)!] : [])
    })
    void window.api.reorderSessions(active, ids).catch(() => void refresh(active))
  }

  async function hideSession(session: StoredSession): Promise<void> {
    if (!active) return
    try {
      await window.api.setSessionHidden(session.id, true)
    } catch (error) {
      window.alert(error instanceof Error ? error.message : '세션을 숨기지 못했습니다.')
      return
    }
    dismissCompletionToast(session.id)
    const remaining = sessions.filter(({ id }) => id !== session.id)
    await refresh(active)
    if (activeSession === session.id) {
      const next = remaining[0]
      if (next) await openSession(next.id, remaining)
      else newSession()
    }
  }

  /**
   * 팔레트에서 찾은 세션 열기. 숨긴 세션은 «숨긴 세션» 목록에서 열 때처럼 숨김을 풀고 연다.
   * 다른 프로젝트 세션이면 그 프로젝트로 넘어간다.
   */
  async function openFoundSession(session: StoredSession): Promise<void> {
    if (session.hidden) await window.api.setSessionHidden(session.id, false)
    if (session.projectPath !== active) {
      await jumpTo(session.id, session.projectPath)
      return
    }
    if (session.hidden) await refresh(active)
    await openSession(session.id, [...sessions, { ...session, hidden: false }])
  }

  async function restoreHiddenSession(session: StoredSession): Promise<void> {
    const restored = await window.api.setSessionHidden(session.id, false)
    if (!restored) return
    if (active) await refresh(active)
    setTabMenu(false)
    await openSession(restored.id, [...sessions, restored])
  }

  const dismissCompletionToast = useCallback((sessionId: string): void => {
    setCompletionToasts((current) => current.map((item) =>
      item.session.id === sessionId ? { ...item, closing: true } : item,
    ))
    window.setTimeout(() => {
      setCompletionToasts((current) => current.filter(({ session }) => session.id !== sessionId))
    }, 180)
  }, [])

  // 예약 전송 알림은 «지금 나갔다»만 알리면 된다. 세션 완료와 달리 사용자가 누를 일이 적으니
  // 잠시 뒤 스스로 사라진다. 완료 알림은 놓치면 안 되므로 그대로 남긴다.
  useEffect(() => {
    const queued = completionToasts.filter(({ kind, closing }) => kind === 'queued-sent' && !closing)
    if (queued.length === 0) return
    const timers = queued.map(({ session }) =>
      window.setTimeout(() => dismissCompletionToast(session.id), 4000),
    )
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [completionToasts, dismissCompletionToast])

  useEffect(() => {
    if (activeSession && completionToasts.some(({ session, closing }) =>
      session.id === activeSession && !closing)) {
      dismissCompletionToast(activeSession)
    }
  }, [activeSession, completionToasts, dismissCompletionToast])

  function reorderProjects(paths: string[]): void {
    setProjects((current) => {
      const byPath = new Map(current.map((project) => [project.path, project]))
      return paths.flatMap((path) => byPath.get(path) ? [byPath.get(path)!] : [])
    })
    void window.api.reorderProjects(paths).catch(() => {
      void window.api.listProjects().then(setProjects)
    })
  }

  async function renameProject(path: string, alias: string): Promise<void> {
    const renamed = await window.api.renameProject(path, alias)
    if (!renamed) return
    setProjects((current) => current.map((project) => project.path === path ? renamed : project))
  }

  async function setProjectWorktreeMode(
    path: string,
    mode: WorktreeIntegrationMode,
  ): Promise<void> {
    const result = await window.api.setProjectWorktreeMode(path, mode)
    if (!result.ok || !result.project) throw new Error(result.message)
    setProjects((current) => current.map((project) => project.path === path ? result.project! : project))
    if (active === path) await refresh(path)
  }

  async function relinkProject(path: string): Promise<boolean> {
    const result = await window.api.relinkProject(path)
    if (result.canceled) return false
    if (!result.ok || !result.newPath) {
      window.alert(result.message)
      return false
    }
    setProjects(await window.api.listProjects())
    if (active === path) await selectProject(result.newPath)
    return true
  }

  /**
   * 홈에서 라우팅한 지시를 실제로 실행한다.
   * 실행 환경은 여기서 임의로 정하지 않는다 — 프로젝트에 아직 없으면
   * 일반 세션과 똑같이 첫 지시 시점에 사용자가 고르게 한다.
   */
  async function runRouted(c: RouteCandidate, projectPath: string, text: string): Promise<void> {
    void selectProject(projectPath, false)
    setPickedAgent(c.agentName)

    const proj = projects.find((p) => p.path === projectPath)
    const runner = runners.find((r) => r.id === proj?.runnerId)
    if (runner) {
      await startFreshSession({
        runnerId: runner.id,
        cwd: projectPath,
        prompt: text,
        agentName: c.agentName,
      })
      return
    }
    if (usableRunners.length === 1) {
      const runnerId = usableRunners[0].id
      setNextRunnerId(runnerId)
      await window.api.setProjectRunner(projectPath, runnerId)
      setProjects(await window.api.listProjects())
      await startFreshSession({ runnerId, cwd: projectPath, prompt: text, agentName: c.agentName })
      return
    }

    // 고를 게 여럿이면 선택 UI 를 띄우고 멈춘다
    setPendingPick(text)
  }

  /**
   * 체크포인트 인계. 세션 ID 가 아니라 텍스트를 넘기므로
   * 실행 환경과 에이전트를 바꿔서 시작할 수 있다.
   */
  async function handoff(body: string, runnerId: string, agent?: string): Promise<void> {
    const path = checkpoint?.projectPath ?? active
    if (!path) return

    setCheckpoint(undefined)
    setActiveSession(undefined) // 새 세션으로 간다
    setNextRunnerId(runnerId)
    setPickedAgent(agent)
    await startFreshSession({ runnerId, cwd: path, prompt: body, agentName: agent })
  }

  const commands = useWorkspaceCommands({
    selected,
    agents,
    activeProjectPath: active,
    artifactsOpen,
    railOpen,
    theme,
    activeRunner,
    approvals,
    running,
    projects,
    sessions,
    searchSessions: paletteSessions,
    onOpenFoundSession: (session) => void openFoundSession(session),
    onNewSession: newSession,
    onCheckpoint: (sessionId) => {
      void window.api.buildCheckpoint(sessionId).then((draft) => draft && setCheckpoint(draft))
    },
    onShowOverview: () => setScreen('overview'),
    onSelectAgent: (name?: string) => void changeSessionAgent(name),
    onNewAgent: (projectPath) => setEditing({ agent: emptyAgent(projectPath), isNew: true }),
    onDeleteSession: (session) => {
      setSessionDeleteError(undefined)
      setConfirmDelSession(session)
    },
    onToggleArtifacts: toggleArtifacts,
    onToggleRail: toggleRail,
    onToggleTheme: toggleTheme,
    onPickFolder: () => void pickFolder(),
    onChooseRunner: () => setPendingPick(''),
    onJump: (sessionId, projectPath) => void jumpTo(sessionId, projectPath),
    onSelectProject: selectProject,
    onOpenSession: (sessionId) => void openSession(sessionId),
  })

  return (
    <div
      className={`grid h-full min-w-0 overflow-hidden bg-base text-text ${
        artifactResizing
          ? ''
          : 'transition-[grid-template-columns,grid-template-rows] duration-200 ease-out motion-reduce:transition-none'
      }`}
      style={{
        gridTemplateColumns: portrait
          ? `${railWidth}px 1fr`
          : `${railWidth}px 1fr ${artifactsOpen ? artifactWidth : 40}px`,
        // 세로는 Artifact 가 탭 바로 아래 칸을 쓴다. 높이를 여기서 정해야
        // 여닫을 때 값이 이어져 전환이 걸린다 — auto 로 두면 툭 끊긴다.
        gridTemplateRows: portrait ? `auto ${artifactHeight}px 1fr auto` : 'auto 1fr auto',
      }}
    >
      {/* ── Rail ─────────────────────────────────── */}
      <aside
        className={`${areas.rail} flex flex-col overflow-y-auto overflow-x-hidden border-r border-surface0 bg-mantle ${
          railOpen ? 'gap-3.5 p-2.5' : 'items-center gap-2.5 px-1.5 py-2.5'
        }`}
      >
        <div className={railOpen ? 'flex items-center gap-2 px-1 pt-1' : 'flex flex-col items-center gap-1'}>
          <img
            src={theme === 'light' ? puppeteerLightIcon : puppeteerDarkIcon}
            alt=""
            className="h-6 w-6 shrink-0 rounded-md"
          />
          {railOpen && <span className="flex-1 truncate text-sm font-semibold">Puppeteer</span>}
          <button
            onClick={() => setSettingsOpen(true)}
            title="설정"
            className="relative rounded-md p-1 text-overlay1 hover:bg-surface0 hover:text-text"
          >
            <Settings2 className="h-4 w-4" />
            {(appUpdate?.phase === 'available' || appUpdate?.phase === 'downloaded') && (
              <span className="absolute right-0 top-0 h-1.5 w-1.5 rounded-full bg-mauve ring-2 ring-mantle" />
            )}
          </button>
          <button
            onClick={toggleRail}
            title={railOpen ? '사이드바 접기' : '사이드바 펼치기'}
            aria-label={railOpen ? '사이드바 접기' : '사이드바 펼치기'}
            aria-expanded={railOpen}
            className="rounded-md p-1 text-overlay1 hover:bg-surface0 hover:text-text"
          >
            {railOpen ? (
              <PanelLeftClose className="h-4 w-4" />
            ) : (
              <PanelLeftOpen className="h-4 w-4" />
            )}
          </button>
        </div>

        {/* 접힌 레일은 전부 아이콘뿐이라 묶음 사이에 선이 없으면 한 줄로 읽힌다 */}
        {!railOpen && <span className="h-px w-6 shrink-0 bg-surface0" />}

        <div className={`flex w-full flex-col ${railOpen ? 'gap-0.5' : 'items-center gap-1'}`}>
          {RAIL_SCREENS.map(({ id, label, icon: Icon, tone }) => {
            const current = screen === id
            return (
              <button
                key={id}
                onClick={() => setScreen(id)}
                title={railOpen ? undefined : label}
                aria-label={label}
                className={`flex items-center rounded-md text-sm ${
                  railOpen ? 'gap-2 px-2 py-1.5' : 'justify-center p-2'
                } ${current ? 'bg-surface0 text-text' : 'text-subtext1 hover:bg-surface0/50'}`}
              >
                <Icon className={`h-4 w-4 ${tone}`} />
                {railOpen && label}
                {railOpen && id === 'agents' && agents.length > 0 && (
                  <span className="ml-auto text-[11px] text-overlay1">{agents.length}</span>
                )}
              </button>
            )
          })}
        </div>

        {!railOpen && <span className="h-px w-6 shrink-0 bg-surface0" />}

        <WorkspaceLists
          collapsed={!railOpen}
          activeProjectPath={active}
          activeSessionId={activeSession}
          approvals={approvals}
          projects={projects}
          runners={runners}
          running={running}
          onDropProject={setConfirmDrop}
          onExpandRail={() => setRail(true)}
          onJump={jumpTo}
          onOpenApproval={openApproval}
          onPickFolder={pickFolder}
          onRenameProject={renameProject}
          onSetProjectWorktreeMode={setProjectWorktreeMode}
          onRelinkProject={relinkProject}
          onReorderProjects={reorderProjects}
          onSelectProject={selectProject}
        />

        <UsageSummary
          collapsed={!railOpen}
          cost={cost}
          limits={limits}
          stale={limitStale}
          sessionCost={view.cost}
          sessionTokens={view.tokens}
          onExpandRail={() => setRail(true)}
        />
      </aside>

      {/* ── Session Tabs ─────────────────────────── */}
      {!showHome && active && (
        <SessionHeader
          area={areas.header}
          tabBarRef={tabBarRef}
          activeSessionId={activeSession}
          visibleTabs={visibleTabs}
          overflowTabs={overflowTabs}
          allSessions={sessions}
          hiddenSessions={hiddenSessions}
          running={running}
          approvals={approvals}
          tabMenuOpen={tabMenu}
          onToggleTabMenu={() => setTabMenu((open) => !open)}
          onCloseTabMenu={() => setTabMenu(false)}
          onNewSession={newSession}
          onOpenSession={(sessionId) => void openSession(sessionId)}
          onRenameSession={renameSession}
          onReorderSessions={reorderSessions}
          onHideSession={hideSession}
          onRestoreSession={restoreHiddenSession}
          onDeleteSession={(session) => {
            setSessionDeleteError(undefined)
            setConfirmDelSession(session)
          }}
          selectedSession={selected}
          onOpenWorktree={setWorktreeOpen}
          onCheckpoint={(sessionId) => {
            void window.api.buildCheckpoint(sessionId).then((draft) => draft && setCheckpoint(draft))
          }}
        />
      )}

      {/* ── Conversation / Overview / Agents ─────── */}
      {showHome ? (
        <main className={`${areas.home} min-h-0 overflow-hidden`}>
          {showSkills ? (
            <SkillsScreen projects={projects} agents={agents} />
          ) : showMemory ? (
            <MemoryScreen />
          ) : showAgents ? (
            <AgentsScreen
              agents={agents}
              projects={projects}
              runner={routerRunner}
              runnerMissingReason={
                usableRunners.length > 0
                  ? '자동 라우팅에는 Claude CLI가 필요합니다'
                  : '실행 가능한 CLI를 찾지 못했습니다'
              }
              routeCwd={active || projects[0]?.path}
              onRunAgent={runRouted}
              onEdit={(a) => setEditing({ agent: a, isNew: false })}
              onNew={() => setEditing({ agent: emptyAgent(active), isNew: true })}
              onImport={() => setImporting(true)}
              onReload={() => void reloadAgents()}
            />
          ) : (
            <Overview
              running={running}
              approvals={approvals}
              runners={usableRunners}
              defaultRunnerId={defaultRunnerId}
              statusLabel={(st) => STATUS[st]}
              onOpenProject={selectProject}
              onOpenSession={(id, path) => void jumpTo(id, path)}
              onOpenApproval={(approval) => void openApproval(approval)}
            />
          )}
        </main>
      ) : (
      <main
        ref={scrollRef}
        onScroll={(event) => {
          const target = event.currentTarget
          const following = isFollowingBottom(target)
          followingBottomRef.current = following
          setScrolled(target.scrollTop > 8)
          setShowScrollToBottom(!following)
        }}
        onWheel={() => window.dispatchEvent(new Event('workspace:user-interaction'))}
        onTouchMove={() => window.dispatchEvent(new Event('workspace:user-interaction'))}
        className={`${areas.conversation} flex min-w-0 flex-col overflow-y-auto overflow-x-hidden px-5 py-4 [overflow-wrap:anywhere]`}
      >
        {/* 위로 스크롤됐을 때만 페이드를 띄운다. 항상 띄우면 첫 메시지를 가린다. */}
        <div
          className={`pointer-events-none sticky -top-4 z-10 -mb-9 h-9 shrink-0 bg-gradient-to-b from-base via-base/85 to-transparent transition-opacity duration-200 ${
            scrolled ? 'opacity-100' : 'opacity-0'
          }`}
        />

        {conversationSearch.open && (
          <ConversationSearch
            query={conversationSearch.query}
            count={conversationSearch.count}
            index={conversationSearch.index}
            focusSignal={searchFocus}
            onQuery={conversationSearch.setQuery}
            onNext={conversationSearch.next}
            onPrevious={conversationSearch.previous}
            onClose={conversationSearch.close}
          />
        )}

        {isEmpty && (
          <div className="flex flex-1 items-center justify-center">
            <p className="text-sm text-overlay1">
              {active ? '아래에 지시를 입력하세요' : '왼쪽에서 프로젝트 폴더를 추가하세요'}
            </p>
          </div>
        )}

        <div className="space-y-2.5">
          {/* 대화 이미지의 상대 경로는 세션이 실제로 일하는 폴더(worktree) 기준이다 */}
          <MarkdownBaseContext.Provider value={selected?.worktree?.path ?? active}>
            <ConversationEntries
              view={view}
              waitingRunIds={myApprovals.flatMap((approval) => (approval.runId ? [approval.runId] : []))}
              selectedArtifact={selectedArtifact}
              onSelectArtifact={focusArtifact}
              onOpenMemory={() => setScreen('memory')}
            />
          </MarkdownBaseContext.Provider>

          {busy && (
            <div className="flex items-center gap-2 px-0.5 text-[12px] text-subtext0">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-sky" />
              {view.status ? STATUS[view.status].label : '시작 중'}
            </div>
          )}

          {myApprovals.map((approval, index) => (
            <ApprovalCard
              key={approval.id}
              approval={approval}
              shortcutsActive={index === myApprovals.length - 1}
              onDecide={decide}
            />
          ))}

          {view.status === 'auth-required' && (
            <div className="rounded-lg border border-yellow/50 bg-yellow/5 p-3.5">
              <div className="mb-2 flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-yellow" />
                <span className="text-sm font-semibold text-text">로그인이 필요합니다</span>
              </div>
              <div className="mb-2.5 text-[12px] text-subtext1">
                이 실행 환경의 CLI가 인증되지 않았습니다. 앱 안에서 로그인한 뒤 같은 지시를 다시 보낼 수 있습니다.
              </div>
              <button
                type="button"
                onClick={() => setLoginRequest({ runnerId: selected?.runnerId ?? activeRunnerId, retry: true })}
                className="flex items-center gap-1.5 rounded-md bg-yellow/20 px-3 py-1.5 text-[12px] font-medium text-yellow hover:bg-yellow/30"
              >
                <KeyRound className="h-3.5 w-3.5" /> 앱에서 로그인
              </button>
            </div>
          )}

          {view.statusReason && view.status === 'failed' && (
            <div className="flex gap-2 rounded-lg border border-red/50 bg-red/5 p-3.5 text-[12px] text-red">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span className="whitespace-pre-wrap">{view.statusReason}</span>
            </div>
          )}
        </div>
      </main>
      )}

      {!showHome && showScrollToBottom && (
        <button
          type="button"
          onClick={openInlineApprovals}
          title="하단 승인 요청 보기"
          aria-label={`승인 요청 ${myApprovals.length}개 보기`}
          className={`${areas.conversation} z-20 mb-14 mr-3 self-end justify-self-end items-center gap-1.5 rounded-full border border-peach/40 bg-mantle/95 px-3 py-1.5 text-[11px] font-medium text-peach shadow-lg backdrop-blur transition hover:-translate-y-0.5 hover:bg-peach/10 ${myApprovals.length > 0 ? 'flex' : 'hidden'}`}
        >
          <ShieldAlert className="h-3.5 w-3.5" /> 승인 요청 {myApprovals.length}
        </button>
      )}

      {!showHome && showScrollToBottom && (
        <button
          type="button"
          onClick={() => {
            followingBottomRef.current = true
            scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
          }}
          title="대화 맨 아래로"
          aria-label="대화 맨 아래로"
          className={`${areas.conversation} z-20 mb-3 mr-3 flex h-8 w-8 self-end justify-self-end items-center justify-center rounded-full border border-surface1 bg-mantle/95 text-subtext0 shadow-lg backdrop-blur transition hover:-translate-y-0.5 hover:bg-surface0 hover:text-text`}
        >
          <ArrowDown className="h-4 w-4" />
        </button>
      )}

      {/* ── Artifacts ────────────────────────────── */}
      {!showHome && (
        <ArtifactSidebar
          area={areas.artifact}
          layout={layout}
          open={artifactsOpen}
          width={artifactWidth}
          maxWidth={artifactCeiling}
          onResizingChange={setArtifactResizing}
          setWidth={setArtifactW}
          setHeight={setArtifactH}
          view={view}
          changes={changes}
          selectedId={selectedArtifact}
          focusArtifactRequest={artifactFocusRequest}
          onSelect={setSelectedArtifact}
          onOpenDiff={openDiff}
          sessionId={selected?.id}
          worktree={selected?.worktree}
          onManageWorktree={() => {
            if (selected?.worktree) setWorktreeOpen(selected.id)
          }}
          onToggle={toggleArtifacts}
          rootPath={selected?.worktree?.path ?? active}
        />
      )}

      {/* ── Prompt ───────────────────────────────── */}
      {!showHome && (
        <SessionComposer
          ref={taRef}
          area={areas.composer}
          active={Boolean(active)}
          activeSessionId={activeSession}
          attachments={attachments}
          busy={busy}
          historyKey={active ?? 'workspace'}
          promptHistory={view.entries
            .filter((entry) => entry.kind === 'user')
            .map((entry) => entry.text)}
          runningSessionIds={running.map(({ id }) => id)}
          slashCommands={slashCommands}
          runners={usableRunners}
          showRunnerPicker={pendingPick !== undefined && !runnerLocked}
          activeRunner={activeRunner}
          runnerLocked={runnerLocked}
          agentName={agentName}
          agents={usableAgents}
          approvalMode={selected?.approvalMode ?? 'ask'}
          approvalLocked={Boolean(selected)}
          commitNotice={
            commitNotice?.kind === 'notice'
              ? {
                  id: commitNotice.id,
                  title: commitNotice.title,
                  text: commitNotice.text,
                  status: commitNotice.title === '자동 커밋·병합 완료' ? 'success' : 'warning',
                }
              : undefined
          }
          onAnnotate={setAnnotating}
          onAttachFiles={attachFiles}
          onChooseRunner={chooseRunner}
          onRefreshRunners={redetectRunners}
          onSelectAgent={(name) => void changeSessionAgent(name)}
          onEditAgent={(agent) => {
            setEditing({ agent, isNew: false })
          }}
          onNewAgent={() => {
            setEditing({ agent: emptyAgent(active), isNew: true })
          }}
          model={selected?.model ?? pendingModel ?? null}
          appliedModel={view.meta?.model}
          onChangeApprovalMode={changeSessionApprovalMode}
          onChangeModel={changeSessionModel}
          onRemoveAttachment={(index) =>
            setAttachments((current) => current.filter((_, itemIndex) => itemIndex !== index))
          }
          onStop={(sessionId) => window.api.stopSession(sessionId)}
          onSubmit={(text) => void submitOrRoute(text)}
          onSubmitToSession={submitToSession}
        />
      )}

      {routeConfirm && (
        <AgentRouteConfirm
          instruction={routeConfirm.text}
          result={routeConfirm.result}
          routing={!routeConfirm.result}
          onStart={(agent) => void startRouted(agent)}
          onCancel={() => setRouteConfirm(undefined)}
        />
      )}

      {paletteOpen && (
        <CommandPalette commands={commands} onClose={() => setPaletteOpen(false)} />
      )}

      <WorkspaceDialogs
        confirmDrop={confirmDrop}
        onConfirmDrop={(projectPath) => void dropProject(projectPath)}
        onCancelDrop={() => setConfirmDrop(undefined)}
        confirmDelete={confirmDelSession}
        deleteError={sessionDeleteError}
        running={running}
        onConfirmDelete={(sessionId) => void removeSession(sessionId)}
        onCancelDelete={() => {
          setSessionDeleteError(undefined)
          setConfirmDelSession(undefined)
        }}
        checkpoint={checkpoint}
        runners={usableRunners}
        agents={agents}
        onCloseCheckpoint={() => setCheckpoint(undefined)}
        onHandoff={(body, runnerId, nextAgentName) =>
          void handoff(body, runnerId, nextAgentName)
        }
        worktreeSession={
          worktreeOpen && selected?.id === worktreeOpen && selected.worktree ? selected : undefined
        }
        onWorktreeChanged={() => {
          if (commitNotice?.kind === 'notice' && commitNotice.title === '커밋·병합 검토 필요') {
            setDismissedCommitNotices((current) => new Set(current).add(commitNotice.id))
            if (activeSession) dismissWorktreeReviewNotices(activeSession)
          }
          void refresh(active)
        }}
        onCloseWorktree={() => setWorktreeOpen(undefined)}
      />

      <AppOverlays
        settingsOpen={settingsOpen}
        theme={theme}
        notify={notify}
        runners={usableRunners}
        defaultRunnerId={defaultRunnerId}
        worktreeIntegrationMode={worktreeIntegrationMode}
        appUpdate={appUpdate}
        hasRunningSessions={running.length > 0}
        onToggleTheme={toggleTheme}
        onToggleNotify={setNotify}
        onDefaultRunnerChange={changeDefaultRunner}
        onWorktreeIntegrationModeChange={changeWorktreeIntegrationMode}
        onCloseSettings={() => setSettingsOpen(false)}
        onOpenLogin={() => {
          setSettingsOpen(false)
          setLoginRequest({ runnerId: defaultRunnerId })
        }}
        importing={importing}
        projects={projects}
        agents={agents}
        onCloseImport={() => setImporting(false)}
        onImported={() => {
          setImporting(false)
          void reloadAgents()
        }}
        editing={editing}
        onCloseEditor={() => setEditing(undefined)}
        onAgentSaved={(savedAgent) => {
          setEditing(undefined)
          void changeSessionAgent(savedAgent.name)
          void reloadAgents()
        }}
        onAgentDeleted={(name) => {
          setEditing(undefined)
          if (agentName === name) void changeSessionAgent(undefined)
          void reloadAgents()
        }}
        annotating={annotating}
        attachments={attachments}
        onCancelAnnotation={() => setAnnotating(undefined)}
        onSaveAnnotation={(index, url) => void saveAnnotation(index, url)}
        dragOver={dragOver}
      />

      {loginRequest && (
        <LoginDialog
          runners={usableRunners}
          initialRunnerId={loginRequest.runnerId}
          root={active ?? undefined}
          onClose={() => setLoginRequest(undefined)}
          onRetry={
            loginRequest.retry
              ? () => {
                  const last = view.entries.filter((entry) => entry.kind === 'user').at(-1)?.text
                  if (last) submit(last)
                }
              : undefined
          }
        />
      )}

      <SessionCompletionToasts
        items={completionToasts}
        projects={projects}
        onDismiss={dismissCompletionToast}
        onOpen={async (session) => {
          dismissCompletionToast(session.id)
          await jumpTo(session.id, session.projectPath)
        }}
      />
    </div>
  )
}
