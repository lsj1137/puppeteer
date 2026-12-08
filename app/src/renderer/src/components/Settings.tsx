import { useEffect, useState } from 'react'
import { Bell, BellOff, Bot, Download, GitMerge, GitPullRequest, HelpCircle, ImagePlus, Keyboard, Maximize2, Moon, PanelBottom, PanelRight, RefreshCw, RotateCcw, Settings2, Sun, X, KeyRound } from 'lucide-react'
import type { DetectedRunner, StoredProject, WorktreeIntegrationMode } from '@shared/session'
import { runnerEnvironmentLabel } from '@shared/runner'
import type { AppUpdateState } from '@shared/app-update'
import { setLayoutPreference, useLayoutPreference } from '../hooks/use-layout-mode'

/** 라벨 옆 물음표. 설명은 평소엔 숨고 필요할 때만 나온다. */
function Hint({ text }: { text: string }): React.ReactElement {
  return (
    <span className="group/hint relative inline-flex align-middle">
      <button
        type="button"
        aria-label={text}
        className="text-overlay0 outline-none hover:text-subtext0 focus-visible:text-subtext0"
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute left-full top-1/2 z-10 ml-2 w-56 -translate-y-1/2 rounded-lg bg-crust px-2.5 py-1.5 text-[11px] leading-relaxed text-subtext1 opacity-0 shadow-lg ring-1 ring-surface1 transition-opacity duration-100 group-hover/hint:opacity-100 group-focus-within/hint:opacity-100 motion-reduce:transition-none"
      >
        {text}
      </span>
    </span>
  )
}

const PROVIDER_LABEL: Record<string, string> = {
  'claude-cli': 'Claude',
  'codex-cli': 'Codex',
  'gemini-cli': 'Gemini',
  'claude-agent-sdk': 'Claude (SDK)',
}

