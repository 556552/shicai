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
        guard manifest.version.count <= 80, manifest.version.range(of: "^[0-9]+\\.[0-9]+\\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?$", options: .regularExpression) != nil, manifest.sha256.count == 64, manifest.sha256.allSatisfy({ $0.isHexDigit && $0.isASCII }) else { throw ClipboardHelperError.rejected("更新版本或摘要无效") }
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