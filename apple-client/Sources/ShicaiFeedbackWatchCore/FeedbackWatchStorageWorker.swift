import Foundation

/// 前台只接收已完成的磁盘结果；底层继续使用文件协调、校验和及原子备份，兼容扩展进程。
public actor FeedbackWatchStorageWorker {
    public static let shared = FeedbackWatchStorageWorker()
    private var revision: UInt64 = 0

    public struct Snapshot: Sendable {
        public let revision: UInt64
        public let diagnostics: FeedbackWatchOutboxDiagnostics
        public let projection: FeedbackWatchProjection
    }

    public func perform<Value: Sendable>(_ operation: @Sendable () -> Value) -> Value {
        operation()
    }

    public func snapshot() -> Snapshot {
        revision &+= 1
        return Snapshot(revision: revision, diagnostics: FeedbackWatchStorage.diagnostics(), projection: FeedbackWatchStorage.projection())
    }
}