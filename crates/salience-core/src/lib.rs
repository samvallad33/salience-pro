//! Read contracts. `owner` reaches the user's live store over loopback; the
//! recorded fixture below backs browser-mode tests only. No Strata writer.
use serde::{Deserialize, Serialize};
pub mod came_back;
pub mod companion;
pub mod connect;
pub mod discovery;
pub mod first_run;
pub mod import;
pub mod arena;
pub mod instant;
pub mod lexicon_fst;
pub mod reflex;
pub mod retrieval;
pub mod h2sk;
pub mod local_ai;
pub mod operator_reader;
pub mod owner;
pub mod plan;
pub mod shell;

pub const MEMORY_ID: &str = "mem-0000000000000001";
pub const RECEIPT_ID: &str = "eff-0000000000000017";

#[derive(Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct IdRequest {
    pub id: String,
}

#[derive(Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct ReadError {
    pub code: &'static str,
    pub message: &'static str,
}

fn invalid() -> ReadError {
    ReadError {
        code: "invalid_id",
        message: "Expected an exact bounded Strata handle",
    }
}

pub fn validate_id(id: &str, prefix: &str) -> Result<(), ReadError> {
    let Some(hex) = id.strip_prefix(prefix) else {
        return Err(invalid());
    };
    if hex.len() != 16
        || !hex
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    {
        return Err(invalid());
    }
    Ok(())
}

#[derive(Debug, Serialize, Deserialize, PartialEq)]
pub struct Overview {
    pub schema_version: u8,
    pub source: String,
    pub memory_count: u64,
    pub average_retention: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shell: Option<shell::ShellStatus>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct BackfillReceipt {
    pub memory_id: String,
    pub trigger_id: String,
    pub receipt_id: String,
    pub old_score: f64,
    pub new_score: f64,
    // Decimal strings preserve the Q32.32 integers through JS without rounding.
    pub old_stability_q: String,
    pub new_stability_q: String,
    pub shared_entity: String,
    pub reason: String,
    pub timestamp: String,
    pub timestamp_ms: u64,
    pub undo_of: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ReceiptView {
    pub schema_version: u8,
    pub source: &'static str,
    #[serde(flatten)]
    pub receipt: BackfillReceipt,
}

#[derive(Debug, Serialize, Deserialize, PartialEq)]
pub struct MemoryDetail {
    pub schema_version: u8,
    pub source: String,
    pub id: String,
    pub content: String,
    pub salience: f64,
}

#[derive(Debug, Deserialize)]
struct Fixture {
    memory_count: u64,
    memory_content: String,
    backfill_receipt: BackfillReceipt,
}

#[derive(Debug)]
pub struct FixtureReader {
    data: Fixture,
    shell: Option<shell::ShellStatus>,
}

impl FixtureReader {
    pub fn recorded_maya() -> Result<Self, serde_json::Error> {
        serde_json::from_str(include_str!("../../../fixtures/maya-dinner/recorded.json"))
            .map(|data| Self { data, shell: None })
    }

    pub fn with_shell(mut self, fixture: bool) -> Self {
        self.shell = Some(if fixture {
            shell::ShellStatus::fixture()
        } else {
            shell::ShellStatus::disconnected()
        });
        self
    }
    fn require_fixture(&self) -> Result<(), ReadError> {
        if self
            .shell
            .as_ref()
            .is_some_and(|s| s.mode == "disconnected")
        {
            return Err(ReadError {
                code: "disconnected",
                message: "No verified local owner is connected",
            });
        }
        Ok(())
    }

    pub fn overview(&self) -> Overview {
        Overview {
            schema_version: 1,
            source: if self.require_fixture().is_ok() {
                "recorded_maya_fixture"
            } else {
                "disconnected"
            }
            .into(),
            memory_count: if self.require_fixture().is_ok() {
                self.data.memory_count
            } else {
                0
            },
            average_retention: None,
            shell: self.shell.clone(),
        }
    }

    pub fn memory(&self, request: IdRequest) -> Result<MemoryDetail, ReadError> {
        self.require_fixture()?;
        validate_id(&request.id, "mem-")?;
        if request.id != self.data.backfill_receipt.memory_id {
            return Err(not_found());
        }
        Ok(MemoryDetail {
            schema_version: 1,
            source: "recorded_maya_fixture".into(),
            id: request.id,
            content: self.data.memory_content.clone(),
            salience: self.data.backfill_receipt.new_score,
        })
    }

    pub fn receipt(&self, request: IdRequest) -> Result<&BackfillReceipt, ReadError> {
        self.require_fixture()?;
        validate_id(&request.id, "eff-")?;
        if request.id != self.data.backfill_receipt.receipt_id {
            return Err(not_found());
        }
        Ok(&self.data.backfill_receipt)
    }

    pub fn trace(&self, request: IdRequest) -> Result<(), ReadError> {
        self.require_fixture()?;
        validate_id(&request.id, "mem-")?;
        Err(ReadError {
            code: "unavailable",
            message: "Per-memory audit history is not present in this recorded fixture",
        })
    }
}

fn not_found() -> ReadError {
    ReadError {
        code: "not_found",
        message: "Handle is not present in the recorded fixture",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn reader() -> FixtureReader {
        FixtureReader::recorded_maya().expect("valid reviewed fixture")
    }
    fn request(id: &str) -> IdRequest {
        IdRequest { id: id.into() }
    }
    #[test]
    fn overview_preserves_unknown_retention() {
        let o = reader().overview();
        assert_eq!(o.memory_count, 5);
        assert_eq!(o.average_retention, None);
    }
    #[test]
    fn memory_is_exact_recorded_reaction() {
        let m = reader().memory(request(MEMORY_ID)).unwrap();
        assert_eq!(m.content, "Maya felt off after dinner at Bangkok Garden");
        assert_eq!(m.salience, 1.881684690946713);
    }
    #[test]
    fn receipt_preserves_exact_integers_and_reason() {
        let r = reader();
        let receipt = r.receipt(request(RECEIPT_ID)).unwrap();
        assert_eq!(receipt.old_stability_q, "5387849473");
        assert_eq!(receipt.new_stability_q, "8081774209");
        assert_eq!(receipt.shared_entity, "person:Maya");
        assert!(
            receipt
                .reason
                .contains("does not imply anything about ingredients")
        );
    }
    #[test]
    fn trace_never_fabricates_audit_events() {
        assert_eq!(
            reader().trace(request(MEMORY_ID)).unwrap_err().code,
            "unavailable"
        );
    }
    #[test]
    fn unknown_valid_ids_are_not_found() {
        assert_eq!(
            reader()
                .memory(request("mem-0000000000000002"))
                .unwrap_err()
                .code,
            "not_found"
        );
        assert_eq!(
            reader()
                .receipt(request("eff-0000000000000002"))
                .unwrap_err()
                .code,
            "not_found"
        );
    }
    #[test]
    fn reject_paths_urls_commands_unicode_and_oversized_ids() {
        for id in [
            "../.operator",
            "https://evil.example",
            "ALLOW ONCE",
            "mem-000000000000000A",
            "mem-000000000000000é",
            "mem-00000000000000010",
            "eff-0000000000000017",
            "mem-0000000000000001\n",
        ] {
            assert!(reader().memory(request(id)).is_err(), "accepted {id}");
        }
    }
    #[test]
    fn reject_unknown_request_fields() {
        assert!(
            serde_json::from_str::<IdRequest>(
                r#"{"id":"mem-0000000000000001","path":"~/.operator"}"#
            )
            .is_err()
        );
    }
}
