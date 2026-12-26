mod alarm;
mod away;
mod pill;
mod update;
mod vault;
mod watch;

use serde::Serialize;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalRect, PhysicalSize, State, WebviewWindow, WindowEvent};

/// How wide the column opens, in logical pixels. Its least size is in tauri.conf.json.
const COLUMN_WIDTH: f64 = 460.0;

/// How far a window's content sits inside the rectangle the system keeps for
/// the window. On Windows a window with no titlebar of the system's still has
/// an edge to resize by that is not drawn, at the left, right and bottom, and
/// a line one pixel wide all round. At the top there is only the line.
#[derive(Clone, Copy, Default)]
struct Insets {
  left: i32,
  top: i32,
}

/// Where the column opens on a screen: against the right edge of the work
/// area, which is the screen without the taskbar, and as tall as it, with the
/// line round the window just inside. `scale` is how many of the screen's own
/// pixels a logical pixel takes. Gives where the window's rectangle goes and
/// how large its content is.
fn column_place(area: &PhysicalRect<i32, u32>, scale: f64, insets: Insets) -> (PhysicalPosition<i32>, PhysicalSize<u32>) {
  let line = insets.top.max(0) as u32;
  let width = ((COLUMN_WIDTH * scale).round() as u32).min(area.size.width.saturating_sub(2 * line));
  let height = area.size.height.saturating_sub(2 * line);
  let content_left = area.position.x + (area.size.width - line - width) as i32;
  let content_top = area.position.y + line as i32;
  (PhysicalPosition::new(content_left - insets.left, content_top - insets.top), PhysicalSize::new(width, height))
}

/// Put the column where it opens, on the screen it is on.
fn place_column(window: &WebviewWindow) -> tauri::Result<()> {
  let monitor = match window.current_monitor()? {
    Some(monitor) => Some(monitor),
    None => window.primary_monitor()?,
  };
  if let Some(monitor) = monitor {
    let outer = window.outer_position()?;
    let inner = window.inner_position()?;
    let insets = Insets { left: inner.x - outer.x, top: inner.y - outer.y };
    let (position, size) = column_place(monitor.work_area(), monitor.scale_factor(), insets);
    window.set_size(size)?;
    window.set_position(position)?;
  }
  Ok(())
}

/// The vault that is open, while it is being watched for changes made outside the program.
#[derive(Default)]
struct Watching(Mutex<Option<watch::VaultWatch>>);

/// What the page is told when files of the open vault change on disk.
#[derive(Clone, Serialize)]
struct VaultChanged {
  /// The vault the files are in, so a change to one that is no longer open can be told apart.
  vault: String,
  /// Where each changed file is inside it.
  paths: Vec<String>,
}

/// The folder offered as the place for a new vault.
#[tauri::command]
fn default_vault_parent(app: AppHandle) -> Option<String> {
  app.path().document_dir().ok().map(|path| path.to_string_lossy().into_owned())
}

/// Make a new, empty vault and give its path.
#[tauri::command(async)]
fn vault_create(parent: String, name: String) -> Result<String, String> {
  vault::create(Path::new(&parent), &name).map(|path| path.to_string_lossy().into_owned())
}

/// Read a vault's files, and start telling the window when they change on disk.
#[tauri::command(async)]
fn vault_open(app: AppHandle, watching: State<Watching>, path: String) -> Result<vault::VaultContents, String> {
  let contents = vault::open(Path::new(&path))?;

  let mut current = watching.0.lock().map_err(|error| error.to_string())?;
  if current.as_ref().is_none_or(|watch| watch.path != Path::new(&path)) {
    let window = app.clone();
    let vault = path.clone();
    // A vault that cannot be watched still opens. It is only read again when asked.
    *current = watch::watch(Path::new(&path), move |paths| {
      let _ = window.emit("vault-changed", VaultChanged { vault: vault.clone(), paths });
    })
    .ok();
  }
  Ok(contents)
}

/// Stop watching, when the vault is closed or another is about to open.
#[tauri::command]
fn vault_close(watching: State<Watching>) -> Result<(), String> {
  *watching.0.lock().map_err(|error| error.to_string())? = None;
  Ok(())
}

/// Read one file of a vault again, as it is on disk now.
#[tauri::command(async)]
fn vault_read_file(vault: String, inside: String) -> Result<Option<vault::FileEntry>, String> {
  vault::read_file(Path::new(&vault), &inside)
}

