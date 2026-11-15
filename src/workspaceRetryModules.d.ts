// 工作区备用分包保留原组件的命名导出类型；仅失败后的重试才加载。
declare module '*materialLibraryWorkspace?retry' {
  export const MaterialLibraryWorkspace: typeof import('./modules/materialLibraryWorkspace')['MaterialLibraryWorkspace']
}
declare module '*historyPanel?retry' {
  export const HistoryPanel: typeof import('./modules/historyPanel')['HistoryPanel']
}
declare module '*memoryWorkspace?retry' {
  export const MemoryWorkspace: typeof import('./modules/memoryWorkspace')['MemoryWorkspace']
}
declare module '*examWorkspace?retry' {
  export const ExamWorkspace: typeof import('./modules/examWorkspace')['ExamWorkspace']
}
declare module '*competitionWorkspace?retry' {
  export const CompetitionWorkspace: typeof import('./modules/competitionWorkspace')['CompetitionWorkspace']
  export const CompetitionInspector: typeof import('./modules/competitionWorkspace')['CompetitionInspector']
}
declare module '*knowledgeWorkspace?retry' {
  export const KnowledgeWorkspace: typeof import('./modules/knowledgeWorkspace')['KnowledgeWorkspace']
  export const KnowledgeInspector: typeof import('./modules/knowledgeWorkspace')['KnowledgeInspector']
}
declare module '*baziWorkspace?retry' {
  export const BaziWorkspace: typeof import('./modules/baziWorkspace')['BaziWorkspace']
}
declare module '*ClipboardWorkspaceFeature?retry' {
  export const ClipboardWorkspaceFeature: typeof import('./modules/ClipboardWorkspaceFeature')['ClipboardWorkspaceFeature']
}
declare module '*ClipboardSaveDialog?retry' {
  export const ClipboardSaveDialog: typeof import('./modules/ClipboardSaveDialog')['ClipboardSaveDialog']
}
declare module '*ReadingPlaybackBar?retry' {
  export const ReadingPlaybackBar: typeof import('./modules/ReadingPlaybackBar')['ReadingPlaybackBar']
}
declare module '*MaterialArchiveDialog?retry' {
  export const MaterialArchiveDialog: typeof import('./modules/MaterialArchiveDialog')['MaterialArchiveDialog']
}
declare module '*materialGraphWorkbench?retry' {
  export const MaterialGraphWorkbench: typeof import('./modules/materialGraphWorkbench')['MaterialGraphWorkbench']
}