import Foundation
import ImageIO
import XCTest
@testable import ShicaiAppleUI

@MainActor
final class GenerationPresentationMediaTests: XCTestCase {
    func testThirteenthCardAndFifthAssetLoadOnlyWhenRequested() async throws {
        var detailRequests: [Int] = []
        var imageRequests: [String] = []
        let media = GenerationPresentationMedia(
            loadAssets: { id in
                detailRequests.append(id)
                return (1...5).map { self.asset(itemID: id, index: $0) }
            },
            loadResource: { path in
                imageRequests.append(path)
                return Data(path.utf8)
            }
        )

        XCTAssertTrue(detailRequests.isEmpty)
        var lastAssets: [MaterialAsset] = []
        for id in 1...13 { lastAssets = try await media.assets(for: item(id)) }
        XCTAssertEqual(detailRequests, Array(1...13))
        XCTAssertEqual(lastAssets.map(\.id), [1301, 1302, 1303, 1304, 1305])
        XCTAssertTrue(imageRequests.isEmpty, "加载卡片详情不应下载离屏图片")

        let fifth = try await media.data(for: lastAssets[4])
        XCTAssertEqual(fifth, Data("/thumb/13/5.png".utf8))
        XCTAssertEqual(imageRequests, ["/thumb/13/5.png"])
        let fifthAgain = try await media.data(for: lastAssets[4])
        XCTAssertEqual(fifthAgain, fifth)
        XCTAssertEqual(imageRequests.count, 1)
    }

    func testPresentationImagesPreferOriginalAndFallBackToThumbnail() async throws {
        var imageRequests: [String] = []
        let png = try imageData(width: 32, height: 16)
        let media = GenerationPresentationMedia(
            loadAssets: { _ in [] },
            loadResource: { path in
                imageRequests.append(path)
                if path == "/image/1/1.png" { return png }
                throw BackendClientError.invalidResponse
            }
        )

        let source = asset(itemID: 1, index: 1)
        let original = try await media.image(for: source, pixelSize: CGSize(width: 32, height: 16))
        XCTAssertEqual(original.width, 32)
        XCTAssertEqual(original.height, 16)
        XCTAssertEqual(imageRequests, ["/image/1/1.png"])

        let fallbackMedia = GenerationPresentationMedia(
            loadAssets: { _ in [] },
            loadResource: { path in
                imageRequests.append(path)
                if path == "/thumb/1/1.png" { return png }
                throw BackendClientError.invalidResponse
            }
        )
        let fallback = try await fallbackMedia.image(for: source, pixelSize: CGSize(width: 32, height: 16))
        XCTAssertEqual(fallback.width, 32)
        XCTAssertEqual(imageRequests, ["/image/1/1.png", "/image/1/1.png", "/thumb/1/1.png"])
    }

    func testUndecodableOriginalFallsBackToValidThumbnail() async throws {
        var requests: [String] = []
        let png = try imageData(width: 24, height: 12)
        let media = GenerationPresentationMedia(loadAssets: { _ in [] }, loadResource: { path in
            requests.append(path)
            return path.hasPrefix("/image/") ? Data("not an image".utf8) : png
        })
        let image = try await media.image(for: asset(itemID: 1, index: 1), pixelSize: CGSize(width: 24, height: 12))
        XCTAssertEqual(image.width, 24)
        XCTAssertEqual(image.height, 12)
        XCTAssertEqual(requests, ["/image/1/1.png", "/thumb/1/1.png"])
    }

