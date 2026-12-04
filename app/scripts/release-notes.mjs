/**
 * GitHub Release 본문을 `docs/진행상황.md` 의 그 버전 절에서 뽑는다.
 *
 * 예전엔 `gh release create --generate-notes` 를 썼는데, PR 없이 main 에 바로 올리는 저장소라
 * 본문이 «Full Changelog: 링크» 한 줄뿐이었다 — 설정 화면 패치노트에 그 한 줄만 떴다.
 *
 *   node scripts/release-notes.mjs 0.7.5 > notes.md
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HEADING = /^###\s+v(\d+\.\d+\.\d+)\b[^—\n]*(?:—\s*(.*))?$/

/** 그 버전의 절들을 «## 제목 + 본문» 으로 모은다. 없으면 빈 문자열. */
export function notesForVersion(markdown, version) {
  const out = []
  let current
  for (const line of markdown.split(/\r?\n/)) {
    const heading = HEADING.exec(line)
    if (heading || /^#{1,3}\s/.test(line)) {
      if (current) out.push(current)
      current = heading && heading[1] === version ? [`## ${heading[2]?.trim() || `v${version}`}`] : undefined
      continue
    }
    current?.push(line)
  }
  if (current) out.push(current)
  return out
    .map((lines) => lines.join('\n').trim())
    .join('\n\n')
    .trim()
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const version = process.argv[2]
  if (!version) {
    console.error('usage: node scripts/release-notes.mjs <version>')
    process.exit(1)
  }
  const doc = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', '진행상황.md'), 'utf8')
  const notes = notesForVersion(doc, version)
  process.stdout.write(`${notes || `v${version} 변경 내용은 저장소의 docs/진행상황.md 를 참고하세요.`}\n`)
}
