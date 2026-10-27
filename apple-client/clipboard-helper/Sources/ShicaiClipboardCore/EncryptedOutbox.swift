import CryptoKit
import Foundation
import Darwin

public struct QueuedClipboardCapture: Codable, Identifiable, Equatable, Sendable {
    public var eventId: String
    public var captureHash: String
    public var recordJsonBase64: String
    public var title: String
    public var capturedAt: String
    public var warnings: [String]
    public var id: String { eventId }
    public var byteCount: Int { recordJsonBase64.utf8.count / 4 * 3 - (recordJsonBase64.hasSuffix("==") ? 2 : recordJsonBase64.hasSuffix("=") ? 1 : 0) }
    public init(record: HelperCapture, deviceId: String, eventId: String = UUID().uuidString.lowercased()) throws {
        var capture = record
        capture.id = "native:\(deviceId.lowercased()):\(eventId.lowercased())"
        let bytes = try helperEncoder().encode(capture)
        self.eventId = eventId.lowercased(); captureHash = helperHash(bytes); recordJsonBase64 = bytes.base64EncodedString()
        title = record.title; capturedAt = record.capturedAt; warnings = record.warnings
    }
}

public struct ClipboardUploadCapture: Codable, Equatable, Sendable {
    public var eventId: String
    public var captureHash: String
    public var recordJsonBase64: String
}
public struct ClipboardUploadBatch: Codable, Equatable, Sendable {
    public var protocolVersion = 1
    public var deviceId: String
    public var scope: String
    public var batchId: String
    public var captures: [ClipboardUploadCapture]
}
public struct ClipboardUploadOutcome: Codable, Sendable {
    public var eventId: String
    public var captureHash: String
    public var recordId: String
    public var status: String
    public init(eventId: String, captureHash: String, recordId: String, status: String) {
        self.eventId = eventId.lowercased(); self.captureHash = captureHash; self.recordId = recordId; self.status = status
    }
}
public struct ClipboardUploadAcknowledgement: Codable, Sendable {
    public var protocolVersion: Int
    public var scope: String
    public var deviceId: String
    public var batchId: String
    public var revision: Int
    public var outcomes: [ClipboardUploadOutcome]
    public init(protocolVersion: Int = 1, scope: String, deviceId: String, batchId: String, revision: Int = 0, outcomes: [ClipboardUploadOutcome]) {
        self.protocolVersion = protocolVersion; self.scope = scope; self.deviceId = deviceId; self.batchId = batchId; self.revision = revision; self.outcomes = outcomes
    }
}

public struct ClipboardOutboxState: Codable, Sendable {
    public var version = 1
    public var identity: String
    public var records: [QueuedClipboardCapture] = []
    public var batch: ClipboardUploadBatch?
    public var attempts = 0
    public var retryAfter: Date?
    public var lastError: String?
    public var lastSuccess: Date?
    public var lastCommittedStagingEventId: String?
    public init(identity: String) { self.identity = identity }
}

public func helperEncoder() -> JSONEncoder {
    let encoder = JSONEncoder(); encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
    encoder.dateEncodingStrategy = .iso8601; return encoder
}
public func helperDecoder() -> JSONDecoder { let decoder = JSONDecoder(); decoder.dateDecodingStrategy = .iso8601; return decoder }

