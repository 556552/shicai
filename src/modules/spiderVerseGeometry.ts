export type SpiderVerseGeometry = {
  anchorX: number
  anchorY: number
  crossControlX: number
  crossControlY: number
  crossPath: string
  echoPath: string
  primaryPath: string
  pointerX: number
  pointerY: number
  secondaryAnchorX: number
  secondaryAnchorY: number
  targetWeb?: SpiderVerseTargetWeb
  viewportHeight: number
  viewportWidth: number
}

export type SpiderVerseTargetBounds = {
  height: number
  left: number
  top: number
  width: number
}

export type SpiderVerseTargetWeb = {
  centerX: number
  centerY: number
  framePath: string
  meshPath: string
}

export type SpiderVerseWebBloom = {
  nodes: Array<{ x: number; y: number }>
  rings: string[]
  threads: string[]
}

function clamp(value: number, minimum: number, maximum: number) {
  const lower = Math.min(minimum, maximum)
  const upper = Math.max(minimum, maximum)
  return Math.min(upper, Math.max(lower, value))
}

function finiteOr(value: number, fallback: number) {
  return Number.isFinite(value) ? value : fallback
}

function normalizedId(value: number) {
  return Number.isFinite(value)
    ? Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.trunc(value)))
    : 0
}

function rounded(value: number) {
  return Math.round(value * 10) / 10
}

function point(value: number) {
  return `${rounded(value)}`
}

/** Builds a local web bloom around the click point for the web-shooter beat. */
export function createSpiderVerseWebBloom(
  geometry: SpiderVerseGeometry,
  id: number,
): SpiderVerseWebBloom {
  const width = Math.max(1, finiteOr(geometry.viewportWidth, 1))
  const height = Math.max(1, finiteOr(geometry.viewportHeight, 1))
  const pointerX = clamp(finiteOr(geometry.pointerX, width / 2), 0, width)
  const pointerY = clamp(finiteOr(geometry.pointerY, height / 2), 0, height)
  const safeId = normalizedId(id)
  const radius = Math.max(0.5, Math.min(232, Math.min(width, height) * 0.34))
  const radiusX = Math.min(width * 0.48, radius * (0.92 + (safeId % 3) * 0.06))
  const radiusY = Math.min(height * 0.48, radius * (0.82 + (safeId % 4) * 0.055))
  const centerX = clamp(pointerX, radiusX, width - radiusX)
  const centerY = clamp(pointerY, radiusY, height - radiusY)
  const nodeCount = 9 + (safeId % 3)
  const angleOffset = ((safeId % 8) - 3.5) * 0.11
  const nodes = Array.from({ length: nodeCount }, (_, index) => {
    const angle = angleOffset + (Math.PI * 2 * index) / nodeCount
    return {
      x: rounded(clamp(centerX + Math.cos(angle) * radiusX, 0, width)),
      y: rounded(clamp(centerY + Math.sin(angle) * radiusY, 0, height)),
    }
  })
  const threads = nodes.map((node, index) => {
    const wobble = ((index + safeId) % 5) - 2
    const controlX = clamp(pointerX + (node.x - pointerX) * 0.48 + wobble * 12, 0, width)
    const controlY = clamp(pointerY + (node.y - pointerY) * 0.48 - wobble * 9, 0, height)
    return `M ${point(pointerX)} ${point(pointerY)} Q ${point(controlX)} ${point(controlY)} ${point(node.x)} ${point(node.y)}`
  })
  const rings = [0.38, 0.63, 0.86].map((scale, ringIndex) => {
    const ringX = radiusX * scale
    const ringY = radiusY * scale
    const points = Array.from({ length: nodeCount + 1 }, (_, index) => {
      const angle = angleOffset + (Math.PI * 2 * index) / nodeCount
      return {
        x: centerX + Math.cos(angle) * ringX,
        y: centerY + Math.sin(angle) * ringY,
      }
    })
    const first = points[0]
    const commands = [`M ${point(first.x)} ${point(first.y)}`]
    for (let index = 1; index < points.length; index += 1) {
      const previous = points[index - 1]
      const current = points[index]
      const controlX = clamp((previous.x + current.x) / 2 + ((ringIndex + safeId) % 3 - 1) * 4, 0, width)
      const controlY = clamp((previous.y + current.y) / 2 - ((ringIndex + index) % 2 ? 3 : -3), 0, height)
      commands.push(`Q ${point(controlX)} ${point(controlY)} ${point(current.x)} ${point(current.y)}`)
    }
    return commands.join(' ')
  })
  return { nodes, rings, threads }
}

