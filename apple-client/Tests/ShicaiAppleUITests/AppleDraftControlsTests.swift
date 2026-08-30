import XCTest
@testable import ShicaiAppleUI

final class AppleDraftControlsTests: XCTestCase {
    func testIndexedTextsUseUniqueLightweightIdentifiers() {
        let items = indexedTexts(["重复内容", "重复内容"])

        XCTAssertEqual(items.map(\.id), [0, 1])
        XCTAssertEqual(items.map(\.value), ["重复内容", "重复内容"])
    }

    func testIndexedTextIdentityDoesNotCopyOrDependOnContent() {
        let original = indexedTexts([String(repeating: "很长的正文", count: 10_000)])
        let replacement = indexedTexts(["更新后的正文"])

        XCTAssertEqual(original[0].id, replacement[0].id)
        XCTAssertEqual(replacement[0].value, "更新后的正文")
    }
}