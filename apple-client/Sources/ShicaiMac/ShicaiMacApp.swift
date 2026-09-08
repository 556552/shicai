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
            ShicaiMacCommands()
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
            .focusedValue(\.shicaiWorkspaceStore, store)
            .frame(minWidth: 980, minHeight: 640)
    }
}

/// Routes menu commands to the active window without sharing navigation or business state across windows.
private struct ShicaiMacCommands: Commands {
    @FocusedValue(\.shicaiWorkspaceStore) private var store

    var body: some Commands {
        CommandGroup(replacing: .undoRedo) {
            Button("撤销上次操作") { Task { await store?.undoLastOperation() } }
                .keyboardShortcut("z", modifiers: .command)
                .disabled(store == nil)
        }
        CommandGroup(after: .newItem) {
            Button("刷新工作区") { Task { try? await store?.reload() } }
                .keyboardShortcut("r", modifiers: .command)
                .disabled(store == nil)
        }
        CommandMenu("生成") {
            Button("生成结果") { Task { await store?.generate() } }
                .keyboardShortcut(.return, modifiers: .command)
                .disabled(store == nil || store?.isBusy == true)
        }
    }
}

private struct ShicaiWorkspaceStoreFocusKey: FocusedValueKey {
    typealias Value = WorkspaceStore
}

private extension FocusedValues {
    var shicaiWorkspaceStore: WorkspaceStore? {
        get { self[ShicaiWorkspaceStoreFocusKey.self] }
        set { self[ShicaiWorkspaceStoreFocusKey.self] = newValue }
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
