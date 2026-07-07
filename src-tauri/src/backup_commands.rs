use crate::{
    app_data, create_backup_data, mysql_conn, read_db_config, restore_backup_data,
    write_operation_journal, AppResult, BackupData, MutationResult,
};
use tauri::AppHandle;

// 中文注释：备份命令只保留桌面端入参与连接编排，完整备份/恢复逻辑继续复用 lib.rs 中的领域函数，避免注册层承载业务细节。
#[tauri::command]
pub(crate) fn create_backup(app: AppHandle) -> AppResult<BackupData> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    create_backup_data(&app, &mut conn)
}

#[tauri::command]
pub(crate) fn restore_backup(app: AppHandle, backup: BackupData) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let default_group_id = restore_backup_data(&app, &mut conn, backup)?;
    if let Err(err) = write_operation_journal(
        &mut conn,
        "restore_backup",
        "backup",
        "恢复 JSON 备份",
        None,
        None,
        Some(serde_json::json!({ "defaultGroupId": default_group_id })),
    ) {
        eprintln!("[operation-journal] 恢复备份日志写入失败：{err}");
    }
    Ok(MutationResult {
        message: "备份已恢复".to_string(),
        data: app_data(&app, default_group_id),
    })
}
