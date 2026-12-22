use tauri::{AppHandle, LogicalSize, Manager, PhysicalPosition, Size, WindowEvent};

/// Minimal Tauri v2 entry point with narrowly scoped HUD overlay commands.
///
/// Security boundary:
/// - No unrestricted shell execution, filesystem access, or desktop automation.
/// - Provider API keys and voice speaker embeddings stay strictly server-side.
fn clamp_into_monitor(window: &tauri::Window, x: i32, y: i32, width_logical: f64, height_logical: f64) -> (i32, i32) {
    if let Ok(Some(monitor)) = window.primary_monitor() {
        let size = monitor.size();
        let scale = monitor.scale_factor();
        let win_w = (width_logical * scale) as i32;
        let win_h = (height_logical * scale) as i32;
        let taskbar_pad = (48.0 * scale) as i32;
        let max_x = (size.width as i32 - win_w).max(0);
        let max_y = (size.height as i32 - win_h - taskbar_pad).max(0);
        return (x.clamp(0, max_x), y.clamp(0, max_y));
    }
    (x.max(0), y.max(0))
}

#[tauri::command]
fn hud_resize(window: tauri::Window, width: f64, height: f64) -> Result<(), String> {
    let w = width.clamp(80.0, 520.0);
    let h = height.clamp(80.0, 720.0);
    window
        .set_size(Size::Logical(LogicalSize::new(w, h)))
        .map_err(|e| e.to_string())?;
    // Keep the expanded/collapsed HUD strictly inside the primary monitor bounds.
    if let Ok(pos) = window.outer_position() {
        let (cx, cy) = clamp_into_monitor(&window, pos.x, pos.y, w, h);
        if cx != pos.x || cy != pos.y {
            let _ = window.set_position(PhysicalPosition::new(cx, cy));
        }
    }
    Ok(())
}

#[tauri::command]
fn hud_set_position(window: tauri::Window, x: i32, y: i32) -> Result<(), String> {
    let (cx, cy) = clamp_into_monitor(&window, x, y, 96.0, 96.0);
    window
        .set_position(PhysicalPosition::new(cx, cy))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn hud_get_position(window: tauri::Window) -> Result<(i32, i32), String> {
    let pos = window.outer_position().map_err(|e| e.to_string())?;
    Ok((pos.x, pos.y))
}

#[tauri::command]
fn hud_set_ignore_cursor(window: tauri::Window, ignore: bool) -> Result<(), String> {
    window
        .set_ignore_cursor_events(ignore)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn hud_focus_main(app: AppHandle) -> Result<(), String> {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.unminimize();
        let _ = main.show();
        let _ = main.set_focus();
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            hud_resize,
            hud_set_position,
            hud_get_position,
            hud_set_ignore_cursor,
            hud_focus_main
        ])
        .setup(|app| {
            // Place the compact floating HUD orb in the bottom-right corner without stealing focus.
            if let Some(hud) = app.get_webview_window("hud") {
                let _ = hud.set_always_on_top(true);
                if let Ok(Some(monitor)) = hud.primary_monitor() {
                    let size = monitor.size();
                    let scale = monitor.scale_factor();
                    let pad = (28.0 * scale) as i32;
                    let orb = (96.0 * scale) as i32;
                    let x = (size.width as i32 - orb - pad).max(0);
                    let y = (size.height as i32 - orb - pad - (48.0 * scale) as i32).max(0);
                    let _ = hud.set_position(PhysicalPosition::new(x, y));
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the main ULTRON window cleanly tears down the HUD overlay.
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed = event {
                    if let Some(hud) = window.app_handle().get_webview_window("hud") {
                        let _ = hud.close();
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running ULTRON desktop application");
}
