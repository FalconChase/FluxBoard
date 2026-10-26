use std::sync::Mutex;
use tauri::{Emitter, Manager};

/// The `.fbd` path (if any) the app was launched with -- e.g. a double-
/// clicked project file in Windows Explorer.
struct LaunchFbd(Mutex<Option<String>>);

fn fbd_arg<I: IntoIterator<Item = String>>(args: I) -> Option<String> {
  args
    .into_iter()
    .skip(1)
    .find(|a| a.to_lowercase().ends_with(".fbd"))
}

/// Hands the frontend the CONTENTS of the launch `.fbd` once (the file
/// is outside the fs plugin's scope, so Rust reads it).
#[tauri::command]
fn take_launch_fbd(state: tauri::State<LaunchFbd>) -> Option<String> {
  let path = state.0.lock().ok()?.take()?;
  std::fs::read_to_string(path).ok()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let mut builder = tauri::Builder::default();

  // A second launch (double-clicking another .fbd while FluxBoard is
  // open) is forwarded here instead of starting a second window.
  #[cfg(desktop)]
  {
    builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
      if let Some(path) = fbd_arg(argv) {
        if let Ok(text) = std::fs::read_to_string(path) {
          let _ = app.emit("open-fbd", text);
        }
      }
      if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
      }
    }));
  }

  builder
    .manage(LaunchFbd(Mutex::new(fbd_arg(std::env::args()))))
    .invoke_handler(tauri::generate_handler![take_launch_fbd])
    // Save/load (Falcon, 2026-09-03): the fs plugin backs
    // persistence.ts's saveToDisk/loadFromDisk — scoped to the app's
    // own AppData directory only, via capabilities/default.json.
    .plugin(tauri_plugin_fs::init())
    // Save As / Open for `.fbd` project files: the dialog plugin's
    // picker also grants the fs plugin access to the one path chosen.
    .plugin(tauri_plugin_dialog::init())
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
