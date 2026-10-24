fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "dashboard_overview",
            "memory_get",
            "memory_trace",
            "receipt_get",
        ]),
    ))
    .expect("valid least-privilege transport manifest");
}
