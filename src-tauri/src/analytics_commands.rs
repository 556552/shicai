use super::*;

const ANALYTICS_DEFAULT_RANGE_DAYS: u64 = 90;
const ANALYTICS_MAX_RANGE_DAYS: u64 = 365;
const ANALYTICS_MAX_RANKING_ROWS: u64 = 20;
const ANALYTICS_RANDOM_HIT_HISTORY_LIMIT: u64 = 20_000;

#[tauri::command]
pub(crate) fn load_analytics_report(app: AppHandle, days: Option<u64>) -> AppResult<serde_json::Value> {
    let range_days = normalize_analytics_range_days(days.unwrap_or(ANALYTICS_DEFAULT_RANGE_DAYS));
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let generated_at = conn
        .query_first::<String, _>("SELECT DATE_FORMAT(NOW(), '%Y-%m-%d %H:%i:%s')")
        .map_err(|err| format!("无法读取数据库时间：{err}"))?
        .unwrap_or_default();
    Ok(serde_json::json!({
        "generatedAt": generated_at,
        "rangeDays": range_days,
        "materialGrowth": load_material_growth(&mut conn, range_days)?,
        "importSuccess": load_import_success(&mut conn, range_days)?,
        "randomHits": load_random_hits(&mut conn, range_days)?,
        "tagUsage": load_tag_usage(&mut conn, range_days)?,
        "memoryAccuracy": load_memory_accuracy(&mut conn, range_days)?,
        "quoteClicks": load_quote_clicks(&mut conn, range_days)?,
        "historyFrequency": load_history_frequency(&mut conn, range_days)?,
        "libraryPerformance": load_library_performance(&mut conn)?,
    }))
}

fn normalize_analytics_range_days(days: u64) -> u64 {
    days.clamp(7, ANALYTICS_MAX_RANGE_DAYS)
}

fn range_start_sql(days: u64) -> String {
    format!("DATE_SUB(CURDATE(), INTERVAL {} DAY)", days.saturating_sub(1))
}

fn date_series_sql(days: u64) -> String {
    format!(
        "WITH RECURSIVE dates AS (
            SELECT {start} AS day
            UNION ALL
            SELECT DATE_ADD(day, INTERVAL 1 DAY) FROM dates WHERE day < CURDATE()
        )",
        start = range_start_sql(days)
    )
}

fn load_material_growth(conn: &mut PooledConn, days: u64) -> AppResult<Vec<serde_json::Value>> {
    let sql = format!(
        "{dates}
        SELECT DATE_FORMAT(d.day, '%Y-%m-%d') AS date,
               COALESCE(c.count, 0) AS count,
               b.count + SUM(COALESCE(c.count, 0)) OVER (ORDER BY d.day) AS total
        FROM dates d
        CROSS JOIN (
            SELECT COUNT(*) AS count FROM material_items
            WHERE deleted_at IS NULL AND created_at < {start}
        ) b
        LEFT JOIN (
            SELECT DATE(created_at) AS day, COUNT(*) AS count
            FROM material_items
            WHERE deleted_at IS NULL AND created_at >= {start}
            GROUP BY DATE(created_at)
        ) c ON c.day = d.day
        ORDER BY d.day ASC",
        dates = date_series_sql(days),
        start = range_start_sql(days),
    );
    query_json_rows(conn, &sql, |row| serde_json::json!({
        "date": row_string(&row, "date"),
        "count": row_u64(&row, "count"),
        "total": row_u64(&row, "total"),
    }))
}

