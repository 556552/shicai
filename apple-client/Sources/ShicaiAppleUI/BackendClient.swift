import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

public struct BackendEndpoint: Equatable, Sendable {
    public let baseURL: URL
    public let accessToken: String?

    public init(baseURL: URL, accessToken: String? = nil) {
        self.baseURL = baseURL
        self.accessToken = accessToken
    }
}

public enum BackendClientError: LocalizedError {
    case unconfigured
    case invalidResponse
    case untrustedResourceURL
    case resourceTooLarge(maximumBytes: Int)
    case rejected(status: Int, message: String, requestID: String)

    public var errorDescription: String? {
        switch self {
        case .unconfigured: return "尚未配置数据服务"
        case .invalidResponse: return "数据服务返回了无法识别的响应"
        case .untrustedResourceURL: return "资源地址不属于当前数据服务"
        case .resourceTooLarge(let maximumBytes): return "资源超过下载预算（\(maximumBytes / 1_024 / 1_024) MiB）"
        case .rejected(_, let message, let requestID):
            return requestID.isEmpty ? message : "\(message)（请求 ID：\(requestID)）"
        }
    }
}

private actor ResourceRequestGate {
    private let limit: Int
    private var activeCount = 0
    private var waiters: [(id: UUID, continuation: CheckedContinuation<Void, Error>)] = []

    init(limit: Int) {
        self.limit = max(1, limit)
    }

    func acquire() async throws {
        try Task.checkCancellation()
        if activeCount < limit {
            activeCount += 1
            return
        }
        let id = UUID()
        try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                waiters.append((id, continuation))
            }
        } onCancel: {
            Task { await self.cancelWaiter(id) }
        }
    }

    private func cancelWaiter(_ id: UUID) {
        guard let index = waiters.firstIndex(where: { $0.id == id }) else { return }
        // 中文注释：取消排队请求无需等待在途下载，且不释放仍由其他请求持有的名额。
        waiters.remove(at: index).continuation.resume(throwing: CancellationError())
    }

    func release() {
        if waiters.isEmpty {
            activeCount = max(0, activeCount - 1)
        } else {
            // 中文注释：直接把当前名额交给队首等待者，保持稳定上限与先进先出顺序。
            waiters.removeFirst().continuation.resume()
        }
    }
}

