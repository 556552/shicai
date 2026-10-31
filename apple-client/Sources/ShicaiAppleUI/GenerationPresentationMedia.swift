import Foundation
import ImageIO

// 演示按可见卡片/图片取数，缓存只负责复用，不限制用户能够浏览的素材和附件数量。
@MainActor
final class GenerationPresentationMedia {
    private let loadAssets: (Int) async throws -> [MaterialAsset]
    private let loadResource: (String) async throws -> Data
    private let prepareImage: @Sendable (Data, CGSize, Int, Int, Int) async throws -> CGImage
    private let maximumSourceImagePixels: Int
    private let maximumDecodedImagePixels: Int
    private let maximumDecodedImageDimension: Int
    private var assets: PresentationMediaCache<[MaterialAsset]>
    private var images: PresentationMediaCache<Data>
    private var revision: UInt64 = 0
    private let pendingAssets = SharedAsyncRequests<[MaterialAsset]>()
    private let pendingImages = SharedAsyncRequests<Data>()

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
        maximumSourceImagePixels: Int = 32_000_000,
        maximumDecodedImagePixels: Int = 4_000_000,
        maximumDecodedImageDimension: Int = 4_096,
        prepareImage: @escaping @Sendable (Data, CGSize, Int, Int, Int) async throws -> CGImage = { data, size, sourcePixels, pixels, dimension in
            try await GenerationPresentationMedia.downsampleImage(data, pixelSize: size, maximumSourcePixels: sourcePixels, maximumPixels: pixels, maximumDimension: dimension)
        },
        loadAssets: @escaping (Int) async throws -> [MaterialAsset],
        loadResource: @escaping (String) async throws -> Data
    ) {
        self.loadAssets = loadAssets
        self.loadResource = loadResource
        self.prepareImage = prepareImage
        self.maximumSourceImagePixels = max(1, maximumSourceImagePixels)
        self.maximumDecodedImagePixels = max(1, maximumDecodedImagePixels)
        self.maximumDecodedImageDimension = max(1, maximumDecodedImageDimension)
        assets = PresentationMediaCache(maximumCount: maximumCachedItems, maximumCost: 4096)
        images = PresentationMediaCache(maximumCount: 128, maximumCost: maximumCachedImageBytes)
    }

    func invalidate() {
        revision &+= 1
        pendingAssets.cancelAll()
        pendingImages.cancelAll()
        assets.removeAll()
        images.removeAll()
    }

    func assets(for item: MaterialItem) async throws -> [MaterialAsset] {
        try Task.checkCancellation()
        guard item.type != "text", item.assetCount > 0 else { return [] }
        let key = "\(item.id):\(item.updatedAt)"
        if let cached = assets.value(for: key) { return cached }
        let revision = revision
        let loaded = try await pendingAssets.value(for: key) { try await self.loadAssets(item.id) }
        try requireCurrent(revision)
        if !loaded.isEmpty { assets.insert(loaded, for: key, cost: loaded.count) }
        return loaded
    }

    func data(for asset: MaterialAsset, reload: Bool = false) async throws -> Data {
        try Task.checkCancellation()
        let path = asset.thumbnailPath.isEmpty ? asset.imagePath : asset.thumbnailPath
        guard !path.isEmpty else { throw BackendClientError.invalidResponse }
        return try await data(forPath: path, reload: reload)
    }

    func image(for asset: MaterialAsset, pixelSize: CGSize, reload: Bool = false) async throws -> CGImage {
        try await image(paths: [asset.imagePath, asset.thumbnailPath], pixelSize: pixelSize, reload: reload)
    }

    // 中文注释：素材、历史与背景共用原图/缩略图候选链，只有可解码的图片才算加载成功。
    func image(paths: [String], pixelSize: CGSize, reload: Bool = false) async throws -> CGImage {
        try Task.checkCancellation()
        let revision = revision
        let candidates = paths.filter { !$0.isEmpty }.reduce(into: [String]()) { result, path in
            if !result.contains(path) { result.append(path) }
        }
        guard !candidates.isEmpty else { throw BackendClientError.invalidResponse }

        var lastError: Error?
        for path in candidates {
            do {
                try requireCurrent(revision)
                let data = try await data(forPath: path, reload: reload)
                // 中文注释：HTTP 成功不代表图片可解码；超限、损坏或平台不支持的原图也应回退缩略图。
                let image = try await prepareImage(data, pixelSize, maximumSourceImagePixels, maximumDecodedImagePixels, maximumDecodedImageDimension)
                try requireCurrent(revision)
                return image
            } catch is CancellationError {
                throw CancellationError()
            } catch {
                try requireCurrent(revision)
                if (error as? URLError)?.code == .cancelled { throw CancellationError() }
                lastError = error
            }
        }
        throw lastError ?? BackendClientError.invalidResponse
    }

    private func data(forPath path: String, reload: Bool) async throws -> Data {
        if !reload, let cached = images.value(for: path) { return cached }
        let revision = revision
        // 重试绕过已完成缓存，但仍合并同路径的在途请求；最后一个等待者离开时取消下载。
        let loaded = try await pendingImages.value(for: path) { try await self.loadResource(path) }
        try requireCurrent(revision)
        images.insert(loaded, for: path, cost: loaded.count)
        return loaded
    }

    private func requireCurrent(_ revision: UInt64) throws {
        try Task.checkCancellation()
        guard self.revision == revision else { throw CancellationError() }
    }

    // 中文注释：非隔离异步方法在通用执行器上准备图片，避免主线程解码；按实际显示像素与解码预算缩小源图。
    nonisolated static func downsampleImage(_ data: Data, pixelSize: CGSize, maximumSourcePixels: Int, maximumPixels: Int, maximumDimension: Int) async throws -> CGImage {
        try Task.checkCancellation()
        guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary),
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = (properties[kCGImagePropertyPixelWidth] as? NSNumber)?.doubleValue,
              let height = (properties[kCGImagePropertyPixelHeight] as? NSNumber)?.doubleValue,
              width > 0, height > 0, width.isFinite, height.isFinite,
              width <= Double(maximumSourcePixels) / height else {
            throw BackendClientError.invalidResponse
        }
        let orientation = (properties[kCGImagePropertyOrientation] as? NSNumber)?.intValue ?? 1
        let rotated = (5...8).contains(orientation)
        let displayWidth = rotated ? height : width
        let displayHeight = rotated ? width : height
        let targetWidth = pixelSize.width.isFinite ? max(1, Double(pixelSize.width)) : 1
        let targetHeight = pixelSize.height.isFinite ? max(1, Double(pixelSize.height)) : 1
        let scale = min(1, max(targetWidth / displayWidth, targetHeight / displayHeight), sqrt(Double(maximumPixels) / (width * height)), Double(maximumDimension) / max(width, height))
        let dimension = max(1, Int(floor(max(width, height) * scale)))
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: dimension,
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
              image.width <= maximumDimension, image.height <= maximumDimension,
              image.width <= maximumPixels / max(1, image.height) else {
            throw BackendClientError.invalidResponse
        }
        try Task.checkCancellation()
        return image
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