fn load_import_success(conn: &mut PooledConn, days: u64) -> AppResult<serde_json::Value> {
    let start = range_start_sql(days);
    let status_rows = conn
        .query::<Row, _>(format!(
            "SELECT status, COUNT(*) AS sessions,
                    COALESCE(SUM(total_count), 0) AS total_count,
                    COALESCE(SUM(saved_count), 0) AS saved_count,
                    COALESCE(SUM(skipped_count), 0) AS skipped_count,
                    COALESCE(SUM(failed_count), 0) AS failed_count
             FROM import_sessions
             WHERE deleted_at IS NULL AND created_at >= {start}
             GROUP BY status
             ORDER BY sessions DESC, status ASC"
        ))
        .map_err(|err| format!("无法统计导入成功率：{err}"))?;
    let by_status = status_rows.iter().map(import_success_json).collect::<Vec<_>>();
    let trend_rows = conn
        .query::<Row, _>(format!(
            "{dates}
             SELECT DATE_FORMAT(d.day, '%Y-%m-%d') AS date,
                    COALESCE(s.sessions, 0) AS sessions,
                    COALESCE(s.total_count, 0) AS total_count,
                    COALESCE(s.saved_count, 0) AS saved_count,
                    COALESCE(s.skipped_count, 0) AS skipped_count,
                    COALESCE(s.failed_count, 0) AS failed_count
             FROM dates d
             LEFT JOIN (
                SELECT DATE(created_at) AS day, COUNT(*) AS sessions,
                       COALESCE(SUM(total_count), 0) AS total_count,
                       COALESCE(SUM(saved_count), 0) AS saved_count,
                       COALESCE(SUM(skipped_count), 0) AS skipped_count,
                       COALESCE(SUM(failed_count), 0) AS failed_count
                FROM import_sessions
                WHERE deleted_at IS NULL AND created_at >= {start}
                GROUP BY DATE(created_at)
             ) s ON s.day = d.day
             ORDER BY d.day ASC",
            dates = date_series_sql(days),
        ))
        .map_err(|err| format!("无法统计导入趋势：{err}"))?;
    Ok(serde_json::json!({
        "totals": summarize_import_rows(&status_rows),
        "byStatus": by_status,
        "trend": trend_rows.iter().map(|row| {
            let mut value = import_success_json(row);
            value["date"] = serde_json::json!(row_string(row, "date"));
            value
        }).collect::<Vec<_>>(),
    }))
}

fn load_random_hits(conn: &mut PooledConn, days: u64) -> AppResult<Vec<serde_json::Value>> {
    let rows = conn
        .query::<Row, _>(format!(
            "SELECT result_payload, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
             FROM generation_history
             WHERE deleted_at IS NULL AND result_payload IS NOT NULL AND created_at >= {}
             ORDER BY created_at DESC, id DESC
             LIMIT {}",
            range_start_sql(days),
            ANALYTICS_RANDOM_HIT_HISTORY_LIMIT
        ))
        .map_err(|err| format!("无法统计随机命中：{err}"))?;
    let mut hits: HashMap<u64, (u64, String)> = HashMap::new();
    for row in rows {
        let created_at = row_string(&row, "created_at");
        for item_id in result_payload_sequence(row_opt_string(&row, "result_payload").unwrap_or_default()) {
            let entry = hits.entry(item_id).or_insert((0, created_at.clone()));
            entry.0 += 1;
        }
    }
    let mut top = hits.into_iter().collect::<Vec<_>>();
    top.sort_by(|left, right| right.1 .0.cmp(&left.1 .0).then_with(|| right.0.cmp(&left.0)));
    top.truncate(ANALYTICS_MAX_RANKING_ROWS as usize);
    if top.is_empty() {
        return Ok(Vec::new());
    }
    let ids = top.iter().map(|(id, _)| *id).collect::<Vec<_>>();
    let item_rows = conn
        .query::<Row, _>(format!(
            "SELECT i.id AS item_id, i.group_id, g.name AS group_name, i.item_type, i.title, i.value, i.weight,
                    COALESCE(s.miss_rounds, 0) AS miss_rounds
             FROM material_items i
             LEFT JOIN random_item_stats s ON s.item_id = i.id
             LEFT JOIN material_groups g ON g.id = i.group_id AND g.deleted_at IS NULL
             WHERE i.deleted_at IS NULL AND i.id IN ({})",
            id_list(&ids)
        ))
        .map_err(|err| format!("无法读取随机命中素材：{err}"))?;
    let by_id = item_rows.into_iter().map(|row| (row_u64(&row, "item_id"), row)).collect::<HashMap<_, _>>();
    Ok(top.into_iter().filter_map(|(item_id, (hit_count, last_hit_at))| {
        let row = by_id.get(&item_id)?;
        let value = row_string(row, "value");
        Some(serde_json::json!({
            "itemId": item_id,
            "groupId": row.get::<Option<u64>, _>("group_id").unwrap_or(None),
            "groupName": row_opt_string(row, "group_name").unwrap_or_else(|| "未分组".to_string()),
            "itemType": row_string(row, "item_type"),
            "title": row_opt_string(row, "title").unwrap_or_else(|| text_preview(&value)),
            "valuePreview": text_preview(&value),
            "weight": row_f64(row, "weight", 1.0),
            "hitCount": hit_count,
            "missRounds": row_u64(row, "miss_rounds"),
            "lastHitAt": last_hit_at,
        }))
    }).collect())
}

