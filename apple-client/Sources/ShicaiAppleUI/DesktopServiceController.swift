import Foundation
#if os(macOS)
import Darwin
#endif

public enum DesktopServiceError: LocalizedError {
    case unsupported
    case resourceMissing(String)
    case startupTimedOut

    public var errorDescription: String? {
        switch self {
        case .unsupported: return "当前平台不支持启动本地桌面服务"
        case .resourceMissing(let name): return "本地数据服务缺少资源：\(name)"
        case .startupTimedOut: return "本地数据服务启动超时"
        }
    }
}

struct DesktopServiceRestartPolicy: Sendable {
    // 连续异常退出采用有限指数退避；稳定运行后由监督器清零次数。
    static let standard = DesktopServiceRestartPolicy(
        maximumAttempts: 8,
        initialDelayNanoseconds: 500_000_000,
        maximumDelayNanoseconds: 30_000_000_000,
        stableRunNanoseconds: 60_000_000_000
    )

    let maximumAttempts: Int
    let initialDelayNanoseconds: UInt64
    let maximumDelayNanoseconds: UInt64
    let stableRunNanoseconds: UInt64

    func delayNanoseconds(forAttempt attempt: Int) -> UInt64? {
        guard attempt > 0, attempt <= maximumAttempts else { return nil }
        var delay = min(initialDelayNanoseconds, maximumDelayNanoseconds)
        for _ in 1..<attempt {
            if delay >= maximumDelayNanoseconds / 2 { return maximumDelayNanoseconds }
            delay *= 2
        }
        return min(delay, maximumDelayNanoseconds)
    }
}

@MainActor
final class DesktopServiceClientRegistry {
    struct ReconnectResult {
        let attemptedCount: Int
        fileprivate let successfulClientIDs: Set<ObjectIdentifier>
        fileprivate let failures: [ObjectIdentifier: Error]

        var successfulCount: Int {
            successfulClientIDs.count
        }

        func reconnected(_ client: BackendClient) -> Bool {
            successfulClientIDs.contains(ObjectIdentifier(client))
        }

        func failure(for client: BackendClient) -> Error? {
            failures[ObjectIdentifier(client)]
        }
    }

    private final class WeakClientReference {
        weak var client: BackendClient?

        init(_ client: BackendClient) {
            self.client = client
        }
    }

    private var references: [WeakClientReference] = []

    func register(_ client: BackendClient) {
        pruneReleasedClients()
        guard !references.contains(where: { $0.client === client }) else { return }
        references.append(WeakClientReference(client))
    }

    var activeClientCount: Int {
        activeClients().count
    }

    func unregister(_ client: BackendClient) {
        references.removeAll { $0.client == nil || $0.client === client }
    }

    var hasActiveClients: Bool {
        !activeClients().isEmpty
    }

    // 每个窗口拥有独立 BackendClient；sidecar 换端点时必须让所有活跃窗口同时重新认证。
    func reconnectAll(endpoint: BackendEndpoint, password: String) async -> ReconnectResult {
        let clients = activeClients()
        var successfulClientIDs: Set<ObjectIdentifier> = []
        var failures: [ObjectIdentifier: Error] = [:]
        for client in clients {
            guard references.contains(where: { $0.client === client }) else { continue }
            let clientID = ObjectIdentifier(client)
            do {
                await client.configure(endpoint)
                try await client.health()
                // 切换远端的窗口不再参与本地 sidecar 重连，也不使用本地密码认证远端。
                guard references.contains(where: { $0.client === client }) else { continue }
                try await client.authenticate(password: password, expectedBaseURL: endpoint.baseURL)
                successfulClientIDs.insert(clientID)
            } catch {
                failures[clientID] = error
            }
        }
        return ReconnectResult(
            attemptedCount: clients.count,
            successfulClientIDs: successfulClientIDs,
            failures: failures
        )
    }

    private func activeClients() -> [BackendClient] {
        pruneReleasedClients()
        return references.compactMap(\.client)
    }

    private func pruneReleasedClients() {
        references.removeAll(where: { $0.client == nil })
    }
}

