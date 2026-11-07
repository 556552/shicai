// swift-tools-version: 6.0
import PackageDescription

// Build the keyboard companion independently from the retired native clients.
let package = Package(
    name: "ShicaiKeyboardHelper",
    platforms: [.macOS(.v13)],
    products: [
        .executable(name: "ShicaiKeyboardAgent", targets: ["ShicaiKeyboardAgent"]),
        .executable(name: "ShicaiKeyboardConfig", targets: ["ShicaiKeyboardConfig"]),
    ],
    targets: [
        .target(name: "ShicaiKeyboardCore"),
        .executableTarget(name: "ShicaiKeyboardAgent", dependencies: ["ShicaiKeyboardCore"]),
        .executableTarget(name: "ShicaiKeyboardConfig", dependencies: ["ShicaiKeyboardCore"]),
        .testTarget(name: "ShicaiKeyboardCoreTests", dependencies: ["ShicaiKeyboardCore"]),
    ],
    swiftLanguageModes: [.v5]
)