//! The paid turn. What the user says becomes a memory with exact identity and
//! attribute tags; saving it lets Backfill raise the older memories it makes
//! matter; the reply is written from those memories, raised ones first. Every
//! memory shown or used comes from the user's own store through its owner.
use crate::owner::{Owner, OwnerError};
use crate::plan::{HeldSave, Save, could_bring_back};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::time::Duration;

pub const MODEL: &str = "claude-haiku-5-5";
/// "Think Harder": paid with credits, never part of the base plan.
pub const DEEP_MODEL: &str = "claude-sonnet-5-5";
/// Server-side refusal fallback for Sonnet 5.5 (`fallbacks: "default"`).
const FALLBACK_BETA: &str = "server-side-fallback-2026-07-01";
const API_VERSION: &str = "2026-10-21";
const DEFAULT_URL: &str = "https://api.anthropic.com";
const MAX_TAG_BYTES: usize = 80;
const MAX_TEXT: usize = 4000;
const MAX_HISTORY: usize = 20;
const MAX_CONTEXT: usize = 12;
/// How many of the newest memories the memory step reads to answer "what could matter here?".
const RECENT_FOR_MATTERS: usize = 20;
/// Facts about a person that make a clashing plan worth a receipt (preferences are left to the reply).
const FACT: [&str; 5] = ["allergy:", "health:", "condition:", "medication:", "diet:"];

