import SwiftUI

// 中文注释：可见视图持有解码图片；资源候选、预算和有界缓存由共享媒体加载器管理。
struct RemoteAssetImage: View {
    let media: GenerationPresentationMedia
    let paths: [String]
    let revision: UInt64
    var contentMode: ContentMode = .fit
    var allowsRetry = true
    var showsFailureMessage = true
    var minimumRetryTargetSize: CGFloat = 44
    @Environment(\.displayScale) private var displayScale
    @State private var image: CGImage?
    @State private var loadFailed = false
    @State private var retry = 0

    var body: some View {
        GeometryReader { proxy in
            let pixelSize = CGSize(width: max(1, (proxy.size.width * displayScale).rounded(.up)), height: max(1, (proxy.size.height * displayScale).rounded(.up)))
            ZStack {
                if let image {
                    Image(decorative: image, scale: displayScale)
                        .resizable()
                        .aspectRatio(contentMode: contentMode)
                        .frame(width: proxy.size.width, height: proxy.size.height)
                } else if loadFailed {
                    VStack(spacing: 8) {
                        if showsFailureMessage { Text("图片载入失败").font(.callout).foregroundStyle(.secondary) }
                        if allowsRetry {
                            Button { retry += 1 } label: {
                                Group {
                                    if showsFailureMessage { Label("重新加载", systemImage: "arrow.clockwise") }
                                    else { Image(systemName: "arrow.clockwise") }
                                }
                                // 中文注释：保持小图标视觉，但让缩略图失败时的重试也具有完整点击/触控区域。
                                .frame(minWidth: minimumRetryTargetSize, minHeight: minimumRetryTargetSize)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel("图片载入失败，重新加载")
                            .help("图片载入失败，点击重试")
                        } else {
                            Image(systemName: "photo.badge.exclamationmark")
                                .accessibilityLabel("图片载入失败")
                        }
                    }
                } else {
                    ProgressView().controlSize(.small)
                }
            }
            .frame(width: proxy.size.width, height: proxy.size.height)
            .clipped()
            .task(id: "\(paths.joined(separator: "|")):\(revision):\(retry):\(pixelSize.width):\(pixelSize.height)") {
                image = nil
                loadFailed = false
                do {
                    let loaded = try await media.image(paths: paths, pixelSize: pixelSize, reload: retry > 0)
                    try Task.checkCancellation()
                    image = loaded
                } catch {
                    if !Task.isCancelled, !(error is CancellationError) { loadFailed = true }
                }
            }
            .onDisappear { image = nil }
        }
    }
}