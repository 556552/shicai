import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { injectServiceWorkerShell, serviceWorkerShellAssets } from '../../scripts/serviceWorkerShell'

type Version = 'v1' | 'v2'
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

/** 两版最小壳使用真实 worker 与构建清单注入，验证发布生命周期而不构建完整应用。 */
export async function shellFixture() {
  const source = await readFile(new URL('../../public/sw.js', import.meta.url), 'utf8')
  const shells = Object.fromEntries((['v1', 'v2'] as const).map((version, index) => {
    const script = `document.querySelector('#root').innerHTML = '<h1>worker shell ${version}</h1><input type="password">';
      window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js?build=${version}', { updateViaCache: 'none' }).catch(() => {}));`
    const css = `:root { --fixture-version: ${index + 1}; }`
    const scriptPath = `assets/entry-${sha256(script).slice(0, 8)}.js`
    const cssPath = `assets/entry-${sha256(css).slice(0, 8)}.css`
    const html = `<!doctype html><html><head><title>worker shell ${version}</title><script type="module" crossorigin src="/${scriptPath}"></script><link rel="stylesheet" crossorigin href="/${cssPath}"></head><body><main id="root"></main></body></html>`
    const assets = serviceWorkerShellAssets({
      [scriptPath]: { type: 'chunk', fileName: scriptPath, isEntry: true, viteMetadata: { importedCss: new Set([cssPath]) } },
      [cssPath]: { type: 'asset', fileName: cssPath },
    })
    return [version, { html, script, css, scriptPath, cssPath, worker: injectServiceWorkerShell(source, assets, sha256(html)) }]
  }))
  let version: Version = 'v1'
  let missingDependency = false
  const server = createServer((request, response) => {
    const pathname = new URL(request.url!, 'http://localhost').pathname
    const shell = shells[version]
    const resource = Object.values(shells).find((item) => pathname === `/${item.scriptPath}` || pathname === `/${item.cssPath}`)
    let body: string, type = 'text/html'
    if (pathname === '/' || pathname === '/index.html') body = shell.html
    else if (pathname === '/sw.js') { body = shell.worker; type = 'text/javascript' }
    else if (resource && !(missingDependency && pathname === `/${shell.scriptPath}`)) {
      const script = pathname === `/${resource.scriptPath}`
      body = script ? resource.script : resource.css
      type = script ? 'text/javascript' : 'text/css'
    } else { response.writeHead(404); response.end(); return }
    response.writeHead(200, {
      'content-type': type, 'cache-control': 'no-store', vary: 'Origin',
      ...(request.headers.origin ? { 'access-control-allow-origin': request.headers.origin } : {}),
    })
    response.end(body)
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('PWA 夹具未监听 TCP 端口')
  return {
    origin: `http://127.0.0.1:${address.port}`,
    publish(next: Version, missing = false) { version = next; missingDependency = missing },
    close: () => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
  }
}