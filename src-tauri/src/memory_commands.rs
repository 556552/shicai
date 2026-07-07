use super::*;

const MEMORY_BACKFILL_BATCH_SIZE: usize = 500;

// 中文注释：是什么：backfill_memory_plans 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backfill_memory_plans 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
pub(crate) fn backfill_memory_plans(app: AppHandle, group_id: Option<u64>) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let count = backfill_memory_plan_records(&mut conn)?;
    Ok(MutationResult {
        message: if count == 0 {
            "没有需要补建的旧历史".to_string()
        } else {
            format!("已将 {count} 条旧历史加入记忆计划")
        },
        data: app_data(&app, group_id),
    })
}

pub(crate) fn backfill_memory_plan_records(conn: &mut PooledConn) -> AppResult<u64> {
    let settings = load_settings(conn)?;
    let mut count = 0;
    let mut last_history_id = 0;
    loop {
        let rows: Vec<(u64, Option<u64>, Option<String>)> = conn
            .exec(
                format!(
                    r#"
                SELECT h.id, h.group_id, h.rule_snapshot
                FROM generation_history h
                LEFT JOIN memory_plans p ON p.history_id = h.id
                WHERE p.id IS NULL AND h.deleted_at IS NULL AND h.id > :last_history_id
                ORDER BY h.id ASC
                LIMIT {}
                "#,
                    MEMORY_BACKFILL_BATCH_SIZE,
                ),
                params! { "last_history_id" => last_history_id },
            )
            .map_err(|err| format!("无法读取旧历史：{err}"))?;
        if rows.is_empty() {
            break;
        }
        for (history_id, group_id, rule_snapshot) in rows.iter() {
            if history_matches_memory_rules(*group_id, rule_snapshot.as_deref(), &settings)
                && create_memory_plan_for_history(conn, *history_id, &settings)?
            {
                count += 1;
            }
        }
        if let Some((history_id, _, _)) = rows.last() {
            last_history_id = *history_id;
        }
        if rows.len() < MEMORY_BACKFILL_BATCH_SIZE {
            break;
        }
    }
    Ok(count)
}

// 中文注释：是什么：update_memory_review_status 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_memory_review_status 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
pub(crate) fn update_memory_review_status(
    app: AppHandle,
    id: u64,
    status: String,
    postponed_until: Option<String>,
    group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let status = normalize_memory_status(&status)?;
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    match status {
        "reviewed" => conn.exec_drop(
            "UPDATE memory_reviews SET status = 'reviewed', reviewed_at = NOW(), postponed_until = NULL WHERE id = :id",
            params! { "id" => id },
        ),
        "skipped" => conn.exec_drop(
            "UPDATE memory_reviews SET status = 'skipped', reviewed_at = NULL, postponed_until = NULL WHERE id = :id",
            params! { "id" => id },
        ),
        "postponed" => conn.exec_drop(
            "UPDATE memory_reviews SET status = 'postponed', reviewed_at = NULL, postponed_until = COALESCE(:postponed_until, DATE_ADD(NOW(), INTERVAL 2 HOUR)) WHERE id = :id",
            params! { "id" => id, "postponed_until" => postponed_until },
        ),
        _ => conn.exec_drop(
            "UPDATE memory_reviews SET status = 'pending', reviewed_at = NULL, postponed_until = NULL WHERE id = :id",
            params! { "id" => id },
        ),
    }
    .map_err(|err| format!("无法更新复习状态：{err}"))?;
    if conn.affected_rows() == 0 {
        return Err("复习记录不存在".to_string());
    }

    Ok(MutationResult {
        message: match status {
            "reviewed" => "已完成本次复习",
            "skipped" => "已跳过本次复习",
            "postponed" => "已推迟到稍后复习",
            _ => "已恢复为待复习",
        }
        .to_string(),
        data: app_data(&app, group_id),
    })
}

