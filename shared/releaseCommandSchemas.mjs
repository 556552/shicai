import {
  allowedValue,
  booleanValue,
  boundedInteger,
  objectOrEmpty,
  optionalString,
  plainObject,
} from './commandSchemaUtils.mjs'

const RELEASE_CHANNELS = new Set(['stable', 'beta'])

function validateReleaseClient(payload) {
  const source = plainObject(payload)
  return {
    clientVersion: optionalString(source.clientVersion, '客户端版本', 64) ?? '',
    clientPlatform: optionalString(source.clientPlatform, '客户端平台', 40) ?? '',
  }
}

function validateSaveReleasePolicy(payload) {
  const source = plainObject(payload)
  const policy = objectOrEmpty(source.policy, '更新策略')
  return {
    policy: {
      automaticCheck: booleanValue(policy.automaticCheck, '自动检查更新', true),
      checkIntervalMinutes: boundedInteger(policy.checkIntervalMinutes, '检查间隔', 15, 10080, 360),
      channel: allowedValue(policy.channel, RELEASE_CHANNELS, '更新通道', 'stable'),
      autoBackup: booleanValue(policy.autoBackup, '更新前自动备份', true),
      autoRollback: booleanValue(policy.autoRollback, '失败自动回滚', true),
      deferDays: boundedInteger(policy.deferDays, '延迟升级天数', 0, 90, 0),
      backupRetentionCount: boundedInteger(policy.backupRetentionCount, '更新备份保留份数', 1, 100, 5),
      backupIncludeMedia: booleanValue(policy.backupIncludeMedia, '更新备份包含媒体', true),
    },
    ...validateReleaseClient({
      clientVersion: source.clientVersion,
      clientPlatform: source.clientPlatform,
    }),
  }
}

export const RELEASE_COMMAND_PAYLOAD_SCHEMAS = {
  check_for_updates: validateReleaseClient,
  load_release_center: validateReleaseClient,
  prepare_release_update: validateReleaseClient,
  run_release_preflight: validateReleaseClient,
  save_release_policy: validateSaveReleasePolicy,
}
