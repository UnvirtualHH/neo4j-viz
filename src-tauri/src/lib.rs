// The desktop app is the web app in a native window: no commands, no
// plugins. The page talks to Neo4j over WebSocket just as in a browser.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running the app");
}
