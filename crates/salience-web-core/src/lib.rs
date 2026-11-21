// The same portable source is also compiled and tested by salience-core.
// Store access/signatures remain with the caller; this is not a Strata writer.
#[path = "../../salience-core/src/lexicon_fst.rs"]
pub mod lexicon_fst;
#[path = "../../salience-core/src/arena.rs"]
pub mod arena;
#[path = "../../salience-core/src/instant.rs"]
pub mod instant;
#[path = "../../salience-core/src/reflex.rs"]
pub mod reflex;
// Stara Total-Recall Engine: zero-LLM, zero-vector deterministic retrieval.
#[path = "../../salience-core/src/retrieval.rs"]
pub mod retrieval;
// Source snapshot of samvallad33/vestige H²SK receipt core (PR #671).
// Native and browser adapters compile this same pure source; no native daemon.
#[path = "../../salience-core/src/h2sk/mod.rs"]
pub mod h2sk;
use wasm_bindgen::prelude::*;

#[derive(serde::Deserialize)]
struct Compile {prefix:h2sk::LogPrefix,#[serde(default)] options:h2sk::CompileOptions}
#[derive(serde::Deserialize)]
struct Admit {event:h2sk::LogEvent,#[serde(default)] prior:Vec<h2sk::LogEvent>,#[serde(default)] edges:Vec<h2sk::LogEdge>}
#[derive(serde::Deserialize)]
struct Verify {receipt:h2sk::Receipt,options:h2sk::CompileOptions,input:h2sk::GateInput}
fn parsed<T:serde::de::DeserializeOwned>(input:&str)->Result<T,JsValue>{if input.len()>32*1024*1024{return Err(JsValue::from_str("Memory context exceeds the local bound."));}serde_json::from_str(input).map_err(|_|JsValue::from_str("Memory context could not be read."))}
fn json<T:serde::Serialize>(value:&T)->Result<String,JsValue>{serde_json::to_string(value).map_err(|_|JsValue::from_str("Memory context could not be written."))}
#[wasm_bindgen]
pub fn compile_packet(input:&str)->Result<String,JsValue>{let r:Compile=parsed(input)?;json(&h2sk::compile_log_prefix(&r.prefix,&r.options).map_err(|e|JsValue::from_str(&e))?)}
#[wasm_bindgen]
pub fn admit_statement(input:&str)->Result<String,JsValue>{let r:Admit=parsed(input)?;let(event,edges)=h2sk::admit::admit_statement(r.event,&r.prior,&r.edges);json(&serde_json::json!({"event":event,"edges":edges}))}
#[wasm_bindgen]
pub fn verify_reply(input:&str)->Result<String,JsValue>{let r:Verify=parsed(input)?;json(&h2sk::verify_draft(&r.receipt,&r.options,&r.input))}

#[wasm_bindgen]
pub fn reflex_packet(input: &str) -> Result<String, JsValue> {
    if input.len() > 16_000_000 { return Err(JsValue::from_str("The memory packet is too large.")); }
    let request: reflex::Request = serde_json::from_str(input)
        .map_err(|_| JsValue::from_str("The memory packet could not be read."))?;
    serde_json::to_string(&reflex::packet(&request))
        .map_err(|_| JsValue::from_str("The memory packet could not be written."))
}

#[wasm_bindgen]
pub fn quote_turn(input: &str) -> Result<String, JsValue> {
    if input.len() > 512_000 {
        return Err(JsValue::from_str("The local quote context is too large."));
    }
    let request: instant::Request = serde_json::from_str(input)
        .map_err(|_| JsValue::from_str("The local quote context could not be read."))?;
    serde_json::to_string(&instant::compose(&request))
        .map_err(|_| JsValue::from_str("The local quote response could not be written."))
}

#[derive(serde::Deserialize)]
struct VerifyTurnInput {
    envelope: instant::TurnEnvelope,
    candidate: String,
}

#[wasm_bindgen]
pub fn analyze_turn(input: &str) -> Result<String, JsValue> {
    if input.len() > 16 * 1024 * 1024 {
        return Err(JsValue::from_str("The local turn context is too large."));
    }
    let request: instant::Request = serde_json::from_str(input)
        .map_err(|_| JsValue::from_str("The local turn context could not be read."))?;
    serde_json::to_string(&instant::extract_turn_envelope(&request))
        .map_err(|_| JsValue::from_str("The local turn envelope could not be written."))
}

/// Rank sessions and turns for one or more queries. Input is a `retrieval::RankRequest`;
/// unknown fields (benchmark labels such as `has_answer`) are rejected, never read.
#[wasm_bindgen]
pub fn rank_memories(input: &str) -> Result<String, JsValue> {
    if input.len() > 16 * 1024 * 1024 {
        return Err(JsValue::from_str("The retrieval context is too large."));
    }
    let request: retrieval::RankRequest = serde_json::from_str(input)
        .map_err(|e| JsValue::from_str(&format!("The retrieval context could not be read: {e}")))?;
    serde_json::to_string(&retrieval::rank(&request))
        .map_err(|_| JsValue::from_str("The retrieval result could not be written."))
}

#[wasm_bindgen]
pub fn verify_turn_response(input: &str) -> Result<String, JsValue> {
    if input.len() > 512_000 {
        return Err(JsValue::from_str("The verification context is too large."));
    }
    let req: VerifyTurnInput = serde_json::from_str(input)
        .map_err(|_| JsValue::from_str("The verification context could not be read."))?;
    serde_json::to_string(&instant::verify_response(&req.envelope, &req.candidate))
        .map_err(|_| JsValue::from_str("The verification result could not be written."))
}

#[derive(serde::Deserialize)]
struct ScrubInput {
    text: String,
    #[serde(default)]
    known_names: Vec<String>,
    user_name: Option<String>,
}

#[derive(serde::Deserialize)]
struct RestoreInput {
    text: String,
    mappings: Vec<instant::PrivacyCoatMapping>,
}

#[wasm_bindgen]
pub fn scrub_personal_identifiers(input: &str) -> Result<String, JsValue> {
    if input.len() > 512_000 {
        return Err(JsValue::from_str("The scrub context is too large."));
    }
    let req: ScrubInput = serde_json::from_str(input)
        .map_err(|_| JsValue::from_str("The scrub payload could not be read."))?;
    serde_json::to_string(&instant::scrub_personal_identifiers(
        &req.text,
        &req.known_names,
        req.user_name.as_deref(),
    ))
    .map_err(|_| JsValue::from_str("The scrub result could not be written."))
}

#[wasm_bindgen]
pub fn restore_personal_identifiers(input: &str) -> Result<String, JsValue> {
    if input.len() > 512_000 {
        return Err(JsValue::from_str("The restore context is too large."));
    }
    let req: RestoreInput = serde_json::from_str(input)
        .map_err(|_| JsValue::from_str("The restore payload could not be read."))?;
    serde_json::to_string(&instant::restore_personal_identifiers(
        &req.text,
        &req.mappings,
    ))
    .map_err(|_| JsValue::from_str("The restored text could not be written."))
}

#[cfg(target_arch = "wasm32")]
static LEXICON_STAGE: std::sync::Mutex<LexiconStage> = std::sync::Mutex::new(LexiconStage::new());

#[cfg(target_arch = "wasm32")]
struct LexiconStage {
    geo_country: Option<String>,
    geo_admin1: Option<String>,
    geo_cities: Option<String>,
    wn_noun: Option<String>,
    wn_verb: Option<String>,
    wn_adj: Option<String>,
    wn_adv: Option<String>,
}

#[cfg(target_arch = "wasm32")]
impl LexiconStage {
    const fn new() -> Self {
        Self {
            geo_country: None,
            geo_admin1: None,
            geo_cities: None,
            wn_noun: None,
            wn_verb: None,
            wn_adj: None,
            wn_adv: None,
        }
    }
}

#[wasm_bindgen]
pub fn init_vestige_roget(bytes: &[u8]) {
    #[cfg(target_arch = "wasm32")]
    if !bytes.is_empty() {
        vestige_core::roget::init_wasm_data(bytes.to_vec());
    }
}

#[wasm_bindgen]
pub fn init_vestige_lexicon(kind: &str, data: &str) {
    #[cfg(target_arch = "wasm32")]
    {
        if data.is_empty() {
            return;
        }
        match kind {
            "conceptnet" => vestige_core::conceptnet::init_wasm_data(data.to_string()),
            "wikidata" => vestige_core::wikidata::init_wasm_data(data.to_string()),
            "geo_country" | "geo_admin1" | "geo_cities" => {
                if let Ok(mut stage) = LEXICON_STAGE.lock() {
                    match kind {
                        "geo_country" => stage.geo_country = Some(data.to_string()),
                        "geo_admin1" => stage.geo_admin1 = Some(data.to_string()),
                        "geo_cities" => stage.geo_cities = Some(data.to_string()),
                        _ => {}
                    }
                    if stage.geo_country.is_some() && stage.geo_admin1.is_some() && stage.geo_cities.is_some() {
                        vestige_core::geonames::init_wasm_data(
                            stage.geo_country.take().unwrap_or_default(),
                            stage.geo_admin1.take().unwrap_or_default(),
                            stage.geo_cities.take().unwrap_or_default(),
                        );
                    }
                }
            }
            "wn_noun" | "wn_verb" | "wn_adj" | "wn_adv" => {
                if let Ok(mut stage) = LEXICON_STAGE.lock() {
                    match kind {
                        "wn_noun" => stage.wn_noun = Some(data.to_string()),
                        "wn_verb" => stage.wn_verb = Some(data.to_string()),
                        "wn_adj" => stage.wn_adj = Some(data.to_string()),
                        "wn_adv" => stage.wn_adv = Some(data.to_string()),
                        _ => {}
                    }
                    if stage.wn_noun.is_some() && stage.wn_verb.is_some() && stage.wn_adj.is_some() && stage.wn_adv.is_some() {
                        vestige_core::wordnet::init_wasm_data(
                            stage.wn_noun.take().unwrap_or_default(),
                            stage.wn_verb.take().unwrap_or_default(),
                            stage.wn_adj.take().unwrap_or_default(),
                            stage.wn_adv.take().unwrap_or_default(),
                        );
                    }
                }
            }
            _ => {}
        }
    }
    let _ = (kind, data);
}

#[wasm_bindgen]
pub fn vestige_rank_memories(input: &str) -> Result<String, JsValue> {
    if input.len() > 16 * 1024 * 1024 {
        return Err(JsValue::from_str("The Vestige retrieval context is too large."));
    }
    let request: vestige_core::retrieval::RankRequest = serde_json::from_str(input)
        .map_err(|e| JsValue::from_str(&format!("The Vestige retrieval context could not be read: {e}")))?;
    serde_json::to_string(&vestige_core::retrieval::rank(&request))
        .map_err(|_| JsValue::from_str("The Vestige retrieval result could not be written."))
}

/// Initialize zero-copy WordNet 3.1 + Corpus IC + Top-K Sparse PPMI FST lexicon (`stara-lexicon-v2.bin`).
#[wasm_bindgen]
pub fn init_lexicon_v2(bytes: &[u8]) -> Result<String, JsValue> {
    if bytes.is_empty() {
        return Err(JsValue::from_str("Empty lexicon buffer"));
    }
    let (terms, synsets) = lexicon_fst::init_lexicon_v2(bytes.to_vec())
        .map_err(|e| JsValue::from_str(&e))?;
    Ok(format!("{{\"terms\":{terms},\"synsets\":{synsets}}}"))
}

/// Load a zero-copy `rkyv` + `RoaringBitmap` Universe Arena snapshot into WASM linear memory.
#[wasm_bindgen]
pub fn load_arena_snapshot(bytes: &[u8]) -> Result<u32, JsValue> {
    let count = arena::load_live_snapshot(bytes.to_vec())
        .map_err(|e| JsValue::from_str(&e))?;
    Ok(count as u32)
}

/// Build a compacted zero-copy `rkyv` + `RoaringBitmap` binary snapshot from JSON turns.
#[wasm_bindgen]
pub fn build_arena_snapshot(turns_json: &str) -> Result<Vec<u8>, JsValue> {
    #[derive(serde::Deserialize)]
    struct TurnInput {
        id: String,
        content: String,
        #[serde(default)]
        tags: Vec<String>,
        #[serde(default)]
        timestamp: i64,
        #[serde(default)]
        stability: f32,
        #[serde(default)]
        superseded: bool,
    }
    let raw: Vec<TurnInput> = serde_json::from_str(turns_json)
        .map_err(|e| JsValue::from_str(&format!("Invalid arena turns JSON: {e}")))?;
    let turns = raw
        .into_iter()
        .enumerate()
        .map(|(i, t)| arena::ArenaTurn {
            idx: i as u32,
            id: t.id,
            content: t.content,
            tags: t.tags,
            timestamp: t.timestamp,
            stability: t.stability,
            superseded: t.superseded,
            surprisal_s0: 0.0,
            torrens_neighbors: Vec::new(),
        })
        .collect();
    arena::UniverseArena::build_snapshot(turns).map_err(|e| JsValue::from_str(&e))
}

/// Append a single incremental turn into the live WASM RoaringBitmap overlay in <0.1 ms.
#[wasm_bindgen]
pub fn append_arena_turn(
    id: &str,
    content: &str,
    tags_json: &str,
    timestamp: f64,
    stability: f32,
    superseded: bool,
) -> Result<u32, JsValue> {
    let tags: Vec<String> = serde_json::from_str(tags_json).unwrap_or_default();
    arena::append_live_turn(arena::ArenaTurn {
        idx: 0,
        id: id.to_string(),
        content: content.to_string(),
        tags,
        timestamp: timestamp as i64,
        stability,
        superseded,
        surprisal_s0: 0.0,
        torrens_neighbors: Vec::new(),
    })
    .map_err(|e| JsValue::from_str(&e))
}

/// Sub-1.5ms deterministic offline recall over the live zero-copy Arena + FST Lexicon.
#[wasm_bindgen]
pub fn recall_arena(query: &str, now_ms: f64, top_k: usize) -> Result<String, JsValue> {
    let hits = arena::recall_live(query, now_ms as i64, top_k);
    serde_json::to_string(&hits).map_err(|_| JsValue::from_str("Arena recall serialization failed"))
}