    func testPreparedImageHonorsDisplayPixelsAndDecodedBudget() async throws {
        let png = try imageData(width: 400, height: 200)
        let media = GenerationPresentationMedia(loadAssets: { _ in [] }, loadResource: { _ in png })
        let image = try await media.image(for: asset(itemID: 1, index: 1), pixelSize: CGSize(width: 80, height: 40))
        XCTAssertEqual(image.width, 80)
        XCTAssertEqual(image.height, 40)
        let bounded = GenerationPresentationMedia(maximumDecodedImagePixels: 2_000, maximumDecodedImageDimension: 48, loadAssets: { _ in [] }, loadResource: { _ in png })
        let boundedImage = try await bounded.image(for: asset(itemID: 1, index: 1), pixelSize: CGSize(width: 800, height: 400))
        XCTAssertLessThanOrEqual(boundedImage.width * boundedImage.height, 2_000)
        XCTAssertLessThanOrEqual(max(boundedImage.width, boundedImage.height), 48)
    }

    func testImageInvalidationRejectsPreparedLateResponse() async throws {
        let started = expectation(description: "图片准备已开始")
        let png = try imageData(width: 24, height: 12)
        let media = GenerationPresentationMedia(
            prepareImage: { data, size, sourcePixels, pixels, dimension in
                started.fulfill()
                try await Task.sleep(nanoseconds: 80_000_000)
                return try await GenerationPresentationMedia.downsampleImage(data, pixelSize: size, maximumSourcePixels: sourcePixels, maximumPixels: pixels, maximumDimension: dimension)
            },
            loadAssets: { _ in [] }, loadResource: { _ in png }
        )
        let pending = Task { try await media.image(for: asset(itemID: 1, index: 1), pixelSize: CGSize(width: 24, height: 12)) }
        await fulfillment(of: [started], timeout: 1)
        media.invalidate()
        do {
            _ = try await pending.value
            XCTFail("图片准备期间结果变化不能返回旧图")
        } catch is CancellationError { }
    }

    func testSourcePixelBudgetFallsBackBeforeDecodingOversizedOriginal() async throws {
        let original = try imageData(width: 400, height: 200)
        let thumbnail = try imageData(width: 40, height: 20)
        let media = GenerationPresentationMedia(maximumSourceImagePixels: 10_000, loadAssets: { _ in [] }, loadResource: { path in
            path.hasPrefix("/image/") ? original : thumbnail
        })
        let image = try await media.image(for: asset(itemID: 1, index: 1), pixelSize: CGSize(width: 80, height: 40))
        XCTAssertEqual(image.width, 40)
        XCTAssertEqual(image.height, 20)
    }

    func testCancelledResourceDoesNotRequestThumbnail() async throws {
        var requests: [String] = []
        let media = GenerationPresentationMedia(loadAssets: { _ in [] }, loadResource: { path in
            requests.append(path)
            throw URLError(.cancelled)
        })
        do {
            _ = try await media.image(for: asset(itemID: 1, index: 1), pixelSize: CGSize(width: 24, height: 12))
            XCTFail("已取消的原图请求不能继续缩略图请求")
        } catch is CancellationError { }
        XCTAssertEqual(requests, ["/image/1/1.png"])
    }

    func testCacheLimitsEvictOlderEntriesWithoutHidingTheirContent() async throws {
        var detailRequests: [Int] = []
        var imageRequests: [String] = []
        let media = GenerationPresentationMedia(
            maximumCachedItems: 2,
            maximumCachedImageBytes: 6,
            loadAssets: { id in
                detailRequests.append(id)
                return [self.asset(itemID: id, index: 1)]
            },
            loadResource: { path in
                imageRequests.append(path)
                return Data([1, 2, 3, 4])
            }
        )
        for id in [1, 2, 1, 3, 2] { _ = try await media.assets(for: item(id)) }
        XCTAssertEqual(detailRequests, [1, 2, 3, 2])
        for id in [1, 2, 1] { _ = try await media.data(for: asset(itemID: id, index: 1)) }
        XCTAssertEqual(imageRequests, ["/thumb/1/1.png", "/thumb/2/1.png", "/thumb/1/1.png"])
    }

