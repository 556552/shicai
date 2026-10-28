import type { AmbientPalette } from './visualIdentity'

export type FullscreenPaletteSource = 'preset' | 'result'

/** 无图时使用独立产品默认色板；调用方可覆盖，不改变素材/结果本身的视觉身份。 */
export { DEFAULT_FULLSCREEN_FALLBACK_PALETTE } from './visualIdentity'
import { DEFAULT_FULLSCREEN_FALLBACK_PALETTE } from './visualIdentity'

/** 所有无图来源共用渐变几何；显式 gradient 仍可覆盖角度、色点和停靠位置。 */
export function createFullscreenFallbackGradient(
  palette: Pick<AmbientPalette, 'primary' | 'secondary' | 'accent'> = DEFAULT_FULLSCREEN_FALLBACK_PALETTE,
) {
  return `linear-gradient(135.5261421085407deg, ${palette.primary} 14.286%, ${palette.secondary} 50%, ${palette.accent} 85.714%)`
}

export const DEFAULT_FULLSCREEN_FALLBACK_GRADIENT = createFullscreenFallbackGradient()