function createSpiderVerseTargetWeb(
  bounds: SpiderVerseTargetBounds | undefined,
  viewportWidth: number,
  viewportHeight: number,
): SpiderVerseTargetWeb | undefined {
  if (!bounds) return undefined
  const rawLeft = finiteOr(bounds.left, 0)
  const rawTop = finiteOr(bounds.top, 0)
  const rawWidth = Math.max(0, finiteOr(bounds.width, 0))
  const rawHeight = Math.max(0, finiteOr(bounds.height, 0))
  if (rawWidth < 1 || rawHeight < 1) return undefined

  const padding = Math.min(18, Math.max(7, Math.min(rawWidth, rawHeight) * 0.16))
  const left = clamp(rawLeft - padding, 0, viewportWidth)
  const top = clamp(rawTop - padding, 0, viewportHeight)
  const right = clamp(rawLeft + rawWidth + padding, 0, viewportWidth)
  const bottom = clamp(rawTop + rawHeight + padding, 0, viewportHeight)
  const centerX = (left + right) / 2
  const centerY = (top + bottom) / 2
  const innerX = Math.max(2, (right - left) * 0.19)
  const innerY = Math.max(2, (bottom - top) * 0.22)
  const framePath = [
    `M ${point(centerX)} ${point(top)}`,
    `Q ${point(right)} ${point(top)} ${point(right)} ${point(centerY)}`,
    `Q ${point(right)} ${point(bottom)} ${point(centerX)} ${point(bottom)}`,
    `Q ${point(left)} ${point(bottom)} ${point(left)} ${point(centerY)}`,
    `Q ${point(left)} ${point(top)} ${point(centerX)} ${point(top)}`,
  ].join(' ')
  const meshPath = [
    `M ${point(left)} ${point(top)} L ${point(right)} ${point(bottom)}`,
    `M ${point(right)} ${point(top)} L ${point(left)} ${point(bottom)}`,
    `M ${point(centerX)} ${point(top)} L ${point(centerX)} ${point(bottom)}`,
    `M ${point(left)} ${point(centerY)} L ${point(right)} ${point(centerY)}`,
    `M ${point(centerX)} ${point(top + innerY)} L ${point(right - innerX)} ${point(centerY)} L ${point(centerX)} ${point(bottom - innerY)} L ${point(left + innerX)} ${point(centerY)} Z`,
  ].join(' ')

  return {
    centerX: rounded(centerX),
    centerY: rounded(centerY),
    framePath,
    meshPath,
  }
}

/** Creates deterministic bio-electric bolts that jump from the click to both web anchors. */
export function createSpiderVerseVenomArcs(
  geometry: SpiderVerseGeometry,
  id: number,
): string[] {
  const width = Math.max(1, finiteOr(geometry.viewportWidth, 1))
  const height = Math.max(1, finiteOr(geometry.viewportHeight, 1))
  const originX = clamp(finiteOr(geometry.pointerX, width / 2), 0, width)
  const originY = clamp(finiteOr(geometry.pointerY, height / 2), 0, height)
  const safeId = normalizedId(id)
  const targets = [
    {
      x: clamp(finiteOr(geometry.anchorX, width), 0, width),
      y: clamp(finiteOr(geometry.anchorY, height * 0.2), 0, height),
    },
    {
      x: clamp(finiteOr(geometry.secondaryAnchorX, width * 0.75), 0, width),
      y: clamp(finiteOr(geometry.secondaryAnchorY, height * 0.85), 0, height),
    },
  ]

  return targets.map((target, arcIndex) => {
    const dx = target.x - originX
    const dy = target.y - originY
    const distance = Math.max(1, Math.hypot(dx, dy))
    const normalX = -dy / distance
    const normalY = dx / distance
    const commands = [`M ${point(originX)} ${point(originY)}`]
    for (let segment = 1; segment <= 7; segment += 1) {
      const progress = segment / 7
      const terminal = segment === 7
      const polarity = (segment + safeId + arcIndex) % 2 ? 1 : -1
      const amplitude = terminal ? 0 : Math.min(34, distance * 0.055) * polarity * (0.65 + ((segment + safeId) % 3) * 0.17)
      const x = clamp(originX + dx * progress + normalX * amplitude, 0, width)
      const y = clamp(originY + dy * progress + normalY * amplitude, 0, height)
      commands.push(`L ${point(x)} ${point(y)}`)
    }
    return commands.join(' ')
  })
}

