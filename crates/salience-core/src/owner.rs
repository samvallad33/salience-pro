//! The user's own Vestige, reached only through its running owner's loopback
//! dashboard API. No Strata file is opened here: the owner stays the only
//! writer, and every value shown comes from the store it holds.
use serde::Serialize;
use serde_json::{Value, json};
use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::path::Path;
use std::time::Duration;

/// `vestige dashboard --port` default.
pub const DEFAULT_PORT: u16 = 3927;
const MAX_RESPONSE: u64 = 16 << 20;

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct OwnerError {
    pub code: &'static str,
    pub message: String,
}

fn error(code: &'static str, message: impl Into<String>) -> OwnerError {
    OwnerError {
        code,
        message: message.into(),
    }
}

/// A full 4.x id (`mem-` + 16 hex) or a pre-4.0 UUID. Nothing else reaches a URL.
pub fn memory_id(id: &str) -> Result<&str, OwnerError> {
    let hex = |s: &str| {
        s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    };
    let modern = id
        .strip_prefix("mem-")
        .is_some_and(|rest| rest.len() == 16 && hex(rest));
    let groups: Vec<_> = id.split('-').collect();
    let uuid = id.len() == 36
        && groups.iter().map(|g| g.len()).eq([8, 4, 4, 4, 12])
        && groups.iter().all(|g| hex(g));
    if modern || uuid {
        Ok(id)
    } else {
        Err(error("invalid_id", "Expected an exact memory id"))
    }
}

/// A Strata receipt id (`eff-` + hex). Nothing else reaches the undo call.
pub fn receipt_id(id: &str) -> Result<&str, OwnerError> {
    let ok = id.strip_prefix("eff-").is_some_and(|rest| {
        (1..=32).contains(&rest.len())
            && rest
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    });
    if ok {
        Ok(id)
    } else {
        Err(error("invalid_id", "Expected an exact receipt id"))
    }
}

/// Tags whose memories are the gate's, Stara's own bookkeeping or another agent's quote of a raw
/// message: the words in them are not how the person talks.
pub const MACHINE_TAGS: [&str; 6] = [
    "operator-stop",
    "operator-permit",
    "companion-link",
    "companion-filing",
    "companion-asked",
    "companion-answered",
];

/// What part of a store adds to Stara's tag index, from `Owner::scan`.
#[derive(Default, Debug)]
pub struct Scan {
    /// Every memory read, by id.
    pub ids: std::collections::HashSet<String>,
    /// Every tag and how many of the memories read carry it.
    pub tags: std::collections::HashMap<String, u64>,
    /// Every word the memories use, in lower case, machine notes left out.
    pub words: std::collections::HashSet<String>,
    /// The words of the person's own chats with Stara and their imports: how they talk.
    pub own: std::collections::HashSet<String>,
    /// The person's own words: (word, meaning, when saved), from memories tagged word:X and means:Y.
    pub personal: Vec<(String, String, String)>,
    /// How many memories the store holds.
    pub total: u64,
    /// True when the read reached the oldest memory without meeting one read before.
    pub complete: bool,
}

impl Scan {
    fn add(&mut self, memory: &Value) {
        let tags: Vec<&str> = memory["tags"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .collect();
        // Receipts, gate stops and Stara's own links, filings and questions quote raw messages,
        // typos included, so their words are left out.
        let machine = tags.iter().any(|t| {
            ["op-receipt-", "op-permit-", "op-rule-"]
                .iter()
                .any(|p| t.starts_with(p))
                || MACHINE_TAGS.contains(t)
        });
        let theirs = tags.iter().any(|t| *t == "companion" || *t == "imported");
        if !machine {
            for word in memory["content"]
                .as_str()
                .unwrap_or_default()
                .split(|c: char| !c.is_alphanumeric())
                .filter(|w| !w.is_empty())
            {
                if theirs {
                    self.own.insert(word.to_lowercase());
                }
                self.words.insert(word.to_lowercase());
            }
        }
        let (mut word, mut means) = (None, None);
        for tag in &tags {
            *self.tags.entry(tag.to_string()).or_insert(0) += 1;
            word = word.or(tag.strip_prefix("word:"));
            means = means.or(tag.strip_prefix("means:"));
        }
        if let (Some(w), Some(m)) = (word, means) {
            let at = memory["createdAt"].as_str().unwrap_or_default().to_string();
            self.personal.push((w.to_string(), m.to_string(), at));
        }
    }
}

#[derive(Clone, Debug)]
pub struct Owner {
    pub port: u16,
    token: Option<String>,
}

impl Owner {
    pub fn new(port: u16, token: Option<String>) -> Self {
        Self {
            port,
            token: token.filter(|t| !t.is_empty()),
        }
    }

