import { createManagedBackup } from '../runtime/managed-backups.mjs'
import {
  buildReleasePreflight,
  loadReleaseCenter,
  refreshReleaseCenter,
  saveReleasePolicy,
} from '../runtime/release-center.mjs'

function clientFromPayload(payload) {
  return {
    clientVersion: payload.clientVersion,
    clientPlatform: payload.clientPlatform,
  }
}

export function createReleaseRepository(ctx) {
  async function preflight(payload, forceRefresh = false) {
    const client = clientFromPayload(payload)
    const center = forceRefresh
      ? (await refreshReleaseCenter(client)).center
      : await loadReleaseCenter(client)
    return {
      center,
      preflight: buildReleasePreflight(center, await ctx.opsStatus()),
    }
  }

  return {
    async load_release_center(payload) {
      return loadReleaseCenter(clientFromPayload(payload))
    },

    async check_for_updates(payload) {
      return (await refreshReleaseCenter(clientFromPayload(payload))).center
    },

    async save_release_policy(payload) {
      return saveReleasePolicy(payload.policy, clientFromPayload(payload))
    },

    async run_release_preflight(payload) {
      return preflight(payload)
    },

    async prepare_release_update(payload) {
      const result = await preflight(payload)
      if (!result.preflight.ok) throw new Error('升级预检未通过，请先处理阻断项')
      let backup = null
      if (result.center.policy.autoBackup) {
        backup = await createManagedBackup(ctx, {
          backupIncludeMedia: result.center.policy.backupIncludeMedia,
          backupRetentionCount: result.center.policy.backupRetentionCount,
        })
      }
      return {
        ...result,
        backup,
        preparedAt: new Date().toISOString(),
        message: backup
          ? `版本 ${result.preflight.targetVersion} 已完成预检和更新前备份`
          : `版本 ${result.preflight.targetVersion} 已完成预检；自动备份未启用`,
      }
    },
  }
}
