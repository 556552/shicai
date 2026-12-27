// 保持备用入口与常规分包的导出类型一致。
declare module '*DocumentImportDialog?retry' {
  const module: typeof import('./DocumentImportDialog')
  export = module
}
declare module '*resultViewImageViewer?retry' {
  const module: typeof import('./modules/resultViewImageViewer')
  export = module
}
declare module '*feedbackCenter?retry' {
  const module: typeof import('./modules/feedbackCenter')
  export = module
}
declare module '*dialogs?retry' {
  const module: typeof import('./modules/dialogs')
  export = module
}
declare module '*MobileWorkspaceNavigation?retry' {
  const module: typeof import('./modules/MobileWorkspaceNavigation')
  export = module
}
declare module '*appleWidgetPreviewDialog?retry' {
  const module: typeof import('./modules/appleWidgetPreviewDialog')
  export = module
}
declare module '*commandPaletteDialog?retry' {
  const module: typeof import('./modules/commandPaletteDialog')
  export = module
}
declare module '*importReportDialog?retry' {
  const module: typeof import('./modules/importReportDialog')
  export = module
}
declare module '*materialDetailDialog?retry' {
  const module: typeof import('./modules/materialDetailDialog')
  export = module
}
declare module '*customFieldsDialog?retry' {
  const module: typeof import('./modules/customFieldsDialog')
  export = module
}
declare module '*quoteManagerDialog?retry' {
  const module: typeof import('./modules/quoteManagerDialog')
  export = module
}
declare module '*importTasksSheet?retry' {
  const module: typeof import('./modules/importTasksSheet')
  export = module
}
declare module '*memoryDialogs?retry' {
  const module: typeof import('./modules/memoryDialogs')
  export = module
}
declare module '*syncConflictCenter?retry' {
  const module: typeof import('./modules/syncConflictCenter')
  export = module
}
declare module '*resultFullscreenDialog?retry' {
  const module: typeof import('./modules/resultFullscreenDialog')
  export = module
}
declare module '*systemSettingsDialog?retry' {
  const module: typeof import('./modules/systemSettingsDialog')
  export = module
}
declare module '*resultView?retry' {
  const module: typeof import('./resultView')
  export = module
}