import { app, BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { UpdateInfo } from 'builder-util-runtime'
import type { AppUpdateState } from '@shared/app-update'
import { releaseNotesToText, withoutChangelogLink } from '@shared/release-notes'

function releaseNotes(info: UpdateInfo): string | undefined {
  if (typeof info.releaseNotes === 'string') return withoutChangelogLink(releaseNotesToText(info.releaseNotes))
  if (!Array.isArray(info.releaseNotes)) return undefined
  const notes = info.releaseNotes
    .map((note) => note.note?.trim())
    .filter((note): note is string => Boolean(note))
  return notes.length ? withoutChangelogLink(releaseNotesToText(notes.join('\n\n'))) : undefined
}

/** 패키징된 앱의 명시적 업데이트 흐름을 한곳에서 관리한다. */
export class AppUpdateManager {
  private state: AppUpdateState = {
    currentVersion: app.getVersion(),
    packaged: app.isPackaged,
    phase: 'idle',
  }

  constructor() {
    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = true
    autoUpdater.fullChangelog = false

    autoUpdater.on('checking-for-update', () => this.setState({ phase: 'checking' }))
    autoUpdater.on('update-available', (info) => {
      this.setState({
        phase: 'available',
        availableVersion: info.version,
        releaseNotes: releaseNotes(info),
        percent: undefined,
        error: undefined,
      })
    })
    autoUpdater.on('update-not-available', (info) => {
      this.setState({
        phase: 'up-to-date',
        availableVersion: undefined,
        // 최신이어도 지금 버전의 변경 사항은 보여 준다 — 업데이트 직후 무엇이 바뀌었는지 볼 곳이 여기뿐이다
        releaseNotes: releaseNotes(info),
        percent: undefined,
        error: undefined,
      })
    })
    autoUpdater.on('download-progress', (progress) => {
      this.setState({ phase: 'downloading', percent: Math.round(progress.percent) })
    })
    autoUpdater.on('update-downloaded', (info) => {
      this.setState({
        phase: 'downloaded',
        availableVersion: info.version,
        releaseNotes: releaseNotes(info),
        percent: 100,
        error: undefined,
      })
    })
    autoUpdater.on('error', (error) => {
      this.setState({ phase: 'error', error: error.message, percent: undefined })
    })
  }

  getState(): AppUpdateState {
    return { ...this.state }
  }

  async check(): Promise<AppUpdateState> {
    if (!app.isPackaged) return this.getState()
    if (this.state.phase === 'checking' || this.state.phase === 'downloading') return this.getState()
    this.setState({ phase: 'checking', error: undefined })
    try {
      await autoUpdater.checkForUpdates()
    } catch (error) {
      this.setState({
        phase: 'error',
        error: error instanceof Error ? error.message : String(error),
      })
    }
    return this.getState()
  }

  async download(): Promise<AppUpdateState> {
    if (!app.isPackaged || this.state.phase !== 'available') return this.getState()
    this.setState({ phase: 'downloading', percent: 0, error: undefined })
    try {
      await autoUpdater.downloadUpdate()
    } catch (error) {
      this.setState({
        phase: 'error',
        error: error instanceof Error ? error.message : String(error),
        percent: undefined,
      })
    }
    return this.getState()
  }

  install(): void {
    if (app.isPackaged && this.state.phase === 'downloaded') {
      autoUpdater.quitAndInstall(false, true)
    }
  }

  private setState(patch: Partial<AppUpdateState>): void {
    this.state = { ...this.state, ...patch }
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send('app-update:state', this.getState())
    }
  }
}
