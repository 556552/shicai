import Foundation

/// CPU 与文件准备显式离开 MainActor；视图消失时取消尚未开始或尚未返回的工作。
func prepareInBackground<Value: Sendable>(_ operation: @escaping @Sendable () throws -> Value) async throws -> Value {
    let task = Task.detached(priority: .userInitiated) {
        try Task.checkCancellation()
        let result = try operation()
        try Task.checkCancellation()
        return result
    }
    return try await withTaskCancellationHandler(operation: { try await task.value }, onCancel: { task.cancel() })
}