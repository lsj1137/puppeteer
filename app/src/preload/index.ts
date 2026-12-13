import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import type {
  AgentDef,
  ApprovalDecision,
  ApprovalMode,
  ApprovalRequest,
  ChangedFile,
  GitHistoryEntry,
  CostTotals,
  RateLimitInfo,
  ProjectStat,
  ProjectRelinkResult,
  ProjectWorktreeModeResult,
  ProjectFileEntry,
  ProjectFilePreview,
  DetectedRunner,
  RouteResult,
  FetchedAgent,
  UpdateCheck,
  MemoryEntry,
  MemoryEdit,
  MemoryProposal,
  CliUpdatePlan,
  CliUpdateResult,
  ModelChoices,
  SkillDef,
  SkillImportPreview,
  CheckpointDraft,
  RunningSession,
  SessionEvent,
  SessionDeleteResult,
  StoredEvent,
  StoredProject,
  AuthStatus,
  LoginOptions,
  TerminalEvent,
  TerminalInfo,
  TerminalShell,
  TerminalSnapshot,
  ReportFacts,
  StoredSession,
  WorktreeCommitResult,
  WorktreeCleanupResult,
  WorktreeConflictFile,
  WorktreeConflictResolverRequest,
  WorktreeMergeResult,
  WorktreeRebaseResult,
  WorktreeRebaseStrategy,
  WorktreeResolvedFile,
  WorktreeStatus,
  WorktreeIntegrationMode,
} from '@shared/session'
import type { AppUpdateState } from '@shared/app-update'

export interface SessionEventEnvelope {
  sessionId: string
  /** 이벤트를 낸 run. 비어 있으면 Lead run이다. */
  runId?: string
  /** DB 이벤트 id. 복원 중에 도착한 이벤트가 DB 기록과 겹치는지 가리는 데 쓴다. */
  eventId?: number
  event: SessionEvent
}

export interface StartSessionArgs {
  runner: DetectedRunner
  cwd: string
  prompt: string
  resumeCliSessionId?: string
  /** 첨부 이미지의 호스트 경로 목록 */
  attachments?: string[]
  /** 적용할 Project Agent 이름 */
  agentName?: string
  /** 이 세션에 쓸 모델. 비어 있으면 Agent 지정값이나 CLI 기본을 쓴다. */
  model?: string | null
  /** 새 세션을 전용 worktree 에서 격리할지. 생략하면 기본으로 격리한다. */
  isolate?: boolean
  /** 이어서 지시하는 경우 기존 세션 id (새 세션을 만들지 않는다) */
  continueSessionId?: string
}