public actor BackendClient {
    private var endpoint: BackendEndpoint?
    private var accessPassword = ""
    private var configurationRevision: UInt64 = 0
    private var authenticationTask: (revision: UInt64, task: Task<Void, Error>)?
    private let session: URLSession
    private let resourceRequestGate: ResourceRequestGate
    private let maximumResourceBytes: Int
    private let maximumBackupArchiveBytes: Int
    private let backupTemporaryDirectory: URL
    private var backupDownloadTasks: [UUID: URLSessionTask] = [:]
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()

    public init(
        endpoint: BackendEndpoint? = nil,
        session: URLSession = .shared,
        maximumConcurrentResourceRequests: Int = 4,
        maximumResourceBytes: Int = 32 * 1_024 * 1_024,
        maximumBackupArchiveBytes: Int = 160 * 1_024 * 1_024,
        backupTemporaryDirectory: URL = FileManager.default.temporaryDirectory
    ) {
        self.endpoint = endpoint
        self.session = session
        resourceRequestGate = ResourceRequestGate(limit: maximumConcurrentResourceRequests)
        self.maximumResourceBytes = max(1, maximumResourceBytes)
        self.maximumBackupArchiveBytes = max(1, maximumBackupArchiveBytes)
        self.backupTemporaryDirectory = backupTemporaryDirectory
    }

    public func configure(_ endpoint: BackendEndpoint) {
        configurationRevision &+= 1
        backupDownloadTasks.values.forEach { $0.cancel() }
        if self.endpoint?.baseURL != endpoint.baseURL { accessPassword = "" }
        self.endpoint = endpoint
    }

    public func configuredBaseURL() -> URL? {
        endpoint?.baseURL
    }

    public func authenticate(password: String, expectedBaseURL: URL? = nil) async throws {
        guard let endpoint else { throw BackendClientError.unconfigured }
        // 跨 actor 排队的认证只能使用调用方选定的服务，发送密码前先校验。
        try Task.checkCancellation()
        guard expectedBaseURL == nil || expectedBaseURL == endpoint.baseURL else { throw CancellationError() }
        let revision = configurationRevision
        let value = try await request(.verify_access, payload: .object(["password": .string(password)]), endpoint: endpoint)
        guard let token = value["token"]?.stringValue, !token.isEmpty else {
            throw BackendClientError.invalidResponse
        }
        // Actor methods are reentrant across URLSession awaits; an older login must not restore a replaced endpoint.
        guard configurationRevision == revision, self.endpoint?.baseURL == endpoint.baseURL else {
            throw CancellationError()
        }
        accessPassword = password
        self.endpoint = BackendEndpoint(baseURL: endpoint.baseURL, accessToken: token)
    }

    public func call(_ command: BackendCommand, payload: JSONValue = .emptyObject) async throws -> JSONValue {
        try await withAuthenticationRefresh { endpoint in
            try await self.call(command, payload: payload, endpoint: endpoint)
        }
    }

    private func call(_ command: BackendCommand, payload: JSONValue, endpoint: BackendEndpoint) async throws -> JSONValue {
        let attempts = command.isRetryable ? 3 : 1
        var latestError: Error?
        for attempt in 1...attempts {
            do {
                return try await request(command, payload: payload, endpoint: endpoint)
            } catch {
                try Task.checkCancellation()
                if let clientError = error as? BackendClientError,
                   !Self.isTransient(clientError) {
                    throw clientError
                }
                if error is CancellationError || (error as? URLError)?.code == .cancelled { throw error }
                latestError = error
                if attempt < attempts {
                    try await Task.sleep(nanoseconds: UInt64(attempt) * 350_000_000)
                }
            }
        }
        throw latestError ?? BackendClientError.invalidResponse
    }

    private static func isTransient(_ error: BackendClientError) -> Bool {
        guard case .rejected(let status, _, _) = error else { return false }
        // 中文注释：认证由外层单独刷新；参数、权限与冲突错误重复发送同一请求不会恢复。
        return [408, 429, 500, 502, 503, 504].contains(status)
    }

    public func health() async throws {
        guard let endpoint else { throw BackendClientError.unconfigured }
        var request = URLRequest(url: endpoint.baseURL.appendingPathComponent("api/health"))
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.timeoutInterval = 3
        let (_, response) = try await session.data(for: request, delegate: SameOriginRedirectDelegate(endpoint.baseURL))
        guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
            throw BackendClientError.invalidResponse
        }
    }

    public func resourceData(path: String) async throws -> Data {
        try await resourceData(path: path, maximumBytes: maximumResourceBytes)
    }

    // 中文注释：ZIP 与图片使用独立可配置预算，备份不会被单张媒体的上限误拒绝。
    public func backupArchiveData() async throws -> Data {
        let archive = try await backupArchiveFile()
        defer { archive.remove() }
        return try Data(contentsOf: archive.url, options: .mappedIfSafe)
    }

    /// 中文注释：按网络分块写入磁盘，备份预算与媒体预算独立，切换服务会立即取消旧下载。
    public func backupArchiveFile(maximumBytes: Int? = nil) async throws -> TemporaryBackupArchive {
        let revision = configurationRevision
        try await resourceRequestGate.acquire()
        do {
            try Task.checkCancellation()
            guard configurationRevision == revision else { throw CancellationError() }
            let archive = try await withAuthenticationRefresh { endpoint in
                try await self.downloadBackupArchive(endpoint: endpoint, maximumBytes: maximumBytes)
            }
            do {
                try Task.checkCancellation()
                guard configurationRevision == revision else { throw CancellationError() }
            } catch {
                archive.remove()
                throw error
            }
            await resourceRequestGate.release()
            return archive
        } catch {
            await resourceRequestGate.release()
            throw error
        }
    }

    private func downloadBackupArchive(endpoint: BackendEndpoint, maximumBytes: Int?) async throws -> TemporaryBackupArchive {
        try Task.checkCancellation()
        let archive = try TemporaryBackupArchive(temporaryDirectory: backupTemporaryDirectory)
        do {
            var request = URLRequest(url: endpoint.baseURL.appendingPathComponent("api/download_backup_zip"))
            request.cachePolicy = .reloadIgnoringLocalCacheData
            request.timeoutInterval = 30
            if let token = endpoint.accessToken, !token.isEmpty {
                request.setValue(token, forHTTPHeaderField: "x-access-token")
            }
            let delegate = try BoundedBackupFileDelegate(endpoint.baseURL, archive: archive, maximumBytes: max(1, maximumBytes ?? maximumBackupArchiveBytes))
            let task = session.dataTask(with: request)
            task.delegate = delegate
            let id = UUID()
            backupDownloadTasks[id] = task
            defer { backupDownloadTasks[id] = nil }
            let (errorData, response) = try await withTaskCancellationHandler {
                try await withCheckedThrowingContinuation { continuation in
                    delegate.continuation = continuation
                    task.resume()
                }
            } onCancel: {
                task.cancel()
            }
            try Task.checkCancellation()
            guard let http = response as? HTTPURLResponse else { throw BackendClientError.invalidResponse }
            guard (200..<300).contains(http.statusCode) else {
                let decoded = try? decoder.decode(JSONValue.self, from: errorData)
                let message = decoded?["error"]?.stringValue ?? HTTPURLResponse.localizedString(forStatusCode: http.statusCode)
                let requestID = http.value(forHTTPHeaderField: "x-request-id") ?? decoded?["requestId"]?.stringValue ?? ""
                throw BackendClientError.rejected(status: http.statusCode, message: message, requestID: requestID)
            }
            return archive
        } catch {
            archive.remove()
            throw error
        }
    }

    private func resourceData(path: String, maximumBytes: Int) async throws -> Data {
        let revision = configurationRevision
        try await resourceRequestGate.acquire()
        do {
            try Task.checkCancellation()
            guard configurationRevision == revision else { throw CancellationError() }
            let data = try await withAuthenticationRefresh { endpoint in
                try await self.resourceData(path: path, endpoint: endpoint, maximumBytes: maximumBytes)
            }
            try Task.checkCancellation()
            guard configurationRevision == revision else { throw CancellationError() }
            await resourceRequestGate.release()
            return data
        } catch {
            await resourceRequestGate.release()
            throw error
        }
    }

    private func resourceData(path: String, endpoint: BackendEndpoint, maximumBytes: Int) async throws -> Data {
        let url: URL
        if let absolute = URL(string: path), absolute.scheme != nil {
            guard sameOrigin(absolute, endpoint.baseURL) else {
                throw BackendClientError.untrustedResourceURL
            }
            url = absolute
        } else {
            url = endpoint.baseURL.appendingPathComponent(path.trimmingCharacters(in: CharacterSet(charactersIn: "/")))
        }
        var request = URLRequest(url: url)
        request.timeoutInterval = 30
        if let token = endpoint.accessToken, !token.isEmpty {
            request.setValue(token, forHTTPHeaderField: "x-access-token")
        }
        // 中文注释：按网络分块累计并及时取消超限资源，避免完整原图下载后才检查大小。
        let delegate = BoundedResourceDataDelegate(endpoint.baseURL, maximumBytes: maximumBytes)
        let task = session.dataTask(with: request)
        task.delegate = delegate
        let (data, response) = try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                delegate.continuation = continuation
                task.resume()
            }
        } onCancel: {
            task.cancel()
        }
        guard let http = response as? HTTPURLResponse else { throw BackendClientError.invalidResponse }
        guard (200..<300).contains(http.statusCode) else {
            let decoded = try? decoder.decode(JSONValue.self, from: data)
            let message = decoded?["error"]?.stringValue ?? HTTPURLResponse.localizedString(forStatusCode: http.statusCode)
            let requestID = http.value(forHTTPHeaderField: "x-request-id") ?? decoded?["requestId"]?.stringValue ?? ""
            throw BackendClientError.rejected(status: http.statusCode, message: message, requestID: requestID)
        }
        return data
    }

    /// 原文件以 URLSession 文件流上传，不经图片转码或整文件 Data 缓存。
    public func uploadLibraryFile(_ file: URL, groupID: Int, parentFileID: Int? = nil, role: String? = nil, relativePath: String? = nil, directories: [String] = []) async throws -> JSONValue {
        let revision = configurationRevision
        let requestID = UUID().uuidString.lowercased()
        let result = try await withAuthenticationRefresh { endpoint in
            var components = URLComponents(url: endpoint.baseURL.appendingPathComponent("api/library-files/upload"), resolvingAgainstBaseURL: false)!
            components.queryItems = [URLQueryItem(name: "groupId", value: String(groupID)), URLQueryItem(name: "name", value: file.lastPathComponent), URLQueryItem(name: "requestId", value: requestID)]
            if let parentFileID { components.queryItems?.append(URLQueryItem(name: "parentFileId", value: String(parentFileID))) }
            if let role { components.queryItems?.append(URLQueryItem(name: "role", value: role)) }
            if let relativePath { components.queryItems?.append(URLQueryItem(name: "path", value: relativePath)) }
            guard let url = components.url else { throw BackendClientError.invalidResponse }
            var request = URLRequest(url: url)
            request.httpMethod = "POST"
            request.timeoutInterval = 600
            request.setValue("application/octet-stream", forHTTPHeaderField: "content-type")
            request.setValue(requestID, forHTTPHeaderField: "x-request-id")
            if let token = endpoint.accessToken { request.setValue(token, forHTTPHeaderField: "x-access-token") }
            let (data, response) = try await self.session.upload(for: request, fromFile: file, delegate: SameOriginRedirectDelegate(endpoint.baseURL))
            guard let http = response as? HTTPURLResponse else { throw BackendClientError.invalidResponse }
            let value = try? self.decoder.decode(JSONValue.self, from: data)
            guard (200..<300).contains(http.statusCode) else {
                throw BackendClientError.rejected(status: http.statusCode, message: value?["error"]?.stringValue ?? "文件上传失败", requestID: requestID)
            }
            return try self.decodeSuccessJSON(value)
        }
        guard configurationRevision == revision else { throw CancellationError() }
        if !directories.isEmpty, let id = parentFileID ?? result["file"]?["id"]?.intValue {
            // 目录清单走有界 JSON 命令，避免完整层级超过 HTTP 请求头上限或损坏中文。
            _ = try await call(.update_library_file_directories, payload: .object([
                "id": .number(Double(id)), "directories": .array(directories.map(JSONValue.string)),
            ]))
            guard configurationRevision == revision else { throw CancellationError() }
        }
        return result
    }

    /// 原件和预览使用独立预算、同源检查与逐块落盘；关闭查看器即可释放临时副本。
    public func downloadLibraryFile(path: String, fileName: String, maximumBytes: Int) async throws -> TemporaryBackupArchive {
        let revision = configurationRevision
        try await resourceRequestGate.acquire()
        do {
            try Task.checkCancellation()
            guard configurationRevision == revision else { throw CancellationError() }
            let archive = try await withAuthenticationRefresh { endpoint in
                guard let url = URL(string: path, relativeTo: endpoint.baseURL)?.absoluteURL,
                      sameOrigin(url, endpoint.baseURL), url.path.hasPrefix("/api/library-files/") else {
                    throw BackendClientError.untrustedResourceURL
                }
                let file = try TemporaryBackupArchive(temporaryDirectory: self.backupTemporaryDirectory, fileName: fileName)
                do {
                    var request = URLRequest(url: url)
                    request.timeoutInterval = 600
                    request.cachePolicy = .reloadIgnoringLocalCacheData
                    if let token = endpoint.accessToken { request.setValue(token, forHTTPHeaderField: "x-access-token") }
                    let delegate = try BoundedBackupFileDelegate(endpoint.baseURL, archive: file, maximumBytes: max(1, maximumBytes))
                    let task = self.session.dataTask(with: request)
                    task.delegate = delegate
                    let id = UUID()
                    self.backupDownloadTasks[id] = task
                    defer { self.backupDownloadTasks[id] = nil }
                    let (errorData, response) = try await withTaskCancellationHandler {
                        try await withCheckedThrowingContinuation { continuation in
                            delegate.continuation = continuation
                            task.resume()
                        }
                    } onCancel: { task.cancel() }
                    guard let http = response as? HTTPURLResponse else { throw BackendClientError.invalidResponse }
                    guard (200..<300).contains(http.statusCode) else {
                        let value = try? self.decoder.decode(JSONValue.self, from: errorData)
                        throw BackendClientError.rejected(status: http.statusCode, message: value?["error"]?.stringValue ?? "文件下载失败", requestID: http.value(forHTTPHeaderField: "x-request-id") ?? "")
                    }
                    return file
                } catch { file.remove(); throw error }
            }
            guard configurationRevision == revision, !Task.isCancelled else { archive.remove(); throw CancellationError() }
            await resourceRequestGate.release()
            return archive
        } catch { await resourceRequestGate.release(); throw error }
    }

    /// 文件阅读结构按需读取，使用与原件相同的同源、取消和逐块容量保护。
    public func libraryFileDocument(path: String, maximumBytes: Int) async throws -> JSONValue {
        let file = try await downloadLibraryFile(path: path, fileName: "reading.json", maximumBytes: maximumBytes)
        defer { file.remove() }
        try Task.checkCancellation()
        return try decoder.decode(JSONValue.self, from: Data(contentsOf: file.url))
    }

    public func restoreBackupArchive(_ data: Data) async throws -> JSONValue {
        try await withAuthenticationRefresh { endpoint in
            try await self.restoreBackupArchive(data, endpoint: endpoint)
        }
    }

    /// 大型文件备份直接从原 URL 上传，避免先把整个 ZIP 复制为 Data。
    public func restoreBackupArchiveFile(_ file: URL, maximumBytes: Int) async throws -> JSONValue {
        let size = try file.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
        guard size > 0, size <= maximumBytes else { throw BackendClientError.resourceTooLarge(maximumBytes: maximumBytes) }
        let requestID = UUID().uuidString.lowercased()
        return try await withAuthenticationRefresh { endpoint in
            var request = URLRequest(url: endpoint.baseURL.appendingPathComponent("api/restore_backup_zip"))
            request.httpMethod = "POST"; request.timeoutInterval = 600
            request.setValue("application/zip", forHTTPHeaderField: "content-type")
            request.setValue(requestID, forHTTPHeaderField: "x-request-id")
            if let token = endpoint.accessToken { request.setValue(token, forHTTPHeaderField: "x-access-token") }
            let (data, response) = try await self.session.upload(for: request, fromFile: file, delegate: SameOriginRedirectDelegate(endpoint.baseURL))
            guard let http = response as? HTTPURLResponse else { throw BackendClientError.invalidResponse }
            let value = try? self.decoder.decode(JSONValue.self, from: data)
            guard (200..<300).contains(http.statusCode) else {
                throw BackendClientError.rejected(status: http.statusCode, message: value?["error"]?.stringValue ?? "备份恢复失败", requestID: requestID)
            }
            return try self.decodeSuccessJSON(value)
        }
    }

    public func stageImportAsset(
        sessionID: Int,
        clientItemID: String,
        assetIndex: Int,
        fileName: String,
        mimeType: String,
        data: Data
    ) async throws -> JSONValue {
        try await withAuthenticationRefresh { endpoint in
            try await self.stageImportAsset(
                sessionID: sessionID,
                clientItemID: clientItemID,
                assetIndex: assetIndex,
                fileName: fileName,
                mimeType: mimeType,
                data: data,
                endpoint: endpoint
            )
        }
    }

    private func stageImportAsset(
        sessionID: Int,
        clientItemID: String,
        assetIndex: Int,
        fileName: String,
        mimeType: String,
        data: Data,
        endpoint: BackendEndpoint
    ) async throws -> JSONValue {
        let requestID = UUID().uuidString.lowercased()
        var request = URLRequest(url: endpoint.baseURL.appendingPathComponent("api/stage_import_item_asset_binary"))
        request.httpMethod = "POST"
        request.timeoutInterval = 90
        request.setValue("application/octet-stream", forHTTPHeaderField: "content-type")
        request.setValue(requestID, forHTTPHeaderField: "x-request-id")
        request.setValue("invalidation", forHTTPHeaderField: "x-response-mode")
        request.setValue(String(sessionID), forHTTPHeaderField: "x-import-session-id")
        request.setValue(percentEncodedHeader(clientItemID), forHTTPHeaderField: "x-import-client-item-id")
        request.setValue(String(assetIndex), forHTTPHeaderField: "x-import-asset-index")
        request.setValue(percentEncodedHeader(fileName), forHTTPHeaderField: "x-import-file-name")
        request.setValue(mimeType, forHTTPHeaderField: "x-import-mime-type")
        request.setValue(String(data.count), forHTTPHeaderField: "x-import-file-size")
        request.setValue("0", forHTTPHeaderField: "x-import-thumbnail-size")
        if let token = endpoint.accessToken, !token.isEmpty {
            request.setValue(token, forHTTPHeaderField: "x-access-token")
        }
        let (responseData, response) = try await session.upload(
            for: request,
            from: data,
            delegate: SameOriginRedirectDelegate(endpoint.baseURL)
        )
        guard let http = response as? HTTPURLResponse else { throw BackendClientError.invalidResponse }
        let decoded = try? decoder.decode(JSONValue.self, from: responseData)
        guard (200..<300).contains(http.statusCode) else {
            let message = decoded?["error"]?.stringValue ?? HTTPURLResponse.localizedString(forStatusCode: http.statusCode)
            let responseID = http.value(forHTTPHeaderField: "x-request-id") ?? decoded?["requestId"]?.stringValue ?? requestID
            throw BackendClientError.rejected(status: http.statusCode, message: message, requestID: responseID)
        }
        return try decodeSuccessJSON(decoded)
    }

    private func restoreBackupArchive(_ data: Data, endpoint: BackendEndpoint) async throws -> JSONValue {
        let requestID = UUID().uuidString.lowercased()
        var request = URLRequest(url: endpoint.baseURL.appendingPathComponent("api/restore_backup_zip"))
        request.httpMethod = "POST"
        request.timeoutInterval = 600
        request.setValue("application/zip", forHTTPHeaderField: "content-type")
        request.setValue(requestID, forHTTPHeaderField: "x-request-id")
        if let token = endpoint.accessToken, !token.isEmpty {
            request.setValue(token, forHTTPHeaderField: "x-access-token")
        }
        let responseData: Data
        let response: URLResponse
        do {
            (responseData, response) = try await session.upload(
                for: request,
                from: data,
                delegate: SameOriginRedirectDelegate(endpoint.baseURL)
            )
        } catch {
            let timedOut = (error as? URLError)?.code == .timedOut
            if timedOut {
                throw BackendClientError.rejected(
                    status: 0,
                    message: "等待备份恢复结果超时；恢复可能已经完成，请先刷新数据后再决定是否重试",
                    requestID: requestID
                )
            }
            throw error
        }
        guard let http = response as? HTTPURLResponse else { throw BackendClientError.invalidResponse }
        let decoded = try? decoder.decode(JSONValue.self, from: responseData)
        guard (200..<300).contains(http.statusCode) else {
            let message = decoded?["error"]?.stringValue ?? HTTPURLResponse.localizedString(forStatusCode: http.statusCode)
            let responseID = http.value(forHTTPHeaderField: "x-request-id") ?? decoded?["requestId"]?.stringValue ?? requestID
            throw BackendClientError.rejected(status: http.statusCode, message: message, requestID: responseID)
        }
        return try decodeSuccessJSON(decoded)
    }

    /// A 401 is rejected before command execution, so one credential refresh and replay cannot duplicate a mutation.
    private func withAuthenticationRefresh<Value>(
        _ operation: (BackendEndpoint) async throws -> Value
    ) async throws -> Value {
        guard let endpoint else { throw BackendClientError.unconfigured }
        let revision = configurationRevision
        do {
            let result = try await operation(endpoint)
            guard configurationRevision == revision else { throw CancellationError() }
            return result
        } catch {
            // 中文注释：切换配置后，旧请求不得借用新端点的凭据重放或提交结果。
            guard configurationRevision == revision else { throw CancellationError() }
            guard let clientError = error as? BackendClientError,
                  case .rejected(let status, _, _) = clientError,
                  status == 401 else { throw error }
            if let currentEndpoint = self.endpoint,
               currentEndpoint.baseURL == endpoint.baseURL,
               currentEndpoint.accessToken != endpoint.accessToken {
                let result = try await operation(currentEndpoint)
                guard configurationRevision == revision else { throw CancellationError() }
                return result
            }
            guard !accessPassword.isEmpty else { throw error }
            let password = accessPassword
            try await sharedAuthenticate(password: password, revision: revision)
            guard configurationRevision == revision,
                  let refreshedEndpoint = self.endpoint,
                  refreshedEndpoint.baseURL == endpoint.baseURL else { throw CancellationError() }
            let result = try await operation(refreshedEndpoint)
            guard configurationRevision == revision else { throw CancellationError() }
            return result
        }
    }

    /// 同一 configurationRevision 上的并发 401 共用一次刷新，避免每人各打一次 authenticate。
    private func sharedAuthenticate(password: String, revision: UInt64) async throws {
        if let current = authenticationTask, current.revision == revision {
            try await current.task.value
            return
        }
        let task = Task {
            // Task 启动前可能已切换配置，旧密码不得在新端点重新认证。
            guard self.configurationRevision == revision else { throw CancellationError() }
            try await self.authenticate(password: password)
        }
        authenticationTask = (revision, task)
        do {
            try await task.value
            if authenticationTask?.revision == revision { authenticationTask = nil }
        } catch {
            if authenticationTask?.revision == revision { authenticationTask = nil }
            throw error
        }
    }

    private func request(_ command: BackendCommand, payload: JSONValue, endpoint: BackendEndpoint) async throws -> JSONValue {
        let requestID = UUID().uuidString.lowercased()
        var request = URLRequest(url: endpoint.baseURL.appendingPathComponent("api/\(command.rawValue)"))
        request.httpMethod = "POST"
        request.timeoutInterval = 45
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        request.setValue(requestID, forHTTPHeaderField: "x-request-id")
        if command.usesInvalidationResponse {
            // 中文注释：写命令只接收失效响应，再按当前界面局部刷新，避免每次写入回传完整 AppData。
            request.setValue("invalidation", forHTTPHeaderField: "x-response-mode")
        }
        if let token = endpoint.accessToken, !token.isEmpty {
            request.setValue(token, forHTTPHeaderField: "x-access-token")
        }
        request.httpBody = try encoder.encode(payload)
        let (data, response) = try await session.data(for: request, delegate: SameOriginRedirectDelegate(endpoint.baseURL))
        guard let http = response as? HTTPURLResponse else { throw BackendClientError.invalidResponse }
        let decoded = try? decoder.decode(JSONValue.self, from: data)
        guard (200..<300).contains(http.statusCode) else {
            let message = decoded?["error"]?.stringValue ?? HTTPURLResponse.localizedString(forStatusCode: http.statusCode)
            let responseID = http.value(forHTTPHeaderField: "x-request-id") ?? decoded?["requestId"]?.stringValue ?? requestID
            throw BackendClientError.rejected(status: http.statusCode, message: message, requestID: responseID)
        }
        return try decodeSuccessJSON(decoded)
    }

    private func decodeSuccessJSON(_ decoded: JSONValue?) throws -> JSONValue {
        guard let decoded else { throw BackendClientError.invalidResponse }
        return decoded
    }
}

