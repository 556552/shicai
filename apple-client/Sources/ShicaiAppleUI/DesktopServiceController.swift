import Foundation
import Network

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

@MainActor
public final class DesktopServiceController {
    public static let shared = DesktopServiceController()

    #if os(macOS)
    private var process: Process?
    private var serviceLogHandle: FileHandle?
    private var activeEndpoint: BackendEndpoint?
    private var activePassword = ""
    #endif

    public init() {}

    deinit {
        #if os(macOS)
        process?.terminate()
        try? serviceLogHandle?.close()
        #endif
    }

    public func start(client: BackendClient) async throws {
        #if os(macOS)
        if process?.isRunning == true, let activeEndpoint, !activePassword.isEmpty {
            try await connect(client: client, endpoint: activeEndpoint, password: activePassword)
            return
        }
        let environment = ProcessInfo.processInfo.environment
        let resources = try resolveResources(environment: environment)
        let port = try await availablePort()
        let password = randomPassword()
        let endpoint = BackendEndpoint(baseURL: URL(string: "http://127.0.0.1:\(port)")!)
        let directories = try applicationDirectories(environment: environment)
        try? serviceLogHandle?.close()
        let serviceLogHandle = try openServiceLog(in: directories.logs)
        let process = Process()
        process.executableURL = resources.executable
        process.arguments = resources.arguments + [resources.service.path]
        process.environment = environment.merging([
            "LOCAL_DESKTOP": "1",
            "DESKTOP_ACCESS_PASSWORD": password,
            "MOBILE_HOST": "127.0.0.1",
            "MOBILE_PORT": String(port),
            "APP_DATA_DIR": directories.data.path,
            "BACKUP_DIR": directories.backups.path,
            "ACCESS_CONTROL_ALLOW_ORIGIN": "",
            "TAURI_PARENT_PID": String(ProcessInfo.processInfo.processIdentifier),
        ]) { _, value in value }
        process.standardOutput = serviceLogHandle
        process.standardError = serviceLogHandle
        do {
            try process.run()
        } catch {
            try? serviceLogHandle.close()
            throw error
        }
        self.process = process
        self.serviceLogHandle = serviceLogHandle
        self.activeEndpoint = endpoint
        self.activePassword = password
        try await connect(client: client, endpoint: endpoint, password: password)
        #else
        throw DesktopServiceError.unsupported
        #endif
    }

    #if os(macOS)
    private func connect(client: BackendClient, endpoint: BackendEndpoint, password: String) async throws {
        await client.configure(endpoint)
        for attempt in 1...60 {
            do {
                try await client.health()
                try await client.authenticate(password: password)
                return
            } catch {
                if process.isRunning == false {
                    self.process = nil
                    try? self.serviceLogHandle?.close()
                    self.serviceLogHandle = nil
                    self.activeEndpoint = nil
                    self.activePassword = ""
                    throw error
                }
                try await Task.sleep(nanoseconds: UInt64(min(500, 80 + attempt * 15)) * 1_000_000)
            }
        }
        process.terminate()
        self.process = nil
        try? serviceLogHandle.close()
        self.serviceLogHandle = nil
        self.activeEndpoint = nil
        self.activePassword = ""
        throw DesktopServiceError.startupTimedOut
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
        if size > 5 * 1_024 * 1_024 {
            if fileManager.fileExists(atPath: previous.path) { try fileManager.removeItem(at: previous) }
            try fileManager.moveItem(at: log, to: previous)
        }
        if !fileManager.fileExists(atPath: log.path) { _ = fileManager.createFile(atPath: log.path, contents: nil) }
        let handle = try FileHandle(forWritingTo: log)
        _ = try handle.seekToEnd()
        return handle
    }

    private func randomPassword() -> String {
        (0..<32).map { _ in String(format: "%02x", UInt8.random(in: .min ... .max)) }.joined()
    }

    private func availablePort() async throws -> UInt16 {
        try await withCheckedThrowingContinuation { continuation in
            do {
                let listener = try NWListener(using: .tcp, on: .any)
                listener.stateUpdateHandler = { state in
                    switch state {
                    case .ready:
                        let port = listener.port?.rawValue
                        listener.cancel()
                        if let port { continuation.resume(returning: port) }
                        else { continuation.resume(throwing: DesktopServiceError.startupTimedOut) }
                    case .failed(let error):
                        listener.cancel()
                        continuation.resume(throwing: error)
                    default:
                        break
                    }
                }
                listener.start(queue: DispatchQueue(label: "com.lishihe.shicai.port-allocation"))
            } catch {
                continuation.resume(throwing: error)
            }
        }
    }
    #endif
}
