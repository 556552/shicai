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
async function reconcileProjections(conn, createInsert) {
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
    await conn.query(`INSERT INTO random_item_stats (item_id, group_id, unique_key, hit_count, miss_rounds, last_hit_round)
      SELECT i.id, i.group_id, ${statsKey('i')}, 0, 0, COALESCE(g.current_round, 0)
      FROM material_items i LEFT JOIN random_group_stats g ON g.group_id = i.group_id
      LEFT JOIN random_item_stats s ON s.item_id = i.id WHERE s.item_id IS NULL AND i.id > ? AND i.id <= ?`, bounds)
    await conn.query(`UPDATE random_item_stats s JOIN material_items i ON i.id = s.item_id
      LEFT JOIN random_group_stats g ON g.group_id = i.group_id
      SET s.last_hit_round = IF(s.group_id = i.group_id, s.last_hit_round, COALESCE(g.current_round, 0)),
        s.group_id = i.group_id, s.unique_key = ${statsKey('i')}
      WHERE i.id > ? AND i.id <= ? AND (NOT (s.group_id <=> i.group_id) OR NOT (s.unique_key <=> ${statsKey('i')}))`, bounds)
    cursor = batch.end_id
  }
}

// 同名索引也可能列不全或使用了默认分词器。SHOW CREATE 同时提供列序和解析器。
async function invalidSearchIndexes(conn, projection) {
  const invalid = []
  for (const [table, index, columns] of [
    ['material_items', 'ftx_material_global_search_ngram', 'title,value,tags_json,note'],
    ['material_page_search_projection', 'ftx_material_page_search_ngram', 'search_text'],
  ]) {
    if (!projection && table === 'material_page_search_projection') continue
    const [[row]] = await conn.query(`SHOW CREATE TABLE ${table}`)
    const ddl = row['Create Table'].replaceAll('`', '').replaceAll(' ', '')
    const line = ddl.split('\n').find((line) => line.includes(`KEY${index}(`))
    if (!line?.includes(`FULLTEXTKEY${index}(${columns})`) || !line.includes('WITHPARSERngram')) {
      invalid.push({ table, index, columns, exists: Boolean(line) })
    }
  }
  return invalid
}

// 不重跑 63 的历史轮次转换。只补缺行，保留已有统计和未命中轮次基线。
const statsKey = (alias) => `COALESCE(NULLIF(${alias}.content_hash, ''), SUBSTR(CONCAT(${alias}.item_type, ':', ${alias}.value), 1, 191))`

async function installRandomStatsTriggers(conn) {
  const round = 'COALESCE((SELECT current_round FROM random_group_stats WHERE group_id = NEW.group_id), 0)'
  await conn.query('DROP TRIGGER IF EXISTS random_stats_item_insert')
  await conn.query(`CREATE TRIGGER random_stats_item_insert AFTER INSERT ON material_items FOR EACH ROW
    INSERT IGNORE INTO random_item_stats (item_id, group_id, unique_key, hit_count, miss_rounds, last_hit_round)
    VALUES (NEW.id, NEW.group_id, ${statsKey('NEW')}, 0, 0, ${round})`)
  await conn.query('DROP TRIGGER IF EXISTS random_stats_item_update')
  await conn.query(`CREATE TRIGGER random_stats_item_update AFTER UPDATE ON material_items FOR EACH ROW
    BEGIN
      IF NOT (OLD.group_id <=> NEW.group_id) OR NOT (OLD.content_hash <=> NEW.content_hash)
         OR NOT (OLD.item_type <=> NEW.item_type) OR NOT (OLD.value <=> NEW.value) THEN
        UPDATE random_item_stats SET group_id = NEW.group_id, unique_key = ${statsKey('NEW')},
          last_hit_round = IF(OLD.group_id <=> NEW.group_id, last_hit_round, ${round})
        WHERE item_id = NEW.id;
      END IF;
    END`)
}

// 常规建池只读结构，避免应用账号在部分恢复的库上先删后建。仅 db-init 执行修复。
export async function ensureMaterialCatalog(conn, verifyTotals, createSearch) {
  const [[state]] = await conn.query(`SELECT
    (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'material_catalog_totals') AS present,
    (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'material_page_search_projection') AS projection,
    COUNT(CASE WHEN trigger_name = CONCAT('random_stats_item_', LOWER(event_manipulation))
      AND event_manipulation IN ('INSERT','UPDATE') AND action_statement LIKE '%random_item_stats%'
      AND action_statement LIKE '%last_hit_round%' THEN 1 END) AS stats,
    COUNT(CASE WHEN trigger_name = CONCAT('material_catalog_', LOWER(event_manipulation))
      AND action_statement LIKE '%material_catalog_totals%' AND action_statement LIKE '%item_count%'
      AND action_statement NOT LIKE '%ON DUPLICATE KEY UPDATE%' THEN 1 END) AS installed,
    COUNT(CASE WHEN trigger_name = 'material_page_search_item_insert' AND event_manipulation = 'INSERT'
      AND action_statement LIKE '%material_page_search_projection%' THEN 1 END) AS search_insert,
    COUNT(CASE WHEN trigger_name = 'material_page_search_item_update' AND event_manipulation = 'UPDATE'
      AND action_statement LIKE '%material_page_search_projection%' AND action_statement NOT LIKE '%ON DUPLICATE KEY UPDATE%' THEN 1 END) AS search_update
    FROM information_schema.triggers WHERE trigger_schema = DATABASE()
      AND event_object_table = 'material_items' AND action_timing = 'AFTER'
      ${verifyTotals ? "AND EXISTS (SELECT 1 FROM mysql.user u WHERE CONCAT(u.User, '@', u.Host) = definer)" : ''}`)
  const invalid = await invalidSearchIndexes(conn, Number(state.projection))
  const statsBroken = Number(state.stats) !== 2
  const catalogBroken = !Number(state.present) || Number(state.installed) !== 3
  const searchBroken = !Number(state.projection) || !Number(state.search_insert) || !Number(state.search_update) || invalid.length > 0
  if (!verifyTotals) {
    if (catalogBroken || searchBroken || statsBroken) throw new Error('素材统计或搜索结构不完整，请运行 db-init 修复后重试')
    return
  }
  if (catalogBroken || searchBroken || statsBroken) await assertTriggerPrivileges(conn)
  // 错列同名索引原子替换，缺失索引沿用 93 的幂等安装逻辑。
  for (const { table, index, columns, exists } of invalid) {
    if (exists) await conn.query(`ALTER TABLE ${table} DROP INDEX ${index}, ADD FULLTEXT KEY ${index} (${columns}) WITH PARSER ngram`)
  }
  if (statsBroken) await installRandomStatsTriggers(conn)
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
  await reconcileProjections(conn, Boolean(Number(state.projection)) && !Number(state.search_insert))
}