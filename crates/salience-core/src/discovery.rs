//! Read-only path planning. Existence checks are injected; discovery never opens a log.
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Platform {
    Mac,
    Linux,
    Windows,
}

#[derive(Debug)]
pub struct Locations {
    pub platform: Platform,
    pub home: PathBuf,
    pub path: Vec<PathBuf>,
    pub explicit_binary: Option<PathBuf>,
    pub explicit_store: Option<PathBuf>,
    pub environment_store: Option<PathBuf>,
    pub data_home: Option<PathBuf>,
    pub appdata: Option<PathBuf>,
    pub npm_prefix: Option<PathBuf>,
}

impl Locations {
    /// The real environment. Apps opened from Finder get a short PATH, so the
    /// known install folders in `discover` still apply.
    pub fn from_env() -> Self {
        let var = |name| std::env::var_os(name).map(PathBuf::from);
        let platform = if cfg!(windows) {
            Platform::Windows
        } else if cfg!(target_os = "macos") {
            Platform::Mac
        } else {
            Platform::Linux
        };
        let mut path: Vec<_> = std::env::var_os("PATH")
            .map(|p| std::env::split_paths(&p).collect())
            .unwrap_or_default();
        path.push("/opt/homebrew/bin".into());
        Self {
            platform,
            home: var("HOME")
                .or_else(|| var("USERPROFILE"))
                .unwrap_or_default(),
            path,
            explicit_binary: var("VESTIGE_MCP_PATH"),
            explicit_store: None,
            environment_store: var("VESTIGE_DATA_DIR"),
            data_home: var("XDG_DATA_HOME"),
            appdata: var("APPDATA"),
            npm_prefix: None,
        }
    }
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct Discovery {
    pub binary: Option<PathBuf>,
    pub cli: Option<PathBuf>,
    pub store: PathBuf,
    pub status: &'static str,
}

pub fn holds_store(
    path: &Path,
    file: &impl Fn(&Path) -> bool,
    dir: &impl Fn(&Path) -> bool,
) -> bool {
    file(&path.join("vestige.db"))
        || (dir(&path.join("log"))
            && ["store.meta", "actor.key", "receipt-signing.key"]
                .iter()
                .any(|name| file(&path.join(name))))
}

pub fn discover(
    loc: &Locations,
    file: impl Fn(&Path) -> bool,
    dir: impl Fn(&Path) -> bool,
) -> Discovery {
    let suffix = if loc.platform == Platform::Windows {
        ".exe"
    } else {
        ""
    };
    let name = format!("vestige-mcp{suffix}");
    let binary = if let Some(explicit) = &loc.explicit_binary {
        file(explicit).then(|| explicit.clone())
    } else {
        let mut candidates: Vec<_> = loc.path.iter().map(|p| p.join(&name)).collect();
        candidates.extend([
            loc.home.join(".local/bin").join(&name),
            PathBuf::from("/usr/local/bin").join(&name),
            loc.home.join(".cargo/bin").join(&name),
        ]);
        if let Some(prefix) = &loc.npm_prefix {
            candidates.push(prefix.join("bin").join(&name));
        }
        candidates.into_iter().find(|p| file(p))
    };
    let cli = binary
        .as_ref()
        .and_then(|p| p.parent())
        .map(|p| p.join(format!("vestige{suffix}")))
        .filter(|p| file(p));
    let store = loc
        .explicit_store
        .clone()
        .or_else(|| loc.environment_store.clone())
        .unwrap_or_else(|| match loc.platform {
            Platform::Mac => loc
                .home
                .join("Library/Application Support/com.vestige.core"),
            Platform::Windows => loc
                .appdata
                .clone()
                .unwrap_or_else(|| loc.home.join("AppData/Roaming"))
                .join("vestige/core/data"),
            Platform::Linux => {
                let root = loc
                    .data_home
                    .clone()
                    .unwrap_or_else(|| loc.home.join(".local/share"));
                let preferred = root.join("vestige");
                let legacy = root.join("core");
                if !holds_store(&preferred, &file, &dir) && holds_store(&legacy, &file, &dir) {
                    legacy
                } else {
                    preferred
                }
            }
        });
    let status = if binary.is_none() {
        "binary_missing"
    } else if cli.is_none() {
        "cli_missing"
    } else if !holds_store(&store, &file, &dir) {
        "store_missing"
    } else {
        "owner_unverified"
    };
    Discovery {
        binary,
        cli,
        store,
        status,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn locations(platform: Platform) -> Locations {
        Locations {
            platform,
            home: "/fixture/Máya home".into(),
            path: vec!["/fixture/bin".into()],
            explicit_binary: None,
            explicit_store: None,
            environment_store: None,
            data_home: None,
            appdata: None,
            npm_prefix: None,
        }
    }
    #[test]
    fn platform_defaults_and_missing_binary() {
        for (platform, expected) in [
            (
                Platform::Mac,
                "Library/Application Support/com.vestige.core",
            ),
            (Platform::Linux, ".local/share/vestige"),
            (Platform::Windows, "AppData/Roaming/vestige/core/data"),
        ] {
            let l = locations(platform);
            let d = discover(&l, |_| false, |_| false);
            assert_eq!(d.store, l.home.join(expected));
            assert_eq!(d.status, "binary_missing");
        }
    }
    #[test]
    fn explicit_store_then_environment_then_default() {
        let mut l = locations(Platform::Linux);
        l.environment_store = Some("/environment".into());
        l.explicit_store = Some("/explicit".into());
        assert_eq!(
            discover(&l, |_| false, |_| false).store,
            PathBuf::from("/explicit")
        );
        l.explicit_store = None;
        assert_eq!(
            discover(&l, |_| false, |_| false).store,
            PathBuf::from("/environment")
        );
    }
    #[test]
    fn bad_explicit_binary_never_silently_falls_back() {
        let mut l = locations(Platform::Mac);
        l.explicit_binary = Some("/missing".into());
        assert!(
            discover(&l, |p| p.starts_with("/fixture"), |_| true)
                .binary
                .is_none()
        );
    }
    #[test]
    fn path_precedes_known_install_and_sibling_cli_required() {
        let l = locations(Platform::Mac);
        let d = discover(&l, |p| p.ends_with("vestige-mcp"), |_| false);
        assert_eq!(d.binary, Some("/fixture/bin/vestige-mcp".into()));
        assert_eq!(d.status, "cli_missing");
    }
    #[test]
    fn linux_legacy_only_when_it_contains_store() {
        let l = locations(Platform::Linux);
        let legacy = l.home.join(".local/share/core");
        let d = discover(
            &l,
            |p| p == legacy.join("store.meta"),
            |p| p == legacy.join("log"),
        );
        assert_eq!(d.store, legacy);
    }
    #[test]
    fn windows_exe_and_no_unproven_ready_status() {
        let l = locations(Platform::Windows);
        let d = discover(&l, |_| true, |_| true);
        assert_eq!(d.binary, Some("/fixture/bin/vestige-mcp.exe".into()));
        assert_eq!(d.cli, Some("/fixture/bin/vestige.exe".into()));
        assert_eq!(d.status, "owner_unverified");
    }
    #[test]
    fn present_executables_are_not_a_store() {
        assert_eq!(
            discover(
                &locations(Platform::Mac),
                |p| p.starts_with("/fixture/bin"),
                |_| false
            )
            .status,
            "store_missing"
        );
    }
}