@MainActor
final class DesktopServiceLaunchCoordinator {
    private var task: Task<Void, Error>?

    func run(_ operation: @escaping @MainActor () async throws -> Void) async throws {
        // 中文注释：MainActor 在等待握手时可重入；后到窗口必须等待启动完成再复用同一进程。
        while let current = task {
            _ = try? await current.value
            try Task.checkCancellation()
        }
        let pending = Task { @MainActor in
            defer { self.task = nil }
            try await operation()
        }
        task = pending
        try await pending.value
        try Task.checkCancellation()
    }
}

actor DesktopServiceReadyLogReader {
    private let logURL: URL
    private var offset: UInt64
    private var line = Data()
    private var discardingLongLine = false

    init(logURL: URL, offset: UInt64) {
        self.logURL = logURL
        self.offset = offset
    }

    func nextPort() throws -> UInt16? {
        let handle = try FileHandle(forReadingFrom: logURL)
        defer { try? handle.close() }
        if try handle.seekToEnd() < offset {
            offset = 0
            line.removeAll(keepingCapacity: true)
            discardingLongLine = false
        }
        try handle.seek(toOffset: offset)
        // 中文注释：只读本次进程新增的有界日志；旧 READY 和超长诊断行不能影响启动握手。
        let data = try handle.read(upToCount: 64 * 1_024) ?? Data()
        offset += UInt64(data.count)
        for byte in data {
            if byte == 10 {
                let text = String(decoding: line, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
                line.removeAll(keepingCapacity: true)
                let discarded = discardingLongLine
                discardingLongLine = false
                let prefix = "SHICAI_DESKTOP_READY "
                guard !discarded, text.hasPrefix(prefix),
                      let payload = String(text.dropFirst(prefix.count)).data(using: .utf8),
                      let value = try? JSONDecoder().decode(JSONValue.self, from: payload),
                      let port = value["port"]?.intValue, (1...65535).contains(port) else { continue }
                return UInt16(port)
            }
            if !discardingLongLine {
                if line.count < 4 * 1_024 {
                    line.append(byte)
                } else {
                    line.removeAll(keepingCapacity: true)
                    discardingLongLine = true
                }
            }
        }
        return nil
    }
}

#if os(macOS)
final class DesktopServiceLogMaintenance {
    static let maximumBytes: UInt64 = 5 * 1_024 * 1_024
    private let task: Task<Void, Never>

    init(logURL: URL, maximumBytes: UInt64 = maximumBytes, intervalNanoseconds: UInt64 = 30_000_000_000) {
        task = Task.detached(priority: .utility) {
            while !Task.isCancelled {
                do { try await Task.sleep(nanoseconds: max(1_000_000, intervalNanoseconds)) } catch { return }
                guard !Task.isCancelled else { return }
                try? Self.rotateServiceLogIfNeeded(logURL: logURL, maximumBytes: maximumBytes)
            }
        }
    }

    deinit { task.cancel() }

    static func openForAppending(_ url: URL) throws -> FileHandle {
        let handle = try FileHandle(forWritingTo: url)
        let flags = fcntl(handle.fileDescriptor, F_GETFL)
        // 中文注释：sidecar 继承 O_APPEND，轮转截断后下一次写入不会从旧偏移制造稀疏大文件。
        guard flags >= 0, fcntl(handle.fileDescriptor, F_SETFL, flags | O_APPEND) >= 0 else {
            let error = POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO)
            try? handle.close()
            throw error
        }
        try handle.seekToEnd()
        return handle
    }

    static func rotateServiceLogIfNeeded(logURL: URL, maximumBytes: UInt64 = maximumBytes) throws {
        let fileManager = FileManager.default
        let attributes = try fileManager.attributesOfItem(atPath: logURL.path)
        guard (attributes[.size] as? NSNumber)?.uint64Value ?? 0 > maximumBytes else { return }
        let previous = logURL.deletingLastPathComponent().appendingPathComponent("local-service.previous.log")
        if fileManager.fileExists(atPath: previous.path) { try fileManager.removeItem(at: previous) }
        try fileManager.copyItem(at: logURL, to: previous)
        let handle = try FileHandle(forWritingTo: logURL)
        defer { try? handle.close() }
        try handle.truncate(atOffset: 0)
    }
}
#endif

