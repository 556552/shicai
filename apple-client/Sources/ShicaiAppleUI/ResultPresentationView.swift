import SwiftUI
#if os(macOS)
import AppKit
#elseif os(iOS)
import UIKit
#endif

enum AppleResultDisplayMode: String, CaseIterable, Identifiable {
    case auto
    case card
    case list
    case table
    case raw

    var id: Self { self }

    var title: String {
        switch self {
        case .auto: return "自动"
        case .card: return "卡片"
        case .list: return "列表"
        case .table: return "表格"
        case .raw: return "原文"
        }
    }
}

enum AppleResultDensity: String, CaseIterable, Identifiable {
    case comfortable
    case standard
    case compact
    case presentation

    var id: Self { self }

    var title: String {
        switch self {
        case .comfortable: return "舒适"
        case .standard: return "标准"
        case .compact: return "紧凑"
        case .presentation: return "演示"
        }
    }
}

struct ResultPresentationView: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var mode: AppleResultDisplayMode = .auto
    @State private var density: AppleResultDensity = .standard
    @State private var configured = false
    @State private var backgroundData: Data?
    @State private var animatesBackground = false
    @State private var copied = false
    @ScaledMetric(relativeTo: .body) private var rawCompactFontSize: CGFloat = 14
    @ScaledMetric(relativeTo: .body) private var rawStandardFontSize: CGFloat = 18
    @ScaledMetric(relativeTo: .body) private var rawPresentationFontSize: CGFloat = 24

    private var effectiveMode: String {
        guard mode == .auto else { return mode.rawValue }
        if store.generationOutputFormat == "table" { return "table" }
        if store.generationValues.count == 1, (store.generationValues.first?.count ?? 0) > 320 { return "reader" }
        if store.generationItems.contains(where: { $0.type != "text" }) || store.generationValues.count <= 8 { return "card" }
        return store.generationValues.count > 80 ? "list" : "card"
    }

    var body: some View {
        ZStack {
            presentationBackground.ignoresSafeArea()
            VStack(spacing: 0) {
                controlBar
                presentationContent.id(store.generationPresentationRevision)
                HStack {
                    Text("\(store.generationValues.count) 项 · \(effectiveModeLabel)")
                    Spacer()
                    if copied { Label("已复制", systemImage: "checkmark.circle.fill").foregroundStyle(.green) }
                }
                .font(.caption).foregroundStyle(.white.opacity(0.82))
                .padding(.horizontal, 24).padding(.bottom, 12)
            }
        }
        .accessibilityIdentifier("result.presentation")
        .task {
            installPreferences()
            #if DEBUG
            if ProcessInfo.processInfo.environment["SHICAI_UI_TEST_FIXTURE"] != "1" {
                await prepareBackground()
            }
            #else
            await prepareBackground()
            #endif
            await store.recordDisplayObservation(eventType: "expand", preferredMode: effectiveMode)
        }
        .task(id: store.backgroundSpotlight?.id) { await loadBackground() }
        .onChange(of: mode) { value in
            guard configured else { return }
            Task {
                await store.saveSetting(key: "resultDisplayMode", value: .string(value.rawValue))
                await store.recordDisplayObservation(eventType: "expand", preferredMode: effectiveMode)
            }
        }
        .onChange(of: density) { value in
            guard configured else { return }
            Task { await store.saveSetting(key: "resultDensity", value: .string(value.rawValue)) }
        }
    }

    @ViewBuilder
    private var presentationBackground: some View {
        GeometryReader { proxy in
            ZStack {
                LinearGradient(
                    colors: [Color(red: 0.08, green: 0.1, blue: 0.18), Color(red: 0.18, green: 0.12, blue: 0.25)],
                    startPoint: .topLeading,
                    endPoint: .bottomTrailing
                )
                if let backgroundData, let image = platformImage(data: backgroundData) {
                    image
                        .resizable()
                        .scaledToFill()
                        .frame(width: proxy.size.width, height: proxy.size.height)
                        .scaleEffect(animatesBackground ? 1.07 : 1)
                        .animation(backgroundAnimation, value: animatesBackground)
                        .clipped()
                }
                LinearGradient(
                    colors: [.black.opacity(0.58), .black.opacity(0.26), .black.opacity(0.6)],
                    startPoint: .top,
                    endPoint: .bottom
                )
            }
        }
    }

    private var backgroundAnimation: Animation? {
        guard !reduceMotion, store.backgroundSpotlight?.motionPreset != "still" else { return nil }
        let duration = store.backgroundSpotlight?.motionPreset == "slow" ? 30.0 : 18.0
        return .easeInOut(duration: duration).repeatForever(autoreverses: true)
    }

    private var controlBar: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 12) {
                Button("退出展示", systemImage: "xmark") { dismiss() }
                    .keyboardShortcut(.cancelAction)
                Divider().frame(height: 20)
                Picker("布局", selection: $mode) {
                    ForEach(AppleResultDisplayMode.allCases) { value in Text(value.title).tag(value) }
                }
                .pickerStyle(.menu)
                Picker("密度", selection: $density) {
                    ForEach(AppleResultDensity.allCases) { value in Text(value.title).tag(value) }
                }
                .pickerStyle(.menu)
                Button("更换背景", systemImage: "shuffle") {
                    Task { await store.pickBackground(previousID: store.backgroundSpotlight?.id) }
                }
                .disabled(!store.backgrounds.contains(where: \.enabled))
                Button("复制", systemImage: "doc.on.doc") {
                    copyPresentationText(store.formattedGenerationResult)
                    copied = true
                    Task { await store.recordDisplayObservation(eventType: "copy", preferredMode: effectiveMode) }
                }
                ShareLink(item: store.formattedGenerationResult) { Label("共享", systemImage: "square.and.arrow.up") }
                Button("报告展示问题", systemImage: "exclamationmark.bubble") {
                    Task { await store.recordDisplayObservation(eventType: "feedback", preferredMode: effectiveMode) }
                }
            }
            .buttonStyle(.borderless)
            .padding(.horizontal, 16).padding(.vertical, 10)
            .background(.ultraThinMaterial, in: Capsule())
            .padding(.horizontal, 20).padding(.top, 12).padding(.bottom, 10)
        }
        .foregroundStyle(.primary)
    }

    @ViewBuilder
    private var presentationContent: some View {
        switch effectiveMode {
        case "raw": rawContent
        case "reader": readerContent
        case "table": tableContent
        case "list": listContent
        default: cardContent
        }
    }

    private var rawContent: some View {
        ScrollView {
            Text(store.formattedGenerationResult)
                .font(.system(size: rawFontSize, design: .monospaced))
                .textSelection(.enabled)
                .frame(maxWidth: 1100, alignment: .leading)
                .padding(32)
                .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
                .padding(24)
        }
        .foregroundStyle(.primary)
    }

    private var readerContent: some View {
        ScrollView {
            Text(store.generationValues.first ?? "")
                .font(readerFont)
                .lineSpacing(density == .compact ? 3 : 8)
                .textSelection(.enabled)
                .frame(maxWidth: 860, alignment: .leading)
                .padding(density == .compact ? 24 : 44)
                .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
                .padding(24)
        }
        .foregroundStyle(.primary)
    }

    private var tableContent: some View {
        ScrollView {
            LazyVStack(spacing: 0) {
                HStack {
                    Text("序号").frame(width: 70, alignment: .trailing)
                    Divider()
                    Text("内容").frame(maxWidth: .infinity, alignment: .leading)
                }
                .font(.headline).padding(12)
                ForEach(indexedTexts(store.generationValues)) { item in
                    Divider()
                    HStack(alignment: .top) {
                        Text((item.index + 1).formatted()).monospacedDigit().foregroundStyle(.secondary)
                            .frame(width: 70, alignment: .trailing)
                        Divider()
                        Text(item.value).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .font(contentFont).padding(12)
                }
            }
            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .frame(maxWidth: 1100).padding(24)
        }
        .foregroundStyle(.primary)
    }

    private var listContent: some View {
        ScrollView {
            LazyVStack(spacing: density == .compact ? 5 : 10) {
                ForEach(indexedTexts(store.generationValues)) { item in
                    HStack(alignment: .firstTextBaseline, spacing: 14) {
                        Text((item.index + 1).formatted()).monospacedDigit().foregroundStyle(.secondary)
                            .frame(minWidth: 34, alignment: .trailing)
                        Text(item.value).font(contentFont).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .padding(.horizontal, 18).padding(.vertical, density == .compact ? 8 : 13)
                    .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                }
            }
            .frame(maxWidth: 1000).padding(24)
        }
        .foregroundStyle(.primary)
    }

    private var cardContent: some View {
        ScrollView {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: cardMinimumWidth), spacing: cardSpacing)], spacing: cardSpacing) {
                ForEach(indexedTexts(store.generationValues)) { item in
                    PresentationResultCard(
                        index: item.index,
                        value: item.value,
                        item: store.generationItems.indices.contains(item.index) ? store.generationItems[item.index] : nil,
                        media: store.generationPresentationMedia,
                        density: density
                    )
                }
            }
            .padding(24)
        }
        .foregroundStyle(.primary)
    }

    private var effectiveModeLabel: String {
        if effectiveMode == "reader" { return "阅读" }
        return AppleResultDisplayMode(rawValue: effectiveMode)?.title ?? effectiveMode
    }

    private var contentFont: Font {
        switch density {
        case .compact: return .body
        case .presentation: return .title2
        default: return .title3
        }
    }

    private var readerFont: Font {
        density == .presentation ? .largeTitle : (density == .compact ? .title3 : .title2)
    }

    private var rawFontSize: CGFloat {
        switch density {
        case .compact: return rawCompactFontSize
        case .presentation: return rawPresentationFontSize
        default: return rawStandardFontSize
        }
    }

    private var cardMinimumWidth: CGFloat {
        switch density {
        case .compact: return 230
        case .presentation: return 440
        default: return 320
        }
    }

    private var cardSpacing: CGFloat { density == .compact ? 10 : 18 }

    private func installPreferences() {
        mode = AppleResultDisplayMode(rawValue: store.snapshot.settings.string("resultDisplayMode", default: "auto")) ?? .auto
        density = AppleResultDensity(rawValue: store.snapshot.settings.string("resultDensity", default: "standard")) ?? .standard
        configured = true
    }

    private func prepareBackground() async {
        await store.loadBackgrounds()
        if store.backgrounds.contains(where: \.enabled) {
            await store.pickBackground(previousID: store.backgroundSpotlight?.id)
        }
    }

    private func loadBackground() async {
        backgroundData = nil
        guard let asset = store.backgroundSpotlight else { return }
        let path = asset.imagePath.isEmpty ? asset.thumbnailPath : asset.imagePath
        guard !path.isEmpty else { return }
        let loaded = try? await store.client.resourceData(path: path)
        guard !Task.isCancelled, store.backgroundSpotlight?.id == asset.id else { return }
        backgroundData = loaded
        guard !reduceMotion, asset.motionPreset != "still" else { return }
        animatesBackground = false
        await Task.yield()
        animatesBackground = true
    }
}

