//! A Mac with no Vestige yet. The app carries its own `vestige` and `vestige-mcp`
//! (bundled beside the app binary) and gives the person a new Strata store with
//! its own write token, so Retroactive Salience Backfill works from the first
//! message. A store that already exists is never touched.
use std::io::Write;
use std::path::{Path, PathBuf};

/// A program bundled beside the running app (Tauri puts sidecars in Contents/MacOS on a Mac
/// and beside the .exe on Windows, where the name carries `.exe`).
pub fn sidecar(name: &str) -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let path = exe
        .parent()?
        .join(format!("{name}{}", std::env::consts::EXE_SUFFIX));
    path.is_file().then_some(path)
}

/// 32 random bytes from the operating system (getrandom on a Mac, ProcessPrng on Windows), as hex.
fn random_token() -> std::io::Result<String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|e| std::io::Error::other(e.to_string()))?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

/// Prepares a brand-new store folder with a private write token, only when `holds_store` is
/// false and no token exists yet. Returns true when it made one. The owner started afterwards
/// creates the signed log itself and reads this token for every writer, agents included.
pub fn prepare_store(store: &Path, holds_store: bool) -> std::io::Result<bool> {
    let token = store.join("auth_token");
    if holds_store {
        return Ok(false);
    }
    match std::fs::read_to_string(&token) {
        // A real token is kept. An empty or cut-short one (a first run that failed half way)
        // could never authorize a write, so it is replaced.
        Ok(existing) if existing.trim().len() >= 32 => return Ok(false),
        Ok(_) => std::fs::remove_file(&token)?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(e),
    }
    let secret = random_token()?;
    let _created = !store.exists();
    std::fs::create_dir_all(store)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if _created {
            std::fs::set_permissions(store, std::fs::Permissions::from_mode(0o700))?;
        }
    }
    // Written whole beside it, then linked into place: the token is either complete or absent.
    let partial = store.join(format!("auth_token.{}.partial", std::process::id()));
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let placed = options
        .open(&partial)
        .and_then(|mut file| {
            file.write_all(secret.as_bytes())?;
            file.sync_all()
        })
        .and_then(|_| std::fs::hard_link(&partial, &token));
    let _ = std::fs::remove_file(&partial);
    match placed {
        Ok(()) => Ok(true),
        // Another launch placed a token first; theirs is kept.
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Ok(false),
        Err(e) => Err(e),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../.test-tmp")
            .join(format!("{name}-{}", std::process::id()));
        let _ = std::fs::remove_file(dir.join("auth_token"));
        let _ = std::fs::remove_dir(&dir);
        dir
    }

    #[test]
    fn a_new_store_gets_a_private_random_token_once() {
        let store = scratch("first-run");
        assert!(prepare_store(&store, false).unwrap());
        let token = std::fs::read_to_string(store.join("auth_token")).unwrap();
        assert_eq!(token.len(), 64);
        assert!(token.bytes().all(|b| b.is_ascii_hexdigit()));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(store.join("auth_token"))
                .unwrap()
                .permissions()
                .mode();
            assert_eq!(mode & 0o777, 0o600, "only the person can read the token");
        }
        assert!(
            !prepare_store(&store, false).unwrap(),
            "an existing token is kept"
        );
        assert_eq!(
            std::fs::read_to_string(store.join("auth_token")).unwrap(),
            token
        );
        std::fs::remove_file(store.join("auth_token")).unwrap();
        std::fs::remove_dir(&store).unwrap();
    }

    #[test]
    fn an_empty_token_left_by_a_failed_first_run_is_replaced() {
        let store = scratch("empty-token");
        std::fs::create_dir_all(&store).unwrap();
        std::fs::write(store.join("auth_token"), "").unwrap();
        assert!(prepare_store(&store, false).unwrap());
        let token = std::fs::read_to_string(store.join("auth_token")).unwrap();
        assert_eq!(token.len(), 64, "a whole token, never a partial one");
        let left: Vec<_> = std::fs::read_dir(&store)
            .unwrap()
            .map(|e| e.unwrap().file_name())
            .collect();
        assert_eq!(left, ["auth_token"], "no partial file is left behind");
        std::fs::remove_file(store.join("auth_token")).unwrap();
        std::fs::remove_dir(&store).unwrap();
    }

    #[test]
    fn an_existing_store_is_never_touched() {
        let store = scratch("existing");
        assert!(!prepare_store(&store, true).unwrap());
        assert!(!store.exists(), "nothing was created");
    }
}
