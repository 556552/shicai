import { readFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { expect, test } from '@playwright/test'

let fixture = ''
let styles = ''

test.beforeAll(async () => {
  const result = await build({
    stdin: { contents: `
      import React from 'react'
      import { createRoot } from 'react-dom/client'
      import { KnowledgeUniverse3D } from './src/ui/KnowledgeUniverse3D'
      import { AppleDesktopWidget } from './src/ui/AppleDesktopWidget'
      createRoot(document.getElementById('root')).render(<><KnowledgeUniverse3D title="知识星空预览" /><AppleDesktopWidget size="large" /></>)
    `, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true, write: false, jsx: 'automatic', format: 'iife',
  })
  fixture = result.outputFiles[0].text
  styles = (await Promise.all(['tokens', 'panels', 'accessibility'].map(name => readFile(`src/styles/apple-${name}.css`, 'utf8')))).join('\n')
})

test('graph preview follows semantic colors and live motion preferences without blocking manual controls', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' })
  await page.setContent('<main id="root"></main>')
  await page.addStyleTag({ content: styles + '\n:root { --semantic-text-on-action: #e9d2ad; } body { margin: 20px; } main { max-width: 760px; }' })
  await page.evaluate(() => {
    const original = CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText = function (...args: Parameters<typeof original>) {
      const canvas = this.canvas
      canvas.dataset.draws = String(Number(canvas.dataset.draws ?? 0) + 1)
      canvas.dataset.labelColor = String(this.fillStyle)
      return original.apply(this, args)
    }
  })
  await page.addScriptTag({ content: fixture })
  const canvas = page.getByRole('img', { name: /知识星空预览/ })
  await expect(canvas).toHaveAttribute('data-label-color', '#e9d2ad')
  await page.evaluate(() => document.documentElement.style.setProperty('--semantic-text-on-action', '#ccffee'))
  await expect(canvas).toHaveAttribute('data-label-color', '#ccffee')
  const image = () => canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL())
  const initial = await image()
  await canvas.focus()
  await canvas.press('ArrowRight')
  await expect.poll(image).not.toBe(initial)
  await canvas.press('Home')
  await expect.poll(image).toBe(initial)
  const box = await canvas.boundingBox()
  expect(box).not.toBeNull()
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
  await page.mouse.down()
  await page.mouse.move(box!.x + box!.width / 2 + 60, box!.y + box!.height / 2 + 20)
  await page.mouse.up()
  await expect.poll(image).not.toBe(initial)
  await page.getByRole('button', { name: '重置视角' }).click()
  await expect.poll(image).toBe(initial)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const draws = Number(await canvas.getAttribute('data-draws'))
  await expect.poll(async () => Number(await canvas.getAttribute('data-draws'))).toBeGreaterThan(draws + 20)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const stopped = await image()
  await page.waitForTimeout(120)
  expect(await image()).toBe(stopped)
  await expect(page.locator('.apple-widget-body')).toHaveCSS('cursor', 'auto')
  await page.locator('.apple-widget-body').click()
  await expect(page.locator('.apple-desktop-widget')).not.toHaveClass(/is-flipped/)
})