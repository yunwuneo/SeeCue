fn main() {
    tauri_build::build();

    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/desktop/macos_glass.m");
        cc::Build::new()
            .file("src/desktop/macos_glass.m")
            .flag("-fobjc-arc")
            .compile("nm_macos_glass");
        println!("cargo:rustc-link-lib=framework=AppKit");
    }
}
