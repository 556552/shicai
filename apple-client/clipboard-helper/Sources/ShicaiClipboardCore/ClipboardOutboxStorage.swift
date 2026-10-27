import Foundation

public struct ClipboardOutboxSnapshot: Sendable {
    public let state: ClipboardOutboxState
    public let hasStagedSnapshot: Bool
    public let revision: UInt64
}

/// Owns the synchronous durable store on a serial executor. No operation suspends midway
/// through a capture/ACK; encryption, opening, export and fsync never run on MainActor.
public actor ClipboardOutboxStorage {
    private let directory: URL
    private let identity: String
    private let keyData: Data
    private var outbox: EncryptedClipboardOutbox?
    private var revision: UInt64 = 0

    public init(directory: URL, identity: String, keyData: Data) {
        self.directory = directory; self.identity = identity; self.keyData = keyData
    }

    public func perform<Result: Sendable>(_ operation: @Sendable (EncryptedClipboardOutbox) throws -> Result) throws -> Result {
        try operation(opened())
    }

    public func snapshot() throws -> ClipboardOutboxSnapshot {
        let store = try opened()
        revision &+= 1
        return ClipboardOutboxSnapshot(state: store.state, hasStagedSnapshot: store.hasStagedSnapshot, revision: revision)
    }

    private func opened() throws -> EncryptedClipboardOutbox {
        if let outbox { return outbox }
        let store = try EncryptedClipboardOutbox(directory: directory, identity: identity, keyData: keyData)
        outbox = store
        return store
    }
}