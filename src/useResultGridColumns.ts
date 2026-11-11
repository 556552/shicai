import { useLayoutEffect, useState } from 'react'
import type { ResultDisplayMode } from './displayEngine'
import type { ResultDensity } from './resultTypes'
import { initialResultGridWidth, resultGridColumnCount } from './resultGridLayout'

export function useResultGridColumns(
  fullscreen: boolean,
  mode: Exclude<ResultDisplayMode, 'auto'>,
  density: ResultDensity,
  columnCount?: number,
  contentMinWidth = 36,
) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null)
  const [columns, setColumns] = useState(() => resultGridColumnCount(
    fullscreen,
    mode,
    density,
    initialResultGridWidth(fullscreen),
    columnCount,
    contentMinWidth,
  ))

  useLayoutEffect(() => {
    if (!container) return
    const grid = container
    let frame = 0
    let observedCard: HTMLElement | null = null
    // 沿用同一个观察器，仅采样一张卡片；字号/触控令牌变化也会触发重新计算。
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(update)
    })
    function update() {
      const card = fullscreen && mode === 'card' ? grid.querySelector<HTMLElement>('.media-result-card') : null
      const measured = card?.parentElement ? {
        minWidth: Number.parseFloat(window.getComputedStyle(card).minWidth),
        gap: Number.parseFloat(window.getComputedStyle(card.parentElement).columnGap),
      } : undefined
      const next = resultGridColumnCount(fullscreen, mode, density, grid.clientWidth, columnCount, contentMinWidth, measured)
      setColumns((current) => current === next ? current : next)
      if (observedCard !== card) {
        if (observedCard) observer?.unobserve(observedCard)
        observedCard = card
        if (card) observer?.observe(card)
      }
    }
    observer?.observe(container)
    update()
    return () => {
      window.cancelAnimationFrame(frame)
      observer?.disconnect()
    }
  }, [columnCount, container, contentMinWidth, density, fullscreen, mode])

  return [setContainer, columns] as const
}