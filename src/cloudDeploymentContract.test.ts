import { describe, expect, it } from 'vitest'
import caddyfile from '../Caddyfile?raw'
import composeFile from '../docker-compose.yml?raw'
import memoryComposeFile from '../docker-compose.memory.yml?raw'
import deployScript from '../scripts/cloud-deploy.sh?raw'
import backupScript from '../scripts/cloud-full-backup.sh?raw'
import backupCronScript from '../scripts/cloud-install-backup-cron.sh?raw'
import hostGuardScript from '../scripts/cloud-host-guard.sh?raw'
import hostGuardCronScript from '../scripts/cloud-install-host-guard-cron.sh?raw'
import hardenHostScript from '../scripts/cloud-harden-host.sh?raw'
import probeScript from '../scripts/cloud-probe-health.sh?raw'
import probeCronScript from '../scripts/cloud-install-probe-cron.sh?raw'
import scheduledBackupScript from '../scripts/cloud-scheduled-backup.sh?raw'
import rollbackScript from '../scripts/cloud-rollback.sh?raw'
import dockerfile from '../Dockerfile?raw'
import preflightScript from '../scripts/cloud-deploy-preflight.sh?raw'

describe('cloud deployment contract', () => {
  it('keeps the Caddy site address versioned and injected by Compose', () => {
    expect(caddyfile).toContain('{$SITE_ADDRESS} {')
    expect(composeFile).toContain('SITE_ADDRESS: "${SITE_ADDRESS:-:80}"')
  })

  it('compiles the release on the maintainer machine before any image build', () => {
    expect(deployScript).toContain('DEPLOY_PREFLIGHT="${DEPLOY_PREFLIGHT:-1}"')
    expect(deployScript).toContain('DEPLOY_PREFLIGHT_COMMAND="${DEPLOY_PREFLIGHT_COMMAND:-npm run build}"')
    expect(deployScript).toContain('DEPLOY_PREFLIGHT_SKIP_REASON="${DEPLOY_PREFLIGHT_SKIP_REASON:-}"')
    expect(deployScript).toContain('跳过部署前编译验证必须同时设置 DEPLOY_PREFLIGHT_SKIP_REASON')
    expect(deployScript).toContain('cloud-deploy-preflight.sh')
    expect(deployScript).toContain('开始部署前编译验证，避免镜像构建阶段才发现门禁失败')
    expect(preflightScript).toContain('DEPLOY_PREFLIGHT_COMMAND="${DEPLOY_PREFLIGHT_COMMAND:-npm run build}"')
    expect(preflightScript).toContain('部署前编译验证需要本机 Node.js')
    expect(deployScript.indexOf('cloud-deploy-preflight.sh')).toBeLessThan(deployScript.indexOf('docker build "${LOCAL_DOCKER_BUILD_ARGS[@]}"'))
    expect(deployScript.indexOf('cloud-deploy-preflight.sh')).toBeLessThan(deployScript.indexOf('创建 staging'))
  })

  it('keeps release image builds on the local machine by default', () => {
    expect(deployScript).toContain('DEPLOY_BUILD_MODE="${DEPLOY_BUILD_MODE:-local}"')
    expect(deployScript).toContain('LOCAL_IMAGE_PLATFORM="${LOCAL_IMAGE_PLATFORM:-linux/amd64}"')
    expect(deployScript).toContain('REMOTE_DOCKER_BUILD="${REMOTE_DOCKER_BUILD:-0}"')
    expect(deployScript).toContain('必须同时设置 DEPLOY_BUILD_MODE=remote REMOTE_DOCKER_BUILD=1')
    expect(deployScript).toContain('docker build "${LOCAL_DOCKER_BUILD_ARGS[@]}" -t "${APP_IMAGE}" "${LOCAL_CONTEXT_DIR}"')
    expect(deployScript).toContain('docker save "${APP_IMAGE}"')
    expect(deployScript).toContain('rsync -avP --partial --inplace')
    expect(deployScript).toContain('docker load')
  })

  it('keeps full backups scheduled and bounded by default', () => {
    expect(deployScript).toContain('BACKUP_BEFORE_DEPLOY="${BACKUP_BEFORE_DEPLOY:-1}"')
    expect(deployScript).toContain('if [[ "${BACKUP_BEFORE_DEPLOY}" == "1"')
    expect(deployScript).toContain('AUTO_ROLLBACK="${AUTO_ROLLBACK:-1}"')
    expect(deployScript).toContain('ADMIN_UPGRADE_NOT_BEFORE="${ADMIN_UPGRADE_NOT_BEFORE:-}"')
    expect(backupScript).toContain('BACKUP_KEEP_COUNT="${BACKUP_KEEP_COUNT:-14}"')
    expect(backupScript).toContain('cleanup_old_backups')
    expect(scheduledBackupScript).toContain('BACKUP_INTERVAL_DAYS="${BACKUP_INTERVAL_DAYS:-14}"')
    expect(scheduledBackupScript).toContain('elapsed_days < BACKUP_INTERVAL_DAYS')
    expect(backupCronScript).toContain('BACKUP_KEEP_COUNT=$(quote "${BACKUP_KEEP_COUNT}")')
    expect(backupCronScript).toContain('BACKUP_INTERVAL_DAYS=$(quote "${BACKUP_INTERVAL_DAYS}")')
    expect(backupCronScript).toContain('bash scripts/cloud-scheduled-backup.sh')
    expect(backupCronScript).toContain("grep -vF 'scripts/cloud-full-backup.sh'")
  })

  it('keeps optional container memory limits off the default compose file', () => {
    expect(composeFile).not.toContain('mem_limit:')
    expect(composeFile).toContain('OPS_MEMORY_MIN_FREE_BYTES: ${OPS_MEMORY_MIN_FREE_BYTES:-268435456}')
    expect(composeFile).toContain('--innodb-buffer-pool-size=${MYSQL_INNODB_BUFFER_POOL_SIZE:-256M}')
    expect(composeFile).toContain('--max-connections=${MYSQL_MAX_CONNECTIONS:-80}')
    expect(composeFile).toContain('--performance-schema-digests-size=${MYSQL_PERFORMANCE_SCHEMA_DIGESTS_SIZE:-1024}')
    expect(composeFile).toContain('--performance-schema-error-size=${MYSQL_PERFORMANCE_SCHEMA_ERROR_SIZE:-0}')
    expect(composeFile).toContain('--performance-schema-events-statements-history-long-size=${MYSQL_PERFORMANCE_SCHEMA_HISTORY_LONG_SIZE:-1024}')
    expect(composeFile).toContain('--performance-schema-max-digest-length=${MYSQL_PERFORMANCE_SCHEMA_MAX_DIGEST_LENGTH:-256}')
    expect(composeFile).toContain('--performance-schema-max-sql-text-length=${MYSQL_PERFORMANCE_SCHEMA_MAX_SQL_TEXT_LENGTH:-512}')
    expect(memoryComposeFile).toContain('mem_limit: ${DB_MEMORY_LIMIT}')
    expect(memoryComposeFile).toContain('mem_limit: ${APP_MEMORY_LIMIT}')
    expect(memoryComposeFile).toContain('mem_limit: ${CADDY_MEMORY_LIMIT}')
    expect(hostGuardScript).toContain('MYSQL_INNODB_BUFFER_POOL_SIZE')
    expect(hostGuardScript).toContain('MYSQL_INNODB_BUFFER_POOL_ALIGNMENT_MIB')
    expect(hostGuardScript).toContain('MYSQL_NON_BUFFER_MEMORY_RESERVE_MIB')
    expect(hostGuardScript).toContain('apply-limits')
    expect(hostGuardScript).not.toContain('compose down')
    expect(hostGuardCronScript).toContain('cloud-host-guard.sh check --repair')
    expect(hardenHostScript).toContain('OOMScoreAdjust=-1000')
    expect(hardenHostScript).toContain('vm.min_free_kbytes')
    expect(hardenHostScript).not.toContain('compose down')
    expect(probeScript).toContain('HEALTH_URL="${HEALTH_URL:-}"')
    expect(probeScript).not.toContain('shicai.tech')
    expect(probeCronScript).toContain('cloud-probe-health.sh')
    expect(probeCronScript).not.toContain('shicai.tech')
    expect(deployScript).toContain('HOST_GUARD_APPLY_LIMITS="${HOST_GUARD_APPLY_LIMITS:-1}"')
    expect(deployScript).toContain('cloud-host-guard.sh apply-limits')
    expect(deployScript).toContain('cloud-harden-host.sh')
    expect(deployScript).toContain('up -d --no-build db app')
  })

  it('keeps the explicit remote-build fallback resource constrained', () => {
    expect(deployScript).toContain('BUILD_MEMORY="${BUILD_MEMORY:-}"')
    expect(deployScript).toContain('NODE_BUILD_MAX_OLD_SPACE_SIZE="${NODE_BUILD_MAX_OLD_SPACE_SIZE:-}"')
    expect(deployScript).toContain('build ${build_memory_flag} app')
    expect(composeFile).toContain('NODE_BUILD_MAX_OLD_SPACE_SIZE: ${NODE_BUILD_MAX_OLD_SPACE_SIZE:-}')
    expect(dockerfile).toContain('FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS build')
    expect(dockerfile).toContain('NODE_OPTIONS="--max-old-space-size=$NODE_BUILD_MAX_OLD_SPACE_SIZE" npm run build')
    expect(dockerfile).toContain('npm ci $npm_registry_arg --omit=dev --no-audit --no-fund')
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
    expect(composeFile).toContain('VITE_OFFLINE_SNAPSHOT_LIMIT: ${VITE_OFFLINE_SNAPSHOT_LIMIT:-120}')
    expect(dockerfile).toContain('ARG VITE_OFFLINE_EDIT_QUEUE_LIMIT=')
    expect(dockerfile).toContain('ARG VITE_OFFLINE_SNAPSHOT_LIMIT=')
  })

  it('runs the application as an unprivileged, constrained container', () => {
    expect(dockerfile).toContain('USER node')
    expect(dockerfile).not.toContain('gosu')
    expect(composeFile).toContain('user: "${APP_UID:-1000}:${APP_GID:-1000}"')
    expect(composeFile).toContain('read_only: true')
    expect(composeFile).toContain('no-new-privileges:true')
    expect(composeFile).toContain('BOOKMARK_TOKEN_TTL_MS: ${BOOKMARK_TOKEN_TTL_MS:-86400000}')
    expect(composeFile).toContain('MOBILE_ACCESS_PASSWORD: ${MOBILE_ACCESS_PASSWORD:?请设置 MOBILE_ACCESS_PASSWORD}')
    expect(caddyfile).toContain('Strict-Transport-Security "{$HSTS_HEADER:max-age=31536000}"')
  })

  it('keeps privacy-safe performance reporting enabled for the same-origin endpoint and release-aware', () => {
    expect(composeFile).toContain('VITE_PERFORMANCE_REPORT_URL: ${VITE_PERFORMANCE_REPORT_URL:-./api/performance_metrics}')
    expect(composeFile).toContain('VITE_PERFORMANCE_SAMPLE_RATE: ${VITE_PERFORMANCE_SAMPLE_RATE:-0.1}')
    expect(dockerfile).toContain('ENV VITE_APP_RELEASE=${APP_RELEASE_SHA}')
  })
})
