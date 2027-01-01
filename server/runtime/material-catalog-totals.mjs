// 数量和正文大小随素材事务增减，移动、删除、撤销和整库恢复都走同一入口。
// 最后更新时间与按路径去重的文件大小仍读取实时数据，避免删除最新条目后保留旧时间。
export async function addMaterialCatalogTotals(conn) {
  if (conn.driver !== 'mysql') return
  await conn.query(`CREATE TABLE IF NOT EXISTS material_catalog_totals (
    group_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
    item_count BIGINT NOT NULL,
    enabled_item_count BIGINT NOT NULL,
    content_bytes BIGINT NOT NULL,
    CONSTRAINT fk_material_catalog_totals_group FOREIGN KEY (group_id) REFERENCES material_groups(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`)
  const add = `IF NEW.deleted_at IS NULL THEN
    INSERT INTO material_catalog_totals (group_id, item_count, enabled_item_count, content_bytes)
    VALUES (NEW.group_id, 1, NEW.enabled = 1, OCTET_LENGTH(NEW.value))
    ON DUPLICATE KEY UPDATE item_count = item_count + 1,
      enabled_item_count = enabled_item_count + (NEW.enabled = 1),
      content_bytes = content_bytes + OCTET_LENGTH(NEW.value);
  END IF;`
  const remove = `IF OLD.deleted_at IS NULL THEN
    UPDATE material_catalog_totals SET item_count = item_count - 1,
      enabled_item_count = enabled_item_count - (OLD.enabled = 1),
      content_bytes = content_bytes - OCTET_LENGTH(OLD.value)
    WHERE group_id = OLD.group_id;
  END IF;`
  for (const [event, sql] of [
    ['INSERT', add],
    ['DELETE', remove],
    ['UPDATE', `IF OLD.group_id <> NEW.group_id OR NOT (OLD.deleted_at <=> NEW.deleted_at)
        OR OLD.enabled <> NEW.enabled OR OCTET_LENGTH(OLD.value) <> OCTET_LENGTH(NEW.value) THEN
      ${remove}
      ${add}
    END IF;`],
  ]) {
    const name = `material_catalog_${event.toLowerCase()}`
    await conn.query(`DROP TRIGGER IF EXISTS ${name}`)
    await conn.query(`CREATE TRIGGER ${name} AFTER ${event} ON material_items FOR EACH ROW BEGIN ${sql} END`)
  }
  // MySQL DDL 隐式提交；先装触发器再在同一事务重算基线，中断后可安全重跑。
  await conn.query('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE')
  await conn.beginTransaction()
  try {
    await conn.query('DELETE FROM material_catalog_totals')
    // 只回传游标，正文在库内分段汇总；同库跨批累加，包含空洞和整批已删除的历史 ID。
    let cursorId = '0'
    while (true) {
      const [[batch]] = await conn.query(`SELECT CAST(MAX(id) AS CHAR) AS end_id FROM (
        SELECT id FROM material_items WHERE id > ? ORDER BY id LIMIT 1000
      ) batch_ids`, [cursorId])
      if (!batch.end_id) break
      await conn.query(`INSERT INTO material_catalog_totals (group_id, item_count, enabled_item_count, content_bytes)
        SELECT group_id, new_count, new_enabled, new_bytes FROM (
          SELECT group_id, COUNT(*) AS new_count, SUM(enabled = 1) AS new_enabled, SUM(OCTET_LENGTH(value)) AS new_bytes
          FROM material_items WHERE id > ? AND id <= ? AND deleted_at IS NULL GROUP BY group_id
        ) batch_totals
        ON DUPLICATE KEY UPDATE item_count = item_count + new_count,
          enabled_item_count = enabled_item_count + new_enabled, content_bytes = content_bytes + new_bytes`,
      [cursorId, batch.end_id])
      cursorId = batch.end_id
    }
    await conn.commit()
  } catch (error) {
    await conn.rollback()
    throw error
  }
}