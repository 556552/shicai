import { Layers, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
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
  nodes?: UniverseNode[]
  links?: UniverseLink[]
  onSelectNode?: (node: UniverseNode) => void
}

const DEFAULT_NODES: UniverseNode[] = [
  { id: '1', label: '周易卦象', x: -120, y: 80, z: 50, color: '#0071e3', radius: 6 },
  { id: '2', label: '量子力学不确定性', x: 140, y: -60, z: -40, color: '#34c759', radius: 5 },
  { id: '3', label: '生态系统平衡', x: 60, y: 110, z: 80, color: '#af52de', radius: 6 },
  { id: '4', label: '记忆曲级算法', x: -80, y: -100, z: -90, color: '#ff9500', radius: 4 },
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
  nodes = DEFAULT_NODES,
  links = DEFAULT_LINKS,
  onSelectNode,
}: KnowledgeUniverse3DProps) {
  void onSelectNode
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [rotX, setRotX] = useState(0.2)
  const [rotY, setRotY] = useState(0.3)
  const isDraggingRef = useRef(false)
  const lastMouseRef = useRef({ x: 0, y: 0 })

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let animId: number

    function render() {
      if (!canvas || !ctx) return
      const width = canvas.width
      const height = canvas.height
      const cx = width / 2
      const cy = height / 2
      const fov = 400

      ctx.clearRect(0, 0, width, height)

      // Project 3D to 2D
      const projected = nodes.map((node) => {
        // Rotate Y
        const cosY = Math.cos(rotY)
        const sinY = Math.sin(rotY)
        let x1 = node.x * cosY - node.z * sinY
        let z1 = node.z * cosY + node.x * sinY

        // Rotate X
        const cosX = Math.cos(rotX)
        const sinX = Math.sin(rotX)
        let y1 = node.y * cosX - z1 * sinX
        z1 = z1 * cosX + node.y * sinX

        const scale = fov / (fov + z1 + 300)
        const px = cx + x1 * scale
        const py = cy + y1 * scale
        const pr = (node.radius || 5) * scale

        return { ...node, px, py, pr, scale, z1 }
      })

      // Draw links
      ctx.lineWidth = 1
      links.forEach((link) => {
        const sourceNode = projected.find((n) => n.id === link.source)
        const targetNode = projected.find((n) => n.id === link.target)
        if (sourceNode && targetNode) {
          const grad = ctx.createLinearGradient(sourceNode.px, sourceNode.py, targetNode.px, targetNode.py)
          grad.addColorStop(0, sourceNode.color || 'rgba(0,113,227,0.4)')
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
          ctx.fillStyle = node.color || '#0071e3'
          ctx.shadowBlur = 12
          ctx.shadowColor = node.color || '#0071e3'
          ctx.fill()
          ctx.shadowBlur = 0

          // Draw label
          ctx.font = '11px -apple-system, BlinkMacSystemFont, sans-serif'
          ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
          ctx.fillText(node.label, node.px + node.pr + 6, node.py + 4)
        })

      setRotY((prev) => prev + 0.002)
      animId = requestAnimationFrame(render)
    }

    render()

    return () => {
      cancelAnimationFrame(animId)
    }
  }, [nodes, links, rotX, rotY])

  return (
    <div className={nativeClassNames('knowledge-universe-3d', className)}>
      <div className="knowledge-universe-toolbar">
        <div className="universe-title">
          <Layers size={15} className="universe-icon" />
          <span>3D 悬浮知识星空图谱</span>
        </div>
        <button
          type="button"
          className="universe-reset-btn"
          onClick={() => {
            setRotX(0.2)
            setRotY(0.3)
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
        onMouseDown={(e) => {
          isDraggingRef.current = true
          lastMouseRef.current = { x: e.clientX, y: e.clientY }
        }}
        onMouseMove={(e) => {
          if (!isDraggingRef.current) return
          const dx = e.clientX - lastMouseRef.current.x
          const dy = e.clientY - lastMouseRef.current.y
          setRotY((prev) => prev + dx * 0.005)
          setRotX((prev) => prev + dy * 0.005)
          lastMouseRef.current = { x: e.clientX, y: e.clientY }
        }}
        onMouseUp={() => {
          isDraggingRef.current = false
        }}
        onMouseLeave={() => {
          isDraggingRef.current = false
        }}
      />
    </div>
  )
}
