//! llama-server(llama 모듈 위임)·스킬

use super::*;

#[cfg(desktop)]
#[tauri::command(async)]
pub fn llama_scan_models() -> Result<Vec<String>, AppError> {
    crate::llama::scan_models()
}

#[cfg(desktop)]
#[tauri::command(async)]
pub fn llama_start(
    config: crate::llama::LlamaConfig,
    server_state: State<'_, LlamaServerState>,
) -> Result<(), AppError> {
    crate::llama::start(config, &server_state)
}

#[cfg(desktop)]
#[tauri::command(async)]
pub fn llama_stop(port: i32, server_state: State<'_, LlamaServerState>) -> Result<(), AppError> {
    crate::llama::stop(port, &server_state)
}

#[cfg(desktop)]
#[tauri::command(async)]
pub fn llama_adopt(port: i32, server_state: State<'_, LlamaServerState>) -> Result<(), AppError> {
    crate::llama::adopt(port, &server_state)
}

#[cfg(desktop)]
#[tauri::command(async)]
pub fn llama_is_running(server_state: State<'_, LlamaServerState>) -> Result<bool, AppError> {
    crate::llama::is_running(&server_state)
}

/// 사용자가 `~/.nekodesk/skills/*.md` 에 넣어둔 지식.
#[cfg(desktop)]
#[tauri::command(async)]
pub fn skills_load() -> Result<Vec<crate::skills::Skill>, AppError> {
    crate::skills::load()
}