/** Builds a viewport-safe sling path from the real click point to two cinematic anchors. */
export function createSpiderVerseGeometry(
  pointerLeft: number,
  pointerTop: number,
  viewportWidth: number,
  viewportHeight: number,
  id: number,
  targetBounds?: SpiderVerseTargetBounds,
): SpiderVerseGeometry {
  const width = Math.max(1, finiteOr(viewportWidth, 1))
  const height = Math.max(1, finiteOr(viewportHeight, 1))
  const safeId = normalizedId(id)
  const pointerX = clamp(finiteOr(pointerLeft, width / 2), 0, width)
  const pointerY = clamp(finiteOr(pointerTop, height / 2), 0, height)
  const direction = pointerX <= width / 2 ? 1 : -1
  const edgeInset = Math.min(72, Math.max(18, width * 0.055), width / 2)
  const anchorX = direction > 0 ? width - edgeInset : edgeInset
  const anchorInset = Math.min(18, height / 2)
  const anchorY = pointerY <= height * 0.38
    ? clamp(height * (0.16 + (safeId % 3) * 0.045), anchorInset, height - anchorInset)
    : clamp(height * (0.06 + (safeId % 2) * 0.035), anchorInset, height - anchorInset)
  const bow = Math.min(132, Math.max(44, height * 0.16))
  const controlX = clamp((pointerX + anchorX) / 2 + direction * ((safeId % 3) - 1) * 18, 0, width)
  const controlY = clamp(Math.max(pointerY, anchorY) + bow, 0, height)
  const secondaryAnchorX = direction > 0 ? width * 0.78 : width * 0.22
  const secondaryAnchorY = clamp(height * 0.88, anchorInset, height - anchorInset)
  const crossControlX = clamp((pointerX + secondaryAnchorX) / 2 - direction * 72, 0, width)
  const crossControlY = clamp((pointerY + secondaryAnchorY) / 2 + ((safeId % 2) ? 34 : -24), 0, height)
  const echoOffset = direction * (10 + (safeId % 3) * 2)

  return {
    anchorX: rounded(anchorX),
    anchorY: rounded(anchorY),
    crossControlX: rounded(crossControlX),
    crossControlY: rounded(crossControlY),
    crossPath: `M ${point(pointerX)} ${point(pointerY)} Q ${point(crossControlX)} ${point(crossControlY)} ${point(secondaryAnchorX)} ${point(secondaryAnchorY)}`,
    echoPath: `M ${point(pointerX)} ${point(pointerY + 5)} Q ${point(controlX + echoOffset)} ${point(controlY + 9)} ${point(anchorX)} ${point(anchorY + 6)}`,
    primaryPath: `M ${point(pointerX)} ${point(pointerY)} Q ${point(controlX)} ${point(controlY)} ${point(anchorX)} ${point(anchorY)}`,
    pointerX: rounded(pointerX),
    pointerY: rounded(pointerY),
    secondaryAnchorX: rounded(secondaryAnchorX),
    secondaryAnchorY: rounded(secondaryAnchorY),
    targetWeb: createSpiderVerseTargetWeb(targetBounds, width, height),
    viewportHeight: height,
    viewportWidth: width,
  }
}
