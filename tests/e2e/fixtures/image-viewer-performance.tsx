import { Profiler, useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { ImagePreviewViewer } from '../../../src/modules/resultViewImageViewer'
import type { PreviewImage } from '../../../src/resultTypes'
import '../../../src/index.css'
import '../../../src/styles/apple-system.css'

export type ViewerPerformanceStats = { indexReads: number; thumbnailReads: number; commits: number; renderMs: number }
export type ViewerPerformanceApi = { reset: () => void; snapshot: () => ViewerPerformanceStats; replace: () => void; move: (index: number) => void; verifyNavigation: () => string[] }
declare global { interface Window { imageViewerPerformance: ViewerPerformanceApi } }

const tracked = new URLSearchParams(location.search).get('tracked') === '1'
const source = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="100%" height="100%" fill="#c1dae1"/></svg>')}`
const stats: ViewerPerformanceStats = { indexReads: 0, thumbnailReads: 0, commits: 0, renderMs: 0 }
const api: ViewerPerformanceApi = {
  reset: () => { stats.indexReads = 0; stats.thumbnailReads = 0; stats.commits = 0; stats.renderMs = 0 },
  snapshot: () => ({ ...stats }),
  replace: () => undefined,
  move: () => undefined,
  verifyNavigation: () => [],
}
window.imageViewerPerformance = api

function imagesFor(replaced: boolean) {
  const images: PreviewImage[] = Array.from({ length: 20_000 }, (_, index) => {
    const image: PreviewImage = { src: source, thumbnailSrc: source, fileName: `${replaced ? 'replacement' : 'image'}-${index}.svg`, resultIndex: replaced ? index % 3 : 0 }
    if (tracked) Object.defineProperty(image, 'thumbnailSrc', { get: () => { stats.thumbnailReads += 1; return source } })
    return image
  })
  if (!tracked) return images
  // 代理只证明实际组件的扫描次数；耗时另外使用普通数组测量，不把代理开销当产品收益。
  return new Proxy(images, { get: (target, key, receiver) => {
    if (typeof key === 'string' && /^\d+$/.test(key)) stats.indexReads += 1
    return Reflect.get(target, key, receiver)
  } })
}

// 保留优化前的函数体作差分参照，验证缓存没有改变素材跳转的选择规则。
function referenceImageResultJumpIndex(images: PreviewImage[], current: number, direction: -1 | 1) {
  const currentResultIndex = images[current]?.resultIndex
  if (currentResultIndex === undefined) return -1

  let targetResultIndex: number | undefined
  for (
    let index = current + direction;
    index >= 0 && index < images.length;
    index += direction
  ) {
    const resultIndex = images[index].resultIndex
    if (resultIndex !== undefined && resultIndex !== currentResultIndex) {
      targetResultIndex = resultIndex
      break
    }
  }
  if (targetResultIndex === undefined) return -1
  return images.findIndex((image) => image.resultIndex === targetResultIndex)
}

export function Harness() {
  const [index, setIndex] = useState(10_000)
  const [replaced, setReplaced] = useState(false)
  const images = useMemo(() => imagesFor(replaced), [replaced])
  useEffect(() => {
    api.replace = () => flushSync(() => setReplaced(true))
    api.move = (next) => flushSync(() => setIndex(next))
    api.verifyNavigation = () => {
      const failures: string[] = []
      const starts = [0, 1, 2, ...Array.from({ length: 37 }, (_, index) => 3 + Math.floor(index * (images.length - 4) / 36))]
      for (const current of starts) {
        for (const direction of [-1, 1] as const) {
          flushSync(() => setIndex(current))
          const expected = referenceImageResultJumpIndex(images, current, direction)
          const button = document.querySelector<HTMLButtonElement>(`button[title="${direction < 0 ? '上一条素材' : '下一条素材'}"]`)!
          if (button.disabled !== (expected < 0)) failures.push(`${current}/${direction}: disabled differs`)
          if (expected >= 0) {
            flushSync(() => button.click())
            const actual = document.querySelector('.image-viewer-stage img')?.getAttribute('alt')
            if (actual !== `replacement-${expected}.svg`) failures.push(`${current}/${direction}: ${actual}, expected ${expected}`)
          }
        }
      }
      return failures
    }
  }, [images])
  return <Profiler id="image-viewer" onRender={(_id, _phase, duration) => { stats.commits += 1; stats.renderMs += duration }}>
    <ImagePreviewViewer viewer={{ images, index }} onMove={setIndex} onClose={() => undefined} />
  </Profiler>
}

createRoot(document.getElementById('root')!).render(<Harness />)