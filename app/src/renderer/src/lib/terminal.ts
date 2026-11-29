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
