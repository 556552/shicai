import type { Page } from '@playwright/test'

/** 让浏览器解析 rem/max/calc，避免直接 parseFloat 自定义属性使尺寸门禁失效。 */
export async function resolvedCssLength(page: Page, property: string) {
  return page.evaluate((name) => {
    const probe = document.createElement('div')
    probe.style.cssText = 'all: initial; position: fixed; visibility: hidden; pointer-events: none;'
    probe.style.height = `var(${name})`
    document.body.append(probe)
    try {
      const pixels = Number.parseFloat(getComputedStyle(probe).height)
      if (!Number.isFinite(pixels)) throw new Error(`Cannot resolve CSS length: ${name}`)
      return pixels
    } finally {
      probe.remove()
    }
  }, property)
}