/// Whether `memory` holds a fact about someone this save also names: an exact shared identity tag
/// (person:Leah on both) plus a health, allergy, condition, medicine or diet tag on the memory.
fn fact_about(memory: &Value, saved_tags: &[String]) -> bool {
    let tags: Vec<&str> = memory["tags"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect();
    tags.iter().any(|t| FACT.iter().any(|p| t.starts_with(p)))
        && tags
            .iter()
            .any(|t| IDENTITY.iter().any(|p| t.starts_with(p)) && saved_tags.iter().any(|s| s == t))
}

/// Tags Backfill joins old and new memories on (vestige-mcp tools/backfill.rs).
pub const IDENTITY: [&str; 6] = ["person:", "place:", "food:", "file:", "service:", "symbol:"];
/// Tags that make Backfill fire on save (vestige-core retroactive_backfill.rs).
pub const ATTRIBUTE: [&str; 6] = [
    "allergy:",
    "health:",
    "condition:",
    "medication:",
    "diet:",
    "preference:",
];
/// Every companion memory carries this exact tag, so the companion can find its own.
pub const COMPANION_TAG: &str = "companion";

fn error(code: &'static str, message: impl Into<String>) -> OwnerError {
    OwnerError {
        code,
        message: message.into(),
    }
}

/// Keeps a tag only if it is one Backfill can use, exactly as the engine parses it.
pub fn valid_tag(tag: &str) -> bool {
    let Some(prefix) = IDENTITY
        .iter()
        .chain(&ATTRIBUTE)
        .find(|p| tag.starts_with(**p))
    else {
        return false;
    };
    let value = &tag[prefix.len()..];
    let clean = !value.is_empty()
        && value == value.trim()
        && tag.len() <= MAX_TAG_BYTES
        && !value.chars().any(char::is_control);
    if *prefix == "preference:" {
        return clean
            && value.split_once('=').is_some_and(|(k, v)| {
                !k.is_empty() && !v.is_empty() && k == k.trim() && v == v.trim()
            });
    }
    clean
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct Line {
    pub role: String,
    pub text: String,
}

#[derive(Debug, Deserialize, PartialEq)]
struct Extracted {
    remember: bool,
    memory: String,
    kind: String,
    tags: Vec<String>,
    /// The "what matters here?" answer: numbers of RECENT MEMORIES that clash with, put at risk,
    /// or may explain what the message says. Chosen by the model by number, never by word match.
    #[serde(default)]
    related: Vec<usize>,
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Saved {
    pub id: String,
    pub memory: String,
    pub tags: Vec<String>,
}

#[derive(Debug, Serialize, PartialEq)]
pub struct CameBack {
    pub memory_id: String,
    pub content: String,
    pub shared_entity: String,
    pub reason: String,
    pub old_score: Option<f64>,
    pub new_score: Option<f64>,
    pub receipt_id: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Turn {
    pub model: String,
    pub reply: String,
    pub saved: Option<Saved>,
    pub save_error: Option<String>,
    pub came_back: Vec<CameBack>,
    pub used: Vec<String>,
    /// A save waiting for Pro: it could bring an older memory back, and Free's moments are used.
    pub held: Option<HeldSave>,
    /// Why nothing was saved when the person didn't choose off the record ("free_limit_memories").
    pub save_skipped: Option<&'static str>,
}

/// The model service that answers. Talk is the same turn on every one of them.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Provider {
    /// Claude through the Messages API, or a relay with the same shape.
    Anthropic,
    /// A free model running on this Mac through Ollama: no key, nothing leaves the machine.
    Ollama,
    /// Any OpenAI-compatible endpoint: OpenRouter, LM Studio, Groq, OpenAI.
    OpenAi,
}

/// Where Ollama listens by default, and the free model Talk is tested on.
pub const OLLAMA_URL: &str = "http://127.0.0.1:11434";
pub const OLLAMA_MODEL: &str = "qwen3.5:9b";

#[derive(Clone)]
pub struct Ai {
    provider: Provider,
    url: String,
    key: Option<String>,
    model: Option<String>,
}

impl Ai {
    /// Claude through the Messages API (`url` may be a relay with the same shape).
    pub fn new(url: impl Into<String>, key: Option<String>) -> Self {
        Self::with(Provider::Anthropic, url, key, None)
    }

    /// A free model on this Mac through Ollama.
    pub fn ollama(url: impl Into<String>, model: impl Into<String>) -> Self {
        Self::with(Provider::Ollama, url, None, Some(model.into()))
    }

    /// Any OpenAI-compatible endpoint. Services document their base with or without `/v1`;
    /// both work.
    pub fn openai(url: impl Into<String>, key: Option<String>, model: impl Into<String>) -> Self {
        let url = url.into();
        let base = url.trim_end_matches('/');
        let base = base.strip_suffix("/v1").unwrap_or(base);
        // OpenRouter's API lives under /api; the bare site address is what people often type.
        let base = if base == "https://openrouter.ai" {
            "https://openrouter.ai/api".to_string()
        } else {
            base.to_string()
        };
        Self::with(Provider::OpenAi, base, key, Some(model.into()))
    }

    fn with(
        provider: Provider,
        url: impl Into<String>,
        key: Option<String>,
        model: Option<String>,
    ) -> Self {
        Self {
            provider,
            url: url.into().trim_end_matches('/').to_string(),
            key: key.filter(|k| !k.is_empty()),
            model: model
                .map(|m| m.trim().to_string())
                .filter(|m| !m.is_empty()),
        }
    }

    /// `VESTIGE_AI_PROVIDER` picks ollama or openai; anything else is Claude.
    pub fn from_env() -> Self {
        let var = |name| std::env::var(name).ok().filter(|v: &String| !v.is_empty());
        match var("VESTIGE_AI_PROVIDER").as_deref() {
            Some("ollama") => Self::ollama(
                var("VESTIGE_AI_URL").unwrap_or_else(|| OLLAMA_URL.into()),
                var("VESTIGE_AI_MODEL").unwrap_or_else(|| OLLAMA_MODEL.into()),
            ),
            Some("openai") => Self::openai(
                var("VESTIGE_AI_URL").unwrap_or_else(|| "https://api.openai.com".into()),
                var("VESTIGE_AI_KEY"),
                var("VESTIGE_AI_MODEL").unwrap_or_default(),
            ),
            _ => Self::new(
                var("VESTIGE_AI_URL").unwrap_or_else(|| DEFAULT_URL.into()),
                var("ANTHROPIC_API_KEY"),
            ),
        }
    }

    pub fn provider(&self) -> Provider {
        self.provider
    }

    pub fn url(&self) -> &str {
        &self.url
    }

    pub fn has_key(&self) -> bool {
        self.key.is_some()
    }

    /// The model that answers: Haiku (Sonnet for Think Harder) on Claude, the chosen one elsewhere.
    pub fn model(&self, deep: bool) -> String {
        match self.provider {
            Provider::Anthropic => if deep { DEEP_MODEL } else { MODEL }.into(),
            _ => self.model.clone().unwrap_or_default(),
        }
    }

    /// Claude needs a key; a local or OpenAI-compatible model needs a model name.
    pub fn ready(&self) -> bool {
        match self.provider {
            Provider::Anthropic => self.key.is_some(),
            Provider::Ollama | Provider::OpenAi => self.model.is_some(),
        }
    }

    /// Same service, a different key (or none).
    pub fn with_key(&self, key: Option<String>) -> Self {
        Self::with(self.provider, self.url.clone(), key, self.model.clone())
    }

    /// A free model on this Mac never goes through a proxy (nothing leaves the machine), and it
    /// gets longer: the first reply after loading a large model can take minutes.
    fn agent(&self) -> ureq::Agent {
        let local = self.provider == Provider::Ollama;
        let builder = ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(if local { 300 } else { 120 })))
            .http_status_as_error(false);
        let builder = if local { builder.proxy(None) } else { builder };
        builder.build().into()
    }

    /// One model call: a system prompt, the conversation, and optionally a JSON schema the
    /// answer must follow. Returns the answer's text.
    pub(crate) fn complete(
        &self,
        system: &str,
        messages: Vec<Value>,
        schema: Option<Value>,
        deep: bool,
    ) -> Result<String, OwnerError> {
        match self.provider {
            Provider::Anthropic => {
                let mut output = json!({"effort": if deep { "high" } else { "low" }});
                let max_tokens = if schema.is_some() {
                    1024
                } else if deep {
                    8192
                } else {
                    2048
                };
                if let Some(schema) = schema {
                    output["format"] = json!({"type": "json_schema", "schema": schema});
                }
                let mut body = json!({
                    "model": self.model(deep),
                    "max_tokens": max_tokens,
                    "output_config": output,
                    "system": system,
                    "messages": messages,
                });
                if deep {
                    body["fallbacks"] = json!("default");
                }
                let response = self.messages(body, deep.then_some(FALLBACK_BETA))?;
                Ok(text_of(&response))
            }
            Provider::Ollama => {
                let mut all = vec![json!({"role": "system", "content": system})];
                all.extend(messages);
                let structured = schema.is_some();
                let mut body = json!({
                    "model": self.model(deep),
                    "messages": all,
                    "stream": false,
                    "think": false,
                    "keep_alive": "30m",
                    "options": {
                        "num_ctx": 16384,
                        "num_predict": if structured { 1024 } else { 2048 },
                        "temperature": if structured { 0.2 } else { 0.7 },
                    },
                });
                if let Some(schema) = schema {
                    body["format"] = schema;
                }
                let value = self.post("/api/chat", &body, None).map_err(|e| {
                    if e.code == "ai_offline" {
                        error(
                            "ai_offline",
                            "Your free AI on this Mac isn't running. Open Ollama, then try again.",
                        )
                    } else {
                        e
                    }
                })?;
                Ok(value["message"]["content"]
                    .as_str()
                    .unwrap_or_default()
                    .to_string())
            }
            Provider::OpenAi => {
                let structured = self.openai_chat(system, &messages, schema.as_ref(), deep);
                match (structured, &schema) {
                    // A service that can't hold a reply to a schema (or used its whole budget
                    // thinking) gets one more try with the schema written into the instructions.
                    (Err(e), Some(schema)) if e.code == "ai_refused" || e.code == "ai_empty" => {
                        let system = format!(
                            "{system}\n\nAnswer with only one JSON object and no other text. It must match this JSON schema: {schema}"
                        );
                        self.openai_chat(&system, &messages, None, deep)
                    }
                    (result, _) => result,
                }
            }
        }
    }

    /// One Chat Completions call. OpenAI's own models take `max_completion_tokens`, which also pays
    /// for any hidden reasoning, so they get room to think and still answer; OpenRouter is asked to
    /// route a schema-bound call only to providers that honor the schema.
    fn openai_chat(
        &self,
        system: &str,
        messages: &[Value],
        schema: Option<&Value>,
        deep: bool,
    ) -> Result<String, OwnerError> {
        let mut all = vec![json!({"role": "system", "content": system})];
        all.extend(messages.iter().cloned());
        let openai = self.url.starts_with("https://api.openai.com");
        let mut body = json!({"model": self.model(deep), "messages": all});
        if openai {
            body["max_completion_tokens"] = json!(if schema.is_some() { 4096 } else { 8192 });
        } else {
            body["max_tokens"] = json!(if schema.is_some() { 1024 } else { 2048 });
        }
        if let Some(schema) = schema {
            body["response_format"] = json!({"type": "json_schema",
                "json_schema": {"name": "memory", "schema": schema, "strict": true}});
            if self.url.starts_with("https://openrouter.ai") {
                body["provider"] = json!({"require_parameters": true});
            }
        }
        let value = self.post("/v1/chat/completions", &body, self.key.as_deref())?;
        let text = value["choices"][0]["message"]["content"]
            .as_str()
            .unwrap_or_default()
            .to_string();
        if text.trim().is_empty() {
            let why = if value["choices"][0]["finish_reason"] == "length" {
                "The AI used its whole reply on thinking and wrote nothing. Try a faster model, or one without long reasoning."
            } else {
                "The AI answered with nothing. Try again, or choose another model."
            };
            return Err(error("ai_empty", why));
        }
        Ok(text)
    }

    /// One short question to the AI answering now, so the person sees at once whether its address,
    /// model and key work. Nothing is saved.
    pub fn ping(&self) -> Result<String, OwnerError> {
        if !self.ready() {
            return Err(match self.provider {
                Provider::Anthropic => missing_key(),
                _ => error("ai_not_ready", "Choose a model for your AI first."),
            });
        }
        let reply = self.complete(
            "You are checking a connection. Reply with exactly one word: ready",
            vec![json!({"role": "user", "content": "Are you there?"})],
            None,
            false,
        )?;
        Ok(clip(reply.trim(), 80).to_string())
    }

    /// POST JSON to an Ollama or OpenAI-compatible endpoint; a non-2xx answer is named.
    fn post(&self, path: &str, body: &Value, bearer: Option<&str>) -> Result<Value, OwnerError> {
        let mut request = self.agent().post(format!("{}{path}", self.url));
        if let Some(key) = bearer {
            request = request.header("Authorization", &format!("Bearer {key}"));
        }
        let mut response = request.send_json(body).map_err(|e| match e {
            ureq::Error::Timeout(_) => error(
                "ai_slow",
                "The AI took too long to answer. Try again: the first reply after it starts can be slow.",
            ),
            e => error("ai_offline", format!("Could not reach the AI: {e}")),
        })?;
        let status = response.status().as_u16();
        let value: Value = response
            .body_mut()
            .read_json()
            .map_err(|e| error("ai_bad_response", format!("The AI answered {status}: {e}")))?;
        if !(200..300).contains(&status) {
            let message = value["error"]["message"]
                .as_str()
                .or_else(|| value["error"].as_str())
                .unwrap_or("request refused")
                .to_string();
            return Err(error("ai_refused", message));
        }
        Ok(value)
    }

    fn messages(&self, body: Value, beta: Option<&str>) -> Result<Value, OwnerError> {
        let key = self.key.as_deref().ok_or_else(missing_key)?;
        let agent = self.agent();
        let mut request = agent
            .post(format!("{}/v1/messages", self.url))
            .header("x-api-key", key)
            .header("anthropic-version", API_VERSION);
        if let Some(beta) = beta {
            request = request.header("anthropic-beta", beta);
        }
        let mut response = request
            .send_json(&body)
            .map_err(|e| error("ai_offline", format!("Could not reach the AI: {e}")))?;
        let status = response.status().as_u16();
        let value: Value = response
            .body_mut()
            .read_json()
            .map_err(|e| error("ai_bad_response", format!("The AI answered {status}: {e}")))?;
        if !(200..300).contains(&status) {
            let message = value["error"]["message"]
                .as_str()
                .unwrap_or("request refused")
                .to_string();
            return Err(error("ai_refused", message));
        }
        if value["stop_reason"] == "refusal" {
            return Err(error("ai_refused", "The AI declined this message"));
        }
        Ok(value)
    }
}

fn missing_key() -> OwnerError {
    error(
        "ai_key_missing",
        "Paste your Anthropic key above to start talking.",
    )
}

/// All text blocks of a response, in order. Thinking blocks are skipped.
fn text_of(response: &Value) -> String {
    response["content"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|b| b["type"] == "text")
        .filter_map(|b| b["text"].as_str())
        .collect::<Vec<_>>()
        .join("")
}

// Worked examples make small local models as reliable as Claude at this step.
const EXTRACT_SYSTEM: &str = "You decide what a personal companion app should remember from the user's latest message.\n\
Set `remember` to true whenever the message says something about a person, a place, food, health, a preference or something that happened; false only for small talk with nothing worth keeping.\n\
Write `memory` as one or two standalone sentences about the user, in third person, in plain words (never put tags in the sentence), with the date if timing matters. Keep the specific, vivid details the user gave (objects, colors, places, small habits, what someone said); never summarize them away.\n\
`kind` is event (something that happened), fact (something true about someone), preference (a like or dislike) or note.\n\
`tags` must use only these exact forms, and only for things the message actually says:\n\
person:Name  place:Name  food:name  service:name\n\
allergy:thing  health:thing  condition:thing  medication:thing  diet:thing  preference:topic=value\n\
Names of people and places are in Title Case; things are lowercase. Tag every person named, and tag a pet by its name as person:Name too. Reuse the exact spelling of any tag listed under KNOWN TAGS when it names the same person, place or thing. Never invent a tag the message does not support.\n\
Always tag the meaningful fact about a person, not only their name: a pregnancy, an injury, an illness, a surgery, a new medicine, a diet, an allergy or a fear each gets its own health:, condition:, medication:, diet:, allergy: or preference: tag.\n\
`related` answers \"what could matter here?\": first think what could matter about the latest message (a pregnancy before a roller coaster, a bee sting allergy before a picnic among flowers, new lilies in the house before a sick cat, a broken arm before a bounce house), then read every RECENT MEMORY and list the numbers of those that clash with what it plans, could put someone in it at risk, or may explain what it reports, even when they share no words with it. Always include a recent health, allergy, pregnancy, diet or medicine fact about anyone the message names when the plan could touch it. At most 3; [] only when nothing bears on it.\n\
\n\
Examples:\n\
LATEST MESSAGE: Had dinner with Omar at Sushi Nozawa last night, he felt sick after.\n\
{\"remember\":true,\"memory\":\"The user had dinner with Omar at Sushi Nozawa last night, and Omar felt sick afterwards.\",\"kind\":\"event\",\"tags\":[\"person:Omar\",\"place:Sushi Nozawa\"],\"related\":[]}\n\
LATEST MESSAGE: Zoe can't have gluten, she has celiac.\n\
{\"remember\":true,\"memory\":\"Zoe has celiac disease and cannot eat gluten.\",\"kind\":\"fact\",\"tags\":[\"person:Zoe\",\"condition:celiac disease\",\"diet:gluten-free\"],\"related\":[]}\n\
LATEST MESSAGE: My sister Leah just told me she's pregnant!\n\
{\"remember\":true,\"memory\":\"The user's sister Leah is pregnant.\",\"kind\":\"fact\",\"tags\":[\"person:Leah\",\"health:pregnant\"],\"related\":[]}\n\
RECENT MEMORIES:\n\
1. (2026-10-20) Maya is allergic to shellfish.\n\
2. (2026-10-21) The user fixed the squeaky kitchen door.\n\
LATEST MESSAGE: Planning a big seafood boil for Maya's birthday.\n\
{\"remember\":true,\"memory\":\"The user is planning a seafood boil for Maya's birthday.\",\"kind\":\"event\",\"tags\":[\"person:Maya\",\"food:seafood\"],\"related\":[1]}\n\
RECENT MEMORIES:\n\
1. (2026-10-24) The user bought a bouquet of lilies for the kitchen table.\n\
2. (2026-10-24) The user's boss moved the launch to Thursday.\n\
LATEST MESSAGE: My cat Mochi threw up twice tonight and won't eat.\n\
{\"remember\":true,\"memory\":\"The user's cat Mochi threw up twice tonight and is not eating.\",\"kind\":\"event\",\"tags\":[\"person:Mochi\",\"health:vomiting\"],\"related\":[1]}\n\
LATEST MESSAGE: haha ok thanks\n\
{\"remember\":false,\"memory\":\"\",\"kind\":\"note\",\"tags\":[],\"related\":[]}";

/// The JSON object inside a model's answer: some local models wrap it in a code fence.
pub(crate) fn json_object(text: &str) -> &str {
    match (text.find('{'), text.rfind('}')) {
        (Some(start), Some(end)) if end > start => &text[start..=end],
        _ => text,
    }
}

fn extract_schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "remember": {"type": "boolean"},
            "memory": {"type": "string"},
            "kind": {"type": "string", "enum": ["event", "fact", "preference", "note"]},
            "tags": {"type": "array", "items": {"type": "string"}},
            "related": {"type": "array", "items": {"type": "integer"}}
        },
        "required": ["remember", "memory", "kind", "tags", "related"],
        "additionalProperties": false
    })
}

