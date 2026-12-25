import { Layers, RotateCcw } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type UniverseNode = {
  id: string
  label: string
  x: number
  y: number
  z: number
  color?: string
  radius?: number
}

export type UniverseLink = {
  source: string
  target: string
}

export type KnowledgeUniverse3DProps = {
  className?: string
  title?: string
  nodes?: UniverseNode[]
  links?: UniverseLink[]
  onSelectNode?: (node: UniverseNode) => void
}

const DEFAULT_NODES: UniverseNode[] = [
  { id: '1', label: '周易卦象', x: -120, y: 80, z: 50, color: '#1d5286', radius: 6 },
  { id: '2', label: '量子力学不确定性', x: 140, y: -60, z: -40, color: '#34c759', radius: 5 },
  { id: '3', label: '生态系统平衡', x: 60, y: 110, z: 80, color: '#af52de', radius: 6 },
  { id: '4', label: '记忆曲线算法', x: -80, y: -100, z: -90, color: '#ff9500', radius: 4 },
  { id: '5', label: '卡片盒笔记法', x: 100, y: 40, z: 110, color: '#ff2d55', radius: 5 },
]

const DEFAULT_LINKS: UniverseLink[] = [
  { source: '1', target: '2' },
  { source: '1', target: '3' },
  { source: '2', target: '4' },
  { source: '3', target: '5' },
]

