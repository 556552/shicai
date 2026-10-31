import CryptoKit
import Foundation

enum FeedbackArchiveProtection {
    private struct EncryptedEnvelope: Codable {
        let ciphertext: String
        let format: String
        let iterations: Int
        let iv: String
        let kdf: String
        let salt: String
    }

    // Keep this envelope identical to the Web client so a protected archive can move between devices.
    private static let format = "shicai-feedback-encrypted-v1"
    private static let iterations = 210_000

    static func encode(_ archive: JSONValue, password: String?, budget: FeedbackArchiveBudget = .standard) throws -> Data {
        guard var source = archive.objectValue else { throw BackendClientError.invalidResponse }
        let eventCount = source["events"]?.arrayValue?.count ?? 0
        try budget.check(bytes: 0, events: eventCount)
        let canonical = canonicalCore(source)
        source["integrity"] = .object([
            "algorithm": .string("SHA-256"),
            "checksum": .string(checksum(try encoded(canonical))),
        ])
        let plaintext = try encoded(JSONValue.object(source), pretty: true)
        try budget.check(bytes: plaintext.count, events: eventCount)
        guard let password, !password.isEmpty else { return plaintext }
        guard password.utf8.count >= 8 else { throw ArchiveProtectionError.shortPassword }
        var generator = SystemRandomNumberGenerator()
        let salt = Data((0..<16).map { _ in UInt8.random(in: .min ... .max, using: &generator) })
        let key = derivedKey(password: password, salt: salt)
        let nonce = AES.GCM.Nonce()
        let box = try AES.GCM.seal(plaintext, using: key, nonce: nonce)
        var ciphertext = Data(box.ciphertext)
        ciphertext.append(contentsOf: box.tag)
        let encrypted = try encoded(EncryptedEnvelope(
            ciphertext: ciphertext.base64EncodedString(),
            format: format,
            iterations: iterations,
            iv: Data(nonce).base64EncodedString(),
            kdf: "PBKDF2-SHA-256",
            salt: salt.base64EncodedString()
        ), pretty: true)
        try budget.check(bytes: encrypted.count, events: eventCount)
        return encrypted
    }

    static func decode(_ data: Data, password: String?, budget: FeedbackArchiveBudget = .standard) throws -> JSONValue {
        try budget.check(bytes: data.count, events: 0)
        let plaintext: Data
        if let envelope = try? JSONDecoder().decode(EncryptedEnvelope.self, from: data),
           envelope.format == format {
            guard let password, !password.isEmpty else { throw ArchiveProtectionError.passwordRequired }
            guard let salt = Data(base64Encoded: envelope.salt),
                  let iv = Data(base64Encoded: envelope.iv),
                  let payload = Data(base64Encoded: envelope.ciphertext),
                  payload.count > 16,
                  envelope.iterations == iterations,
                  envelope.kdf == "PBKDF2-SHA-256" else {
                throw ArchiveProtectionError.invalidArchive
            }
            do {
                let tagStart = payload.index(payload.endIndex, offsetBy: -16)
                let nonce = try AES.GCM.Nonce(data: iv)
                plaintext = try AES.GCM.open(
                    AES.GCM.SealedBox(
                        nonce: nonce,
                        ciphertext: payload[..<tagStart],
                        tag: payload[tagStart...]
                    ),
                    using: derivedKey(password: password, salt: salt)
                )
            } catch {
                throw ArchiveProtectionError.authenticationFailed
            }
        } else {
            plaintext = data
        }
        let archive = try JSONDecoder().decode(JSONValue.self, from: plaintext)
        guard let source = archive.objectValue else { throw ArchiveProtectionError.invalidArchive }
        try budget.check(bytes: plaintext.count, events: source["events"]?.arrayValue?.count ?? 0)
        if let integrity = source["integrity"]?.objectValue {
            let expected = integrity["checksum"]?.stringValue
            let actual = checksum(try encoded(canonicalCore(source)))
            guard integrity["algorithm"]?.stringValue == "SHA-256", expected == actual else {
                throw ArchiveProtectionError.integrityFailed
            }
        }
        return archive
    }

    private static func canonicalCore(_ source: [String: JSONValue]) -> JSONValue {
        .object([
            "events": source["events"] ?? .array([]),
            "settings": source["settings"] ?? .null,
            "version": source["version"] ?? .number(1),
        ])
    }

    private static func encoded<Value: Encodable>(_ value: Value, pretty: Bool = false) throws -> Data {
        let encoder = JSONEncoder()
        encoder.outputFormatting = pretty
            ? [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
            : [.sortedKeys, .withoutEscapingSlashes]
        return try encoder.encode(value)
    }

    private static func checksum(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    private static func derivedKey(password: String, salt: Data) -> SymmetricKey {
        let key = SymmetricKey(data: Data(password.utf8))
        var firstInput = salt
        var blockIndex = UInt32(1).bigEndian
        withUnsafeBytes(of: &blockIndex) { firstInput.append(contentsOf: $0) }
        var previous = Data(HMAC<SHA256>.authenticationCode(for: firstInput, using: key))
        var derived = [UInt8](previous)
        for _ in 1..<iterations {
            previous = Data(HMAC<SHA256>.authenticationCode(for: previous, using: key))
            for index in derived.indices { derived[index] ^= previous[index] }
        }
        return SymmetricKey(data: Data(derived))
    }
}

enum ArchiveProtectionError: LocalizedError {
    case authenticationFailed
    case integrityFailed
    case invalidArchive
    case passwordRequired
    case shortPassword
    case budgetExceeded(maximumBytes: Int, maximumEvents: Int)

    var errorDescription: String? {
        switch self {
        case .authenticationFailed: return "归档密码不正确，或加密文件已损坏"
        case .integrityFailed: return "反馈归档完整性校验失败"
        case .invalidArchive: return "反馈归档格式不正确"
        case .passwordRequired: return "这个反馈归档已加密，请输入归档密码"
        case .shortPassword: return "归档密码至少需要 8 个 UTF-8 字节"
        case .budgetExceeded(let bytes, let events): return "反馈归档超过预算（\(bytes / 1_024 / 1_024) MiB / \(events) 条事件），请调整归档预算后重试"
        }
    }
}
