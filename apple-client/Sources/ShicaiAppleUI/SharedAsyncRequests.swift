import Foundation

/// 同一资源只保留一个在途任务；取消单个视图不会打断其他等待者，最后一个离开时取消底层工作。
@MainActor
final class SharedAsyncRequests<Value> {
    private struct Entry {
        let id: UUID
        var task: Task<Void, Never>?
        var waiters: [UUID: CheckedContinuation<Value, Error>]
    }
    private var entries: [String: Entry] = [:]

    func value(for key: String, operation: @escaping @MainActor () async throws -> Value) async throws -> Value {
        let waiter = UUID()
        let value: Value = try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Value, Error>) in
                guard !Task.isCancelled else { continuation.resume(throwing: CancellationError()); return }
                if entries[key] != nil {
                    entries[key]?.waiters[waiter] = continuation
                    return
                }
                let id = UUID()
                entries[key] = Entry(id: id, waiters: [waiter: continuation])
                entries[key]?.task = Task {
                    let result: Result<Value, Error>
                    do { result = .success(try await operation()) }
                    catch { result = .failure(error) }
                    guard let entry = self.entries[key], entry.id == id else { return }
                    self.entries.removeValue(forKey: key)
                    for waiter in entry.waiters.values { waiter.resume(with: result) }
                }
            }
        } onCancel: {
            Task { @MainActor in self.cancel(key: key, waiter: waiter) }
        }
        try Task.checkCancellation()
        return value
    }

    func cancelAll() {
        let pending = entries.values
        entries.removeAll()
        for entry in pending {
            entry.task?.cancel()
            for waiter in entry.waiters.values { waiter.resume(throwing: CancellationError()) }
        }
    }

    private func cancel(key: String, waiter: UUID) {
        guard let continuation = entries[key]?.waiters.removeValue(forKey: waiter) else { return }
        continuation.resume(throwing: CancellationError())
        if entries[key]?.waiters.isEmpty == true { entries.removeValue(forKey: key)?.task?.cancel() }
    }
}