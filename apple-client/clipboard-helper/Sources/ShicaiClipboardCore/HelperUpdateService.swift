import CryptoKit
import Foundation

public struct HelperUpdateManifest: Codable {
    public var version: String
    public var downloadURL: String
    public var sha256: String
    public var notes: String?
    public init(version: String, downloadURL: String, sha256: String, notes: String? = nil) { self.version = version; self.downloadURL = downloadURL; self.sha256 = sha256; self.notes = notes }
}

// URLSession delegate callbacks are serialized. Both declared and streamed sizes are bounded
// before a chunk is written, including responses without Content-Length.
final class BoundedUpdateTransfer: NSObject, URLSessionDataDelegate {
    private let maximumBytes: Int
    private let temporary: URL
    private let handle: FileHandle
    private var received = 0
    private var failure: Error?
    private var completion: CheckedContinuation<URL, Error>?
    private var session: URLSession?
    private init(maximumBytes: Int) throws {
        self.maximumBytes = maximumBytes
        temporary = FileManager.default.temporaryDirectory.appendingPathComponent("shicai-update-" + UUID().uuidString)
        guard FileManager.default.createFile(atPath: temporary.path, contents: nil, attributes: [.posixPermissions: 0o600]) else { throw ClipboardHelperError.storage("无法创建更新暂存文件") }
        handle = try FileHandle(forWritingTo: temporary)
    }
    static func fetch(_ url: URL, maximumBytes: Int, configuration: URLSessionConfiguration? = nil) async throws -> URL {
        let receiver = try BoundedUpdateTransfer(maximumBytes: maximumBytes)
        return try await withCheckedThrowingContinuation { continuation in
            receiver.completion = continuation
            let config = configuration ?? .ephemeral; config.timeoutIntervalForRequest = 30; config.timeoutIntervalForResource = 180
            config.httpCookieStorage = nil; config.urlCache = nil
            let queue = OperationQueue(); queue.maxConcurrentOperationCount = 1
            let session = URLSession(configuration: config, delegate: receiver, delegateQueue: queue)
            receiver.session = session; session.dataTask(with: url).resume()
        }
    }
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        guard (response as? HTTPURLResponse)?.statusCode == 200, response.expectedContentLength <= maximumBytes else {
            failure = ClipboardHelperError.rejected("更新响应异常或超过容量上限")
            completionHandler(.cancel); return
        }
        completionHandler(.allow)
    }
    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard failure == nil else { return }
        guard data.count <= maximumBytes - received else { failure = ClipboardHelperError.rejected("更新响应流超过容量上限"); dataTask.cancel(); return }
        do { try handle.write(contentsOf: data); received += data.count }
        catch { failure = error; dataTask.cancel() }
    }
    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        try? handle.close()
        let resultError = failure ?? error ?? (received == 0 ? ClipboardHelperError.rejected("更新响应为空") : nil)
        if let resultError { try? FileManager.default.removeItem(at: temporary); completion?.resume(throwing: resultError) }
        else { completion?.resume(returning: temporary) }
        completion = nil; session.finishTasksAndInvalidate(); self.session = nil
    }
}

