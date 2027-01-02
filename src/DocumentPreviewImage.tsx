import { useEffect, useRef } from 'react'

// 列表和图库共用可见性策略，未滚入视口的输出无需创建 URL 或解码位图。
export function DocumentPreviewImage({ file, alt, className }: { file: File; alt: string; className?: string }) {
  const image = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const element = image.current
    if (!element) return
    let url = ''
    function display(visible: boolean) {
      if (!element) return
      if (visible && !url) {
        url = URL.createObjectURL(file)
        element.src = url
      } else if (!visible && url) {
        element.removeAttribute('src')
        URL.revokeObjectURL(url)
        url = ''
      }
    }
    const observer = typeof IntersectionObserver === 'undefined' ? null
      : new IntersectionObserver(([entry]) => display(entry.isIntersecting), { rootMargin: '200px' })
    if (observer) observer.observe(element)
    else display(true)
    return () => { observer?.disconnect(); display(false) }
  }, [file])
  return <img ref={image} className={className} alt={alt} loading="lazy" />
}