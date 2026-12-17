// swift-tools-version:6.0
import PackageDescription

let package = Package(
    name: "PayvoCheckout",
    // macOS only so `swift test` can run the protocol tests on a Mac; the checkout screen is iOS-only.
    platforms: [.iOS(.v15), .macOS(.v13)],
    products: [
        .library(name: "PayvoCheckout", targets: ["PayvoCheckout"]),
    ],
    targets: [
        .target(name: "PayvoCheckout"),
        .testTarget(name: "PayvoCheckoutTests", dependencies: ["PayvoCheckout"]),
    ]
)