/// Write one file of a vault, whole.
#[tauri::command(async)]
fn vault_write_file(vault: String, inside: String, text: String) -> Result<(), String> {
  vault::write_file(Path::new(&vault), &inside, text)
}

/// Move one file of a vault to the Recycle Bin.
#[tauri::command(async)]
fn vault_remove_file(vault: String, inside: String) -> Result<(), String> {
  vault::remove_file(Path::new(&vault), &inside)
}

/// Read the JSON file exported from the web app's database.
#[tauri::command(async)]
fn export_read(path: String) -> Result<String, String> {
  vault::read_export(Path::new(&path))
}

/// Whether the column has been shown since the program started.
#[derive(Default)]
struct Shown(AtomicBool);

/// The page has drawn its first screen, in its own theme and faces: show the
/// column. Until then the window is kept hidden, so it is never seen in
/// another theme for a moment.
#[tauri::command]
fn column_ready(app: AppHandle, shown: State<Shown>) -> Result<(), String> {
  if shown.0.swap(true, Ordering::SeqCst) {
    return Ok(());
  }
  match app.get_webview_window("main") {
    Some(window) => window.show().map_err(|error| error.to_string()),
    None => Ok(()),
  }
}

/// When each of the person's running bets runs out of estimate, in
/// milliseconds since 1970, how often to ring again in overtime, in minutes
/// (0 for never), and whether sound is on.
#[tauri::command]
fn alarm_set(alarm: State<alarm::Alarm>, run_outs: Vec<u64>, repeat_minutes: u64, sound: bool) {
  alarm.set(alarm::Schedule { run_outs, repeat_ms: repeat_minutes * 60_000, sound, said_at: 0 });
}

/// Play the chime once, to hear what it is.
#[tauri::command]
fn alarm_test() -> bool {
  alarm::chime()
}

/// How long with no key or mouse counts as away, in seconds. 0 stops the watching.
#[tauri::command]
fn away_watch(watch: State<Arc<Mutex<away::AwayWatch>>>, seconds: u64) -> Result<(), String> {
  watch.lock().map_err(|error| error.to_string())?.threshold_ms = seconds * 1000;
  Ok(())
}

/// Leave the program: every window goes, the pill's too, and the clock of a live bet keeps counting in its file.
#[tauri::command]
fn quit(app: AppHandle) {
  app.exit(0);
}

/// Bring the column back in front, with the keyboard, from the taskbar's tray.
fn show_column(app: &AppHandle) {
  if let Some(column) = app.get_webview_window("main") {
    let _ = column.show();
    let _ = column.unminimize();
    let _ = column.set_focus();
  }
}

/// The program's icon in the tray, beside the clock: a click brings the column back, and its menu shows it or quits.
fn make_tray(app: &tauri::App) -> tauri::Result<()> {
  let show = MenuItem::with_id(app, "show", "Show I bet I could", true, None::<&str>)?;
  let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
  let menu = Menu::with_items(app, &[&show, &quit])?;
  let mut tray = TrayIconBuilder::with_id("main")
    .tooltip("I bet I could")
    .menu(&menu)
    .show_menu_on_left_click(false)
    .on_menu_event(|app, event| match event.id.as_ref() {
      "show" => show_column(app),
      "quit" => app.exit(0),
      _ => {}
    })
    .on_tray_icon_event(|tray, event| {
      if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
        show_column(tray.app_handle());
      }
    });
  if let Some(icon) = app.default_window_icon() {
    tray = tray.icon(icon.clone());
  }
  tray.build(app)?;
  Ok(())
}