@MainActor
public final class DesktopServiceController {
    public static let shared = DesktopServiceController()

    #if os(macOS)
    private var process: Process?
    private var serviceLogHandle: FileHandle?
    private var serviceLogURL: URL?
    private var logMaintenance: DesktopServiceLogMaintenance?
    private var activeEndpoint: BackendEndpoint?
    private var activePassword = ""
    private let clientRegistry = DesktopServiceClientRegistry()
    private let launchCoordinator = DesktopServiceLaunchCoordinator()
    private let restartPolicy = DesktopServiceRestartPolicy.standard
    private var restartTask: Task<Void, Never>?
    private var stabilityTask: Task<Void, Never>?
    private var restartAttempt = 0
    private var launchGeneration = 0
    private var supervisedGeneration: Int?
    #endif

    public init() {}

    public func detach(client: BackendClient) {
        #if os(macOS)
        clientRegistry.unregister(client)
        #endif
    }

    deinit {
        #if os(macOS)
        restartTask?.cancel()
        stabilityTask?.cancel()
        process?.terminationHandler = nil
        process?.terminate()
        try? serviceLogHandle?.close()
        #endif
    }

    public func start(client: BackendClient) async throws {
        #if os(macOS)
        clientRegistry.register(client)
        restartTask?.cancel()
        restartTask = nil
        restartAttempt = 0
        try await launchCoordinator.run { try await self.launchProcess(requiredClient: client) }
        #else
        throw DesktopServiceError.unsupported
        #endif
    }

    #if os(macOS)
    private func launchProcess(requiredClient: BackendClient? = nil) async throws {
        if let process, process.isRunning, let activeEndpoint, !activePassword.isEmpty {
            let requiredClientError = try await connectRegisteredClients(
                process: process,
                endpoint: activeEndpoint,
                password: activePassword,
                generation: launchGeneration,
                requiredClient: requiredClient
            )
            if let requiredClientError { throw requiredClientError }
            return
        }
        if let process {
            process.terminationHandler = nil
            if process.isRunning { process.terminate() }
            clearProcessState(process)
        }
        let environment = ProcessInfo.processInfo.environment
        let resources = try resolveResources(environment: environment)
        let password = randomPassword()
        let directories = try applicationDirectories(environment: environment)
        try? serviceLogHandle?.close()
        let serviceLogURL = directories.logs.appendingPathComponent("local-service.log")
        let serviceLogHandle = try openServiceLog(in: directories.logs)
        let serviceLogOffset = try serviceLogHandle.offset()
        let process = Process()
        process.executableURL = resources.executable
        process.arguments = resources.arguments + [resources.service.path]
        process.environment = environment.merging([
            "LOCAL_DESKTOP": "1",
            "DESKTOP_ACCESS_PASSWORD": password,
            "MOBILE_HOST": "127.0.0.1",
            "MOBILE_PORT": "0",
            "APP_DATA_DIR": directories.data.path,
            "BACKUP_DIR": directories.backups.path,
            "ACCESS_CONTROL_ALLOW_ORIGIN": "",
            "TAURI_PARENT_PID": String(ProcessInfo.processInfo.processIdentifier),
        ]) { _, value in value }
        process.standardOutput = serviceLogHandle
        process.standardError = serviceLogHandle
        launchGeneration += 1
        let generation = launchGeneration
        self.process = process
        self.serviceLogHandle = serviceLogHandle
        self.serviceLogURL = serviceLogURL
        self.logMaintenance = DesktopServiceLogMaintenance(logURL: serviceLogURL)
        self.activeEndpoint = nil
        self.activePassword = password
        process.terminationHandler = { [weak self] terminatedProcess in
            Task { @MainActor [weak self] in
                self?.handleTermination(
                    of: terminatedProcess,
                    generation: generation
                )
            }
        }
        do {
            try process.run()
        } catch {
            process.terminationHandler = nil
            clearProcessState(process)
            try? serviceLogHandle.close()
            throw error
        }
        let requiredClientError: Error?
        do {
            let port = try await waitForDesktopReadyPort(logURL: serviceLogURL, offset: serviceLogOffset, process: process)
            let endpoint = BackendEndpoint(baseURL: URL(string: "http://127.0.0.1:\(port)")!)
            self.activeEndpoint = endpoint
            requiredClientError = try await connectRegisteredClients(
                process: process,
                endpoint: endpoint,
                password: password,
                generation: generation,
                requiredClient: requiredClient
            )
            guard self.process === process, process.isRunning else { throw DesktopServiceError.startupTimedOut }
        } catch {
            if self.process === process {
                process.terminationHandler = nil
                if process.isRunning { process.terminate() }
                clearProcessState(process)
            }
            throw error
        }
        supervisedGeneration = generation
        scheduleStabilityReset(generation: generation)
        if let requiredClientError { throw requiredClientError }
    }

