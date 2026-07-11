import { describe, expect, it } from 'vitest'
import caddyfile from '../Caddyfile?raw'
import composeFile from '../docker-compose.yml?raw'
import deployScript from '../scripts/cloud-deploy.sh?raw'
import dockerfile from '../Dockerfile?raw'

describe('cloud deployment contract', () => {
  it('keeps the Caddy site address versioned and injected by Compose', () => {
    expect(caddyfile).toContain('{$SITE_ADDRESS} {')
    expect(composeFile).toContain('SITE_ADDRESS: "${SITE_ADDRESS:-:80}"')
  })

  it('keeps resource-constrained cloud builds configurable', () => {
    expect(deployScript).toContain('BUILD_MEMORY="${BUILD_MEMORY:-}"')
    expect(deployScript).toContain('NODE_BUILD_MAX_OLD_SPACE_SIZE="${NODE_BUILD_MAX_OLD_SPACE_SIZE:-}"')
    expect(deployScript).toContain('build ${BUILD_MEMORY_FLAG} app')
    expect(composeFile).toContain('NODE_BUILD_MAX_OLD_SPACE_SIZE: ${NODE_BUILD_MAX_OLD_SPACE_SIZE:-}')
    expect(dockerfile).toContain('NODE_OPTIONS="--max-old-space-size=$NODE_BUILD_MAX_OLD_SPACE_SIZE" npm run build')
  })
})
