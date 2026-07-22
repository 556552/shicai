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
            resources: [.process("Resources")],
            swiftSettings: [.unsafeFlags(["-swift-version", "5"])]
        ),
        .executableTarget(
            name: "ShicaiMac",
            dependencies: ["ShicaiAppleUI"],
            swiftSettings: [.unsafeFlags(["-swift-version", "5"])]
        ),
        .testTarget(
            name: "ShicaiAppleUITests",
            dependencies: ["ShicaiAppleUI"],
            resources: [.process("Resources")],
            swiftSettings: [.unsafeFlags(["-swift-version", "5"])]
        ),
    ]
)
