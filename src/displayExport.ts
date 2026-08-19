/*
 * 展示内容的导出。
 *
 * 此前只能导出 .txt。Markdown 与 HTML 都由已有素材直接得到——正文本身就是 Markdown，渲染后的 DOM 就是
 * HTML；PDF 走浏览器打印，因为应用已经有 @media print 把页面还原成文档的样式，不需要再引一个 PDF 库。
 */

export type DisplayExportFormat = 'markdown' | 'html'

const EXPORT_MIME: Record<DisplayExportFormat, string> = {
  html: 'text/html;charset=utf-8',
  markdown: 'text/markdown;charset=utf-8',
}

const EXPORT_EXTENSION: Record<DisplayExportFormat, string> = {
  html: 'html',
  markdown: 'md',
}

export function displayExportFileName(baseName: string, format: DisplayExportFormat) {
  const safeBase = baseName.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'export'
  return `${safeBase}.${EXPORT_EXTENSION[format]}`
}

/** 触发下载。与 downloadTextFileFromBrowser 的区别只在于要带上正确的 MIME，浏览器才会给对扩展名。 */
export function downloadDisplayFile(fileName: string, content: string, format: DisplayExportFormat) {
  const blob = new Blob([content], { type: EXPORT_MIME[format] })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
  return fileName
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/*
 * 导出的 HTML 必须能脱离应用独立打开，所以样式只能内联一份，不能引用应用的样式表。
 *
 * 配色全部走 CSS 系统颜色关键字（Canvas / CanvasText / LinkText / GrayText），不写任何具体色值：
 * 导出的文档应该跟随读者的阅读环境——深浅色、高对比度、强制颜色模式都自动成立——而不是把应用的品牌色
 * 焊死在产物里。排版规则则保持与产品一致：同样的中文字体栈、同样的舒适行宽、同样的中文断行。
 */
const STANDALONE_STYLES = `
:root { color-scheme: light dark; }
* { box-sizing: border-box; }
body {
  margin: 0 auto;
  max-width: 40em;
  padding: 4vh 6vw 12vh;
  background: Canvas;
  color: CanvasText;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  font-size: 17px;
  line-height: 1.7;
  text-rendering: optimizeLegibility;
  -webkit-font-smoothing: antialiased;
}
:lang(zh) { line-break: strict; }
h1, h2, h3, h4, h5, h6 { line-height: 1.32; text-wrap: balance; margin: 1.6em 0 0.5em; }
h1 { font-size: 1.6em; }
h2 { font-size: 1.3em; }
h3 { font-size: 1.15em; }
p, ul, ol, blockquote, pre, figure, table { margin: 1em 0; }
p, li { text-wrap: pretty; }
ul, ol { padding-left: 1.6em; }
blockquote {
  margin-inline: 0;
  padding-left: 1em;
  border-left: 2px solid GrayText;
  color: GrayText;
}
blockquote > * + * { margin-top: 0.75em; }
a { color: LinkText; text-underline-offset: 2px; }
code, pre, kbd {
  font-family: "SF Mono", ui-monospace, Menlo, Consolas, "PingFang SC", monospace;
  font-size: 0.88em;
}
code { padding: 1px 4px; border-radius: 4px; background: color-mix(in srgb, CanvasText 8%, Canvas); }
pre {
  overflow-x: auto;
  padding: 12px 14px;
  border: 1px solid color-mix(in srgb, CanvasText 22%, Canvas);
  border-radius: 8px;
  background: color-mix(in srgb, CanvasText 4%, Canvas);
  line-height: 1.55;
}
pre code { padding: 0; background: none; }
img, video { max-width: 100%; height: auto; border-radius: 8px; }
table { width: 100%; border-collapse: collapse; }
th, td {
  padding: 8px 12px;
  border: 1px solid color-mix(in srgb, CanvasText 22%, Canvas);
  text-align: left;
  vertical-align: top;
}
th { background: color-mix(in srgb, CanvasText 8%, Canvas); font-weight: 600; }
figure { margin-inline: 0; }
hr { border: 0; border-top: 1px solid color-mix(in srgb, CanvasText 22%, Canvas); }
@media print {
  body { max-width: none; padding: 0; }
  h1, h2, h3, h4, h5, h6 { break-after: avoid-page; }
  pre, blockquote, table, figure, img { break-inside: avoid; }
  thead { display: table-header-group; }
}
`.trim()

/** 把渲染后的正文包成一份能独立打开、也能直接打印的 HTML 文档。 */
export function standaloneHtmlDocument({ bodyHtml, title }: { bodyHtml: string; title: string }) {
  const safeTitle = escapeHtml(title.trim() || '导出内容')
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safeTitle}</title>
<style>
${STANDALONE_STYLES}
</style>
</head>
<body>
<h1>${safeTitle}</h1>
${bodyHtml}
</body>
</html>`
}

let printStylesPromise: Promise<unknown> | null = null

/** 确保打印样式已加载。可重复调用，只会真正加载一次。 */
export function ensurePrintStyles() {
  if (!printStylesPromise) {
    printStylesPromise = import('./modules/printStyleLoader').catch((error) => {
      // 加载失败就重置，下次还能再试；打印本身不该被样式加载挡住。
      printStylesPromise = null
      throw error
    })
  }
  return printStylesPromise
}

/**
 * 交给浏览器打印，由系统对话框的「存为 PDF」出文件。
 *
 * 不引 PDF 库是有意的：应用已有一套 @media print 把界面还原成文档（隐藏导航、展开截断、长表格重复表头），
 * 打印链路天然享有这些规则，也天然支持用户自选纸张与页边距。自绘 PDF 反而要把这些再实现一遍。
 *
 * 打印样式是懒加载的，所以这里先等它就位再唤起打印对话框——否则会打出一份带侧栏和截断正文的页面。
 */
export async function printDisplayDocument() {
  if (typeof window === 'undefined' || typeof window.print !== 'function') return false
  try {
    await ensurePrintStyles()
  } catch {
    // 样式没拿到也要让用户能打印，只是排版退回屏幕样式。
  }
  window.print()
  return true
}
