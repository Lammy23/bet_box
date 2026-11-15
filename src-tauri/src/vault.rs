//! Reading and writing a vault: a folder the person chooses, holding one
//! file for each bet, project and pool line, and the rules of their bets.
//! Everything here is plain file work so it can be tested without a window.
//! What the files mean is the page's business: here they are only text.

use serde::Serialize;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// The folders a vault keeps its files in. Bets have a folder for each month inside theirs.
pub const FOLDERS: [&str; 3] = ["bets", "projects", "pool"];

/// The rules of a person's bets, at the top of the vault.
pub const SETTINGS: &str = "settings.json";

/// One file of a vault, unread or read. The page works out what it holds.
#[derive(Debug, Serialize, PartialEq, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
  /// Where it is inside the vault, with `/` between folders.
  pub path: String,
  /// Its text, when it could be read.
  pub text: Option<String>,
  /// Why it could not be read, when it could not.
  pub error: Option<String>,
  /// When it was last changed and when it was made, in milliseconds since 1970.
  pub modified: Option<u64>,
  pub created: Option<u64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultContents {
  pub path: String,
  pub name: String,
  pub files: Vec<FileEntry>,
}

/// Make a new vault folder called `name` inside `parent`, with its three folders.
pub fn create(parent: &Path, name: &str) -> Result<PathBuf, String> {
  let name = name.trim();
  if name.is_empty() {
    return Err("Give the vault a name.".into());
  }
  if name.starts_with('.') || name.ends_with('.') || name.chars().any(|c| r#"\/:*?"<>|"#.contains(c) || c.is_control()) {
    return Err(format!("\"{name}\" cannot be used as a folder name. Leave out \\ / : * ? \" < > | and a dot at either end."));
  }
  if !parent.is_dir() {
    return Err(format!("{} is not a folder. Choose another place for the vault.", parent.display()));
  }

  let vault = parent.join(name);
  if vault.exists() {
    let is_vault = FOLDERS.iter().any(|folder| vault.join(folder).is_dir());
    let is_empty = vault.is_dir() && fs::read_dir(&vault).map_err(describe)?.next().is_none();
    if !is_vault && !is_empty {
      return Err(format!("{} already exists and is not empty. Pick another name, or open it as a vault.", vault.display()));
    }
  }
  for folder in FOLDERS {
    fs::create_dir_all(vault.join(folder)).map_err(describe)?;
  }
  Ok(vault)
}

/// Read every file of a vault. Any folder can be opened as one: what is
/// missing is made when something is first written.
pub fn open(vault: &Path) -> Result<VaultContents, String> {
  if !vault.is_dir() {
    return Err(format!("{} is not a folder. It may have been moved or renamed.", vault.display()));
  }
  let mut paths = Vec::new();
  if vault.join(SETTINGS).is_file() {
    paths.push(vault.join(SETTINGS));
  }
  collect(&vault.join("bets"), true, &mut paths);
  collect(&vault.join("projects"), false, &mut paths);
  collect(&vault.join("pool"), false, &mut paths);
  paths.sort();

  let files = paths.iter().filter_map(|path| relative(vault, path).map(|inside| entry(path, inside))).collect();
  Ok(VaultContents { path: display(vault), name: file_name(vault), files })
}

/// The markdown files in a folder, and in the folders inside it when `deep`.
fn collect(folder: &Path, deep: bool, found: &mut Vec<PathBuf>) {
  let Ok(entries) = fs::read_dir(folder) else { return };
  for path in entries.filter_map(|entry| entry.ok().map(|e| e.path())) {
    if file_name(&path).starts_with('.') {
      continue;
    }
    if path.is_dir() {
      if deep {
        collect(&path, true, found);
      }
    } else if is_markdown(&path) {
      found.push(path);
    }
  }
}

fn is_markdown(path: &Path) -> bool {
  path.extension().is_some_and(|ending| ending.eq_ignore_ascii_case("md"))
}

