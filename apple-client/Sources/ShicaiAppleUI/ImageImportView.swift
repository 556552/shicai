import SwiftUI

struct ImageImportReviewSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let images: [MaterialImageUpload]
    let validationMessage: String
    @State private var combinesAsGallery = false
    @State private var title = ""
    @State private var tags = ""

    private var totalBytes: Int {
        images.reduce(0) { $0 + $1.data.count }
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("导入方式") {
                    Picker("组织方式", selection: $combinesAsGallery) {
                        Text("每张图片一条素材").tag(false)
                        Text("合并为一个图集").tag(true)
                    }
                    .pickerStyle(.segmented)
                    TextField(combinesAsGallery ? "图集标题（可选）" : "统一标题前缀（可选）", text: $title)
                    TextField("标签（空格或逗号分隔）", text: $tags)
                    LabeledContent("图片数量", value: images.count.formatted())
                    LabeledContent("总大小", value: ByteCountFormatter.string(fromByteCount: Int64(totalBytes), countStyle: .file))
                }
                Section("预览") {
                    ScrollView(.horizontal) {
                        LazyHStack(spacing: 12) {
                            ForEach(images.prefix(40)) { image in
                                VStack(alignment: .leading, spacing: 5) {
                                    ZStack {
                                        RoundedRectangle(cornerRadius: 10).fill(.quaternary)
                                        LocalImagePreview(data: image.data, sourceID: image.id.uuidString, maximumPixelSize: 384, contentMode: .fill)
                                            .clipShape(RoundedRectangle(cornerRadius: 10))
                                    }
                                    .frame(width: 128, height: 92)
                                    Text(image.fileName).font(.caption).accessibleLineLimit(1).frame(width: 128, alignment: .leading)
                                }
                            }
                        }
                        .padding(.vertical, 4)
                    }
                    if images.count > 40 {
                        Text("已显示前 40 张，导入时会处理全部 \(images.count) 张。")
                            .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                    }
                }
                if !validationMessage.isEmpty {
                    Section("未加入的文件") {
                        Text(validationMessage).foregroundStyle(AppleSemanticColor.warning).textSelection(.enabled)
                    }
                }
                Section {
                    Text("图片先分项暂存，再交给后台队列原子写入素材库；失败项可在导入任务中单独重试。")
                        .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                }
            }
            .formStyle(.grouped)
            .navigationTitle("导入图片")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("提交导入") {
                        Task {
                            await store.importImages(
                                images,
                                title: title,
                                tags: materialTags(tags),
                                combinesAsGallery: combinesAsGallery
                            )
                            if store.errorMessage.isEmpty { dismiss() }
                        }
                    }
                    .disabled(images.isEmpty || store.isBusy)
                }
            }
        }
        #if os(macOS)
        .frame(minWidth: 680, minHeight: 620)
        #endif
    }
}

struct ImportStagedAssetPreview: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let title: String
    let item: ImportItem
    let session: ImportSession
    @State private var page: ImportStagedAssetPage?
    @State private var previewRevision = UUID()
    @State private var offset = 0
    @State private var original = false
    @State private var loading = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    if let asset = page?.assets.first {
                        LocalImagePreview(data: asset.data, sourceID: previewRevision.uuidString, maximumPixelSize: original ? 4096 : 1024)
                            .frame(minHeight: 140, maxHeight: 480)
                        Text(asset.fileName).font(.caption)
                        Text(ByteCountFormatter.string(fromByteCount: Int64(asset.fileSize), countStyle: .file))
                            .font(.caption).foregroundStyle(.secondary)
                        if asset.variant != "original" {
                            Button("加载原图") { original = true }.disabled(loading)
                        }
                    } else if !loading { Text("没有可预览的图片") }
                    if loading { ProgressView() }
                    HStack {
                        Button("上一张") { original = false; offset -= 1 }.disabled(loading || offset == 0)
                        Text("第 \(offset + 1) 张").monospacedDigit()
                        Button("下一张") {
                            if let next = page?.nextOffset { original = false; offset = next }
                        }.disabled(loading || page?.nextOffset == nil)
                    }
                }
                .padding()
            }
            .navigationTitle(title)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("关闭") { dismiss() } } }
            .task(id: "\(offset):\(original)") {
                loading = true
                let result = await store.loadImportItemAssets(item, session: session, offset: offset, original: original)
                guard !Task.isCancelled else { return }
                // 同名附件也可能被服务端替换；每次响应更新短标识，不在 body 比较整份 Data。
                page = result; previewRevision = UUID(); loading = false
            }
        }
        #if os(macOS)
        .frame(minWidth: 720, minHeight: 580)
        #endif
    }
}