    /// Same sources the dashboard uses: `VESTIGE_DASHBOARD_PORT`, then the CLI
    /// default; `VESTIGE_AUTH_TOKEN`, then the store's `auth_token` file.
    pub fn from_env(store: &Path) -> Self {
        let port = std::env::var("VESTIGE_DASHBOARD_PORT")
            .ok()
            .and_then(|p| p.trim().parse().ok())
            .unwrap_or(DEFAULT_PORT);
        let token = std::env::var("VESTIGE_AUTH_TOKEN").ok().or_else(|| {
            std::fs::read_to_string(store.join("auth_token"))
                .ok()
                .map(|t| t.trim().to_string())
        });
        Self::new(port, token)
    }

    pub fn dashboard_url(&self) -> String {
        format!("http://127.0.0.1:{}/dashboard", self.port)
    }

    pub fn health(&self) -> Result<Value, OwnerError> {
        self.send("GET", "/api/health", None)
    }

    /// The same check with a short wait, for app startup: an owner that accepts the connection
    /// but never answers must not hold the window back.
    pub fn answering(&self) -> bool {
        self.send_with("GET", "/api/health", None, Duration::from_secs(3))
            .is_ok()
    }

    /// Newest first, as the owner returns them.
    pub fn recent(&self, limit: u8) -> Result<Value, OwnerError> {
        let limit = limit.clamp(1, 200);
        self.send("GET", &format!("/api/memories?limit={limit}"), None)
    }

    pub fn memory(&self, id: &str) -> Result<Value, OwnerError> {
        self.send("GET", &format!("/api/memories/{}", memory_id(id)?), None)
    }

    /// Memories carrying this exact tag, newest first. Tags are case-sensitive.
    pub fn by_tag(&self, tag: &str, limit: u8) -> Result<Value, OwnerError> {
        let limit = limit.clamp(1, 50);
        let handle = percent(tag);
        self.send(
            "GET",
            &format!("/api/memories?handle={handle}&limit={limit}"),
            None,
        )
    }

    /// How many memories carry each tag across the whole store (the owner's top 200), read-only.
    pub fn tag_counts(&self) -> Result<Value, OwnerError> {
        let stats = self.tool(
            "memory_status",
            json!({"view": "stats", "all_scopes": true}),
        )?;
        Ok(stats["counts"]["byTag"].clone())
    }

    /// Reads the store newest first and returns what every memory in it adds to Stara's tag index:
    /// its tags, the words it uses, and the person's own words. With `seen`, reading stops at the
    /// first page that holds a memory already read, so a refresh costs one page, not the store.
    /// One request at a time: the owner answers them in turn anyway, and other agents share it.
    pub fn scan(
        &self,
        seen: Option<&std::collections::HashSet<String>>,
    ) -> Result<Scan, OwnerError> {
        let mut scan = Scan::default();
        let mut offset = 0u64;
        let mut batch = 200u64;
        loop {
            let page = match self.send(
                "GET",
                &format!("/api/memories?limit={batch}&offset={offset}"),
                None,
            ) {
                Ok(page) => page,
                // A page of very long memories can pass 16 MB: read that stretch in smaller pages.
                Err(e) if e.code == "too_large" && batch > 10 => {
                    batch /= 4;
                    continue;
                }
                Err(e) => return Err(e),
            };
            scan.total = page["total"].as_u64().unwrap_or(0);
            let memories = page["memories"].as_array().cloned().unwrap_or_default();
            let mut reached = false;
            for memory in &memories {
                let Some(id) = memory["id"].as_str() else {
                    continue;
                };
                if seen.is_some_and(|s| s.contains(id)) {
                    reached = true;
                    continue;
                }
                // A write while reading shifts the pages by one: a memory read twice counts once.
                if scan.ids.insert(id.to_string()) {
                    scan.add(memory);
                }
            }
            offset += memories.len() as u64;
            if reached || memories.is_empty() || offset >= scan.total {
                scan.complete = !reached;
                return Ok(scan);
            }
        }
    }

