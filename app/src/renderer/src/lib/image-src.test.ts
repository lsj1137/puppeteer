import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ReactMarkdown from 'react-markdown'
import { classifyImage, protectImagePaths } from './image-src'

describe('classifyImage', () => {
  it('외부 주소는 눌러야 불러오도록 remote 로 가린다', () => {
    expect(classifyImage('https://example.com/a.png')).toEqual({ kind: 'remote', url: 'https://example.com/a.png', host: 'example.com' })
  })

  it('로컬 경로는 앱 전용 통로로 바꾸고 작업 폴더를 함께 넘긴다', () => {
    const s = classifyImage('C:\\proj\\chart.png', 'C:\\proj')
    expect(s.kind).toBe('local')
    if (s.kind !== 'local') return
    const url = new URL(s.url)
    expect(url.protocol).toBe('pp-image:')
    expect(url.searchParams.get('path')).toBe('C:\\proj\\chart.png')
    expect(url.searchParams.get('base')).toBe('C:\\proj')
    expect(classifyImage('/tmp/a.png').kind).toBe('local')
  })

  // 실측: react-markdown 은 `![a](<C:\\Users\\x y\\p.png>)` 의 주소를 퍼센트 인코딩해 넘긴다.
  it('퍼센트 인코딩된 Windows 경로도 풀어서 로컬로 본다', () => {
    const s = classifyImage('C:%5CUsers%5Cx%20y%5Cp.png')
    expect(s).toMatchObject({ kind: 'local', path: 'C:\\Users\\x y\\p.png' })
  })

  it('data:image 는 그대로, javascript: 같은 스킴은 그리지 않는다', () => {
    expect(classifyImage('data:image/png;base64,AAAA').kind).toBe('inline')
    expect(classifyImage('javascript:alert(1)').kind).toBe('invalid')
    expect(classifyImage('').kind).toBe('invalid')
  })
})

describe('protectImagePaths', () => {
  it('이미지 주소에서 문장부호 앞 백슬래시를 이스케이프해 지킨다', () => {
    expect(protectImagePaths('![a](<C:\\dev\\cafe-rank\\_shots\\a.png>)')).toBe('![a](<C:\\dev\\cafe-rank\\\\_shots\\a.png>)')
    expect(protectImagePaths('![a](C:\\x\\_y.png)')).toBe('![a](C:\\x\\\\_y.png)')
  })

  it('이미지 밖·인라인 코드·코드블록은 건드리지 않는다', () => {
    const text = ['본문 \\_ 그대로', '`![a](C:\\x\\_y.png)`', '```', '![a](C:\\x\\_y.png)', '```'].join('\n')
    expect(protectImagePaths(text)).toBe(text)
  })

  it('react-markdown 을 거친 뒤 원래 경로가 남는다', () => {
    const html = renderToStaticMarkup(
      createElement(
        ReactMarkdown,
        { urlTransform: (u: string) => u },
        protectImagePaths('![a](<C:\\dev\\cafe-rank\\_shots\\a.png>)'),
      ),
    )
    const src = /src="([^"]*)"/.exec(html)?.[1] ?? ''
    expect(decodeURIComponent(src)).toBe('C:\\dev\\cafe-rank\\_shots\\a.png')
  })
})
