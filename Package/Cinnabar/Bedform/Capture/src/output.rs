//! Windows-safe artifact naming and no-clobber publication.

use std::{
    cell::Cell,
    ffi::OsStr,
    io::{self, Write},
    path::{Component, Path, PathBuf, Prefix},
    sync::atomic::{AtomicU64, Ordering},
};

use cap_fs_ext::{DirExt, FollowSymlinks, MetadataExt, OpenOptionsFollowExt};
use cap_std::{
    ambient_authority,
    fs::{Dir, File, Metadata, OpenOptions},
};

use crate::{Failure, Output, Result, Session, Stamp, contract};

const MANIFEST: &str = "manifest.json";
static TEMP_IDS: AtomicU64 = AtomicU64::new(0);

pub(crate) struct Names<'a> {
    pub session: &'a Session,
    pub trigger: &'a str,
    pub activation: u64,
    pub index: u64,
    pub observed: Stamp,
    pub activated: Stamp,
    pub extension: &'a str,
}

fn invalid(message: &str) -> Failure {
    Failure::new("InvalidPath", message)
}

/// Windows checks apply on every platform so an artifact specification remains portable.
pub(crate) fn segment(name: &str) -> Result<()> {
    let stem = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_uppercase();
    let port = stem
        .strip_prefix("COM")
        .or_else(|| stem.strip_prefix("LPT"));
    if name.is_empty()
        || name.len() > 255
        || name.ends_with(['.', ' '])
        || name
            .chars()
            .any(|c| c.is_control() || "\\/:*?\"<>|~".contains(c))
        || matches!(
            stem.as_str(),
            "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
        )
        || port.is_some_and(|suffix| {
            matches!(
                suffix,
                "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
            )
        })
    {
        return Err(invalid("Unsafe or ambiguous artifact path component"));
    }
    Ok(())
}

fn relative_parts(text: &str) -> Result<Vec<&str>> {
    text.split(['/', '\\'])
        .map(|name| {
            segment(name)?;
            Ok(name)
        })
        .collect()
}

fn basename(text: &OsStr) -> Result<&str> {
    text.to_str()
        .ok_or_else(|| invalid("Artifact paths must be Unicode"))
}

pub(crate) fn artifact_path(cwd: &Path, output: &Output, names: Names<'_>) -> Result<PathBuf> {
    if output.filename.is_some() && output.template.is_some() {
        return Err(invalid("Specify a filename or a template"));
    }
    let directory = match output.directory.as_deref() {
        None => cwd.to_owned(),
        Some(path) if path == Path::new(".") => cwd.to_owned(),
        Some(path) if path.is_absolute() => {
            absolute_parts(path)?;
            path.to_owned()
        }
        Some(path) => {
            let mut directory = cwd.to_owned();
            for part in relative_parts(basename(path.as_os_str())?)? {
                directory.push(part);
            }
            directory
        }
    };
    let name = match output.filename.as_deref() {
        Some(filename) => filename.to_owned(),
        None => expand(
            output
                .template
                .as_deref()
                .unwrap_or(contract::DEFAULT_ARTIFACT_TEMPLATE),
            names,
        )?,
    };
    let mut path = directory;
    for part in relative_parts(&name)? {
        path.push(part);
    }
    if path.as_os_str().len() > 32767 {
        return Err(invalid("Artifact path exceeds the v1 path limit"));
    }
    Ok(path)
}

fn expand(template: &str, names: Names<'_>) -> Result<String> {
    let mut expanded = String::new();
    let mut rest = template;
    while let Some(at) = rest.find(['{', '}']) {
        expanded.push_str(&rest[..at]);
        let token = rest[at..]
            .strip_prefix('{')
            .ok_or_else(|| invalid("Unmatched template brace"))?;
        let (key, remaining) = token
            .split_once('}')
            .ok_or_else(|| invalid("Unclosed template token"))?;
        let value = match key {
            "runId" => names.session.run_id.clone(),
            "playerId" => names.session.player.entity_id.clone(),
            "trigger" => names.trigger.to_owned(),
            "activation" => names.activation.to_string(),
            "index" => names.index.to_string(),
            "tick" => names.observed.tick.unwrap_or(0).to_string(),
            "timestamp" => {
                let micros = names.activated.monotonic_ms * 1000.0;
                if !micros.is_finite() || micros >= u64::MAX as f64 {
                    return Err(invalid("Artifact timestamp exceeds microsecond range"));
                }
                format!("{micros:.0}")
            }
            "ext" => names.extension.to_owned(),
            _ => return Err(invalid("Unknown artifact template token")),
        };
        segment(&value)?;
        expanded.push_str(&value);
        if expanded.len() > 32767 {
            return Err(invalid("Artifact template expansion is too long"));
        }
        rest = remaining;
    }
    expanded.push_str(rest);
    Ok(expanded)
}