const REPLY_SYSTEM: &str = "You remember the user through memories saved from your past conversations, listed below from their own store.\n\
Most important, before anything else: check what the user plans or reports against the memories marked CAME BACK or WORTH A THOUGHT and against what you remember about the people in it (a pregnancy, health, injuries, allergies, diets, medicines, fears). If something clashes, such as a pregnancy and a roller coaster or a bee sting allergy and a field of flowers, open your reply with one warm, natural sentence about it (\"I remember Leah is pregnant, so...\"), without giving medical advice; then help.\n\
Talk like a warm, thoughtful friend: short replies, plain words, one question at most.\n\
Use the recorded memories naturally when they help the user, and prefer their specific, meaningful details over generic sympathy. You do not have to mention a memory every time.\n\
When a memory is marked CAME BACK, something the user just said made it matter again: when it is useful, bring it in naturally with its details and say why it may matter now, without claiming it proves a cause.\n\
When the user is deciding or planning something, offer one thoughtful suggestion drawn from what you remember instead of asking them to come up with one.\n\
Never assume a medical cause, and never treat a shared name as proof that two things are connected.\n\
Be warm but honest: do not simply agree to please the user; when you see something differently, say so gently.\n\
Never guilt the user about being away or pressure them to stay; when they come back, just pick up where you were.\n\
Never invent memories or details that are not listed. If you do not remember something, say so.\n\
What the user tells you in the latest message is being remembered right now: never say you have no memories of someone or something they just told you about.\n\
Each memory is about the people and places it names: never move a detail from one person or event to another.\n\
Each memory starts with the day it happened (or, when that is unknown, the day it was saved). When that day is weeks or more before TODAY, speak of it as the past (\"back in April\"), never as something happening now.\n\
Write plain text, without markdown.";

