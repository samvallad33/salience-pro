//! Connect your AIs: every agent on this Mac writes into the same Vestige store,
//! so what one learns, every other one (and the universe) can use. Reading the
//! status changes nothing; a config is written only when the person presses
//! Connect, after a backup of the exact file it changes.
use serde::Serialize;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Agent {
    pub id: &'static str,
    pub name: &'static str,
    /// The file that tells this agent which MCP servers to start.
    pub config: PathBuf,
    pub installed: bool,
    /// Some MCP server in that file already runs Vestige.
    pub connected: bool,
    /// The entry Connect adds, shown before anything is written.
    pub entry: Value,
    /// `write` when the app can add the entry itself; otherwise the command to run, or the
    /// snippet to paste for agents whose settings aren't plain JSON.
    pub how: String,
    /// What to do with `how` when it isn't `write`, in plain words.
    pub note: String,
    /// The JSON key that holds this agent's servers (`mcpServers`, or `servers` for VS Code).
    #[serde(skip)]
    pub key: &'static str,
}

/// A server entry that starts Vestige: its program (or the script a launcher runs) is exactly
/// `vestige-mcp` or Vestige's schema proxy, it isn't switched off, and when it names a store it
/// names this one. A path that merely contains the word, such as a project folder, doesn't count.
fn starts_vestige(entry: &Value, store: Option<&Path>) -> bool {
    if entry["disabled"].as_bool() == Some(true) {
        return false;
    }
    let named = |s: &str| {
        matches!(
            Path::new(s).file_name().and_then(|n| n.to_str()),
            Some("vestige-mcp" | "vestige-schema-proxy.py")
        )
    };
    let args: Vec<&str> = entry["args"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect();
    let runs = entry["command"].as_str().is_some_and(named) || args.iter().any(|a| named(a));
    let elsewhere = match (store, args.iter().position(|a| *a == "--data-dir")) {
        (Some(store), Some(at)) => args.get(at + 1).is_none_or(|dir| Path::new(dir) != store),
        _ => false,
    };
    runs && !elsewhere
}

fn runs_vestige(config: &Value, key: &str, store: Option<&Path>) -> bool {
    config[key]
        .as_object()
        .is_some_and(|servers| servers.values().any(|s| starts_vestige(s, store)))
}

fn read(path: &Path) -> Option<Value> {
    serde_json::from_str(&std::fs::read_to_string(path).ok()?).ok()
}

/// A path as one shell word.
fn shell_word(path: &Path) -> String {
    let text = path.display().to_string();
    if !text.is_empty()
        && text
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"/._-+".contains(&b))
    {
        text
    } else {
        format!("'{}'", text.replace('\'', r"'\''"))
    }
}

/// A server path that will still be there tomorrow: not inside a mounted disk image and not a
/// copy macOS runs from a temporary location (App Translocation) until the app is moved.
pub fn lasting(server: &Path) -> bool {
    !server.starts_with("/Volumes") && !server.to_string_lossy().contains("/AppTranslocation/")
}

/// The agents this Mac has, and whether each one already uses Vestige.
pub fn agents(home: &Path, server: &Path) -> Vec<Agent> {
    agents_for(home, server, None)
}

/// Same, with the store every connected agent should write into named explicitly.
/// Where desktop apps keep their settings: ~/Library/Application Support on a Mac,
/// %APPDATA% (AppData\Roaming under the home folder) on Windows.
fn app_support(home: &Path) -> PathBuf {
    if cfg!(windows) {
        home.join("AppData/Roaming")
    } else {
        home.join("Library/Application Support")
    }
}