/** One encrypted atomic snapshot per capture/ack, never one plaintext file per clipboard MIME. */
public final class EncryptedClipboardOutbox {
    public private(set) var state: ClipboardOutboxState
    private let file: URL
    private static let maximumEncryptedBytes = 70 * 1024 * 1024
    private var stagingFile: URL { file.deletingPathExtension().appendingPathExtension("snapshot.sealed") }
    public var hasStagedSnapshot: Bool { manager.fileExists(atPath: stagingFile.path) }
    private let key: SymmetricKey
    private let manager: FileManager
    public init(directory: URL, identity: String, keyData: Data, manager: FileManager = .default) throws {
        guard keyData.count == 32 else { throw ClipboardHelperError.storage("加密密钥长度不正确") }
        self.manager = manager; key = SymmetricKey(data: keyData)
        file = directory.appendingPathComponent(identity + ".sealed")
        try manager.createDirectory(at: directory, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        state = ClipboardOutboxState(identity: identity)
        if manager.fileExists(atPath: file.path) {
            do {
                let size = (try manager.attributesOfItem(atPath: file.path)[.size] as? NSNumber)?.intValue ?? 0
                guard size <= Self.maximumEncryptedBytes else { throw ClipboardHelperError.storage("队列文件超过安全读取上限") }
                let box = try AES.GCM.SealedBox(combined: Data(contentsOf: file))
                let bytes = try AES.GCM.open(box, using: key, authenticating: Data(identity.utf8))
                state = try helperDecoder().decode(ClipboardOutboxState.self, from: bytes)
                guard state.version == 1, state.identity == identity else { throw ClipboardHelperError.storage("队列版本或工作区身份不匹配") }
                try validateStoredState(state)
            } catch { throw ClipboardHelperError.storage("无法解密/校验现有队列，原文件已保留。\(error.localizedDescription)") }
        }
    }
    // Stable raw bytes are durable before a conversion or network operation can fail.
    public func stage(_ snapshot: NativeClipboardSnapshot, maxBytes: Int) throws {
        guard !hasStagedSnapshot else { throw ClipboardHelperError.storage("已有待恢复原始快照，请先恢复或明确删除") }
        let bytes = try helperEncoder().encode(snapshot)
        guard bytes.count <= maxBytes * 2 else { throw ClipboardHelperError.capacity }
        let encrypted = try AES.GCM.seal(bytes, using: key, authenticating: Data(state.identity.utf8)).combined!
        try writeDurably(encrypted, to: stagingFile)
    }
    public func stagedSnapshot() throws -> NativeClipboardSnapshot? {
        guard hasStagedSnapshot else { return nil }
        return try Self.readStagedSnapshot(from: stagingFile, identity: state.identity, key: key, manager: manager)
    }
    private static func readStagedSnapshot(from file: URL, identity: String, key: SymmetricKey, manager: FileManager) throws -> NativeClipboardSnapshot {
        let size = (try manager.attributesOfItem(atPath: file.path)[.size] as? NSNumber)?.intValue ?? 0
        guard size <= 32 * 1024 * 1024 else { throw ClipboardHelperError.storage("原始快照超过恢复上限，文件保留") }
        let encrypted = try Data(contentsOf: file)
        guard encrypted.count <= 32 * 1024 * 1024 else { throw ClipboardHelperError.storage("原始快照超过恢复上限，文件保留") }
        let bytes = try AES.GCM.open(AES.GCM.SealedBox(combined: encrypted), using: key, authenticating: Data(identity.utf8))
        return try helperDecoder().decode(NativeClipboardSnapshot.self, from: bytes)
    }
    public static func exportStagedSnapshot(from file: URL, identity: String, keyData: Data, to destination: URL) throws {
        // A damaged primary queue must not block recovery of the independently sealed raw snapshot.
        guard keyData.count == 32 else { throw ClipboardHelperError.storage("加密密钥长度不正确") }
        let queueFile = file.deletingLastPathComponent().appendingPathComponent(identity + ".sealed")
        try validateExportDestination(destination, protectedFiles: [file, queueFile])
        let snapshot = try readStagedSnapshot(from: file, identity: identity, key: SymmetricKey(data: keyData), manager: .default)
        try helperEncoder().encode(snapshot).write(to: destination, options: .atomic)
        try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: destination.path)
    }
    public func discardStagedSnapshot() throws { if hasStagedSnapshot { try manager.removeItem(at: stagingFile) } }
    public func finishStagedSnapshot(_ record: HelperCapture, snapshot: NativeClipboardSnapshot, connection: HelperConnection, preferences: HelperPreferences) throws {
        if state.lastCommittedStagingEventId != snapshot.eventId && !state.records.contains(where: { $0.eventId == snapshot.eventId }) { try enqueue(record, connection: connection, preferences: preferences, eventId: snapshot.eventId, committedStaging: true) }
        try discardStagedSnapshot()
    }
    public func exportStagedSnapshot(to url: URL) throws {
        try Self.validateExportDestination(url, protectedFiles: [file, stagingFile])
        guard let snapshot = try stagedSnapshot() else { throw ClipboardHelperError.rejected("没有待恢复快照") }
        try helperEncoder().encode(snapshot).write(to: url, options: .atomic)
        try manager.setAttributes([.posixPermissions: 0o600], ofItemAtPath: url.path)
    }
    public func enqueue(_ record: HelperCapture, connection: HelperConnection, preferences: HelperPreferences, eventId: String = UUID().uuidString.lowercased(), committedStaging: Bool = false) throws {
        guard connection.storageIdentity == state.identity else { throw ClipboardHelperError.storage("队列工作区不匹配") }
        let capture = try QueuedClipboardCapture(record: record, deviceId: connection.deviceId, eventId: eventId)
        guard !state.records.contains(where: { $0.eventId == capture.eventId }) else { throw ClipboardHelperError.storage("同一事件已在队列中，未覆盖或重复写入原文") }
        guard capture.byteCount <= preferences.maxRecordBytes else { throw ClipboardHelperError.rejected("这条内容超过本机单条容量，原队列未改动。请调整上限或明确选择其他类型。") }
        guard state.records.count < preferences.maxRecords, state.records.reduce(0, { $0 + $1.byteCount }) + capture.byteCount <= preferences.maxBytes else { throw ClipboardHelperError.capacity }
        var next = state; next.records.append(capture)
        if committedStaging { next.lastCommittedStagingEventId = capture.eventId }
        try commit(next)
    }
    public func prepareBatch(connection: HelperConnection, maxRecords: Int, maxBytes: Int) throws -> ClipboardUploadBatch? {
        guard state.identity == connection.storageIdentity else { throw ClipboardHelperError.storage("不能把旧队列上传到其他工作区") }
        if let batch = state.batch { return batch }
        guard !state.records.isEmpty else { return nil }
        var batch = ClipboardUploadBatch(deviceId: connection.deviceId, scope: connection.workspaceScope, batchId: UUID().uuidString.lowercased(), captures: [])
        for record in state.records.prefix(max(1, maxRecords)) {
            let candidate = ClipboardUploadCapture(eventId: record.eventId, captureHash: record.captureHash, recordJsonBase64: record.recordJsonBase64)
            batch.captures.append(candidate)
            if try helperEncoder().encode(batch).count > maxBytes {
                batch.captures.removeLast(); break
            }
        }
        guard !batch.captures.isEmpty else { throw ClipboardHelperError.rejected("队列首条超过服务器批次上限，请导出或明确删除该条，其他记录仍保留。") }
        var next = state; next.batch = batch; try commit(next); return batch
    }
    public func acknowledge(_ ack: ClipboardUploadAcknowledgement) throws {
        guard let batch = state.batch else { throw ClipboardHelperError.protocolMismatch("没有对应的本机批次") }
        guard ack.protocolVersion == 1, ack.scope == batch.scope, ack.deviceId == batch.deviceId, ack.batchId == batch.batchId,
              ack.outcomes.count == batch.captures.count else { throw ClipboardHelperError.protocolMismatch("批次、设备、工作区或条数不一致") }
        let expected = Dictionary(uniqueKeysWithValues: batch.captures.map { ($0.eventId, $0.captureHash) })
        var confirmed = Set<String>()
        for outcome in ack.outcomes {
            guard expected[outcome.eventId] == outcome.captureHash, confirmed.insert(outcome.eventId).inserted,
                  ["accepted", "duplicate", "consumed"].contains(outcome.status), outcome.recordId == "native:\(batch.deviceId):\(outcome.eventId)"
            else { throw ClipboardHelperError.protocolMismatch("记录编号、原文摘要或终止状态不一致") }
        }
        var next = state; next.records.removeAll { confirmed.contains($0.eventId) }; next.batch = nil
        next.attempts = 0; next.retryAfter = nil; next.lastError = nil; next.lastSuccess = Date(); try commit(next)
    }
    public func markFailure(_ message: String, retryable: Bool, retryAfter: TimeInterval? = nil) throws {
        var next = state; next.attempts = min(next.attempts + 1, 20); next.lastError = message
        let seconds = retryAfter ?? min(300, pow(2, Double(next.attempts)))
        next.retryAfter = retryable ? Date().addingTimeInterval(max(1, min(3600, seconds))) : nil
        try commit(next)
    }
    public func retryNow() throws { var next = state; next.retryAfter = nil; next.lastError = nil; try commit(next) }
    public func delete(eventId: String) throws {
        // A deliberately dropped record invalidates the old batch; remaining event IDs never change.
        var next = state; next.records.removeAll { $0.eventId == eventId }; next.batch = nil; next.lastError = nil; next.retryAfter = nil; try commit(next)
    }
    public func exportEncrypted(to url: URL) throws {
        try Self.validateExportDestination(url, protectedFiles: [file, stagingFile])
        if !manager.fileExists(atPath: file.path) { try commit(state) }
        try Data(contentsOf: file).write(to: url, options: .atomic)
    }
    public func exportJSON(to url: URL) throws { try Self.validateExportDestination(url, protectedFiles: [file, stagingFile]); try helperEncoder().encode(state).write(to: url, options: .atomic); try manager.setAttributes([.posixPermissions: 0o600], ofItemAtPath: url.path) }
    public static func validateExportDestination(_ url: URL, protectedFiles: [URL] = [], storageDirectories: [URL] = []) throws {
        let destination = url.standardizedFileURL.resolvingSymlinksInPath()
        let base = destination.deletingPathExtension().lastPathComponent.lowercased()
        let identity = base.hasSuffix(".snapshot") ? String(base.dropLast(".snapshot".count)) : base
        let storedName = destination.pathExtension.lowercased() == "sealed" && identity.count == 64 && identity.allSatisfy({ $0.isHexDigit && $0.isASCII })
        // Old workspaces share this directory. Protect their namespace as well as active paths;
        // ordinary backup filenames remain valid, and file IDs cover case-insensitive aliases.
        let directories = storageDirectories + protectedFiles.map { $0.deletingLastPathComponent() }
        guard !protectedFiles.contains(where: { sameFile($0, destination) }),
              !storedName || !directories.contains(where: { sameFile($0, destination.deletingLastPathComponent()) })
        else { throw ClipboardHelperError.storage("导出不能覆盖本机队列或原始快照") }
    }
    private static func sameFile(_ first: URL, _ second: URL) -> Bool {
        if first.standardizedFileURL.resolvingSymlinksInPath() == second.standardizedFileURL.resolvingSymlinksInPath() { return true }
        guard let firstID = try? first.resourceValues(forKeys: [.fileResourceIdentifierKey]).fileResourceIdentifier as? NSObject,
              let secondID = try? second.resourceValues(forKeys: [.fileResourceIdentifierKey]).fileResourceIdentifier as? NSObject else { return false }
        return firstID.isEqual(secondID)
    }
    public func importEncrypted(from url: URL, maxRecords: Int, maxBytes: Int) throws {
        let sourceSize = (try manager.attributesOfItem(atPath: url.path)[.size] as? NSNumber)?.intValue ?? 0
        // A retry batch duplicates Base64 records in the snapshot; quota applies to decoded
        // captures below, while this bound only limits encrypted file allocation.
        guard sourceSize <= Self.maximumEncryptedBytes else { throw ClipboardHelperError.capacity }
        let box = try AES.GCM.SealedBox(combined: Data(contentsOf: url))
        let restored = try helperDecoder().decode(ClipboardOutboxState.self, from: AES.GCM.open(box, using: key, authenticating: Data(state.identity.utf8)))
        guard restored.identity == state.identity, restored.version == 1 else { throw ClipboardHelperError.storage("备份属于另一个设备或工作区") }
        try validateStoredState(restored)
        var next = state
        let existing = Dictionary(uniqueKeysWithValues: next.records.map { ($0.eventId, $0) })
        for record in restored.records {
            if let current = existing[record.eventId] {
                guard current.captureHash == record.captureHash && current.recordJsonBase64 == record.recordJsonBase64 else { throw ClipboardHelperError.storage("备份与当前队列存在同事件不同原文，请分别导出检查；当前队列未改动") }
            } else { next.records.append(record) }
        }
        guard next.records.count <= maxRecords, next.records.reduce(0, { $0 + $1.byteCount }) <= maxBytes else { throw ClipboardHelperError.capacity }
        try commit(next)
    }
    private func commit(_ next: ClipboardOutboxState) throws {
        let encrypted = try AES.GCM.seal(helperEncoder().encode(next), using: key, authenticating: Data(next.identity.utf8)).combined!
        guard encrypted.count <= Self.maximumEncryptedBytes else { throw ClipboardHelperError.capacity }
        try writeDurably(encrypted, to: file)
        state = next
    }
    private func writeDurably(_ encrypted: Data, to destination: URL) throws {
        try encrypted.write(to: destination, options: .atomic)
        try manager.setAttributes([.posixPermissions: 0o600], ofItemAtPath: destination.path)
        // Flush the renamed snapshot and directory before considering a capture/ACK durable.
        for path in [destination.path, destination.deletingLastPathComponent().path] {
            let descriptor = Darwin.open(path, O_RDONLY)
            guard descriptor >= 0 else { throw ClipboardHelperError.storage("无法打开队列进行持久化") }
            defer { Darwin.close(descriptor) }
            guard fsync(descriptor) == 0 else { throw ClipboardHelperError.storage("队列持久化失败") }
        }
    }
    private func validateStoredState(_ value: ClipboardOutboxState) throws {
        var ids = Set<String>()
        for record in value.records {
            guard ids.insert(record.eventId).inserted, let bytes = Data(base64Encoded: record.recordJsonBase64), helperHash(bytes) == record.captureHash,
                  let capture = try? helperDecoder().decode(HelperCapture.self, from: bytes), capture.id.hasSuffix(":" + record.eventId)
            else { throw ClipboardHelperError.storage("队列记录摘要或编号不正确") }
        }
        if let batch = value.batch {
            let expected = Dictionary(uniqueKeysWithValues: value.records.map { ($0.eventId, $0.captureHash) })
            guard Set(batch.captures.map(\.eventId)).count == batch.captures.count,
                  batch.captures.allSatisfy({ expected[$0.eventId] == $0.captureHash && helperHash(Data(base64Encoded: $0.recordJsonBase64) ?? Data()) == $0.captureHash })
            else { throw ClipboardHelperError.storage("待重试批次和记录不一致") }
        }
    }
}