private struct PresentationResultCard: View {
    let index: Int
    let value: String
    let item: MaterialItem?
    let media: GenerationPresentationMedia
    let density: AppleResultDensity
    @State private var assets: [MaterialAsset] = []
    @State private var loadFailed = false
    @State private var retry = 0

    var body: some View {
        VStack(alignment: .leading, spacing: density == .compact ? 9 : 14) {
            HStack(alignment: .firstTextBaseline) {
                Text((index + 1).formatted()).font(.caption).monospacedDigit().foregroundStyle(.secondary)
                if let title = item?.title, !title.isEmpty, title != value {
                    Text(title).font(.headline).lineLimit(2)
                }
                Spacer()
                if let type = item?.type, type != "text" {
                    Image(systemName: type == "gallery" ? "photo.stack" : "photo")
                        .foregroundStyle(.secondary)
                }
            }
            if let item, item.type != "text", item.assetCount > 0 {
                if loadFailed {
                    Button { retry += 1 } label: { Label("重新加载图片", systemImage: "arrow.clockwise") }
                } else if assets.isEmpty {
                    ProgressView("加载图片…")
                        .frame(maxWidth: .infinity).frame(height: imageHeight)
                } else {
                    GeometryReader { proxy in
                        ScrollView(.horizontal, showsIndicators: false) {
                            LazyHStack(spacing: 8) {
                                ForEach(assets) { asset in
                                    PresentationResultImage(asset: asset, media: media)
                                        .frame(width: assets.count == 1 ? proxy.size.width : 180, height: imageHeight)
                                        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                                }
                            }
                        }
                    }
                    .frame(height: imageHeight)
                }
            }
            if !value.isEmpty {
                Text(value)
                    .font(density == .presentation ? .title : (density == .compact ? .body : .title3))
                    .lineSpacing(density == .presentation ? 6 : 3)
                    .textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            if let tags = item?.tags, !tags.isEmpty {
                Text(tags.prefix(5).map { "#\($0)" }.joined(separator: "  "))
                    .font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
        }
        .padding(density == .compact ? 14 : 20)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        .accessibilityElement(children: .contain)
        .accessibilityLabel("第 \(index + 1) 项")
        // 外层/横向 Lazy 容器分别驱动详情和图片请求，离屏时释放视图持有的大块数据。
        .task(id: "\(item?.id ?? 0):\(item?.updatedAt ?? ""):\(retry)") {
            guard let item else { return }
            assets = []
            loadFailed = false
            do {
                let loaded = try await media.assets(for: item)
                try Task.checkCancellation()
                assets = loaded
                loadFailed = item.assetCount > 0 && loaded.isEmpty
            } catch {
                if !Task.isCancelled, !(error is CancellationError) { loadFailed = true }
            }
        }
        .onDisappear { assets = [] }
    }

    private var imageHeight: CGFloat { density == .compact ? 120 : 190 }
}

private struct PresentationResultImage: View {
    let asset: MaterialAsset
    let media: GenerationPresentationMedia
    @Environment(\.displayScale) private var displayScale
    @State private var image: CGImage?
    @State private var loadFailed = false
    @State private var retry = 0

    var body: some View {
        GeometryReader { proxy in
            let pixelSize = CGSize(width: max(1, (proxy.size.width * displayScale).rounded(.up)), height: max(1, (proxy.size.height * displayScale).rounded(.up)))
            ZStack {
                Color.secondary.opacity(0.08)
                if let image {
                    Image(decorative: image, scale: displayScale).resizable().scaledToFill()
                } else if loadFailed {
                    Button { retry += 1 } label: { Label("重新加载图片", systemImage: "arrow.clockwise") }
                } else {
                    ProgressView()
                }
            }
            .clipped()
            .accessibilityLabel(asset.fileName)
            .task(id: "\(asset.id):\(retry):\(pixelSize.width):\(pixelSize.height)") {
                image = nil
                loadFailed = false
                do {
                    let loaded = try await media.image(for: asset, pixelSize: pixelSize, reload: retry > 0)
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

private func copyPresentationText(_ value: String) {
    #if os(macOS)
    NSPasteboard.general.clearContents()
    NSPasteboard.general.setString(value, forType: .string)
    #elseif os(iOS)
    UIPasteboard.general.string = value
    #endif
}