// 中文注释：是什么：rate_memory_review 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rate_memory_review 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
pub(crate) fn rate_memory_review(
    app: AppHandle,
    id: u64,
    rating: String,
    request_id: String,
    group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let rating = normalize_memory_rating(&rating)?.to_string();
    let request_id = request_id.trim().to_string();
    if request_id.is_empty() || request_id.len() > 64 {
        return Err("复习请求编号不正确".to_string());
    }

    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    conn.query_drop("START TRANSACTION")
        .map_err(|err| format!("无法开始记忆事务：{err}"))?;

    let result = (|| -> AppResult<String> {
        let exists = conn
            .exec_first::<u64, _, _>(
                "SELECT id FROM memory_review_logs WHERE request_id = :request_id",
                params! { "request_id" => &request_id },
            )
            .map_err(|err| format!("无法检查复习请求：{err}"))?;
        if exists.is_some() {
            return Ok("本次复习已经记录".to_string());
        }
        let daily_limit = normalize_daily_review_limit(load_settings(&mut conn)?.memory_max_daily_reviews);
        if daily_limit > 0 {
            let reviewed_today = conn
                .exec_first::<u64, _, _>(
                    "SELECT COUNT(*) FROM memory_review_logs WHERE undone = 0 AND DATE(reviewed_at) = CURDATE()",
                    Params::Empty,
                )
                .map_err(|err| format!("无法读取今日复习数量：{err}"))?
                .unwrap_or_default();
            if reviewed_today >= daily_limit {
                return Err(format!("今日复习已达到上限 {daily_limit} 条"));
            }
        }

        let mut row = conn
            .exec_first::<Row, _, _>(
                r#"
                SELECT
                    r.plan_id, r.history_id, r.stage, r.status,
                    p.state, p.difficulty, p.stability_days, p.desired_retention,
                    p.algorithm_version,
                    p.review_count, p.lapse_count,
                    DATE_FORMAT(p.due_at, '%Y-%m-%d %H:%i:%s') AS previous_due_at,
                    GREATEST(0, TIMESTAMPDIFF(SECOND, COALESCE(p.last_reviewed_at, p.created_at), NOW())) / 86400 AS elapsed_days
                FROM memory_reviews r
                INNER JOIN memory_plans p ON p.id = r.plan_id
                WHERE r.id = :id AND p.enabled = 1
                FOR UPDATE
                "#,
                params! { "id" => id },
            )
            .map_err(|err| format!("无法读取复习任务：{err}"))?
            .ok_or_else(|| "复习任务不存在".to_string())?;

        let plan_id: u64 = row.take("plan_id").unwrap_or_default();
        let history_id: u64 = row.take("history_id").unwrap_or_default();
        let stage: u64 = row.take("stage").unwrap_or_default();
        let status: String = row.take("status").unwrap_or_default();
        if !matches!(status.as_str(), "pending" | "postponed") {
            return Err("该复习任务已经处理".to_string());
        }
        let previous_state: String = row.take("state").unwrap_or_else(|| "learning".to_string());
        let previous_difficulty: f64 = row.take("difficulty").unwrap_or(5.0);
        let previous_stability: f64 = row.take("stability_days").unwrap_or(1.0);
        let desired_retention: f64 = row.take("desired_retention").unwrap_or(0.9);
        let algorithm_version: String = row
            .take("algorithm_version")
            .unwrap_or_else(|| MEMORY_ALGORITHM_VERSION.to_string());
        let previous_review_count: u64 = row.take("review_count").unwrap_or_default();
        let previous_lapse_count: u64 = row.take("lapse_count").unwrap_or_default();
        let previous_due_at: Option<String> = row
            .take::<Option<String>, _>("previous_due_at")
            .unwrap_or(None);
        let elapsed_days: f64 = row.take("elapsed_days").unwrap_or_default();
        let outcome = adaptive_memory_outcome(
            previous_difficulty,
            previous_stability,
            desired_retention,
            &algorithm_version,
            previous_review_count,
            previous_lapse_count,
            elapsed_days,
            &rating,
        );
        let max_stage = conn
            .exec_first::<u64, _, _>(
                "SELECT COALESCE(MAX(stage), 0) FROM memory_reviews WHERE plan_id = :plan_id",
                params! { "plan_id" => plan_id },
            )
            .map_err(|err| format!("无法读取复习阶段：{err}"))?
            .unwrap_or_default();
        let next_stage = increment_memory_counter(max_stage)
            .max(increment_memory_counter(stage))
            .max(increment_memory_counter(outcome.review_count))
            .min(MAX_MYSQL_UNSIGNED_INT);

        conn.exec_drop(
            "UPDATE memory_reviews SET status = 'superseded', postponed_until = NULL WHERE plan_id = :plan_id AND id <> :id AND status IN ('pending', 'postponed')",
            params! { "plan_id" => plan_id, "id" => id },
        )
        .map_err(|err| format!("无法收敛旧复习节点：{err}"))?;
        conn.exec_drop(
            "UPDATE memory_reviews SET status = 'reviewed', reviewed_at = NOW(), postponed_until = NULL WHERE id = :id",
            params! { "id" => id },
        )
        .map_err(|err| format!("无法完成复习节点：{err}"))?;
        conn.exec_drop(
            r#"
            INSERT INTO memory_reviews
                (plan_id, history_id, stage, interval_minutes, interval_label, due_at)
            VALUES
                (:plan_id, :history_id, :stage, :interval_minutes, :interval_label,
                 DATE_ADD(NOW(), INTERVAL :interval_for_due MINUTE))
            "#,
            params! {
                "plan_id" => plan_id,
                "history_id" => history_id,
                "stage" => next_stage,
                "interval_minutes" => outcome.interval_minutes,
                "interval_label" => &outcome.interval_label,
                "interval_for_due" => outcome.interval_minutes,
            },
        )
        .map_err(|err| format!("无法创建下次复习：{err}"))?;
        let next_review_id = conn.last_insert_id();

        conn.exec_drop(
            r#"
            UPDATE memory_plans SET
                state = :state,
                difficulty = :difficulty,
                stability_days = :stability_days,
                review_count = :review_count,
                lapse_count = :lapse_count,
                last_reviewed_at = NOW(),
                due_at = DATE_ADD(NOW(), INTERVAL :interval_minutes MINUTE),
                algorithm_version = :algorithm_version
            WHERE id = :plan_id
            "#,
            params! {
                "state" => outcome.state,
                "difficulty" => outcome.difficulty,
                "stability_days" => outcome.stability_days,
                "review_count" => outcome.review_count,
                "lapse_count" => outcome.lapse_count,
                "interval_minutes" => outcome.interval_minutes,
                "algorithm_version" => &outcome.algorithm_version,
                "plan_id" => plan_id,
            },
        )
        .map_err(|err| format!("无法更新记忆状态：{err}"))?;

        conn.exec_drop(
            r#"
            INSERT INTO memory_review_logs
                (request_id, plan_id, review_id, next_review_id, history_id, rating, elapsed_days,
                 previous_state, previous_difficulty, previous_stability_days,
                 previous_review_count, previous_lapse_count, previous_due_at,
                 next_state, next_difficulty, next_stability_days, next_due_at)
            VALUES
                (:request_id, :plan_id, :review_id, :next_review_id, :history_id, :rating, :elapsed_days,
                 :previous_state, :previous_difficulty, :previous_stability_days,
                 :previous_review_count, :previous_lapse_count, :previous_due_at,
                 :next_state, :next_difficulty, :next_stability_days,
                 DATE_ADD(NOW(), INTERVAL :interval_minutes MINUTE))
            "#,
            params! {
                "request_id" => &request_id,
                "plan_id" => plan_id,
                "review_id" => id,
                "next_review_id" => next_review_id,
                "history_id" => history_id,
                "rating" => &rating,
                "elapsed_days" => normalize_memory_elapsed_days(elapsed_days),
                "previous_state" => &previous_state,
                "previous_difficulty" => normalize_memory_difficulty(previous_difficulty),
                "previous_stability_days" => normalize_memory_stability_days(previous_stability),
                "previous_review_count" => normalize_memory_counter(previous_review_count),
                "previous_lapse_count" => normalize_memory_counter(previous_lapse_count),
                "previous_due_at" => &previous_due_at,
                "next_state" => outcome.state,
                "next_difficulty" => outcome.difficulty,
                "next_stability_days" => outcome.stability_days,
                "interval_minutes" => outcome.interval_minutes,
            },
        )
        .map_err(|err| format!("无法记录记忆反馈：{err}"))?;

        let boosted_items = if rating == "again" || outcome.lapse_count >= 3 {
            boost_history_material_weights(&mut conn, history_id)?
        } else {
            0
        };
        let boost_text = if boosted_items > 0 {
            format!("，已提高 {boosted_items} 个素材抽取概率")
        } else {
            String::new()
        };
        Ok(format!(
            "已记录“{}”，下次复习：{}后{}",
            memory_rating_label(&rating),
            outcome.interval_label,
            boost_text,
        ))
    })();

    match result {
        Ok(message) => {
            conn.query_drop("COMMIT")
                .map_err(|err| format!("无法提交记忆事务：{err}"))?;
            Ok(MutationResult {
                message,
                data: app_data(&app, group_id),
            })
        }
        Err(error) => {
            let _ = conn.query_drop("ROLLBACK");
            Err(error)
        }
    }
}

