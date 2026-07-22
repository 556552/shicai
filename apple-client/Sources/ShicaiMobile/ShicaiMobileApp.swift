import ShicaiAppleUI
import SwiftUI

@main
struct ShicaiMobileApp: App {
    var body: some Scene {
        WindowGroup {
            ShicaiMobileWindow()
        }
    }
}

private struct ShicaiMobileWindow: View {
    @StateObject private var store = WorkspaceStore()

    var body: some View {
        workspace
            .environmentObject(store)
    }

    @ViewBuilder
    private var workspace: some View {
        #if DEBUG
        if ProcessInfo.processInfo.environment["SHICAI_UI_TEST_LAYOUT"] == "ipad-compact-landscape" {
            AppleWorkspaceView().environment(\.horizontalSizeClass, .compact)
        } else {
            AppleWorkspaceView()
        }
        #else
        AppleWorkspaceView()
        #endif
    }
}
