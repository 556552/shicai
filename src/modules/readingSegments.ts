import type { ReadingAnnotation } from './reading'

type RangedAnnotation = { annotation: ReadingAnnotation; start: number; end: number; order: number }

// 扫描有序边界时用最大堆保留最高优先级，过期标注只在堆顶惰性移除。
export function annotatedTextSegments(text: string, annotations: ReadingAnnotation[]) {
  const ranged: RangedAnnotation[] = annotations
    .filter((annotation) => annotation.annotationType !== 'bookmark' && annotation.endOffset > annotation.startOffset)
    .map((annotation, order) => {
      const start = Math.max(0, Math.min(text.length, annotation.startOffset))
      const end = Math.max(0, Math.min(text.length, annotation.endOffset))
      return { annotation: { ...annotation, startOffset: start, endOffset: end }, start, end, order }
    })
  const boundarySet = new Set([0, text.length])
  for (const { start, end } of ranged) { boundarySet.add(start); boundarySet.add(end) }
  const boundaries = [...boundarySet].sort((left, right) => left - right)
  ranged.sort((left, right) => left.start - right.start || left.order - right.order)
  const heap: RangedAnnotation[] = []
  let next = 0
  const higher = (left: RangedAnnotation, right: RangedAnnotation) => {
    const priority = Number(left.annotation.annotationType === 'note') - Number(right.annotation.annotationType === 'note')
    return priority ? priority > 0 : left.annotation.id !== right.annotation.id
      ? left.annotation.id > right.annotation.id : left.order < right.order
  }
  const push = (entry: RangedAnnotation) => {
    heap.push(entry)
    let index = heap.length - 1
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2)
      if (!higher(heap[index], heap[parent])) break
      ;[heap[index], heap[parent]] = [heap[parent], heap[index]]
      index = parent
    }
  }
  const pop = () => {
    const last = heap.pop()!
    if (!heap.length) return
    heap[0] = last
    let index = 0
    while (index * 2 + 1 < heap.length) {
      const left = index * 2 + 1
      const right = left + 1
      const child = right < heap.length && higher(heap[right], heap[left]) ? right : left
      if (!higher(heap[child], heap[index])) break
      ;[heap[index], heap[child]] = [heap[child], heap[index]]
      index = child
    }
  }
  return boundaries.slice(0, -1).map((start, index) => {
    const end = boundaries[index + 1]
    while (next < ranged.length && ranged[next].start <= start) push(ranged[next++])
    while (heap.length && heap[0].end <= start) pop()
    const active = heap[0]?.annotation ?? null
    return { key: `${start}:${end}:${active?.id ?? 0}`, text: text.slice(start, end), annotation: active }
  })
}