import Foundation
import CryptoKit
import XCTest
@testable import ShicaiAppleUI

final class ApplePerformanceTests: XCTestCase {
    private func category(_ id: Int, parent: Int?) -> MaterialCategory {
        MaterialCategory(.object(["id": .number(Double(id)), "name": .string("分类 \(id)"), "parentId": parent.map { .number(Double($0)) } ?? .null]))
    }

    func testCategoryIndexPreservesCyclesOrphansAndAllDescendants() {
        let fixtures = [
            (1...400).map { category($0, parent: $0 == 1 ? nil : 1) },
            (1...60).reversed().map { category($0, parent: $0 == 1 ? nil : $0 - 1) },
            [category(1, parent: 2), category(2, parent: 3), category(3, parent: 1), category(4, parent: 99), category(5, parent: nil)],
        ]
        for categories in fixtures {
            let index = MaterialCategoryIndex(categories)
            for id in categories.map(\.id) + [999] {
                XCTAssertEqual(index.descendantIDs(id), legacyDescendants(id, categories))
                XCTAssertEqual(index.path(id), legacyPath(id, categories))
                XCTAssertEqual(index.path(id), legacyPath(id, categories), "缓存不能改变循环或缺失父节点的路径")
            }
            XCTAssertEqual(index.path(nil), "未分类")
        }
    }

    func testImportSegmentationAndBatchesPreservePayload() {
        let text = " 标题👩🏽‍💻\r\n\r\n# 章节一\n正文 é 中文---第二段\r\n\u{000C}尾页\n"
        let options: [[String: JSONValue]] = [[:], ["mode": .string("blank")], ["mode": .string("separator"), "separator": .string("---")], ["mode": .string("separator"), "separator": .string("")], ["mode": .string("heading")], ["mode": .string("page")], ["mode": .string("fixed"), "maxChars": .number(3)], ["minChars": .number(10)]]
        for split in options {
            let prepared = PreparedDocumentImport(text: text, sourceData: Data(text.utf8), splitOptions: split)
            XCTAssertEqual(prepared.lines, legacySegments(text, split: split))
            XCTAssertEqual(prepared.textBytes, text.utf8.count)
            XCTAssertEqual(prepared.digest, SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined())
        }
        let body = (1...85).map { "行 \($0) " + String(repeating: "文👩🏽‍💻", count: 260) }.joined(separator: "\n")
        let prepared = PreparedDocumentImport(text: body, sourceData: Data(body.utf8), splitOptions: [:])
        let batches = stride(from: 0, to: prepared.lines.count, by: PreparedDocumentImport.batchSize).map {
            prepared.items(start: $0, groupID: 7, fileName: "输入.txt", templateName: "固定模板")
        }
        XCTAssertEqual(batches.map(\.count), [40, 40, 5])
        XCTAssertEqual(batches.flatMap { $0 }, legacyItems(prepared.lines, groupID: 7, fileName: "输入.txt", templateName: "固定模板"))
        XCTAssertTrue(prepared.items(start: 85, groupID: 7, fileName: "输入.txt", templateName: nil).isEmpty)
        XCTAssertEqual(prepared.items(start: 80, groupID: 7, fileName: "输入.txt", templateName: nil).first?["sourceMeta"]?["templateName"], .null)
    }

    func testPerformanceIntegrationDoesNotReturnToMainThreadOrPerRowTraversal() throws {
        let root = ProcessInfo.processInfo.environment["SHICAI_PERFORMANCE_SOURCE_ROOT"].map { URL(fileURLWithPath: $0) }
            ?? URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let store = try String(contentsOf: root.appendingPathComponent("Sources/ShicaiAppleUI/WorkspaceStore.swift"), encoding: .utf8)
        let editor = try String(contentsOf: root.appendingPathComponent("Sources/ShicaiAppleUI/LibraryOrganizationViews.swift"), encoding: .utf8)
        XCTAssertTrue(store.contains("snapshot.categories != oldValue.categories"), "分类缓存必须随快照失效")
        XCTAssertTrue(editor.contains("let excludedParentIDs = invalidParentIDs"))
        XCTAssertFalse(editor.contains("filter { !invalidParentIDs.contains"), "不能在每个候选上再次遍历后代")
        let start = try XCTUnwrap(store.range(of: "public func importDocument("))
        let end = try XCTUnwrap(store.range(of: "public func importImages(", range: start.upperBound..<store.endIndex))
        let importer = String(store[start.lowerBound..<end.lowerBound])
        XCTAssertTrue(importer.contains("let template = activeImportTemplate"))
        XCTAssertTrue(importer.contains("Task.detached(priority: .utility) {\n                PreparedDocumentImport"))
        XCTAssertTrue(importer.contains("prepared.items(start: start"))
        XCTAssertFalse(importer.contains("lines.enumerated().map"), "上传前不得先物化所有条目")
    }