// 中文注释：是什么：undo_last_memory_review 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 undo_last_memory_review 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
pub(crate) fn undo_last_memory_review(app: AppHandle, group_id: Option<u64>) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    conn.query_drop("START TRANSACTION")
        .map_err(|err| format!("无法开始撤销事务：{err}"))?;

    let result = (|| -> AppResult<String> {
        let mut log = conn
            .query_first::<Row, _>(
                "SELECT * FROM memory_review_logs WHERE undone = 0 ORDER BY reviewed_at DESC, id DESC LIMIT 1 FOR UPDATE",
            )
            .map_err(|err| format!("无法读取最近记忆反馈：{err}"))?
            .ok_or_else(|| "没有可以撤销的记忆反馈".to_string())?;
        let log_id: u64 = log.take("id").unwrap_or_default();
        let plan_id: u64 = log.take("plan_id").unwrap_or_default();
        let review_id: Option<u64> = log.take::<Option<u64>, _>("review_id").unwrap_or(None);
        let next_review_id: Option<u64> =
            log.take::<Option<u64>, _>("next_review_id").unwrap_or(None);
        let rating: String = log.take("rating").unwrap_or_default();
        let previous_state: String = log.take("previous_state").unwrap_or_default();
        let previous_difficulty: f64 = log.take("previous_difficulty").unwrap_or(5.0);
        let previous_stability: f64 = log.take("previous_stability_days").unwrap_or(1.0);
        let previous_review_count: u64 = log.take("previous_review_count").unwrap_or_default();
        let previous_lapse_count: u64 = log.take("previous_lapse_count").unwrap_or_default();
        let previous_due_at: Option<String> = log
            .take::<Option<String>, _>("previous_due_at")
            .unwrap_or(None);

        if let Some(next_review_id) = next_review_id {
            conn.exec_drop(
                "DELETE FROM memory_reviews WHERE id = :id AND status IN ('pending', 'postponed')",
                params! { "id" => next_review_id },
            )
            .map_err(|err| format!("无法移除下次复习：{err}"))?;
        }
        conn.exec_drop(
            r#"
            UPDATE memory_plans SET
                state = :state,
                difficulty = :difficulty,
                stability_days = :stability_days,
                review_count = :review_count,
                lapse_count = :lapse_count,
                last_reviewed_at = (
                    SELECT MAX(reviewed_at) FROM memory_review_logs
                    WHERE plan_id = :log_plan_id AND undone = 0 AND id <> :log_id
                ),
                due_at = :due_at
            WHERE id = :plan_id
            "#,
            params! {
                "state" => previous_state,
                "difficulty" => previous_difficulty,
                "stability_days" => previous_stability,
                "review_count" => previous_review_count,
                "lapse_count" => previous_lapse_count,
                "log_plan_id" => plan_id,
                "log_id" => log_id,
                "due_at" => &previous_due_at,
                "plan_id" => plan_id,
            },
        )
        .map_err(|err| format!("无法恢复记忆状态：{err}"))?;
        if let Some(review_id) = review_id {
            conn.exec_drop(
                "UPDATE memory_reviews SET status = 'pending', reviewed_at = NULL, postponed_until = NULL WHERE id = :id",
                params! { "id" => review_id },
            )
            .map_err(|err| format!("无法恢复复习任务：{err}"))?;
        }
        conn.exec_drop(
            "UPDATE memory_review_logs SET undone = 1 WHERE id = :id",
            params! { "id" => log_id },
        )
        .map_err(|err| format!("无法标记撤销记录：{err}"))?;
        Ok(format!("已撤销“{}”反馈", memory_rating_label(&rating)))
    })();

    match result {
        Ok(message) => {
            conn.query_drop("COMMIT")
                .map_err(|err| format!("无法提交撤销事务：{err}"))?;
            Ok(MutationResult {
                message,
                data: app_data(&app, group_id),
            })
        }
        Err(error) => {
            let _ = conn.query_drop("ROLLBACK");
            Err(error)
        }
    }
}

