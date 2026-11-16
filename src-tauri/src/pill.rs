//! The pill: a small window that stands in for the column while the column
//! is put away. Its page draws it and says how large it is. This side moves,
//! sizes, shows and hides it, so that it grows and shrinks in one move with
//! its top right corner where it was, and so that it never takes the
//! keyboard unless it is asked to, for the box that parks a thought.
//!
//! tao, under Tauri, shows a window that has been shown before with SW_SHOW,
//! which takes the keyboard from the program the person is typing in. So the
//! pill is shown here with Windows' own SetWindowPos and SWP_NOACTIVATE, and
//! tao is never asked to show it, hide it or change its style, so that its
//! idea of the window never fights this one.

use serde::{Deserialize, Serialize};
use std::sync::{Mutex, MutexGuard};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalRect, State, WebviewWindow};

/// The pill's top right corner, in the screen's own pixels. It stays put as the pill grows and shrinks.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Corner {
  pub right: i32,
  pub top: i32,
}

/// Where the pill is pinned, whether it is on screen now, and which window had the keyboard before the pill took it.
#[derive(Default)]
pub struct Pill(Mutex<PillState>);

#[derive(Default)]
struct PillState {
  corner: Option<Corner>,
  shown: bool,
  /// The window to give the keyboard back to, as a number, since a handle cannot be sent between threads.
  previous: Option<isize>,
}

impl Pill {
  fn lock(&self) -> MutexGuard<'_, PillState> {
    self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
  }
}

/// How far in from the right edge of the screen the pill opens, in logical pixels.
const MARGIN: f64 = 16.0;
/// How far down from the top it opens: below the titlebar of a maximised window, so it never sits over its close button.
const DROP: f64 = 56.0;

/// Where the pill opens when it has not been dragged anywhere: the top right of the work area, in from the right edge
/// and down past the titlebars there.
pub fn default_corner(area: &PhysicalRect<i32, u32>, scale: f64) -> Corner {
  Corner { right: area.position.x + area.size.width as i32 - (MARGIN * scale).round() as i32, top: area.position.y + (DROP * scale).round() as i32 }
}

/// Whether a corner is on one of the screens, so that a pill left on a screen that has since been unplugged comes back.
pub fn on_a_screen(corner: Corner, areas: &[PhysicalRect<i32, u32>]) -> bool {
  let (x, y) = (corner.right - 1, corner.top);
  areas.iter().any(|area| x >= area.position.x && x < area.position.x + area.size.width as i32 && y >= area.position.y && y < area.position.y + area.size.height as i32)
}

/// Where the left edge of a pill this wide goes, pinned at this corner.
pub fn left_of(corner: Corner, width: u32) -> i32 {
  corner.right - width as i32
}

fn pill_window(app: &AppHandle) -> Result<WebviewWindow, String> {
  app.get_webview_window("pill").ok_or_else(|| "The pill's window is missing.".to_string())
}

/// The work areas of every screen.
fn work_areas(app: &AppHandle) -> Vec<PhysicalRect<i32, u32>> {
  app.available_monitors().map(|monitors| monitors.iter().map(|monitor| *monitor.work_area()).collect()).unwrap_or_default()
}

/// The top right of the screen the column is on, or of the main screen.
fn usual_corner(app: &AppHandle) -> Corner {
  let monitor = app.get_webview_window("main").and_then(|column| column.current_monitor().ok().flatten()).or_else(|| app.primary_monitor().ok().flatten());
  match monitor {
    Some(monitor) => default_corner(monitor.work_area(), monitor.scale_factor()),
    None => Corner { right: 800, top: 16 },
  }
}

/// Pin the pill at a corner: the one it was dragged to, kept on this machine, or the usual one when there is none or it
/// is no longer on a screen. A pill on screen moves there at once. Gives the corner it is pinned at.
#[tauri::command]
pub fn pill_corner(app: AppHandle, pill: State<Pill>, corner: Option<Corner>) -> Result<Corner, String> {
  let chosen = corner.filter(|corner| on_a_screen(*corner, &work_areas(&app))).unwrap_or_else(|| usual_corner(&app));
  let shown = {
    let mut state = pill.lock();
    state.corner = Some(chosen);
    state.shown
  };
  if shown {
    let window = pill_window(&app)?;
    let (width, height) = native::size(&window)?;
    native::place(&window, left_of(chosen, width), chosen.top, width, height, false)?;
  }
  Ok(chosen)
}

