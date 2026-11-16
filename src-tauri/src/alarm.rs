//! The alarm: one soft chime when an estimate runs out, and again every so
//! often while the bet stays in overtime. The time is kept and the sound is
//! played here and not by the page, so it rings while the column is put
//! away, when the page's own timers are slowed. The page says when each of
//! the person's running bets runs out, whenever that changes.
//!
//! The chime is made from tones when the program starts, so there is no
//! sound file to ship.

use std::sync::{Arc, Condvar, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// What the page last said: when each running bet's estimate runs out, in
/// milliseconds since 1970, how often to ring again in overtime (0 for
/// never), and whether sound is on.
#[derive(Default, Clone)]
pub struct Schedule {
  pub run_outs: Vec<u64>,
  pub repeat_ms: u64,
  pub sound: bool,
  /// When the page said it. Nothing before this is rung: a bet resumed in
  /// overtime rings at its next repeat, not at once for the one it missed.
  pub said_at: u64,
}

/// The alarm's clock, shared between the commands and the thread that waits.
#[derive(Clone, Default)]
pub struct Alarm(Arc<(Mutex<Schedule>, Condvar)>);

/// The next moment to chime after `after`: each bet rings once when its
/// estimate runs out, and then every `repeat_ms` for as long as it stays
/// running. A moment that has already passed is never rung late.
pub fn next_ring(run_outs: &[u64], repeat_ms: u64, after: u64) -> Option<u64> {
  run_outs
    .iter()
    .filter_map(|&zero| {
      if zero > after {
        Some(zero)
      } else if repeat_ms > 0 {
        Some(zero + ((after - zero) / repeat_ms + 1) * repeat_ms)
      } else {
        None
      }
    })
    .min()
}

fn now_ms() -> u64 {
  SystemTime::now().duration_since(UNIX_EPOCH).map(|since| since.as_millis() as u64).unwrap_or(0)
}

impl Alarm {
  /// Start the thread that waits for the next chime. It lives as long as the program.
  pub fn start() -> Self {
    let alarm = Alarm::default();
    let shared = alarm.0.clone();
    thread::spawn(move || {
      let (schedule, changed) = &*shared;
      let mut after = now_ms();
      let mut current = schedule.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
      loop {
        after = after.max(current.said_at);
        let now = now_ms();
        match next_ring(&current.run_outs, current.repeat_ms, after) {
          Some(due) if due <= now => {
            // However many were due, after a sleep for instance, it rings once.
            after = now;
            if current.sound {
              let played = chime();
              log::info!("the alarm rang (played: {played})");
            }
          }
          Some(due) => {
            let wait = Duration::from_millis((due - now).min(60_000));
            current = changed.wait_timeout(current, wait).map(|(guard, _)| guard).unwrap_or_else(|poisoned| poisoned.into_inner().0);
          }
          None => {
            after = now;
            current = changed.wait_timeout(current, Duration::from_secs(60)).map(|(guard, _)| guard).unwrap_or_else(|poisoned| poisoned.into_inner().0);
          }
        }
      }
    });
    alarm
  }

  /// Take a new schedule from the page.
  pub fn set(&self, schedule: Schedule) {
    let (current, changed) = &*self.0;
    *current.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = Schedule { said_at: now_ms(), ..schedule };
    changed.notify_all();
  }
}

const RATE: u32 = 44_100;

/// The chime as a WAV file held in memory: two soft notes, a fourth apart,
/// the second starting as the first dies away.
pub fn chime_wav() -> Vec<u8> {
  let seconds = 0.9_f32;
  let count = (RATE as f32 * seconds) as usize;
  let notes = [(659.25_f32, 0.0_f32), (880.0, 0.22)];
  let mut samples = vec![0_f32; count];
  for (frequency, start) in notes {
    let first = (start * RATE as f32) as usize;
    for (index, sample) in samples.iter_mut().enumerate().skip(first) {
      let t = (index - first) as f32 / RATE as f32;
      // A quick, soft start so there is no click, then a slow fall.
      let attack = (t / 0.012).min(1.0);
      let decay = (-t * 5.5).exp();
      let tone = (std::f32::consts::TAU * frequency * t).sin() + 0.25 * (std::f32::consts::TAU * frequency * 2.0 * t).sin();
      *sample += 0.16 * attack * decay * tone;
    }
  }
  // The last few milliseconds fade to nothing, so it does not end on a click either.
  let tail = (RATE as usize) / 50;
  for index in 0..tail.min(count) {
    samples[count - 1 - index] *= index as f32 / tail as f32;
  }

  let data_bytes = (count * 2) as u32;
  let mut wav = Vec::with_capacity(44 + data_bytes as usize);
  wav.extend_from_slice(b"RIFF");
  wav.extend_from_slice(&(36 + data_bytes).to_le_bytes());
  wav.extend_from_slice(b"WAVEfmt ");
  wav.extend_from_slice(&16_u32.to_le_bytes());
  wav.extend_from_slice(&1_u16.to_le_bytes()); // PCM
  wav.extend_from_slice(&1_u16.to_le_bytes()); // one channel
  wav.extend_from_slice(&RATE.to_le_bytes());
  wav.extend_from_slice(&(RATE * 2).to_le_bytes());
  wav.extend_from_slice(&2_u16.to_le_bytes());
  wav.extend_from_slice(&16_u16.to_le_bytes());
  wav.extend_from_slice(b"data");
  wav.extend_from_slice(&data_bytes.to_le_bytes());
  for sample in samples {
    wav.extend_from_slice(&((sample.clamp(-1.0, 1.0) * i16::MAX as f32) as i16).to_le_bytes());
  }
  wav
}

/// Play the chime once. It does not wait for it to end, takes the keyboard
/// from nothing, and says nothing if the machine has no sound.
pub fn chime() -> bool {
  static WAV: OnceLock<Vec<u8>> = OnceLock::new();
  let wav = WAV.get_or_init(chime_wav);
  play(wav)
}

#[cfg(windows)]
fn play(wav: &'static [u8]) -> bool {
  use windows::core::PCWSTR;
  use windows::Win32::Media::Audio::{PlaySoundW, SND_ASYNC, SND_MEMORY, SND_NODEFAULT};
  // With SND_MEMORY the pointer is to the file's bytes, which have to outlive the sound: they are kept for good.
  unsafe { PlaySoundW(PCWSTR(wav.as_ptr() as *const u16), None, SND_MEMORY | SND_ASYNC | SND_NODEFAULT).as_bool() }
}

#[cfg(not(windows))]
fn play(_wav: &'static [u8]) -> bool {
  false
}

#[cfg(test)]
mod tests {
  use super::*;

  const MINUTE: u64 = 60_000;

  #[test]
  fn rings_when_the_estimate_runs_out() {
    assert_eq!(next_ring(&[10 * MINUTE], 0, 0), Some(10 * MINUTE));
    assert_eq!(next_ring(&[10 * MINUTE, 4 * MINUTE], 0, 0), Some(4 * MINUTE));
    assert_eq!(next_ring(&[], 10 * MINUTE, 0), None);
  }

  #[test]
  fn rings_once_at_zero_and_not_again_with_the_repeat_off() {
    assert_eq!(next_ring(&[10 * MINUTE], 0, 10 * MINUTE), None);
    assert_eq!(next_ring(&[10 * MINUTE], 0, 11 * MINUTE), None);
  }

  #[test]
  fn rings_again_every_ten_minutes_of_overtime() {
    let zero = 30 * MINUTE;
    assert_eq!(next_ring(&[zero], 10 * MINUTE, zero), Some(40 * MINUTE));
    assert_eq!(next_ring(&[zero], 10 * MINUTE, 40 * MINUTE), Some(50 * MINUTE));
    assert_eq!(next_ring(&[zero], 10 * MINUTE, 44 * MINUTE), Some(50 * MINUTE));
    assert_eq!(next_ring(&[zero], 5 * MINUTE, 44 * MINUTE), Some(45 * MINUTE));
  }

  #[test]
  fn never_rings_late_for_a_bet_already_in_overtime() {
    // The program starts with a bet 23 minutes over: the next chime is at 30, not now.
    let zero = 100 * MINUTE;
    assert_eq!(next_ring(&[zero], 10 * MINUTE, zero + 23 * MINUTE), Some(zero + 30 * MINUTE));
  }

  #[test]
  fn takes_the_soonest_of_several_bets() {
    let after = 50 * MINUTE;
    assert_eq!(next_ring(&[30 * MINUTE, 55 * MINUTE], 10 * MINUTE, after), Some(55 * MINUTE));
    assert_eq!(next_ring(&[30 * MINUTE, 70 * MINUTE], 10 * MINUTE, after), Some(60 * MINUTE));
  }

  #[test]
  fn makes_a_chime_that_is_a_whole_wav_file_and_ends_in_silence() {
    let wav = chime_wav();
    assert_eq!(&wav[0..4], b"RIFF");
    assert_eq!(&wav[8..12], b"WAVE");
    let data = u32::from_le_bytes([wav[40], wav[41], wav[42], wav[43]]) as usize;
    assert_eq!(wav.len(), 44 + data);
    assert_eq!(u32::from_le_bytes([wav[4], wav[5], wav[6], wav[7]]) as usize, wav.len() - 8);
    let sample = |index: usize| i16::from_le_bytes([wav[44 + index * 2], wav[45 + index * 2]]);
    let loudest = (0..data / 2).map(|index| sample(index).unsigned_abs()).max().unwrap();
    assert!(loudest > 2_000 && loudest < 16_000, "the chime is soft and is not silent: {loudest}");
    assert_eq!(sample(data / 2 - 1), 0);
    assert_eq!(sample(0), 0);
  }
}
