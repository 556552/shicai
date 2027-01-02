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

// MySQL 8.4 的 AFTER 触发器走重复键分支时，可能丢掉同一语句刚产生的全文索引变更。
// 先更新已有汇总，确实缺行时才从当前事务的明细恢复，避免把已有库误算成一条。
export async function installMaterialWriteTriggers(conn) {
  const add = `IF NEW.deleted_at IS NULL THEN
    UPDATE material_catalog_totals SET item_count = item_count + 1,
      enabled_item_count = enabled_item_count + (NEW.enabled = 1),
      content_bytes = content_bytes + OCTET_LENGTH(NEW.value)
    WHERE group_id = NEW.group_id;
    IF ROW_COUNT() = 0 THEN
      INSERT INTO material_catalog_totals (group_id, item_count, enabled_item_count, content_bytes)
      SELECT NEW.group_id, COUNT(*), COALESCE(SUM(enabled = 1), 0), COALESCE(SUM(OCTET_LENGTH(value)), 0)
      FROM material_items WHERE group_id = NEW.group_id AND deleted_at IS NULL;
    END IF;
  END IF;`
  const update = `IF OLD.group_id <> NEW.group_id OR NOT (OLD.deleted_at <=> NEW.deleted_at)
      OR OLD.enabled <> NEW.enabled OR OCTET_LENGTH(OLD.value) <> OCTET_LENGTH(NEW.value) THEN
    IF OLD.deleted_at IS NULL THEN
      UPDATE material_catalog_totals SET item_count = item_count - 1,
        enabled_item_count = enabled_item_count - (OLD.enabled = 1),
        content_bytes = content_bytes - OCTET_LENGTH(OLD.value)
      WHERE group_id = OLD.group_id;
    END IF;
    ${add}
  END IF;`
  const projection = `DECLARE body LONGTEXT;
    SET body = LOWER(CONCAT(
      COALESCE(NEW.value, ''), '\n␞\n', COALESCE(NEW.title, ''), '\n␞\n', NEW.item_type, '\n␞\n',
      COALESCE(NEW.source_meta_json, ''), '\n␞\n', COALESCE(NEW.custom_fields_json, ''), '\n␞\n',
      COALESCE(NEW.import_session_id, 0)
    ));
    IF EXISTS (SELECT 1 FROM material_page_search_projection WHERE material_id = NEW.id) THEN
      UPDATE material_page_search_projection SET group_id = NEW.group_id, search_text = body,
        updated_at = CURRENT_TIMESTAMP WHERE material_id = NEW.id;
    ELSE
      INSERT INTO material_page_search_projection (material_id, group_id, search_text)
      VALUES (NEW.id, NEW.group_id, body);
    END IF;`
  for (const [name, event, sql] of [
    ['material_catalog_insert', 'INSERT', add],
    ['material_catalog_update', 'UPDATE', update],
    ['material_page_search_item_update', 'UPDATE', projection],
  ]) {
    await conn.query(`DROP TRIGGER IF EXISTS ${name}`)
    await conn.query(`CREATE TRIGGER ${name} AFTER ${event} ON material_items FOR EACH ROW BEGIN ${sql} END`)
  }
}

export async function repairMaterialFulltext(conn) {
  if (conn.driver !== 'mysql') return
  await installMaterialWriteTriggers(conn)
  // 换名强制重建存量索引；单条 ALTER 原子替换，失败重试时跳过已完成的表。
  for (const [table, index, columns] of [
    ['material_items', 'ftx_material_global_search', 'title, value, tags_json, note'],
    ['material_page_search_projection', 'ftx_material_page_search', 'search_text'],
  ]) {
    const [indexes] = await conn.query(`SELECT DISTINCT index_name AS name FROM information_schema.statistics
      WHERE table_schema = DATABASE() AND table_name = ? AND index_type = 'FULLTEXT'`, [table])
    const next = `${index}_ngram`
    if (indexes.some((row) => row.name === next)) continue
    const drop = indexes.some((row) => row.name === index) ? `DROP INDEX ${index}, ` : ''
    await conn.query(`ALTER TABLE ${table} ${drop}ADD FULLTEXT KEY ${next} (${columns}) WITH PARSER ngram`)
  }
}

// 开启 binlog 且未信任函数创建者时，库级 ALL 允许 DROP 却不允许 CREATE。
export async function assertTriggerPrivileges(conn) {
  const [[config]] = await conn.query('SELECT @@log_bin AS logging, @@log_bin_trust_function_creators AS trusted')
  if (!Number(config.logging) || Number(config.trusted)) return
  const [grants] = await conn.query('SHOW GRANTS')
  if (!grants.some((row) => /^GRANT (?:ALL PRIVILEGES|[^\n]*\bSUPER\b[^\n]*) ON \*\.\* TO /i.test(Object.values(row)[0]))) {
    throw new Error('迁移需要创建 MySQL 触发器，请先使用有权限的 db-init 初始化，保留现有触发器和 binlog 策略')
  }
}

