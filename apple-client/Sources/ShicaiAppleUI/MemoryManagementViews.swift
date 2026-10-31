import SwiftUI
import UniformTypeIdentifiers

struct MemoryReviewDetailSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let review: MemoryReview
    @State private var note: String

    init(review: MemoryReview) {
        self.review = review
        _note = State(initialValue: review.note)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("复习计划") {
                    LabeledContent("素材库", value: review.groupName)
                    LabeledContent("阶段", value: review.state)
                    LabeledContent("当前间隔", value: review.intervalLabel)
                    LabeledContent("到期时间", value: review.effectiveDueAt)
                    LabeledContent("复习 / 忘记", value: "\(review.reviewCount) / \(review.lapseCount)")
                    if review.retrievability > 0 {
                        LabeledContent("预计记忆率") {
                            Text(review.retrievability, format: .percent.precision(.fractionLength(0)))
                        }
                    }
                }
                Section("内容") { Text(review.preview).textSelection(.enabled) }
                Section("备注") {
                    TextEditor(text: $note).frame(minHeight: 100).accessibilityLabel("复习计划备注")
                    Button("保存备注") {
                        Task { await store.saveMemoryNote(review, note: note); dismiss() }
                    }
                }
                Section("本次安排") {
                    Button("推迟两小时", systemImage: "clock.badge.plus") {
                        Task { await store.updateMemoryStatus(review, status: "postponed"); dismiss() }
                    }
                    Button("跳过本次", systemImage: "forward", role: .destructive) {
                        Task { await store.updateMemoryStatus(review, status: "skipped"); dismiss() }
                    }
                    if review.status != "pending" {
                        Button("恢复为待复习", systemImage: "arrow.uturn.backward") {
                            Task { await store.updateMemoryStatus(review, status: "pending"); dismiss() }
                        }
                    }
                }
                Section("计划时间线") {
                    if store.memoryTimeline.isEmpty {
                        Text(store.isBusy ? "正在加载…" : "没有其他复习节点").foregroundStyle(AppleSemanticColor.secondaryText)
                    } else {
                        ForEach(store.memoryTimeline) { entry in
                            VStack(alignment: .leading, spacing: 4) {
                                HStack {
                                    Text(entry.status).font(.headline)
                                    Spacer()
                                    Text(entry.effectiveDueAt).font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                                }
                                Text("阶段 \(entry.state) · \(entry.intervalLabel)").foregroundStyle(AppleSemanticColor.secondaryText)
                                if !entry.rating.isEmpty { Text("反馈：\(entry.rating)").font(.caption) }
                            }.padding(.vertical, 3)
                        }
                    }
                }
            }
            .formStyle(.grouped)
            .navigationTitle("复习详情")
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("关闭") { dismiss() } } }
        }
        .task { await store.loadMemoryTimeline(review) }
        .memoryManagementFrame(minWidth: 620, minHeight: 620)
    }
}

struct MemoryCSVDocument: FileDocument {
    static var readableContentTypes: [UTType] { [.commaSeparatedText] }
    let content: String

    init(content: String) { self.content = content }

    init(configuration: ReadConfiguration) throws {
        let data = configuration.file.regularFileContents ?? Data()
        content = String(data: data, encoding: .utf8) ?? ""
    }

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents: Data(content.utf8))
    }
}

private extension View {
    @ViewBuilder
    func memoryManagementFrame(minWidth: CGFloat, minHeight: CGFloat) -> some View {
        #if os(macOS)
        frame(minWidth: minWidth, minHeight: minHeight)
        #else
        self
        #endif
    }
}
