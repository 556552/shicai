type ShellOutput = {
  type: 'asset' | 'chunk'
  fileName: string
  isEntry?: boolean
  imports?: string[]
  viteMetadata?: { importedCss?: Set<string> }
}

/** 只收集入口静态依赖；业务懒分包继续按用户访问缓存。 */
export function serviceWorkerShellAssets(bundle: Record<string, ShellOutput>): string[] {
  const assets = new Set<string>()
  const visit = (fileName: string) => {
    const output = bundle[fileName]
    if (!output || assets.has(fileName)) return
    assets.add(fileName)
    if (output.type !== 'chunk') return
    output.imports?.forEach(visit)
    output.viteMetadata?.importedCss?.forEach(visit)
  }
  Object.values(bundle).filter((output) => output.type === 'chunk' && output.isEntry).forEach((output) => visit(output.fileName))
  return [...assets].sort()
}

export function injectServiceWorkerShell(source: string, assets: string[], indexSha256: string) {
  const marker = "const SHELL_BUILD = { assets: [], indexSha256: '' }"
  if (!source.includes(marker)) throw new Error('Service Worker 缺少离线启动清单占位符')
  return source.replace(marker, () => `const SHELL_BUILD = ${JSON.stringify({ assets, indexSha256 })}`)
}