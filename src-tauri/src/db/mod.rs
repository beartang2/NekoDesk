//! 데이터베이스 계층.
//!
//! 커맨드는 여기의 순수 함수(`db::todos::list_open(&conn)` 등)에 위임한다.
//! SQL·행 매핑은 전부 이 모듈 안에 있고, 커맨드는 잠금만 잡아 넘긴다.

use rusqlite::Connection;

pub mod cipher;
pub mod models;
pub mod todos;
pub mod events;
pub mod settings;
pub mod conversations;
pub mod exec_history;
pub mod memories;
pub mod terms;
pub mod moved;
pub mod ledger;

/// 동기화로 맞추는 설정 키(§2.2). 선물(neko_gifts)은 선물 하나씩 따로 맞춘다.
/// 바꾸면 이미 배포된 마이그레이션 4번은 그대로 두고, 트리거를 새 마이그레이션에서 다시 만든다.
/// 비밀(키체인·API 키), 경로·권한·실행 관련 키(fs_write_roots 등), 모델 프로필, 모델 요금 예산·장부는 절대 넣지 않는다 —
/// 연결된 다른 기기가 이 맥의 권한을 넓힐 수 있게 된다. 받을 때도 이 목록 밖은 버린다(crate::sync::apply).
/// 가계부 예산(ledger_budget, docs/neko-ledger.md §1.2)은 그 예산이 아니라 사용자의 기록이라 맞춘다.
/// 대화 목록 정리(session_org: 고정·폴더·보관, src/stores/sessionOrg.ts)도 맞춘다.
/// 맥이 마지막으로 본 마당(neko_yard: 화면 창의 수·대략 위치·크기 글과 본 때 — 앱 이름·창 제목 없음, src/neko/nekoLook.ts)도 맞춘다 — 폰의 네코가 본다.
/// 네코 자리(neko_place: 방·거실·마당과 마당 가기 전 자리, src/neko/place.ts)도 맞춘다. 높이·크기·마당 설정(neko_stage)은 이 기기에만.
/// 맥에서 난 최근 날기 줄(neko_flights: 6시간 안 몇 줄, src/neko/selfState.ts)도 맞춘다 — 폰은 날지 않고 기억만 본다.
pub const SYNCED_SETTINGS: &[&str] = &["neko_appearance", "neko_name", "neko_persona", "user_profile", "session_retention", "neko_needs", "neko_walk_view", "neko_here", "cat_rpg_state", "neko_mind", "neko_presence", "neko_furniture", "neko_heart", "neko_wallpaper", "memory_cap", "memory_tidy", "neko_heart2", "claude_context", "neko_brain", "neko_gift_bias", "neko_confidence", "user_birthday", "day_close", "day_close_done", "ledger_budget", "session_org", "neko_yard", "neko_place", "neko_flights"];
/// 산책 기록(docs/neko-walk-log.md): 산책 한 번 = 맞추는 설정 키 하나(`walk:<id>`). 목록에 못 적는 키라 접두로 맞춘다
pub const WALK_PREFIX: &str = "walk:";
/// 지식 노트(docs/neko-knowledge.md §3): 노트 한 장 = 맞추는 설정 키 하나(`know:<id>`)
pub const KNOW_PREFIX: &str = "know:";
/// 네코 일기(docs/neko-day-close.md): 하루 한 쪽 = 맞추는 설정 키 하나(`diary:YYYY-MM-DD`)
pub const DIARY_PREFIX: &str = "diary:";
/// 실험 탭의 HTML 실험 본문(docs/neko-chat-files.md §2.2): 실험 하나 = 맞추는 설정 키 하나(`proghtml:<선물 id>`). 선물 배열(neko_gifts)엔
/// 칸만 두고 본문은 여기 — 배열을 고칠 때마다 큰 본문을 다시 쓰지 않게, 동기화도 한 건씩
pub const PROG_HTML_PREFIX: &str = "proghtml:";
/// 가계부 자산(docs/neko-ledger.md §13): 목돈 잔고·투자 금액 기록 한 건 = 맞추는 설정 키 하나(`ledger_asset:<무작위 id>`).
/// 키에 종류·날짜를 안 넣는다 — 서버에 평문으로 가는 것은 키뿐이라
pub const LEDGER_ASSET_PREFIX: &str = "ledger_asset:";
/// 미리 알림에 네코가 붙인 묶음(docs/neko-todo.md §5): 미리 알림 하나 = 맞추는 설정 키 하나(`rem_group:<무작위 id>`), 값 {ext, group, at}.
/// 키에 미리 알림·묶음을 안 넣는다 — 서버에 평문으로 가는 것은 키뿐이라
pub const REM_GROUP_PREFIX: &str = "rem_group:";

/// 맞추는 설정 키인가(목록 + 산책 기록·지식 노트·일기·HTML 실험 본문·가계부 자산·미리 알림 묶음 접두). 받을 때(crate::sync::apply)와 화면의 접두 읽기가 쓴다
pub fn is_synced_setting(key: &str) -> bool {
    SYNCED_SETTINGS.contains(&key) || [WALK_PREFIX, KNOW_PREFIX, DIARY_PREFIX, PROG_HTML_PREFIX, LEDGER_ASSET_PREFIX, REM_GROUP_PREFIX].iter().any(|p| key.starts_with(p))
}

/// 트리거용 같은 목록(SQL 글). concat! 은 상수를 못 받아 따로 적고, 테스트가 둘이 같은지 본다.
/// 마이그레이션 22 부터 트리거 조건엔 산책 기록 접두(`LIKE 'walk:%'`)도 같이 적는다 — 키를 더하는 다음 마이그레이션도 22 꼴로
macro_rules! synced_keys { () => { "('neko_appearance', 'neko_name', 'neko_persona', 'user_profile', 'session_retention', 'neko_needs', 'neko_walk_view', 'neko_here', 'cat_rpg_state', 'neko_mind', 'neko_presence', 'neko_furniture', 'neko_heart', 'neko_wallpaper', 'memory_cap', 'memory_tidy', 'neko_heart2', 'claude_context', 'neko_brain', 'neko_gift_bias', 'neko_confidence', 'user_birthday', 'day_close', 'day_close_done', 'ledger_budget', 'session_org', 'neko_yard', 'neko_place', 'neko_flights')" } }

/// 지금 시각(ms). SQLite 의 julianday 는 ms 까지 준다
macro_rules! now_ms { () => { "CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)" } }