fn load_tag_usage(conn: &mut PooledConn, days: u64) -> AppResult<Vec<serde_json::Value>> {
    query_json_rows(conn, &format!(
        "SELECT t.name, t.color, t.group_name,
                COALESCE(SUM(CASE WHEN it.target_type = 'material' AND mi.id IS NOT NULL AND mg.id IS NOT NULL AND mi.created_at >= {start} THEN 1 ELSE 0 END), 0) AS material_count,
                COALESCE(SUM(CASE WHEN it.target_type = 'quote' AND qi.id IS NOT NULL AND qg.id IS NOT NULL AND qi.created_at >= {start} THEN 1 ELSE 0 END), 0) AS quote_count
         FROM tags t
         LEFT JOIN item_tags it ON it.tag_id = t.id
         LEFT JOIN material_items mi ON mi.id = it.item_id AND it.target_type = 'material' AND mi.deleted_at IS NULL
         LEFT JOIN material_groups mg ON mg.id = mi.group_id AND mg.deleted_at IS NULL
         LEFT JOIN quote_items qi ON qi.id = it.item_id AND it.target_type = 'quote' AND qi.deleted_at IS NULL
         LEFT JOIN quote_groups qg ON qg.id = qi.group_id AND qg.deleted_at IS NULL
         GROUP BY t.id, t.name, t.color, t.group_name
         HAVING material_count + quote_count > 0
         ORDER BY material_count + quote_count DESC, t.name ASC
         LIMIT {limit}",
        start = range_start_sql(days),
        limit = ANALYTICS_MAX_RANKING_ROWS,
    ), |row| {
        let material_count = row_u64(&row, "material_count");
        let quote_count = row_u64(&row, "quote_count");
        serde_json::json!({
            "name": row_string(&row, "name"),
            "color": row_opt_string(&row, "color"),
            "groupName": row_opt_string(&row, "group_name"),
            "materialCount": material_count,
            "quoteCount": quote_count,
            "totalCount": material_count + quote_count,
        })
    })
}

fn load_memory_accuracy(conn: &mut PooledConn, days: u64) -> AppResult<serde_json::Value> {
    let rows = query_json_rows(conn, &format!(
        "{dates}
         SELECT DATE_FORMAT(d.day, '%Y-%m-%d') AS date,
                COALESCE(s.total, 0) AS total,
                COALESCE(s.correct, 0) AS correct,
                COALESCE(s.again, 0) AS again
         FROM dates d
         LEFT JOIN (
            SELECT DATE(l.reviewed_at) AS day, COUNT(*) AS total,
                   COALESCE(SUM(l.rating <> 'again'), 0) AS correct,
                   COALESCE(SUM(l.rating = 'again'), 0) AS again
            FROM memory_review_logs l
            INNER JOIN generation_history h ON h.id = l.history_id AND h.deleted_at IS NULL
            WHERE l.undone = 0 AND l.reviewed_at >= {start}
            GROUP BY DATE(l.reviewed_at)
         ) s ON s.day = d.day
         ORDER BY d.day ASC",
        dates = date_series_sql(days),
        start = range_start_sql(days),
    ), |row| {
        let total = row_u64(&row, "total");
        let correct = row_u64(&row, "correct");
        serde_json::json!({
            "date": row_string(&row, "date"),
            "total": total,
            "correct": correct,
            "again": row_u64(&row, "again"),
            "accuracy": percent(correct, total),
        })
    })?;
    let total = rows.iter().map(|row| row["total"].as_u64().unwrap_or_default()).sum::<u64>();
    let correct = rows.iter().map(|row| row["correct"].as_u64().unwrap_or_default()).sum::<u64>();
    let again = rows.iter().map(|row| row["again"].as_u64().unwrap_or_default()).sum::<u64>();
    Ok(serde_json::json!({
        "trend": rows,
        "overall": { "total": total, "correct": correct, "again": again, "accuracy": percent(correct, total) },
    }))
}

fn load_quote_clicks(conn: &mut PooledConn, days: u64) -> AppResult<Vec<serde_json::Value>> {
    query_json_rows(conn, &format!(
        "SELECT q.id, q.group_id, g.name AS group_name, q.value, q.click_count,
                DATE_FORMAT(q.last_clicked_at, '%Y-%m-%d %H:%i:%s') AS last_clicked_at
         FROM quote_items q
         LEFT JOIN quote_groups g ON g.id = q.group_id AND g.deleted_at IS NULL
         WHERE q.deleted_at IS NULL AND q.click_count > 0 AND q.last_clicked_at >= {}
         ORDER BY q.click_count DESC, q.last_clicked_at DESC, q.id DESC
         LIMIT {ANALYTICS_MAX_RANKING_ROWS}",
        range_start_sql(days)
    ), |row| {
        let value = row_string(&row, "value");
        serde_json::json!({
            "quoteId": row_u64(&row, "id"),
            "groupId": row.get::<Option<u64>, _>("group_id").unwrap_or(None),
            "groupName": row_opt_string(&row, "group_name").unwrap_or_else(|| "未分组".to_string()),
            "valuePreview": text_preview(&value),
            "clickCount": row_u64(&row, "click_count"),
            "lifetimeClickCount": row_u64(&row, "click_count"),
            "lastClickedAt": row_opt_string(&row, "last_clicked_at"),
        })
    })
}

