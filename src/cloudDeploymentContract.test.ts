import { describe, expect, it } from 'vitest'
import caddyfile from '../Caddyfile?raw'
import composeFile from '../docker-compose.yml?raw'
import deployScript from '../scripts/cloud-deploy.sh?raw'
import rollbackScript from '../scripts/cloud-rollback.sh?raw'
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

  it('publishes an exact commit as an immutable and observable release', () => {
    expect(deployScript).toContain('diff --cached --quiet')
    expect(deployScript).toContain('archive --format=tar "${GIT_SHA}"')
    expect(deployScript).toContain('APP_IMAGE="${APP_REPOSITORY}:sha-${GIT_SHA}"')
    expect(deployScript).toContain('复用不可变 SHA 镜像')
    expect(dockerfile).toContain('org.opencontainers.image.revision=${APP_RELEASE_SHA}')
    expect(deployScript).toContain('APP_RELEASE_SHA=${GIT_SHA}')
    expect(deployScript).toContain('h.release?.sha === \\"${GIT_SHA}\\"')
    expect(composeFile).toContain('APP_RELEASE_SHA: ${APP_RELEASE_SHA:-}')
  })

  it('keeps a manual rollback path with preflight and automatic undo', () => {
    expect(rollbackScript).toContain('ROLLBACK_RELEASE="${ROLLBACK_RELEASE:-}"')
    expect(rollbackScript).toContain("docker image inspect")
    expect(rollbackScript).toContain('restore_current()')
    expect(rollbackScript).toContain('回滚版本健康检查失败')
  })

  it('supports HTTPS canonical origin and a configurable offline queue limit', () => {
    expect(composeFile).toContain('PUBLIC_ORIGIN: ${PUBLIC_ORIGIN:-}')
    expect(composeFile).toContain('TRUST_PROXY_HEADERS: ${TRUST_PROXY_HEADERS:-1}')
    expect(composeFile).toContain('VITE_OFFLINE_EDIT_QUEUE_LIMIT: ${VITE_OFFLINE_EDIT_QUEUE_LIMIT:-200}')
    expect(dockerfile).toContain('ARG VITE_OFFLINE_EDIT_QUEUE_LIMIT=')
  })

  it('keeps privacy-safe performance reporting opt-in and release-aware', () => {
    expect(composeFile).toContain('VITE_PERFORMANCE_REPORT_URL: ${VITE_PERFORMANCE_REPORT_URL:-}')
    expect(composeFile).toContain('VITE_PERFORMANCE_SAMPLE_RATE: ${VITE_PERFORMANCE_SAMPLE_RATE:-0.1}')
    expect(dockerfile).toContain('ENV VITE_APP_RELEASE=${APP_RELEASE_SHA}')
  })
})
