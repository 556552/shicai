import Foundation

/// 分类快照变化时重建索引；编辑字段变化不会重复建立全树或路径字典。
final class MaterialCategoryIndex {
    private let byID: [Int: MaterialCategory]
    private let children: [Int: [Int]]
    private var paths: [Int: String] = [:]

    init(_ categories: [MaterialCategory]) {
        byID = Dictionary(uniqueKeysWithValues: categories.map { ($0.id, $0) })
        var children: [Int: [Int]] = [:]
        for category in categories {
            if let parent = category.parentID { children[parent, default: []].append(category.id) }
        }
        self.children = children
    }

    func descendantIDs(_ categoryID: Int) -> Set<Int> {
        var result: Set<Int> = []
        var pending = [categoryID]
        while let current = pending.popLast() {
            guard result.insert(current).inserted else { continue }
            pending.append(contentsOf: children[current] ?? [])
        }
        return result
    }

    func path(_ categoryID: Int?) -> String {
        guard let categoryID else { return "未分类" }
        if let cached = paths[categoryID] { return cached }
        var names: [String] = []
        var current = byID[categoryID]
        var visited: Set<Int> = []
        while let category = current, visited.insert(category.id).inserted {
            names.append(category.name)
            current = category.parentID.flatMap { byID[$0] }
        }
        let value = names.isEmpty ? "未分类" : names.reversed().joined(separator: " › ")
        paths[categoryID] = value
        return value
    }
}