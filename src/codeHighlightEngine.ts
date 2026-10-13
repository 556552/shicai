import type { HighlighterCore, LanguageRegistration, ThemeRegistration } from 'shiki/core'
import { readableForegroundColor } from './modules/appearancePalette'

/*
 * Shiki 高亮引擎，不碰 DOM。
 *
 * 从 CodeBlock 抽出来是为了让它能同时跑在 Worker 里和主线程上：Worker 是常规路径，主线程只是 Worker
 * 不可用时的兜底。净化（DOMPurify）留在调用方，因为那一步需要 DOM，而且比高亮便宜得多。
 */

// 语言白名单：规范 id → 细粒度语法包 loader。只有白名单内的语言会加载语法并高亮，
// 其余语言保持纯文本回退展示；需要支持新语言时在此表追加条目即可。
const SHIKI_LANGUAGE_LOADERS: Record<string, () => Promise<{ default: LanguageRegistration[] }>> = {
  c: () => import('@shikijs/langs/c'),
  cpp: () => import('@shikijs/langs/cpp'),
  csharp: () => import('@shikijs/langs/csharp'),
  css: () => import('@shikijs/langs/css'),
  diff: () => import('@shikijs/langs/diff'),
  go: () => import('@shikijs/langs/go'),
  html: () => import('@shikijs/langs/html'),
  java: () => import('@shikijs/langs/java'),
  javascript: () => import('@shikijs/langs/javascript'),
  json: () => import('@shikijs/langs/json'),
  jsx: () => import('@shikijs/langs/jsx'),
  markdown: () => import('@shikijs/langs/markdown'),
  python: () => import('@shikijs/langs/python'),
  rust: () => import('@shikijs/langs/rust'),
  shellscript: () => import('@shikijs/langs/shellscript'),
  sql: () => import('@shikijs/langs/sql'),
  tsx: () => import('@shikijs/langs/tsx'),
  typescript: () => import('@shikijs/langs/typescript'),
  xml: () => import('@shikijs/langs/xml'),
  yaml: () => import('@shikijs/langs/yaml'),
}

// 别名 → 白名单规范 id，与各语法包自带的 aliases 元数据一致，保持旧全量入口的别名解析行为
const SHIKI_LANGUAGE_ALIASES: Record<string, string> = {
  bash: 'shellscript',
  'c#': 'csharp',
  'c++': 'cpp',
  cjs: 'javascript',
  cs: 'csharp',
  cts: 'typescript',
  js: 'javascript',
  md: 'markdown',
  mjs: 'javascript',
  mts: 'typescript',
  py: 'python',
  rs: 'rust',
  sh: 'shellscript',
  shell: 'shellscript',
  ts: 'typescript',
  yml: 'yaml',
  zsh: 'shellscript',
}

// 主题白名单：与 codeThemeForColorScheme 的取值对应的细粒度主题包 loader
const SHIKI_THEME_LOADERS: Record<string, () => Promise<{ default: ThemeRegistration }>> = {
  'github-dark': () => import('@shikijs/themes/github-dark'),
  'github-light': () => import('@shikijs/themes/github-light'),
}

// shiki core 内置的纯文本特殊语言，无需加载语法包即可渲染
const SHIKI_PLAIN_LANGUAGES = new Set(['text', 'plain', 'plaintext', 'txt', 'ansi'])

// 单例 highlighter 与语言/主题加载缓存，跨调用共享避免重复请求
let shikiHighlighterPromise: Promise<HighlighterCore> | null = null
const shikiLanguageLoads = new Map<string, Promise<void>>()
const shikiThemeLoads = new Map<string, Promise<void>>()

// 创建细粒度 highlighter：JS 正则引擎替代 oniguruma wasm，语言与主题均按需加载
function acquireShikiHighlighter() {
  if (!shikiHighlighterPromise) {
    shikiHighlighterPromise = Promise.all([
      import('shiki/core'),
      import('shiki/engine/javascript'),
    ]).then(([{ createHighlighterCore }, { createJavaScriptRegexEngine }]) =>
      createHighlighterCore({ themes: [], langs: [], engine: createJavaScriptRegexEngine() }),
    )
    // 创建失败时清空缓存，后续渲染可重试
    shikiHighlighterPromise.catch(() => {
      shikiHighlighterPromise = null
    })
  }
  return shikiHighlighterPromise
}

/** 将展示语言解析为可高亮的规范 id；不在白名单内时返回 null（由调用方走纯文本回退）。 */
export function resolveShikiLanguage(language: string) {
  if (SHIKI_PLAIN_LANGUAGES.has(language)) return language
  const canonical = SHIKI_LANGUAGE_ALIASES[language] ?? language
  return SHIKI_LANGUAGE_LOADERS[canonical] ? canonical : null
}

// 按需加载语言语法包，用 Promise 缓存去重并在失败后允许重试
function ensureShikiLanguage(highlighter: HighlighterCore, language: string) {
  if (SHIKI_PLAIN_LANGUAGES.has(language)) return Promise.resolve()
  let load = shikiLanguageLoads.get(language)
  if (!load) {
    load = highlighter.loadLanguage(SHIKI_LANGUAGE_LOADERS[language])
    load.catch(() => shikiLanguageLoads.delete(language))
    shikiLanguageLoads.set(language, load)
  }
  return load
}

// 按需加载高亮主题，同样带去重与失败重试
function ensureShikiTheme(highlighter: HighlighterCore, theme: string) {
  const loader = SHIKI_THEME_LOADERS[theme]
  if (!loader) return Promise.reject(new Error(`Unknown shiki theme: ${theme}`))
  let load = shikiThemeLoads.get(theme)
  if (!load) {
    load = loader().then(({ default: registration }) => {
      const background = registration.colors?.['editor.background'] ?? registration.bg
      if (!background) return highlighter.loadTheme(registration)
      // 复用配色的明度校准，保留语法色相；特殊 token 的自带底色也参与校验。
      const tokenColors = registration.tokenColors?.map((token) => {
        const foreground = token.settings.foreground
        if (!foreground || !/^#[\da-f]{6}$/i.test(foreground)) return token
        return { ...token, settings: { ...token.settings, foreground: readableForegroundColor(
          foreground, token.settings.background ?? background,
        ) } }
      })
      return highlighter.loadTheme({ ...registration, tokenColors })
    })
    load.catch(() => shikiThemeLoads.delete(theme))
    shikiThemeLoads.set(theme, load)
  }
  return load
}

/** 高亮入口：白名单语言返回 Shiki 的 HTML，白名单外返回 null。产物未经净化，调用方必须再过一遍。 */
export async function highlightWithShiki(source: string, language: string, theme: string) {
  const resolvedLanguage = resolveShikiLanguage(language)
  if (!resolvedLanguage) return null
  const highlighter = await acquireShikiHighlighter()
  await Promise.all([
    ensureShikiTheme(highlighter, theme),
    ensureShikiLanguage(highlighter, resolvedLanguage),
  ])
  return highlighter.codeToHtml(source, { lang: resolvedLanguage, theme })
}
