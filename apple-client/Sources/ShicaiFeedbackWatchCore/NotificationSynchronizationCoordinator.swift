import Foundation

/// 串行化提醒登记，并让较新的操作作废仍停在 await 里的旧代次。
public actor NotificationSynchronizationCoordinator {
    private var generation: UInt64 = 0
    private var isLocked = false
    private var pending: (generation: UInt64, continuation: CheckedContinuation<UInt64?, Never>)?

    public init() {}

    public func acquire() async -> UInt64? {
        generation &+= 1
        let acquiredGeneration = generation
        if !isLocked {
            isLocked = true
            return acquiredGeneration
        }
        return await withCheckedContinuation { continuation in
            // 只保留最新操作；被覆盖的等待者尚未持锁，可以直接结束而不进入副作用区。
            pending?.continuation.resume(returning: nil)
            pending = (acquiredGeneration, continuation)
        }
    }

    public func isCurrent(_ candidate: UInt64) -> Bool {
        candidate == generation
    }

    public func currentGeneration() -> UInt64 {
        generation
    }

    public func release() {
        guard let next = pending else {
            isLocked = false
            return
        }
        pending = nil
        next.continuation.resume(returning: next.generation)
    }
}