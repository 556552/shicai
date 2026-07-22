import ShicaiAppleUI
import SwiftUI

@main
struct ShicaiMobileApp: App {
    @StateObject private var store = WorkspaceStore()

    var body: some Scene {
        WindowGroup {
            AppleWorkspaceView()
                .environmentObject(store)
        }
    }
}
