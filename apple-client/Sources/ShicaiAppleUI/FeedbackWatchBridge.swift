#if os(iOS) && canImport(WatchConnectivity)
import Foundation
import ShicaiFeedbackWatchCore
import WatchConnectivity

private struct FeedbackWatchBatchResult: Sendable {
    let acknowledgedActionIDs: [String]
    let projection: FeedbackWatchProjection?
    let state: AppleFeedbackState
    let terminalActionIDs: [String]
    let terminalMessage: String?
}

/// Serializes whole Watch batches so every action is evaluated against the state produced by the previous batch.
private actor FeedbackWatchSyncCoordinator {
    private let client: BackendClient
    private var cachedRemoteConfiguration: FeedbackWatchRemoteConfiguration?
    private var tail = Task<Void, Never> {}

    init(client: BackendClient) {
        self.client = client
    }

    func synchronize(_ actions: [FeedbackWatchAction]) async throws -> FeedbackWatchBatchResult {
        let previous = tail
        let task = Task<FeedbackWatchBatchResult, Error> {
            await previous.value
            let result = try await self.client.call(
                .sync_feedback_watch_actions,
                payload: .object([
                    "actions": .array(actions.map(Self.payload)),
                    "diagnostics": Self.diagnosticsPayload(transport: "iphone"),
                ])
            )
            let state = AppleFeedbackState(result["state"] ?? .emptyObject)
            let acknowledged = result["acknowledgedActionIds"]?.arrayValue?.compactMap(\.stringValue) ?? []
            let terminal = result["terminalActionIds"]?.arrayValue?.compactMap(\.stringValue) ?? []
            let terminalMessage = result["terminalErrors"]?.arrayValue?
                .compactMap { $0["message"]?.stringValue }.first
            return FeedbackWatchBatchResult(
                acknowledgedActionIDs: acknowledged,
                projection: Self.decode(FeedbackWatchProjection.self, from: result["projection"]),
                state: state,
                terminalActionIDs: terminal,
                terminalMessage: terminalMessage
            )
        }
        tail = Task { _ = try? await task.value }
        return try await task.value
    }

    func loadState() async throws -> AppleFeedbackState {
        await tail.value
        return AppleFeedbackState(try await client.call(.load_feedback_state))
    }

    func remoteConfiguration() async throws -> FeedbackWatchRemoteConfiguration? {
        await tail.value
        guard let baseURL = await client.configuredBaseURL() else { return nil }
        if let cachedRemoteConfiguration,
           cachedRemoteConfiguration.baseURL == baseURL.absoluteString,
           cachedRemoteConfiguration.isUnexpired {
            return cachedRemoteConfiguration
        }
        let value = try await client.call(.issue_feedback_watch_token, payload: .object([
            "deviceId": .string(FeedbackWatchDeviceIdentity.currentID()),
            "deviceName": .string("Apple Watch"),
        ]))
        guard let token = value["token"]?.stringValue,
              let expiresAt = value["expiresAt"]?.stringValue else { return nil }
        let configuration = FeedbackWatchRemoteConfiguration(
            baseURL: baseURL.absoluteString,
            token: token,
            expiresAt: expiresAt
        )
        cachedRemoteConfiguration = configuration
        return configuration
    }

    private static func payload(_ action: FeedbackWatchAction) -> JSONValue {
        var value: [String: JSONValue] = [
            "context": .string(action.context.rawValue),
            "id": .string(action.id),
            "kind": .string(action.kind.rawValue),
            "loopId": .string(action.loopID),
            "occurredAt": .string(action.occurredAt),
            "value": .string(action.value),
        ]
        if let note = action.note { value["note"] = .string(note) }
        return .object(value)
    }

    private static func diagnosticsPayload(transport: String) -> JSONValue {
        let diagnostics = FeedbackWatchStorage.diagnostics()
        return .object([
            "oldestPendingAt": diagnostics.oldestPendingAt.map(JSONValue.string) ?? .null,
            "pendingCount": .number(Double(diagnostics.pendingCount)),
            "retryCount": .number(Double(diagnostics.retryCount)),
            "transport": .string(transport),
        ])
    }

    private static func decode<Value: Decodable>(_ type: Value.Type, from value: JSONValue?) -> Value? {
        guard let value, let data = try? JSONEncoder().encode(value) else { return nil }
        return try? JSONDecoder().decode(type, from: data)
    }
}

/// Bridges the durable Watch outbox to the server's transactional, idempotent batch endpoint.
public final class FeedbackWatchBridge: NSObject, WCSessionDelegate, @unchecked Sendable {
    private let coordinator: FeedbackWatchSyncCoordinator
    private let session: WCSession?

