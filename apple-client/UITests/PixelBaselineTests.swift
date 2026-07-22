import XCTest

final class PixelBaselineTests: XCTestCase {
    func testExactPixelsPreferZeroAnchorOffset() {
        let image = raster([
            [10, 20, 30],
            [40, 50, 60],
        ])

        let comparison = PixelBaseline.bestComparison(
            baseline: image,
            actual: image,
            channelTolerance: 0,
            maximumShift: 1
        )

        XCTAssertEqual(comparison.changedRatio, 0)
        XCTAssertEqual(comparison.offsetX, 0)
        XCTAssertEqual(comparison.offsetY, 0)
    }

    func testOnePixelAnchorShiftComparesOverlappingPixels() {
        let baseline = raster([
            [10, 20, 30],
            [40, 50, 60],
        ])
        let shifted = raster([
            [20, 30, 99],
            [50, 60, 99],
        ])

        let comparison = PixelBaseline.bestComparison(
            baseline: baseline,
            actual: shifted,
            channelTolerance: 0,
            maximumShift: 1
        )

        XCTAssertEqual(comparison.changedRatio, 0)
        XCTAssertEqual(comparison.offsetX, 1)
        XCTAssertEqual(comparison.offsetY, 0)
        XCTAssertEqual(comparison.totalPixels, 4)
    }

    func testContentDifferenceStillFailsAfterAnchorSearch() {
        let baseline = raster([
            [10, 20, 30],
            [40, 50, 60],
        ])
        let changed = raster([
            [20, 30, 99],
            [50, 61, 99],
        ])

        let comparison = PixelBaseline.bestComparison(
            baseline: baseline,
            actual: changed,
            channelTolerance: 0,
            maximumShift: 1
        )

        XCTAssertGreaterThan(comparison.changedRatio, 0)
    }

    private func raster(_ grayscale: [[UInt8]]) -> Raster {
        let height = grayscale.count
        let width = grayscale.first?.count ?? 0
        let pixels = grayscale.flatMap { row in
            row.flatMap { value in [value, value, value, UInt8.max] }
        }
        return Raster(width: width, height: height, pixels: pixels)
    }
}
