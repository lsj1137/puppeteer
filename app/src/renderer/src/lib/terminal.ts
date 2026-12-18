import type { TerminalEvent } from '@shared/session'

type DataEvent = Extract<TerminalEvent, { t: 'data' }>

/**
 * 터미널에 다시 붙을 때 — 지금까지의 출력(snapshot)을 받는 사이에도 실시간 조각이 온다.
 * 받아 둔 조각 중 snapshot 끝(`end`)보다 뒤에서 끝나는 것만 잇는다. 겹치는 조각은 겹친 만큼 잘라낸다.
 */
export function chunksAfter(pending: DataEvent[], end: number): string[] {
  const out: string[] = []
  for (const chunk of pending) {
    if (chunk.end <= end) continue
    const start = chunk.end - chunk.data.length
    out.push(start >= end ? chunk.data : chunk.data.slice(end - start))
  }
  return out
}

/** 앱 테마 색을 xterm 테마로. CSS 변수에서 읽으므로 라이트·다크 모두 맞는다. */
export function terminalTheme(style: CSSStyleDeclaration): Record<string, string> {
  const color = (name: string): string => style.getPropertyValue(`--color-${name}`).trim()
  return {
    background: color('crust'),
    foreground: color('text'),
    cursor: color('text'),
    selectionBackground: color('surface1'),
    black: color('surface1'),
    red: color('red'),
    green: color('green'),
    yellow: color('yellow'),
    blue: color('blue'),
    magenta: color('mauve'),
    cyan: color('teal'),
    white: color('subtext1'),
    brightBlack: color('surface2'),
    brightRed: color('red'),
    brightGreen: color('green'),
    brightYellow: color('yellow'),
    brightBlue: color('blue'),
    brightMagenta: color('mauve'),
    brightCyan: color('teal'),
    brightWhite: color('subtext0'),
  }
}

/**
 * 터미널 복사·붙여넣기 단축키. Windows 터미널과 같게 한다.
 * - Ctrl+C: 선택한 글자가 있으면 복사, 없으면 그대로 쉘에 중단 신호(^C)로 보낸다
 * - Ctrl+Shift+C: 복사 / Ctrl+V·Ctrl+Shift+V: 붙여넣기
 * xterm 은 Ctrl+C 를 모두 쉘로 보내서, 선택해 놓고 눌러도 복사가 안 되고 실행 중인 명령만 끊겼다.
 */
export function terminalShortcut(
  key: Pick<KeyboardEvent, 'type' | 'key' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey'>,
  hasSelection: boolean,
): 'copy' | 'paste' | undefined {
  if (key.type !== 'keydown' || !key.ctrlKey || key.altKey || key.metaKey) return undefined
  const k = key.key.toLowerCase()
  if (k === 'c' && (key.shiftKey || hasSelection)) return hasSelection ? 'copy' : undefined
  if (k === 'v') return 'paste'
  return undefined
}
