// 旧预设保持基础规则，新预设复用历史的完整随机规则快照。
export async function addGenerationPresetRuleSnapshot(conn) {
  await conn.query('ALTER TABLE generation_presets ADD COLUMN rule_snapshot_json LONGTEXT NULL').catch((error) => {
    if (error?.code !== 'ER_DUP_FIELDNAME' && !/duplicate column name/i.test(`${error?.message ?? ''}`)) throw error
  })
}