    private func connectRegisteredClients(
        process: Process,
        endpoint: BackendEndpoint,
        password: String,
        generation: Int,
        requiredClient: BackendClient?
    ) async throws -> Error? {
        var latestRequiredClientError: Error?
        for attempt in 1...60 {
            let result = await clientRegistry.reconnectAll(endpoint: endpoint, password: password)
            if let requiredClient {
                if result.reconnected(requiredClient) { return nil }
                latestRequiredClientError = result.failure(for: requiredClient) ?? latestRequiredClientError
                // 其他窗口已经证明 sidecar 健康时，只向当前调用方返回其自身错误，不重启共享服务。
                if result.successfulCount > 0 {
                    return latestRequiredClientError ?? DesktopServiceError.startupTimedOut
                }
            } else if result.successfulCount > 0 {
                return nil
            }
            if !process.isRunning || self.process !== process {
                handleTermination(of: process, generation: generation)
                throw latestRequiredClientError ?? DesktopServiceError.startupTimedOut
            }
            if attempt < 60 {
                try await Task.sleep(nanoseconds: UInt64(min(500, 80 + attempt * 15)) * 1_000_000)
            }
        }
        let shouldRestart = supervisedGeneration == generation
        process.terminationHandler = nil
        process.terminate()
        clearProcessState(process)
        if shouldRestart { scheduleRestart() }
        throw latestRequiredClientError ?? DesktopServiceError.startupTimedOut
    }

    private func handleTermination(of terminatedProcess: Process, generation: Int) {
        guard process === terminatedProcess, launchGeneration == generation else { return }
        let shouldRestart = supervisedGeneration == generation && clientRegistry.hasActiveClients
        clearProcessState(terminatedProcess)
        if shouldRestart { scheduleRestart() }
    }

    private func clearProcessState(_ clearedProcess: Process) {
        guard process === clearedProcess else { return }
        stabilityTask?.cancel()
        stabilityTask = nil
        supervisedGeneration = nil
        process = nil
        try? serviceLogHandle?.close()
        serviceLogHandle = nil
        serviceLogURL = nil
        logMaintenance = nil
        activeEndpoint = nil
        activePassword = ""
    }

    private func scheduleRestart() {
        guard restartTask == nil, clientRegistry.hasActiveClients else { return }
        let attempt = restartAttempt + 1
        guard let delay = restartPolicy.delayNanoseconds(forAttempt: attempt) else { return }
        restartAttempt = attempt
        restartTask = Task { @MainActor [weak self] in
            do {
                try await Task.sleep(nanoseconds: delay)
            } catch {
                return
            }
            guard let self, !Task.isCancelled else { return }
            self.restartTask = nil
            guard self.clientRegistry.hasActiveClients else { return }
            guard self.process?.isRunning != true else { return }
            do {
                try await self.launchCoordinator.run { try await self.launchProcess(requiredClient: nil) }
            } catch {
                guard !Task.isCancelled else { return }
                self.scheduleRestart()
            }
        }
    }

    private func scheduleStabilityReset(generation: Int) {
        stabilityTask?.cancel()
        let delay = restartPolicy.stableRunNanoseconds
        stabilityTask = Task { @MainActor [weak self] in
            do {
                try await Task.sleep(nanoseconds: delay)
            } catch {
                return
            }
            guard let self,
                  self.launchGeneration == generation,
                  self.supervisedGeneration == generation,
                  self.process?.isRunning == true else { return }
            self.restartAttempt = 0
            self.stabilityTask = nil
        }
    }

