import Foundation
import CryptoKit

/// 纯值准备器供后台任务使用，避免在 MainActor 物化整批导入 payload。
struct PreparedDocumentImport: Sendable {
    static let batchSize = 40
    let lines: [String]
    let digest: String
    let textBytes: Int

    init(text: String, sourceData: Data, splitOptions: [String: JSONValue]) {
        lines = Self.segments(text, split: splitOptions)
        digest = SHA256.hash(data: sourceData).map { String(format: "%02x", $0) }.joined()
        textBytes = text.utf8.count
    }

    func items(start: Int, groupID: Int, fileName: String, templateName: String?) -> [JSONValue] {
        let end = min(lines.count, start + Self.batchSize)
        guard start >= 0, start < end else { return [] }
        return (start..<end).map { index in
            let line = lines[index]
            let bytes = Double(line.utf8.count)
            return .object([
                "clientItemId": .string("line-\(index + 1)"),
                "targetGroupId": .number(Double(groupID)),
                "status": .string("draft"),
                "itemType": .string("text"),
                "title": .string(String(line.prefix(80))),
                "textPreview": .string(String(line.prefix(500))),
                "text": .string(line),
                "tags": .array([]),
                "sourceMeta": .object([
                    "source": .string("apple-native"),
                    "sourceFileName": .string(fileName),
                    "lineNumber": .number(Double(index + 1)),
                    "templateName": templateName.map { .string($0) } ?? .null,
                ]),
                "originalSize": .number(bytes),
                "compressedSize": .number(bytes),
                "sortOrder": .number(Double(index)),
            ])
        }
    }

    static func segments(_ text: String, split: [String: JSONValue]) -> [String] {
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