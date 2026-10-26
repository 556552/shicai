// 只追加迁移，既有计数/素材库记录保持原值，旧客户端可继续省略新增元数据。
export async function addActionCounterName(conn) {
  await conn.query("ALTER TABLE action_counters ADD COLUMN name VARCHAR(120) NOT NULL DEFAULT ''").catch((error) => {
    if (error?.code !== 'ER_DUP_FIELDNAME' && !/duplicate column name/i.test(`${error?.message ?? ''}`)) throw error
  })
}

export async function addMaterialGroupDescription(conn) {
  await conn.query('ALTER TABLE material_groups ADD COLUMN description TEXT NULL').catch((error) => {
    if (error?.code !== 'ER_DUP_FIELDNAME' && !/duplicate column name/i.test(`${error?.message ?? ''}`)) throw error
  })
}