    /// How many memories in the whole store carry exactly this tag; 0 when none does, or when the
    /// handle names something other than a tag.
    pub fn count(&self, tag: &str) -> u64 {
        self.send(
            "GET",
            &format!("/api/memories?handle={}&limit=1&offset=0", percent(tag)),
            None,
        )
        .ok()
        .filter(|v| v["resolution"]["kind"] == "tag")
        .and_then(|v| v["total"].as_u64())
        .unwrap_or(0)
    }

    /// The newest `limit` memories carrying an exact tag, newest first. The handle listing pages
    /// oldest first, so this reads the total and fetches the last page.
    pub fn newest(&self, tag: &str, limit: u8) -> Result<Value, OwnerError> {
        let limit = u64::from(limit.clamp(1, 50));
        let handle = percent(tag);
        let page = |offset: u64| {
            self.send(
                "GET",
                &format!("/api/memories?handle={handle}&limit={limit}&offset={offset}"),
                None,
            )
        };
        let first = page(0)?;
        let total = first["total"].as_u64().unwrap_or(0);
        let mut listing = if total > limit {
            page(total - limit)?
        } else {
            first
        };
        if let Some(list) = listing["memories"].as_array_mut() {
            list.sort_by(|a, b| {
                b["createdAt"]
                    .as_str()
                    .unwrap_or("")
                    .cmp(a["createdAt"].as_str().unwrap_or(""))
                    .then_with(|| {
                        b["id"]
                            .as_str()
                            .unwrap_or("")
                            .cmp(a["id"].as_str().unwrap_or(""))
                    })
            });
        }
        Ok(listing)
    }

    /// How many live memories carry an exact tag, and the ids of up to `max` of them, read page by
    /// page from the owner. Counting from the store means a count can't be reset by editing a file.
    pub fn tag_ids(&self, tag: &str, max: usize) -> Result<(u64, Vec<String>), OwnerError> {
        let handle = percent(tag);
        let mut ids = Vec::new();
        let mut total = 0;
        let mut offset = 0u64;
        loop {
            let page = self.send(
                "GET",
                &format!("/api/memories?handle={handle}&limit=50&offset={offset}"),
                None,
            )?;
            total = page["total"].as_u64().unwrap_or(total);
            let list = page["memories"].as_array().cloned().unwrap_or_default();
            ids.extend(
                list.iter()
                    .filter_map(|m| m["id"].as_str().map(str::to_string)),
            );
            offset += 50;
            if list.is_empty() || offset >= total || ids.len() >= max {
                break;
            }
        }
        ids.truncate(max);
        Ok((total, ids))
    }

    /// Saves through the owner's gate; Backfill auto-fires on this save.
    pub fn ingest(
        &self,
        content: &str,
        node_type: &str,
        tags: &[String],
    ) -> Result<Value, OwnerError> {
        self.tool(
            "smart_ingest",
            json!({"content": content, "node_type": node_type, "tags": tags,
                   "source": "Vestige companion chat"}),
        )
    }

    /// Saves up to 20 memories in one gated call. Each item carries its own
    /// tags, source, original moment (`occurredAt`) and idempotency key, so a
    /// repeated import replays instead of duplicating.
    pub fn ingest_batch(&self, items: &[Value]) -> Result<Value, OwnerError> {
        if items.is_empty() || items.len() > 20 {
            return Err(error("invalid_batch", "Save 1 to 20 memories at a time"));
        }
        self.tool(
            "smart_ingest",
            json!({"items": items, "batchMergePolicy": "smart"}),
        )
    }

