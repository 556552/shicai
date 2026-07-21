export interface DesktopMenuHandlers {
  onOpenCommandPalette: () => void
  onOpenDiagnostics: () => void
  onOpenDocumentImport: () => void
  onOpenSettings: () => void
  onToggleInspector: () => void
}

export async function listenForDesktopMenu(getHandlers: () => DesktopMenuHandlers) {
  const { listen } = await import('@tauri-apps/api/event')
  return listen<string>('shicai://menu', ({ payload }) => {
    const handlers = getHandlers()
    if (payload === 'app-settings') handlers.onOpenSettings()
    else if (payload === 'app-import') handlers.onOpenDocumentImport()
    else if (payload === 'app-command-palette') handlers.onOpenCommandPalette()
    else if (payload === 'app-toggle-inspector') handlers.onToggleInspector()
    else if (payload === 'app-diagnostics') handlers.onOpenDiagnostics()
  })
}
