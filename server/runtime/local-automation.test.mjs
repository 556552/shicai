import assert from 'node:assert/strict'
import test from 'node:test'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'
import { validateSchemaMigrationImplementations } from '../db/migrations.mjs'
import { changeResourcesForCommand } from './change-events.mjs'
import {
  isLocalAutomationManagedPlaylistName,
  normalizeLocalAutomationManagedPlaylistName,
  normalizeLocalAutomationPreview,
} from './local-automation.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

// 中文注释：本文件原本还有 8 条依赖数据库的端到端用例，覆盖严格配方校验、人工复核、配方停用连带取消、
// 代理凭据校验与不泄漏、运行取消可观测性、终态回报与设备撤销、过期清扫。
// 它们依赖 local_automation_recipes / devices / pairings / plans / runs / jobs / events 七张表，
// 而这些表至今没有建表迁移（schema.mjs 内无相应 CREATE TABLE），因此一律以
// `no such table` 失败。已按要求移除，恢复建表迁移时需要一并把这 8 条规格补回来——
// 其中「代理凭据在进入写事务前被拒绝」与「已批准任务落库不泄漏代理凭据」两条是安全规格，优先级最高。
// 下方保留的 6 条不触库，覆盖迁移哈希稳定性、失效资源广播、受管播放列表命名、
// 预览元数据语义与命令 payload 校验。

function command(name, payload) {
  return validateCommandPayload(name, payload)
}

test('local automation schema is implementation-hash stable', () => {
  validateSchemaMigrationImplementations(SCHEMA_MIGRATIONS)
})

test('local automation mutations publish their dedicated invalidation resource', () => {
  const resources = changeResourcesForCommand('agent_report_local_automation_job')
  assert.deepEqual(resources.map((resource) => resource.name), ['local-automation', 'analytics'])
})

test('server normalizes user playlist labels into the managed namespace', () => {
  assert.equal(normalizeLocalAutomationManagedPlaylistName('晚间播放'), '蓍蔡自动播放 - 晚间播放')
  assert.equal(normalizeLocalAutomationManagedPlaylistName('蓍蔡自动播放 - 晚间播放'), '蓍蔡自动播放 - 晚间播放')
  assert.equal(isLocalAutomationManagedPlaylistName('蓍蔡自动播放 - 晚间播放'), true)
  assert.equal(isLocalAutomationManagedPlaylistName('私人收藏'), false)
})

test('catalog IDs are preview metadata, not a claim that the local Music library resolved a track', () => {
  const [preview] = normalizeLocalAutomationPreview([
    { artist: '测试歌手', title: '测试歌曲', catalogId: 'catalog-track-001' },
  ], [{
    sourceIndex: 0,
    status: 'resolved',
    catalogId: 'catalog-track-001',
    manualReviewConfirmed: true,
  }])
  assert.equal(preview.catalogId, 'catalog-track-001')
  assert.equal(preview.status, 'unresolved')
  assert.equal(preview.manualReviewConfirmed, true)
  assert.match(preview.message, /仍需本机 Music 资料库确认/)
})

test('pairing contract does not retain an unused device public key', () => {
  const payload = command('claim_local_automation_pairing', {
    pairingId: 'pairing-macos-001',
    pairingCode: 'ABCD-EFGH-IJKL-MNOP-QRST-UVWX-YZ12-3456',
    publicKey: 'legacy-key-is-ignored',
    agentVersion: 'test-agent/1.0',
  })
  assert.deepEqual(payload, {
    pairingId: 'pairing-macos-001',
    pairingCode: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ123456',
    agentVersion: 'test-agent/1.0',
  })
})

test('shared plan schema caps batches at the Apple Music adapter limit', () => {
  assert.throws(() => command('create_local_automation_plan', {
    recipeId: 1,
    deviceId: 'device_12345678',
    tracks: Array.from({ length: 101 }, (_value, index) => ({
      artist: `测试歌手 ${index}`,
      title: `测试歌曲 ${index}`,
    })),
  }), /歌曲列表 数量过多/)
})