/// Show the pill at this size, in the screen's own pixels, without taking the keyboard from anything.
#[tauri::command]
pub fn pill_show(app: AppHandle, pill: State<Pill>, width: u32, height: u32) -> Result<(), String> {
  let window = pill_window(&app)?;
  let pinned = pill.lock().corner;
  let corner = match pinned {
    Some(corner) => corner,
    None => usual_corner(&app),
  };
  {
    let mut state = pill.lock();
    state.corner.get_or_insert(corner);
    state.shown = true;
  }
  native::place(&window, left_of(corner, width), corner.top, width.max(1), height.max(1), true)
}

/// Hide the pill. If it had the keyboard, the keyboard goes back to where it was.
#[tauri::command]
pub fn pill_hide(app: AppHandle, pill: State<Pill>) -> Result<(), String> {
  let window = pill_window(&app)?;
  let previous = {
    let mut state = pill.lock();
    state.shown = false;
    state.previous.take()
  };
  native::give_keys(&window, previous);
  native::hide(&window);
  Ok(())
}

/// Give the pill the keyboard, for the box that parks a thought. The window that had it is remembered.
#[tauri::command]
pub fn pill_take_keys(app: AppHandle, pill: State<Pill>) -> Result<(), String> {
  let window = pill_window(&app)?;
  let column = app.get_webview_window("main");
  let previous = native::take_keys(&window, column.as_ref())?;
  if let Some(previous) = previous {
    pill.lock().previous = Some(previous);
  }
  // The page inside the window has to have the keyboard too, or what is typed goes nowhere.
  AsRef::<tauri::Webview<_>>::as_ref(&window).set_focus().map_err(|error| error.to_string())
}

/// Give the keyboard back to the window that had it before the pill took it, and stop the pill taking it again.
#[tauri::command]
pub fn pill_give_keys(app: AppHandle, pill: State<Pill>) -> Result<(), String> {
  let window = pill_window(&app)?;
  let previous = pill.lock().previous.take();
  native::give_keys(&window, previous);
  Ok(())
}

/// The pill has moved, by being dragged or by growing: remember its corner, and tell its page, which keeps it on this machine.
pub fn moved(window: &tauri::Window, _position: PhysicalPosition<i32>) {
  let app = window.app_handle();
  let Some(webview) = app.get_webview_window("pill") else { return };
  let pill = app.state::<Pill>();
  if !pill.lock().shown {
    return;
  }
  let Ok(corner) = native::corner(&webview) else { return };
  let changed = {
    let mut state = pill.lock();
    let changed = state.corner != Some(corner);
    state.corner = Some(corner);
    changed
  };
  if changed {
    let _ = app.emit_to("pill", "pill-moved", corner);
  }
}

#[cfg(windows)]
mod native {
  use super::Corner;
  use tauri::WebviewWindow;
  use windows::Win32::Foundation::{HWND, RECT};
  use windows::Win32::UI::WindowsAndMessaging::{
    GWL_EXSTYLE, GetForegroundWindow, GetWindowLongPtrW, GetWindowRect, HWND_TOPMOST, IsWindow, SW_HIDE, SWP_NOACTIVATE, SWP_NOOWNERZORDER, SWP_SHOWWINDOW, SetForegroundWindow, SetWindowLongPtrW,
    SetWindowPos, ShowWindow, WS_EX_NOACTIVATE,
  };

  fn hwnd(window: &WebviewWindow) -> Result<HWND, String> {
    window.hwnd().map_err(|error| error.to_string())
  }

  fn rect(window: &WebviewWindow) -> Result<RECT, String> {
    let mut rect = RECT::default();
    unsafe { GetWindowRect(hwnd(window)?, &mut rect) }.map_err(|error| error.to_string())?;
    Ok(rect)
  }

  /// Move and size the window in one call, above every other window and without activating it, and show it if asked.
  pub fn place(window: &WebviewWindow, x: i32, y: i32, width: u32, height: u32, show: bool) -> Result<(), String> {
    let mut flags = SWP_NOACTIVATE | SWP_NOOWNERZORDER;
    if show {
      flags |= SWP_SHOWWINDOW;
    }
    unsafe { SetWindowPos(hwnd(window)?, Some(HWND_TOPMOST), x, y, width as i32, height as i32, flags) }.map_err(|error| error.to_string())
  }

  pub fn hide(window: &WebviewWindow) {
    if let Ok(hwnd) = hwnd(window) {
      let _ = unsafe { ShowWindow(hwnd, SW_HIDE) };
    }
  }

  pub fn size(window: &WebviewWindow) -> Result<(u32, u32), String> {
    let rect = rect(window)?;
    Ok(((rect.right - rect.left).max(1) as u32, (rect.bottom - rect.top).max(1) as u32))
  }

  pub fn corner(window: &WebviewWindow) -> Result<Corner, String> {
    let rect = rect(window)?;
    Ok(Corner { right: rect.right, top: rect.top })
  }