    /// Every admitted Backfill change and undo in the user's scope.
    pub fn receipts(&self) -> Result<Value, OwnerError> {
        self.tool("backfill", json!({"action": "receipts"}))
    }

    /// What Backfill would raise or lower if this memory were the trigger.
    /// `dry_run` appends nothing to the log, not even a tool trace.
    pub fn preview(&self, trigger: &str) -> Result<Value, OwnerError> {
        self.tool(
            "backfill",
            json!({"action": "run", "trigger_id": memory_id(trigger)?,
                   "dry_run": true, "manual": true, "lookback_days": 365}),
        )
    }

    /// Runs Backfill for a memory that was just saved, as if its save had carried a personal fact:
    /// older memories sharing an exact identity with it (the last 30 days, like the automatic run)
    /// are raised, each with its own receipt and Undo.
    /// Runs Backfill now from `trigger`, as far back as the engine reaches (a year).
    pub fn backfill_now(&self, trigger: &str) -> Result<Value, OwnerError> {
        self.tool(
            "backfill",
            json!({"action": "run", "trigger_id": memory_id(trigger)?,
                   "dry_run": false, "manual": true, "lookback_days": 365}),
        )
    }
    /// Saves a link Stara writes for a raise. Always a new memory, even when the words repeat, so
    /// each raise has its own trigger.
    pub fn ingest_link(&self, content: &str, tags: &[String]) -> Result<Value, OwnerError> {
        self.tool(
            "smart_ingest",
            json!({"content": content, "node_type": "note", "tags": tags, "forceCreate": true,
                   "source": "Vestige companion link"}),
        )
    }

    /// One memory's write receipt, with the hash chain of the whole log recomputed: whether every
    /// frame still links, how many were checked, and whether the gate admitted the write.
    pub fn seal(&self, id: &str) -> Result<Value, OwnerError> {
        let id = memory_id(id)?;
        self.tool("receipt", json!({"action": "get", "receipt_id": id}))
    }