// 中文注释：复习备注保存在计划层，确保同一历史的后续复习都能看到同一备注。
#[tauri::command]
pub(crate) fn update_memory_plan_note(
    app: AppHandle,
    plan_id: u64,
    note: String,
    group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let note = note.trim().chars().take(2000).collect::<String>();
    conn.exec_drop(
        r#"
        UPDATE memory_plans p
        INNER JOIN generation_history h ON h.id = p.history_id
        SET p.note = :note
        WHERE p.id = :plan_id AND h.deleted_at IS NULL
        "#,
        params! { "note" => &note, "plan_id" => plan_id },
    )
    .map_err(|err| format!("无法保存复习备注：{err}"))?;
    if conn.affected_rows() == 0 {
        let exists = conn
            .exec_first::<u64, _, _>(
                r#"
                SELECT p.id
                FROM memory_plans p
                INNER JOIN generation_history h ON h.id = p.history_id
                WHERE p.id = :plan_id AND h.deleted_at IS NULL
                "#,
                params! { "plan_id" => plan_id },
            )
            .map_err(|err| format!("无法检查复习计划：{err}"))?;
        if exists.is_none() {
            return Err("复习计划不存在".to_string());
        }
    }
    Ok(MutationResult {
        message: if note.is_empty() {
            "已清空复习备注".to_string()
        } else {
            "已保存复习备注".to_string()
        },
        data: app_data(&app, group_id),
    })
}

