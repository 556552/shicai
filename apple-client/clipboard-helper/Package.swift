// swift-tools-version: 6.0
import PackageDescription

// This isolated package keeps clipboard tests/builds independent of the full Apple client.
let package = Package(
    name: "ShicaiClipboardHelper",
    platforms: [.macOS(.v13)],
    products: [
        .library(name: "ShicaiClipboardCore", targets: ["ShicaiClipboardCore"]),
        .executable(name: "ShicaiClipboardAgent", targets: ["ShicaiClipboardAgent"]),
        .executable(name: "ShicaiClipboardConfig", targets: ["ShicaiClipboardConfig"]),
    ],
    targets: [
        .target(name: "ShicaiClipboardCore"),
        .executableTarget(name: "ShicaiClipboardAgent", dependencies: ["ShicaiClipboardCore"]),
        .executableTarget(name: "ShicaiClipboardConfig", dependencies: ["ShicaiClipboardCore"]),
        .testTarget(name: "ShicaiClipboardCoreTests", dependencies: ["ShicaiClipboardCore"]),
    ],
    swiftLanguageModes: [.v5]
)