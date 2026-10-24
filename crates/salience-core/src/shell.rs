//! Native shell policy. No network client, subprocess launcher, or permit writer.
use serde::Serialize;

#[derive(Clone, Debug, serde::Deserialize, Serialize, PartialEq)]
pub struct ShellStatus {
    pub mode: String,
    pub updater: String,
    pub operator: String,
    pub stops: Vec<crate::operator_reader::StopReview>,
}
impl ShellStatus {
    pub fn disconnected() -> Self {
        Self {
            mode: "disconnected".into(),
            updater: "disabled".into(),
            operator: "not_connected".into(),
            stops: vec![],
        }
    }
    pub fn fixture() -> Self {
        Self {
            mode: "recorded_fixture".into(),
            updater: "disabled".into(),
            operator: "synthetic_fixture".into(),
            stops: crate::operator_reader::fixture_stops().stops,
        }
    }
}

/// The main application origin only. URL parsing is performed by Tauri first.
pub fn allowed_origin(
    scheme: &str,
    host: Option<&str>,
    port: Option<u16>,
    development: bool,
) -> bool {
    (scheme == "tauri" && host == Some("localhost") && port.is_none())
        || (scheme == "http" && host == Some("tauri.localhost") && port.is_none())
        || (development && scheme == "http" && host == Some("127.0.0.1") && port == Some(4174))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn no_remote_file_data_or_lookalike_origin() {
        for (scheme, host, port) in [
            ("https", Some("evil.example"), None),
            ("file", None, None),
            ("data", None, None),
            ("http", Some("tauri.localhost.evil.example"), None),
            ("tauri", Some("localhost"), Some(80)),
            ("http", Some("127.0.0.1"), Some(3927)),
        ] {
            assert!(!allowed_origin(scheme, host, port, false));
            assert!(!allowed_origin(scheme, host, port, true));
        }
    }
    #[test]
    fn dev_origin_is_never_a_release_origin() {
        assert!(allowed_origin("tauri", Some("localhost"), None, false));
        assert!(allowed_origin("http", Some("tauri.localhost"), None, false));
        assert!(allowed_origin("http", Some("127.0.0.1"), Some(4174), true));
        assert!(!allowed_origin(
            "http",
            Some("127.0.0.1"),
            Some(4174),
            false
        ));
    }
}