const api = {
  /** 드래그한 파일의 실제 경로. 렌더러의 File 에는 경로가 없다(Electron 32+ 는 webUtils 로만 얻는다). */
  pathForFile: (file: File): string => webUtils.getPathForFile(file),
  appUpdateState: (): Promise<AppUpdateState> => ipcRenderer.invoke('app-update:state'),
  checkAppUpdate: (): Promise<AppUpdateState> => ipcRenderer.invoke('app-update:check'),
  downloadAppUpdate: (): Promise<AppUpdateState> => ipcRenderer.invoke('app-update:download'),
  installAppUpdate: (): Promise<void> => ipcRenderer.invoke('app-update:install'),
  onAppUpdateState: (cb: (state: AppUpdateState) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, state: AppUpdateState): void => cb(state)
    ipcRenderer.on('app-update:state', listener)
    return () => ipcRenderer.off('app-update:state', listener)
  },

  detectRunners: (): Promise<DetectedRunner[]> => ipcRenderer.invoke('runner:detect'),

  pickProject: (): Promise<string | undefined> => ipcRenderer.invoke('project:pick'),

  listProjects: (): Promise<StoredProject[]> => ipcRenderer.invoke('project:list'),
  reorderProjects: (paths: string[]): Promise<void> => ipcRenderer.invoke('project:reorder', paths),
  renameProject: (path: string, alias: string): Promise<StoredProject | undefined> =>
    ipcRenderer.invoke('project:rename', path, alias),
  setProjectWorktreeMode: (
    path: string,
    mode: WorktreeIntegrationMode,
  ): Promise<ProjectWorktreeModeResult> => ipcRenderer.invoke('project:setWorktreeMode', path, mode),
  relinkProject: (path: string): Promise<ProjectRelinkResult> =>
    ipcRenderer.invoke('project:relink', path),
  removeProject: (path: string): Promise<void> => ipcRenderer.invoke('project:remove', path),
  setProjectRunner: (path: string, runnerId: string): Promise<void> =>
    ipcRenderer.invoke('project:setRunner', path, runnerId),

  listSessions: (projectPath: string): Promise<StoredSession[]> =>
    ipcRenderer.invoke('session:list', projectPath),
  listHiddenSessions: (projectPath: string): Promise<StoredSession[]> =>
    ipcRenderer.invoke('session:listHidden', projectPath),
  /** 모든 프로젝트의 세션(숨긴 것 포함). 명령 팔레트의 제목 검색용 */
  listAllSessions: (): Promise<StoredSession[]> => ipcRenderer.invoke('session:listAll'),
  reorderSessions: (projectPath: string, ids: string[]): Promise<void> =>
    ipcRenderer.invoke('session:reorder', projectPath, ids),
  setSessionHidden: (sessionId: string, hidden: boolean): Promise<StoredSession | undefined> =>
    ipcRenderer.invoke('session:setHidden', sessionId, hidden),
  getSession: (sessionId: string): Promise<StoredSession | undefined> =>
    ipcRenderer.invoke('session:get', sessionId),
  renameSession: (sessionId: string, title: string): Promise<StoredSession | undefined> =>
    ipcRenderer.invoke('session:rename', sessionId, title),
  setSessionApprovalMode: (sessionId: string, mode: ApprovalMode): Promise<StoredSession | undefined> =>
    ipcRenderer.invoke('session:setApprovalMode', sessionId, mode),
  setSessionAgent: (sessionId: string, agentName: string | null): Promise<StoredSession | undefined> =>
    ipcRenderer.invoke('session:setAgent', sessionId, agentName),
  setSessionModel: (sessionId: string, model: string | null): Promise<StoredSession | undefined> =>
    ipcRenderer.invoke('session:setModel', sessionId, model),
  listModels: (runner: DetectedRunner): Promise<ModelChoices> =>
    ipcRenderer.invoke('model:list', runner),
  cliUpdatePlan: (runner: DetectedRunner): Promise<CliUpdatePlan> =>
    ipcRenderer.invoke('cli:updatePlan', runner),
  updateCli: (runner: DetectedRunner): Promise<CliUpdateResult> =>
    ipcRenderer.invoke('cli:update', runner),
  listEvents: (sessionId: string): Promise<StoredEvent[]> =>
    ipcRenderer.invoke('session:events', sessionId),
  listOpenApprovals: (): Promise<ApprovalRequest[]> => ipcRenderer.invoke('approval:open'),
  listRunningSessions: (): Promise<RunningSession[]> => ipcRenderer.invoke('session:running'),
  costTotals: (): Promise<CostTotals> => ipcRenderer.invoke('cost:totals'),
  rateLimit: (): Promise<RateLimitInfo | undefined> => ipcRenderer.invoke('usage:rateLimit'),
  onRateLimit: (cb: (info: RateLimitInfo) => void): (() => void) => {
    const h = (_e: IpcRendererEvent, info: RateLimitInfo): void => cb(info)
    ipcRenderer.on('usage:rateLimit', h)
    return () => ipcRenderer.removeListener('usage:rateLimit', h)
  },
  setNotifyEnabled: (v: boolean): Promise<void> => ipcRenderer.invoke('notify:setEnabled', v),
  worktreeIntegrationMode: (): Promise<WorktreeIntegrationMode> =>
    ipcRenderer.invoke('worktree:integrationMode'),
  setWorktreeIntegrationMode: (mode: WorktreeIntegrationMode): Promise<void> =>
    ipcRenderer.invoke('worktree:setIntegrationMode', mode),
  /** 보조 Agent 를 다른 모델(Claude ↔ Codex)에 맡길 수 있는 프로젝트 */
  crossProviderProjects: (): Promise<string[]> => ipcRenderer.invoke('delegation:crossProjects'),
  setCrossProviderProjects: (paths: string[]): Promise<void> =>
    ipcRenderer.invoke('delegation:setCrossProjects', paths),
  /** 알림을 눌러 들어온 경우 그 세션으로 이동 */
  onNotifyJump: (cb: (j: { sessionId: string; cwd: string }) => void): (() => void) => {
    const h = (_e: IpcRendererEvent, j: { sessionId: string; cwd: string }): void => cb(j)
    ipcRenderer.on('notify:jump', h)
    return () => ipcRenderer.removeListener('notify:jump', h)
  },

  /** 전역 라이브러리의 에이전트 전부 */
  listAgents: (): Promise<AgentDef[]> => ipcRenderer.invoke('agent:list'),
  /** 아직 라이브러리로 안 옮긴 프로젝트 파일들 (가져오기 후보) */
  scanProjectAgents: (projectPath: string): Promise<AgentDef[]> =>
    ipcRenderer.invoke('agent:scan', projectPath),
  saveAgent: (agent: AgentDef): Promise<string> => ipcRenderer.invoke('agent:save', agent),
  deleteAgent: (name: string): Promise<void> => ipcRenderer.invoke('agent:delete', name),
  importAgent: (projectPath: string, name: string): Promise<AgentDef | undefined> =>
    ipcRenderer.invoke('agent:import', projectPath, name),
  exportAgent: (
    name: string,
    projectPath: string,
    format: 'claude-agent' | 'codex-skill' = 'claude-agent',
  ): Promise<string | undefined> => ipcRenderer.invoke('agent:export', name, projectPath, format),
  exportAgentAnywhere: (
    name: string,
    format: 'claude-agent' | 'codex-skill' = 'claude-agent',
  ): Promise<string | undefined> => ipcRenderer.invoke('agent:exportAnywhere', name, format),
  fetchAgentFromUrl: (url: string): Promise<FetchedAgent> =>
    ipcRenderer.invoke('agent:fetchUrl', url),
  fetchAgentFromFile: (): Promise<FetchedAgent | undefined> => ipcRenderer.invoke('agent:fetchFile'),
  checkAgentUpdate: (name: string): Promise<UpdateCheck> =>
    ipcRenderer.invoke('agent:checkUpdate', name),
  applyAgentUpdate: (
    name: string,
    opts: { tools?: string[]; model?: string | null },
  ): Promise<AgentDef | undefined> => ipcRenderer.invoke('agent:applyUpdate', name, opts),
  dropWorktree: (sessionId: string, force: boolean): Promise<WorktreeCleanupResult> =>
    ipcRenderer.invoke('session:dropWorktree', sessionId, force),
  worktreeStatus: (sessionId: string): Promise<WorktreeStatus | undefined> =>
    ipcRenderer.invoke('session:worktreeStatus', sessionId),
  worktreeDiff: (sessionId: string): Promise<string> =>
    ipcRenderer.invoke('session:worktreeDiff', sessionId),
  worktreeConflictFile: (
    sessionId: string,
    path: string,
  ): Promise<WorktreeConflictFile | undefined> =>
    ipcRenderer.invoke('session:worktreeConflictFile', sessionId, path),
  openWorktreeConflictResolver: (sessionId: string, files: string[]): Promise<string> =>
    ipcRenderer.invoke('session:openWorktreeConflictResolver', sessionId, files),
  conflictResolverRequest: (
    token: string,
  ): Promise<WorktreeConflictResolverRequest | undefined> =>
    ipcRenderer.invoke('session:conflictResolverRequest', token),
  resolveWorktreeConflicts: (
    sessionId: string,
    files: WorktreeResolvedFile[],
  ): Promise<WorktreeRebaseResult> =>
    ipcRenderer.invoke('session:resolveWorktreeConflicts', sessionId, files),
  onWorktreeResolved: (cb: (sessionId: string) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, sessionId: string): void => cb(sessionId)
    ipcRenderer.on('worktree:resolved', listener)
    return () => ipcRenderer.off('worktree:resolved', listener)
  },
  onWorktreeRebaseAborted: (cb: (sessionId: string) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, sessionId: string): void => cb(sessionId)
    ipcRenderer.on('worktree:rebaseAborted', listener)
    return () => ipcRenderer.off('worktree:rebaseAborted', listener)
  },
  commitWorktree: (sessionId: string, message: string): Promise<WorktreeCommitResult> =>
    ipcRenderer.invoke('session:commitWorktree', sessionId, message),
  rebaseWorktree: (
    sessionId: string,
    strategy?: WorktreeRebaseStrategy,
  ): Promise<WorktreeRebaseResult> => ipcRenderer.invoke('session:rebaseWorktree', sessionId, strategy),
  mergeWorktree: (sessionId: string): Promise<WorktreeMergeResult> =>
    ipcRenderer.invoke('session:mergeWorktree', sessionId),
  buildCheckpoint: (sessionId: string): Promise<CheckpointDraft | undefined> =>
    ipcRenderer.invoke('checkpoint:build', sessionId),
  listMemories: (): Promise<MemoryEntry[]> => ipcRenderer.invoke('memory:list'),
  readMemory: (id: string): Promise<string> => ipcRenderer.invoke('memory:read', id),
  saveMemory: (id: string, content: string): Promise<boolean> =>
    ipcRenderer.invoke('memory:save', id, content),
  promoteMemoryToGlobal: (
    sourceId: string,
    targetId: string,
    content: string,
  ): Promise<{ ok: boolean; added?: boolean; message?: string }> =>
    ipcRenderer.invoke('memory:promoteGlobal', sourceId, targetId, content),
  memoryHistory: (entryId?: string): Promise<MemoryEdit[]> =>
    ipcRenderer.invoke('memory:history', entryId),
  memoryProposals: (): Promise<MemoryProposal[]> => ipcRenderer.invoke('memory:proposals'),
  approveMemoryProposal: (id: number): Promise<boolean> =>
    ipcRenderer.invoke('memory:proposal:approve', id),
  rejectMemoryProposal: (id: number): Promise<void> =>
    ipcRenderer.invoke('memory:proposal:reject', id),
  listSkills: (): Promise<SkillDef[]> => ipcRenderer.invoke('skill:list'),
  importSkillFromFile: (): Promise<SkillImportPreview | undefined> =>
    ipcRenderer.invoke('skill:importFile'),
  saveSkill: (skill: SkillDef): Promise<SkillDef> => ipcRenderer.invoke('skill:save', skill),
  moveSkill: (previous: SkillDef, next: SkillDef): Promise<SkillDef> =>
    ipcRenderer.invoke('skill:move', previous, next),
  exportSkill: (skill: SkillDef): Promise<boolean> => ipcRenderer.invoke('skill:export', skill),
  deleteSkill: (skill: SkillDef): Promise<void> => ipcRenderer.invoke('skill:delete', skill),
  routeInstruction: (instruction: string, runner: DetectedRunner, cwd: string): Promise<RouteResult> =>
    ipcRenderer.invoke('agent:route', instruction, runner, cwd),
  overviewStats: (): Promise<{
    projects: ProjectStat[]
    recent: StoredSession[]
    cost: CostTotals
  }> => ipcRenderer.invoke('overview:stats'),
  /** 기간으로 거른 세션. 구간은 반열림(`from ≤ 시작 시각 < to`)이다. */
  overviewSessions: (from: number, to: number, projectPath?: string): Promise<StoredSession[]> =>
    ipcRenderer.invoke('overview:sessions', from, to, projectPath),
  /** 기간 세션에서 뽑은 사실 번들. 모델을 거치지 않은 원본이다. */
  reportFacts: (
    from: number,
    to: number,
    rangeLabel: string,
    projectPath?: string,
  ): Promise<ReportFacts> =>
    ipcRenderer.invoke('report:facts', from, to, rangeLabel, projectPath),
  /** 세션을 만들지 않고 CLI 를 한 번만 돌려 보고서 본문을 받는다. */
  generateReport: (
    userPrompt: string,
    facts: string,
    runner: DetectedRunner,
    cwd: string,
    model?: string,
  ): Promise<{ ok: boolean; text: string }> =>
    ipcRenderer.invoke('report:generate', userPrompt, facts, runner, cwd, model),
  /** 저장 위치를 사용자가 고른다. 취소하면 `undefined`. */
  saveReport: (text: string, defaultName: string): Promise<string | undefined> =>
    ipcRenderer.invoke('report:save', text, defaultName),
  revealProject: (path: string): Promise<string> => ipcRenderer.invoke('project:reveal', path),
  listProjectFiles: (path: string): Promise<ProjectFileEntry[]> =>
    ipcRenderer.invoke('project:files', path),
  isGitRepository: (path: string): Promise<boolean> => ipcRenderer.invoke('project:isGit', path),
  gitHistory: (path: string, limit = 50): Promise<GitHistoryEntry[]> =>
    ipcRenderer.invoke('project:gitHistory', path, limit),
  readProjectFile: (root: string, path: string): Promise<ProjectFilePreview> =>
    ipcRenderer.invoke('project:readFile', root, path),
  listChanges: (sessionId: string): Promise<ChangedFile[]> =>
    ipcRenderer.invoke('session:changes', sessionId),
  fileDiff: (sessionId: string, path: string): Promise<string> =>
    ipcRenderer.invoke('session:diff', sessionId, path),
  saveAttachment: (projectPath: string, fileName: string, dataBase64: string): Promise<string> =>
    ipcRenderer.invoke('attachment:save', projectPath, fileName, dataBase64),

  startSession: (args: StartSessionArgs): Promise<string> =>
    ipcRenderer.invoke('session:start', args),

  stopSession: (id: string): Promise<void> => ipcRenderer.invoke('session:stop', id),
  deleteSession: (id: string): Promise<SessionDeleteResult> => ipcRenderer.invoke('session:delete', id),

  resolveApproval: (id: string, decision: ApprovalDecision, reason?: string): Promise<void> =>
    ipcRenderer.invoke('approval:resolve', id, decision, reason),

  /** 승인 요청 구독 */
  onApprovalRequest: (cb: (req: ApprovalRequest) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, req: ApprovalRequest): void => cb(req)
    ipcRenderer.on('approval:request', listener)
    return () => ipcRenderer.off('approval:request', listener)
  },
  onApprovalCleared: (cb: (id: string) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, id: string): void => cb(id)
    ipcRenderer.on('approval:cleared', listener)
    return () => ipcRenderer.off('approval:cleared', listener)
  },

  /** 세션 이벤트 구독. 반환값을 호출하면 구독 해제된다. */
  onSessionEvent: (cb: (envelope: SessionEventEnvelope) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, envelope: SessionEventEnvelope): void => cb(envelope)
    ipcRenderer.on('session:event', listener)
    return () => ipcRenderer.off('session:event', listener)
  },
  terminalShells: (): Promise<TerminalShell[]> => ipcRenderer.invoke('terminal:shells'),
  listTerminals: (root: string): Promise<TerminalInfo[]> => ipcRenderer.invoke('terminal:list', root),
  createTerminal: (root: string, shellId: string | undefined, cols: number, rows: number): Promise<TerminalInfo> =>
    ipcRenderer.invoke('terminal:create', root, shellId, cols, rows),
  terminalSnapshot: (id: string): Promise<TerminalSnapshot | undefined> => ipcRenderer.invoke('terminal:snapshot', id),
  writeTerminal: (id: string, data: string): void => ipcRenderer.send('terminal:write', id, data),
  resizeTerminal: (id: string, cols: number, rows: number): void => ipcRenderer.send('terminal:resize', id, cols, rows),
  closeTerminal: (id: string): Promise<void> => ipcRenderer.invoke('terminal:close', id),
  authStatus: (runnerId: string, root?: string): Promise<AuthStatus> => ipcRenderer.invoke('auth:status', runnerId, root),
  startLogin: (runnerId: string, root: string | undefined, options: LoginOptions, cols: number, rows: number): Promise<TerminalInfo> =>
    ipcRenderer.invoke('auth:login', runnerId, root, options, cols, rows),
  onTerminalEvent: (cb: (event: TerminalEvent) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, event: TerminalEvent): void => cb(event)
    ipcRenderer.on('terminal:event', listener)
    return () => ipcRenderer.off('terminal:event', listener)
  },
}

export type WorkspaceApi = typeof api

contextBridge.exposeInMainWorld('api', api)
