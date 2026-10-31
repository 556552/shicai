import Foundation

/// 中文注释：归档只持有临时文件；导出完成、取消或最后一个持有者释放时删除，不缓存整包 ZIP。
public final class TemporaryBackupArchive: @unchecked Sendable {
    public let url: URL
    private let directory: URL
    private let lock = NSLock()
    private var removed = false

    init(temporaryDirectory: URL = FileManager.default.temporaryDirectory, fileName: String = "backup.zip") throws {
        directory = temporaryDirectory.appendingPathComponent("shicai-backup-\(UUID().uuidString)", isDirectory: true)
        let safeName = (fileName as NSString).lastPathComponent
        url = directory.appendingPathComponent(safeName.isEmpty || safeName == "." || safeName == ".." ? "file" : safeName)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    }

    public func remove() {
        lock.lock()
        defer { lock.unlock() }
        guard !removed else { return }
        removed = true
        try? FileManager.default.removeItem(at: directory)
    }

    deinit { remove() }
}

/// 可嵌入无通知能力的宿主，测试也不需要初始化系统通知中心。
public enum WorkspaceNotificationPolicy: Sendable, Equatable {
    case system
    case disabled

    func resolved(bundleURL: URL = Bundle.main.bundleURL) -> Self {
        #if os(macOS)
        // swift run 等无 App bundle 的宿主调用系统通知中心会抛 Objective-C 异常，先降为无通知模式。
        if self == .system && bundleURL.pathExtension.lowercased() != "app" { return .disabled }
        #endif
        return self
    }
}