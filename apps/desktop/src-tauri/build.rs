fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&["phase1_invoke"])),
    )
    .expect("failed to prepare the Aether Hub Tauri build");
}
