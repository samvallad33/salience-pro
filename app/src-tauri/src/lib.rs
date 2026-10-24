//! Four-command read-only Tauri host. No permit authority.
#[cfg(feature = "native")]
pub mod runtime;
use salience_core::{FixtureReader, IdRequest, MemoryDetail, Overview, ReadError, ReceiptView};

#[tauri::command]
fn dashboard_overview(state: tauri::State<'_, FixtureReader>) -> Overview {
    state.overview()
}

#[tauri::command]
fn memory_get(
    request: IdRequest,
    state: tauri::State<'_, FixtureReader>,
) -> Result<MemoryDetail, ReadError> {
    state.memory(request)
}

#[tauri::command]
fn memory_trace(
    request: IdRequest,
    state: tauri::State<'_, FixtureReader>,
) -> Result<(), ReadError> {
    state.trace(request)
}

#[tauri::command]
fn receipt_get(
    request: IdRequest,
    state: tauri::State<'_, FixtureReader>,
) -> Result<ReceiptView, ReadError> {
    // Return an owned DTO without exposing the store or a mutation interface.
    let value = state.receipt(request)?;
    Ok(ReceiptView {
        schema_version: 1,
        source: "recorded_maya_fixture",
        receipt: value.clone(),
    })
}

pub fn configure<R: tauri::Runtime>(
    builder: tauri::Builder<R>,
    reader: FixtureReader,
) -> tauri::Builder<R> {
    builder
        .manage(reader)
        .invoke_handler(tauri::generate_handler![
            dashboard_overview,
            memory_get,
            memory_trace,
            receipt_get
        ])
}
