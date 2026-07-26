// 中文注释：这些辅助函数原本在 lib.rs 顶层，与桌面命令逻辑无关，只做字符串/时间归一化。
// 抽到独立模块后 lib.rs 只保留共享类型与命令编排，同时让物理体积回落到治理预算之下。

use crate::AppResult;
use crate::IMPORT_TEXT_PREVIEW_CHARS;

// 中文注释：备份时间戳来自外部文件，逐条校验格式与范围；异常值回退为 NULL（SQL 侧补当前时间），
// 避免单条脏数据让整个恢复事务失败，也避免 SQLite 存入无法参与日期运算的脏字符串。
pub(crate) fn normalized_backup_datetime(value: &str) -> Option<String> {
    let text = value.trim().replace('T', " ");
    let text = text.trim_end_matches('Z').trim();
    let normalized: String = match text.len() {
        10 => format!("{text} 00:00:00"),
        16 => format!("{text}:00"),
        _ if text.len() >= 19 => text.chars().take(19).collect(),
        _ => return None,
    };
    let bytes = normalized.as_bytes();
    if bytes.len() != 19 {
        return None;
    }
    let digit_positions = [0, 1, 2, 3, 5, 6, 8, 9, 11, 12, 14, 15, 17, 18];
    if !digit_positions.iter().all(|index| bytes[*index].is_ascii_digit()) {
        return None;
    }
    if bytes[4] != b'-' || bytes[7] != b'-' || bytes[10] != b' ' || bytes[13] != b':' || bytes[16] != b':' {
        return None;
    }
    let number = |start: usize, end: usize| normalized[start..end].parse::<u32>().unwrap_or(0);
    let year = number(0, 4);
    let month = number(5, 7);
    let day = number(8, 10);
    let hour = number(11, 13);
    let minute = number(14, 16);
    let second = number(17, 19);
    if !(1970..=9999).contains(&year) || !(1..=12).contains(&month) || hour > 23 || minute > 59 || second > 59 {
        return None;
    }
    let leap = (year % 4 == 0 && year % 100 != 0) || year % 400 == 0;
    let month_days = [31, if leap { 29 } else { 28 }, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][(month - 1) as usize];
    if day == 0 || day > month_days {
        return None;
    }
    Some(normalized)
}

pub(crate) fn normalize_import_status(value: Option<String>, fallback: &str) -> String {
    let status = value.unwrap_or_default();
    match status.as_str() {
        "pending" | "preparing" | "queued" | "running" | "paused" | "cancelled" | "failed"
        | "completed" | "rolled_back" => status,
        _ => fallback.to_string(),
    }
}

pub(crate) fn normalize_import_item_status(value: Option<String>, fallback: &str) -> String {
    let status = value.unwrap_or_default();
    match status.as_str() {
        "draft" | "rendered" | "compressed" | "uploaded" | "saved" | "skipped"
        | "failed" | "rolled_back" => status,
        _ => fallback.to_string(),
    }
}

pub(crate) fn normalize_import_cleanup_statuses(value: Option<Vec<String>>) -> Vec<String> {
    let allowed = ["completed", "cancelled", "failed", "rolled_back"];
    let mut statuses = value
        .unwrap_or_default()
        .into_iter()
        .map(|status| status.trim().to_string())
        .filter(|status| allowed.contains(&status.as_str()))
        .collect::<Vec<_>>();
    statuses.sort();
    statuses.dedup();
    if statuses.is_empty() {
        vec![
            "cancelled".to_string(),
            "completed".to_string(),
            "rolled_back".to_string(),
        ]
    } else {
        statuses
    }
}

pub(crate) fn normalize_session_key(value: &str) -> AppResult<String> {
    let key = value.trim().chars().take(80).collect::<String>();
    if key.len() < 8
        || !key
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '_' | '-'))
    {
        return Err("导入任务编号无效".to_string());
    }
    Ok(key)
}

pub(crate) fn normalize_short_label(value: Option<String>, fallback: &str, limit: usize) -> String {
    let text = value
        .unwrap_or_else(|| fallback.to_string())
        .trim()
        .chars()
        .take(limit)
        .collect::<String>();
    if text.is_empty() {
        fallback.to_string()
    } else {
        text
    }
}

pub(crate) fn import_text_preview(text: &str) -> String {
    text.trim().chars().take(IMPORT_TEXT_PREVIEW_CHARS).collect()
}