#[tauri::command]
pub(crate) fn batch_handle_memory_leeches(
    app: AppHandle,
    action: String,
    postponed_until: Option<String>,
    group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    match action.trim() {
        "postpone" => {
            conn.exec_drop(
                r#"
                UPDATE memory_reviews r
                INNER JOIN memory_plans p ON p.id = r.plan_id
                INNER JOIN generation_history h ON h.id = r.history_id
                SET r.status = 'postponed',
                    r.reviewed_at = NULL,
                    r.postponed_until = COALESCE(:postponed_until, DATE_ADD(NOW(), INTERVAL 1 DAY))
                WHERE p.enabled = 1
                    AND h.deleted_at IS NULL
                    AND p.lapse_count >= 5
                    AND r.status IN ('pending', 'postponed')
                "#,
                params! { "postponed_until" => postponed_until },
            )
            .map_err(|err| format!("无法批量推迟难记项：{err}"))?;
            let count = conn.affected_rows();
            Ok(MutationResult {
                message: if count == 0 {
                    "没有需要推迟的难记项".to_string()
                } else {
                    format!("已推迟 {count} 个难记复习节点")
                },
                data: app_data(&app, group_id),
            })
        }
        "reset" => {
            conn.query_drop(
                r#"
                UPDATE memory_plans p
                INNER JOIN generation_history h ON h.id = p.history_id
                SET p.lapse_count = 0,
                    p.state = 'review',
                    p.difficulty = LEAST(p.difficulty, 5.5),
                    p.stability_days = GREATEST(p.stability_days, 1)
                WHERE p.enabled = 1
                    AND h.deleted_at IS NULL
                    AND p.lapse_count >= 5
                "#,
            )
            .map_err(|err| format!("无法批量重置难记项：{err}"))?;
            let count = conn.affected_rows();
            Ok(MutationResult {
                message: if count == 0 {
                    "没有需要重置的难记项".to_string()
                } else {
                    format!("已重置 {count} 个难记项")
                },
                data: app_data(&app, group_id),
            })
        }
        _ => Err("难记项处理方式不正确".to_string()),
    }
}