    private func resolveResources(environment: [String: String]) throws -> (executable: URL, arguments: [String], service: URL) {
        let fileManager = FileManager.default
        let serviceCandidates = [
            environment["SHICAI_LOCAL_SERVICE_BUNDLE"].map(URL.init(fileURLWithPath:)),
            Bundle.main.resourceURL?.appendingPathComponent("local-service.mjs"),
            URL(fileURLWithPath: fileManager.currentDirectoryPath).appendingPathComponent("../src-tauri/resources/local-service.mjs"),
            URL(fileURLWithPath: fileManager.currentDirectoryPath).appendingPathComponent("src-tauri/resources/local-service.mjs"),
        ].compactMap { $0 }
        guard let service = serviceCandidates.first(where: { fileManager.fileExists(atPath: $0.path) }) else {
            throw DesktopServiceError.resourceMissing("local-service.mjs")
        }
        if let configured = environment["SHICAI_NODE_RUNTIME"], fileManager.isExecutableFile(atPath: configured) {
            return (URL(fileURLWithPath: configured), [], service)
        }
        if let bundled = Bundle.main.resourceURL?.appendingPathComponent("node-runtime"), fileManager.isExecutableFile(atPath: bundled.path) {
            return (bundled, [], service)
        }
        return (URL(fileURLWithPath: "/usr/bin/env"), ["node"], service)
    }

    private func applicationDirectories(environment: [String: String]) throws -> (data: URL, backups: URL, logs: URL) {
        let fileManager = FileManager.default
        let root = environment["SHICAI_DATA_DIR"].map(URL.init(fileURLWithPath:))
            ?? fileManager.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
                .appendingPathComponent("com.lishihe.random-token-studio", isDirectory: true)
                .appendingPathComponent("local-service", isDirectory: true)
        let data = root.appendingPathComponent("server-data", isDirectory: true)
        let backups = root.appendingPathComponent("backups", isDirectory: true)
        let logs = root.appendingPathComponent("logs", isDirectory: true)
        try fileManager.createDirectory(at: data, withIntermediateDirectories: true)
        try fileManager.createDirectory(at: backups, withIntermediateDirectories: true)
        try fileManager.createDirectory(at: logs, withIntermediateDirectories: true)
        return (data, backups, logs)
    }

    private func openServiceLog(in directory: URL) throws -> FileHandle {
        let fileManager = FileManager.default
        let log = directory.appendingPathComponent("local-service.log")
        let previous = directory.appendingPathComponent("local-service.previous.log")
        let attributes = try? fileManager.attributesOfItem(atPath: log.path)
        let size = (attributes?[.size] as? NSNumber)?.int64Value ?? 0
        if size > Int64(DesktopServiceLogMaintenance.maximumBytes) {
            if fileManager.fileExists(atPath: previous.path) { try fileManager.removeItem(at: previous) }
            try fileManager.moveItem(at: log, to: previous)
        }
        if !fileManager.fileExists(atPath: log.path) { _ = fileManager.createFile(atPath: log.path, contents: nil) }
        return try DesktopServiceLogMaintenance.openForAppending(log)
    }

    private func randomPassword() -> String {
        (0..<32).map { _ in String(format: "%02x", UInt8.random(in: .min ... .max)) }.joined()
    }

    private func waitForDesktopReadyPort(logURL: URL, offset: UInt64, process: Process) async throws -> UInt16 {
        let reader = DesktopServiceReadyLogReader(logURL: logURL, offset: offset)
        for attempt in 1...80 {
            if !process.isRunning || self.process !== process {
                throw DesktopServiceError.startupTimedOut
            }
            if let port = try await reader.nextPort() {
                return port
            }
            if attempt < 80 {
                try await Task.sleep(nanoseconds: UInt64(min(400, 60 + attempt * 12)) * 1_000_000)
            }
        }
        throw DesktopServiceError.startupTimedOut
    }

    #endif
}