fn load_history_frequency(conn: &mut PooledConn, days: u64) -> AppResult<serde_json::Value> {
    let trend = query_json_rows(conn, &format!(
        "{dates}
         SELECT DATE_FORMAT(d.day, '%Y-%m-%d') AS date,
                COALESCE(s.count, 0) AS count,
                COALESCE(s.total_requested, 0) AS total_requested
         FROM dates d
         LEFT JOIN (
            SELECT DATE(created_at) AS day, COUNT(*) AS count, COALESCE(SUM(count_requested), 0) AS total_requested
            FROM generation_history
            WHERE deleted_at IS NULL AND created_at >= {start}
            GROUP BY DATE(created_at)
         ) s ON s.day = d.day
         ORDER BY d.day ASC",
        dates = date_series_sql(days),
        start = range_start_sql(days),
    ), |row| serde_json::json!({
        "date": row_string(&row, "date"),
        "count": row_u64(&row, "count"),
        "totalRequested": row_u64(&row, "total_requested"),
    }))?;
    let by_hour = query_json_rows(conn, &format!(
        "SELECT HOUR(created_at) AS hour, COUNT(*) AS count
         FROM generation_history
         WHERE deleted_at IS NULL AND created_at >= {}
         GROUP BY HOUR(created_at)
         ORDER BY hour ASC",
        range_start_sql(days)
    ), |row| serde_json::json!({ "hour": row_u64(&row, "hour"), "count": row_u64(&row, "count") }))?;
    let by_group = query_json_rows(conn, &format!(
        "SELECT h.group_id, COALESCE(g.name, h.source_label, '未分组') AS group_name,
                COUNT(*) AS count, COALESCE(SUM(h.count_requested), 0) AS total_requested
         FROM generation_history h
         LEFT JOIN material_groups g ON g.id = h.group_id AND g.deleted_at IS NULL
         WHERE h.deleted_at IS NULL AND h.created_at >= {}
         GROUP BY h.group_id, COALESCE(g.name, h.source_label, '未分组')
         ORDER BY count DESC, group_name ASC
         LIMIT {ANALYTICS_MAX_RANKING_ROWS}",
        range_start_sql(days)
    ), |row| serde_json::json!({
        "groupId": row.get::<Option<u64>, _>("group_id").unwrap_or(None),
        "groupName": row_string(&row, "group_name"),
        "count": row_u64(&row, "count"),
        "totalRequested": row_u64(&row, "total_requested"),
    }))?;
    Ok(serde_json::json!({ "trend": trend, "byHour": by_hour, "byGroup": by_group }))
}

fn load_library_performance(conn: &mut PooledConn) -> AppResult<Vec<serde_json::Value>> {
    query_json_rows(conn, &format!(
        "SELECT g.id, g.name, g.archived, COUNT(i.id) AS item_count,
                COALESCE(SUM(CASE WHEN i.id IS NOT NULL AND i.enabled <> 0 THEN 1 ELSE 0 END), 0) AS enabled_count,
                COALESCE(SUM(CASE WHEN i.id IS NOT NULL AND i.item_type <> 'text' THEN 1 ELSE 0 END), 0) AS media_count,
                COALESCE(SUM(CHAR_LENGTH(i.value)), 0) AS total_text_length,
                COALESCE(ROUND(AVG(CASE WHEN i.id IS NULL THEN NULL ELSE CHAR_LENGTH(i.value) END)), 0) AS avg_text_length,
                COALESCE(MAX(CHAR_LENGTH(i.value)), 0) AS max_text_length,
                COALESCE(SUM(a.asset_count), 0) AS asset_count,
                DATE_FORMAT(MAX(i.updated_at), '%Y-%m-%d %H:%i:%s') AS updated_at
         FROM material_groups g
         LEFT JOIN material_items i ON i.group_id = g.id AND i.deleted_at IS NULL
         LEFT JOIN (SELECT item_id, COUNT(*) AS asset_count FROM material_assets GROUP BY item_id) a ON a.item_id = i.id
         WHERE g.deleted_at IS NULL
         GROUP BY g.id, g.name, g.archived, g.updated_at
         ORDER BY item_count DESC, asset_count DESC, g.updated_at DESC
         LIMIT {ANALYTICS_MAX_RANKING_ROWS}"
    ), |row| {
        let item_count = row_u64(&row, "item_count");
        let asset_count = row_u64(&row, "asset_count");
        let total_text_length = row_u64(&row, "total_text_length");
        serde_json::json!({
            "groupId": row_u64(&row, "id"),
            "name": row_string(&row, "name"),
            "archived": row_u64(&row, "archived") != 0,
            "itemCount": item_count,
            "enabledCount": row_u64(&row, "enabled_count"),
            "mediaCount": row_u64(&row, "media_count"),
            "assetCount": asset_count,
            "totalTextLength": total_text_length,
            "avgTextLength": row_u64(&row, "avg_text_length"),
            "maxTextLength": row_u64(&row, "max_text_length"),
            "updatedAt": row_opt_string(&row, "updated_at"),
            "performanceScore": item_count + asset_count * 2 + total_text_length / 5000,
        })
    })
}