pub(crate) fn path_key(path: &Path) -> String {
    path.components()
        .collect::<PathBuf>()
        .to_string_lossy()
        .replace('\\', "/")
        .to_uppercase()
}

fn absolute_parts(path: &Path) -> Result<(PathBuf, Vec<&str>)> {
    if !path.is_absolute() {
        return Err(invalid("An absolute local directory is required"));
    }
    let mut root = PathBuf::new();
    let mut parts = Vec::new();
    for component in path.components() {
        match component {
            Component::Prefix(prefix) if matches!(prefix.kind(), Prefix::Disk(_)) => {
                root.push(prefix.as_os_str())
            }
            Component::RootDir => root.push(component.as_os_str()),
            Component::Normal(name) => {
                let name = basename(name)?;
                segment(name)?;
                parts.push(name);
            }
            _ => return Err(invalid("Traversal, device and UNC paths are unsupported")),
        }
    }
    Ok((root, parts))
}

fn reparse(metadata: &Metadata) -> bool {
    #[cfg(windows)]
    {
        use cap_std::fs::MetadataExt as _;
        metadata.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    {
        metadata.file_type().is_symlink()
    }
}

fn aliases(dir: &Dir, name: &str) -> Result<Vec<std::ffi::OsString>> {
    let key = name.to_uppercase();
    dir.entries()
        .map_err(Failure::io)?
        .filter_map(|entry| match entry {
            Ok(entry) => {
                let name = entry.file_name();
                (name.to_string_lossy().to_uppercase() == key).then_some(Ok(name))
            }
            Err(error) => Some(Err(Failure::io(error))),
        })
        .collect()
}

fn absent(dir: &Dir, name: &str) -> Result<()> {
    let existing = aliases(dir, name)?;
    match dir.symlink_metadata(name) {
        Err(error) if error.kind() == io::ErrorKind::NotFound && existing.is_empty() => Ok(()),
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(Failure::io(error)),
        _ => Err(Failure::new(
            "Collision",
            "Artifact destination already exists",
        )),
    }
}

fn open_directory(path: &Path, create: bool) -> Result<Dir> {
    let (root, parts) = absolute_parts(path)?;
    let mut dir = Dir::open_ambient_dir(root, ambient_authority()).map_err(Failure::io)?;
    for part in parts {
        let names = aliases(&dir, part)?;
        if names.len() > 1 || names.first().is_some_and(|name| name != part) {
            return Err(invalid("Ambiguous directory case alias"));
        }
        match dir.symlink_metadata(part) {
            Ok(metadata) if reparse(&metadata) || !metadata.is_dir() => {
                return Err(invalid(
                    "Artifact directories cannot be links or reparse points",
                ));
            }
            Ok(_) if names.is_empty() => return Err(invalid("Ambiguous directory alias")),
            Ok(_) => {}
            Err(error) if error.kind() == io::ErrorKind::NotFound && create => {
                if let Err(error) = dir.create_dir(part)
                    && (error.kind() != io::ErrorKind::AlreadyExists
                        || aliases(&dir, part)?.as_slice() != [OsStr::new(part)])
                {
                    return Err(Failure::io(error));
                }
            }
            Err(error) => return Err(Failure::io(error)),
        }
        let child = dir
            .open_dir_nofollow(part)
            .map_err(|_| invalid("Cannot open artifact directory without following links"))?;
        if reparse(&child.dir_metadata().map_err(Failure::io)?) {
            return Err(invalid("Opened directory is a reparse point"));
        }
        dir = child;
    }
    Ok(dir)
}

fn same_dir(left: &Dir, right: &Dir) -> Result<()> {
    let left = left.dir_metadata().map_err(Failure::io)?;
    let right = right.dir_metadata().map_err(Failure::io)?;
    if (left.dev(), left.ino()) != (right.dev(), right.ino()) {
        return Err(invalid("Artifact directory was replaced during capture"));
    }
    Ok(())
}

/// Revalidate the named directory before publishing through the retained capability.
pub(crate) struct Destination {
    pub path: PathBuf,
    dir: Dir,
    name: String,
}

impl Destination {
    pub(crate) fn reserve(path: PathBuf) -> Result<Self> {
        let parent = path
            .parent()
            .ok_or_else(|| invalid("Artifact must have a parent directory"))?;
        let name = basename(
            path.file_name()
                .ok_or_else(|| invalid("Missing artifact filename"))?,
        )?
        .to_owned();
        let dir = open_directory(parent, true)?;
        absent(&dir, &name)?;
        Ok(Self { path, dir, name })
    }

    pub(crate) fn publish(&self, write: impl FnOnce(&mut File) -> Result<()>) -> Result<()> {
        let parent = self.path.parent().expect("reserved parent");
        same_dir(&self.dir, &open_directory(parent, false)?)?;
        absent(&self.dir, &self.name)?;
        staged(&self.dir, write, |dir, temp| {
            same_dir(dir, &open_directory(parent, false)?)?;
            absent(dir, &self.name)?;
            dir.hard_link(temp, dir, &self.name).map_err(Failure::io)
        })
    }
}

/// The run has exclusive ownership of its manifest from the initial no-clobber create.
pub(crate) struct Manifest {
    pub path: PathBuf,
    dir: Dir,
    identity: Cell<Option<(u64, u64)>>,
}

impl Manifest {
    pub(crate) fn new(cwd: &Path, run: &str) -> Result<Self> {
        segment(run)?;
        let root = cwd.join(run);
        let path = root.join(MANIFEST);
        let dir = open_directory(&root, true)?;
        absent(&dir, MANIFEST)?;
        Ok(Self {
            path,
            dir,
            identity: Cell::new(None),
        })
    }

    pub(crate) fn write(&self, bytes: &[u8], initial: bool) -> Result<()> {
        let parent = self.path.parent().expect("manifest parent");
        same_dir(&self.dir, &open_directory(parent, false)?)?;
        staged(
            &self.dir,
            |file| file.write_all(bytes).map_err(Failure::io),
            |dir, temp| {
                same_dir(dir, &open_directory(parent, false)?)?;
                let identity = file_identity(dir, temp)?;
                if initial {
                    absent(dir, MANIFEST)?;
                    dir.hard_link(temp, dir, MANIFEST).map_err(Failure::io)?;
                } else {
                    if self.identity.get() != Some(file_identity(dir, MANIFEST)?) {
                        return Err(Failure::new("Collision", "Run manifest was replaced"));
                    }
                    dir.rename(temp, dir, MANIFEST).map_err(Failure::io)?;
                }
                self.identity.set(Some(identity));
                Ok(())
            },
        )
    }
}

fn file_identity(dir: &Dir, name: &str) -> Result<(u64, u64)> {
    let file = dir
        .open_with(
            name,
            OpenOptions::new().read(true).follow(FollowSymlinks::No),
        )
        .map_err(Failure::io)?;
    let meta = file.metadata().map_err(Failure::io)?;
    if reparse(&meta) || !meta.is_file() {
        return Err(invalid("Manifest destination must be a regular file"));
    }
    Ok((meta.dev(), meta.ino()))
}

fn staged(
    dir: &Dir,
    write: impl FnOnce(&mut File) -> Result<()>,
    commit: impl FnOnce(&Dir, &str) -> Result<()>,
) -> Result<()> {
    let (name, mut file) = loop {
        let id = TEMP_IDS.fetch_add(1, Ordering::Relaxed);
        let name = format!(".bedform-capture-{}-{id}.tmp", std::process::id());
        match dir.open_with(&name, OpenOptions::new().write(true).create_new(true)) {
            Ok(file) => break (name, file),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(Failure::io(error)),
        }
    };
    let written = write(&mut file).and_then(|()| file.sync_all().map_err(Failure::io));
    drop(file);
    let result = written.and_then(|()| commit(dir, &name));
    let _ = dir.remove_file(&name);
    result
}