/// Where `path` is inside the vault, with `/` between folders, if it is one
/// of the vault's own files: the settings, or a markdown file in one of the
/// three folders. Bets may sit a folder deeper. Everything else is not the
/// program's: files for agents, a folder whose name starts with a dot, a
/// file half written.
pub fn relative(vault: &Path, path: &Path) -> Option<String> {
  let inside = path.strip_prefix(vault).ok()?;
  let parts: Vec<String> = inside.components().map(|part| part.as_os_str().to_string_lossy().into_owned()).collect();
  if parts.iter().any(|part| part.starts_with('.')) {
    return None;
  }
  let ours = match parts.as_slice() {
    [only] => only == SETTINGS,
    [folder, ..] if folder == "bets" => is_markdown(path),
    [folder, _] if folder == "projects" || folder == "pool" => is_markdown(path),
    _ => false,
  };
  ours.then(|| parts.join("/"))
}

fn entry(path: &Path, inside: String) -> FileEntry {
  let (modified, created) = match fs::metadata(path) {
    Ok(about) => (about.modified().ok().and_then(millis), about.created().ok().and_then(millis)),
    Err(_) => (None, None),
  };
  match fs::read_to_string(path) {
    Ok(text) => FileEntry { path: inside, text: Some(text), error: None, modified, created },
    Err(error) => FileEntry { path: inside, text: None, error: Some(describe_read(error)), modified, created },
  }
}

fn millis(time: SystemTime) -> Option<u64> {
  time.duration_since(UNIX_EPOCH).ok().map(|since| since.as_millis() as u64)
}

/// Read one file inside the vault. `None` when there is no such file.
pub fn read_file(vault: &Path, inside: &str) -> Result<Option<FileEntry>, String> {
  let target = resolve_inside(vault, inside)?;
  if !target.is_file() {
    return Ok(None);
  }
  Ok(Some(entry(&target, inside.replace('\\', "/"))))
}

/// Write a file inside the vault, making its folders. The file is written
/// whole under another name beside it and then moved into place, so neither
/// the program, an editor, an agent nor a sync tool ever reads half of one.
pub fn write_file(vault: &Path, inside: &str, contents: impl AsRef<[u8]>) -> Result<(), String> {
  let target = resolve_inside(vault, inside)?;
  if let Some(parent) = target.parent() {
    fs::create_dir_all(parent).map_err(describe)?;
  }
  let mut partial = target.clone().into_os_string();
  partial.push(".tmp");
  let partial = PathBuf::from(partial);
  fs::write(&partial, contents).map_err(describe)?;
  fs::rename(&partial, &target).map_err(|error| {
    let _ = fs::remove_file(&partial);
    describe(error)
  })
}

/// Move one of the vault's own files to the Recycle Bin, from where it can
/// be put back. Anything else is refused, so a mistake can never point a
/// removal at the wrong file.
pub fn remove_file(vault: &Path, inside: &str) -> Result<(), String> {
  let target = resolve_inside(vault, inside)?;
  if relative(vault, &target).is_none() || !target.is_file() {
    return Err(format!("\"{inside}\" is not one of this vault's files."));
  }
  trash::delete(&target).map_err(|error| error.to_string())
}

/// Join `inside` onto the vault, refusing anything that could land outside it.
pub fn resolve_inside(vault: &Path, inside: &str) -> Result<PathBuf, String> {
  let path = Path::new(inside);
  let mut target = vault.to_path_buf();
  let mut parts = 0;
  for component in path.components() {
    match component {
      Component::Normal(part) => {
        target.push(part);
        parts += 1;
      }
      Component::CurDir => {}
      _ => return Err(format!("\"{inside}\" is not a path inside the vault.")),
    }
  }
  if parts == 0 {
    return Err(format!("\"{inside}\" is not a path inside the vault."));
  }
  Ok(target)
}

/// The largest export the program will read: far more than a person's bets
/// could come to, and small enough to hold in memory.
const LARGEST_EXPORT: u64 = 256 * 1024 * 1024;

