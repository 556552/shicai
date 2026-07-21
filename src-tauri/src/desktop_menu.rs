use tauri::{
    menu::{MenuBuilder, MenuItem, SubmenuBuilder},
    Emitter,
};

const FRONTEND_MENU_EVENT: &str = "shicai://menu";

pub(crate) fn install(app: &mut tauri::App) -> tauri::Result<()> {
    let settings =
        MenuItem::with_id(app, "app-settings", "设置…", true, Some("CmdOrCtrl+,"))?;
    let import = MenuItem::with_id(
        app,
        "app-import",
        "导入…",
        true,
        Some("CmdOrCtrl+Shift+I"),
    )?;
    let command_palette = MenuItem::with_id(
        app,
        "app-command-palette",
        "命令面板…",
        true,
        Some("CmdOrCtrl+K"),
    )?;
    let toggle_inspector = MenuItem::with_id(
        app,
        "app-toggle-inspector",
        "显示或隐藏检查器",
        true,
        Some("CmdOrCtrl+Alt+I"),
    )?;
    let application = SubmenuBuilder::new(app, "蓍蔡")
        .about(None)
        .separator()
        .item(&settings)
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;
    let file = SubmenuBuilder::new(app, "文件").item(&import).build()?;
    let edit = SubmenuBuilder::new(app, "编辑")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;
    let view = SubmenuBuilder::new(app, "显示")
        .item(&command_palette)
        .item(&toggle_inspector)
        .build()?;
    let window = SubmenuBuilder::new(app, "窗口")
        .minimize()
        .maximize()
        .separator()
        .close_window()
        .build()?;
    let help = SubmenuBuilder::new(app, "帮助")
        .text("app-diagnostics", "诊断信息")
        .build()?;
    let menu = MenuBuilder::new(app)
        .items(&[&application, &file, &edit, &view, &window, &help])
        .build()?;

    app.set_menu(menu)?;
    app.on_menu_event(|app, event| {
        let id = event.id().0.as_str();
        if id.starts_with("app-") {
            let _ = app.emit(FRONTEND_MENU_EVENT, id);
        }
    });

    Ok(())
}
