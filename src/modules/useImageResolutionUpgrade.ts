import { useEffect, type RefObject } from 'react'

// 预览共用可见性与物理像素检测，原图请求由调用方管理，避免列表中的不可见图片提前下载。
export function useImageResolutionUpgrade({
  imageRef, src, fullSrc, enabled, onUpgrade,
}: {
  imageRef: RefObject<HTMLImageElement | null>
  src: string
  fullSrc: string
  enabled: boolean
  onUpgrade: (src: string) => void
}) {
  useEffect(() => {
    const image = imageRef.current
    if (!image || !enabled || !fullSrc || fullSrc === src) return
    let visible = false
    let upgraded = false
    // 缩略图先快速显示；只给可见且不足以覆盖物理像素的预览请求原图，兼容 Retina、缩放和窄栏详情。
    const checkResolution = () => {
      if (upgraded || !visible || !image.complete || !image.naturalWidth) return
      const rect = image.getBoundingClientRect()
      const pixelRatio = window.devicePixelRatio || 1
      if (rect.width * pixelRatio > image.naturalWidth + 1 || rect.height * pixelRatio > image.naturalHeight + 1) {
        upgraded = true
        disconnect()
        onUpgrade(fullSrc)
      }
    }
    const checkVisibility = () => {
      const rect = image.getBoundingClientRect()
      visible = rect.bottom > 0 && rect.right > 0 && rect.top < window.innerHeight && rect.left < window.innerWidth
      checkResolution()
    }
    const intersection = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((entries) => {
      visible = entries.some((entry) => entry.isIntersecting)
      checkResolution()
    })
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(checkResolution)
    intersection?.observe(image)
    resize?.observe(image)
    image.addEventListener('load', checkResolution)
    window.addEventListener('resize', checkResolution)
    if (!intersection) {
      window.addEventListener('scroll', checkVisibility, true)
      checkVisibility()
    }
    return disconnect

    function disconnect() {
      intersection?.disconnect()
      resize?.disconnect()
      image?.removeEventListener('load', checkResolution)
      window.removeEventListener('resize', checkResolution)
      if (!intersection) window.removeEventListener('scroll', checkVisibility, true)
    }
  }, [enabled, fullSrc, imageRef, onUpgrade, src])
}