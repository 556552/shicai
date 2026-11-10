// 固定备用查询由 Vite 按普通 TSX 模块编译，保持命名导出的组件类型。
declare module '*MaterialSeriesDialog?retry' {
  export const MaterialSeriesDialog: typeof import('./modules/MaterialSeriesDialog')['MaterialSeriesDialog']
}
declare module '*MaterialSeriesLauncher?retry' {
  export const MaterialSeriesLauncher: typeof import('./modules/MaterialSeriesLauncher')['MaterialSeriesLauncher']
}
declare module '*materialComposerPanel?retry' {
  export const MaterialComposerPanel: typeof import('./modules/materialComposerPanel')['MaterialComposerPanel']
}
declare module '*materialTextWriter?retry' {
  export const saveMaterialText: typeof import('./modules/materialTextWriter')['saveMaterialText']
}
declare module '*GenerationHierarchyWorkspace?retry' {
  export const GenerationHierarchyWorkspace: typeof import('./modules/GenerationHierarchyWorkspace')['GenerationHierarchyWorkspace']
}
declare module '*GenerationItemScopeDialog?retry' {
  export const GenerationItemScopeDialog: typeof import('./modules/GenerationItemScopeDialog')['GenerationItemScopeDialog']
}
declare module '*SimpleGenerationPanel?retry' {
  export const SimpleGenerationPanel: typeof import('./modules/SimpleGenerationPanel')['SimpleGenerationPanel']
}
declare module '*temporaryGenerationResult?retry' {
  export const createTemporaryGenerationResult: typeof import('./modules/temporaryGenerationResult')['createTemporaryGenerationResult']
}
declare module '*generatorInspector?retry' {
  export const GeneratorInspector: typeof import('./modules/generatorInspector')['GeneratorInspector']
  export const GeneratorSourcePicker: typeof import('./modules/generatorInspector')['GeneratorSourcePicker']
  export const GeneratorWorkspaceOverview: typeof import('./modules/generatorInspector')['GeneratorWorkspaceOverview']
}

declare module '*ReliableRandomPanel?retry' {
  export const ReliableRandomPanel: typeof import('./modules/ReliableRandomPanel').ReliableRandomPanel
}