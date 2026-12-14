//! 화면이 부르는 Tauri 명령. 영역마다 파일 하나 — generate_handler 는 commands::<영역>::<이름> 으로 찾는다(다시 내보낸 경로로는
//! 명령 매크로를 못 찾는다). 영역 파일은 `use super::*` 로 크레이트 뿌리의 것과 State 를 본다.

use super::*;
use tauri::State;

pub mod todo;
pub mod chat;
pub mod settings;
pub mod neko;
pub mod web;
pub mod here;
#[cfg(desktop)]
pub mod stash;
#[cfg(desktop)]
pub mod snap;
pub mod window;
pub mod code;
#[cfg(desktop)]
pub mod yard;
pub mod phone;
pub mod sound;
#[cfg(desktop)]
pub mod checkup;
pub mod notify;
pub mod share;
#[cfg(desktop)]
pub mod viewer;
#[cfg(desktop)]
pub mod fsys;
#[cfg(desktop)]
pub mod mcp_stdio;
pub mod mem;
#[cfg(desktop)]
pub mod llama_server;
#[cfg(desktop)]
pub mod updater;