/// 정수 id 표: 넣으면 새 기록 번호로, 바꾸면(when) 같은 번호로 dirty 를 찍는다
macro_rules! sync_rowid_triggers {
    ($coll:literal, $table:literal, $update:literal, $when:literal) => { concat!(
        "CREATE TRIGGER sync_", $coll, "_ins AFTER INSERT ON ", $table, " BEGIN
             INSERT INTO sync_meta (coll, uid, local_key, ts) VALUES ('", $coll, "', lower(hex(randomblob(16))), CAST(NEW.id AS TEXT), ", now_ms!(), ")
             ON CONFLICT (coll, local_key) DO UPDATE SET ts = MAX(excluded.ts, ts + 1), dirty = 1, deleted = 0; END;
         CREATE TRIGGER sync_", $coll, "_upd ", $update, " ON ", $table, " WHEN ", $when, " BEGIN
             UPDATE sync_meta SET ts = MAX(", now_ms!(), ", ts + 1), dirty = 1 WHERE coll = '", $coll, "' AND local_key = CAST(NEW.id AS TEXT); END;
        ") };
}

/// 이름이 곧 기록 번호인 표(세션 id, 설정 키)
macro_rules! sync_named_triggers {
    ($coll:literal, $table:literal, $key:literal, $when_new:expr, $changed:literal) => { concat!(
        "CREATE TRIGGER sync_", $coll, "_ins AFTER INSERT ON ", $table, " WHEN ", $when_new, " BEGIN
             INSERT INTO sync_meta (coll, uid, local_key, ts) VALUES ('", $coll, "', NEW.", $key, ", NEW.", $key, ", ", now_ms!(), ")
             ON CONFLICT (coll, uid) DO UPDATE SET local_key = excluded.local_key, ts = MAX(excluded.ts, ts + 1), dirty = 1,
                 cut = CASE WHEN deleted = 1 THEN NULL ELSE cut END, deleted = 0; END;
         CREATE TRIGGER sync_", $coll, "_upd AFTER UPDATE ON ", $table, " WHEN ", $when_new, " AND (", $changed, ") BEGIN
             UPDATE sync_meta SET ts = MAX(", now_ms!(), ", ts + 1), dirty = 1 WHERE coll = '", $coll, "' AND uid = NEW.", $key, "; END;
        ") };
}

/// 지우면 지움 표시(사용자가 지운 것: cut 없음. 자동 삭제는 지운 쪽이 cut 을 따로 적는다)
macro_rules! sync_tombstone {
    ($coll:literal, $table:literal, $old:literal, $when:expr) => { concat!(
        "CREATE TRIGGER sync_", $coll, "_del AFTER DELETE ON ", $table, " WHEN ", $when, " BEGIN
             UPDATE sync_meta SET local_key = NULL, deleted = 1, dirty = 1, cut = NULL, ts = MAX(", now_ms!(), ", ts + 1)
             WHERE coll = '", $coll, "' AND local_key = CAST(", $old, " AS TEXT); END;
        ") };
}

/// 순서대로 적용되는 마이그레이션.
///
/// SQLite 의 `PRAGMA user_version` 에 몇 번까지 적용했는지 적어두고, 그 뒤 것만 실행한다.
///
/// 예전에는 `CREATE TABLE IF NOT EXISTS` 한 덩이가 전부였다. 새 **테이블**을 더하는
/// 데는 문제가 없지만, 기존 테이블에 **컬럼**을 더하는 순간 이미 설치된 사람에게는
/// 아무 일도 일어나지 않는다 — 테이블이 이미 있으니 문장이 통째로 건너뛰어지고,
/// 앱은 없는 컬럼을 읽다가 죽는다. 새 설치에서만 되고 업데이트에서 깨지는,
/// 개발 중에는 가장 눈에 안 띄는 종류의 고장이다.
///
/// 규칙: **이미 배포된 항목은 절대 고치지 않는다.** 바꿀 게 있으면 뒤에 추가한다.
pub(crate) const MIGRATIONS: &[&str] = &[
    // 1 — 최초 스키마.
    "
        CREATE TABLE IF NOT EXISTS todos (
            id           INTEGER PRIMARY KEY AUTOINCREMENT,
            content      TEXT NOT NULL,
            status       TEXT NOT NULL DEFAULT 'open',
            priority     INTEGER,
            due_at       TEXT,
            created_at   TEXT NOT NULL DEFAULT (datetime('now')),
            completed_at TEXT
        );
        CREATE TABLE IF NOT EXISTS events (
            id         INTEGER PRIMARY KEY AUTOINCREMENT,
            title      TEXT NOT NULL,
            start_at   TEXT NOT NULL,
            end_at     TEXT,
            notes      TEXT,
            all_day    INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS conversation_messages (
            id         INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id TEXT NOT NULL,
            role       TEXT NOT NULL,
            content    TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS settings (
            key        TEXT PRIMARY KEY,
            value      TEXT NOT NULL,
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS memories (
            id           INTEGER PRIMARY KEY AUTOINCREMENT,
            kind         TEXT NOT NULL DEFAULT 'fact',
            content      TEXT NOT NULL UNIQUE,
            created_at   TEXT NOT NULL DEFAULT (datetime('now')),
            last_used_at TEXT,
            use_count    INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS exec_history (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            language    TEXT NOT NULL,
            code        TEXT NOT NULL,
            stdout      TEXT NOT NULL DEFAULT '',
            stderr      TEXT NOT NULL DEFAULT '',
            exit_code   INTEGER NOT NULL,
            executed_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        ",
    // 2 — 대화에 첨부 파일을 함께 보관한다.
    //
    // 예전엔 글만 저장해서, 앱을 껐다 켜면 붙였던 이미지가 본문에 남은 파일명
    // 한 줄로만 남았다. 미리보기는 메모리에만 있었기 때문이다.
    // JSON 배열({ name, type, size, dataUrl })을 그대로 담는다.
    "ALTER TABLE conversation_messages ADD COLUMN attachments TEXT;",
    // 3 — 답변에 딸린 도구 기록·계획·생각·이미지를 함께 보관한다.
    //
    // 예전엔 본문만 저장해서, 다시 열면 "도구 N개 사용" 패널이 통째로 사라졌다.
    // 프런트가 정한 JSON 한 덩이를 그대로 담는다 — 모양이 바뀌어도 스키마는 그대로다.
    "ALTER TABLE conversation_messages ADD COLUMN meta TEXT;",
    // 4 — 기기 간 동기화(docs/neko-sync.md §2.6, crate::sync).
    //
    // sync_meta: 로컬 행 ↔ 기록 번호(uid). 지움 표시(local_key 없음, deleted)와 "아직 안 올림"(dirty)도 여기.
    // 쓰는 곳마다 dirty 를 찍는 대신 트리거가 찍는다 — 새로 생긴 쓰기 경로도 빠지지 않는다. 받은 기록을
    // 적용할 때도 트리거가 돌지만, 적용 쪽이 바로 뒤에 그 행을 받은 값(dirty 0)으로 덮는다.
    // 메시지는 덧붙기만 해서 지울 때 지움 표시 없이 meta 만 지운다(세션의 cut·지움으로 맞춘다).
    // 기억은 use_count·last_used_at 만 바뀌면, 설정은 값이 같으면 안 찍는다. 선물은 settings 의 JSON
    // 배열 하나라 트리거 대신 동기화할 때 하나씩 견준다(sig).
    // sessions: localStorage 에 있던 세션 목록·수동 요약을 옮겨 둔다(화면이 처음 한 번 넣는다).
    concat!(
        "
        CREATE TABLE sync_meta (
            coll      TEXT NOT NULL,
            uid       TEXT NOT NULL,
            local_key TEXT,
            ts        INTEGER NOT NULL,
            device    TEXT NOT NULL DEFAULT '',
            deleted   INTEGER NOT NULL DEFAULT 0,
            dirty     INTEGER NOT NULL DEFAULT 1,
            cut       INTEGER,
            sig       TEXT,
            PRIMARY KEY (coll, uid)
        );
        CREATE UNIQUE INDEX sync_meta_local ON sync_meta (coll, local_key);
        CREATE INDEX sync_meta_dirty ON sync_meta (dirty, coll);
        CREATE TABLE sync_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE sessions (
            id         TEXT PRIMARY KEY,
            title      TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            summary    TEXT
        );
        ",
        sync_rowid_triggers!("msg", "conversation_messages", "AFTER UPDATE", "(SELECT 1)"),
        "CREATE TRIGGER sync_msg_del AFTER DELETE ON conversation_messages BEGIN
             DELETE FROM sync_meta WHERE coll = 'msg' AND local_key = CAST(OLD.id AS TEXT); END;",
        sync_rowid_triggers!("memory", "memories", "AFTER UPDATE OF kind, content", "(OLD.kind IS NOT NEW.kind OR OLD.content IS NOT NEW.content)"),
        sync_rowid_triggers!("todo", "todos", "AFTER UPDATE", "(SELECT 1)"),
        sync_rowid_triggers!("event", "events", "AFTER UPDATE", "(SELECT 1)"),
        sync_tombstone!("memory", "memories", "OLD.id", "1"),
        sync_tombstone!("todo", "todos", "OLD.id", "1"),
        sync_tombstone!("event", "events", "OLD.id", "1"),
        sync_named_triggers!("session", "sessions", "id", "1", "OLD.title IS NOT NEW.title OR OLD.summary IS NOT NEW.summary"),
        sync_named_triggers!("setting", "settings", "key", concat!("NEW.key IN ", synced_keys!()), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("session", "sessions", "OLD.id", "1"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("OLD.key IN ", synced_keys!())),
        // 지금 있는 것은 전부 올릴 거리로 찍는다(§10.1, 12번). 시각은 만든 때(없으면 지금)
        "
        INSERT INTO sync_meta (coll, uid, local_key, ts)
            SELECT 'msg', lower(hex(randomblob(16))), CAST(id AS TEXT),
                   COALESCE(CAST(strftime('%s', created_at) AS INTEGER) * 1000, ", now_ms!(), ") FROM conversation_messages;
        INSERT INTO sync_meta (coll, uid, local_key, ts)
            SELECT 'memory', lower(hex(randomblob(16))), CAST(id AS TEXT),
                   COALESCE(CAST(strftime('%s', created_at) AS INTEGER) * 1000, ", now_ms!(), ") FROM memories;
        INSERT INTO sync_meta (coll, uid, local_key, ts)
            SELECT 'todo', lower(hex(randomblob(16))), CAST(id AS TEXT),
                   COALESCE(CAST(strftime('%s', created_at) AS INTEGER) * 1000, ", now_ms!(), ") FROM todos;
        INSERT INTO sync_meta (coll, uid, local_key, ts)
            SELECT 'event', lower(hex(randomblob(16))), CAST(id AS TEXT),
                   COALESCE(CAST(strftime('%s', created_at) AS INTEGER) * 1000, ", now_ms!(), ") FROM events;
        INSERT INTO sync_meta (coll, uid, local_key, ts)
            SELECT 'setting', key, key, ", now_ms!(), " FROM settings WHERE ", "key IN ", synced_keys!(), ";
        "
    ),
    // 5 — 세션을 마지막으로 연 때(ms). 이보다 늦은 답이 있으면 목록에 '새 답' 점을 단다.
    //
    // 이 기기에만 둔다: 동기화 기록(sync::TABLES 의 cols)에 없고, 세션 트리거는 제목·요약이 바뀔 때만 돈다.
    // 비어 있으면(다른 기기에서 막 온 세션) 답이 하나라도 있으면 새 답이다. 지금 있는 세션은 다 읽은 것으로.
    concat!("ALTER TABLE sessions ADD COLUMN read_at INTEGER; UPDATE sessions SET read_at = ", now_ms!(), ";"),
    // 6 — 맞추는 설정 키에 neko_needs(숨은 게이지·생일, 0.1.18)를 더한다. 설정 트리거는 4번에서 그때 목록으로 만들어져
    // 있어 지우고 지금 목록(synced_keys!)으로 다시 만든다. 이미 있는 값도 올릴 거리로 찍는다(먼저 받은 쪽이 나중 것에 진다).
    // 옛 버전(0.1.17)은 자기 목록에 없는 키를 받으면 버린다(sync::apply)
    concat!(
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;",
        sync_named_triggers!("setting", "settings", "key", concat!("NEW.key IN ", synced_keys!()), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("OLD.key IN ", synced_keys!())),
        "INSERT INTO sync_meta (coll, uid, local_key, ts) SELECT 'setting', key, key, ", now_ms!(), " FROM settings WHERE key = 'neko_needs'
             ON CONFLICT (coll, uid) DO UPDATE SET dirty = 1;"
    ),
    // 7 — 맞추는 설정 키에 neko_walk_view(산책 보기, 0.1.18)를 더한다: 나간 기기가 산책 경로(집·길·들른 곳·선물 핀)를 적고,
    // 다른 기기는 그 산책을 지도에 그리기만 한다(돌아와서 일지를 쓰는 건 나간 기기뿐 — 그건 이 기기의 neko_walk 다).
    // 6번과 같이 설정 트리거를 지금 목록으로 다시 만든다. 옛 버전은 모르는 키를 받으면 버린다
    concat!(
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;",
        sync_named_triggers!("setting", "settings", "key", concat!("NEW.key IN ", synced_keys!()), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("OLD.key IN ", synced_keys!())),
        "INSERT INTO sync_meta (coll, uid, local_key, ts) SELECT 'setting', key, key, ", now_ms!(), " FROM settings WHERE key = 'neko_walk_view'
             ON CONFLICT (coll, uid) DO UPDATE SET dirty = 1;"
    ),
    // 8 — 맞추는 설정 키에 neko_here(동네, 0.1.19)를 더한다: 앱이 앞으로 올 때 위치를 받은 기기가 동네(약 1km)와 시각을 적고,
    // 가장 늦게 적은 기기의 동네를 지도·날씨가 쓴다(src/lib/here.ts). 6·7번과 같이 설정 트리거를 지금 목록으로 다시 만든다.
    // 이미 있는 값은 없다(새 키). 옛 버전은 모르는 키를 받으면 버린다
    concat!(
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;",
        sync_named_triggers!("setting", "settings", "key", concat!("NEW.key IN ", synced_keys!()), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("OLD.key IN ", synced_keys!())),
    ),
    // 9 — 맞추는 설정 키에 cat_rpg_state(밥·놀이·오늘 밥 준 횟수·생일, 0.1.19)를 더한다. 사용자: 밥·놀이도 맥·폰이 한 고양이로.
    // 값과 잰 때(lastTick)를 같이 두고 받는 쪽이 지난 만큼 줄여 읽는다(useCatRpg). 6–8번과 같이 설정 트리거를 지금 목록으로
    // 다시 만들고, 있던 값도 올릴 거리로 찍는다(나중에 쓴 기기가 이긴다). 옛 버전은 모르는 키를 받으면 버린다
    concat!(
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;",
        sync_named_triggers!("setting", "settings", "key", concat!("NEW.key IN ", synced_keys!()), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("OLD.key IN ", synced_keys!())),
        "INSERT INTO sync_meta (coll, uid, local_key, ts) SELECT 'setting', key, key, ", now_ms!(), " FROM settings WHERE key = 'cat_rpg_state'
             ON CONFLICT (coll, uid) DO UPDATE SET dirty = 1;"
    ),
    // 10 — 맞추는 설정 키에 neko_mind(네코의 속마음 노트·알아본 주제, 0.1.20, docs/neko-mind.md)를 더한다. 6–9번과 같이 설정
    // 트리거를 지금 목록으로 다시 만든다. 이미 있는 값은 없다(새 키). 옛 버전은 모르는 키를 받으면 버린다
    concat!(
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;",
        sync_named_triggers!("setting", "settings", "key", concat!("NEW.key IN ", synced_keys!()), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("OLD.key IN ", synced_keys!())),
    ),
    // 11 — 맞추는 설정 키에 neko_presence(네코의 큰 상태: 깨어 있음·자는 중·산책·밥, 0.1.22, src/neko/presence.ts)를 더한다.
    // 가장 최근에 쓴 기기가 큰 상태가 바뀔 때만 적고 다른 기기가 따른다. 6–10번과 같이 설정 트리거를 지금 목록으로 다시 만든다.
    // 이미 있는 값은 없다(새 키). 옛 버전은 모르는 키를 받으면 버린다
    concat!(
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;",
        sync_named_triggers!("setting", "settings", "key", concat!("NEW.key IN ", synced_keys!()), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("OLD.key IN ", synced_keys!())),
    ),
    // 12 — 맞추는 설정 키에 neko_furniture(네코의 가구: 놓인 기본 가구와 산책에서 물어온 가구, 0.1.24, docs/neko-furniture.md)를
    // 더한다. 6–11번과 같이 설정 트리거를 지금 목록으로 다시 만든다. 이미 있는 값은 없다(새 키). 옛 버전은 모르는 키를 받으면 버린다
    concat!(
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;",
        sync_named_triggers!("setting", "settings", "key", concat!("NEW.key IN ", synced_keys!()), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("OLD.key IN ", synced_keys!())),
    ),
    // 13 — 기억 잊기(0.1.29, 사용자: 오래됐다고 지우지 말고, 몇백 개 넘으면 오래 안 쓴 것부터 조금씩 잊게 — db::memories::forget).
    // used_ms = 마지막으로 꺼내 쓴 때(ms, 0 이면 만든 때), forgot_ms = 잊은 때(ms, 0 이면 안 잊음). 잊음 = forgot_ms 가 쓴 때보다 나중.
    // 둘 다 동기화 기록에 싣고 받을 때 큰 쪽을 남긴다(sync::write_row) — 어느 순서로 받아도 같은 값이 되고, 잊은 뒤 쓰면 되살아난다.
    // 기억 갱신 트리거를 두 칸이 바뀔 때도 찍게 다시 만든다(use_count·last_used_at 만 바뀌면 지금처럼 안 찍는다)
    concat!(
        "ALTER TABLE memories ADD COLUMN used_ms INTEGER NOT NULL DEFAULT 0;
         ALTER TABLE memories ADD COLUMN forgot_ms INTEGER NOT NULL DEFAULT 0;
         DROP TRIGGER IF EXISTS sync_memory_upd;
         CREATE TRIGGER sync_memory_upd AFTER UPDATE OF kind, content, used_ms, forgot_ms ON memories
         WHEN (OLD.kind IS NOT NEW.kind OR OLD.content IS NOT NEW.content OR OLD.used_ms IS NOT NEW.used_ms OR OLD.forgot_ms IS NOT NEW.forgot_ms) BEGIN
             UPDATE sync_meta SET ts = MAX(", now_ms!(), ", ts + 1), dirty = 1 WHERE coll = 'memory' AND local_key = CAST(NEW.id AS TEXT); END;",
    ),
    // 14 — 맞추는 설정 키에 neko_heart(네코의 성격: 좋아함·싫어함·버릇·겁냄·자기만의 규칙·비밀, 0.1.30, docs/neko-heart.md)를 더한다.
    // 12번과 같이 설정 트리거를 지금 목록으로 다시 만든다. 이미 있는 값은 없다(새 키). 옛 버전은 모르는 키를 받으면 버린다 —
    // neko_mind 에 두지 않은 까닭: 옛 버전이 neko_mind 를 아는 칸만으로 다시 써 성격이 사라진다
    concat!(
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;",
        sync_named_triggers!("setting", "settings", "key", concat!("NEW.key IN ", synced_keys!()), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("OLD.key IN ", synced_keys!())),
    ),
    // 15 — 맞추는 설정 키에 neko_wallpaper(벽지)·memory_cap(기억 상한)·memory_tidy(쉴 때 기억 정리 켜기)를 더한다(0.1.30, 사용자: 벽지가
    // 맥이랑 다르다). 지금까지는 화면 localStorage 에만 있어 DB 엔 값이 없다 — 화면이 켤 때 사용자가 고른 값만 올리고(기본값은 안 올린다,
    // settingsStore.hydrateSyncedSettings) 나중에 쓴 기기가 이긴다. 옛 버전은 모르는 키를 받으면 버린다
    concat!(
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;",
        sync_named_triggers!("setting", "settings", "key", concat!("NEW.key IN ", synced_keys!()), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("OLD.key IN ", synced_keys!())),
    ),
    // 16 — 맞추는 설정 키에 neko_heart2(속마음 갈래 개편: 관심사·교양·철학·성격·가치관·정체성·비밀, docs/neko-heart.md §2.2)를 더한다.
    // 새 키인 까닭: 0.1.30–0.1.31 은 neko_heart 를 읽을 때 모르는 갈래를 버리고 다시 써 새 갈래가 사라진다. 새 버전은 neko_heart2 가
    // 없을 때 neko_heart 를 한 번 옮겨 오고, 옛 키는 옛 버전 기기가 계속 쓴다. 옛 버전은 모르는 키를 받으면 버린다
    concat!(
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;",
        sync_named_triggers!("setting", "settings", "key", concat!("NEW.key IN ", synced_keys!()), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("OLD.key IN ", synced_keys!())),
    ),
    // 17 — 맞추는 설정 키에 claude_context(Claude 모델별 컨텍스트 크기, 사용자: 같은 세션인데 폰 64k·맥 128k 라 밥 게이지가 다르다)를
    // 더한다. 값은 모델 → 토큰 수 JSON 하나라 나중에 쓴 기기가 이기고, 받는 쪽이 제게만 있는 모델 값을 합쳐 다시 올린다
    // (settingsStore.hydrateSyncedSettings). 로컬 모델의 컨텍스트(서버가 알려 주는 값)는 기기 환경이라 맞추지 않는다.
    // 옛 버전은 모르는 키를 받으면 버린다
    concat!(
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;",
        sync_named_triggers!("setting", "settings", "key", concat!("NEW.key IN ", synced_keys!()), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("OLD.key IN ", synced_keys!())),
    ),
    // 18 — 맞추는 설정 키에 neko_brain(네코의 머릿속: 탐구 주제를 묶은 큰 영역, docs/neko-about-page.md §3)을 더한다. 새 키인 까닭:
    // 0.1.35 는 neko_mind·neko_heart2 를 아는 칸만으로 다시 써(산책·굳히기 때마다) 거기 더한 칸이 사라진다. 이미 있는 값은 없다(새 키).
    // 옛 버전은 모르는 키를 받으면 버린다
    concat!(
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;",
        sync_named_triggers!("setting", "settings", "key", concat!("NEW.key IN ", synced_keys!()), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("OLD.key IN ", synced_keys!())),
    ),
    // 19 — 맞추는 설정 키에 neko_gift_bias(산책 선물 무게: 종류·크기의 쌓인 몫·선호·선물 출처)와 neko_confidence(네코의 자신감,
    // 내부 값)를 더한다(docs/neko-gifts.md §0). 새 키인 까닭: 선물 종류 이력(neko_gift_history)은 이 기기에만 두는 키이고, 맥·폰이
    // 같은 네코로 배우게 맞춘다. 이미 있는 값은 없다(새 키). 옛 버전은 모르는 키를 받으면 버린다 — 다시 쓰며 지우는 일도 없다
    concat!(
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;",
        sync_named_triggers!("setting", "settings", "key", concat!("NEW.key IN ", synced_keys!()), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("OLD.key IN ", synced_keys!())),
    ),
    // 20 — 맞추는 설정 키에 user_birthday(사용자 생일 MM-DD — 쉴 때 기억 정리가 프로필·기억에서 찾아 적는다, neko/specialDays)를
    // 더한다. 맥·폰이 같은 날을 안다. 이미 있는 값은 없다(새 키). 옛 버전은 모르는 키를 받으면 버리고 그 키를 쓰지도 않는다
    concat!(
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;",
        sync_named_triggers!("setting", "settings", "key", concat!("NEW.key IN ", synced_keys!()), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("OLD.key IN ", synced_keys!())),
    ),
    // 21 — 맞추는 설정 키에 day_close(하루 마무리 켬·시각 — 맥·폰이 같은 값)와 day_close_done(그날 했다 — 맥·폰 합쳐 하루 한 번)을
    // 더한다(docs/neko-day-close.md §3.1·§8). 이미 있는 값은 없다(새 키). 옛 버전은 모르는 키를 받으면 버린다
    concat!(
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;",
        sync_named_triggers!("setting", "settings", "key", concat!("NEW.key IN ", synced_keys!()), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("OLD.key IN ", synced_keys!())),
    ),
    // 22 — 산책 기록(docs/neko-walk-log.md §2): 산책 한 번 = 설정 키 하나 `walk:<id>` 를 맞춘다. 동기화 서버는 정해진 종류만 받아
    // 새 종류 대신 설정 종류로 — 한 건씩 암호문으로 올라가고, 상한으로 지우면 지움도 간다. 옛 버전은 모르는 키라 받으면 버린다
    concat!(
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;",
        sync_named_triggers!("setting", "settings", "key", concat!("(NEW.key IN ", synced_keys!(), " OR NEW.key LIKE 'walk:%')"), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("(OLD.key IN ", synced_keys!(), " OR OLD.key LIKE 'walk:%')")),
    ),
    // 23 — 애플 캘린더로 옮긴 자체 일정·할 일(docs/neko-apple-calendar.md §5.2): 지우지 않고 옮긴 곳(moved_to: 애플 id)과 때(moved_at,
    // ms)만 적어 목록에서 숨긴다. 30일 동안 되돌릴 수 있고 그 뒤 지운다(db::moved). 표시는 동기화로 폰에도 간다(sync::TABLES 의 cols —
    // 갱신 트리거는 어느 칸이든 찍는다). 옛 버전은 모르는 칸을 버리고 숨기지 않는다
    "ALTER TABLE events ADD COLUMN moved_to TEXT;
     ALTER TABLE events ADD COLUMN moved_at INTEGER;
     ALTER TABLE todos ADD COLUMN moved_to TEXT;
     ALTER TABLE todos ADD COLUMN moved_at INTEGER;",
    // 24 — 지식 노트(docs/neko-knowledge.md §3): 노트 한 장 = 설정 키 하나 `know:<id>` 를 맞춘다(산책 기록 22 와 같은 방식 — 한 장씩
    // 암호문, 상한으로 지우면 지움도 간다). 옛 버전은 모르는 키라 받으면 버린다
    concat!(
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;",
        sync_named_triggers!("setting", "settings", "key", concat!("(NEW.key IN ", synced_keys!(), " OR NEW.key LIKE 'walk:%' OR NEW.key LIKE 'know:%')"), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("(OLD.key IN ", synced_keys!(), " OR OLD.key LIKE 'walk:%' OR OLD.key LIKE 'know:%')")),
    ),
    // 25 — 가계부(docs/neko-ledger.md §1): 내역·분류·고정 항목·거절한 제안. 내역은 정수 id(할 일과 같은 길), 나머지는 글자 id 가
    // 곧 기록 번호다 — 내역이 분류·고정 항목을 그 id 로 가리키고 기기마다 같아야 해서. 고정 항목의 예정은 행이 없다(db::ledger).
    // 맞추는 설정에 ledger_budget(예산)을 더한다. 옛 버전은 모르는 기록 종류를 받으면 "못 받은 기록"으로 세고 지나간다 — 업데이트하면
    // 한 번 처음부터 다시 받아(since 0) 그사이 다른 기기가 적은 가계부를 받고 그 수도 새로 센다(sync::settle)
    concat!(
        "CREATE TABLE ledger_entries (
            id           INTEGER PRIMARY KEY,
            day          TEXT NOT NULL,
            kind         TEXT NOT NULL,
            amount       INTEGER NOT NULL,
            title        TEXT NOT NULL,
            category_id  TEXT,
            memo         TEXT NOT NULL DEFAULT '',
            recurring_id TEXT,
            for_month    TEXT,
            source       TEXT NOT NULL,
            created_at   TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX ledger_entries_day ON ledger_entries (day);
        CREATE INDEX ledger_entries_rec ON ledger_entries (recurring_id, for_month);
        CREATE TABLE ledger_categories (id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL);
        CREATE TABLE ledger_recurring (
            id            TEXT PRIMARY KEY,
            kind          TEXT NOT NULL,
            title         TEXT NOT NULL,
            match_key     TEXT NOT NULL,
            amount        INTEGER NOT NULL,
            varies        INTEGER NOT NULL DEFAULT 0,
            day_of_month  INTEGER NOT NULL,
            category_id   TEXT,
            from_month    TEXT NOT NULL,
            stopped_month TEXT
        );
        CREATE TABLE ledger_dismissed (key TEXT PRIMARY KEY, at TEXT NOT NULL);
        UPDATE sync_state SET value = '0' WHERE key = 'since';",
        sync_rowid_triggers!("ledger_entry", "ledger_entries", "AFTER UPDATE", "(SELECT 1)"),
        sync_tombstone!("ledger_entry", "ledger_entries", "OLD.id", "1"),
        sync_named_triggers!("ledger_cat", "ledger_categories", "id", "1", "1"),
        sync_tombstone!("ledger_cat", "ledger_categories", "OLD.id", "1"),
        sync_named_triggers!("ledger_rec", "ledger_recurring", "id", "1", "1"),
        sync_tombstone!("ledger_rec", "ledger_recurring", "OLD.id", "1"),
        sync_named_triggers!("ledger_dismiss", "ledger_dismissed", "key", "1", "1"),
        sync_tombstone!("ledger_dismiss", "ledger_dismissed", "OLD.key", "1"),
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;",
        sync_named_triggers!("setting", "settings", "key", concat!("(NEW.key IN ", synced_keys!(), " OR NEW.key LIKE 'walk:%' OR NEW.key LIKE 'know:%')"), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("(OLD.key IN ", synced_keys!(), " OR OLD.key LIKE 'walk:%' OR OLD.key LIKE 'know:%')")),
    ),
    // 26 — 네코 일기(docs/neko-day-close.md): 하루 한 쪽 = 설정 키 하나 `diary:YYYY-MM-DD` 를 맞춘다(산책 기록 22·지식 노트 24 와 같은
    // 방식 — 한 쪽씩 암호문). 옛 버전은 모르는 키라 받으면 버린다
    concat!(
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;",
        sync_named_triggers!("setting", "settings", "key", concat!("(NEW.key IN ", synced_keys!(), " OR NEW.key LIKE 'walk:%' OR NEW.key LIKE 'know:%' OR NEW.key LIKE 'diary:%')"), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("(OLD.key IN ", synced_keys!(), " OR OLD.key LIKE 'walk:%' OR OLD.key LIKE 'know:%' OR OLD.key LIKE 'diary:%')")),
    ),
    // 27 — 대화 목록 정리(고정·폴더·보관 — src/stores/sessionOrg.ts): 설정 키 session_org 를 맞추는 목록에 더해 트리거를 다시 만든다(26 꼴).
    // 옛 버전은 모르는 키라 받으면 버린다
    concat!(
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;",
        sync_named_triggers!("setting", "settings", "key", concat!("(NEW.key IN ", synced_keys!(), " OR NEW.key LIKE 'walk:%' OR NEW.key LIKE 'know:%' OR NEW.key LIKE 'diary:%')"), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("(OLD.key IN ", synced_keys!(), " OR OLD.key LIKE 'walk:%' OR OLD.key LIKE 'know:%' OR OLD.key LIKE 'diary:%')")),
    ),
    // 28 — 맥이 마지막으로 본 마당(neko_yard — src/neko/nekoLook.ts): 폰의 네코가 neko.look 으로 마당(맥 화면의 창들)을 물으면 이것과
    // 본 때를 답한다. 맞추는 목록에 더해 트리거를 다시 만든다(27 꼴). 옛 버전은 모르는 키라 받으면 버린다
    concat!(
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;",
        sync_named_triggers!("setting", "settings", "key", concat!("(NEW.key IN ", synced_keys!(), " OR NEW.key LIKE 'walk:%' OR NEW.key LIKE 'know:%' OR NEW.key LIKE 'diary:%')"), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("(OLD.key IN ", synced_keys!(), " OR OLD.key LIKE 'walk:%' OR OLD.key LIKE 'know:%' OR OLD.key LIKE 'diary:%')")),
    ),
    // 29 — 실험 탭의 HTML 실험 본문(docs/neko-chat-files.md §2.2): 실험 하나 = 설정 키 하나 `proghtml:<선물 id>` 를 맞춘다(28 꼴 — 한 건씩
    // 암호문, 본문은 600KB 까지라 한 기록에 든다). 옛 버전은 모르는 키라 받으면 버린다
    concat!(
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;",
        sync_named_triggers!("setting", "settings", "key", concat!("(NEW.key IN ", synced_keys!(), " OR NEW.key LIKE 'walk:%' OR NEW.key LIKE 'know:%' OR NEW.key LIKE 'diary:%' OR NEW.key LIKE 'proghtml:%')"), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("(OLD.key IN ", synced_keys!(), " OR OLD.key LIKE 'walk:%' OR OLD.key LIKE 'know:%' OR OLD.key LIKE 'diary:%' OR OLD.key LIKE 'proghtml:%')")),
    ),
    // 30 — 가계부 자산(docs/neko-ledger.md §13): 목돈 잔고·투자 금액 기록 한 건 = 설정 키 하나 `ledger_asset:<무작위 id>` 를 맞춘다(29 꼴 —
    // 한 건씩 암호문, 서버는 고치지 않는다). 옛 버전은 모르는 키라 받으면 버린다 — 업데이트하면 한 번 처음부터 다시 받아(since 0, 25 와 같다)
    // 먼저 업데이트한 기기가 적은 자산을 받는다
    concat!(
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;
        UPDATE sync_state SET value = '0' WHERE key = 'since';",
        sync_named_triggers!("setting", "settings", "key", concat!("(NEW.key IN ", synced_keys!(), " OR NEW.key LIKE 'walk:%' OR NEW.key LIKE 'know:%' OR NEW.key LIKE 'diary:%' OR NEW.key LIKE 'proghtml:%' OR NEW.key LIKE 'ledger_asset:%')"), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("(OLD.key IN ", synced_keys!(), " OR OLD.key LIKE 'walk:%' OR OLD.key LIKE 'know:%' OR OLD.key LIKE 'diary:%' OR OLD.key LIKE 'proghtml:%' OR OLD.key LIKE 'ledger_asset:%')")),
    ),
    // 31 — 할 일 묶음(docs/neko-todo.md): 네코가 붙이는 묶음 이름. 동기화는 todo 기록의 칸으로(sync::TABLES, 갱신 트리거는 어느 칸이든
    // 찍는다, 서버는 그대로). 옛 버전은 모르는 칸을 버린다 — 업데이트하면 한 번 처음부터 다시 받아(since 0, 25·30 과 같다) 먼저 업데이트한
    // 기기가 붙인 묶음을 받는다. 옛 기기가 고쳐 올린 기록엔 이 칸이 없어 받을 때 지금 값을 지킨다(sync::write_row)
    "ALTER TABLE todos ADD COLUMN group_name TEXT;
     UPDATE sync_state SET value = '0' WHERE key = 'since';",
    // 32 — 미리 알림에 네코가 붙인 묶음(docs/neko-todo.md §5): 미리 알림 하나 = 설정 키 하나 `rem_group:<무작위 id>` 를 맞춘다(30 꼴 —
    // 한 건씩 암호문, 서버는 고치지 않는다). 옛 버전은 모르는 키라 받으면 버린다 — 업데이트하면 한 번 처음부터 다시 받는다(since 0)
    concat!(
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;
        UPDATE sync_state SET value = '0' WHERE key = 'since';",
        sync_named_triggers!("setting", "settings", "key", concat!("(NEW.key IN ", synced_keys!(), " OR NEW.key LIKE 'walk:%' OR NEW.key LIKE 'know:%' OR NEW.key LIKE 'diary:%' OR NEW.key LIKE 'proghtml:%' OR NEW.key LIKE 'ledger_asset:%' OR NEW.key LIKE 'rem_group:%')"), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("(OLD.key IN ", synced_keys!(), " OR OLD.key LIKE 'walk:%' OR OLD.key LIKE 'know:%' OR OLD.key LIKE 'diary:%' OR OLD.key LIKE 'proghtml:%' OR OLD.key LIKE 'ledger_asset:%' OR OLD.key LIKE 'rem_group:%')")),
    ),
    // 33 — 대화 말 색인(사용자 결정 2026-12-11). 대화 열기·세기·자르기·검색의 자리 찾기가 세션 하나를 보려고 표 전체를 훑었다.
    // (session_id, created_at): 세션 찾기와 오래된 세션 고르기(prune)를 같이 받는다. created_at: 하루 마무리 재료(between)
    "CREATE INDEX IF NOT EXISTS conversation_messages_session ON conversation_messages (session_id, created_at);
     CREATE INDEX IF NOT EXISTS conversation_messages_time ON conversation_messages (created_at);",
    // 34 — 모르는 것이 든 받은 기록(더 새 버전이 더한 칸·설정 키·기록 종류)을 받은 그대로 따로 둔다(sync::later). 업데이트로 알게 되면
    // sync::replay_later 가 적용한다 — 이 버전부터는 칸·키를 더하는 마이그레이션에 'since 0'(처음부터 다시 받기)이 필요 없다(옛 기기가 다 이 버전 이상이면)
    "CREATE TABLE sync_later (coll TEXT NOT NULL, uid TEXT NOT NULL, ts INTEGER NOT NULL, rec TEXT NOT NULL, PRIMARY KEY (coll, uid));",
    // 35 — 네코 자리(neko_place — src/neko/place.ts, 사용자 결정 2026-12-11): 방·거실·마당을 맥·폰이 맞춘다. 맞추는 목록에 더해 트리거를
    // 다시 만든다(32 꼴). 34 전 버전은 모르는 키를 버렸다 — 업데이트하면 한 번 처음부터 다시 받는다(since 0)
    concat!(
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;
        UPDATE sync_state SET value = '0' WHERE key = 'since';",
        sync_named_triggers!("setting", "settings", "key", concat!("(NEW.key IN ", synced_keys!(), " OR NEW.key LIKE 'walk:%' OR NEW.key LIKE 'know:%' OR NEW.key LIKE 'diary:%' OR NEW.key LIKE 'proghtml:%' OR NEW.key LIKE 'ledger_asset:%' OR NEW.key LIKE 'rem_group:%')"), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("(OLD.key IN ", synced_keys!(), " OR OLD.key LIKE 'walk:%' OR OLD.key LIKE 'know:%' OR OLD.key LIKE 'diary:%' OR OLD.key LIKE 'proghtml:%' OR OLD.key LIKE 'ledger_asset:%' OR OLD.key LIKE 'rem_group:%')")),
    ),
    // 36 — 맥에서 난 날기 기억(neko_flights — src/neko/selfState.ts, 사용자 결정 2026-12-15): 폰은 날지 않고 맥의 최근 날기 줄만 본다.
    // 맞추는 목록에 더해 트리거를 다시 만든다(35 꼴). 34(모르는 키를 따로 두었다 다시 적용) 이상이면 처음부터 다시 받을 필요가 없다 — since 는 그대로
    concat!(
        "DROP TRIGGER IF EXISTS sync_setting_ins; DROP TRIGGER IF EXISTS sync_setting_upd; DROP TRIGGER IF EXISTS sync_setting_del;",
        sync_named_triggers!("setting", "settings", "key", concat!("(NEW.key IN ", synced_keys!(), " OR NEW.key LIKE 'walk:%' OR NEW.key LIKE 'know:%' OR NEW.key LIKE 'diary:%' OR NEW.key LIKE 'proghtml:%' OR NEW.key LIKE 'ledger_asset:%' OR NEW.key LIKE 'rem_group:%')"), "OLD.value IS NOT NEW.value"),
        sync_tombstone!("setting", "settings", "OLD.key", concat!("(OLD.key IN ", synced_keys!(), " OR OLD.key LIKE 'walk:%' OR OLD.key LIKE 'know:%' OR OLD.key LIKE 'diary:%' OR OLD.key LIKE 'proghtml:%' OR OLD.key LIKE 'ledger_asset:%' OR OLD.key LIKE 'rem_group:%')")),
    ),
];

/// 스키마를 최신으로 올린다. 앱 시작 시 1회 호출.
pub fn init_schema(conn: &Connection) -> rusqlite::Result<()> {
    run_migrations(conn, MIGRATIONS)
}

/// 실제 실행기. 목록을 인자로 받아 실패 경로까지 테스트할 수 있게 분리했다.
pub(crate) fn run_migrations(conn: &Connection, migrations: &[&str]) -> rusqlite::Result<()> {
    let applied: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;

    for (i, sql) in migrations.iter().enumerate() {
        let version = i as i64 + 1;
        if version <= applied {
            continue;
        }
        // 마이그레이션 하나를 통째로 적용하거나 통째로 되돌린다. 중간에 실패한 채
        // 버전만 올라가면 다음 실행부터는 영영 손대지 않는 반쪽 스키마가 남는다.
        conn.execute_batch("BEGIN")?;
        match conn
            .execute_batch(sql)
            .and_then(|_| conn.execute_batch(&format!("PRAGMA user_version = {version}")))
        {
            Ok(()) => conn.execute_batch("COMMIT")?,
            Err(e) => {
                conn.execute_batch("ROLLBACK").ok();
                return Err(e);
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fresh() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        init_schema(&c).unwrap();
        c
    }

    fn version(c: &Connection) -> i64 {
        c.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap()
    }

    #[test]
    fn synced_settings_list_matches_the_trigger_sql() {
        let sql = format!("({})", SYNCED_SETTINGS.iter().map(|k| format!("'{k}'")).collect::<Vec<_>>().join(", "));
        assert_eq!(sql, synced_keys!());
        for bad in ["fs_write_roots", "anthropic_api_key", "db_key", "sync_key", "neko_stage", "neko_gifts"] {
            assert!(!SYNCED_SETTINGS.contains(&bad), "{bad}");
        }
    }

    #[test]
    fn neko_needs_syncs_after_upgrading_from_version_5() {
        // 0.1.17 설치(5번까지, 설정 트리거는 그때 목록): neko_needs 를 이미 이 기기에만 갖고 있다
        let c = Connection::open_in_memory().unwrap();
        run_migrations(&c, &MIGRATIONS[..5]).unwrap();
        c.execute("INSERT INTO settings (key, value) VALUES ('neko_needs', '{\"energy\":50}')", []).unwrap();
        c.execute("INSERT INTO settings (key, value) VALUES ('neko_stage', '{}')", []).unwrap();
        init_schema(&c).unwrap();
        let marked = |k: &str| -> i64 {
            c.query_row("SELECT count(*) FROM sync_meta WHERE coll = 'setting' AND uid = ?1 AND dirty = 1", [k], |r| r.get(0)).unwrap()
        };
        assert_eq!(marked("neko_needs"), 1, "있던 값도 올린다");
        c.execute("UPDATE sync_meta SET dirty = 0", []).unwrap();
        c.execute("UPDATE settings SET value = '{\"energy\":60}' WHERE key = 'neko_needs'", []).unwrap();
        assert_eq!(marked("neko_needs"), 1, "바꾸면 다시 올린다(새 트리거)");
        c.execute("UPDATE settings SET value = '{\"a\":1}' WHERE key = 'neko_stage'", []).unwrap();
        assert_eq!(marked("neko_stage"), 0, "자리 설정은 이 기기에만");
    }

    #[test]
    fn neko_furniture_syncs_after_upgrading_from_version_11() {
        let c = Connection::open_in_memory().unwrap();
        run_migrations(&c, &MIGRATIONS[..11]).unwrap();
        init_schema(&c).unwrap();
        c.execute("INSERT INTO settings (key, value) VALUES ('neko_furniture', '{}')", []).unwrap();
        let n: i64 = c.query_row("SELECT count(*) FROM sync_meta WHERE coll = 'setting' AND uid = 'neko_furniture' AND dirty = 1", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 1, "가구를 올린다");
    }

    #[test]
    fn neko_place_syncs_after_upgrading_from_version_34_and_neko_stage_stays_here() {
        let c = Connection::open_in_memory().unwrap();
        run_migrations(&c, &MIGRATIONS[..34]).unwrap();
        c.execute("INSERT INTO sync_state (key, value) VALUES ('since', '99') ON CONFLICT(key) DO UPDATE SET value = '99'", []).unwrap();
        init_schema(&c).unwrap();
        let since: String = c.query_row("SELECT value FROM sync_state WHERE key = 'since'", [], |r| r.get(0)).unwrap();
        assert_eq!(since, "0", "옛 버전이 버린 자리를 다시 받는다");
        c.execute("INSERT INTO settings (key, value) VALUES ('neko_place', '{}'), ('neko_stage', '{}')", []).unwrap();
        let marked = |k: &str| -> i64 {
            c.query_row("SELECT count(*) FROM sync_meta WHERE coll = 'setting' AND uid = ?1 AND dirty = 1", [k], |r| r.get(0)).unwrap()
        };
        assert_eq!(marked("neko_place"), 1, "자리를 올린다");
        assert_eq!(marked("neko_stage"), 0, "높이·크기·마당 설정은 이 기기에만");
        assert!(is_synced_setting("neko_place") && !is_synced_setting("neko_stage"));
    }

    #[test]
    fn neko_flights_syncs_after_upgrading_from_version_35_without_refetching() {
        let c = Connection::open_in_memory().unwrap();
        run_migrations(&c, &MIGRATIONS[..35]).unwrap();
        c.execute("INSERT INTO sync_state (key, value) VALUES ('since', '99') ON CONFLICT(key) DO UPDATE SET value = '99'", []).unwrap();
        init_schema(&c).unwrap();
        let since: String = c.query_row("SELECT value FROM sync_state WHERE key = 'since'", [], |r| r.get(0)).unwrap();
        assert_eq!(since, "99", "34 이상은 모르는 키를 따로 두었다 — 처음부터 다시 받지 않는다");
        c.execute("INSERT INTO settings (key, value) VALUES ('neko_flights', '{}'), ('neko_place', '{}')", []).unwrap();
        let marked = |k: &str| -> i64 {
            c.query_row("SELECT count(*) FROM sync_meta WHERE coll = 'setting' AND uid = ?1 AND dirty = 1", [k], |r| r.get(0)).unwrap()
        };
        assert_eq!(marked("neko_flights"), 1, "날기 기억을 올린다");
        assert_eq!(marked("neko_place"), 1, "다시 만든 트리거도 앞 키를 그대로 맞춘다");
        assert!(is_synced_setting("neko_flights"));
    }

    #[test]
    fn neko_presence_syncs_after_upgrading_from_version_10() {
        let c = Connection::open_in_memory().unwrap();
        run_migrations(&c, &MIGRATIONS[..10]).unwrap();
        init_schema(&c).unwrap();
        c.execute("INSERT INTO settings (key, value) VALUES ('neko_presence', '{}')", []).unwrap();
        let n: i64 = c.query_row("SELECT count(*) FROM sync_meta WHERE coll = 'setting' AND uid = 'neko_presence' AND dirty = 1", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 1, "큰 상태를 올린다");
    }

    #[test]
    fn neko_mind_syncs_after_upgrading_from_version_9() {
        let c = Connection::open_in_memory().unwrap();
        run_migrations(&c, &MIGRATIONS[..9]).unwrap();
        init_schema(&c).unwrap();
        c.execute("INSERT INTO settings (key, value) VALUES ('neko_mind', '{}')", []).unwrap();
        let n: i64 = c.query_row("SELECT count(*) FROM sync_meta WHERE coll = 'setting' AND uid = 'neko_mind' AND dirty = 1", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 1, "새 노트를 올린다");
    }

    #[test]
    fn cat_rpg_state_syncs_after_upgrading_from_version_8() {
        // 0.1.18 설치(8번까지): 밥·놀이를 이 기기에만 갖고 있다
        let c = Connection::open_in_memory().unwrap();
        run_migrations(&c, &MIGRATIONS[..8]).unwrap();
        c.execute("INSERT INTO settings (key, value) VALUES ('cat_rpg_state', '{\"hunger\":50}')", []).unwrap();
        init_schema(&c).unwrap();
        let marked = || -> i64 {
            c.query_row("SELECT count(*) FROM sync_meta WHERE coll = 'setting' AND uid = 'cat_rpg_state' AND dirty = 1", [], |r| r.get(0)).unwrap()
        };
        assert_eq!(marked(), 1, "있던 값도 올린다");
        c.execute("UPDATE sync_meta SET dirty = 0", []).unwrap();
        c.execute("UPDATE settings SET value = '{\"hunger\":60}' WHERE key = 'cat_rpg_state'", []).unwrap();
        assert_eq!(marked(), 1, "바꾸면 다시 올린다");
    }

    #[test]
    fn walk_view_syncs_after_upgrading_from_version_6() {
        let c = Connection::open_in_memory().unwrap();
        run_migrations(&c, &MIGRATIONS[..6]).unwrap();
        init_schema(&c).unwrap();
        c.execute("INSERT INTO settings (key, value) VALUES ('neko_walk_view', '{\"path\":[]}')", []).unwrap();
        c.execute("INSERT INTO settings (key, value) VALUES ('neko_walk', '{\"path\":[]}')", []).unwrap();
        let marked = |k: &str| -> i64 {
            c.query_row("SELECT count(*) FROM sync_meta WHERE coll = 'setting' AND uid = ?1 AND dirty = 1", [k], |r| r.get(0)).unwrap()
        };
        assert_eq!(marked("neko_walk_view"), 1, "산책 보기는 다른 기기로 간다");
        assert_eq!(marked("neko_walk"), 0, "이 기기의 산책(일지를 쓰는 쪽)은 이 기기에만");
    }

    #[test]
    fn here_syncs_after_upgrading_from_version_7() {
        let c = Connection::open_in_memory().unwrap();
        run_migrations(&c, &MIGRATIONS[..7]).unwrap();
        init_schema(&c).unwrap();
        c.execute("INSERT INTO settings (key, value) VALUES ('neko_here', '{\"lat\":37.5,\"lon\":127.04}')", []).unwrap();
        let marked: i64 = c
            .query_row("SELECT count(*) FROM sync_meta WHERE coll = 'setting' AND uid = 'neko_here' AND dirty = 1", [], |r| r.get(0))
            .unwrap();
        assert_eq!(marked, 1, "동네는 다른 기기로 간다");
    }

    #[test]
    fn message_lookups_use_the_indexes() {
        let c = fresh();
        let plan = |sql: &str| -> String {
            let mut st = c.prepare(&format!("EXPLAIN QUERY PLAN {sql}")).unwrap();
            st.query_map([], |r| r.get::<_, String>(3)).unwrap().map(|r| r.unwrap()).collect::<Vec<_>>().join(" | ")
        };
        assert!(plan("SELECT * FROM conversation_messages WHERE session_id = 's'").contains("conversation_messages_session"));
        assert!(plan("SELECT session_id FROM conversation_messages GROUP BY session_id HAVING MAX(created_at) < '2026'")
            .contains("COVERING INDEX conversation_messages_session"));
        assert!(plan("SELECT * FROM conversation_messages WHERE created_at >= 'a' AND created_at < 'b'").contains("conversation_messages_time"));
    }

    #[test]
    fn fresh_database_lands_on_the_latest_version() {
        let c = fresh();
        assert_eq!(version(&c), MIGRATIONS.len() as i64);
    }

    #[test]
    fn running_again_is_a_no_op() {
        let c = fresh();
        c.execute("INSERT INTO todos (content) VALUES ('남아 있어야 함')", [])
            .unwrap();

        init_schema(&c).unwrap();
        init_schema(&c).unwrap();

        let n: i64 = c
            .query_row("SELECT count(*) FROM todos", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 1, "재실행이 데이터를 건드렸다");
        assert_eq!(version(&c), MIGRATIONS.len() as i64);
    }

    #[test]
    fn an_old_database_gets_only_the_missing_steps() {
        // 1번까지만 적용된 기존 설치를 흉내낸다.
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(MIGRATIONS[0]).unwrap();
        c.execute_batch("PRAGMA user_version = 1").unwrap();
        c.execute("INSERT INTO todos (content) VALUES ('기존 데이터')", [])
            .unwrap();

        init_schema(&c).unwrap();

        assert_eq!(version(&c), MIGRATIONS.len() as i64);
        let kept: String = c
            .query_row("SELECT content FROM todos", [], |r| r.get(0))
            .unwrap();
        assert_eq!(kept, "기존 데이터", "업그레이드가 기존 데이터를 지웠다");
    }

    #[test]
    fn an_existing_install_with_no_version_stamp_survives() {
        // 이 코드가 나오기 전에 설치된 DB 는 테이블이 다 있는데 user_version 이 0 이다.
        // 실제 업그레이드 경로가 이것이라, 1번이 IF NOT EXISTS 여야 하는 이유다.
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(MIGRATIONS[0]).unwrap();
        // 버전 도장을 찍지 않는다 (= 예전 앱 상태)
        c.execute("INSERT INTO todos (content) VALUES ('예전 데이터')", [])
            .unwrap();
        assert_eq!(version(&c), 0);

        init_schema(&c).unwrap();

        assert_eq!(version(&c), MIGRATIONS.len() as i64);
        let kept: String = c
            .query_row("SELECT content FROM todos", [], |r| r.get(0))
            .unwrap();
        assert_eq!(kept, "예전 데이터");
    }

    #[test]
    fn a_failing_migration_rolls_back_and_leaves_the_version_behind() {
        // 실패했는데 버전이 올라가면, 다음 실행부터는 건너뛰어 반쪽 스키마가 영원히 남는다.
        let c = Connection::open_in_memory().unwrap();
        let migrations = &[
            "CREATE TABLE first (x INTEGER);",
            "CREATE TABLE second (y INTEGER); THIS IS NOT SQL;",
        ];

        assert!(run_migrations(&c, migrations).is_err());

        assert_eq!(version(&c), 1, "실패한 단계인데 버전이 올라갔다");
        let leftover: i64 = c
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE name = 'second'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(leftover, 0, "실패한 마이그레이션의 일부가 남았다");

        // 고친 뒤 다시 돌리면 2번부터 이어서 적용된다.
        let fixed = &[migrations[0], "CREATE TABLE second (y INTEGER);"];
        run_migrations(&c, fixed).unwrap();
        assert_eq!(version(&c), 2);
    }
}