    public init(client: BackendClient) {
        coordinator = FeedbackWatchSyncCoordinator(client: client)
        session = WCSession.isSupported() ? .default : nil
        super.init()
    }

    public func activate() {
        guard let session else { return }
        session.delegate = self
        session.activate()
    }

    public func refreshProjection() {
        Task {
            guard let state = try? await coordinator.loadState() else { return }
            let lease = await FeedbackNotificationScheduler.shared.synchronize(state)
            publish(state, phoneReminderLeaseUntil: lease)
        }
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
        if Self.isOpenRequest(message) {
            Self.openFeedback(message)
            replyHandler([FeedbackWatchMessage.typeKey: FeedbackWatchMessage.acknowledgement])
            return
        }
        let actions = Self.actions(from: message)
        guard !actions.isEmpty else {
            replyHandler([FeedbackWatchMessage.typeKey: "invalid-action"])
            return
        }
        Task {
            do {
                let result = try await persist(actions)
                replyHandler(result)
            } catch {
                replyHandler([
                    FeedbackWatchMessage.typeKey: "feedback-error",
                    "message": error.localizedDescription,
                ])
            }
        }
    }

    public func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
        if Self.isOpenRequest(userInfo) {
            Self.openFeedback(userInfo)
            return
        }
        let actions = Self.actions(from: userInfo)
        guard !actions.isEmpty else { return }
        Task {
            guard let result = try? await persist(actions) else { return }
            session.transferUserInfo(result)
        }
    }

    private func persist(_ actions: [FeedbackWatchAction]) async throws -> [String: Any] {
        let result = try await coordinator.synchronize(actions)
        let lease = await FeedbackNotificationScheduler.shared.synchronize(result.state)
        publish(result.state, phoneReminderLeaseUntil: lease)
        // 一批动作对应一次已提交状态，避免每个 loop 都触发完整状态重载。
        NotificationCenter.default.post(name: .shicaiFeedbackDidChange, object: nil,
            userInfo: ["loopIDs": Array(Set(actions.map(\.loopID)))])
        var message: [String: Any] = [
            FeedbackWatchMessage.typeKey: FeedbackWatchMessage.acknowledgement,
            FeedbackWatchMessage.actionIDsKey: result.acknowledgedActionIDs,
            FeedbackWatchMessage.terminalActionIDsKey: result.terminalActionIDs,
        ]
        if let terminalMessage = result.terminalMessage {
            message[FeedbackWatchMessage.terminalMessageKey] = terminalMessage
        }
        if let projection = result.projection,
           let data = try? JSONEncoder().encode(projection) {
            message[FeedbackWatchMessage.projectionKey] = data
        }
        return message
    }

    public func publish(_ state: AppleFeedbackState, phoneReminderLeaseUntil: Date? = nil) {
        Task {
            let configuration = try? await coordinator.remoteConfiguration()
            sendProjection(
                state.watchProjection(phoneReminderLeaseUntil: phoneReminderLeaseUntil),
                configuration: configuration
            )
        }
    }

    private func sendProjection(
        _ projection: FeedbackWatchProjection,
        configuration: FeedbackWatchRemoteConfiguration?
    ) {
        guard let session, session.activationState == .activated,
              let data = try? JSONEncoder().encode(projection) else { return }
        var message: [String: Any] = [
            FeedbackWatchMessage.typeKey: FeedbackWatchMessage.projection,
            FeedbackWatchMessage.projectionKey: data,
        ]
        if let configuration,
           let configurationData = try? JSONEncoder().encode(configuration) {
            message[FeedbackWatchMessage.remoteConfigurationKey] = configurationData
        }
        try? session.updateApplicationContext(message)
    }

    private static func actions(from message: [String: Any]) -> [FeedbackWatchAction] {
        let type = message[FeedbackWatchMessage.typeKey] as? String
        if type == FeedbackWatchMessage.actionBatch,
           let dictionaries = message[FeedbackWatchMessage.actionsKey] as? [[String: Any]] {
            return dictionaries.compactMap(FeedbackWatchAction.init(dictionary:))
        }
        guard type == FeedbackWatchMessage.action,
              let dictionary = message[FeedbackWatchMessage.actionKey] as? [String: Any],
              let action = FeedbackWatchAction(dictionary: dictionary) else { return [] }
        return [action]
    }

    private static func isOpenRequest(_ message: [String: Any]) -> Bool {
        message[FeedbackWatchMessage.typeKey] as? String == FeedbackWatchMessage.openFeedback
    }

    private static func openFeedback(_ message: [String: Any]) {
        NotificationCenter.default.post(
            name: .shicaiOpenFeedback,
            object: message[FeedbackWatchMessage.loopIDKey] as? String
        )
    }
}
#endif