#[tauri::command]
pub(crate) fn adjust_memory_weights(app: AppHandle, group_id: Option<u64>) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    conn.query_drop(
        r#"
        UPDATE memory_plans p
        INNER JOIN generation_history h ON h.id = p.history_id
        SET p.difficulty = LEAST(
                10,
                GREATEST(
                    1,
                    4
                        + LEAST(p.lapse_count, 12) * 0.55
                        + IF(p.review_count = 0, 0, p.lapse_count / p.review_count) * 2
                        - LEAST(GREATEST(p.review_count - p.lapse_count, 0), 20) * 0.04
                )
            ),
            p.stability_days = GREATEST(
                0.15,
                LEAST(
                    365,
                    p.stability_days * CASE
                        WHEN p.lapse_count >= 5 THEN 0.85
                        WHEN p.lapse_count >= 3 THEN 0.92
                        WHEN p.lapse_count = 0 AND p.review_count >= 3 THEN 1.08
                        ELSE 1
                    END
                )
            )
        WHERE p.enabled = 1 AND h.deleted_at IS NULL
        "#,
    )
    .map_err(|err| format!("无法重算记忆权重：{err}"))?;
    let count = conn.affected_rows();
    let payload_rows: Vec<Option<String>> = conn
        .query(
            r#"
            SELECT h.result_payload
            FROM memory_plans p
            INNER JOIN generation_history h ON h.id = p.history_id
            WHERE p.enabled = 1
                AND h.deleted_at IS NULL
                AND p.lapse_count >= 3
                AND h.result_payload IS NOT NULL
            ORDER BY p.lapse_count DESC, p.updated_at DESC
            LIMIT 500
            "#,
        )
        .map_err(|err| format!("无法读取难记素材快照：{err}"))?;
    let mut item_ids = HashSet::new();
    for payload in payload_rows.into_iter().flatten() {
        if let Ok(value) = serde_json::from_str::<serde_json::Value>(&payload) {
            if let Some(sequence) = value.get("sequence").and_then(|value| value.as_array()) {
                for id in sequence {
                    if let Some(item_id) = id.as_u64().filter(|item_id| *item_id > 0) {
                        item_ids.insert(item_id);
                    }
                }
            }
        }
    }
    let ids = item_ids.into_iter().take(500).collect::<Vec<_>>();
    let mut boosted_items = 0;
    for chunk in ids.chunks(100) {
        if chunk.is_empty() {
            continue;
        }
        let id_list = chunk.iter().map(u64::to_string).collect::<Vec<_>>().join(",");
        conn.query_drop(format!(
            r#"
            UPDATE material_items
            SET weight = LEAST(10, GREATEST(weight, 1) * 1.15 + 0.1)
            WHERE id IN ({id_list}) AND enabled = 1 AND deleted_at IS NULL
            "#
        ))
        .map_err(|err| format!("无法提升难记素材抽取概率：{err}"))?;
        boosted_items += conn.affected_rows();
    }
    Ok(MutationResult {
        message: if count == 0 && boosted_items == 0 {
            "没有需要调整的记忆计划".to_string()
        } else {
            format!("已重算 {count} 个记忆计划，并提升 {boosted_items} 个难记素材的抽取概率")
        },
        data: app_data(&app, group_id),
    })
}

