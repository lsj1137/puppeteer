/**
 * 입력창에 드래그한 일반 파일·폴더의 경로를 프롬프트에 넣을 모양으로 바꾼다.
 *
 * 이미지는 첨부로 따로 저장하지만, 나머지 파일은 내용을 옮길 필요 없이 «어디 있는지» 만 알리면 된다 —
 * 에이전트가 경로로 직접 읽는다. WSL 에서 도는 세션은 `C:\…` 를 못 여니 `/mnt/c/…` 로 바꿔 넣는다.
 * 공백이 있으면 한 덩어리로 읽히게 따옴표로 감싼다.
 */
export function pathForPrompt(path: string, runnerKind?: string): string {
  const converted =
    runnerKind === 'wsl'
      ? path.replace(/^([A-Za-z]):/, (_m, drive: string) => `/mnt/${drive.toLowerCase()}`).replace(/\\/g, '/')
      : path
  return /\s/.test(converted) ? `"${converted}"` : converted
}

/** 여러 개면 줄마다 하나씩. 한 개면 그대로 넣는다. */
export function pathsForPrompt(paths: string[], runnerKind?: string): string {
  return paths.map((path) => pathForPrompt(path, runnerKind)).join('\n')
}
