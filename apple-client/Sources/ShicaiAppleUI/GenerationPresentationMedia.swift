import Foundation

enum PresentationMediaImageVariant {
    case thumbnail
    case presentation
}

// 演示按可见卡片/图片取数，缓存只负责复用，不限制用户能够浏览的素材和附件数量。
@MainActor
final class GenerationPresentationMedia {
    private let loadAssets: (Int) async throws -> [MaterialAsset]
    private let loadResource: (String) async throws -> Data
    private var assets: PresentationMediaCache<[MaterialAsset]>
    private var images: PresentationMediaCache<Data>
    private var revision: UInt64 = 0

    convenience init(client: BackendClient) {
        self.init(
            loadAssets: { id in
                MaterialDetail(try await client.call(.get_material_detail, payload: .object([
                    "id": .number(Double(id)),
                ]))).assets
            },
            loadResource: { path in try await client.resourceData(path: path) }
        )
    }

    init(
        maximumCachedItems: Int = 32,
        maximumCachedImageBytes: Int = 16 * 1024 * 1024,
        loadAssets: @escaping (Int) async throws -> [MaterialAsset],
        loadResource: @escaping (String) async throws -> Data
    ) {
        self.loadAssets = loadAssets
        self.loadResource = loadResource
        assets = PresentationMediaCache(maximumCount: maximumCachedItems, maximumCost: 4096)
        images = PresentationMediaCache(maximumCount: 128, maximumCost: maximumCachedImageBytes)
    }

    func invalidate() {
        revision &+= 1
        assets.removeAll()
        images.removeAll()
    }

    func assets(for item: MaterialItem) async throws -> [MaterialAsset] {
        try Task.checkCancellation()
        guard item.type != "text", item.assetCount > 0 else { return [] }
        let key = "\(item.id):\(item.updatedAt)"
        if let cached = assets.value(for: key) { return cached }
        let revision = revision
        let loaded = try await loadAssets(item.id)
        try requireCurrent(revision)
        if !loaded.isEmpty { assets.insert(loaded, for: key, cost: loaded.count) }
        return loaded
    }

    func data(
        for asset: MaterialAsset,
        reload: Bool = false,
        variant: PresentationMediaImageVariant = .thumbnail
    ) async throws -> Data {
        try Task.checkCancellation()
        let paths: [String]
        switch variant {
        case .thumbnail:
            paths = [asset.thumbnailPath, asset.imagePath]
        case .presentation:
            // 结果卡片在 Retina 屏幕上通常超过缩略图的物理像素预算，优先取原图；
            // 缺少原图或原图暂时不可用时仍回退到缩略图，保证图片不会因接口差异消失。
            paths = [asset.imagePath, asset.thumbnailPath]
        }
        let candidates = paths.filter { !$0.isEmpty }.reduce(into: [String]()) { result, path in
            if !result.contains(path) { result.append(path) }
        }
        guard !candidates.isEmpty else { throw BackendClientError.invalidResponse }

        var lastError: Error?
        for path in candidates {
            do {
                return try await data(forPath: path, reload: reload)
            } catch is CancellationError {
                throw CancellationError()
            } catch {
                lastError = error
            }
        }
        throw lastError ?? BackendClientError.invalidResponse
    }

    private func data(forPath path: String, reload: Bool) async throws -> Data {
        if !reload, let cached = images.value(for: path) { return cached }
        let revision = revision
        // BackendClient 已统一限制资源请求并发；此处不另起不受视图取消管理的下载任务。
        let loaded = try await loadResource(path)
        try requireCurrent(revision)
        images.insert(loaded, for: path, cost: loaded.count)
        return loaded
    }

    private func requireCurrent(_ revision: UInt64) throws {
        try Task.checkCancellation()
        guard self.revision == revision else { throw CancellationError() }
    }
}

private struct PresentationMediaCache<Value> {
    let maximumCount: Int
    let maximumCost: Int
    private var values: [String: (value: Value, cost: Int)] = [:]
    private var order: [String] = []
    private var totalCost = 0

    init(maximumCount: Int, maximumCost: Int) {
        self.maximumCount = max(0, maximumCount)
        self.maximumCost = max(0, maximumCost)
    }

    mutating func value(for key: String) -> Value? {
        guard let entry = values[key] else { return nil }
        order.removeAll { $0 == key }
        order.append(key)
        return entry.value
    }

    mutating func insert(_ value: Value, for key: String, cost: Int) {
        guard maximumCount > 0, cost <= maximumCost else { return }
        if let previous = values.removeValue(forKey: key) { totalCost -= previous.cost }
        order.removeAll { $0 == key }
        while let oldest = order.first, values.count >= maximumCount || totalCost + cost > maximumCost {
            totalCost -= values.removeValue(forKey: oldest)?.cost ?? 0
            order.removeFirst()
        }
        values[key] = (value, cost)
        order.append(key)
        totalCost += cost
    }

    mutating func removeAll() {
        values.removeAll()
        order.removeAll()
        totalCost = 0
    }
}