fn query_json_rows<F>(conn: &mut PooledConn, sql: &str, map: F) -> AppResult<Vec<serde_json::Value>>
where
    F: Fn(Row) -> serde_json::Value,
{
    conn.query::<Row, _>(sql)
        .map(|rows| rows.into_iter().map(map).collect())
        .map_err(|err| format!("无法加载统计报表：{err}"))
}

fn import_success_json(row: &Row) -> serde_json::Value {
    let total_count = row_u64(row, "total_count");
    let saved_count = row_u64(row, "saved_count");
    let skipped_count = row_u64(row, "skipped_count");
    let failed_count = row_u64(row, "failed_count");
    let attempted_count = total_count.max(saved_count + skipped_count + failed_count);
    serde_json::json!({
        "status": row_opt_string(row, "status"),
        "sessions": row_u64(row, "sessions"),
        "totalCount": total_count,
        "savedCount": saved_count,
        "skippedCount": skipped_count,
        "failedCount": failed_count,
        "attemptedCount": attempted_count,
        "successRate": percent(saved_count, attempted_count),
    })
}

fn summarize_import_rows(rows: &[Row]) -> serde_json::Value {
    let sessions = rows.iter().map(|row| row_u64(row, "sessions")).sum::<u64>();
    let total_count = rows.iter().map(|row| row_u64(row, "total_count")).sum::<u64>();
    let saved_count = rows.iter().map(|row| row_u64(row, "saved_count")).sum::<u64>();
    let skipped_count = rows.iter().map(|row| row_u64(row, "skipped_count")).sum::<u64>();
    let failed_count = rows.iter().map(|row| row_u64(row, "failed_count")).sum::<u64>();
    let attempted_count = total_count.max(saved_count + skipped_count + failed_count);
    serde_json::json!({
        "status": serde_json::Value::Null,
        "sessions": sessions,
        "totalCount": total_count,
        "savedCount": saved_count,
        "skippedCount": skipped_count,
        "failedCount": failed_count,
        "attemptedCount": attempted_count,
        "successRate": percent(saved_count, attempted_count),
    })
}

fn result_payload_sequence(value: String) -> Vec<u64> {
    serde_json::from_str::<serde_json::Value>(&value)
        .ok()
        .and_then(|payload| payload.get("sequence").and_then(serde_json::Value::as_array).cloned())
        .unwrap_or_default()
        .into_iter()
        .filter_map(|value| value.as_u64())
        .filter(|id| *id > 0)
        .collect()
}

fn row_u64(row: &Row, name: &str) -> u64 {
    row.get::<u64, _>(name)
        .or_else(|| row.get::<i64, _>(name).map(|value| value.max(0) as u64))
        .or_else(|| row.get::<f64, _>(name).map(|value| value.max(0.0) as u64))
        .unwrap_or_default()
}

fn row_f64(row: &Row, name: &str, fallback: f64) -> f64 {
    row.get::<f64, _>(name)
        .or_else(|| row.get::<u64, _>(name).map(|value| value as f64))
        .unwrap_or(fallback)
}

fn percent(part: u64, total: u64) -> f64 {
    if total == 0 {
        0.0
    } else {
        ((part as f64 / total as f64) * 1000.0).round() / 10.0
    }
}

fn text_preview(value: &str) -> String {
    let normalized = value.split_whitespace().collect::<Vec<_>>().join(" ");
    if normalized.chars().count() > 80 {
        normalized.chars().take(80).collect()
    } else {
        normalized
    }
}