export function KnowledgeUniverse3D({
  className,
  title = '3D 悬浮知识星空图谱',
  nodes = DEFAULT_NODES,
  links = DEFAULT_LINKS,
  onSelectNode,
}: KnowledgeUniverse3DProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rotationRef = useRef({ x: 0.2, y: 0.3 })
  const isDraggingRef = useRef(false)
  const didDragRef = useRef(false)
  const lastPointerRef = useRef({ x: 0, y: 0 })
  const requestRenderRef = useRef<() => void>(() => undefined)
  const projectedNodesRef = useRef<Array<UniverseNode & { px: number; py: number; pr: number; z1: number }>>([])

  useEffect(() => {
    const mountedCanvas = canvasRef.current
    if (!mountedCanvas) return
    const mountedContext = mountedCanvas.getContext('2d')
    if (!mountedContext) return
    // Stable non-null aliases keep the animation callbacks independent from ref lifecycle narrowing.
    const canvasElement: HTMLCanvasElement = mountedCanvas
    const ctx: CanvasRenderingContext2D = mountedContext

    let animId = 0
    let renderWidth = 720
    let renderHeight = 420
    let renderScale = 1
    let inViewport = true
    let pageVisible = document.visibilityState === 'visible'
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)')
    let reduceMotion = motionPreference.matches
    let labelColor = getComputedStyle(canvasElement).color
    let appearanceDirty = false

    const scheduleRender = () => {
      if (animId || !inViewport || !pageVisible) return
      animId = requestAnimationFrame(render)
    }

    function resizeCanvas() {
      const rect = canvasElement.getBoundingClientRect()
      renderWidth = Math.max(1, rect.width)
      renderHeight = Math.max(1, rect.height)
      renderScale = Math.min(2, Math.max(1, window.devicePixelRatio || 1))
      const backingWidth = Math.round(renderWidth * renderScale)
      const backingHeight = Math.round(renderHeight * renderScale)
      if (canvasElement.width !== backingWidth) canvasElement.width = backingWidth
      if (canvasElement.height !== backingHeight) canvasElement.height = backingHeight
    }

    function render() {
      animId = 0
      if (appearanceDirty) {
        labelColor = getComputedStyle(canvasElement).color
        appearanceDirty = false
      }
      ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0)
      const width = renderWidth
      const height = renderHeight
      const cx = width / 2
      const cy = height / 2
      const fov = 400

      ctx.clearRect(0, 0, width, height)
      const rotation = rotationRef.current
      const cosY = Math.cos(rotation.y)
      const sinY = Math.sin(rotation.y)
      const cosX = Math.cos(rotation.x)
      const sinX = Math.sin(rotation.x)

      // Project 3D to 2D
      const projected = nodes.map((node) => {
        // Rotate Y
        const x1 = node.x * cosY - node.z * sinY
        let z1 = node.z * cosY + node.x * sinY

        // Rotate X
        const y1 = node.y * cosX - z1 * sinX
        z1 = z1 * cosX + node.y * sinX

        const depth = fov + z1 + 300
        if (depth <= 1) return null
        const scale = fov / depth
        const px = cx + x1 * scale
        const py = cy + y1 * scale
        const pr = (node.radius || 5) * scale

        return { ...node, px, py, pr, z1 }
      }).filter((node) => node !== null)
      projectedNodesRef.current = projected
      const projectedById = new Map(projected.map((node) => [node.id, node]))

      // Draw links
      ctx.lineWidth = 1
      links.forEach((link) => {
        const sourceNode = projectedById.get(link.source)
        const targetNode = projectedById.get(link.target)
        if (sourceNode && targetNode) {
          const grad = ctx.createLinearGradient(sourceNode.px, sourceNode.py, targetNode.px, targetNode.py)
          grad.addColorStop(0, sourceNode.color || 'rgba(29,82,134,0.4)')
          grad.addColorStop(1, targetNode.color || 'rgba(52,199,89,0.4)')
          ctx.strokeStyle = grad
          ctx.beginPath()
          ctx.moveTo(sourceNode.px, sourceNode.py)
          ctx.lineTo(targetNode.px, targetNode.py)
          ctx.stroke()
        }
      })

      // Draw nodes (sorted by Z depth)
      projected
        .sort((a, b) => b.z1 - a.z1)
        .forEach((node) => {
          ctx.beginPath()
          ctx.arc(node.px, node.py, Math.max(2, node.pr), 0, Math.PI * 2)
          ctx.fillStyle = node.color || '#1d5286'
          ctx.shadowBlur = 12
          ctx.shadowColor = node.color || '#1d5286'
          ctx.fill()
          ctx.shadowBlur = 0

          // Draw label
          ctx.font = '11px -apple-system, BlinkMacSystemFont, sans-serif'
          ctx.fillStyle = labelColor
          ctx.fillText(node.label, node.px + node.pr + 6, node.py + 4)
        })

      if (!reduceMotion && inViewport && pageVisible) {
        rotationRef.current.y += 0.002
        scheduleRender()
      }
    }

    resizeCanvas()
    const resizeObserver = new ResizeObserver(() => {
      resizeCanvas()
      scheduleRender()
    })
    resizeObserver.observe(canvasElement)
    const intersectionObserver = new IntersectionObserver(([entry]) => {
      inViewport = entry?.isIntersecting ?? false
      if (inViewport) scheduleRender()
      else if (animId) {
        cancelAnimationFrame(animId)
        animId = 0
      }
    })
    intersectionObserver.observe(canvasElement)
    const handleVisibilityChange = () => {
      pageVisible = document.visibilityState === 'visible'
      if (pageVisible) scheduleRender()
      else if (animId) {
        cancelAnimationFrame(animId)
        animId = 0
      }
    }
    // 系统偏好可在面板打开时变化；立刻停止自动旋转，手动拖动与重置仍可重绘。
    const handleMotionChange = () => {
      reduceMotion = motionPreference.matches
      cancelAnimationFrame(animId)
      animId = 0
      scheduleRender()
    }
    // 只在主题输入变化时读取语义前景，避免动画逐帧触发样式计算。
    const refreshAppearance = () => {
      appearanceDirty = true
      scheduleRender()
    }
    const handleColorTransition = (event: TransitionEvent) => {
      if (event.target === canvasElement && event.propertyName === 'color') refreshAppearance()
    }
    const appearanceObserver = new MutationObserver(refreshAppearance)
    appearanceObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class', 'data-theme'] })
    canvasElement.addEventListener('transitionend', handleColorTransition)
    motionPreference.addEventListener('change', handleMotionChange)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    requestRenderRef.current = scheduleRender
    scheduleRender()

    return () => {
      resizeObserver.disconnect()
      intersectionObserver.disconnect()
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      motionPreference.removeEventListener('change', handleMotionChange)
      appearanceObserver.disconnect()
      canvasElement.removeEventListener('transitionend', handleColorTransition)
      cancelAnimationFrame(animId)
      requestRenderRef.current = () => undefined
    }
  }, [nodes, links])

  function finishPointerInteraction(pointerId: number, clientX: number, clientY: number) {
    const canvas = canvasRef.current
    if (!canvas || !isDraggingRef.current) return
    isDraggingRef.current = false
    if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId)
    if (didDragRef.current || !onSelectNode) return
    const rect = canvas.getBoundingClientRect()
    const x = clientX - rect.left
    const y = clientY - rect.top
    const hit = projectedNodesRef.current.findLast((node) => Math.hypot(node.px - x, node.py - y) <= Math.max(12, node.pr + 6))
    if (!hit) return
    const selectedNode = nodes.find((node) => node.id === hit.id)
    if (selectedNode) onSelectNode(selectedNode)
  }

  return (
    <div className={nativeClassNames('knowledge-universe-3d', className)}>
      <div className="knowledge-universe-toolbar">
        <div className="universe-title">
          <Layers size={15} className="universe-icon" />
          <span>{title}</span>
        </div>
        <button
          type="button"
          className="universe-reset-btn"
          onClick={() => {
            rotationRef.current = { x: 0.2, y: 0.3 }
            requestRenderRef.current()
          }}
        >
          <RotateCcw size={13} />
          <span>重置视角</span>
        </button>
      </div>

      <canvas
        ref={canvasRef}
        width={720}
        height={420}
        className="knowledge-universe-canvas"
        tabIndex={0}
        role="img"
        aria-label={`${title}，可拖动或使用方向键旋转，Home 重置视角${onSelectNode ? '，可点选节点' : ''}`}
        onKeyDown={(event) => {
          if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229
            || event.altKey || event.ctrlKey || event.metaKey) return
          if (event.key === 'Home') rotationRef.current = { x: 0.2, y: 0.3 }
          else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') rotationRef.current.y += event.key === 'ArrowLeft' ? -0.1 : 0.1
          else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') rotationRef.current.x += event.key === 'ArrowUp' ? -0.1 : 0.1
          else return
          event.preventDefault()
          requestRenderRef.current()
        }}
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary) return
          isDraggingRef.current = true
          didDragRef.current = false
          lastPointerRef.current = { x: event.clientX, y: event.clientY }
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={(event) => {
          if (!isDraggingRef.current) return
          const dx = event.clientX - lastPointerRef.current.x
          const dy = event.clientY - lastPointerRef.current.y
          if (Math.abs(dx) + Math.abs(dy) > 1) didDragRef.current = true
          rotationRef.current.y += dx * 0.005
          rotationRef.current.x += dy * 0.005
          lastPointerRef.current = { x: event.clientX, y: event.clientY }
          requestRenderRef.current()
        }}
        onPointerUp={(event) => finishPointerInteraction(event.pointerId, event.clientX, event.clientY)}
        onPointerCancel={(event) => {
          isDraggingRef.current = false
          if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
        }}
      />
    </div>
  )
}