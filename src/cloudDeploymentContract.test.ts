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
import backupPolicyScript from '../scripts/cloud-backup-policy.sh?raw'
import rollbackScript from '../scripts/cloud-rollback.sh?raw'
import dockerfile from '../Dockerfile?raw'
import preflightScript from '../scripts/cloud-deploy-preflight.sh?raw'
import restoreDrillScript from '../scripts/cloud-restore-drill.sh?raw'
import verifyBackupScript from '../scripts/cloud-verify-backup.sh?raw'
import opsLockScript from '../scripts/cloud-ops-lock.sh?raw'
import lanServerSource from '../server/lan-server.mjs?raw'

describe('cloud deployment contract', () => {
  it('keeps the Caddy site address versioned and injected by Compose', () => {
    expect(caddyfile).toContain('{$SITE_ADDRESS} {')
    expect(caddyfile).toContain('log default {')
    expect(caddyfile).toContain('request>headers>X-Access-Token replace REDACTED')
    expect(composeFile).toContain('SITE_ADDRESS: "${SITE_ADDRESS:-:80}"')
  })

  it('compiles the release on the maintainer machine before any image build', () => {
    expect(deployScript).not.toContain('DEPLOY_PREFLIGHT=')
    expect(deployScript).not.toContain('DEPLOY_PREFLIGHT_COMMAND')
    expect(deployScript).not.toContain('DEPLOY_PREFLIGHT_SKIP_REASON')
    expect(deployScript).toContain('cloud-deploy-preflight.sh')
    expect(deployScript).toContain('开始部署前编译验证，避免镜像构建阶段才发现门禁失败')
    expect(preflightScript).not.toContain('DEPLOY_PREFLIGHT_COMMAND')
    expect(preflightScript).toContain('npm run build')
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
    expect(deployScript).toContain('BACKUP_BEFORE_DEPLOY="${BACKUP_BEFORE_DEPLOY:-0}"')
    expect(deployScript).toContain('if [[ "${BACKUP_BEFORE_DEPLOY}" == "1"')
    expect(deployScript).toContain('AUTO_ROLLBACK="${AUTO_ROLLBACK:-1}"')
    expect(deployScript).toContain('ADMIN_UPGRADE_NOT_BEFORE="${ADMIN_UPGRADE_NOT_BEFORE:-}"')
    expect(backupScript).toContain('BACKUP_KEEP_COUNT="${BACKUP_KEEP_COUNT:-14}"')
    expect(backupScript).toContain('umask 077')
    expect(backupScript).toContain('run_remote_rsync -rcni')
    expect(backupScript).toContain('chmod 600 "${ARCHIVE_PATH}.sha256" "${ARCHIVE_PATH}"')
    expect(backupScript).toContain('cleanup_old_backups')
    // 周期策略由 cron 安装与执行共用，锁住默认值和实际委托链。
    expect(scheduledBackupScript).toContain('. "${SCRIPT_DIR}/cloud-backup-policy.sh"')
    expect(scheduledBackupScript).toContain('BACKUP_INTERVAL_DAYS="$(backup_interval_days)"')
    expect(backupCronScript).toContain('. "${SCRIPT_DIR}/cloud-backup-policy.sh"')
    expect(backupPolicyScript).toContain('interval="${interval:-14}"')
    expect(backupPolicyScript).toContain('BACKUP_INTERVAL_DAYS 必须是正整数')
    expect(scheduledBackupScript).toContain('elapsed_days < BACKUP_INTERVAL_DAYS')
    expect(scheduledBackupScript).toContain('remote-backup-status.json')
    expect(scheduledBackupScript).toContain('successfulAt')
    expect(opsLockScript).toContain('.ops.lock')
    expect(backupScript).toContain('cloud-ops-lock.sh')
    expect(backupScript).toContain('acquire_ops_lock')
    expect(backupScript).toContain('run_inline_node')
    expect(backupScript).toContain('BACKUP_NODE_IMAGE')
    expect(deployScript).toContain('.ops.lock')
    expect(rollbackScript).toContain('.ops.lock')
    expect(scheduledBackupScript).toContain('acquire_ops_lock')
    expect(deployScript).toContain('req.setTimeout')
    expect(deployScript).toContain('req.destroy()')
    expect(rollbackScript).toContain('req.setTimeout')
    expect(lanServerSource).toContain('restoreStagingDir')
    expect(lanServerSource).toContain('zipRestoreInFlight')
    expect(lanServerSource).not.toContain("os.tmpdir(), 'random-token-restore-'")
    const switchIndex = deployScript.indexOf('SWITCHED=1')
    const publishIndex = deployScript.indexOf("rsync -a --delete --exclude '.ops.lock' --exclude '.ops.lock.holding/' --exclude '.env' --exclude 'server-data/' '${STAGING_DIR}/' '${APP_DIR}/'")
    expect(switchIndex).toBeGreaterThan(-1)
    expect(publishIndex).toBeGreaterThan(switchIndex)
    expect(backupCronScript).toContain('BACKUP_KEEP_COUNT=$(quote "${BACKUP_KEEP_COUNT}")')
    expect(backupCronScript).toContain('BACKUP_INTERVAL_DAYS=$(quote "${BACKUP_INTERVAL_DAYS}")')
    expect(backupCronScript).toContain('BACKUP_RSYNC_RSH=$(quote "${BACKUP_RSYNC_RSH}")')
    expect(backupCronScript).toContain('bash scripts/cloud-scheduled-backup.sh')
    expect(backupCronScript).toContain("grep -vF 'scripts/cloud-full-backup.sh'")
    expect(backupCronScript).toContain('DB_NAME=$(quote "${DB_NAME}") RESTORE_DRILL_DB=$(quote "${RESTORE_DRILL_DB}")')
  })

  it('binds restore drills and checksum verification to the intended database and archive', () => {
    expect(restoreDrillScript).toContain('production_db_name="${DB_NAME:-}"')
    expect(restoreDrillScript).toContain('演练库 ${RESTORE_DRILL_DB} 与生产库或 MySQL 系统库冲突')
    expect(restoreDrillScript).toContain('docker run -d --rm')
    expect(restoreDrillScript).toContain('--network none')
    expect(restoreDrillScript).toContain('docker exec -i "${DRILL_CONTAINER}"')
    expect(restoreDrillScript).toContain('docker rm -f "${DRILL_CONTAINER}"')
    expect(restoreDrillScript).not.toContain('DB_CONTAINER')
    expect(restoreDrillScript).not.toContain('compose ps -q db')
    expect(restoreDrillScript.indexOf('normalized_production_db')).toBeLessThan(restoreDrillScript.indexOf('docker run -d --rm'))
    expect(restoreDrillScript).toContain('"${SCRIPT_DIR}/cloud-restore-precheck.sh" "${ARCHIVE_PATH}" "${EXTRACTED_DIR}"')
    expect(restoreDrillScript).not.toContain('tar -xzf')
    expect(backupScript).toContain('"$(basename "${ARCHIVE_PATH}")" > "${STAGED_CHECKSUM_PATH}"')
    expect(backupScript).toContain('mv -f "${STAGED_ARCHIVE_PATH}" "${ARCHIVE_PATH}"')
    expect(verifyBackupScript).toContain('cp "${ARCHIVE_PATH}" "${VERIFIED_ARCHIVE_PATH}"')
    expect(verifyBackupScript).toContain('actual_sha256="$(sha256_digest "${VERIFIED_ARCHIVE_PATH}")"')
    expect(verifyBackupScript).toContain('备份缺少 SHA256 校验文件')
    expect(verifyBackupScript).toContain('ALLOW_UNVERIFIED_BACKUP=1')
    expect(verifyBackupScript).toContain('inspect-cloud-backup.mjs')
    expect(verifyBackupScript.indexOf('actual_sha256=')).toBeLessThan(verifyBackupScript.indexOf('\nrun_backup_inspector >'))
    expect(verifyBackupScript).not.toContain('tar -xzf')
    expect(verifyBackupScript).not.toContain('sha256sum -c')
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
    expect(hostGuardScript).toContain('APP_DIR}/.release.env')
    expect(hostGuardScript).toContain('export "${key}"')
    expect(hostGuardScript).toContain('APP_RELEASE_SHA')
    expect(hostGuardScript).toContain('APP_RELEASE_ID')
    expect(hostGuardScript).toContain('APP_RELEASE_CHANNEL')
    expect(hostGuardScript).toContain('HOST_GUARD_CONTAINER_MEMORY_MAX_USED_PERCENT')
    expect(hostGuardScript).toContain('container_memory_high')
    expect(hostGuardScript).toContain('apply-limits')
    expect(hostGuardScript).not.toContain('compose down')
    expect(hostGuardCronScript).toContain('cloud-host-guard.sh check --repair')
    expect(hardenHostScript).toContain('OOMScoreAdjust=-1000')
    expect(hardenHostScript).toContain('vm.min_free_kbytes')
    expect(hardenHostScript).not.toContain('compose down')
    expect(probeScript).toContain('HEALTH_URL="${HEALTH_URL:-}"')
    expect(probeScript).toContain('umask 077')
    expect(probeScript).toContain('OPS_ALERT_WEBHOOK_URL_FILE')
    expect(probeScript).toContain('probe_recovered')
    expect(probeScript).toContain('ssh-keyscan -T "${CONNECT_TIMEOUT_SECONDS}"')
    expect(probeScript).not.toContain('shicai.tech')
    expect(probeCronScript).toContain('cloud-probe-health.sh')
    expect(probeCronScript).toContain('PROBE_SCRIPT_PATH="${PROBE_SCRIPT_PATH:-')
    expect(probeCronScript).toContain('bash $(quote "${PROBE_SCRIPT_PATH}")')
    expect(probeCronScript).toContain('OPS_ALERT_WEBHOOK_URL_FILE=$(quote "${OPS_ALERT_WEBHOOK_URL_FILE}")')
    expect(probeCronScript).not.toContain('shicai.tech')
    expect(deployScript).toContain('HOST_GUARD_APPLY_LIMITS="${HOST_GUARD_APPLY_LIMITS:-1}"')
    expect(deployScript).toContain('cloud-host-guard.sh apply-limits')
    expect(deployScript).toContain('if [ -f .release.env ]; then . ./.release.env; fi')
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
    const runtimeInstall = dockerfile.split('\n').find((line) => line.includes('npm ci') && line.includes('--omit=dev'))
    expect(runtimeInstall).toContain('npm ci $npm_registry_arg')
    expect(runtimeInstall).toContain('--no-audit --no-fund')
    expect(runtimeInstall).toContain('--cache "$npm_runtime_cache"')
    expect(dockerfile).toContain('rm -rf "$npm_runtime_cache"')
  })

  it('publishes an exact commit as an immutable and observable release', () => {
    expect(deployScript).toContain('diff --cached --quiet')
    expect(deployScript).toContain('archive --format=tar "${GIT_SHA}"')
    expect(deployScript).toContain('APP_IMAGE="${APP_REPOSITORY}:sha-${GIT_SHA}"')
    expect(deployScript).toContain('复用不可变 SHA 镜像')
    expect(dockerfile).toContain('org.opencontainers.image.revision=${APP_RELEASE_SHA}')
    expect(deployScript).toContain('APP_RELEASE_SHA=${GIT_SHA}')
    expect(deployScript).toContain('h.release?.sha ?? (process.env.APP_RELEASE_SHA === \\"${GIT_SHA}\\" && JSON.parse(require(\\"fs\\").readFileSync(\\"dist/build-info.json\\", \\"utf8\\")).revision)) === \\"${GIT_SHA}\\"')
    expect(composeFile).toContain('APP_RELEASE_SHA: ${APP_RELEASE_SHA:-}')
  })

  it('retains only release-referenced rollback directories and immutable images', () => {
    expect(deployScript).toContain('remember_release_image "${APP_DIR}/.release.env"')
    expect(deployScript).toContain("-name 'app.prev-*' -printf '%T@ %p\\n'")
    expect(deployScript).toContain('rm -rf -- "${STAGING_DIR}"')
    expect(deployScript).toContain("-name 'deploy-*'")
    expect(deployScript).toContain('-mmin "+${STAGING_RETENTION_MINUTES}"')
    expect(deployScript).toContain('^${APP_REPOSITORY}:(sha-|rollback-)')
    expect(deployScript).toContain('if (( index < RELEASE_KEEP ))')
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

  it('forwards every production Vite runtime setting into local image builds', () => {
    const buildSettings = [
      'VITE_OFFLINE_SNAPSHOT_LIMIT',
      'VITE_MATERIAL_VIRTUAL_THRESHOLD',
      'VITE_RESULT_MEDIA_LOAD_CONCURRENCY',
      'VITE_PERFORMANCE_REPORT_URL',
      'VITE_PERFORMANCE_SAMPLE_RATE',
      'VITE_CHANGE_EVENTS_ENABLED',
      'VITE_CHANGE_EVENTS_FALLBACK_POLL_MS',
      'VITE_BACKGROUND_REMOTE_IMAGE_MAX_BYTES',
      'VITE_BACKGROUND_REMOTE_IMAGE_TIMEOUT_MS',
      'VITE_FEEDBACK_ARCHIVE_MAX_DEPTH',
      'VITE_FEEDBACK_ARCHIVE_MAX_NODES',
      'VITE_IMPORT_ASSET_STAGE_CONCURRENCY',
      'VITE_MAX_JSON_BODY_BYTES',
      'VITE_MAX_ZIP_RESTORE_BYTES',
      'VITE_DOCUMENT_READER_MAX_ARCHIVE_BYTES',
      'VITE_DOCUMENT_READER_MAX_ARCHIVE_ENTRIES',
      'VITE_DOCUMENT_READER_MAX_EXPANDED_BYTES',
      'VITE_DOCUMENT_READER_MAX_OUTPUT_CHARS',
      'VITE_DOCUMENT_READER_MAX_STRUCTURED_ROWS',
      'VITE_DOCUMENT_READER_MAX_TEXT_BYTES',
      'VITE_XLSX_MAX_ARCHIVE_BYTES',
      'VITE_XLSX_MAX_CELLS',
      'VITE_XLSX_MAX_ENTRIES',
      'VITE_XLSX_MAX_EXPANDED_XML_BYTES',
      'VITE_XLSX_MAX_ROWS',
      'VITE_XLSX_MAX_TEXT_CHARS',
      'VITE_EPUB_MAX_CHAPTERS',
      'VITE_EPUB_MAX_ARCHIVE_BYTES',
      'VITE_EPUB_MAX_EXPANDED_BYTES',
      'VITE_EPUB_MAX_TEXT_CHARS',
    ]
    for (const setting of buildSettings) {
      expect(deployScript.split(setting).length - 1).toBeGreaterThanOrEqual(3)
      expect(composeFile).toContain(`${setting}:`)
      expect(dockerfile).toContain(`ARG ${setting}=`)
      expect(dockerfile).toContain(`ENV ${setting}=\${${setting}}`)
    }
    expect(deployScript).toContain(': "${VITE_OFFLINE_SNAPSHOT_LIMIT:=120}"')
    expect(deployScript).toContain(': "${VITE_PERFORMANCE_REPORT_URL:=./api/performance_metrics}"')
    expect(deployScript).toContain(': "${VITE_CHANGE_EVENTS_FALLBACK_POLL_MS:=300000}"')
    expect(deployScript).toContain(': "${VITE_BACKGROUND_REMOTE_IMAGE_MAX_BYTES:=16777216}"')
    expect(deployScript).toContain(': "${VITE_BACKGROUND_REMOTE_IMAGE_TIMEOUT_MS:=15000}"')
    expect(deployScript).toContain(': "${VITE_MAX_JSON_BODY_BYTES:=${MAX_JSON_BODY_BYTES}}"')
    expect(deployScript).toContain(': "${VITE_MAX_ZIP_RESTORE_BYTES:=${MAX_ZIP_RESTORE_BYTES}}"')
    expect(composeFile).toContain('VITE_BACKGROUND_REMOTE_IMAGE_MAX_BYTES: ${VITE_BACKGROUND_REMOTE_IMAGE_MAX_BYTES:-16777216}')
    expect(composeFile).toContain('VITE_BACKGROUND_REMOTE_IMAGE_TIMEOUT_MS: ${VITE_BACKGROUND_REMOTE_IMAGE_TIMEOUT_MS:-15000}')
    expect(composeFile).toContain('RTS_MAINTENANCE_DRAIN_TIMEOUT_MS: ${RTS_MAINTENANCE_DRAIN_TIMEOUT_MS:-120000}')
    expect(dockerfile).toContain('ENV VITE_BACKGROUND_REMOTE_IMAGE_MAX_BYTES=${VITE_BACKGROUND_REMOTE_IMAGE_MAX_BYTES}')
    expect(dockerfile).toContain('ENV VITE_BACKGROUND_REMOTE_IMAGE_TIMEOUT_MS=${VITE_BACKGROUND_REMOTE_IMAGE_TIMEOUT_MS}')
  })
})