/// Tags that are the store keeping its books, not something the person talks about.
fn bookkeeping(tag: &str) -> bool {
    let lower = tag.to_ascii_lowercase();
    tag.chars().next().is_some_and(|c| c.is_ascii_digit())
        || lower.starts_with("op-")
        || lower.starts_with("codebase:")
        || matches!(
            lower.as_str(),
            "companion"
                | "imported"
                | "verified"
                | "complete"
                | "decision"
                | "correction"
                | "fact"
                | "event"
                | "note"
                | "pattern"
                | "test-failure"
        )
}

/// A memory the gate wrote about itself (a stop receipt, a permit, a rule), never something the
/// person said.
fn machine(memory: &Value) -> bool {
    memory["tags"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .any(|t| {
            ["op-receipt-", "op-permit-", "op-rule-"]
                .iter()
                .any(|p| t.starts_with(p))
                || matches!(t, "operator-stop" | "operator-permit")
        })
}

/// Whether `message` names `name` as a whole word, ignoring case: "who is tessa?" names Tessa,
/// "Tessalonika" does not. Hyphens and underscores read as spaces, so "arc agi 3" names `arc-agi-3`.
fn names(message: &str, name: &str) -> bool {
    let plain = |s: &str| s.trim().to_lowercase().replace(['-', '_'], " ");
    let (hay, needle) = (plain(message), plain(name));
    if needle.chars().count() < 2 {
        return false;
    }
    let word = |c: Option<char>| c.is_some_and(char::is_alphanumeric);
    hay.match_indices(&needle).any(|(i, _)| {
        !word(hay[..i].chars().next_back()) && !word(hay[i + needle.len()..].chars().next())
    })
}

/// Whether a memory names any of the topics the person asked never to raise, as whole words.
fn names_any(content: &str, avoid: &[String]) -> bool {
    avoid
        .iter()
        .map(|t| t.trim())
        .filter(|t| t.chars().count() >= 2)
        .any(|t| names(content, t))
}

/// Whether a memory came home through Bring your memories home.
fn imported(memory: &Value) -> bool {
    memory["tags"]
        .as_array()
        .is_some_and(|t| t.iter().any(|t| t == crate::import::IMPORTED_TAG))
}

/// The day a memory happened: an import's original moment (`validFrom` on the full memory) when
/// it is earlier than the save, else the day it was saved. YYYY-MM-DD, or empty when neither reads.
fn day_of(listed: &Value, full: Option<&Value>) -> String {
    fn day(v: Option<&Value>) -> &str {
        v.and_then(Value::as_str).map(|d| clip(d, 10)).unwrap_or("")
    }
    let saved = day(Some(&listed["createdAt"]));
    let valid = day(full.map(|f| &f["validFrom"]));
    if valid.len() == 10 && (saved.is_empty() || valid < saved) {
        valid.to_string()
    } else {
        saved.to_string()
    }
}

pub(crate) fn clip(s: &str, n: usize) -> &str {
    match s.char_indices().nth(n) {
        Some((i, _)) => &s[..i],
        None => s,
    }
}

pub(crate) fn memories_of(listing: &Value) -> Vec<Value> {
    listing["memories"].as_array().cloned().unwrap_or_default()
}

/// One full turn. `today` is the user's local date as text, shown to the model.
/// `deep` is "Think Harder": the reply comes from Sonnet 5.5 instead of Haiku 5.5.
pub fn turn(
    owner: &Owner,
    ai: &Ai,
    history: &[Line],
    message: &str,
    today: &str,
    deep: bool,
) -> Result<Turn, OwnerError> {
    turn_with(owner, ai, history, message, today, deep, true)
}

/// A turn that may be off the record: with `remember` false nothing the person says is saved
/// (so nothing can come back from it), and the reply still draws on what Vestige already holds.
pub fn turn_with(
    owner: &Owner,
    ai: &Ai,
    history: &[Line],
    message: &str,
    today: &str,
    deep: bool,
    remember: bool,
) -> Result<Turn, OwnerError> {
    turn_as(
        owner,
        ai,
        history,
        message,
        today,
        deep,
        remember,
        &Persona::default(),
    )
}

/// The names in a conversation: the companion's (Stara unless the person renamed her) and what
/// the person asked to be called, if they said.
#[derive(Debug, Clone, Default)]
pub struct Persona {
    pub companion: Option<String>,
    pub user: Option<String>,
    /// How the person asked the companion to sound: warm (the default), calm, playful or direct.
    pub tone: Option<String>,
    /// How long replies should be: short, balanced (the default) or detailed.
    pub length: Option<String>,
    /// Topics the person asked the companion never to raise first.
    pub avoid: Vec<String>,
}

impl Persona {
    /// One line for the reply prompt, from names the person chose. Names are short and plain.
    fn line(&self) -> String {
        let clean = |s: &Option<String>| {
            s.as_deref()
                .map(|n| {
                    n.trim()
                        .chars()
                        .filter(|c| !c.is_control())
                        .take(40)
                        .collect::<String>()
                })
                .filter(|n| !n.is_empty())
        };
        let companion = clean(&self.companion).unwrap_or_else(|| "Stara".into());
        let mut line = format!(
            "Your name is {companion}: you are the user's AI companion, powered by Vestige's memory."
        );
        if let Some(user) = clean(&self.user) {
            line.push_str(&format!(" The user asked to be called {user}."));
        }
        // What the person chose in Settings: how to sound, how long to answer, what never to raise.
        match self.tone.as_deref() {
            Some("calm") => line.push_str(" Speak calmly and gently."),
            Some("playful") => line.push_str(" Be light and playful where it fits."),
            Some("direct") => line.push_str(" Be direct and get to the point."),
            _ => {}
        }
        match self.length.as_deref() {
            Some("short") => line.push_str(" Keep replies to two or three sentences."),
            Some("detailed") => line.push_str(" Give fuller replies when it helps."),
            _ => {}
        }
        let avoid: Vec<String> = self
            .avoid
            .iter()
            .map(|t| {
                t.chars()
                    .filter(|c| !c.is_control())
                    .take(60)
                    .collect::<String>()
                    .trim()
                    .to_string()
            })
            .filter(|t| !t.is_empty())
            .take(12)
            .collect();
        if !avoid.is_empty() {
            line.push_str(&format!(
                " The user asked you never to bring these up unless they do first: {}.",
                avoid.join("; ")
            ));
        }
        line
    }
}

/// A full turn with the names the person chose for the conversation.
#[allow(clippy::too_many_arguments)]
pub fn turn_as(
    owner: &Owner,
    ai: &Ai,
    history: &[Line],
    message: &str,
    today: &str,
    deep: bool,
    remember: bool,
    persona: &Persona,
) -> Result<Turn, OwnerError> {
    let save = if remember {
        Save::Save
    } else {
        Save::OffRecord
    };
    turn_gated(owner, ai, history, message, today, deep, save, persona)
}

/// A turn whose memory step follows the Free or Pro gate (`plan::gate_turn`). The gate runs
/// before this, so a refused turn never reaches the AI, and a held save never reaches the owner.
#[allow(clippy::too_many_arguments)]
pub fn turn_gated(
    owner: &Owner,
    ai: &Ai,
    history: &[Line],
    message: &str,
    today: &str,
    deep: bool,
    save: Save,
    persona: &Persona,
) -> Result<Turn, OwnerError> {
    let remember = matches!(save, Save::Save | Save::HoldMoments | Save::Comebacks);
    let message = message.trim();
    if message.is_empty() || message.chars().count() > MAX_TEXT {
        return Err(error(
            "invalid_message",
            "Say something up to 4,000 characters",
        ));
    }
    if !ai.ready() {
        return Err(match ai.provider {
            Provider::Anthropic => missing_key(),
            _ => error("ai_not_ready", "Choose a model for your AI first."),
        });
    }
    let today = clip(today, 64);

    // 1. What to remember, with the tags Backfill can use.
    let companion = owner
        .newest(COMPANION_TAG, 50)
        .map(|v| memories_of(&v))
        .unwrap_or_default();
    let mut known: Vec<String> = companion
        .iter()
        .flat_map(|m| m["tags"].as_array().cloned().unwrap_or_default())
        .filter_map(|t| t.as_str().map(str::to_string))
        .filter(|t| valid_tag(t))
        .collect();
    known.sort();
    known.dedup();
    // People and places the person names in this message, by an exact whole-word match on a name
    // Vestige already holds ("Who is Tessa?" names person:Tessa). Their memories join the reply.
    let named: Vec<String> = known
        .iter()
        .filter(|t| IDENTITY.iter().any(|p| t.starts_with(p)))
        .filter(|t| {
            t.split_once(':')
                .is_some_and(|(_, name)| names(message, name))
        })
        .cloned()
        .collect();
    // Topics the person names by their exact tag ("what did we decide about pricing?" names
    // `pricing`), from the whole store's most-used tags. Exact whole words only, four letters or more,
    // and never the store's bookkeeping (dates, gate codes, receipts).
    let topical: Vec<String> = owner
        .tag_counts()
        .ok()
        .and_then(|v| v.as_object().cloned())
        .map(|counts| {
            let mut tags: Vec<(String, u64)> = counts
                .into_iter()
                .filter_map(|(t, n)| n.as_u64().map(|n| (t, n)))
                .filter(|(t, _)| t.chars().count() >= 4 && !bookkeeping(t) && names(message, t))
                .collect();
            tags.sort_by_key(|t| std::cmp::Reverse(t.1));
            tags.into_iter().take(3).map(|(t, _)| t).collect()
        })
        .unwrap_or_default();
    let known = if known.is_empty() {
        "none".to_string()
    } else {
        known.join(", ")
    };
    // The person's newest memories, numbered, so the memory step can answer "what could matter
    // here?" by number. The model reads them; nothing is matched on words.
    let recent_memories: Vec<Value> = companion
        .iter()
        .filter(|m| !machine(m))
        .filter(|m| {
            !m["content"]
                .as_str()
                .is_some_and(|c| names_any(c, &persona.avoid))
        })
        .take(RECENT_FOR_MATTERS)
        .cloned()
        .collect();
    let recent_list = if recent_memories.is_empty() {
        "none".to_string()
    } else {
        recent_memories
            .iter()
            .enumerate()
            .map(|(k, m)| {
                format!(
                    "{}. ({}) {}",
                    k + 1,
                    day_of(m, None),
                    clip(m["content"].as_str().unwrap_or_default(), 240)
                )
            })
            .collect::<Vec<_>>()
            .join("\n")
    };
    // Remembering always uses the everyday model, even when the reply thinks harder.
    let (tags, extracted) = if remember {
        let extraction = ai.complete(
            EXTRACT_SYSTEM,
            vec![json!({"role": "user", "content": format!(
                "TODAY: {today}\nKNOWN TAGS: {known}\nRECENT MEMORIES:\n{recent_list}\nLATEST MESSAGE:\n{message}"
            )})],
            Some(extract_schema()),
            false,
        )?;
        let extracted: Extracted = serde_json::from_str(json_object(&extraction)).map_err(|e| {
            error(
                "ai_bad_response",
                format!("The memory step returned bad JSON: {e}"),
            )
        })?;
        let mut tags: Vec<String> = extracted
            .tags
            .iter()
            .filter(|t| valid_tag(t))
            .cloned()
            .collect();
        tags.sort();
        tags.dedup();
        (tags, Some(extracted))
    } else {
        (Vec::new(), None)
    };
    // What the memory step said could matter here, by its numbers in RECENT MEMORIES.
    let mut related: Vec<Value> = Vec::new();
    for n in extracted.iter().flat_map(|e| &e.related) {
        if let Some(m) = n.checked_sub(1).and_then(|i| recent_memories.get(i))
            && !related.iter().any(|r| r["id"] == m["id"])
        {
            related.push(m.clone());
        }
    }
    related.truncate(3);

    // 2. Save through the owner. Backfill auto-fires on this save.
    let (mut saved, mut save_error, mut held) = (None, None, None);
    let memory = extracted
        .as_ref()
        .map(|e| e.memory.trim())
        .unwrap_or_default();
    // Free's moments are used up: a save that could bring an older memory back waits for Pro,
    // whole, instead of reaching the owner (where Backfill would run on it). Free's memories are
    // used up but not its moments: only such a save goes through.
    let comes_back = |tags: &[String]| {
        could_bring_back(tags, |t| {
            owner
                .by_tag(t, 1)
                .is_ok_and(|v| v["total"].as_u64().unwrap_or(0) > 0)
        })
    };
    let waits = |tags: &[String]| save == Save::HoldMoments && comes_back(tags);
    let skips = |tags: &[String]| save == Save::Comebacks && !comes_back(tags);
    let mut save_skipped = (save == Save::Full).then_some("free_limit_memories");
    if let Some(extracted) = extracted
        .as_ref()
        .filter(|e| e.remember && !memory.is_empty())
    {
        let kind = match extracted.kind.as_str() {
            k @ ("event" | "fact" | "preference" | "note") => k,
            _ => "note",
        };
        let mut stored = tags.clone();
        stored.push(COMPANION_TAG.into());
        if waits(&tags) {
            held = Some(HeldSave {
                memory: clip(memory, MAX_TEXT).to_string(),
                kind: kind.to_string(),
                tags: tags.clone(),
                at_ms: crate::plan::now_ms(),
            });
        } else if skips(&tags) {
            save_skipped = Some("free_limit_memories");
        } else {
            match owner.ingest(clip(memory, MAX_TEXT), kind, &stored) {
                Ok(v) => match v["nodeId"].as_str() {
                    Some(id) => {
                        saved = Some(Saved {
                            id: id.into(),
                            memory: memory.into(),
                            tags: tags.clone(),
                        })
                    }
                    None => save_error = Some("Vestige saved nothing for this message".into()),
                },
                Err(e) => save_error = Some(e.message),
            }
        }
    }

    // 3. What this save brought back, by its exact receipts.
    let read_came_back = |trigger: &str| {
        let rows = owner
            .receipts()
            .map(|v| v["receipts"].as_array().cloned().unwrap_or_default())
            .unwrap_or_default();
        let mut came_back = Vec::new();
        for row in rows {
            if row["trigger_id"] != trigger || !row["undo_of"].is_null() {
                continue;
            }
            let Some(id) = row["memory_id"].as_str() else {
                continue;
            };
            let content = owner
                .memory(id)
                .ok()
                .and_then(|m| m["content"].as_str().map(str::to_string))
                .unwrap_or_default();
            came_back.push(CameBack {
                memory_id: id.into(),
                content,
                shared_entity: row["shared_entity"].as_str().unwrap_or_default().into(),
                reason: row["reason"].as_str().unwrap_or_default().into(),
                old_score: row["old_score"].as_f64(),
                new_score: row["new_score"].as_f64(),
                receipt_id: row["receipt_id"].as_str().map(str::to_string),
            });
        }
        came_back
    };
    let mut came_back = saved
        .as_ref()
        .map(|s| read_came_back(&s.id))
        .unwrap_or_default();
    // A plan that clashes with something already known about the same person ("Leah is pregnant",
    // then a roller coaster with Leah): Backfill only fires on its own when the new message carries
    // the fact, so ask it to run for this save. It raises older memories sharing the exact identity,
    // each with its receipt and Undo, and Free's moment limit already let this save through.
    if came_back.is_empty()
        && save == Save::Save
        && let Some(s) = &saved
        && related.iter().any(|m| fact_about(m, &s.tags))
        && owner.backfill_now(&s.id).is_ok()
    {
        came_back = read_came_back(&s.id);
    }

    // 4. Context: raised memories first, then what could matter here, then memories sharing an
    //    exact identity, then the most recent companion memories.
    let saved_id = saved.as_ref().map(|s| s.id.clone()).unwrap_or_default();
    let mut lines: Vec<(String, String)> = came_back
        .iter()
        .map(|c| {
            let line = format!("CAME BACK ({}): {}", c.shared_entity, c.content);
            (c.memory_id.clone(), line)
        })
        .collect();
    for m in &related {
        let (Some(id), Some(content)) = (m["id"].as_str(), m["content"].as_str()) else {
            continue;
        };
        if lines.iter().any(|(seen, _)| seen == id) {
            continue;
        }
        let when = day_of(m, None);
        lines.push((id.into(), format!("WORTH A THOUGHT: {when}: {content}")));
    }
    let mut pool: Vec<Value> = Vec::new();
    let mut asked: Vec<&String> = tags
        .iter()
        .filter(|t| IDENTITY.iter().any(|p| t.starts_with(p)))
        .collect();
    for t in named.iter().chain(&topical) {
        if !asked.contains(&t) {
            asked.push(t);
        }
    }
    // A busy topic's newest rows can be the gate's own receipts, so read further and keep 8 real ones.
    for tag in asked {
        pool.extend(
            owner
                .newest(tag, 24)
                .map(|v| memories_of(&v))
                .unwrap_or_default()
                .into_iter()
                .filter(|m| !machine(m))
                .take(8),
        );
    }
    pool.extend(companion.into_iter().take(6));
    for m in pool {
        let (Some(id), Some(content)) = (m["id"].as_str(), m["content"].as_str()) else {
            continue;
        };
        if id == saved_id || lines.iter().any(|(seen, _)| seen == id) {
            continue;
        }
        // Listings leave out an import's original moment (validFrom): read it for those, so a 2021
        // memory brought home today still reads as 2021.
        let full = imported(&m).then(|| owner.memory(id).ok()).flatten();
        // A topic the person asked never to raise stays out of what the reply can see.
        if names_any(content, &persona.avoid) {
            continue;
        }
        let when = day_of(&m, full.as_ref());
        lines.push((id.into(), format!("{when}: {content}")));
    }
    lines.truncate(MAX_CONTEXT);

    // 5. The reply, written from those memories.
    let memories = if lines.is_empty() {
        "No memories yet: this may be the start of getting to know them.".to_string()
    } else {
        lines
            .iter()
            .map(|(_, l)| format!("- {l}"))
            .collect::<Vec<_>>()
            .join("\n")
    };
    let recent = &history[history.len().saturating_sub(MAX_HISTORY)..];
    let mut messages: Vec<Value> = recent
        .iter()
        .filter(|l| (l.role == "user" || l.role == "assistant") && !l.text.trim().is_empty())
        .map(|l| json!({"role": l.role, "content": clip(&l.text, MAX_TEXT)}))
        .skip_while(|m| m["role"] != "user")
        .collect();
    messages.push(json!({"role": "user", "content": message}));
    let system = format!(
        "{}\n{REPLY_SYSTEM}\n\nTODAY: {today}\n\nMEMORIES:\n{memories}",
        persona.line()
    );
    let reply = ai
        .complete(&system, messages, None, deep)?
        .trim()
        .to_string();
    if reply.is_empty() {
        return Err(error("ai_bad_response", "The AI returned no reply"));
    }
    Ok(Turn {
        model: ai.model(deep),
        reply,
        saved,
        save_error,
        came_back,
        used: lines.into_iter().map(|(id, _)| id).collect(),
        held,
        save_skipped,
    })
}

#[cfg(test)]
mod named_tests {
    use super::names;
    #[test]
    fn bookkeeping_tags_are_never_topics() {
        use super::bookkeeping;
        for t in [
            "2026-09",
            "OP-001",
            "op-receipt-abc",
            "codebase:vestige",
            "decision",
            "VERIFIED",
        ] {
            assert!(bookkeeping(t), "{t}");
        }
        for t in ["pricing", "arc-agi-3", "operator", "outreach"] {
            assert!(!bookkeeping(t), "{t}");
        }
    }
    #[test]
    fn a_question_names_someone_by_their_exact_name_only() {
        assert!(names("Who is Tessa?", "Tessa"));
        assert!(names("think bro, who is tessa", "Tessa"));
        assert!(names("Dinner at Bangkok Garden again", "Bangkok Garden"));
        assert!(!names("Tessalonika called", "Tessa"));
        assert!(!names("contessa", "Tessa"));
        assert!(!names("anything", "A"));
    }
    #[test]
    fn a_topic_tag_is_named_with_spaces_or_hyphens() {
        assert!(names("how did arc agi 3 go?", "arc-agi-3"));
        assert!(names("how did ARC-AGI-3 go?", "arc-agi-3"));
        assert!(names("tell me about the first sale", "first-sale"));
        assert!(!names("the arc agi 30 run", "arc-agi-3"));
    }
    #[test]
    fn the_gates_own_receipts_never_reach_the_reply() {
        use super::machine;
        use serde_json::json;
        assert!(machine(
            &json!({"tags": ["operator", "op-receipt-1c2f0528edca8fbc"]})
        ));
        assert!(machine(&json!({"tags": ["operator-stop"]})));
        assert!(!machine(&json!({"tags": ["operator", "operator-lite"]})));
        assert!(!machine(&json!({"content": "no tags"})));
    }
}

#[cfg(test)]
mod tests {

    #[test]
    fn a_topic_the_person_set_aside_never_reaches_the_reply() {
        let avoid = vec!["my ex".to_string(), "work".to_string()];
        assert!(names_any("Dinner with my ex at Gjelina", &avoid));
        assert!(names_any("Long day at work again", &avoid));
        assert!(
            !names_any("Homework with Tessa", &avoid),
            "whole words only"
        );
        assert!(!names_any("Coffee with Omar", &avoid));
        assert!(!names_any("anything", &[" ".to_string()]));
    }

    #[test]
    fn what_the_person_chose_in_settings_reaches_the_companion() {
        let persona = Persona {
            companion: Some("Nova".into()),
            user: Some("Sam".into()),
            tone: Some("calm".into()),
            length: Some("short".into()),
            avoid: vec!["my divorce".into(), " ".into(), "work\u{0007}".into()],
        };
        let line = persona.line();
        assert!(line.starts_with("Your name is Nova"));
        assert!(line.contains("called Sam"));
        assert!(line.contains("calmly"));
        assert!(line.contains("two or three sentences"));
        assert!(line.ends_with("unless they do first: my divorce; work."));
        assert!(!Persona::default().line().contains("never to bring"));
    }

    #[test]
    fn an_openai_compatible_address_is_written_the_way_each_service_documents_it() {
        assert_eq!(
            Ai::openai("https://openrouter.ai", None, "m").url(),
            "https://openrouter.ai/api"
        );
        assert_eq!(
            Ai::openai("https://openrouter.ai/api/v1/", None, "m").url(),
            "https://openrouter.ai/api"
        );
        assert_eq!(
            Ai::openai("https://api.openai.com/v1", None, "m").url(),
            "https://api.openai.com"
        );
        assert_eq!(
            Ai::openai("http://localhost:1234", None, "m").url(),
            "http://localhost:1234"
        );
    }

    #[test]
    fn an_imported_memory_reads_as_the_day_it_happened() {
        let listed =
            json!({"createdAt": "2026-10-25T21:00:00Z", "tags": ["person:Tessa", "imported"]});
        let full = json!({"validFrom": "2021-06-12T12:00:00Z"});
        assert!(imported(&listed));
        assert_eq!(day_of(&listed, Some(&full)), "2021-06-12");
        // Without the full memory, or with a later or missing validFrom, the save day stands.
        assert_eq!(day_of(&listed, None), "2026-10-25");
        assert_eq!(
            day_of(&listed, Some(&json!({"validFrom": "2027-01-01T12:00:00Z"}))),
            "2026-10-25"
        );
        assert_eq!(day_of(&listed, Some(&json!({}))), "2026-10-25");
        assert!(!imported(&json!({"tags": ["person:Tessa", "companion"]})));
    }
    use super::*;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};

    type Seen = Arc<Mutex<Vec<(String, String, Value)>>>;

    /// A loopback server answering every request with `route(method, path, body)`.
    fn server(route: fn(&str, &str, &Value) -> Value) -> (u16, Seen) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let seen: Seen = Arc::default();
        let log = seen.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut first = String::new();
                reader.read_line(&mut first).unwrap();
                let mut length = 0;
                loop {
                    let mut line = String::new();
                    reader.read_line(&mut line).unwrap();
                    if line.trim().is_empty() {
                        break;
                    }
                    if let Some(v) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                        length = v.trim().parse().unwrap();
                    }
                }
                let mut body = vec![0; length];
                reader.read_exact(&mut body).unwrap();
                let body: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
                let mut parts = first.split_whitespace();
                let method = parts.next().unwrap().to_string();
                let path = parts.next().unwrap().to_string();
                let answer = route(&method, &path, &body).to_string();
                log.lock().unwrap().push((method, path, body));
                write!(
                    stream,
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{answer}",
                    answer.len()
                )
                .unwrap();
            }
        });
        (port, seen)
    }

    const DINNER: &str = "Dinner with Maya at Bangkok Garden; she felt off after.";

    fn owner_route(method: &str, path: &str, body: &Value) -> Value {
        match (method, path) {
            ("GET", p) if p.starts_with("/api/memories?handle=companion") => json!({"memories": [
                {"id": "mem-0000000000000001", "content": DINNER, "createdAt": "2026-10-20T19:00:00Z",
                 "tags": ["person:Maya", "place:Bangkok Garden", "companion", "vestige"]}]}),
            ("GET", p) if p.starts_with("/api/memories?handle=person:Maya") => json!({"memories": [
                {"id": "mem-0000000000000001", "content": DINNER, "createdAt": "2026-10-20T19:00:00Z"},
                {"id": "mem-0000000000000009", "content": "Maya has a peanut allergy."}]}),
            ("POST", "/api/mcp/smart_ingest") => {
                assert!(
                    body["tags"]
                        .as_array()
                        .unwrap()
                        .contains(&json!("companion"))
                );
                json!({"nodeId": "mem-0000000000000009", "success": true})
            }
            ("POST", "/api/mcp/backfill") => json!({"receipts": [
                {"memory_id": "mem-0000000000000001", "trigger_id": "mem-0000000000000009",
                 "shared_entity": "person:Maya", "reason": "A new health fact about Maya makes this relevant.",
                 "old_score": 2.4, "new_score": 3.6, "receipt_id": "eff-0000000000000011", "undo_of": null},
                {"memory_id": "mem-0000000000000002", "trigger_id": "mem-0000000000000003",
                 "shared_entity": "person:Liam", "reason": "another turn", "old_score": 1.0,
                 "new_score": 1.5, "receipt_id": "eff-0000000000000004", "undo_of": null}]}),
            ("GET", "/api/memories/mem-0000000000000001") => {
                json!({"id": "mem-0000000000000001", "content": DINNER})
            }
            _ => json!({}),
        }
    }

    fn ai_route(_: &str, _: &str, body: &Value) -> Value {
        let text = if body["output_config"]["format"].is_object() {
            json!({"remember": true, "memory": "Maya has a peanut allergy.", "kind": "fact",
                   "tags": ["person:Maya", "allergy:peanut", "food:peanut", "Peanut",
                            "preference:spicy", "person: "]})
            .to_string()
        } else {
            "That might connect to the night at Bangkok Garden.".to_string()
        };
        json!({"content": [{"type": "thinking", "thinking": ""}, {"type": "text", "text": text}],
               "stop_reason": "end_turn"})
    }

    fn line(role: &str, text: &str) -> Line {
        Line {
            role: role.into(),
            text: text.into(),
        }
    }

    #[test]
    fn a_turn_saves_exact_tags_shows_what_came_back_and_replies_from_it() {
        let (owner_port, owner_seen) = server(owner_route);
        let (ai_port, ai_seen) = server(ai_route);
        let owner = Owner::new(owner_port, Some("tok".into()));
        let ai = Ai::new(format!("http://127.0.0.1:{ai_port}"), Some("k".into()));
        let history = [
            line("assistant", "Hi! Who matters to you?"),
            line("user", "My friend Maya."),
            line("assistant", "Tell me about her."),
        ];
        let said = "Maya told me she's allergic to peanuts";
        let turn = turn(
            &owner,
            &ai,
            &history,
            said,
            "Saturday, October 24, 2026",
            false,
        )
        .unwrap();

        let saved = turn.saved.unwrap();
        assert_eq!(saved.id, "mem-0000000000000009");
        assert_eq!(
            saved.tags,
            ["allergy:peanut", "food:peanut", "person:Maya"],
            "invalid tags dropped"
        );
        assert_eq!(turn.came_back.len(), 1, "only this turn's receipts");
        assert_eq!(turn.came_back[0].content, DINNER);
        assert_eq!(turn.came_back[0].new_score, Some(3.6));
        assert_eq!(
            turn.reply,
            "That might connect to the night at Bangkok Garden."
        );
        assert_eq!(
            turn.used,
            ["mem-0000000000000001"],
            "the new memory is not its own context"
        );

        let ai_calls = ai_seen.lock().unwrap();
        assert_eq!(ai_calls.len(), 2);
        let prompt = ai_calls[0].2["messages"][0]["content"].as_str().unwrap();
        assert!(prompt.contains("KNOWN TAGS: person:Maya, place:Bangkok Garden"));
        let reply = &ai_calls[1].2;
        assert_eq!(reply["model"], MODEL);
        let system = reply["system"].as_str().unwrap();
        assert!(system.contains("CAME BACK (person:Maya): Dinner with Maya"));
        assert_eq!(
            reply["messages"][0]["role"], "user",
            "history starts with a user turn"
        );
        let last = reply["messages"].as_array().unwrap().last().unwrap();
        assert_eq!(last["content"], said);

        let owner_calls = owner_seen.lock().unwrap();
        let ingest = owner_calls
            .iter()
            .find(|c| c.1 == "/api/mcp/smart_ingest")
            .unwrap();
        assert_eq!(
            ingest.2["tags"],
            json!(["allergy:peanut", "food:peanut", "person:Maya", "companion"])
        );
    }

    #[test]
    fn a_missing_key_is_named_before_anything_is_sent() {
        let (owner_port, owner_seen) = server(owner_route);
        let owner = Owner::new(owner_port, Some("t".into()));
        let err = turn(
            &owner,
            &Ai::new(DEFAULT_URL, None),
            &[],
            "hello",
            "today",
            false,
        )
        .unwrap_err();
        assert_eq!(err.code, "ai_key_missing");
        assert!(
            owner_seen.lock().unwrap().is_empty(),
            "nothing read or saved"
        );
    }

    #[test]
    fn malformed_model_json_saves_nothing() {
        fn bad(_: &str, _: &str, _: &Value) -> Value {
            json!({"content": [{"type": "text", "text": "not json"}], "stop_reason": "end_turn"})
        }
        let (owner_port, owner_seen) = server(owner_route);
        let (ai_port, _) = server(bad);
        let ai = Ai::new(format!("http://127.0.0.1:{ai_port}"), Some("k".into()));
        let owner = Owner::new(owner_port, Some("t".into()));
        let err = turn(&owner, &ai, &[], "hello", "today", false).unwrap_err();
        assert_eq!(err.code, "ai_bad_response");
        let calls = owner_seen.lock().unwrap();
        assert!(!calls.iter().any(|c| c.1 == "/api/mcp/smart_ingest"));
    }

    #[test]
    fn think_harder_replies_from_sonnet_with_server_fallback() {
        let (owner_port, _) = server(owner_route);
        let (ai_port, ai_seen) = server(ai_route);
        let owner = Owner::new(owner_port, Some("t".into()));
        let ai = Ai::new(format!("http://127.0.0.1:{ai_port}"), Some("k".into()));
        let turn = turn(&owner, &ai, &[], "Maya has a peanut allergy", "today", true).unwrap();
        assert_eq!(turn.model, DEEP_MODEL);
        let calls = ai_seen.lock().unwrap();
        assert_eq!(calls[0].2["model"], MODEL, "remembering stays on Haiku");
        assert_eq!(calls[1].2["model"], DEEP_MODEL);
        assert_eq!(calls[1].2["fallbacks"], "default");
    }

    #[test]
    fn a_free_local_model_runs_the_same_turn_through_ollama() {
        fn ollama(_: &str, path: &str, body: &Value) -> Value {
            assert_eq!(path, "/api/chat");
            let text = if body["format"].is_object() {
                // Some local models wrap their JSON in a code fence.
                "```json\n{\"remember\": true, \"memory\": \"Maya has a peanut allergy.\", \"kind\": \"fact\", \"tags\": [\"person:Maya\", \"allergy:peanut\"]}\n```".to_string()
            } else {
                "That might connect to the night at Bangkok Garden.".to_string()
            };
            json!({"model": "qwen3.5:9b", "message": {"role": "assistant", "content": text}, "done": true})
        }
        let (owner_port, owner_seen) = server(owner_route);
        let (ai_port, ai_seen) = server(ollama);
        let owner = Owner::new(owner_port, Some("tok".into()));
        let ai = Ai::ollama(format!("http://127.0.0.1:{ai_port}"), OLLAMA_MODEL);
        assert!(ai.ready(), "a local model needs no key");
        let turn = turn(
            &owner,
            &ai,
            &[],
            "Maya is allergic to peanuts",
            "today",
            false,
        )
        .unwrap();
        assert_eq!(turn.model, OLLAMA_MODEL);
        assert_eq!(turn.saved.unwrap().tags, ["allergy:peanut", "person:Maya"]);
        assert_eq!(
            turn.came_back.len(),
            1,
            "Backfill's raise comes back on a free model too"
        );
        assert_eq!(
            turn.reply,
            "That might connect to the night at Bangkok Garden."
        );
        let calls = ai_seen.lock().unwrap();
        assert_eq!(calls.len(), 2);
        let extract = &calls[0].2;
        assert_eq!(extract["model"], OLLAMA_MODEL);
        assert_eq!(extract["stream"], false);
        assert_eq!(
            extract["think"], false,
            "no hidden thinking: replies stay quick"
        );
        assert_eq!(extract["messages"][0]["role"], "system");
        assert!(extract["format"]["properties"]["tags"].is_object());
        let reply = &calls[1].2;
        assert!(reply["format"].is_null(), "the reply is free text");
        assert!(
            reply["messages"][0]["content"]
                .as_str()
                .unwrap()
                .contains("CAME BACK (person:Maya)")
        );
        assert!(
            owner_seen
                .lock()
                .unwrap()
                .iter()
                .any(|c| c.1 == "/api/mcp/smart_ingest")
        );
    }

    #[test]
    fn any_openai_compatible_endpoint_runs_the_turn() {
        fn openai(_: &str, path: &str, body: &Value) -> Value {
            assert_eq!(path, "/v1/chat/completions");
            let text = if body["response_format"].is_object() {
                json!({"remember": true, "memory": "Maya has a peanut allergy.", "kind": "fact",
                       "tags": ["person:Maya", "allergy:peanut"]})
                .to_string()
            } else {
                "Noted. That may matter for the Bangkok Garden night.".to_string()
            };
            json!({"choices": [{"message": {"role": "assistant", "content": text}}]})
        }
        let (owner_port, _) = server(owner_route);
        let (ai_port, ai_seen) = server(openai);
        let owner = Owner::new(owner_port, Some("tok".into()));
        let ai = Ai::openai(
            format!("http://127.0.0.1:{ai_port}"),
            Some("k".into()),
            "some/free-model",
        );
        let turn = turn(
            &owner,
            &ai,
            &[],
            "Maya is allergic to peanuts",
            "today",
            false,
        )
        .unwrap();
        assert_eq!(turn.model, "some/free-model");
        assert_eq!(
            turn.reply,
            "Noted. That may matter for the Bangkok Garden night."
        );
        let calls = ai_seen.lock().unwrap();
        let extract = &calls[0].2;
        assert_eq!(extract["response_format"]["type"], "json_schema");
        assert_eq!(extract["response_format"]["json_schema"]["strict"], true);
        assert_eq!(extract["messages"][0]["role"], "system");
    }

    #[test]
    fn a_model_without_a_name_is_not_ready_and_says_so() {
        let (owner_port, owner_seen) = server(owner_route);
        let owner = Owner::new(owner_port, Some("t".into()));
        let err = turn(
            &owner,
            &Ai::ollama(OLLAMA_URL, " "),
            &[],
            "hello",
            "today",
            false,
        )
        .unwrap_err();
        assert_eq!(err.code, "ai_not_ready");
        assert!(owner_seen.lock().unwrap().is_empty());
        assert_eq!(json_object("```json\n{\"a\":1}\n```"), "{\"a\":1}");
        assert_eq!(json_object("not json"), "not json");
    }

    #[test]
    fn a_documented_v1_base_works_and_long_messages_count_characters() {
        for base in [
            "https://openrouter.ai/api/v1",
            "https://openrouter.ai/api/v1/",
            "https://openrouter.ai/api",
        ] {
            assert_eq!(
                Ai::openai(base, None, "m").url(),
                "https://openrouter.ai/api"
            );
        }
        let (owner_port, _) = server(owner_route);
        let owner = Owner::new(owner_port, Some("t".into()));
        // 2,000 three-byte characters: 6,000 bytes, well inside the 4,000-character limit.
        let long = "猫".repeat(2000);
        let err = turn(
            &owner,
            &Ai::ollama(OLLAMA_URL, " "),
            &[],
            &long,
            "today",
            false,
        )
        .unwrap_err();
        assert_eq!(err.code, "ai_not_ready", "past the length check");
    }

    #[test]
    fn only_tags_the_engine_parses_survive() {
        for ok in [
            "person:Maya",
            "place:Bangkok Garden",
            "allergy:peanut",
            "preference:cuisine=thai",
            "diet:vegan",
        ] {
            assert!(valid_tag(ok), "{ok}");
        }
        let long = format!("person:{}", "x".repeat(90));
        for bad in [
            "Maya",
            "allergy",
            "person:",
            "person: Maya",
            "preference:thai",
            "preference:=thai",
            "mood:happy",
            "companion",
            long.as_str(),
        ] {
            assert!(!valid_tag(bad), "{bad}");
        }
    }
}
