import ShicaiAppleUI
import ShicaiFeedbackWatchCore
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
            .onContinueUserActivity(FeedbackWatchHandoff.activityType) { activity in
                store.openFeedback(loopID: activity.userInfo?[FeedbackWatchHandoff.loopIDKey] as? String)
            }
            .onOpenURL { url in
                guard url.scheme == "shicai", url.host == "feedback" else { return }
                let loopID = URLComponents(url: url, resolvingAgainstBaseURL: false)?
                    .queryItems?.first(where: { $0.name == "loopId" })?.value
                store.openFeedback(loopID: loopID)
            }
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
