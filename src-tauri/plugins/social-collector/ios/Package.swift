// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "tauri-plugin-social-collector",
    platforms: [
        .iOS(.v17)
    ],
    products: [
        .library(
            name: "tauri-plugin-social-collector",
            type: .static,
            targets: ["tauri-plugin-social-collector"]
        )
    ],
    dependencies: [
        .package(name: "Tauri", path: "../.tauri/tauri-api")
    ],
    targets: [
        .target(
            name: "tauri-plugin-social-collector",
            dependencies: [
                .byName(name: "Tauri")
            ],
            path: "Sources"
        )
    ]
)
