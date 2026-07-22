import ShicaiAppleUI
import SwiftUI

@main
struct ShicaiMacApp: App {
    @StateObject private var store = WorkspaceStore()

    var body: some Scene {
        WindowGroup {
            AppleWorkspaceView()
                .environmentObject(store)
                .frame(minWidth: 980, minHeight: 640)
        }
        .defaultSize(width: 1280, height: 820)
        .commands {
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
            AppleWorkspaceView()
                .environmentObject(store)
                .frame(width: 720, height: 520)
        }
    }
}