public enum HelperUpdateService {
    public static func isNewerVersion(_ candidate: String, than current: String) -> Bool {
        guard let candidate = HelperSemanticVersion(candidate), let current = HelperSemanticVersion(current) else { return false }
        return candidate.compare(to: current) == .orderedDescending
    }
    private static func secureURL(_ raw: String) throws -> URL {
        let url = try normalizedHelperServer(raw)
        guard url.scheme == "https" else { throw ClipboardHelperError.rejected("更新地址必须使用 HTTPS") }
        return url
    }
    public static func check(_ raw: String) async throws -> HelperUpdateManifest {
        guard !raw.isEmpty else { throw ClipboardHelperError.rejected("请先配置维护者提供的 HTTPS 更新清单地址") }
        let file = try await BoundedUpdateTransfer.fetch(secureURL(raw), maximumBytes: 32 * 1024)
        defer { try? FileManager.default.removeItem(at: file) }
        let manifest = try helperDecoder().decode(HelperUpdateManifest.self, from: Data(contentsOf: file))
        _ = try secureURL(manifest.downloadURL)
        guard manifest.version.count <= 80, HelperSemanticVersion(manifest.version) != nil, manifest.sha256.count == 64, manifest.sha256.allSatisfy({ $0.isHexDigit && $0.isASCII }) else { throw ClipboardHelperError.rejected("更新版本或摘要无效") }
        return manifest
    }
    public static func download(_ manifest: HelperUpdateManifest, to destination: URL) async throws {
        let temporary = try await BoundedUpdateTransfer.fetch(secureURL(manifest.downloadURL), maximumBytes: 128 * 1024 * 1024)
        defer { try? FileManager.default.removeItem(at: temporary) }
        let handle = try FileHandle(forReadingFrom: temporary); defer { try? handle.close() }
        var digest = SHA256()
        while let chunk = try handle.read(upToCount: 1024 * 1024), !chunk.isEmpty { digest.update(data: chunk) }
        guard digest.finalize().map({ String(format: "%02x", $0) }).joined() == manifest.sha256.lowercased() else { throw ClipboardHelperError.rejected("更新摘要校验失败，未保存该文件") }
        if FileManager.default.fileExists(atPath: destination.path) { _ = try FileManager.default.replaceItemAt(destination, withItemAt: temporary) }
        else { try FileManager.default.moveItem(at: temporary, to: destination) }
    }
}

/** Numeric identifiers use their decimal strings, avoiding overflow from an untrusted manifest. */
private struct HelperSemanticVersion {
    private let core: [Substring]
    private let prerelease: [Substring]?
    init?(_ value: String) {
        guard !value.isEmpty, value.count <= 80 else { return nil }
        let build = value.split(separator: "+", omittingEmptySubsequences: false)
        guard build.count <= 2, build.count == 1 || Self.validIdentifiers(build[1], prerelease: false) else { return nil }
        let release = build[0].split(separator: "-", maxSplits: 1, omittingEmptySubsequences: false)
        let numbers = release[0].split(separator: ".", omittingEmptySubsequences: false)
        guard numbers.count == 3, numbers.allSatisfy({ Self.isNumber($0) && ($0.count == 1 || $0.first != "0") }), release.count == 1 || Self.validIdentifiers(release[1], prerelease: true) else { return nil }
        core = numbers; prerelease = release.count == 2 ? release[1].split(separator: ".") : nil
    }
    private static func isNumber(_ value: Substring) -> Bool { !value.isEmpty && value.utf8.allSatisfy { (48...57).contains($0) } }
    private static func validIdentifiers(_ value: Substring, prerelease: Bool) -> Bool {
        value.split(separator: ".", omittingEmptySubsequences: false).allSatisfy { identifier in
            !identifier.isEmpty && identifier.utf8.allSatisfy { (48...57).contains($0) || (65...90).contains($0) || (97...122).contains($0) || $0 == 45 }
                && (!prerelease || !Self.isNumber(identifier) || identifier.count == 1 || identifier.first != "0")
        }
    }
    private static func numericCompare(_ left: Substring, _ right: Substring) -> ComparisonResult {
        if left.count != right.count { return left.count < right.count ? .orderedAscending : .orderedDescending }
        return left == right ? .orderedSame : left < right ? .orderedAscending : .orderedDescending
    }
    func compare(to other: Self) -> ComparisonResult {
        for (left, right) in zip(core, other.core) {
            let result = Self.numericCompare(left, right)
            if result != .orderedSame { return result }
        }
        guard let left = prerelease else { return other.prerelease == nil ? .orderedSame : .orderedDescending }
        guard let right = other.prerelease else { return .orderedAscending }
        for (a, b) in zip(left, right) where a != b {
            let aNumeric = Self.isNumber(a), bNumeric = Self.isNumber(b)
            if aNumeric && bNumeric { return Self.numericCompare(a, b) }
            if aNumeric != bNumeric { return aNumeric ? .orderedAscending : .orderedDescending }
            return a < b ? .orderedAscending : .orderedDescending
        }
        return left.count == right.count ? .orderedSame : left.count < right.count ? .orderedAscending : .orderedDescending
    }
}