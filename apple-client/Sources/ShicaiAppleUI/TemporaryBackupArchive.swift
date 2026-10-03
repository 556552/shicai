import Foundation

/// 中文注释：归档只持有临时文件；导出完成、取消或最后一个持有者释放时删除，不缓存整包 ZIP。
public final class TemporaryBackupArchive: @unchecked Sendable {
    public let url: URL
    private let directory: URL
    private let lock = NSLock()
    private var removed = false

    init(temporaryDirectory: URL = FileManager.default.temporaryDirectory) throws {
        directory = temporaryDirectory.appendingPathComponent("shicai-backup-\(UUID().uuidString)", isDirectory: true)
        url = directory.appendingPathComponent("backup.zip")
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
}