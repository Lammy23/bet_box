//! Watching a vault for changes made outside the program, so that a file an
//! agent or an editor has just written shows up without a restart.

use crate::vault::relative;
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, RecvTimeoutError};
use std::thread;
use std::time::Duration;

/// How long the folder has to be still before a burst of changes is
/// reported. An editor saves in several steps, and reading a file between
/// two of them would report it as broken.
const QUIET: Duration = Duration::from_millis(200);

/// A vault being watched. Dropping it stops the watching.
pub struct VaultWatch {
  pub path: PathBuf,
  _watcher: RecommendedWatcher,
}

/// Call `on_change` once after each burst of changes to the vault's own
/// files, with where each changed file is inside the vault. A file that was
/// removed is named as well: the page finds it gone when it reads it.
pub fn watch(vault: &Path, on_change: impl Fn(Vec<String>) + Send + 'static) -> Result<VaultWatch, String> {
  let (changes, heard) = channel::<String>();
  let root = vault.to_path_buf();
  let mut watcher = notify::recommended_watcher(move |result: notify::Result<Event>| {
    let Ok(event) = result else { return };
    // Reading a file changes nothing.
    if matches!(event.kind, EventKind::Access(_)) {
      return;
    }
    for path in event.paths.iter().filter_map(|path| relative(&root, path)) {
      let _ = changes.send(path);
    }
  })
  .map_err(|error| error.to_string())?;
  watcher.watch(vault, RecursiveMode::Recursive).map_err(|error| error.to_string())?;

  // The thread ends by itself when the watcher is dropped, which closes the channel.
  thread::spawn(move || {
    while let Ok(first) = heard.recv() {
      let mut changed = BTreeSet::from([first]);
      loop {
        match heard.recv_timeout(QUIET) {
          Ok(path) => {
            changed.insert(path);
          }
          Err(RecvTimeoutError::Timeout) => break,
          Err(RecvTimeoutError::Disconnected) => return,
        }
      }
      on_change(changed.into_iter().collect());
    }
  });

  Ok(VaultWatch { path: vault.to_path_buf(), _watcher: watcher })
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::vault::write_file;
  use std::fs;
  use tempfile::tempdir;

  /// A watched vault, and a way to wait for its next report.
  fn watched(vault: &Path) -> (VaultWatch, impl Fn(u64) -> Option<Vec<String>>) {
    let (reports, seen) = channel::<Vec<String>>();
    let watch = watch(vault, move |paths| {
      let _ = reports.send(paths);
    })
    .unwrap();
    (watch, move |ms| seen.recv_timeout(Duration::from_millis(ms)).ok())
  }

  #[test]
  fn names_the_files_that_changed_once_for_a_burst() {
    let vault = tempdir().unwrap();
    fs::create_dir_all(vault.path().join("pool")).unwrap();
    fs::create_dir_all(vault.path().join("bets").join("2026-11")).unwrap();
    let (_watch, reported) = watched(vault.path());

    fs::write(vault.path().join("pool").join("a.md"), "one").unwrap();
    fs::write(vault.path().join("pool").join("a.md"), "two").unwrap();
    fs::write(vault.path().join("bets").join("2026-11").join("b.md"), "a bet").unwrap();
    fs::write(vault.path().join("settings.json"), "{}").unwrap();

    let changed = reported(5000).expect("the changes were not reported");
    assert_eq!(changed, ["bets/2026-11/b.md", "pool/a.md", "settings.json"]);
    assert!(reported(800).is_none(), "one burst was reported twice");
  }

  #[test]
  fn reports_a_change_within_a_second() {
    let vault = tempdir().unwrap();
    fs::create_dir_all(vault.path().join("bets")).unwrap();
    fs::write(vault.path().join("bets").join("a.md"), "before").unwrap();
    let (_watch, reported) = watched(vault.path());

    fs::write(vault.path().join("bets").join("a.md"), "after").unwrap();
    assert_eq!(reported(1000).expect("not reported within a second"), ["bets/a.md"]);
  }

  #[test]
  fn names_a_file_written_the_way_the_program_writes_and_one_that_is_removed() {
    let vault = tempdir().unwrap();
    fs::create_dir_all(vault.path().join("pool")).unwrap();
    let (_watch, reported) = watched(vault.path());

    // Written under another name and moved into place: only the file itself is named.
    write_file(vault.path(), "pool/a.md", "words").unwrap();
    assert_eq!(reported(5000).unwrap(), ["pool/a.md"]);

    fs::remove_file(vault.path().join("pool").join("a.md")).unwrap();
    assert_eq!(reported(5000).unwrap(), ["pool/a.md"]);
  }

  #[test]
  fn stays_quiet_about_what_is_not_the_vaults() {
    let vault = tempdir().unwrap();
    fs::create_dir_all(vault.path().join(".ibeticould")).unwrap();
    fs::create_dir_all(vault.path().join("pool")).unwrap();
    let (_watch, reported) = watched(vault.path());

    fs::write(vault.path().join(".ibeticould").join("kit.json"), "{}").unwrap();
    fs::write(vault.path().join("AGENTS.md"), "notes").unwrap();
    fs::write(vault.path().join("pool").join("picture.png"), "x").unwrap();

    assert!(reported(1200).is_none(), "a change to something else was reported");
  }
}
