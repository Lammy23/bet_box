//! Away: noticing that the keyboard and mouse were still for a while and
//! that the person has come back, so the page can ask whether the time away
//! counts as a pause. Windows says how long it is since the last input, and
//! a locked screen takes none, so being locked counts as being away.

use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// A stretch away: when the last input before it was, and when input came
/// back, in milliseconds since 1970.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize)]
pub struct Stretch {
  pub since: u64,
  pub until: u64,
}

/// Watches how long the machine has been still. `threshold_ms` is how long
/// counts as away, and 0 switches the watching off.
#[derive(Default)]
pub struct AwayWatch {
  pub threshold_ms: u64,
  away_since: Option<u64>,
}

impl AwayWatch {
  /// Take one reading: the time now, and how long since the last input.
  /// Gives the stretch away at the reading where the person is back.
  pub fn observe(&mut self, now_ms: u64, idle_ms: u64) -> Option<Stretch> {
    if self.threshold_ms == 0 {
      self.away_since = None;
      return None;
    }
    let last_input = now_ms.saturating_sub(idle_ms);
    if idle_ms >= self.threshold_ms {
      // Still away. The stretch began at the last input before it.
      self.away_since = Some(self.away_since.map_or(last_input, |since| since.min(last_input)));
      return None;
    }
    self.away_since.take().map(|since| Stretch { since, until: last_input })
  }
}

/// How long since the keyboard or the mouse was last touched, in milliseconds.
#[cfg(windows)]
pub fn idle_ms() -> u64 {
  use windows::Win32::System::SystemInformation::GetTickCount;
  use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
  let mut info = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
  unsafe {
    if !GetLastInputInfo(&mut info).as_bool() {
      return 0;
    }
    GetTickCount().wrapping_sub(info.dwTime) as u64
  }
}

#[cfg(not(windows))]
pub fn idle_ms() -> u64 {
  0
}

/// Start the thread that takes a reading every two seconds, and calls
/// `on_back` with each stretch away as the person comes back from it.
pub fn start(on_back: impl Fn(Stretch) + Send + 'static) -> Arc<Mutex<AwayWatch>> {
  let watch = Arc::new(Mutex::new(AwayWatch::default()));
  let shared = watch.clone();
  thread::spawn(move || loop {
    thread::sleep(Duration::from_secs(2));
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|since| since.as_millis() as u64).unwrap_or(0);
    let back = shared.lock().map(|mut watch| watch.observe(now, idle_ms())).unwrap_or(None);
    if let Some(stretch) = back {
      on_back(stretch);
    }
  });
  watch
}

#[cfg(test)]
mod tests {
  use super::*;

  const MINUTE: u64 = 60_000;
  const T0: u64 = 1_000 * MINUTE;

  fn watch(minutes: u64) -> AwayWatch {
    AwayWatch { threshold_ms: minutes * MINUTE, away_since: None }
  }

  #[test]
  fn says_nothing_while_the_keyboard_is_in_use() {
    let mut watch = watch(5);
    assert_eq!(watch.observe(T0, 0), None);
    assert_eq!(watch.observe(T0 + 2_000, 1_500), None);
    assert_eq!(watch.observe(T0 + 4 * MINUTE, 4 * MINUTE - 1), None);
  }

  #[test]
  fn gives_the_stretch_away_when_the_person_comes_back() {
    let mut watch = watch(5);
    // Hands off from T0. Readings pass the five minutes, then input comes back 23 minutes in.
    assert_eq!(watch.observe(T0 + 5 * MINUTE, 5 * MINUTE), None);
    assert_eq!(watch.observe(T0 + 20 * MINUTE, 20 * MINUTE), None);
    let back = watch.observe(T0 + 23 * MINUTE + 1_000, 1_000);
    assert_eq!(back, Some(Stretch { since: T0, until: T0 + 23 * MINUTE }));
    // It is said once.
    assert_eq!(watch.observe(T0 + 23 * MINUTE + 3_000, 500), None);
  }

  #[test]
  fn a_short_stillness_is_not_away() {
    let mut watch = watch(5);
    assert_eq!(watch.observe(T0 + 4 * MINUTE, 4 * MINUTE), None);
    assert_eq!(watch.observe(T0 + 4 * MINUTE + 2_000, 100), None);
  }

  #[test]
  fn is_switched_off_with_no_threshold_and_forgets_what_it_saw() {
    let mut watch = watch(5);
    assert_eq!(watch.observe(T0 + 10 * MINUTE, 10 * MINUTE), None);
    watch.threshold_ms = 0;
    assert_eq!(watch.observe(T0 + 11 * MINUTE, 11 * MINUTE), None);
    watch.threshold_ms = 5 * MINUTE;
    assert_eq!(watch.observe(T0 + 11 * MINUTE + 2_000, 100), None);
  }
}
