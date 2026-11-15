use tauri::{Manager, PhysicalPosition, PhysicalRect, PhysicalSize, WebviewWindow};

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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      // The window is made hidden, so that it is first seen where it belongs
      // and not moving there. One that cannot be placed still opens, where
      // the system puts it.
      if let Some(window) = app.get_webview_window("main") {
        if let Err(error) = place_column(&window) {
          log::warn!("the column could not be placed: {error}");
        }
        window.show()?;
      }
      Ok(())
    })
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
