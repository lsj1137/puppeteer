/**
 * 마우스를 올린 탭을 펼칠 때 탭들의 폭을 정한다.
 *
 * 규칙은 하나 — **커서 밑의 탭이 커서에서 벗어나지 않는다.**
 * 펼친 탭의 왼쪽 탭들은 지금 폭을 그대로 두고 오른쪽 탭들이 줄어 자리를 낸다. 그래서 펼친 탭은 왼쪽 끝이 고정된 채
 * 오른쪽으로 자란다. 오른쪽만으로 모자랄 때만 왼쪽에서 가져오는데, 가져오는 양이 «펼친 탭이 늘어난 양» 을 넘지 않아
 * 펼친 탭은 원래 자리를 언제나 덮는다.
 *
 * 예전엔 flex 비율로 펼쳐서 왼쪽 탭이 줄면 펼친 탭이 왼쪽으로 밀려났다 — 옆으로 옮기는 중에 탭을 건너뛰거나,
 * 오른쪽으로 가면 보려던 탭이 확 줄어 사라졌다.
 */
export interface PeekInput {
  /** 지금 각 탭의 폭 */
  widths: number[]
  /** 탭별 최소 폭 */
  mins: number[]
  /** 펼치지 않은 탭이 가질 수 있는 최대 폭 */
  max: number
  /** 탭들이 나눠 쓸 수 있는 전체 폭(간격 제외) */
  budget: number
  /** 마우스를 올린 탭 */
  index: number
  /** 그 탭의 제목이 다 보이는 데 필요한 폭 */
  need: number
}

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0)

/** 최소 폭부터 채우고, 남는 폭을 고르게 나누되 cap 을 넘지 않는다. */
function fill(mins: number[], amount: number, cap: number): number[] {
  const out = [...mins]
  let left = amount - sum(mins)
  let open = out.map((_, i) => i).filter((i) => out[i] < cap)
  while (left > 0.5 && open.length > 0) {
    const share = left / open.length
    for (const i of open) {
      const add = Math.min(share, cap - out[i])
      out[i] += add
      left -= add
    }
    open = open.filter((i) => out[i] < cap - 0.5)
  }
  return out
}

/** 넓은 탭부터 깎아(수위를 낮추듯) total 만큼 줄인다. 최소 폭 밑으로는 안 깎는다. */
function shave(widths: number[], mins: number[], total: number): number[] {
  if (total <= 0) return [...widths]
  let low = 0
  let high = Math.max(0, ...widths)
  const target = sum(widths) - total
  const at = (level: number): number[] => widths.map((w, i) => Math.min(w, Math.max(level, mins[i])))
  for (let step = 0; step < 40; step++) {
    const mid = (low + high) / 2
    if (sum(at(mid)) > target) high = mid
    else low = mid
  }
  return at(high)
}

export function peekLayout({ widths, mins, max, budget, index, need }: PeekInput): number[] {
  const current = widths[index]
  let target = Math.max(current, need)
  const rightMins = mins.slice(index + 1)
  let left = widths.slice(0, index)

  // 오른쪽을 최소 폭까지 줄여도 모자라면 왼쪽에서 가져온다(넓은 탭부터)
  const deficit = sum(left) + target + sum(rightMins) - budget
  if (deficit > 0) {
    const leftMins = mins.slice(0, index)
    const shaved = shave(left, leftMins, deficit)
    const stillShort = sum(shaved) + target + sum(rightMins) - budget
    left = shaved
    // 왼쪽도 다 깎았으면 펼치는 폭을 줄인다. 지금 폭 밑으로는 안 줄인다
    if (stillShort > 0) target = Math.max(current, target - stillShort)
  }

  const right = fill(rightMins, budget - sum(left) - target, max)
  return [...left, target, ...right]
}
