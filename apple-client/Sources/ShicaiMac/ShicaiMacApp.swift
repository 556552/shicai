import ShicaiAppleUI
import SwiftUI

@main
struct ShicaiMacApp: App {
    var body: some Scene {
        WindowGroup {
            ShicaiMacWindow()
        }
        .defaultSize(width: 1280, height: 820)
        .commands {
            CommandGroup(replacing: .undoRedo) {
                Button("撤销上次操作") { Task { await store.undoLastOperation() } }
                    .keyboardShortcut("z", modifiers: .command)
            }
            CommandGroup(after: .newItem) {
                Button("刷新工作区") { Task { try? await store.reload() } }
                    .keyboardShortcut("r", modifiers: .command)
            }
            CommandMenu("生成") {
                Button("生成结果") { Task { await store.generate() } }
                    .keyboardShortcut(.return, modifiers: .command)
            }
        }

        Settings {
            ShicaiMacSettings()
        }
    }
}

private struct ShicaiMacWindow: View {
    @StateObject private var store = WorkspaceStore()

    var body: some View {
        AppleWorkspaceView()
            .environmentObject(store)
            .frame(minWidth: 980, minHeight: 640)
    }
}

private struct ShicaiMacSettings: View {
    @StateObject private var store = WorkspaceStore()

    var body: some View {
        AppleSettingsSceneView()
            .environmentObject(store)
            .frame(width: 720, height: 520)
    }
}