    func testInvalidationRejectsLateDetailsAndDoesNotCacheThem() async throws {
        let started = expectation(description: "详情请求已开始")
        var response: CheckedContinuation<[MaterialAsset], Never>?
        var requests = 0
        let media = GenerationPresentationMedia(
            loadAssets: { _ in
                requests += 1
                if requests == 1 {
                    return await withCheckedContinuation {
                        response = $0
                        started.fulfill()
                    }
                }
                return [self.asset(itemID: 13, index: 5)]
            },
            loadResource: { _ in Data() }
        )
        let pending = Task { try await media.assets(for: item(13)) }
        await fulfillment(of: [started], timeout: 1)
        media.invalidate()
        response?.resume(returning: [asset(itemID: 13, index: 1)])
        do {
            _ = try await pending.value
            XCTFail("换结果后不能返回旧详情")
        } catch is CancellationError { }
        let refreshed = try await media.assets(for: item(13))
        XCTAssertEqual(refreshed.map(\.id), [1305])
        XCTAssertEqual(requests, 2)
    }

    func testInvalidationRejectsLateImagesAndDoesNotCacheThem() async throws {
        let started = expectation(description: "图片请求已开始")
        var response: CheckedContinuation<Data, Never>?
        var requests = 0
        let media = GenerationPresentationMedia(
            loadAssets: { _ in [] },
            loadResource: { _ in
                requests += 1
                if requests == 1 {
                    return await withCheckedContinuation {
                        response = $0
                        started.fulfill()
                    }
                }
                return Data([2])
            }
        )
        let pending = Task { try await media.data(for: asset(itemID: 13, index: 5)) }
        await fulfillment(of: [started], timeout: 1)
        media.invalidate()
        response?.resume(returning: Data([1]))
        do {
            _ = try await pending.value
            XCTFail("换连接或结果后不能返回旧图片")
        } catch is CancellationError { }
        let refreshed = try await media.data(for: asset(itemID: 13, index: 5))
        XCTAssertEqual(refreshed, Data([2]))
        XCTAssertEqual(requests, 2)
    }

    func testCancelledViewDoesNotCacheAnUncancellableLateResponse() async throws {
        let started = expectation(description: "图片请求已开始")
        var response: CheckedContinuation<Data, Never>?
        var requests = 0
        let media = GenerationPresentationMedia(
            loadAssets: { _ in [] },
            loadResource: { _ in
                requests += 1
                if requests == 1 {
                    return await withCheckedContinuation {
                        response = $0
                        started.fulfill()
                    }
                }
                return Data([2])
            }
        )
        let pending = Task { try await media.data(for: asset(itemID: 1, index: 1)) }
        await fulfillment(of: [started], timeout: 1)
        pending.cancel()
        response?.resume(returning: Data([1]))
        do {
            _ = try await pending.value
            XCTFail("视图离开后不能返回已取消请求的图片")
        } catch is CancellationError { }
        let refreshed = try await media.data(for: asset(itemID: 1, index: 1))
        XCTAssertEqual(refreshed, Data([2]))
        XCTAssertEqual(requests, 2)
    }

    func testTextSkipsRequestsAndMissingThumbnailUsesOriginalPath() async throws {
        var imageRequests: [String] = []
        let media = GenerationPresentationMedia(
            maximumCachedImageBytes: 1,
            loadAssets: { _ in
                XCTFail("纯文本不应请求媒体详情")
                return []
            },
            loadResource: { path in
                imageRequests.append(path)
                return Data([1, 2])
            }
        )
        let textAssets = try await media.assets(for: MaterialItem(.object([
            "id": .number(1), "itemType": .string("text"), "assetCount": .number(0),
        ])))
        XCTAssertTrue(textAssets.isEmpty)
        let original = MaterialAsset(.object(["id": .number(1), "url": .string("/original.png")]))
        _ = try await media.data(for: original)
        _ = try await media.data(for: original)
        XCTAssertEqual(imageRequests, ["/original.png", "/original.png"], "超过缓存预算的图片仍应展示，但不驻留缓存")
    }

