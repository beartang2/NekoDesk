//! MCP stdio(mcp 모듈 위임)

use super::*;

// HTTP(SSE) 서버는 프런트엔드가 직접 붙는다. stdio 는 로컬 프로세스를 띄워야
// 하므로 여기를 거친다. 프로토콜 자체는 crate::mcp 안에서 단위 테스트된다.

#[cfg(desktop)]
#[tauri::command]
pub async fn mcp_stdio_start(app: tauri::AppHandle, id: String, command: String) -> Result<crate::mcp::McpStartResult, AppError> {
    use crate::mcp::{approval, McpRegistry, McpStartResult};
    static ASKING: approval::Asking = approval::Asking::new();
    // 사용자가 답할 때까지 기다린다. 명령을 도는 스레드에서 기다리면 서버 몇 개로 앱의 다른 명령이 다 밀린다
    tauri::async_runtime::spawn_blocking(move || {
        if !approval::ensure(&ASKING, &app.state::<DbState>().0, &command, approval::ask)? {
            return Ok(McpStartResult { server_name: None, refused: true });
        }
        crate::mcp::start(&app.state::<McpRegistry>(), &id, &command)
    })
    .await?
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