// 仅在初始化或恢复期间核对正文。分段处理，避免在 Node 中加载全文或长期锁住整张表。
async function reconcileSearch(conn, createInsert) {
  const body = (alias) => `LOWER(CONCAT_WS('\n',
    COALESCE(${alias}.value,''), '␞', COALESCE(${alias}.title,''), '␞', ${alias}.item_type, '␞',
    COALESCE(${alias}.source_meta_json,''), '␞', COALESCE(${alias}.custom_fields_json,''), '␞', COALESCE(${alias}.import_session_id,0)))`
  if (createInsert) {
    await conn.query('DROP TRIGGER IF EXISTS material_page_search_item_insert')
    await conn.query(`CREATE TRIGGER material_page_search_item_insert AFTER INSERT ON material_items FOR EACH ROW
      INSERT INTO material_page_search_projection (material_id, group_id, search_text)
      VALUES (NEW.id, NEW.group_id, ${body('NEW')})`)
  }
  let cursor = '0'
  while (true) {
    const [[batch]] = await conn.query(`SELECT CAST(MAX(id) AS CHAR) AS end_id FROM (
      SELECT id FROM material_items WHERE id > ? ORDER BY id LIMIT 1000
    ) ids`, [cursor])
    if (!batch.end_id) break
    const bounds = [cursor, batch.end_id]
    await conn.query(`INSERT INTO material_page_search_projection (material_id, group_id, search_text)
      SELECT i.id, i.group_id, ${body('i')} FROM material_items i
      LEFT JOIN material_page_search_projection p ON p.material_id = i.id
      WHERE i.id > ? AND i.id <= ? AND p.material_id IS NULL`, bounds)
    await conn.query(`UPDATE material_page_search_projection p JOIN material_items i ON i.id = p.material_id
      SET p.group_id = i.group_id, p.search_text = ${body('i')}
      WHERE i.id > ? AND i.id <= ? AND (p.group_id <> i.group_id OR CAST(p.search_text AS BINARY) <> CAST(${body('i')} AS BINARY))`, bounds)
    cursor = batch.end_id
  }
}

// 常规建池只读结构，避免应用账号在部分恢复的库上先删后建。仅 db-init 执行修复。
export async function ensureMaterialCatalog(conn, verifyTotals, createSearch) {
  const [[state]] = await conn.query(`SELECT
    (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'material_catalog_totals') AS present,
    (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'material_page_search_projection') AS projection,
    (SELECT COUNT(DISTINCT table_name) FROM information_schema.statistics WHERE table_schema = DATABASE()
      AND index_type = 'FULLTEXT' AND ((table_name = 'material_items' AND index_name = 'ftx_material_global_search_ngram')
      OR (table_name = 'material_page_search_projection' AND index_name = 'ftx_material_page_search_ngram'))) AS indexes_ok,
    COUNT(CASE WHEN trigger_name = CONCAT('material_catalog_', LOWER(event_manipulation))
      AND action_statement LIKE '%material_catalog_totals%' AND action_statement LIKE '%item_count%'
      AND action_statement NOT LIKE '%ON DUPLICATE KEY UPDATE%' THEN 1 END) AS installed,
    COUNT(CASE WHEN trigger_name = 'material_page_search_item_insert' AND event_manipulation = 'INSERT'
      AND action_statement LIKE '%material_page_search_projection%' THEN 1 END) AS search_insert,
    COUNT(CASE WHEN trigger_name = 'material_page_search_item_update' AND event_manipulation = 'UPDATE'
      AND action_statement LIKE '%material_page_search_projection%' AND action_statement NOT LIKE '%ON DUPLICATE KEY UPDATE%' THEN 1 END) AS search_update
    FROM information_schema.triggers WHERE trigger_schema = DATABASE()
      AND event_object_table = 'material_items' AND action_timing = 'AFTER'`)
  const catalogBroken = !Number(state.present) || Number(state.installed) !== 3
  const searchBroken = !Number(state.projection) || !Number(state.search_insert) || !Number(state.search_update) || Number(state.indexes_ok) !== 2
  if (!verifyTotals) {
    if (catalogBroken || searchBroken) throw new Error('素材统计或搜索结构不完整，请运行 db-init 修复后重试')
    return
  }
  if (catalogBroken || searchBroken) await assertTriggerPrivileges(conn)
  if (!Number(state.projection)) await createSearch(conn)
  if (catalogBroken) await addMaterialCatalogTotals(conn)
  const [drift] = await conn.query(`SELECT g.id FROM material_groups g
    LEFT JOIN material_catalog_totals c ON c.group_id = g.id
    LEFT JOIN (
      SELECT group_id, COUNT(*) AS n, SUM(enabled = 1) AS active, SUM(OCTET_LENGTH(value)) AS bytes
      FROM material_items WHERE deleted_at IS NULL GROUP BY group_id
    ) a ON a.group_id = g.id
    WHERE COALESCE(c.item_count, 0) <> COALESCE(a.n, 0)
       OR COALESCE(c.enabled_item_count, 0) <> COALESCE(a.active, 0)
       OR COALESCE(c.content_bytes, 0) <> COALESCE(a.bytes, 0) LIMIT 1`)
  if (drift.length) {
    await assertTriggerPrivileges(conn)
    await addMaterialCatalogTotals(conn)
  }
  if (searchBroken || catalogBroken || drift.length) await repairMaterialFulltext(conn)
  await reconcileSearch(conn, Boolean(Number(state.projection)) && !Number(state.search_insert))
}