/// Whether a close asked for now comes from outside the column: the taskbar's Close window, while the column is
/// minimised or put away. That one quits. The column's own close button and Ctrl+W are decided by its page.
fn closed_from_outside(window: &tauri::Window) -> bool {
  window.is_minimized().unwrap_or(false) || !window.is_visible().unwrap_or(true)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_opener::init())
    .plugin(tauri_plugin_global_shortcut::Builder::new().build())
    .manage(Watching::default())
    .manage(Shown::default())
    .manage(alarm::Alarm::start())
    .manage(pill::Pill::default())
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      // The window is made hidden, so that it is first seen where it belongs
      // and not moving there, and in its own theme. One that cannot be placed
      // still opens, where the system puts it. The page asks for it to be
      // shown once it has drawn (column_ready). If the page never does, the
      // window is shown anyway, so a fault in the page cannot leave the
      // program running with nothing to see.
      if let Some(window) = app.get_webview_window("main") {
        if let Err(error) = place_column(&window) {
          log::warn!("the column could not be placed: {error}");
        }
        let handle = app.handle().clone();
        std::thread::spawn(move || {
          std::thread::sleep(Duration::from_millis(2500));
          if !handle.state::<Shown>().0.swap(true, Ordering::SeqCst) {
            let _ = window.show();
          }
        });
      }
      // The icon in the tray. A program that has none still runs: the column and the pill are enough.
      if let Err(error) = make_tray(app) {
        log::warn!("the tray icon could not be made: {error}");
      }
      // Tell every window when the person comes back from being away.
      let handle = app.handle().clone();
      app.manage(away::start(move |stretch| {
        let _ = handle.emit("away-back", stretch);
      }));
      Ok(())
    })
    .on_window_event(|window, event| match (window.label(), event) {
      // The pill's window would keep the program running with the column gone, so closing the column ends it.
      ("main", WindowEvent::Destroyed) => window.app_handle().exit(0),
      // Close window in the taskbar's menu, with the column minimised: quit, whatever its page would say. The clock of a
      // live bet keeps counting in its file.
      ("main", WindowEvent::CloseRequested { .. }) if closed_from_outside(window) => window.app_handle().exit(0),
      ("pill", WindowEvent::Moved(position)) => pill::moved(window, *position),
      _ => {}
    })
    .invoke_handler(tauri::generate_handler![
      default_vault_parent,
      vault_create,
      vault_open,
      vault_close,
      vault_read_file,
      vault_write_file,
      vault_remove_file,
      export_read,
      column_ready,
      alarm_set,
      alarm_test,
      away_watch,
      quit,
      pill::pill_corner,
      pill::pill_show,
      pill::pill_hide,
      pill::pill_take_keys,
      pill::pill_give_keys,
      update::update_latest
    ])
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}

#[cfg(test)]
mod tests {
  use super::*;

  fn area(x: i32, y: i32, width: u32, height: u32) -> PhysicalRect<i32, u32> {
    PhysicalRect { position: PhysicalPosition::new(x, y), size: PhysicalSize::new(width, height) }
  }

  /// The edges of what is drawn: the content and the line round it.
  fn drawn(position: PhysicalPosition<i32>, size: PhysicalSize<u32>, insets: Insets) -> (i32, i32, i32, i32) {
    let left = position.x + insets.left - insets.top;
    let top = position.y;
    (left, top, left + size.width as i32 + 2 * insets.top, top + size.height as i32 + 2 * insets.top)
  }

  /// A frameless window on Windows 11: nine pixels to the content at the left, one at the top.
  const WINDOWS: Insets = Insets { left: 9, top: 1 };

  #[test]
  fn fills_the_right_edge_of_the_work_area_and_no_more() {
    // 2560 by 1440 at 125%, with a 60 pixel taskbar along the bottom.
    let (position, size) = column_place(&area(0, 0, 2560, 1380), 1.25, WINDOWS);
    assert_eq!(size.width, 575);
    assert_eq!(drawn(position, size, WINDOWS), (1983, 0, 2560, 1380));
  }

  #[test]
  fn is_460_logical_pixels_wide_whatever_the_scale() {
    assert_eq!(column_place(&area(0, 0, 2560, 1392), 1.0, WINDOWS).1.width, 460);
    assert_eq!(column_place(&area(0, 0, 3840, 2100), 1.5, WINDOWS).1.width, 690);
  }

  #[test]
  fn keeps_to_a_second_screen_and_to_a_taskbar_at_the_top() {
    let (position, size) = column_place(&area(2560, 48, 1920, 1032), 1.0, WINDOWS);
    assert_eq!(drawn(position, size, WINDOWS), (2560 + 1920 - 462, 48, 2560 + 1920, 48 + 1032));
  }

  #[test]
  fn sits_flush_where_a_window_has_nothing_round_it() {
    let (position, size) = column_place(&area(0, 0, 2560, 1392), 1.0, Insets::default());
    assert_eq!((position.x, position.y), (2100, 0));
    assert_eq!((size.width, size.height), (460, 1392));
  }

  #[test]
  fn is_no_wider_than_a_screen_narrower_than_itself() {
    let (position, size) = column_place(&area(0, 0, 400, 800), 1.0, WINDOWS);
    assert_eq!(drawn(position, size, WINDOWS), (0, 0, 400, 800));
  }
}
