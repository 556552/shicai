// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "ShicaiApple",
    defaultLocalization: "zh-Hans",
    platforms: [
        .macOS(.v13),
        .iOS(.v16),
    ],
    products: [
        .library(name: "ShicaiAppleUI", targets: ["ShicaiAppleUI"]),
        .executable(name: "ShicaiMac", targets: ["ShicaiMac"]),
    ],
    targets: [
        .target(
            name: "ShicaiAppleUI",
            resources: [.process("Resources")]
        ),
        .executableTarget(
            name: "ShicaiMac",
            dependencies: ["ShicaiAppleUI"]
        ),
        .testTarget(
            name: "ShicaiAppleUITests",
            dependencies: ["ShicaiAppleUI"],
            resources: [.process("Resources")]
        ),
    ],
    swiftLanguageModes: [.v5]
)
