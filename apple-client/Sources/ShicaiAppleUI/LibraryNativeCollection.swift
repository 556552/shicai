import SwiftUI

struct LibraryNativeRenderLimits {
    var childrenPerPage = 100
    var tableRowsPerPage = 40
    var tableColumnsPerPage = 12
    static let standard = Self()
}

private struct LibraryNativeLimitsKey: EnvironmentKey { static let defaultValue = LibraryNativeRenderLimits.standard }
private struct LibraryNativeTargetKey: EnvironmentKey { static let defaultValue = "" }
extension EnvironmentValues {
    var libraryNativeLimits: LibraryNativeRenderLimits {
        get { self[LibraryNativeLimitsKey.self] }
        set { self[LibraryNativeLimitsKey.self] = newValue }
    }
    var libraryNativeTarget: String {
        get { self[LibraryNativeTargetKey.self] }
        set { self[LibraryNativeTargetKey.self] = newValue }
    }
}

/// 分页限制一次参与布局的子节点数，所有页仍可访问；源行跳转直接揭示目标页，不逐页追加全部控件。
struct LibraryNativePage<Content: View>: View {
    let count: Int
    let pageSize: Int
    let path: String
    var label = "项目"
    @ViewBuilder let content: (Range<Int>) -> Content
    @Environment(\.libraryNativeTarget) private var target
    @State private var selectedPage = 0
    @State private var appliedTarget = ""

    private var size: Int { max(1, pageSize) }
    private var lastPage: Int { max(0, count - 1) / size }
    private var page: Int {
        if target != appliedTarget, let index = libraryNativeTargetIndex(target, container: path) { return min(lastPage, index / size) }
        return min(lastPage, selectedPage)
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if count > size {
                HStack {
                    Button("上一页") { select(page - 1) }.disabled(page == 0)
                    Text("\(label) \(page * size + 1)–\(min(count, (page + 1) * size)) / \(count)").font(.caption)
                    Button("下一页") { select(page + 1) }.disabled(page == lastPage)
                }
            }
            content(libraryNativePageRange(count: count, pageSize: size, page: page))
        }
    }
    private func select(_ page: Int) { selectedPage = min(lastPage, max(0, page)); appliedTarget = target }
}

func libraryNativeTargetIndex(_ target: String, container: String) -> Int? {
    guard target.hasPrefix(container + "-") else { return nil }
    return target.dropFirst(container.count + 1).split(whereSeparator: { $0 == "-" || $0 == "|" }).first.flatMap { Int($0) }
}

func libraryNativePageRange(count: Int, pageSize: Int, page: Int) -> Range<Int> {
    let count = max(0, count), size = max(1, pageSize)
    let page = min(max(0, page), max(0, count - 1) / size)
    let start = min(count, page * size)
    return start..<min(count, start + size)
}