private func percentEncodedHeader(_ value: String) -> String {
    value.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? value
}

private func sameOrigin(_ candidate: URL, _ expected: URL) -> Bool {
    func effectivePort(_ url: URL) -> Int? {
        if let port = url.port { return port }
        if url.scheme?.lowercased() == "https" { return 443 }
        if url.scheme?.lowercased() == "http" { return 80 }
        return nil
    }
    return candidate.scheme?.lowercased() == expected.scheme?.lowercased()
        && candidate.host?.lowercased() == expected.host?.lowercased()
        && effectivePort(candidate) == effectivePort(expected)
        && candidate.user == nil
        && candidate.password == nil
}

private class SameOriginRedirectDelegate: NSObject, URLSessionTaskDelegate {
    private let origin: URL

    init(_ origin: URL) {
        self.origin = origin
    }

    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping (URLRequest?) -> Void
    ) {
        completionHandler(request.url.map { sameOrigin($0, origin) } == true ? request : nil)
    }
}

private final class BoundedResourceDataDelegate: SameOriginRedirectDelegate, URLSessionDataDelegate {
    var continuation: CheckedContinuation<(Data, URLResponse), Error>?
    private let maximumBytes: Int
    private var data = Data()
    private var response: URLResponse?
    private var budgetError: Error?

