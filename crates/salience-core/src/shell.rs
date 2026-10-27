//! Native shell policy. No permit writer.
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

/// The application origin, plus the user's own dashboard on the exact
/// loopback port its owner serves. URL parsing is performed by Tauri first.
pub fn allowed_origin(
    scheme: &str,
    host: Option<&str>,
    port: Option<u16>,
    development: bool,
    dashboard: Option<u16>,
) -> bool {
    (scheme == "tauri" && host == Some("localhost") && port.is_none())
        || (scheme == "http" && host == Some("tauri.localhost") && port.is_none())
        || (development && scheme == "http" && host == Some("127.0.0.1") && port == Some(4174))
        || (scheme == "http"
            && host == Some("127.0.0.1")
            && dashboard.is_some()
            && port == dashboard)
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
            assert!(!allowed_origin(scheme, host, port, false, None));
            assert!(!allowed_origin(scheme, host, port, true, None));
        }
    }
    #[test]
    fn dev_origin_is_never_a_release_origin() {
        assert!(allowed_origin(
            "tauri",
            Some("localhost"),
            None,
            false,
            None
        ));
        assert!(allowed_origin(
            "http",
            Some("tauri.localhost"),
            None,
            false,
            None
        ));
        assert!(allowed_origin(
            "http",
            Some("127.0.0.1"),
            Some(4174),
            true,
            None
        ));
        assert!(!allowed_origin(
            "http",
            Some("127.0.0.1"),
            Some(4174),
            false,
            None
        ));
    }
    #[test]
    fn only_the_owners_exact_dashboard_port() {
        let d = Some(3927);
        assert!(allowed_origin(
            "http",
            Some("127.0.0.1"),
            Some(3927),
            false,
            d
        ));
        for (scheme, host, port) in [
            ("http", Some("127.0.0.1"), Some(3928)),
            ("https", Some("127.0.0.1"), Some(3927)),
            ("http", Some("localhost"), Some(3927)),
            ("http", Some("evil.example"), Some(3927)),
        ] {
            assert!(
                !allowed_origin(scheme, host, port, false, d),
                "{host:?}:{port:?}"
            );
        }
    }
}
