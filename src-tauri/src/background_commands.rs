use crate::{
    delete_background_asset_data, list_background_assets_data, pick_background_asset_data,
    update_background_asset_data, upload_background_asset_data, AppResult, BackgroundAsset,
    BackgroundAssetPage, MaterialImageUpload,
};
use tauri::AppHandle;

#[tauri::command]
pub(crate) fn list_background_assets(
    app: AppHandle,
    search_term: Option<String>,
    status_filter: Option<String>,
    motion_filter: Option<String>,
    sort_mode: Option<String>,
    limit: Option<u64>,
    offset: Option<u64>,
) -> AppResult<BackgroundAssetPage> {
    list_background_assets_data(app, search_term, status_filter, motion_filter, sort_mode, limit, offset)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) fn upload_background_asset(
    app: AppHandle,
    title: Option<String>,
    image: MaterialImageUpload,
    palette: Option<serde_json::Value>,
    tags: Option<Vec<String>>,
    weight: Option<f64>,
    enabled: Option<bool>,
    motion_preset: Option<String>,
) -> AppResult<BackgroundAsset> {
    upload_background_asset_data(app, title, image, palette, tags, weight, enabled, motion_preset)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) fn update_background_asset(
    app: AppHandle,
    id: u64,
    title: Option<String>,
    enabled: Option<bool>,
    weight: Option<f64>,
    motion_preset: Option<String>,
    palette: Option<serde_json::Value>,
    tags: Option<Vec<String>>,
) -> AppResult<BackgroundAsset> {
    update_background_asset_data(app, id, title, enabled, weight, motion_preset, palette, tags)
}

#[tauri::command]
pub(crate) fn delete_background_asset(
    app: AppHandle,
    id: u64,
) -> AppResult<serde_json::Value> {
    delete_background_asset_data(app, id)
}

#[tauri::command]
pub(crate) fn pick_background_asset(
    app: AppHandle,
    previous_id: Option<u64>,
    seed: Option<String>,
) -> AppResult<Option<BackgroundAsset>> {
    pick_background_asset_data(app, previous_id, seed)
}