/** 앱 전역 설정. 흩어져 있던 토글을 한곳으로 모은다. */
export default function Settings({
  theme,
  onToggleTheme,
  notify,
  onToggleNotify,
  runners,
  defaultRunnerId,
  onDefaultRunnerChange,
  worktreeIntegrationMode,
  onWorktreeIntegrationModeChange,
  appUpdate,
  hasRunningSessions,
  onOpenLogin,
  onClose,
}: {
  theme: 'dark' | 'light'
  onToggleTheme: () => void
  notify: boolean
  onToggleNotify: (v: boolean) => void
  runners: DetectedRunner[]
  defaultRunnerId?: string
  onDefaultRunnerChange: (runnerId: string) => void
  worktreeIntegrationMode: WorktreeIntegrationMode
  onWorktreeIntegrationModeChange: (mode: WorktreeIntegrationMode) => void
  appUpdate?: AppUpdateState
  hasRunningSessions: boolean
  onOpenLogin: () => void
  onClose: () => void
}) {
  const [showHelp, setShowHelp] = useState(false)
  const layoutPreference = useLayoutPreference()

  const Row = ({
    label,
    hint,
    children,
  }: {
    label: string
    hint?: string
    children: React.ReactNode
  }): React.ReactElement => (
    <div className="grid grid-cols-[92px_1fr] items-start gap-x-4 py-2">
      <div className="flex items-center gap-1 pt-1 text-[12px] text-subtext0">
        <span>{label}</span>
        {hint && <Hint text={hint} />}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  )

  /** 두 갈래 선택 — 스위치보다 지금 무엇인지가 분명하다 */
  const Choice = ({
    on,
    onPick,
    children,
  }: {
    on: boolean
    onPick: () => void
    children: React.ReactNode
  }): React.ReactElement => (
    <button
      onClick={onPick}
      className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[12px] transition motion-reduce:transition-none ${
        on ? 'bg-mauve/20 text-mauve' : 'bg-base text-overlay1 hover:text-subtext0'
      }`}
    >
      {children}
    </button>
  )

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-crust/60 p-6 backdrop-blur-[2px]"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        if (showHelp) setShowHelp(false)
        else onClose()
      }}
    >
      <div className="flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-mantle shadow-2xl ring-1 ring-surface0">
        <div className="flex items-start gap-3 px-5 pb-1 pt-5">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-surface0">
            <Settings2 className="h-4 w-4 text-subtext0" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] uppercase tracking-[0.14em] text-overlay1">Puppeteer</div>
            <div className="mt-0.5 text-[17px] text-text">설정</div>
          </div>
          <button
            onClick={onClose}
            title="닫기"
            className="rounded-md p-1.5 text-overlay1 hover:bg-surface0 hover:text-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-auto px-5 pb-2 pt-2">
          <Row label="테마">
            <div className="flex gap-1.5">
              <Choice on={theme === 'dark'} onPick={() => theme !== 'dark' && onToggleTheme()}>
                <Moon className="h-3.5 w-3.5" /> 다크
              </Choice>
              <Choice on={theme === 'light'} onPick={() => theme !== 'light' && onToggleTheme()}>
                <Sun className="h-3.5 w-3.5" /> 라이트
              </Choice>
            </div>
          </Row>

          <Row
            label="화면 배치"
            hint="자동은 창이 넓으면 가로, 높으면 세로로 바꿉니다. 배치가 바뀌는 게 거슬리면 하나로 고정하세요."
          >
            <div className="flex gap-1.5">
              <Choice on={layoutPreference === 'auto'} onPick={() => setLayoutPreference('auto')}>
                <Maximize2 className="h-3.5 w-3.5" /> 자동
              </Choice>
              <Choice
                on={layoutPreference === 'landscape'}
                onPick={() => setLayoutPreference('landscape')}
              >
                <PanelRight className="h-3.5 w-3.5" /> 가로 고정
              </Choice>
              <Choice
                on={layoutPreference === 'portrait'}
                onPick={() => setLayoutPreference('portrait')}
              >
                <PanelBottom className="h-3.5 w-3.5" /> 세로 고정
              </Choice>
            </div>
            <div className="mt-1.5 text-[11px] leading-relaxed text-overlay1">
              가로는 Artifacts 를 오른쪽에, 세로는 대화 아래에 둡니다. 세로에서는 왼쪽 사이드바가
              접힌 채로 시작하며 접기·펼치기 상태는 배치별로 따로 기억합니다.
            </div>
          </Row>

          <Row
            label="알림"
            hint="창을 보고 있지 않을 때만 알립니다. 승인 대기는 응답이 없으면 자동으로 보류되므로 놓치면 작업이 멈춥니다."
          >
            <div className="flex gap-1.5">
              <Choice on={notify} onPick={() => onToggleNotify(true)}>
                <Bell className="h-3.5 w-3.5" /> 켜기
              </Choice>
              <Choice on={!notify} onPick={() => onToggleNotify(false)}>
                <BellOff className="h-3.5 w-3.5" /> 끄기
              </Choice>
            </div>
            <div className="mt-1.5 text-[11px] leading-relaxed text-overlay1">
              승인 대기 · 세션 완료 · 실패 · 로그인 필요를 알립니다. 알림을 누르면 그 세션으로
              바로 이동합니다.
            </div>
          </Row>

          <Row
            label="새 프로젝트"
            hint="앞으로 추가하는 프로젝트의 기본 Worktree 반영 방식입니다. 기존 프로젝트는 프로젝트 목록에서 각각 바꿉니다."
          >
            <div className="flex gap-1.5">
              <Choice
                on={worktreeIntegrationMode === 'auto'}
                onPick={() => onWorktreeIntegrationModeChange('auto')}
              >
                <GitMerge className="h-3.5 w-3.5" /> 자동 병합
              </Choice>
              <Choice
                on={worktreeIntegrationMode === 'suggest'}
                onPick={() => onWorktreeIntegrationModeChange('suggest')}
              >
                <GitPullRequest className="h-3.5 w-3.5" /> 병합 제안
              </Choice>
            </div>
            <div className="mt-1.5 text-[11px] leading-relaxed text-overlay1">
              새 프로젝트에만 적용됩니다. 기존 프로젝트는 목록의 Git 분기 아이콘에서 사용 안 함,
              자동 병합, 병합 제안을 각각 선택합니다.
            </div>
          </Row>

          <Row
            label="기본 실행 환경"
            hint="실행 환경을 따로 지정하지 않은 프로젝트와 새 세션에서 사용하는 기본값입니다. 기존 세션의 환경은 바뀌지 않습니다."
          >
            {runners.length === 0 ? (
              <div className="py-1 text-[12px] text-yellow">찾은 CLI 가 없습니다</div>
            ) : (
              <select
                value={defaultRunnerId ?? ''}
                onChange={(e) => onDefaultRunnerChange(e.target.value)}
                className="w-full rounded-md border border-surface0 bg-base px-2.5 py-2 text-[12px] text-subtext1 outline-none focus:border-mauve"
              >
                {runners.map((r) => (
                  <option key={r.id} value={r.id}>
                    {PROVIDER_LABEL[r.provider] ?? r.provider} · {runnerEnvironmentLabel(r)}
                    {r.version ? ` · ${r.version}` : ''}
                  </option>
                ))}
              </select>
            )}
          </Row>

          <Row
            label="교차 위임"
            hint="켠 프로젝트에서는 보조 Agent 를 다른 모델(Claude·Codex·Gemini)에 맡겨 교차 검토할 수 있습니다. 대화 내용이 두 모델 모두로 전달됩니다."
          >
            <CrossProviderProjects />
          </Row>

          <Row
            label="CLI 로그인"
            hint="Claude·Codex·Gemini 계정을 이 앱 안에서 연결합니다. 로그인 상태도 여기서 확인합니다."
          >
            <button
              type="button"
              onClick={onOpenLogin}
              disabled={runners.length === 0}
              className="flex items-center gap-1.5 rounded-md bg-base px-2.5 py-2 text-[12px] text-subtext1 hover:bg-surface0 hover:text-text disabled:opacity-40"
            >
              <KeyRound className="h-3.5 w-3.5 text-yellow" /> 로그인 상태 확인 · 로그인
            </button>
          </Row>

          <Row
            label="업데이트"
            hint="패키징된 앱은 시작 후 새 버전을 확인합니다. 다운로드와 설치는 사용자가 직접 결정합니다."
          >
            <div className="rounded-md bg-base px-2.5 py-2 text-[12px]">
              <div className="flex items-center gap-2">
                <span className="text-subtext1">현재 {appUpdate?.currentVersion ?? '확인 중'}</span>
                {appUpdate?.availableVersion && (
                  <span className="text-mauve">새 버전 {appUpdate.availableVersion}</span>
                )}
                <div className="ml-auto">
                  {!appUpdate?.packaged ? (
                    <span className="text-[11px] text-overlay1">개발 실행</span>
                  ) : appUpdate.phase === 'available' ? (
                    <button
                      onClick={() => void window.api.downloadAppUpdate()}
                      className="flex items-center gap-1 rounded-md bg-mauve/20 px-2 py-1 text-mauve hover:bg-mauve/30"
                    >
                      <Download className="h-3.5 w-3.5" /> 다운로드
                    </button>
                  ) : appUpdate.phase === 'downloaded' ? (
                    <button
                      disabled={hasRunningSessions}
                      onClick={() => void window.api.installAppUpdate()}
                      className="flex items-center gap-1 rounded-md bg-green/20 px-2 py-1 text-green hover:bg-green/30 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> 재시작해 설치
                    </button>
                  ) : (
                    <button
                      disabled={appUpdate.phase === 'checking' || appUpdate.phase === 'downloading'}
                      onClick={() => void window.api.checkAppUpdate()}
                      className="flex items-center gap-1 rounded-md bg-surface0 px-2 py-1 text-subtext0 hover:text-text disabled:cursor-wait disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${appUpdate.phase === 'checking' ? 'animate-spin' : ''}`}
                      />
                      {appUpdate.phase === 'checking' ? '확인 중' : '업데이트 확인'}
                    </button>
                  )}
                </div>
              </div>

              {!appUpdate?.packaged && (
                <div className="mt-1.5 text-[11px] leading-relaxed text-overlay1">
                  설치본에서 업데이트를 확인할 수 있습니다.
                </div>
              )}
              {appUpdate?.phase === 'up-to-date' && (
                <div className="mt-1.5 text-[11px] text-green">최신 버전입니다.</div>
              )}
              {appUpdate?.phase === 'downloading' && (
                <div className="mt-2">
                  <div className="mb-1 flex justify-between text-[11px] text-overlay1">
                    <span>다운로드 중</span>
                    <span>{appUpdate.percent ?? 0}%</span>
                  </div>
                  <div className="h-1 overflow-hidden rounded-full bg-surface0">
                    <div
                      className="h-full rounded-full bg-mauve transition-[width]"
                      style={{ width: `${appUpdate.percent ?? 0}%` }}
                    />
                  </div>
                </div>
              )}
              {appUpdate?.phase === 'downloaded' && hasRunningSessions && (
                <div className="mt-1.5 text-[11px] leading-relaxed text-yellow">
                  실행 중인 세션을 모두 마치거나 중지한 뒤 설치할 수 있습니다.
                </div>
              )}
              {appUpdate?.phase === 'error' && (
                <div className="mt-1.5 break-words text-[11px] leading-relaxed text-red">
                  업데이트 확인 실패: {appUpdate.error}
                </div>
              )}
              {appUpdate?.releaseNotes && (
                <div className="mt-2">
                  <div className="mb-1 text-[11px] font-medium text-subtext1">
                    {appUpdate.phase === 'up-to-date'
                      ? `현재 버전(v${appUpdate.currentVersion}) 변경 사항`
                      : `v${appUpdate.availableVersion ?? ''} 변경 사항`}
                  </div>
                  <div className="max-h-48 overflow-auto overscroll-contain whitespace-pre-wrap rounded-md bg-crust/50 px-2.5 py-2 text-[11px] leading-relaxed text-overlay1">
                    {appUpdate.releaseNotes}
                  </div>
                </div>
              )}
            </div>
          </Row>

          <Row label="도움말">
            <button
              type="button"
              onClick={() => setShowHelp(true)}
              className="flex items-center gap-2 rounded-md bg-base px-3 py-2 text-[12px] text-subtext1 ring-1 ring-transparent hover:bg-surface0/70 hover:text-text hover:ring-surface1"
            >
              <HelpCircle className="h-4 w-4 text-sapphire" />
              사용 팁과 단축키 보기
            </button>
          </Row>
        </div>

        <div className="px-5 pb-5 pt-3 text-[11px] leading-relaxed text-overlay1">
          에이전트와 세션 기록은 앱 데이터 폴더에 보관합니다. 메모리는 CLI 가 읽는 파일을 그대로
          씁니다 — 앱 없이 CLI 를 직접 실행해도 같은 설정이 적용됩니다.
        </div>
      </div>

      {showHelp && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-crust/75 p-6 backdrop-blur-[3px]">
          <section className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-mantle shadow-2xl ring-1 ring-surface1">
            <header className="flex items-start gap-3 px-5 py-4">
              <HelpCircle className="mt-1 h-4 w-4 shrink-0 text-sapphire" />
              <div className="min-w-0 flex-1">
                <h2 className="text-[16px] font-semibold text-text">Puppeteer 사용 팁</h2>
                <p className="mt-0.5 text-[12px] text-overlay1">Esc 또는 닫기 버튼으로 닫습니다.</p>
              </div>
              <button onClick={() => setShowHelp(false)} title="닫기" className="rounded-md p-1.5 text-overlay1 hover:bg-surface0 hover:text-text">
                <X className="h-4 w-4" />
              </button>
            </header>
            <div className="grid min-h-0 gap-3 overflow-y-auto p-5 sm:grid-cols-2">
              <HelpGroup icon={Keyboard} title="입력과 실행" tips={[
                ['Enter', '지시 실행 · 실행 중이면 다음 지시 예약'],
                ['Shift + Enter', '입력창 줄바꿈'],
                ['↑ / ↓', '이전 지시 탐색'],
                ['Ctrl + Space', '명령 팔레트 열기'],
              ]} />
              <HelpGroup icon={ImagePlus} title="이미지 첨부" tips={[
                ['', '이미지를 앱 위로 드래그해 놓기'],
                ['', '클립보드 이미지를 입력창에 붙여넣기'],
                ['', '전송 전 미리보기에서 제거하거나 표시 추가'],
              ]} />
              <HelpGroup icon={Keyboard} title="빠른 이동" tips={[
                ['Alt + ↑ / ↓', '프로젝트 이동'],
                ['Alt + ← / →', '세션 이동'],
                ['Ctrl + B', '왼쪽 사이드바 접기·펼치기'],
                ['', '프로젝트와 세션 탭을 드래그해 순서 변경'],
                ['', '대화를 위로 올리면 우측 아래 버튼으로 맨 아래 복귀'],
              ]} />
              <HelpGroup icon={PanelBottom} title="화면 배치" tips={[
                ['', '사이드바를 접으면 프로젝트가 첫 글자 버튼으로 남아 전환은 그대로 됩니다'],
                ['', '창이 너비보다 높아지면 세로 배치로 바뀌고 Artifacts 가 대화 아래로 내려갑니다'],
                ['', '세로에서는 사이드바가 접힌 채 시작하고, 접기 상태는 배치별로 따로 기억합니다'],
                ['', '바뀌는 게 거슬리면 설정의 화면 배치에서 가로나 세로로 고정합니다'],
              ]} />
              <HelpGroup icon={Keyboard} title="저장과 승인" tips={[
                ['Ctrl/Cmd + S', 'Memory 저장'],
                ['Space', '이번만 허용'],
                ['Enter', '이 세션 동안 허용'],
                ['Esc', '승인 거부'],
              ]} />
              <HelpGroup icon={Bot} title="Agent와 위임" tips={[
                ['', '입력창 위 도구 모음에서 실행환경·Agent·승인·모델을 세션마다 바꿉니다'],
                ['', 'Agent를 «자동 선택»으로 두면 첫 지시 내용으로 알아서 고릅니다'],
                ['', '조사·확인은 보조 Agent에게 3개까지 동시에 맡깁니다'],
                ['', '위임이 도는 동안 넣은 지시는 다음 지시로 예약됩니다'],
              ]} />
              <HelpGroup icon={GitMerge} title="Worktree와 Memory" tips={[
                ['', '세션마다 전용 worktree에서 작업해 원본을 건드리지 않습니다'],
                ['', '끝나면 설정에 따라 자동 병합하거나 병합을 제안합니다'],
                ['', '충돌은 세션 헤더의 Git 아이콘에서 좌우 비교로 해결합니다'],
                ['', 'Memory 제안은 왼쪽에서 고르고 오른쪽에서 ✓ 또는 ✕'],
              ]} />
            </div>
          </section>
        </div>
      )}
    </div>
  )
}

