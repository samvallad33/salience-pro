//! The free model on this Mac: whether Ollama is running, which models it has,
//! and downloading one when the person asks. Nothing here sends their memories
//! anywhere; the turn itself goes through `companion::Ai::ollama`.
use crate::companion::OLLAMA_MODEL;
use crate::owner::OwnerError;
use serde::Serialize;
use serde_json::{Value, json};
use std::io::BufRead;
use std::time::Duration;

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
pub struct Local {
    pub running: bool,
    pub models: Vec<String>,
}

/// What Ollama has installed that can chat, or `running: false` when nothing answers.
pub fn status(url: &str) -> Local {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_millis(1500)))
        .http_status_as_error(false)
        .proxy(None)
        .build()
        .into();
    let base = url.trim_end_matches('/');
    let Ok(mut response) = agent.get(format!("{base}/api/tags")).call() else {
        return Local::default();
    };
    let Ok(value) = response.body_mut().read_json::<Value>() else {
        return Local::default();
    };
    let models = value["models"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|m| m["name"].as_str().map(str::to_string))
        .filter(|name| can_chat(&agent, base, name))
        .collect();
    Local {
        running: true,
        models,
    }
}

/// An embedding-only model can't answer in Talk. Ollama lists each model's capabilities; when it
/// doesn't say, the model is kept.
fn can_chat(agent: &ureq::Agent, base: &str, name: &str) -> bool {
    let Ok(mut response) = agent
        .post(format!("{base}/api/show"))
        .send_json(json!({"model": name}))
    else {
        return true;
    };
    match response.body_mut().read_json::<Value>() {
        Ok(show) => show["capabilities"]
            .as_array()
            .is_none_or(|c| c.iter().any(|c| c == "completion")),
        Err(_) => true,
    }
}

/// The model Talk uses by default: the one it is tested on if installed, else the first installed.
pub fn preferred(models: &[String]) -> Option<String> {
    models
        .iter()
        .find(|m| *m == OLLAMA_MODEL)
        .or_else(|| models.first())
        .cloned()
}

/// Progress of a download, as Ollama reports it.
#[derive(Debug, Clone, Default, Serialize, PartialEq)]
pub struct Pull {
    pub model: String,
    pub status: String,
    pub completed: u64,
    pub total: u64,
    pub done: bool,
    pub error: Option<String>,
}

/// Download a model, reporting each progress line Ollama streams back.
pub fn pull(url: &str, model: &str, mut progress: impl FnMut(&Pull)) -> Result<(), OwnerError> {
    let fail = |message: String| OwnerError {
        code: "ai_offline",
        message,
    };
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_connect(Some(Duration::from_secs(5)))
        .http_status_as_error(false)
        .proxy(None)
        .build()
        .into();
    let mut response = agent
        .post(format!("{}/api/pull", url.trim_end_matches('/')))
        .send_json(json!({"model": model, "stream": true}))
        .map_err(|e| fail(format!("Could not reach Ollama: {e}")))?;
    let mut state = Pull {
        model: model.into(),
        ..Pull::default()
    };
    let reader = std::io::BufReader::new(response.body_mut().as_reader());
    for line in reader.lines() {
        let line = line.map_err(|e| fail(format!("The download stopped: {e}")))?;
        let Ok(event) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        if let Some(err) = event["error"].as_str() {
            state.error = Some(err.into());
            progress(&state);
            return Err(fail(err.into()));
        }
        if let Some(status) = event["status"].as_str() {
            state.status = status.into();
        }
        state.completed = event["completed"].as_u64().unwrap_or(state.completed);
        state.total = event["total"].as_u64().unwrap_or(state.total);
        state.done = state.status == "success";
        progress(&state);
    }
    if state.done {
        Ok(())
    } else {
        Err(fail("The download ended early".into()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufReader, Read, Write};
    use std::net::TcpListener;

    /// A loopback Ollama that answers every request with `body`.
    fn ollama(body: &'static str) -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                let mut reader = BufReader::new(stream.try_clone().unwrap());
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
                let mut sink = vec![0; length];
                reader.read_exact(&mut sink).unwrap();
                write!(
                    stream,
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                )
                .unwrap();
            }
        });
        port
    }

    #[test]
    fn lists_installed_models_and_prefers_the_tested_one() {
        let port = ollama(r#"{"models":[{"name":"gemma4:e4b"},{"name":"qwen3.5:9b"}]}"#);
        let local = status(&format!("http://127.0.0.1:{port}"));
        assert!(local.running);
        assert_eq!(local.models, ["gemma4:e4b", "qwen3.5:9b"]);
        assert_eq!(preferred(&local.models).as_deref(), Some(OLLAMA_MODEL));
        assert_eq!(
            preferred(&["gemma4:e4b".into()]).as_deref(),
            Some("gemma4:e4b")
        );
        assert_eq!(preferred(&[]), None);
    }

    #[test]
    fn nothing_listening_is_not_running() {
        let port = TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        assert_eq!(
            status(&format!("http://127.0.0.1:{port}")),
            Local::default()
        );
    }

    #[test]
    fn a_download_reports_progress_until_success() {
        let port = ollama(
            "{\"status\":\"pulling manifest\"}\n{\"status\":\"downloading\",\"completed\":50,\"total\":100}\n{\"status\":\"success\"}\n",
        );
        let mut seen = Vec::new();
        pull(&format!("http://127.0.0.1:{port}"), OLLAMA_MODEL, |p| {
            seen.push(p.clone())
        })
        .unwrap();
        assert_eq!(seen.len(), 3);
        assert_eq!((seen[1].completed, seen[1].total), (50, 100));
        assert!(seen[2].done);
    }

    #[test]
    fn a_failed_download_is_named() {
        let port = ollama("{\"error\":\"pull model manifest: file does not exist\"}\n");
        let err = pull(&format!("http://127.0.0.1:{port}"), "nope:1b", |_| {}).unwrap_err();
        assert!(err.message.contains("does not exist"));
    }
}