  /// Let the window be activated, and bring it to the front with the keyboard. Gives the window that had the keyboard,
  /// unless that was the program's own.
  pub fn take_keys(window: &WebviewWindow, column: Option<&WebviewWindow>) -> Result<Option<isize>, String> {
    let pill = hwnd(window)?;
    let column = column.and_then(|column| column.hwnd().ok());
    unsafe {
      let before = GetForegroundWindow();
      let previous = (!before.is_invalid() && before != pill && Some(before) != column).then_some(before.0 as isize);
      let style = GetWindowLongPtrW(pill, GWL_EXSTYLE);
      SetWindowLongPtrW(pill, GWL_EXSTYLE, style & !(WS_EX_NOACTIVATE.0 as isize));
      if !SetForegroundWindow(pill).as_bool() {
        log::warn!("the pill could not take the keyboard");
      }
      Ok(previous)
    }
  }

  /// Make the window one that is never activated again, and give the keyboard back to `previous` if the pill still has it.
  pub fn give_keys(window: &WebviewWindow, previous: Option<isize>) {
    let Ok(pill) = hwnd(window) else { return };
    unsafe {
      let style = GetWindowLongPtrW(pill, GWL_EXSTYLE);
      SetWindowLongPtrW(pill, GWL_EXSTYLE, style | WS_EX_NOACTIVATE.0 as isize);
      if let Some(previous) = previous {
        let previous = HWND(previous as *mut _);
        if GetForegroundWindow() == pill && IsWindow(Some(previous)).as_bool() {
          let _ = SetForegroundWindow(previous);
        }
      }
    }
  }
}

#[cfg(not(windows))]
mod native {
  use super::Corner;
  use tauri::{PhysicalPosition, PhysicalSize, WebviewWindow};

  pub fn place(window: &WebviewWindow, x: i32, y: i32, width: u32, height: u32, show: bool) -> Result<(), String> {
    window.set_size(PhysicalSize::new(width, height)).map_err(|error| error.to_string())?;
    window.set_position(PhysicalPosition::new(x, y)).map_err(|error| error.to_string())?;
    if show {
      window.show().map_err(|error| error.to_string())?;
    }
    Ok(())
  }

  pub fn hide(window: &WebviewWindow) {
    let _ = window.hide();
  }

  pub fn size(window: &WebviewWindow) -> Result<(u32, u32), String> {
    let size = window.outer_size().map_err(|error| error.to_string())?;
    Ok((size.width, size.height))
  }

  pub fn corner(window: &WebviewWindow) -> Result<Corner, String> {
    let position = window.outer_position().map_err(|error| error.to_string())?;
    let size = window.outer_size().map_err(|error| error.to_string())?;
    Ok(Corner { right: position.x + size.width as i32, top: position.y })
  }

  pub fn take_keys(window: &WebviewWindow, _column: Option<&WebviewWindow>) -> Result<Option<isize>, String> {
    window.set_focusable(true).map_err(|error| error.to_string())?;
    window.set_focus().map_err(|error| error.to_string())?;
    Ok(None)
  }

  pub fn give_keys(window: &WebviewWindow, _previous: Option<isize>) {
    let _ = window.set_focusable(false);
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use tauri::PhysicalSize;

  fn area(x: i32, y: i32, width: u32, height: u32) -> PhysicalRect<i32, u32> {
    PhysicalRect { position: PhysicalPosition::new(x, y), size: PhysicalSize::new(width, height) }
  }

  #[test]
  fn opens_at_the_top_right_below_the_titlebars_there() {
    assert_eq!(default_corner(&area(0, 0, 2560, 1380), 1.25), Corner { right: 2540, top: 70 });
    assert_eq!(default_corner(&area(2560, 48, 1920, 1032), 1.0), Corner { right: 4464, top: 104 });
  }

  #[test]
  fn grows_to_the_left_with_its_right_edge_where_it_was() {
    let corner = Corner { right: 2540, top: 20 };
    assert_eq!(left_of(corner, 165), 2375);
    assert_eq!(left_of(corner, 400), 2140);
  }

  #[test]
  fn knows_a_corner_left_on_a_screen_that_is_gone() {
    let screens = [area(0, 0, 2560, 1380)];
    assert!(on_a_screen(Corner { right: 2540, top: 20 }, &screens));
    assert!(on_a_screen(Corner { right: 2560, top: 0 }, &screens));
    assert!(!on_a_screen(Corner { right: 4464, top: 64 }, &screens));
    assert!(!on_a_screen(Corner { right: 2540, top: 1380 }, &screens));
  }
}