/// Read the JSON file the person exported from the web app's database and
/// picked in the file dialog. It is read and nothing else: never changed,
/// and never sent anywhere.
pub fn read_export(path: &Path) -> Result<String, String> {
  if !path.extension().is_some_and(|ending| ending.eq_ignore_ascii_case("json")) {
    return Err(format!("{} is not a .json file. Choose the file the Firebase console exported.", path.display()));
  }
  let about = fs::metadata(path).map_err(|_| format!("{} could not be found. It may have been moved.", path.display()))?;
  if about.len() > LARGEST_EXPORT {
    return Err(format!("{} is larger than 256 MB, which is more than this can read.", path.display()));
  }
  fs::read_to_string(path).map_err(describe_read)
}

fn file_name(path: &Path) -> String {
  path.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default()
}

fn display(path: &Path) -> String {
  path.to_string_lossy().into_owned()
}

fn describe(error: std::io::Error) -> String {
  error.to_string()
}

fn describe_read(error: std::io::Error) -> String {
  if error.kind() == std::io::ErrorKind::InvalidData {
    "It is not text the program can read. Save it as UTF-8.".into()
  } else {
    error.to_string()
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use tempfile::tempdir;

  #[test]
  fn creates_a_vault_with_its_three_folders() {
    let parent = tempdir().unwrap();
    let vault = create(parent.path(), "  My vault ").unwrap();
    assert_eq!(file_name(&vault), "My vault");
    for folder in FOLDERS {
      assert!(vault.join(folder).is_dir());
    }
    // Making it again is opening it.
    assert_eq!(create(parent.path(), "My vault").unwrap(), vault);
  }

  #[test]
  fn refuses_a_name_that_cannot_be_a_folder_and_a_folder_that_is_in_use() {
    let parent = tempdir().unwrap();
    assert!(create(parent.path(), "  ").is_err());
    assert!(create(parent.path(), "a/b").is_err());
    assert!(create(parent.path(), ".hidden").is_err());
    fs::create_dir_all(parent.path().join("Taken")).unwrap();
    fs::write(parent.path().join("Taken").join("notes.txt"), "mine").unwrap();
    assert!(create(parent.path(), "Taken").unwrap_err().contains("not empty"));
    assert!(create(&parent.path().join("nowhere"), "x").is_err());
  }

  #[test]
  fn reads_every_file_of_the_vault_and_nothing_else() {
    let parent = tempdir().unwrap();
    let vault = create(parent.path(), "v").unwrap();
    write_file(&vault, "bets/2026-11/2026-11-15-1432-write.md", "a bet").unwrap();
    write_file(&vault, "bets/loose.md", "a bet by hand").unwrap();
    write_file(&vault, "projects/rocket.md", "a project").unwrap();
    write_file(&vault, "pool/Call the dentist.MD", "a line").unwrap();
    write_file(&vault, "settings.json", "{}").unwrap();
    // None of these is the program's.
    write_file(&vault, "AGENTS.md", "for agents").unwrap();
    write_file(&vault, ".ibeticould/kit.json", "{}").unwrap();
    write_file(&vault, "pool/picture.png", "not text").unwrap();
    write_file(&vault, "pool/deeper/x.md", "too deep").unwrap();
    write_file(&vault, "projects/.hidden.md", "hidden").unwrap();

    let contents = open(&vault).unwrap();
    assert_eq!(contents.name, "v");
    let paths: Vec<&str> = contents.files.iter().map(|file| file.path.as_str()).collect();
    assert_eq!(paths, ["bets/2026-11/2026-11-15-1432-write.md", "bets/loose.md", "pool/Call the dentist.MD", "projects/rocket.md", "settings.json"]);
    let bet = &contents.files[0];
    assert_eq!(bet.text.as_deref(), Some("a bet"));
    assert!(bet.error.is_none() && bet.modified.is_some());
  }

  #[test]
  fn opens_any_folder_as_a_vault_and_says_when_it_is_not_one() {
    let folder = tempdir().unwrap();
    assert!(open(folder.path()).unwrap().files.is_empty());
    assert!(open(&folder.path().join("gone")).unwrap_err().contains("not a folder"));
  }

  #[test]
  fn names_a_file_that_is_not_text_and_reads_the_rest() {
    let folder = tempdir().unwrap();
    write_file(folder.path(), "pool/good.md", "fine").unwrap();
    write_file(folder.path(), "pool/bad.md", [0xff, 0xfe, 0x00, 0x80]).unwrap();
    let files = open(folder.path()).unwrap().files;
    assert_eq!(files.len(), 2);
    assert!(files[0].text.is_none() && files[0].error.as_deref().unwrap().contains("UTF-8"));
    assert_eq!(files[1].text.as_deref(), Some("fine"));
  }

  #[test]
  fn writes_a_file_whole_and_leaves_nothing_half_written_behind() {
    let folder = tempdir().unwrap();
    write_file(folder.path(), "bets/2026-11/a.md", "first").unwrap();
    write_file(folder.path(), "bets/2026-11/a.md", "second").unwrap();
    assert_eq!(fs::read_to_string(folder.path().join("bets").join("2026-11").join("a.md")).unwrap(), "second");
    let left: Vec<String> = fs::read_dir(folder.path().join("bets").join("2026-11")).unwrap().map(|e| file_name(&e.unwrap().path())).collect();
    assert_eq!(left, ["a.md"]);
  }

  #[test]
  fn reads_one_file_or_says_there_is_none() {
    let folder = tempdir().unwrap();
    write_file(folder.path(), "pool/a.md", "words").unwrap();
    assert_eq!(read_file(folder.path(), "pool/a.md").unwrap().unwrap().text.as_deref(), Some("words"));
    assert!(read_file(folder.path(), "pool/none.md").unwrap().is_none());
  }

  #[test]
  fn never_reaches_outside_the_vault() {
    let folder = tempdir().unwrap();
    for path in ["../outside.md", "/etc/passwd", "C:\\Windows\\x.md", "pool/../../x.md", "", "."] {
      assert!(resolve_inside(folder.path(), path).is_err(), "{path}");
      assert!(write_file(folder.path(), path, "x").is_err(), "{path}");
    }
    assert_eq!(resolve_inside(folder.path(), "./pool/a.md").unwrap(), folder.path().join("pool").join("a.md"));
  }

  #[test]
  fn removes_only_the_vaults_own_files() {
    let folder = tempdir().unwrap();
    write_file(folder.path(), "AGENTS.md", "keep").unwrap();
    assert!(remove_file(folder.path(), "AGENTS.md").is_err());
    assert!(remove_file(folder.path(), "pool/none.md").is_err());
    assert!(remove_file(folder.path(), "../x.md").is_err());
    assert!(folder.path().join("AGENTS.md").is_file());
  }

  #[test]
  fn tells_the_vaults_files_from_everything_else() {
    let vault = Path::new("/v");
    assert_eq!(relative(vault, &vault.join("bets").join("2026-11").join("a.md")).as_deref(), Some("bets/2026-11/a.md"));
    assert_eq!(relative(vault, &vault.join("pool").join("a.md")).as_deref(), Some("pool/a.md"));
    assert_eq!(relative(vault, &vault.join("settings.json")).as_deref(), Some("settings.json"));
    assert!(relative(vault, &vault.join("pool").join("a.md.tmp")).is_none());
    assert!(relative(vault, &vault.join("pool").join("deeper").join("a.md")).is_none());
    assert!(relative(vault, &vault.join(".ibeticould").join("x.md")).is_none());
    assert!(relative(vault, &vault.join("AGENTS.md")).is_none());
    assert!(relative(vault, Path::new("/elsewhere/pool/a.md")).is_none());
  }

  #[test]
  fn reads_an_export_only_from_a_json_file() {
    let folder = tempdir().unwrap();
    fs::write(folder.path().join("export.json"), "{\"users\":{}}").unwrap();
    fs::write(folder.path().join("notes.txt"), "{}").unwrap();
    assert_eq!(read_export(&folder.path().join("export.json")).unwrap(), "{\"users\":{}}");
    assert!(read_export(&folder.path().join("notes.txt")).unwrap_err().contains(".json"));
    assert!(read_export(&folder.path().join("gone.json")).is_err());
  }
}