    init(_ origin: URL, maximumBytes: Int) {
        self.maximumBytes = maximumBytes
        super.init(origin)
    }

    func urlSession(
        _ session: URLSession,
        dataTask: URLSessionDataTask,
        didReceive response: URLResponse,
        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
    ) {
        self.response = response
        if response.expectedContentLength > Int64(maximumBytes) {
            budgetError = BackendClientError.resourceTooLarge(maximumBytes: maximumBytes)
            completionHandler(.cancel)
        } else {
            completionHandler(.allow)
        }
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive chunk: Data) {
        guard budgetError == nil else { return }
        guard chunk.count <= maximumBytes - data.count else {
            budgetError = BackendClientError.resourceTooLarge(maximumBytes: maximumBytes)
            dataTask.cancel()
            return
        }
        data.append(chunk)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        defer { continuation = nil }
        if let error = budgetError ?? error {
            continuation?.resume(throwing: error)
        } else if let response {
            continuation?.resume(returning: (data, response))
        } else {
            continuation?.resume(throwing: BackendClientError.invalidResponse)
        }
    }
}


private final class BoundedBackupFileDelegate: SameOriginRedirectDelegate, URLSessionDataDelegate {
    var continuation: CheckedContinuation<(Data, URLResponse), Error>?
    private let maximumBytes: Int
    private let handle: FileHandle
    private var receivedBytes = 0
    private var response: URLResponse?
    private var failure: Error?
    private var errorData = Data()

