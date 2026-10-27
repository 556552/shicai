import AppKit
import Foundation
import ImageIO
import UniformTypeIdentifiers

public struct NativeClipboardItem: Codable, Sendable {
    public var representations: [String: Data]
    public init(_ representations: [String: Data]) { self.representations = representations }
}
public struct NativeClipboardSnapshot: Codable, Sendable {
    public var changeCount: Int
    public var items: [NativeClipboardItem]
    public var sourceApp: String?
    public var eventId = UUID().uuidString.lowercased()
    public var capturedAt = helperISODate()
    public init(changeCount: Int, items: [NativeClipboardItem], sourceApp: String? = nil) { self.changeCount = changeCount; self.items = items; self.sourceApp = sourceApp }
}

public enum NativeClipboardConversion {
    public static let representations: [(String, String)] = [
        ("public.utf8-plain-text", "text/plain"), ("public.utf16-plain-text", "text/plain;charset=utf-16"),
        ("public.html", "text/html"), ("public.rtf", "text/rtf"), ("com.apple.flat-rtfd", "application/rtfd"),
        ("com.compuserve.gif", "image/gif"), ("public.gif", "image/gif"),
        ("public.png", "image/png"), ("public.jpeg", "image/jpeg"), ("public.tiff", "image/tiff"),
        ("public.heic", "image/heic"), ("org.webmproject.webp", "image/webp"), ("public.webp", "image/webp"),
    ]
    public static func convert(_ snapshot: NativeClipboardSnapshot, preferences: HelperPreferences, protectedSecrets: [String] = []) throws -> HelperCapture? {
        var originals: [HelperSourcePart] = [], images: [HelperImage] = [], warnings: [String] = []
        var plain: [String] = [], html: [String] = []
        let mime = Dictionary(uniqueKeysWithValues: representations)
        var total = 0
        for (index, item) in snapshot.items.enumerated() {
            let allowed = item.representations.filter { type, _ in
                if type.contains("plain-text") { return preferences.includeText }
                if ["public.html", "public.rtf", "com.apple.flat-rtfd"].contains(type) { return preferences.includeRichText }
                return preferences.includeImages
            }
            for type in allowed.keys.sorted() {
                guard let bytes = allowed[type], let contentType = mime[type] else { continue }
                total += bytes.count
                guard total <= preferences.maxRecordBytes, originals.count < 32 else { throw ClipboardHelperError.rejected("当前内容的原始格式超过容量，未静默删减原文。请在设置调整容量或取消不需要的类型后明确重读。") }
                originals.append(HelperSourcePart(mimeType: contentType, data: bytes, itemIndex: index, nativeType: type))
            }
            let nativePlain = allowed["public.utf8-plain-text"].flatMap { String(data: $0, encoding: .utf8) }
                ?? allowed["public.utf16-plain-text"].flatMap { String(data: $0, encoding: .utf16) }
            if let nativePlain { plain.append(nativePlain) }
            var attributed: NSAttributedString?
            if let rtfd = allowed["com.apple.flat-rtfd"] { attributed = try? NSAttributedString(data: rtfd, options: [.documentType: NSAttributedString.DocumentType.rtfd], documentAttributes: nil) }
            if attributed == nil, let rtf = allowed["public.rtf"] { attributed = try? NSAttributedString(data: rtf, options: [.documentType: NSAttributedString.DocumentType.rtf], documentAttributes: nil) }
            if nativePlain == nil, let attributed { plain.append(attributed.string.replacingOccurrences(of: "\u{fffc}", with: "")) }
            var itemHTML: String?
            if let bytes = allowed["public.html"], let text = String(data: bytes, encoding: .utf8) ?? String(data: bytes, encoding: .utf16) {
                itemHTML = text
                if nativePlain == nil && attributed == nil {
                    // Importing arbitrary HTML through AppKit may fetch remote resources. The web
                    // normalizer renders this preserved HTML; the helper does not browse its URLs.
                    warnings.append("剪贴板未提供纯文本，原始 HTML 将由网页整理为正文。")
                }
            } else if let attributed {
                do { itemHTML = try richHTML(attributed, preferences: preferences) }
                catch { warnings.append("RTF/RTFD 的阅读格式转换未完成：\(error.localizedDescription)。二进制原文仍完整保留，可导出查看。") }
            } else if allowed["public.rtf"] != nil || allowed["com.apple.flat-rtfd"] != nil {
                warnings.append("系统未能解析富文本。二进制原文已保留；当前预览可能仅有纯文本。")
            }
            // Each derived preview keeps its item boundary so HTML-only, plain-only and RTF
            // items can be normalized in order without treating aggregate MIME strings as peers.
            if let itemHTML {
                html.append(itemHTML)
                originals.append(HelperSourcePart(mimeType: "text/html", data: Data(itemHTML.utf8), role: "derived", itemIndex: index))
            } else if nativePlain == nil, let attributed {
                let text = attributed.string.replacingOccurrences(of: "\u{fffc}", with: "")
                originals.append(HelperSourcePart(mimeType: "text/plain", data: Data(text.utf8), role: "derived", itemIndex: index))
            }
            // Representations within one item describe one image; retry another format only
            // when the preferred bytes cannot be read, and retain distinct subsequent items.
            for type in ["public.png", "public.jpeg", "com.compuserve.gif", "public.gif", "org.webmproject.webp", "public.webp", "public.tiff", "public.heic"] {
                guard let bytes = allowed[type] else { continue }
                do {
                    try validateImage(bytes, preferences: preferences)
                    if ["public.png", "public.jpeg", "com.compuserve.gif", "public.gif", "org.webmproject.webp", "public.webp"].contains(type) {
                        images.append(HelperImage(fileName: "clipboard-\(index + 1).\(type == "public.png" ? "png" : type == "public.jpeg" ? "jpg" : type.contains("gif") ? "gif" : "webp")", mimeType: mime[type]!, data: bytes))
                    } else {
                        images.append(HelperImage(fileName: "clipboard-\(index + 1)-preview.png", mimeType: "image/png", data: try derivedPNG(bytes, preferences: preferences)))
                        warnings.append("\(type == "public.tiff" ? "TIFF" : "HEIC") 的 PNG 用于阅读预览，原始图片另以二进制原文完整保留。")
                    }
                    break
                } catch { warnings.append("图片预览未转换：\(error.localizedDescription)。原始图片仍保留在来源工件中。") }
            }
        }
        guard !originals.isEmpty else { return nil }
        let originalPlain = plain.joined(separator: "\n\n")
        let htmlText = html.isEmpty ? nil : html.joined(separator: "\n<hr>\n")
        // Pairing codes and our credentials must not re-enter the capture stream.
        if protectedSecrets.filter({ $0.count >= 8 }).contains(where: { originalPlain.contains($0) || htmlText?.contains($0) == true }) { return nil }
        guard originals.count <= 32 else { throw ClipboardHelperError.rejected("原始与派生格式数量超过上限，快照保留，可调整类型后恢复") }
        let record = HelperCapture(capturedAt: snapshot.capturedAt, plainText: originalPlain, html: htmlText, sourceApp: snapshot.sourceApp, parts: originals, images: images, warnings: Array(Set(warnings)).sorted())
        guard try helperEncoder().encode(record).count <= preferences.maxRecordBytes else { throw ClipboardHelperError.rejected("原文与预览转换后的总容量过大，本次未入队，旧记录仍保留。") }
        return record
    }
    private static func validateImage(_ bytes: Data, preferences: HelperPreferences) throws {
        guard let source = CGImageSourceCreateWithData(bytes as CFData, nil), CGImageSourceGetCount(source) > 0,
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = (properties[kCGImagePropertyPixelWidth] as? NSNumber)?.intValue,
              let height = (properties[kCGImagePropertyPixelHeight] as? NSNumber)?.intValue,
              width > 0, height > 0, width <= preferences.maxImagePixels / height
        else { throw ClipboardHelperError.rejected("图片无法识别或像素超过安全限制") }
    }
    private static func derivedPNG(_ bytes: Data, preferences: HelperPreferences) throws -> Data {
        try validateImage(bytes, preferences: preferences)
        guard let source = CGImageSourceCreateWithData(bytes as CFData, nil),
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceThumbnailMaxPixelSize: preferences.maxDerivedImageDimension, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceShouldCacheImmediately: false] as CFDictionary)
        else { throw ClipboardHelperError.rejected("图片预览无法生成") }
        let output = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(output, UTType.png.identifier as CFString, 1, nil) else { throw ClipboardHelperError.rejected("PNG 编码器不可用") }
        CGImageDestinationAddImage(destination, image, nil)
        guard CGImageDestinationFinalize(destination), output.length <= preferences.maxRecordBytes else { throw ClipboardHelperError.rejected("PNG 预览超过容量") }
        return output as Data
    }
    private static func richHTML(_ attributed: NSAttributedString, preferences: HelperPreferences) throws -> String {
        let edited = NSMutableAttributedString(attributedString: attributed)
        var attachments: [(NSRange, String, Data)] = []
        var conversionError: Error?
        attributed.enumerateAttribute(.attachment, in: NSRange(location: 0, length: attributed.length)) { value, range, _ in
            guard let attachment = value as? NSTextAttachment else { return }
            guard preferences.includeImages else { conversionError = ClipboardHelperError.rejected("RTFD 包含图片，当前关闭了图片类型，未发布不完整预览"); return }
            guard let bytes = attachment.fileWrapper?.regularFileContents ?? attachment.image?.tiffRepresentation else { conversionError = ClipboardHelperError.rejected("RTFD 附件没有可读取的原始字节"); return }
            do { attachments.append((range, "SHICAIATTACHMENT\(attachments.count)TOKEN", try derivedPNG(bytes, preferences: preferences))) }
            catch { conversionError = error }
        }
        if let conversionError { throw conversionError }
        for (range, token, _) in attachments.reversed() { edited.replaceCharacters(in: range, with: token) }
        let bytes = try edited.data(from: NSRange(location: 0, length: edited.length), documentAttributes: [.documentType: NSAttributedString.DocumentType.html])
        guard var html = String(data: bytes, encoding: .utf8) else { throw ClipboardHelperError.rejected("系统 HTML 编码无效") }
        for (_, token, png) in attachments { html = html.replacingOccurrences(of: token, with: "<img src=\"data:image/png;base64,\(png.base64EncodedString())\" alt=\"RTFD 附件\">") }
        guard !html.contains("file://") else { throw ClipboardHelperError.rejected("系统转换包含本机文件引用，未上传该预览") }
        return html
    }
}