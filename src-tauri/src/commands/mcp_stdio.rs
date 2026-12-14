//! MCP stdio(mcp 모듈 위임)

use super::*;

// HTTP(SSE) 서버는 프런트엔드가 직접 붙는다. stdio 는 로컬 프로세스를 띄워야
// 하므로 여기를 거친다. 프로토콜 자체는 crate::mcp 안에서 단위 테스트된다.

#[cfg(desktop)]
#[tauri::command(async)]
pub fn mcp_stdio_start(
    state: State<'_, crate::mcp::McpRegistry>,
    id: String,
    command: String,
    env: Option<std::collections::HashMap<String, String>>,
) -> Result<crate::mcp::McpStartResult, AppError> {
    crate::mcp::start(&state, &id, &command, &env.unwrap_or_default())
}

#[cfg(desktop)]
#[tauri::command(async)]
pub fn mcp_stdio_rpc(
    state: State<'_, crate::mcp::McpRegistry>,
    id: String,
    method: String,
    params: serde_json::Value,
) -> Result<serde_json::Value, AppError> {
    crate::mcp::rpc(&state, &id, &method, params)
}

#[cfg(desktop)]
#[tauri::command(async)]
pub fn mcp_stdio_stop(
    state: State<'_, crate::mcp::McpRegistry>,
    id: String,
) -> Result<(), AppError> {
    crate::mcp::stop(&state, &id)
}

#[cfg(desktop)]
#[tauri::command(async)]
pub fn mcp_stdio_is_running(
    state: State<'_, crate::mcp::McpRegistry>,
    id: String,
) -> Result<bool, AppError> {
    crate::mcp::is_running(&state, &id)
}