    private func legacyDescendants(_ id: Int, _ categories: [MaterialCategory]) -> Set<Int> {
        var result: Set<Int> = [], pending = [id]
        while let current = pending.popLast() {
            guard result.insert(current).inserted else { continue }
            pending.append(contentsOf: categories.filter { $0.parentID == current }.map(\.id))
        }
        return result
    }

    private func legacyPath(_ id: Int, _ categories: [MaterialCategory]) -> String {
        let byID = Dictionary(uniqueKeysWithValues: categories.map { ($0.id, $0) })
        var names: [String] = [], current = byID[id], visited: Set<Int> = []
        while let category = current, visited.insert(category.id).inserted {
            names.insert(category.name, at: 0)
            current = category.parentID.flatMap { byID[$0] }
        }
        return names.isEmpty ? "未分类" : names.joined(separator: " › ")
    }

    private func legacyItems(_ lines: [String], groupID: Int, fileName: String, templateName: String?) -> [JSONValue] {
        lines.enumerated().map { index, line in
            .object([
                "clientItemId": .string("line-\(index + 1)"), "targetGroupId": .number(Double(groupID)),
                "status": .string("draft"), "itemType": .string("text"), "title": .string(String(line.prefix(80))),
                "textPreview": .string(String(line.prefix(500))), "text": .string(line), "tags": .array([]),
                "sourceMeta": .object(["source": .string("apple-native"), "sourceFileName": .string(fileName),
                    "lineNumber": .number(Double(index + 1)), "templateName": templateName.map { .string($0) } ?? .null]),
                "originalSize": .number(Double(line.utf8.count)), "compressedSize": .number(Double(line.utf8.count)),
                "sortOrder": .number(Double(index)),
            ])
        }
    }

    private func legacySegments(_ text: String, split: [String: JSONValue]) -> [String] {
        let normalized = text.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
        let mode = split.string("mode", default: "auto")
        let raw: [String]
        switch mode {
        case "blank":
            raw = normalized.components(separatedBy: "\n\n")
        case "separator":
            let separator = split.string("separator", default: "---")
            raw = separator.isEmpty ? normalized.components(separatedBy: .newlines) : normalized.components(separatedBy: separator)
        case "page":
            raw = normalized.components(separatedBy: "\u{000C}")
        case "heading":
            var sections: [String] = []
            var current: [String] = []
            for line in normalized.components(separatedBy: .newlines) {
                if line.trimmingCharacters(in: .whitespaces).hasPrefix("#"), !current.isEmpty {
                    sections.append(current.joined(separator: "\n"))
                    current = []
                }
                current.append(line)
            }
            if !current.isEmpty { sections.append(current.joined(separator: "\n")) }
            raw = sections
        case "fixed":
            let maximum = max(1, split.int("maxChars", default: 2_000))
            var chunks: [String] = []
            var start = normalized.startIndex
            while start < normalized.endIndex {
                let end = normalized.index(start, offsetBy: maximum, limitedBy: normalized.endIndex) ?? normalized.endIndex
                chunks.append(String(normalized[start..<end]))
                start = end
            }
            raw = chunks
        default:
            raw = normalized.components(separatedBy: .newlines)
        }
        let minimum = max(0, split.int("minChars"))
        return raw.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty && $0.count >= minimum }
    }
}