import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

export async function prepareIsolatedRuntimeRoot(root, label) {
  const runtimeDistDir = path.join(root, 'dist')
  await mkdir(runtimeDistDir, { recursive: true })
  // Integration services need an isolated release identity, not the mutable workspace dist output.
  await writeFile(path.join(runtimeDistDir, 'build-info.json'), `${JSON.stringify({
    buildId: `${label}-${Date.now()}`,
    revision: `${label}-test`,
  }, null, 2)}\n`)
}
