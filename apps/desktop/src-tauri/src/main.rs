#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod bridge;

use bridge::{BridgeState, Phase1Request, phase1_invoke};
use tauri::{WebviewUrl, webview::NewWindowResponse};

fn main() {
    tauri::Builder::default()
        .manage(BridgeState::for_runtime())
        .invoke_handler(tauri::generate_handler![phase1_invoke])
        .setup(|app| {
            tauri::WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("Aether Hub")
                .inner_size(1360.0, 860.0)
                .min_inner_size(960.0, 640.0)
                .center()
                .devtools(cfg!(debug_assertions))
                .browser_extensions_enabled(false)
                .enable_clipboard_access(false)
                .disable_drag_drop_handler(true)
                .on_navigation(allowed_navigation)
                .on_new_window(|_, _| NewWindowResponse::Deny)
                .on_download(|_, _| false)
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Aether Hub failed to start");
}

fn allowed_navigation(url: &tauri::Url) -> bool {
    let bundled_origin = (url.scheme() == "tauri" && url.host_str() == Some("localhost"))
        || (url.scheme() == "http" && url.host_str() == Some("tauri.localhost"));
    let development_origin = cfg!(debug_assertions)
        && url.scheme() == "http"
        && url.host_str() == Some("127.0.0.1")
        && url.port() == Some(4318);

    bundled_origin || development_origin
}