function HelpGroup({ icon: Icon, title, tips }: {
  icon: typeof Keyboard
  title: string
  tips: Array<[string, string]>
}): React.ReactElement {
  return (
    // 모달 자체에 테두리가 있으니 안쪽 묶음은 배경 톤만으로 구분한다
    <section className="rounded-xl bg-base/70 p-3.5">
      <div className="mb-2.5 flex items-center gap-2 text-[13px] font-semibold text-text">
        <Icon className="h-4 w-4 text-sapphire" /> {title}
      </div>
      <div className="space-y-2">
        {tips.map(([keys, text]) => (
          <div key={`${keys}-${text}`} className="flex items-start gap-2 text-[12px] leading-relaxed text-subtext0">
            {keys ? <kbd className="shrink-0 rounded bg-surface1/70 px-1.5 py-0.5 font-mono text-[11px] text-subtext1">{keys}</kbd> : <span className="mt-[8px] h-1 w-1 shrink-0 rounded-full bg-overlay1" />}
            <span>{text}</span>
          </div>
        ))}
      </div>
    </section>
  )
}

/**
 * 교차 위임: 이 프로젝트에서는 Lead 가 보조를 다른 모델(Claude ↔ Codex)에 맡길 수 있다.
 * 기본은 꺼짐 — 켠 프로젝트의 대화 내용은 두 회사 모델 모두로 나갈 수 있다.
 */
function CrossProviderProjects() {
  const [projects, setProjects] = useState<StoredProject[]>([])
  const [enabled, setEnabled] = useState<string[]>([])

  useEffect(() => {
    void window.api.listProjects().then(setProjects)
    void window.api.crossProviderProjects().then(setEnabled)
  }, [])

  const toggle = (path: string): void => {
    const next = enabled.includes(path) ? enabled.filter((item) => item !== path) : [...enabled, path]
    setEnabled(next)
    void window.api.setCrossProviderProjects(next)
  }

  return (
    <div className="max-h-40 space-y-0.5 overflow-auto rounded-md bg-base px-1.5 py-1.5">
      {projects.length === 0 && <div className="px-1 py-1 text-[11px] text-overlay1">등록된 프로젝트가 없습니다.</div>}
      {projects.map((project) => (
        <label
          key={project.path}
          title={project.path}
          className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-[12px] text-subtext1 hover:bg-surface0"
        >
          <input
            type="checkbox"
            checked={enabled.includes(project.path)}
            onChange={() => toggle(project.path)}
            className="accent-mauve"
          />
          <span className="truncate">{project.alias || project.path.split(/[\\/]/).filter(Boolean).pop()}</span>
        </label>
      ))}
    </div>
  )
}