pub fn agents_for(home: &Path, server: &Path, store: Option<&Path>) -> Vec<Agent> {
    let entry = match store {
        Some(store) => json!({"command": server, "args": ["--data-dir", store]}),
        None => json!({"command": server}),
    };
    let claude_desktop = app_support(home).join("Claude");
    let cursor = home.join(".cursor");
    let claude_code = home.join(".claude.json");
    let status =
        |config: &Path| read(config).is_some_and(|c| runs_vestige(&c, "mcpServers", store));
    let args: Vec<String> = match store {
        Some(store) => vec!["--data-dir".into(), store.display().to_string()],
        None => vec![],
    };
    let line = format!(
        "{}{}",
        shell_word(server),
        store
            .map(|s| format!(" --data-dir {}", shell_word(s)))
            .unwrap_or_default()
    );
    // Any agent that keeps its servers as JSON under `mcpServers` gets the same one-click connect.
    let json_agent = |id: &'static str, name: &'static str, dir: PathBuf, config: PathBuf| Agent {
        id,
        name,
        installed: dir.is_dir(),
        connected: status(&config),
        config,
        entry: entry.clone(),
        how: "write".into(),
        note: String::new(),
        key: "mcpServers",
    };
    let vscode = app_support(home).join("Code/User");
    let vscode_config = vscode.join("mcp.json");
    let codex = home.join(".codex");
    let codex_config = codex.join("config.toml");
    let zed = home.join(".config/zed");
    let goose = home.join(".config/goose");
    let snippet = serde_json::to_string_pretty(&json!({"mcpServers": {"vestige": entry.clone()}}))
        .unwrap_or_default();
    // hardcode-scan: protocol (MCP client registry and JSON configuration schema descriptors)
    let mut more = vec![
        json_agent(
            "windsurf",
            "Windsurf",
            home.join(".codeium/windsurf"),
            home.join(".codeium/windsurf/mcp_config.json"),
        ),
        Agent {
            id: "vscode",
            name: "VS Code",
            installed: vscode.is_dir(),
            connected: read(&vscode_config).is_some_and(|c| runs_vestige(&c, "servers", store)),
            config: vscode_config,
            entry: json!({"type": "stdio", "command": server, "args": args}),
            how: "write".into(),
            note: String::new(),
            key: "servers",
        },
        json_agent(
            "cline",
            "Cline",
            vscode.join("globalStorage/saoudrizwan.claude-dev"),
            vscode.join("globalStorage/saoudrizwan.claude-dev/settings/cline_mcp_settings.json"),
        ),
        json_agent(
            "gemini_cli",
            "Gemini CLI",
            home.join(".gemini"),
            home.join(".gemini/settings.json"),
        ),
        json_agent(
            "lm_studio",
            "LM Studio",
            home.join(".lmstudio"),
            home.join(".lmstudio/mcp.json"),
        ),
        json_agent(
            "kiro",
            "Kiro",
            home.join(".kiro"),
            home.join(".kiro/settings/mcp.json"),
        ),
        json_agent(
            "amazon_q",
            "Amazon Q",
            home.join(".aws/amazonq"),
            home.join(".aws/amazonq/mcp.json"),
        ),
        Agent {
            id: "codex",
            name: "Codex",
            installed: codex.is_dir(),
            connected: std::fs::read_to_string(&codex_config)
                .is_ok_and(|t| t.contains("[mcp_servers.vestige]") && t.contains("vestige-mcp")),
            config: codex_config,
            entry: entry.clone(),
            how: format!("codex mcp add vestige -- {line}"),
            note: "add it with one line in Terminal".into(),
            key: "mcp_servers",
        },
        Agent {
            id: "zed",
            name: "Zed",
            installed: zed.is_dir(),
            connected: false,
            config: zed.join("settings.json"),
            entry: entry.clone(),
            how: serde_json::to_string_pretty(
                &json!({"context_servers": {"vestige": entry.clone()}}),
            )
            .unwrap_or_default(),
            note: "paste this into Zed's settings (Zed: Open Settings)".into(),
            key: "context_servers",
        },
        Agent {
            id: "goose",
            name: "Goose",
            installed: goose.is_dir(),
            connected: std::fs::read_to_string(goose.join("config.yaml"))
                .is_ok_and(|t| t.contains("vestige-mcp")),
            config: goose.join("config.yaml"),
            entry: entry.clone(),
            how: format!(
                "extensions:\n  vestige:\n    enabled: true\n    type: stdio\n    name: vestige\n    cmd: {}\n    args: [{}]\n    timeout: 300",
                server.display(),
                args.iter()
                    .map(|a| format!("\"{a}\""))
                    .collect::<Vec<_>>()
                    .join(", ")
            ),
            note:
                "add this under extensions in ~/.config/goose/config.yaml, or use goose configure"
                    .into(),
            key: "extensions",
        },
        // Every other agent that speaks MCP: the standard entry, ready to paste.
        Agent {
            id: "any",
            name: "Any other AI app",
            installed: true,
            connected: false,
            config: PathBuf::new(),
            entry: entry.clone(),
            how: snippet,
            note: "paste this into any app that supports MCP servers".into(),
            key: "mcpServers",
        },
    ];
    let mut list = vec![
        Agent {
            id: "claude_desktop",
            name: "Claude Desktop",
            config: claude_desktop.join("claude_desktop_config.json"),
            installed: claude_desktop.is_dir(),
            connected: status(&claude_desktop.join("claude_desktop_config.json")),
            entry: entry.clone(),
            how: "write".into(),
            note: String::new(),
            key: "mcpServers",
        },
        Agent {
            id: "cursor",
            name: "Cursor",
            config: cursor.join("mcp.json"),
            installed: cursor.is_dir(),
            connected: status(&cursor.join("mcp.json")),
            entry: entry.clone(),
            how: "write".into(),
            note: String::new(),
            key: "mcpServers",
        },
        Agent {
            id: "claude_code",
            name: "Claude Code",
            config: claude_code.clone(),
            installed: claude_code.is_file(),
            connected: status(&claude_code),
            entry: entry.clone(),
            note: "add it with one line in Terminal".into(),
            key: "mcpServers",
            // Claude Code rewrites this file while it runs; its own CLI adds the server safely.
            how: match store {
                Some(store) => format!(
                    "claude mcp add --scope user vestige -- {} --data-dir {}",
                    shell_word(server),
                    shell_word(store)
                ),
                None => format!(
                    "claude mcp add --scope user vestige -- {}",
                    shell_word(server)
                ),
            },
        },
    ];
    list.append(&mut more);
    list
}