    init(_ origin: URL, archive: TemporaryBackupArchive, maximumBytes: Int) throws {
        self.maximumBytes = maximumBytes
        guard FileManager.default.createFile(atPath: archive.url.path, contents: nil, attributes: [.posixPermissions: 0o600]) else {
            throw CocoaError(.fileWriteUnknown)
        }
        handle = try FileHandle(forWritingTo: archive.url)
        super.init(origin)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
                    completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        self.response = response
        if response.expectedContentLength > Int64(maximumBytes) {
            failure = BackendClientError.resourceTooLarge(maximumBytes: maximumBytes)
            completionHandler(.cancel)
        } else {
            completionHandler(.allow)
        }
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive chunk: Data) {
        guard failure == nil else { return }
        guard chunk.count <= maximumBytes - receivedBytes else {
            failure = BackendClientError.resourceTooLarge(maximumBytes: maximumBytes)
            dataTask.cancel()
            return
        }
        receivedBytes += chunk.count
        do {
            if let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) {
                try handle.write(contentsOf: chunk)
            } else {
                // 中文注释：失败响应仅保留短诊断，恶意错误正文也不会物化为整包内存。
                errorData.append(chunk.prefix(max(0, 64 * 1_024 - errorData.count)))
            }
        } catch {
            failure = error
            dataTask.cancel()
        }
    }

    // 中文注释：归档已落盘，禁止 URLCache 再缓存一份完整正文。
    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, willCacheResponse proposedResponse: CachedURLResponse,
                    completionHandler: @escaping (CachedURLResponse?) -> Void) {
        completionHandler(nil)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        do { try handle.close() } catch { if failure == nil { failure = error } }
        defer { continuation = nil }
        if let error = failure ?? error {
            continuation?.resume(throwing: error)
        } else if let response {
            continuation?.resume(returning: (errorData, response))
        } else {
            continuation?.resume(throwing: BackendClientError.invalidResponse)
        }
    }
}
