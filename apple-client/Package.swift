// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "ShicaiApple",
    defaultLocalization: "zh-Hans",
    platforms: [
        .macOS(.v13),
        .iOS(.v16),
        .watchOS(.v10),
    ],
    products: [
        .library(name: "ShicaiFeedbackWatchCore", targets: ["ShicaiFeedbackWatchCore"]),
        .library(name: "ShicaiAppleUI", targets: ["ShicaiAppleUI"]),
        .executable(name: "ShicaiMac", targets: ["ShicaiMac"]),
    ],
    targets: [
        .target(
            name: "ShicaiFeedbackWatchCore"
        ),
        .target(
            name: "ShicaiAppleUI",
            dependencies: ["ShicaiFeedbackWatchCore"],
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
        .testTarget(
            name: "ShicaiFeedbackWatchCoreTests",
            dependencies: ["ShicaiFeedbackWatchCore"]
        ),
    ],
    swiftLanguageModes: [.v5]
)
