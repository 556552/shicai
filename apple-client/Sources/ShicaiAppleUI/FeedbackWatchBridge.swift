#if os(iOS) && canImport(WatchConnectivity)
import Foundation
import ShicaiFeedbackWatchCore
import WatchConnectivity

/// Bridges the Watch outbox to the existing idempotent feedback-event API.
public final class FeedbackWatchBridge: NSObject, WCSessionDelegate, @unchecked Sendable {
    private let client: BackendClient
    private let session: WCSession?

    public init(client: BackendClient) {
        self.client = client
        session = WCSession.isSupported() ? .default : nil
        super.init()
    }

    public func activate() {
        guard let session else { return }
        session.delegate = self
        session.activate()
    }

    public func refreshProjection() {
        Task { try? await synchronizeProjection() }
    }

    public func session(
        _ session: WCSession,
        activationDidCompleteWith activationState: WCSessionActivationState,
        error: Error?
    ) {
        guard activationState == .activated, error == nil else { return }
        refreshProjection()
    }

    public func sessionDidBecomeInactive(_ session: WCSession) {}

    public func sessionDidDeactivate(_ session: WCSession) {
        session.activate()
    }

    public func session(
        _ session: WCSession,
        didReceiveMessage message: [String: Any],
        replyHandler: @escaping ([String: Any]) -> Void
    ) {
        guard let action = Self.action(from: message) else {
            replyHandler([FeedbackWatchMessage.typeKey: "invalid-action"])
            return
        }
        Task {
            do {
                let projection = try await persist(action)
                replyHandler(Self.acknowledgement(action.id, projection: projection))
            } catch {
                replyHandler([
                    FeedbackWatchMessage.typeKey: "feedback-error",
                    "message": error.localizedDescription,
                ])
            }
        }
    }

    public func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
        guard let action = Self.action(from: userInfo) else { return }
        Task {
            guard let projection = try? await persist(action) else { return }
            session.transferUserInfo(Self.acknowledgement(action.id, projection: projection))
        }
    }

    private func persist(_ action: FeedbackWatchAction) async throws -> FeedbackWatchProjection {
        let current = AppleFeedbackState(try await client.call(.load_feedback_state))
        let event = try AppleFeedbackEventFactory.watchEvent(action, state: current)
        _ = try await client.call(.append_feedback_events, payload: .object(["events": .array([event])]))
        let updated = AppleFeedbackState(try await client.call(.load_feedback_state))
        await FeedbackNotificationScheduler.shared.synchronize(updated)
        publish(updated)
        NotificationCenter.default.post(name: .shicaiFeedbackDidChange, object: action.loopID)
        return updated.watchProjection()
    }

    private func synchronizeProjection() async throws {
        publish(AppleFeedbackState(try await client.call(.load_feedback_state)))
    }

    func publish(_ state: AppleFeedbackState) {
        guard let session, session.activationState == .activated else { return }
        let projection = state.watchProjection()
        guard let data = try? JSONEncoder().encode(projection) else { return }
        let message: [String: Any] = [
            FeedbackWatchMessage.typeKey: FeedbackWatchMessage.projection,
            FeedbackWatchMessage.projectionKey: data,
        ]
        try? session.updateApplicationContext(message)
    }

    private static func action(from message: [String: Any]) -> FeedbackWatchAction? {
        guard message[FeedbackWatchMessage.typeKey] as? String == FeedbackWatchMessage.action,
              let dictionary = message[FeedbackWatchMessage.actionKey] as? [String: Any] else { return nil }
        return FeedbackWatchAction(dictionary: dictionary)
    }

    private static func acknowledgement(_ actionID: String, projection: FeedbackWatchProjection) -> [String: Any] {
        var message: [String: Any] = [
            FeedbackWatchMessage.typeKey: FeedbackWatchMessage.acknowledgement,
            FeedbackWatchMessage.actionIDsKey: [actionID],
        ]
        if let data = try? JSONEncoder().encode(projection) {
            message[FeedbackWatchMessage.projectionKey] = data
        }
        return message
    }
}
#endif
