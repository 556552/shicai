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
  viewportHeight: number
  viewportWidth: number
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

/** Builds a viewport-safe sling path from the real click point to two cinematic anchors. */
export function createSpiderVerseGeometry(
  pointerLeft: number,
  pointerTop: number,
  viewportWidth: number,
  viewportHeight: number,
  id: number,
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
    viewportHeight: height,
    viewportWidth: width,
  }
}