    func testRetryRefetchesEmptyDetailsAndReplacesInvalidImageData() async throws {
        var detailRequests = 0
        var imageRequests = 0
        let media = GenerationPresentationMedia(
            loadAssets: { _ in
                detailRequests += 1
                return detailRequests == 1 ? [] : [self.asset(itemID: 1, index: 1)]
            },
            loadResource: { _ in
                imageRequests += 1
                return Data([UInt8(imageRequests)])
            }
        )
        let initial = try await media.assets(for: item(1))
        let retried = try await media.assets(for: item(1))
        XCTAssertTrue(initial.isEmpty)
        XCTAssertEqual(retried.count, 1)
        _ = try await media.data(for: retried[0])
        let reloaded = try await media.data(for: retried[0], reload: true)
        let cached = try await media.data(for: retried[0])
        XCTAssertEqual(reloaded, Data([2]))
        XCTAssertEqual(cached, reloaded)
        XCTAssertEqual(imageRequests, 2)
    }

    func testGenericPreviewCandidatesFallBackOnDecodeFailureAndRetryBothFailures() async throws {
        let png = try imageData(width: 24, height: 12)
        var requests: [String] = []
        var repaired = false
        let media = GenerationPresentationMedia(loadAssets: { _ in [] }, loadResource: { path in
            requests.append(path)
            if path == "/thumb.png", repaired { return png }
            return Data("invalid image".utf8)
        })
        do {
            _ = try await media.image(paths: ["/original.png", "/thumb.png"], pixelSize: CGSize(width: 24, height: 12))
            XCTFail("两个候选均损坏时应返回失败供视图重试")
        } catch BackendClientError.invalidResponse { }
        repaired = true
        let recovered = try await media.image(paths: ["/original.png", "/thumb.png"], pixelSize: CGSize(width: 24, height: 12), reload: true)
        XCTAssertEqual(recovered.width, 24)
        XCTAssertEqual(requests, ["/original.png", "/thumb.png", "/original.png", "/thumb.png"])
    }

    func testGenericThumbnailLoadsSeventeenthVisibleCardOnlyOnDemand() async throws {
        let png = try imageData(width: 24, height: 12)
        var requests: [String] = []
        let media = GenerationPresentationMedia(loadAssets: { _ in [] }, loadResource: { path in
            requests.append(path)
            return png
        })
        XCTAssertTrue(requests.isEmpty)
        _ = try await media.image(paths: ["/thumb/17.png", "/original/17.png"], pixelSize: CGSize(width: 24, height: 12))
        XCTAssertEqual(requests, ["/thumb/17.png"], "任意可见卡片可加载缩略图，无固定前 16 张截断，也不下载原图")
    }

    private func imageData(width: Int, height: Int) throws -> Data {
        let context = try XCTUnwrap(CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        context.setFillColor(CGColor(red: 0.2, green: 0.4, blue: 0.8, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: width, height: height))
        let image = try XCTUnwrap(context.makeImage())
        let data = NSMutableData()
        let destination = try XCTUnwrap(CGImageDestinationCreateWithData(data, "public.png" as CFString, 1, nil))
        CGImageDestinationAddImage(destination, image, nil)
        XCTAssertTrue(CGImageDestinationFinalize(destination))
        return data as Data
    }

    private func item(_ id: Int) -> MaterialItem {
        MaterialItem(.object([
            "id": .number(Double(id)), "itemType": .string("gallery"), "assetCount": .number(5),
        ]))
    }

    private func asset(itemID: Int, index: Int) -> MaterialAsset {
        MaterialAsset(.object([
            "id": .number(Double(itemID * 100 + index)), "itemId": .number(Double(itemID)),
            "thumbnailUrl": .string("/thumb/\(itemID)/\(index).png"),
            "url": .string("/image/\(itemID)/\(index).png"),
        ]))
    }
}