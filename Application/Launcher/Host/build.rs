//! Builds the C++23 native core with CMake, compiles the CXX bridge against it and runs Tauri's build
//! step. See <https://cxx.rs/build/cargo.html>.

use std::env;
use std::path::PathBuf;

fn main() {
    let manifest = PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("Cargo sets CARGO_MANIFEST_DIR"));
    let native = manifest.join("../Native");
    let target = env::var("TARGET").expect("Cargo sets TARGET");
    let msvc = target.contains("msvc");

    // The core is always built optimised so that its C runtime matches Rust's on MSVC.
    let installed = cmake::Config::new(&native)
        .profile("Release")
        .define("BEDFORM_NATIVE_TESTS", "OFF")
        .define("BEDFORM_NATIVE_AGENT", "OFF")
        .build();
    println!(
        "cargo:rustc-link-search=native={}",
        installed.join("lib").display()
    );
    println!("cargo:rustc-link-lib=static=bedform_launcher_core");
    println!("cargo:rustc-link-lib=static=bedform_sqlite");
    if !msvc && !target.contains("apple") {
        println!("cargo:rustc-link-lib=dylib=m");
    }

    // The bridge sees only the dependency-free public header Core.hpp.
    let mut bridge = cxx_build::bridge("src/bridge.rs");
    bridge
        .file("Bridge/Bridge.cpp")
        .include("Bridge")
        .include(native.join("Include"));
    if msvc {
        bridge
            .flag("/std:c++latest")
            .flag("/Zc:__cplusplus")
            .flag("/permissive-")
            .flag("/utf-8");
    } else {
        bridge.std("c++23");
    }
    bridge.compile("bedform_launcher_bridge");

    for watched in [
        "src/bridge.rs",
        "Bridge/Bridge.cpp",
        "Bridge/Bridge.hpp",
        "../Native/CMakeLists.txt",
        "../Native/Cmake",
        "../Native/Include",
        "../Native/Source",
        "../package.json",
        // `tauri_build` embeds icons/icon.ico as the executable's icon resource, from which the
        // window icons are loaded, but does not watch it.
        "icons",
    ] {
        println!("cargo:rerun-if-changed={watched}");
    }

    tauri_build::build();
}