#[tauri::command]
pub(crate) fn export_memory_reviews(app: AppHandle) -> AppResult<MemoryExportResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let rows: Vec<Row> = conn
        .query(
            r#"
            SELECT
                DATE_FORMAT(l.reviewed_at, '%Y-%m-%d %H:%i:%s') AS reviewed_at,
                COALESCE(g.name, h.source_label, '未分组') AS group_name,
                COALESCE(h.result_name, h.source_label, '生成历史') AS source_name,
                l.rating,
                l.previous_state,
                l.next_state,
                l.previous_lapse_count,
                p.lapse_count,
                DATE_FORMAT(l.next_due_at, '%Y-%m-%d %H:%i:%s') AS next_due_at,
                l.next_difficulty,
                l.next_stability_days,
                COALESCE(p.note, '') AS note,
                CASE
                    WHEN CHAR_LENGTH(h.result) > 160 THEN CONCAT(SUBSTRING(h.result, 1, 160), '...')
                    ELSE h.result
                END AS preview
            FROM memory_review_logs l
            INNER JOIN memory_plans p ON p.id = l.plan_id
            INNER JOIN generation_history h ON h.id = l.history_id
            LEFT JOIN material_groups g ON g.id = h.group_id
            WHERE l.undone = 0 AND h.deleted_at IS NULL
            ORDER BY l.reviewed_at DESC, l.id DESC
            "#,
        )
        .map_err(|err| format!("无法导出复习结果：{err}"))?;
    let mut lines = vec![[
        "复习时间",
        "素材库",
        "来源",
        "评分",
        "上次阶段",
        "下次阶段",
        "之前忘记次数",
        "当前忘记次数",
        "下次复习",
        "难度",
        "稳定性天数",
        "备注",
        "内容预览",
    ]
    .iter()
    .map(|value| csv_cell(value))
    .collect::<Vec<_>>()
    .join(",")];
    for mut row in rows {
        let rating: String = row.take("rating").unwrap_or_default();
        let next_difficulty: f64 = row.take("next_difficulty").unwrap_or(0.0);
        let next_stability_days: f64 = row.take("next_stability_days").unwrap_or(0.0);
        let values = vec![
            row.take::<String, _>("reviewed_at").unwrap_or_default(),
            row.take::<String, _>("group_name").unwrap_or_default(),
            row.take::<String, _>("source_name").unwrap_or_default(),
            memory_rating_label(&rating).to_string(),
            row.take::<String, _>("previous_state").unwrap_or_default(),
            row.take::<String, _>("next_state").unwrap_or_default(),
            row.take::<u64, _>("previous_lapse_count").unwrap_or_default().to_string(),
            row.take::<u64, _>("lapse_count").unwrap_or_default().to_string(),
            row.take::<String, _>("next_due_at").unwrap_or_default(),
            format!("{next_difficulty:.2}"),
            format!("{next_stability_days:.2}"),
            row.take::<String, _>("note").unwrap_or_default(),
            row.take::<String, _>("preview").unwrap_or_default(),
        ];
        lines.push(values.iter().map(|value| csv_cell(value)).collect::<Vec<_>>().join(","));
    }
    let stamp = conn
        .query_first::<String, _>("SELECT DATE_FORMAT(CURDATE(), '%Y%m%d')")
        .map_err(|err| format!("无法生成导出文件名：{err}"))?
        .unwrap_or_else(|| "memory".to_string());
    Ok(MemoryExportResult {
        file_name: format!("memory-reviews-{stamp}.csv"),
        mime_type: "text/csv;charset=utf-8".to_string(),
        content: format!("\u{FEFF}{}", lines.join("\n")),
    })
}

fn csv_cell(value: &str) -> String {
    let text = value.replace(['\r', '\n'], " ");
    if text.contains(',') || text.contains('"') || text.contains('\n') {
        format!("\"{}\"", text.replace('"', "\"\""))
    } else {
        text
    }
}

// 中文注释：是什么：load_memory_timeline 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_memory_timeline 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
pub(crate) fn load_memory_timeline(app: AppHandle, history_id: u64) -> AppResult<Vec<MemoryReview>> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    load_memory_reviews_with_history(&mut conn, history_id)
}
