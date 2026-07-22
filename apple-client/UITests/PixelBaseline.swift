import CoreGraphics
import Foundation
import ImageIO
import XCTest

/// Compares native UI screenshots in physical pixels against an approved resource.
enum PixelBaseline {
    private static let environment = ProcessInfo.processInfo.environment

    static func verify(
        _ screenshot: XCUIScreenshot,
        named screen: String,
        in testCase: XCTestCase,
        file: StaticString = #filePath,
        line: UInt = #line
    ) {
        let key = [
            environment["SHICAI_PIXEL_BASELINE_DEVICE"] ?? defaultDevice,
            environment["SHICAI_PIXEL_BASELINE_LAYOUT"] ?? "default",
            environment["SHICAI_PIXEL_BASELINE_VARIANT"] ?? "standard",
            screen,
        ].map(slug).joined(separator: "__")
        let actualData = screenshot.pngRepresentation
        let actualAttachment = XCTAttachment(data: actualData, uniformTypeIdentifier: "public.png")
        actualAttachment.name = "baseline-candidate__\(key).png"
        actualAttachment.lifetime = .keepAlways
        testCase.add(actualAttachment)

        if environment["SHICAI_RECORD_PIXEL_BASELINES"] == "1" { return }
        guard let baselineURL = baselineURL(for: key) else {
            if environment["SHICAI_REQUIRE_PIXEL_BASELINES"] == "1" {
                XCTFail("缺少批准像素基线：\(key).png", file: file, line: line)
            }
            return
        }
        guard let baselineData = try? Data(contentsOf: baselineURL),
              let baseline = raster(from: baselineData),
              let actual = raster(from: actualData) else {
            XCTFail("无法解码像素基线或实际截图：\(key)", file: file, line: line)
            return
        }
        guard baseline.width == actual.width, baseline.height == actual.height else {
            XCTFail(
                "像素尺寸不一致：基线 \(baseline.width)×\(baseline.height)，实际 \(actual.width)×\(actual.height)",
                file: file,
                line: line
            )
            return
        }

        let tolerance = UInt8(clamping: Int(environment["SHICAI_PIXEL_CHANNEL_TOLERANCE"] ?? "0") ?? 0)
        let maximumShift = max(0, min(1, Int(environment["SHICAI_PIXEL_MAX_ANCHOR_SHIFT"] ?? "1") ?? 1))
        let maximumChangedRatio = max(0, Double(environment["SHICAI_PIXEL_MAX_CHANGED_RATIO"] ?? "0") ?? 0)
        let comparison = bestComparison(
            baseline: baseline,
            actual: actual,
            channelTolerance: tolerance,
            maximumShift: maximumShift
        )
        guard comparison.changedRatio <= maximumChangedRatio else {
            let baselineAttachment = XCTAttachment(contentsOfFile: baselineURL)
            baselineAttachment.name = "approved-baseline__\(key).png"
            baselineAttachment.lifetime = .keepAlways
            testCase.add(baselineAttachment)
            XCTFail(
                String(
                    format: "像素基线不匹配：%.6f%% 像素变化，最大通道差 %d，锚点偏移 (%d,%d)",
                    comparison.changedRatio * 100,
                    comparison.maximumChannelDifference,
                    comparison.offsetX,
                    comparison.offsetY
                ),
                file: file,
                line: line
            )
            return
        }
    }

    private static var defaultDevice: String {
        #if os(macOS)
        return "macos"
        #else
        return "ios"
        #endif
    }

    private static func baselineURL(for key: String) -> URL? {
        let bundle = Bundle(for: PixelBaselineBundleMarker.self)
        return bundle.url(forResource: key, withExtension: "png", subdirectory: "Baselines")
            ?? bundle.url(forResource: key, withExtension: "png")
    }

    private static func slug(_ value: String) -> String {
        value.lowercased()
            .replacingOccurrences(of: "[^a-z0-9.-]+", with: "-", options: .regularExpression)
            .trimmingCharacters(in: CharacterSet(charactersIn: "-"))
    }

    private static func raster(from data: Data) -> Raster? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { return nil }
        let width = image.width
        let height = image.height
        let bytesPerRow = width * 4
        var pixels = [UInt8](repeating: 0, count: bytesPerRow * height)
        let rendered = pixels.withUnsafeMutableBytes { storage -> Bool in
            guard let context = CGContext(
                data: storage.baseAddress,
                width: width,
                height: height,
                bitsPerComponent: 8,
                bytesPerRow: bytesPerRow,
                space: CGColorSpace(name: CGColorSpace.sRGB)!,
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue
            ) else { return false }
            context.interpolationQuality = .none
            context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
            return true
        }
        return rendered ? Raster(width: width, height: height, pixels: pixels) : nil
    }

    static func bestComparison(
        baseline: Raster,
        actual: Raster,
        channelTolerance: UInt8,
        maximumShift: Int
    ) -> Comparison {
        var best = compare(baseline: baseline, actual: actual, offsetX: 0, offsetY: 0, channelTolerance: channelTolerance)
        guard best.changedPixels > 0, maximumShift > 0 else { return best }
        for offsetY in -maximumShift...maximumShift {
            for offsetX in -maximumShift...maximumShift where offsetX != 0 || offsetY != 0 {
                let candidate = compare(
                    baseline: baseline,
                    actual: actual,
                    offsetX: offsetX,
                    offsetY: offsetY,
                    channelTolerance: channelTolerance
                )
                if candidate.changedRatio < best.changedRatio
                    || (candidate.changedRatio == best.changedRatio && candidate.anchorDistance < best.anchorDistance) {
                    best = candidate
                }
            }
        }
        return best
    }

    private static func compare(
        baseline: Raster,
        actual: Raster,
        offsetX: Int,
        offsetY: Int,
        channelTolerance: UInt8
    ) -> Comparison {
        var changedPixels = 0
        var comparedPixels = 0
        var maximumChannelDifference = 0
        for actualY in 0..<actual.height {
            let baselineY = actualY + offsetY
            for actualX in 0..<actual.width {
                let baselineX = actualX + offsetX
                guard baselineX >= 0, baselineX < baseline.width, baselineY >= 0, baselineY < baseline.height else { continue }
                comparedPixels += 1
                let actualIndex = (actualY * actual.width + actualX) * 4
                let baselineIndex = (baselineY * baseline.width + baselineX) * 4
                var changed = false
                for channel in 0..<4 {
                    let difference = abs(Int(actual.pixels[actualIndex + channel]) - Int(baseline.pixels[baselineIndex + channel]))
                    maximumChannelDifference = max(maximumChannelDifference, difference)
                    if difference > channelTolerance { changed = true }
                }
                if changed { changedPixels += 1 }
            }
        }
        return Comparison(
            changedPixels: changedPixels,
            totalPixels: comparedPixels,
            maximumChannelDifference: maximumChannelDifference,
            offsetX: offsetX,
            offsetY: offsetY
        )
    }
}

private final class PixelBaselineBundleMarker: NSObject {}

struct Raster {
    let width: Int
    let height: Int
    let pixels: [UInt8]
}

struct Comparison {
    let changedPixels: Int
    let totalPixels: Int
    let maximumChannelDifference: Int
    let offsetX: Int
    let offsetY: Int

    var changedRatio: Double { totalPixels > 0 ? Double(changedPixels) / Double(totalPixels) : 1 }
    var anchorDistance: Int { abs(offsetX) + abs(offsetY) }
}
