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
        AppleWorkspaceView()
            .environmentObject(store)
    }
}