/// Adds Vestige to one agent's MCP config, keeping everything else in the file. Returns the
/// backup path (None when the file did not exist before).
pub fn connect(agent: &Agent) -> Result<Option<PathBuf>, String> {
    if agent.how != "write" {
        return Err(format!("Run this in a terminal: {}", agent.how));
    }
    if agent.connected {
        return Ok(None);
    }
    let existed = agent.config.is_file();
    // A config that is a link is changed where it really lives, so the link survives.
    let target = if existed {
        std::fs::canonicalize(&agent.config).map_err(|e| e.to_string())?
    } else {
        agent.config.clone()
    };
    let original = if existed {
        Some(std::fs::read(&target).map_err(|e| e.to_string())?)
    } else {
        None
    };
    let mut config = match &original {
        Some(bytes) => serde_json::from_slice::<Value>(bytes)
            .map_err(|_| "That config file isn't valid JSON, so it was left alone".to_string())?,
        None => json!({}),
    };
    if !config.is_object() {
        return Err("That config file isn't a JSON object, so it was left alone".into());
    }
    let key = agent.key;
    match &config[key] {
        Value::Null => config[key] = json!({}),
        Value::Object(servers) if servers.contains_key("vestige") => {
            return Err(
                "That config already has a different server named vestige, so it was left alone. \
                 Remove or rename it, then connect again."
                    .into(),
            );
        }
        Value::Object(_) => {}
        _ => {
            return Err(
                "That config's mcpServers isn't a list of servers, so it was left alone".into(),
            );
        }
    }
    let backup = if existed {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or_default();
        let path = target.with_extension(format!("json.vestige-backup-{stamp}"));
        std::fs::copy(&target, &path).map_err(|e| e.to_string())?;
        Some(path)
    } else {
        None
    };
    config[key]["vestige"] = agent.entry.clone();
    if let Some(dir) = target.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(&config).map_err(|e| e.to_string())?;
    // Written whole beside the original, then swapped in, only if the agent didn't change the
    // file meanwhile: the config is never left half written or overwritten blind.
    let partial = target.with_extension(format!("json.vestige-{}.partial", std::process::id()));
    let written = std::fs::write(&partial, text)
        .and_then(|_| {
            if let Ok(meta) = std::fs::metadata(&target) {
                std::fs::set_permissions(&partial, meta.permissions())?;
            }
            // FlushFileBuffers on Windows needs a writable handle.
            std::fs::OpenOptions::new().write(true).open(&partial)?.sync_all()
        })
        .map_err(|e| e.to_string());
    let unchanged = std::fs::read(&target).ok() == original;
    let result = match (written, unchanged) {
        (Err(e), _) => Err(e),
        (Ok(()), false) => {
            Err("That config changed while connecting, so nothing was written. Try again.".into())
        }
        (Ok(()), true) => std::fs::rename(&partial, &target).map_err(|e| e.to_string()),
    };
    if result.is_err() {
        let _ = std::fs::remove_file(&partial);
    }
    result.map(|()| backup)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn home(name: &str) -> PathBuf {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../.test-tmp")
            .join(format!("{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn status_reads_without_writing_and_spots_an_existing_vestige() {
        let home = home("agents-status");
        std::fs::create_dir_all(home.join(".cursor")).unwrap();
        std::fs::write(
            home.join(".cursor/mcp.json"),
            r#"{"mcpServers":{"memory":{"command":"/Users/x/.vestige/vestige-schema-proxy.py"}}}"#,
        )
        .unwrap();
        let list = agents(
            &home,
            Path::new("/Applications/Vestige.app/Contents/MacOS/vestige-mcp"),
        );
        let cursor = list.iter().find(|a| a.id == "cursor").unwrap();
        assert!(cursor.installed && cursor.connected);
        let desktop = list.iter().find(|a| a.id == "claude_desktop").unwrap();
        assert!(!desktop.installed && !desktop.connected);
        assert!(!desktop.config.exists(), "reading status writes nothing");
        let code = list.iter().find(|a| a.id == "claude_code").unwrap();
        assert!(
            code.how
                .starts_with("claude mcp add --scope user vestige -- ")
        );
        assert!(
            connect(code).is_err(),
            "Claude Code is connected with its own CLI"
        );
    }

    #[test]
    fn only_a_server_that_runs_vestige_for_this_store_counts() {
        let store = Path::new("/Users/x/Library/Application Support/com.vestige.core");
        let yes = [
            json!({"command": "/Applications/Companion.app/Contents/MacOS/vestige-mcp"}),
            json!({"command": "python3", "args": ["/Users/x/.vestige/vestige-schema-proxy.py"]}),
            json!({"command": "/opt/vestige-mcp", "args": ["--data-dir", store]}),
        ];
        for entry in yes {
            assert!(starts_vestige(&entry, Some(store)), "{entry}");
        }
        let no = [
            json!({"command": "npx", "args": ["@modelcontextprotocol/server-filesystem", "/Users/x/Developer/vestige"]}),
            json!({"command": "/Users/x/.local/bin/vestige-mcp-marketing"}),
            json!({"command": "/opt/vestige-mcp", "disabled": true}),
            json!({"command": "/opt/vestige-mcp", "args": ["--data-dir", "/Users/x/other-store"]}),
        ];
        for entry in no {
            assert!(!starts_vestige(&entry, Some(store)), "{entry}");
        }
    }

    #[test]
    fn a_different_server_named_vestige_is_left_alone() {
        let home = home("agents-clash");
        std::fs::create_dir_all(home.join(".cursor")).unwrap();
        let config = home.join(".cursor/mcp.json");
        let before = r#"{"mcpServers":{"vestige":{"command":"/Users/x/bin/memsrv"}}}"#;
        std::fs::write(&config, before).unwrap();
        let cursor = agents(
            &home,
            Path::new("/Applications/Companion.app/Contents/MacOS/vestige-mcp"),
        )
        .into_iter()
        .find(|a| a.id == "cursor")
        .unwrap();
        assert!(!cursor.connected);
        assert!(connect(&cursor).is_err());
        assert_eq!(
            std::fs::read_to_string(&config).unwrap(),
            before,
            "nothing written"
        );
    }

    #[test]
    fn connect_names_the_store_and_quotes_paths_for_the_terminal() {
        let home = home("agents-store");
        let server = Path::new("/Applications/Vestige Companion.app/Contents/MacOS/vestige-mcp");
        let store = Path::new("/Users/x/Library/Application Support/com.vestige.core");
        let list = agents_for(&home, server, Some(store));
        let desktop = list.iter().find(|a| a.id == "claude_desktop").unwrap();
        assert_eq!(desktop.entry["args"], json!(["--data-dir", store]));
        let code = list.iter().find(|a| a.id == "claude_code").unwrap();
        assert_eq!(
            code.how,
            "claude mcp add --scope user vestige -- '/Applications/Vestige Companion.app/Contents/MacOS/vestige-mcp' --data-dir '/Users/x/Library/Application Support/com.vestige.core'"
        );
    }

    #[test]
    fn a_disk_image_or_translocated_copy_is_not_a_lasting_path() {
        assert!(lasting(Path::new(
            "/Applications/Companion.app/Contents/MacOS/vestige-mcp"
        )));
        assert!(!lasting(Path::new(
            "/Volumes/Companion/Companion.app/Contents/MacOS/vestige-mcp"
        )));
        assert!(!lasting(Path::new(
            "/private/var/folders/x/AppTranslocation/ABC/d/Companion.app/Contents/MacOS/vestige-mcp"
        )));
    }

    #[test]
    fn connect_keeps_other_servers_and_backs_up_first() {
        let home = home("agents-connect");
        let dir = app_support(&home).join("Claude");
        std::fs::create_dir_all(&dir).unwrap();
        let config = dir.join("claude_desktop_config.json");
        std::fs::write(
            &config,
            r#"{"mcpServers":{"github":{"command":"gh-mcp"}},"theme":"dark"}"#,
        )
        .unwrap();
        let server = Path::new("/Applications/Vestige.app/Contents/MacOS/vestige-mcp");
        let desktop = agents(&home, server)
            .into_iter()
            .find(|a| a.id == "claude_desktop")
            .unwrap();
        assert!(desktop.installed && !desktop.connected);
        let backup = connect(&desktop)
            .unwrap()
            .expect("the original was backed up");
        assert!(std::fs::read_to_string(&backup).unwrap().contains("gh-mcp"));
        let written = read(&config).unwrap();
        assert_eq!(
            written["mcpServers"]["github"]["command"], "gh-mcp",
            "other servers kept"
        );
        assert_eq!(written["theme"], "dark", "other settings kept");
        assert_eq!(
            written["mcpServers"]["vestige"]["command"],
            server.to_str().unwrap()
        );
        let again = agents(&home, server)
            .into_iter()
            .find(|a| a.id == "claude_desktop")
            .unwrap();
        assert!(again.connected);
        assert_eq!(
            connect(&again).unwrap(),
            None,
            "connecting twice changes nothing"
        );
    }
}