    /// The person's removal of one wrong label: the same words saved again with every tag but
    /// `tag`, linked as superseding the memory, and the mislabeled version hidden from every read
    /// (its bytes stay in the log; nothing is erased). The label no longer finds the memory.
    pub fn untag(&self, id: &str, tag: &str) -> Result<Value, OwnerError> {
        let id = memory_id(id)?;
        let memory = self.memory(id)?;
        let content = memory["content"].as_str().unwrap_or_default();
        let tags: Vec<&str> = memory["tags"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .collect();
        if content.trim().is_empty() || !tags.contains(&tag) {
            return Err(error("not_found", "That memory doesn't carry that label"));
        }
        let kept: Vec<&str> = tags.into_iter().filter(|t| *t != tag).collect();
        let node_type = memory["nodeType"].as_str().unwrap_or("note");
        let saved = self.tool(
            "smart_ingest",
            json!({"content": content, "node_type": node_type, "tags": kept, "forceCreate": true,
                   "source": "Corrected by the person in Vestige Companion",
                   "links": [{"kind": "supersedes", "to": id}]}),
        )?;
        if saved["nodeId"].as_str().is_none() {
            return Err(error(
                "not_saved",
                "Vestige didn't save the corrected memory",
            ));
        }
        self.tool(
            "suppress",
            json!({"id": id, "reason": format!("The person removed the label {tag}; the corrected memory supersedes it")}),
        )?;
        Ok(saved)
    }

    /// The person's correction of one memory: a successor with the new words and the same tags.
    /// The old version is retired, never erased, and the successor has a new id.
    pub fn correct(&self, id: &str, content: &str) -> Result<Value, OwnerError> {
        let id = memory_id(id)?;
        let content = content.trim();
        if content.is_empty() || content.chars().count() > 4000 {
            return Err(error(
                "invalid_input",
                "Write the corrected memory in up to 4,000 characters",
            ));
        }
        self.tool(
            "memory",
            json!({"action": "edit", "id": id, "content": content,
                   "reason": "Corrected by the person in Vestige Companion"}),
        )
    }

    /// Reverses one Backfill change, restoring the exact earlier stability. Vestige writes its own
    /// receipt for the undo; repeating it changes nothing.
    pub fn undo(&self, receipt: &str) -> Result<Value, OwnerError> {
        let receipt = receipt_id(receipt)?;
        self.tool("backfill", json!({"action": "undo", "receipt_id": receipt}))
    }

    fn tool(&self, name: &str, arguments: Value) -> Result<Value, OwnerError> {
        if self.token.is_none() {
            return Err(error(
                "auth_required",
                "Vestige's auth_token was not found, so Backfill cannot be read",
            ));
        }
        self.send("POST", &format!("/api/mcp/{name}"), Some(arguments))
    }

    fn send(&self, method: &str, path: &str, body: Option<Value>) -> Result<Value, OwnerError> {
        self.send_with(method, path, body, Duration::from_secs(60))
    }

    fn send_with(
        &self,
        method: &str,
        path: &str,
        body: Option<Value>,
        read: Duration,
    ) -> Result<Value, OwnerError> {
        let offline = |e: std::io::Error| {
            error(
                "offline",
                format!("Vestige is not answering on port {}: {e}", self.port),
            )
        };
        let address = SocketAddr::from((Ipv4Addr::LOCALHOST, self.port));
        let mut stream =
            TcpStream::connect_timeout(&address, Duration::from_secs(2)).map_err(offline)?;
        stream.set_read_timeout(Some(read)).map_err(offline)?;
        let body = body.map(|b| b.to_string()).unwrap_or_default();
        // HTTP/1.0 keeps the response close-delimited: no chunked decoding needed.
        let mut request = format!(
            "{method} {path} HTTP/1.0\r\nHost: 127.0.0.1:{}\r\nAccept: application/json\r\n",
            self.port
        );
        if method != "GET" {
            if let Some(token) = &self.token {
                request.push_str(&format!("Authorization: Bearer {token}\r\n"));
            }
            request.push_str(&format!(
                "Content-Type: application/json\r\nContent-Length: {}\r\n",
                body.len()
            ));
        }
        request.push_str("\r\n");
        request.push_str(&body);
        stream.write_all(request.as_bytes()).map_err(offline)?;
        let mut raw = Vec::new();
        stream
            .take(MAX_RESPONSE + 1)
            .read_to_end(&mut raw)
            .map_err(offline)?;
        if raw.len() as u64 > MAX_RESPONSE {
            return Err(error("too_large", "Vestige's response exceeded 16 MB"));
        }
        parse_response(&raw)
    }
}

/// Query-string encoding for an exact tag: unreserved bytes pass, all else is %XX.
fn percent(value: &str) -> String {
    value
        .bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' | b':' => {
                (b as char).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect()
}

fn parse_response(raw: &[u8]) -> Result<Value, OwnerError> {
    let split = raw
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .ok_or_else(|| error("bad_response", "Vestige sent an incomplete response"))?;
    let head = String::from_utf8_lossy(&raw[..split]);
    let status: u16 = head
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse().ok())
        .ok_or_else(|| error("bad_response", "Vestige sent no status"))?;
    let body: Value = serde_json::from_slice(&raw[split + 4..]).map_err(|_| {
        error(
            "bad_response",
            format!("Vestige answered {status} without JSON"),
        )
    })?;
    if (200..300).contains(&status) {
        return Ok(body);
    }
    let message = body
        .get("error")
        .and_then(Value::as_str)
        .unwrap_or("request refused")
        .to_string();
    let code = if status == 401 {
        "auth_required"
    } else {
        "refused"
    };
    Err(error(code, message))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    /// One canned loopback response; returns the request bytes it received.
    fn serve(response: &'static str) -> (u16, std::thread::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let handle = std::thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            let mut buf = vec![0; 4096];
            let n = socket.read(&mut buf).unwrap();
            socket.write_all(response.as_bytes()).unwrap();
            String::from_utf8_lossy(&buf[..n]).into_owned()
        });
        (port, handle)
    }

    #[test]
    fn reads_health_without_credentials() {
        let (port, seen) = serve("HTTP/1.1 200 OK\r\n\r\n{\"status\":\"healthy\"}");
        let owner = Owner::new(port, Some("t0ken".into()));
        assert_eq!(owner.health().unwrap()["status"], "healthy");
        let request = seen.join().unwrap();
        assert!(request.starts_with("GET /api/health HTTP/1.0\r\n"));
        assert!(request.contains(&format!("Host: 127.0.0.1:{port}\r\n")));
        assert!(!request.contains("Authorization"), "token sent on a read");
    }

    #[test]
    fn preview_is_a_dry_run_with_bearer_and_exact_trigger() {
        let (port, seen) = serve("HTTP/1.1 200 OK\r\n\r\n{\"changes\":[]}");
        let owner = Owner::new(port, Some("t0ken".into()));
        owner.preview("mem-00000000000ab6db").unwrap();
        let request = seen.join().unwrap();
        assert!(request.starts_with("POST /api/mcp/backfill HTTP/1.0\r\n"));
        assert!(request.contains("Authorization: Bearer t0ken\r\n"));
        let body = request.split("\r\n\r\n").nth(1).unwrap();
        let body: Value = serde_json::from_str(body).unwrap();
        assert_eq!(body["dry_run"], true);
        assert_eq!(body["trigger_id"], "mem-00000000000ab6db");
    }

    #[test]
    fn refusals_carry_the_owner_message() {
        let (port, _) = serve("HTTP/1.1 401 Unauthorized\r\n\r\n{\"error\":\"no token\"}");
        let err = Owner::new(port, Some("x".into())).receipts().unwrap_err();
        assert_eq!(err.code, "auth_required");
        assert_eq!(err.message, "no token");
    }

    #[test]
    fn missing_token_and_closed_port_are_named() {
        assert_eq!(
            Owner::new(1, None).receipts().unwrap_err().code,
            "auth_required"
        );
        let port = TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        assert_eq!(Owner::new(port, None).health().unwrap_err().code, "offline");
    }

    #[test]
    fn tags_are_encoded_exactly_into_the_query() {
        assert_eq!(percent("place:Bangkok Garden"), "place:Bangkok%20Garden");
        assert_eq!(percent("person:Zoë&x=1"), "person:Zo%C3%AB%26x%3D1");
    }

    #[test]
    fn only_exact_ids_reach_a_url() {
        for ok in [
            "mem-00000000000ab6db",
            "ef6393be-7286-4e26-b778-3b2bcf2fbb15",
        ] {
            assert!(memory_id(ok).is_ok(), "{ok}");
        }
        for bad in [
            "../health",
            "mem-00000000000AB6DB",
            "mem-00000000000ab6db?x=1",
            "ef6393be",
            "ef6393be-7286-4e26-b778-3b2bcf2fbb1g",
            "",
        ] {
            assert!(memory_id(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn only_exact_receipt_ids_reach_an_undo() {
        for ok in ["eff-000000000000014f", "eff-0000000000000002"] {
            assert!(receipt_id(ok).is_ok(), "{ok}");
        }
        for bad in [
            "",
            "eff-",
            "eff-XYZ",
            "mem-000000000000014f",
            "eff-0000000000000002?x=1",
            "../eff-01",
        ] {
            assert!(receipt_id(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn a_correction_needs_words_and_an_exact_id() {
        let owner = Owner::new(1, Some("t".into()));
        assert_eq!(
            owner
                .correct("mem-0000000000000001", "  ")
                .unwrap_err()
                .code,
            "invalid_input"
        );
        assert_eq!(
            owner.correct("../x", "fixed").unwrap_err().code,
            "invalid_id"
        );
        assert_eq!(
            owner.undo("mem-0000000000000001").unwrap_err().code,
            "invalid_id"
        );
    }
}
