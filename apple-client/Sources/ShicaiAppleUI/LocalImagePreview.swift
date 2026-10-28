import CryptoKit
import ImageIO
import SwiftUI

/// 只缓存展示尺寸的位图；源数据校验与 ImageIO 解码均由串行后台 actor 执行。
actor LocalImageThumbnailCache {
    static let shared = LocalImageThumbnailCache()
    private let cache = NSCache<NSString, CGImage>()

    init(maximumBytes: Int = 16 * 1024 * 1024) {
        cache.totalCostLimit = maximumBytes
        cache.countLimit = 64
    }

    func thumbnail(data: Data, maximumPixelSize: Int) throws -> CGImage {
        try Task.checkCancellation()
        let size = max(1, maximumPixelSize)
        let key = "\(SHA256.hash(data: data).description):\(size)" as NSString
        if let cached = cache.object(forKey: key) { return cached }
        guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary),
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceShouldCacheImmediately: true,
                kCGImageSourceThumbnailMaxPixelSize: size,
              ] as CFDictionary) else { throw BackendClientError.invalidResponse }
        try Task.checkCancellation()
        cache.setObject(image, forKey: key, cost: image.bytesPerRow * image.height)
        return image
    }
}

struct LocalImagePreview: View {
    let data: Data
    let sourceID: String
    var maximumPixelSize = 1024
    var contentMode: ContentMode = .fit
    @State private var image: CGImage?
    @State private var failed = false

    var body: some View {
        Group {
            if let image { Image(decorative: image, scale: 1).resizable().aspectRatio(contentMode: contentMode) }
            else if failed { Image(systemName: "photo").foregroundStyle(.secondary) }
            else { ProgressView() }
        }
        .task(id: "\(sourceID):\(maximumPixelSize)") {
            image = nil; failed = false
            do {
                let prepared = try await LocalImageThumbnailCache.shared.thumbnail(data: data, maximumPixelSize: maximumPixelSize)
                try Task.checkCancellation()
                image = prepared
            } catch { if !Task.isCancelled { failed = true } }
        }
    }
}