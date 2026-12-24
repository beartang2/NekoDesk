//! 동기화 엔진 테스트. 위쪽은 메모리 DB 두 개를 서버 없이 주고받게 하고, 맨 아래 live 는 `wrangler dev`
//! (server/)에 대고 기기 둘을 흉내 낸다 — 손으로: cd server && npm run migrate:local && npm run dev, 그리고
//! cargo test --lib sync::tests::live -- --ignored --nocapture

use super::*;
use crate::db::{conversations, memories, settings, todos};

const KEY: Key = [42u8; 32];

fn db() -> Connection {
    let c = Connection::open_in_memory().unwrap();
    crate::db::init_schema(&c).unwrap();
    c
}

/// 서버 흉내: 안 올린 것을 다 모아 "받아들여졌다"고 적고 돌려준다
fn push_all(c: &Connection, me: &str) -> Vec<Record> {
    let mut all = Vec::new();
    loop {
        let batch = collect(c, me, &KEY).unwrap();
        if batch.is_empty() {
            return all;
        }
        for r in &batch {
            c.execute("UPDATE sync_meta SET dirty = 0, device = ?3 WHERE coll = ?1 AND uid = ?2 AND ts = ?4", params![r.coll, r.id, me, r.ts]).unwrap();
        }
        all.extend(batch);
    }
}

fn apply_all(c: &Connection, me: &str, recs: &[Record]) -> Changes {
    let mut ch = Changes::default();
    for r in recs {
        apply(c, me, &KEY, r, &mut ch).unwrap();
    }
    ch
}

fn dirty(c: &Connection) -> i64 {
    c.query_row("SELECT count(*) FROM sync_meta WHERE dirty = 1", [], |r| r.get(0)).unwrap()
}

fn titles(c: &Connection) -> Vec<String> {
    session_list(c).unwrap().into_iter().map(|s| s.title).collect()
}

#[test]
fn seal_round_trips_and_aad_binds_the_header() {
    let r = Record { coll: "msg".into(), id: "u1".into(), parent: Some("s1".into()), ts: 5, device: "A".into(), deleted: 0, cut: None, blob: None };
    let blob = seal(&KEY, &r, "비밀 대화".as_bytes()).unwrap();
    assert!(!blob.contains("비밀"));
    let sealed = Record { blob: Some(blob), ..r };
    assert_eq!(unseal(&KEY, &sealed).unwrap(), "비밀 대화".as_bytes());
    // 서버가 머리를 바꾸거나 다른 기록에 끼우면 풀리지 않는다
    for bad in [
        Record { id: "u2".into(), ..sealed.clone() },
        Record { parent: Some("s2".into()), ..sealed.clone() },
        Record { ts: 6, ..sealed.clone() },
        Record { device: "B".into(), ..sealed.clone() },
        Record { coll: "memory".into(), ..sealed.clone() },
    ] {
        assert!(unseal(&KEY, &bad).is_err());
    }
    assert!(unseal(&[1u8; 32], &sealed).is_err(), "다른 열쇠");
}

#[test]
fn existing_data_is_marked_for_upload_by_the_migration() {
    // 마이그레이션 3 까지 있던 설치에 데이터가 있다
    let c = Connection::open_in_memory().unwrap();
    c.execute_batch("PRAGMA user_version = 0").unwrap();
    crate::db::run_migrations(&c, &crate::db::MIGRATIONS[..3]).unwrap();
    conversations::save(&c, "s1", "user", "안녕", None, None).unwrap();
    // 그때의 표 모양으로 넣는다(지금 memories::save 는 13번의 칸을 쓴다)
    c.execute("INSERT INTO memories (kind, content) VALUES ('fact', '고양이를 키운다')", []).unwrap();
    settings::set(&c, "neko_appearance", "{}").unwrap();
    settings::set(&c, "neko_stage", "{}").unwrap(); // 기기 전용
    crate::db::init_schema(&c).unwrap();
    let colls: Vec<String> = push_all(&c, "A").into_iter().map(|r| r.coll).collect();
    assert_eq!(colls, ["memory", "setting", "msg"]);
}

#[test]
fn migration_4_survives_odd_dates_and_rolls_back_if_cut_off() {
    // 배포본 첫 실행: 3 까지 있는 실제 모양 DB. 시각이 이상한 행도 있다
    let c = Connection::open_in_memory().unwrap();
    crate::db::run_migrations(&c, &crate::db::MIGRATIONS[..3]).unwrap();
    conversations::save(&c, "s1", "user", "안녕", None, None).unwrap();
    c.execute("INSERT INTO memories (kind, content, created_at) VALUES ('fact', '이상한 시각', '어제쯤')", []).unwrap();
    // 4 를 적용하다 앱이 꺼진 셈(같은 트랜잭션 안에서 실패) → 3 에 그대로 남고 데이터도 그대로
    let broken = format!("{} THIS IS NOT SQL;", crate::db::MIGRATIONS[3]);
    let steps: Vec<&str> = crate::db::MIGRATIONS[..3].iter().copied().chain([broken.as_str()]).collect();
    assert!(crate::db::run_migrations(&c, &steps).is_err());
    assert_eq!(c.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0)).unwrap(), 3);
    assert_eq!(c.query_row("SELECT count(*) FROM sqlite_master WHERE name IN ('sync_meta', 'sessions')", [], |r| r.get::<_, i64>(0)).unwrap(), 0);
    // 다시 켜면 이어서 된다
    crate::db::init_schema(&c).unwrap();
    assert_eq!(conversations::load(&c, "s1").unwrap()[0].content, "안녕");
    let up = push_all(&c, "A");
    assert_eq!(up.len(), 2, "이상한 시각의 기억도 지금 시각으로 올라간다");
    assert!(up.iter().all(|r| r.ts > 0));
    // 세션 옮기기는 여러 번 불려도 안전하다(중간에 꺼졌다 다시)
    let rows = vec![SessionRow { id: "s1".into(), title: "옛 대화".into(), created_at: 1, summary: Some("요약".into()), unread: false, last_at: 0 }];
    session_import(&c, &rows[..0]).unwrap();
    session_import(&c, &rows).unwrap();
    session_import(&c, &rows).unwrap();
    assert_eq!(session_list(&c).unwrap().into_iter().map(|r| SessionRow { last_at: 0, ..r }).collect::<Vec<_>>(), rows);
}

#[test]
fn a_reply_after_the_last_read_marks_the_session_and_stays_on_this_device() {
    let (a, b) = (db(), db());
    let unread = |c: &Connection| session_list(c).unwrap().into_iter().map(|s| (s.id, s.unread)).collect::<Vec<_>>();
    session_put(&a, "s", "s", 1).unwrap();
    conversations::save(&a, "s", "user", "질문", None, None).unwrap();
    assert_eq!(unread(&a), [("s".into(), false)], "내 말만으로는 새 답이 아니다");
    conversations::save(&a, "s", "assistant", "답", None, None).unwrap();
    assert_eq!(unread(&a), [("s".into(), true)]);
    // 다른 기기에서 온 세션도 열기 전엔 새 답
    apply_all(&b, "B", &push_all(&a, "A"));
    assert_eq!(unread(&b), [("s".into(), true)]);
    // 읽음은 이 기기에만: 올릴 거리가 생기지 않고, 받은 기록이 지우지도 않는다
    session_read(&a, "s", now_ms()).unwrap();
    assert_eq!(unread(&a), [("s".into(), false)]);
    assert_eq!(dirty(&a), 0);
    session_put(&b, "s", "새 제목", 1).unwrap();
    apply_all(&a, "A", &push_all(&b, "B"));
    assert_eq!(session_list(&a).unwrap()[0].title, "새 제목");
    assert_eq!(unread(&a), [("s".into(), false)]);
    // 더 이른 시각으로 되돌리지 않는다
    session_read(&a, "s", 0).unwrap();
    assert_eq!(unread(&a), [("s".into(), false)]);
}

#[test]
fn received_messages_are_trimmed_to_the_session_cap_newest_kept() {
    let (a, b) = (db(), db());
    session_put(&a, "s", "s", 1).unwrap();
    // A 는 저장할 때 자르니 직접 넣어 서버에 5003 개가 있는 셈으로
    for i in 0..5003 {
        a.execute("INSERT INTO conversation_messages (session_id, role, content) VALUES ('s', 'user', ?1)", [format!("m{i}")]).unwrap();
    }
    let recs = push_all(&a, "A");
    let mut got = Changes::default();
    for r in &recs {
        apply(&b, "B", &KEY, r, &mut got).unwrap();
    }
    for id in &got.sessions {
        conversations::trim(&b, id).unwrap();
    }
    let msgs = conversations::load(&b, "s").unwrap();
    assert_eq!(msgs.len(), 5000);
    assert_eq!((msgs[0].content.as_str(), msgs.last().unwrap().content.as_str()), ("m3", "m5002"));
}

#[test]
fn device_b_gets_what_device_a_wrote_without_echo() {
    let (a, b) = (db(), db());
    session_put(&a, "s1", "고양이 얘기", 1000).unwrap();
    conversations::save(&a, "s1", "user", "안녕", Some(r#"[{"name":"x.png"}]"#), None).unwrap();
    conversations::save(&a, "s1", "assistant", "냐옹", None, Some(r#"{"steps":[]}"#)).unwrap();
    memories::save(&a, "fact", "참치를 좋아한다").unwrap();
    todos::add(&a, "우유 사기", Some("2026-12-01")).unwrap();
    crate::db::events::add(&a, "병원", "2026-12-02 10:00", None).unwrap();
    settings::set(&a, "neko_name", "나비").unwrap();
    settings::set(&a, "neko_stage", "맥 화면에 묶인 값").unwrap();
    settings::set(&a, "neko_place", r#"{"place":"screen","back":"sidebar","at":1,"device":"A"}"#).unwrap();
    settings::set(&a, "neko_flights", r#"{"lines":[{"at":1,"label":"날기: 높은 데서 떨어지다 펴고 내려옴(낙하산)"}]}"#).unwrap();
    for i in 0..25 {
        conversations::save(&a, "s1", "user", &format!("m{i}"), None, None).unwrap();
    }

    let recs = push_all(&a, "A");
    assert!(recs.iter().all(|r| r.device == "A" && r.blob.is_some()));
    assert!(recs.iter().all(|r| !r.blob.as_deref().unwrap().contains("냐옹")));
    assert!(recs.iter().all(|r| !r.blob.as_deref().unwrap().contains("screen")), "자리도 암호문");
    assert!(!recs.iter().any(|r| r.id == "neko_stage"), "기기 전용 설정은 안 올린다");
    let first_msg = recs.iter().position(|r| r.coll == "msg").unwrap();
    assert!(recs[..first_msg].iter().any(|r| r.coll == "session"), "세션이 메시지보다 먼저");

    let ch = apply_all(&b, "B", &recs);
    assert!(ch.sessions.contains("s1"));
    assert_eq!(titles(&b), ["고양이 얘기"]);
    let msgs = conversations::load(&b, "s1").unwrap();
    assert_eq!(msgs.len(), 27);
    assert_eq!((msgs[0].content.as_str(), msgs[0].attachments.as_deref()), ("안녕", Some(r#"[{"name":"x.png"}]"#)));
    assert_eq!(msgs[1].meta.as_deref(), Some(r#"{"steps":[]}"#));
    assert_eq!(memories::list(&b).unwrap()[0].content, "참치를 좋아한다");
    assert_eq!(todos::list_open(&b).unwrap()[0].due_at.as_deref(), Some("2026-12-01"));
    assert_eq!(settings::get(&b, "neko_name").unwrap().as_deref(), Some("나비"));
    assert_eq!(settings::get(&b, "neko_stage").unwrap(), None);
    assert_eq!(settings::get(&b, "neko_place").unwrap().as_deref(), Some(r#"{"place":"screen","back":"sidebar","at":1,"device":"A"}"#), "자리는 맞춘다");
    assert_eq!(settings::get(&b, "neko_flights").unwrap().as_deref(), Some(r#"{"lines":[{"at":1,"label":"날기: 높은 데서 떨어지다 펴고 내려옴(낙하산)"}]}"#), "맥에서 난 기억은 맞춘다");
    assert_eq!(dirty(&b), 0, "받은 것을 다시 올리지 않는다");

    // 같은 걸 또 받아도 그대로
    apply_all(&b, "B", &recs);
    assert_eq!(conversations::load(&b, "s1").unwrap().len(), 27);

    // B 가 이어 말하면 A 에 간다
    conversations::save(&b, "s1", "user", "B 에서 한 말", None, None).unwrap();
    let back = push_all(&b, "B");
    assert_eq!(back.len(), 1);
    apply_all(&a, "A", &back);
    assert_eq!(conversations::load(&a, "s1").unwrap().last().unwrap().content, "B 에서 한 말");
}

#[test]
fn todo_edits_reopens_and_deletes_reach_the_other_device() {
    let (a, b) = (db(), db());
    let t = todos::add(&a, "우유", Some("2026-12-01")).unwrap();
    apply_all(&b, "B", &push_all(&a, "A"));
    let id_b = todos::list_open(&b).unwrap()[0].id;

    // 고친 내용·지운 마감
    todos::update(&a, t.id, Some("두유"), None, true).unwrap();
    apply_all(&b, "B", &push_all(&a, "A"));
    let got = &todos::list_open(&b).unwrap()[0];
    assert_eq!((got.content.as_str(), got.due_at.as_deref()), ("두유", None));

    // 완료 → 되돌리기: 같은 기록 하나라 옛 기기도 그대로 받는다(열림, 완료 시각 없음)
    todos::complete(&a, t.id).unwrap();
    todos::reopen(&a, t.id).unwrap();
    apply_all(&b, "B", &push_all(&a, "A"));
    assert_eq!(todos::list_open(&b).unwrap()[0].completed_at, None);

    // B 에서 지우면 지움 표시로 A 에서도 지워진다
    todos::delete(&b, &[id_b]).unwrap();
    let tomb = push_all(&b, "B");
    assert!(tomb.iter().all(|r| r.coll == "todo" && r.deleted == 1 && r.blob.is_none()));
    apply_all(&a, "A", &tomb);
    assert!(todos::list_open(&a).unwrap().is_empty());
    assert_eq!(dirty(&a), 0, "받은 지움을 다시 올리지 않는다");
}

#[test]
fn upgrading_to_the_ledger_pulls_again_from_the_start() {
    // 옛 버전은 가계부 기록을 못 받고 지나갔다 — 업데이트하면 한 번 처음부터 다시 받는다
    let c = Connection::open_in_memory().unwrap();
    crate::db::run_migrations(&c, &crate::db::MIGRATIONS[..24]).unwrap();
    set_state(&c, "since", "99").unwrap();
    crate::db::init_schema(&c).unwrap();
    assert_eq!(state(&c, "since").unwrap().as_deref(), Some("0"));
}

#[test]
fn ledger_tables_reach_the_other_device_sealed() {
    use crate::db::ledger;
    let (a, b) = (db(), db());
    let t = "2026-12-10";
    ledger::category_add(&a, "expense", "식비").unwrap();
    let item = ledger::Item { day: "2026-12-01".into(), kind: "expense".into(), amount: 9_000, title: "점심가게".into(), category: Some("식비".into()), memo: None };
    let id = ledger::add(&a, &[item], t, "chat", false).unwrap()[0].id.unwrap();
    ledger::recurring_add(&a, &ledger::RecIn {
        kind: "expense".into(), title: "월세".into(), amount: 500_000, varies: false, day_of_month: 25, category: None, from_month: None,
    }, t).unwrap();
    ledger::dismiss(&a, "category:add:모임").unwrap();
    settings::set(&a, ledger::BUDGET_KEY, "300000").unwrap();

    let recs = push_all(&a, "A");
    for coll in ["ledger_entry", "ledger_cat", "ledger_rec", "ledger_dismiss", "setting"] {
        assert!(recs.iter().any(|r| r.coll == coll), "{coll}");
    }
    // 서버에 가는 몸통은 암호문이다(푼 글에는 가게 이름이 있다)
    let entry = recs.iter().find(|r| r.coll == "ledger_entry").unwrap();
    assert!(!entry.blob.as_deref().unwrap().contains("점심"));
    assert!(String::from_utf8(unseal(&KEY, entry).unwrap()).unwrap().contains("점심가게"));
    apply_all(&b, "B", &recs);
    // 분류 id 가 기기마다 같아 B 에서도 그 분류로 묶이고, 고정 예정·예산도 같다
    let ma = ledger::month(&a, "2026-12", t).unwrap();
    let mb = ledger::month(&b, "2026-12", t).unwrap();
    assert_eq!((mb.variable, mb.fixed_all, mb.budget, mb.by_category.clone()), (ma.variable, ma.fixed_all, ma.budget, ma.by_category.clone()));
    assert_eq!(mb.by_category[0].name, "식비");
    assert_eq!(ledger::dismissed(&b).unwrap(), vec!["category:add:모임".to_string()]);
    assert_eq!(dirty(&b), 0, "받은 것을 다시 올리지 않는다");

    // 고치고 지우기도 간다
    let id_b = mb.entries.iter().find(|e| !e.planned).unwrap().id.unwrap();
    ledger::edit(&a, id, &ledger::Patch { amount: Some(8_000), ..Default::default() }, t).unwrap();
    apply_all(&b, "B", &push_all(&a, "A"));
    assert_eq!(ledger::entry(&b, id_b).unwrap().unwrap().amount, 8_000);
    ledger::delete(&b, &[id_b]).unwrap();
    apply_all(&a, "A", &push_all(&b, "B"));
    assert!(ledger::entry(&a, id).unwrap().is_none());
}

#[test]
fn ledger_assets_travel_sealed_with_no_day_or_kind_in_the_key() {
    // 마이그레이션 30: 가계부 자산 ledger_asset:<무작위 id> 를 접두로 맞춘다(docs/neko-ledger.md §13). 서버는 그대로
    use crate::db::ledger;
    let (a, b) = (db(), db());
    let t = "2026-12-10";
    ledger::asset_set(&a, "cash", 1_234_000, "2026-12-01", t, "2026-12-01 09:00:00").unwrap();
    ledger::asset_set(&a, "invest", 5_678_000, "2026-12-05", t, "2026-12-05 09:00:00").unwrap();
    let recs: Vec<_> = push_all(&a, "A").into_iter().filter(|r| r.coll == "setting").collect();
    assert_eq!(recs.len(), 2);
    for r in &recs {
        // 키(서버에 평문)에는 날짜·종류가 없고, 몸통은 암호문이다
        assert!(r.id.starts_with("ledger_asset:") && !r.id.contains("2026") && !r.id.contains("cash") && !r.id.contains("invest"), "{}", r.id);
        assert!(!r.blob.as_deref().unwrap().contains("1234000") && !r.blob.as_deref().unwrap().contains("2026-12"));
    }
    apply_all(&b, "B", &recs);
    assert_eq!(ledger::assets(&b, t).unwrap(), ledger::assets(&a, t).unwrap());
    assert_eq!(ledger::assets(&b, t).unwrap().unwrap().total, 1_234_000 + 5_678_000);
    // 같은 날을 고쳐 적으면 그 키 하나만 다시 간다
    ledger::asset_set(&a, "invest", 6_000_000, "2026-12-05", t, "2026-12-06 09:00:00").unwrap();
    let again = push_all(&a, "A");
    assert_eq!(again.len(), 1);
    apply_all(&b, "B", &again);
    assert_eq!(ledger::assets(&b, t).unwrap().unwrap().invest, Some(6_000_000));
    assert!(crate::db::is_synced_setting("ledger_asset:x") && !crate::db::is_synced_setting("ledger_assets"));
}

#[test]
fn upgrading_to_ledger_assets_pulls_again_from_the_start() {
    // 옛 버전은 모르는 설정 키(ledger_asset:)를 받으면 버렸다 — 업데이트하면 한 번 처음부터 다시 받는다
    let c = Connection::open_in_memory().unwrap();
    crate::db::run_migrations(&c, &crate::db::MIGRATIONS[..29]).unwrap();
    set_state(&c, "since", "99").unwrap();
    crate::db::init_schema(&c).unwrap();
    assert_eq!(state(&c, "since").unwrap().as_deref(), Some("0"));
}

#[test]
fn todo_groups_travel_sealed_and_an_old_device_edit_keeps_them() {
    // 마이그레이션 31: 할 일 묶음은 todo 기록의 칸(docs/neko-todo.md). 서버는 그대로, 몸통은 암호문
    let (a, b) = (db(), db());
    let t = todos::add(&a, "우유", None).unwrap();
    todos::set_group(&a, &[t.id], Some("장보기")).unwrap();
    let recs = push_all(&a, "A");
    assert!(recs.iter().all(|r| !r.blob.as_deref().unwrap().contains("장보기") && !r.id.contains("장보기")));
    apply_all(&b, "B", &recs);
    let id_b = todos::list_open(&b).unwrap()[0].id;
    assert_eq!(todos::list_open(&b).unwrap()[0].group_name.as_deref(), Some("장보기"));

    // 묶음만 바꿔도 간다, 빼면 빠진다
    todos::set_group(&a, &[t.id], Some("집")).unwrap();
    apply_all(&b, "B", &push_all(&a, "A"));
    assert_eq!(todos::list_open(&b).unwrap()[0].group_name.as_deref(), Some("집"));

    // 묶음 칸을 모르는 옛 기기가 고쳐 올린 기록(칸 없음)은 묶음을 지운 게 아니다 — 지금 값을 지킨다
    todos::complete(&b, id_b).unwrap();
    let mut old = push_all(&b, "B").pop().unwrap();
    old.blob = Some(seal(&KEY, &old, r#"{"content":"우유","status":"done","priority":null,"due_at":null,"created_at":"2026-12-01 00:00:00","completed_at":"2026-12-11 09:00:00","moved_to":null,"moved_at":null}"#.as_bytes()).unwrap());
    apply_all(&a, "A", &[old]);
    let got = &todos::list_done(&a).unwrap()[0];
    assert_eq!((got.status.as_str(), got.group_name.as_deref()), ("done", Some("집")));

    todos::set_group(&a, &[t.id], None).unwrap();
    apply_all(&b, "B", &push_all(&a, "A"));
    assert_eq!(todos::list_done(&b).unwrap()[0].group_name, None, "칸이 null 이면 뺀다");
}

#[test]
fn upgrading_to_todo_groups_pulls_again_from_the_start() {
    // 옛 버전은 모르는 칸(group_name)을 받으면 버렸다 — 업데이트하면 한 번 처음부터 다시 받는다
    let c = Connection::open_in_memory().unwrap();
    crate::db::run_migrations(&c, &crate::db::MIGRATIONS[..30]).unwrap();
    set_state(&c, "since", "99").unwrap();
    crate::db::init_schema(&c).unwrap();
    assert_eq!(state(&c, "since").unwrap().as_deref(), Some("0"));
    assert_eq!(todos::add(&c, "새 것", None).unwrap().group_name, None);
}

#[test]
fn reminder_groups_travel_sealed_and_match_by_the_shared_id() {
    // 마이그레이션 32: 미리 알림에 붙인 묶음은 rem_group:<무작위 id> 로 맞춘다(docs/neko-todo.md §5). 서버는 그대로.
    // 기기마다 다른 이 기기 id 가 아니라 기기 사이에 같은 ext 로 적어, 맥에서 붙인 것을 폰이 같은 미리 알림에서 본다
    let (mac, phone) = (db(), db());
    todos::set_rem_group(&mac, &["EXT-1".into(), "EXT-2".into()], Some("장보기")).unwrap();
    let recs: Vec<_> = push_all(&mac, "A").into_iter().filter(|r| r.coll == "setting").collect();
    assert_eq!(recs.len(), 2);
    for r in &recs {
        assert!(r.id.starts_with("rem_group:") && !r.id.contains("EXT") && !r.id.contains("장보기"), "{}", r.id);
        assert!(!r.blob.as_deref().unwrap().contains("EXT") && !r.blob.as_deref().unwrap().contains("장보기"));
    }
    apply_all(&phone, "B", &recs);
    assert_eq!(todos::rem_groups(&phone).unwrap(), todos::rem_groups(&mac).unwrap());
    assert_eq!(todos::rem_groups(&phone).unwrap()["EXT-1"], "장보기");

    // 폰이 바꾸면 그 기록 하나만 맥으로 간다, 빼면 지움이 간다
    todos::set_rem_group(&phone, &["EXT-1".into()], Some("집")).unwrap();
    let again = push_all(&phone, "B");
    assert_eq!(again.len(), 1);
    apply_all(&mac, "A", &again);
    assert_eq!(todos::rem_groups(&mac).unwrap()["EXT-1"], "집");
    todos::set_rem_group(&mac, &["EXT-2".into()], None).unwrap();
    apply_all(&phone, "B", &push_all(&mac, "A"));
    assert!(!todos::rem_groups(&phone).unwrap().contains_key("EXT-2"));
    assert!(crate::db::is_synced_setting("rem_group:x") && !crate::db::is_synced_setting("rem_groups"));
}

#[test]
fn upgrading_to_reminder_groups_pulls_again_from_the_start() {
    // 옛 버전은 모르는 설정 키(rem_group:)를 받으면 버렸다 — 업데이트하면 한 번 처음부터 다시 받는다
    let c = Connection::open_in_memory().unwrap();
    crate::db::run_migrations(&c, &crate::db::MIGRATIONS[..31]).unwrap();
    set_state(&c, "since", "99").unwrap();
    crate::db::init_schema(&c).unwrap();
    assert_eq!(state(&c, "since").unwrap().as_deref(), Some("0"));
}

#[test]
fn later_write_wins_and_earlier_one_is_ignored() {
    let (a, b) = (db(), db());
    let t = todos::add(&a, "청소", None).unwrap();
    let recs = push_all(&a, "A");
    apply_all(&b, "B", &recs);

    // A 가 완료, B 는 그보다 나중에(ts 가 큰) 다른 것을 바꾼 셈 — 겨루기는 기록 단위
    todos::complete(&a, t.id).unwrap();
    let done = push_all(&a, "A");
    let mut older = done[0].clone();
    older.ts -= 10_000;
    older.blob = Some(seal(&KEY, &older, r#"{"content":"옛 값","status":"open"}"#.as_bytes()).unwrap());
    apply_all(&b, "B", &done);
    apply_all(&b, "B", &[older]);
    assert_eq!(todos::list_done(&b).unwrap()[0].content, "청소", "옛 쓰기는 진다");
}

#[test]
fn a_joining_device_takes_the_groups_settings_instead_of_overwriting_them() {
    let (a, b) = (db(), db());
    // 쓰던 기기 A 가 한참 전에 꾸민 외형
    settings::set(&a, "neko_appearance", "꾸민 외형").unwrap();
    a.execute("UPDATE sync_meta SET ts = 1000 WHERE coll = 'setting'", []).unwrap();
    // 방금 켠 기기 B 는 기본 외형을 더 나중에 적었다. 메모는 B 것도 올라가야 한다
    settings::set(&b, "neko_appearance", "기본 외형").unwrap();
    memories::save(&b, "fact", "B 가 아는 것").unwrap();
    // B 가 짝 문자열로 끼어든다: 전부 올릴 것으로 찍되 설정은 양보
    b.execute("UPDATE sync_meta SET dirty = 1", []).unwrap();
    yield_settings(&b).unwrap();
    let from_b = push_all(&b, "B");
    assert!(from_b.iter().all(|r| r.coll != "setting"), "끼어든 기기의 설정은 올라가지 않는다");
    assert!(from_b.iter().any(|r| r.coll == "memory"));
    apply_all(&b, "B", &push_all(&a, "A"));
    assert_eq!(settings::get(&b, "neko_appearance").unwrap().as_deref(), Some("꾸민 외형"));
    // 그 뒤 B 에서 바꾸면 다시 올라간다
    settings::set(&b, "neko_appearance", "폰에서 바꾼 외형").unwrap();
    assert!(push_all(&b, "B").iter().any(|r| r.coll == "setting"));
}

#[test]
fn records_sealed_with_another_key_are_skipped_and_counted() {
    let (a, b) = (db(), db());
    todos::add(&a, "다른 열쇠로 올린 것", None).unwrap();
    let recs = push_all(&a, "A");
    // B 는 다른 암호 키를 들고 있다(dev 빌드가 키체인의 열쇠를 덮은 뒤 연결된 기기처럼)
    let srv = Server { url: String::new(), token: String::new(), device: "B".into(), key: [7u8; 32] };
    let resp = SyncResp { records: recs.clone(), seq: 9, more: false, rejected: Vec::new(), reset: false, walk: None, pet: None };
    settle(&b, &srv, &[], &resp, &mut Changes::default()).unwrap();
    assert!(todos::list_open(&b).unwrap().is_empty(), "못 푼 기록은 적용되지 않는다");
    assert_eq!(state_i64(&b, "skipped").unwrap(), recs.len() as i64, "건너뛴 수를 남긴다(설정이 알린다)");
    // 처음부터 다시 받아 다 풀리면 0 으로 돌아온다
    set_state(&b, "since", "0").unwrap();
    let ok = Server { key: KEY, ..srv };
    settle(&b, &ok, &[], &resp, &mut Changes::default()).unwrap();
    assert_eq!(state_i64(&b, "skipped").unwrap(), 0);
    assert_eq!(todos::list_open(&b).unwrap().len(), 1);
}

#[test]
fn the_shared_walk_from_the_server_is_kept_and_reported_once() {
    let c = db();
    let srv = Server { url: String::new(), token: String::new(), device: "B".into(), key: KEY };
    let walk = SharedWalk { start: 1000, end: 2000, device: "A".into() };
    let with = |w: Option<SharedWalk>| SyncResp { records: Vec::new(), seq: 1, more: false, rejected: Vec::new(), reset: false, walk: w, pet: None };
    let mut ch = Changes::default();
    settle(&c, &srv, &[], &with(Some(walk.clone())), &mut ch).unwrap();
    assert!(ch.colls.contains("walk"), "다른 기기의 산책을 화면에 알린다");
    assert_eq!(stored_walk(&c).unwrap(), Some(walk.clone()));
    // 같은 산책이면 다시 알리지 않고, 옛 서버(walk 없음)면 적어 둔 것을 지우지 않는다
    let mut again = Changes::default();
    settle(&c, &srv, &[], &with(Some(walk.clone())), &mut again).unwrap();
    settle(&c, &srv, &[], &with(None), &mut again).unwrap();
    assert!(again.colls.is_empty());
    assert_eq!(stored_walk(&c).unwrap(), Some(walk));
}

#[test]
fn same_memory_from_two_devices_is_merged_into_the_smaller_id() {
    let (a, b) = (db(), db());
    memories::save(&a, "fact", "생일은 3월 2일").unwrap();
    memories::save(&b, "fact", "생일은 3월 2일").unwrap();
    let (ra, rb) = (push_all(&a, "A"), push_all(&b, "B"));
    let (ua, ub) = (ra[0].id.clone(), rb[0].id.clone());
    apply_all(&b, "B", &ra);
    apply_all(&a, "A", &rb);
    // 둘 다 하나만 갖고, 큰 번호의 지움 표시를 올린다
    for (c, me) in [(&a, "A"), (&b, "B")] {
        assert_eq!(memories::list(c).unwrap().len(), 1);
        let up = push_all(c, me);
        assert!(up.iter().all(|r| r.deleted == 1 && r.id == ua.clone().max(ub.clone())), "{up:?}");
    }
    let keep: String = a.query_row("SELECT uid FROM sync_meta WHERE coll = 'memory' AND deleted = 0", [], |r| r.get(0)).unwrap();
    assert_eq!(keep, ua.min(ub));
}

#[test]
fn deleted_session_and_cut_reach_the_other_device() {
    let (a, b) = (db(), db());
    for s in ["keep", "gone"] {
        session_put(&a, s, s, 1).unwrap();
        conversations::save(&a, s, "user", "옛 말", None, None).unwrap();
    }
    apply_all(&b, "B", &push_all(&a, "A"));

    session_delete(&a, "gone").unwrap();
    session_compact(&a, "keep", "요약: 옛 말을 했다").unwrap();
    let recs = push_all(&a, "A");
    let tomb = recs.iter().find(|r| r.id == "gone").unwrap();
    assert_eq!((tomb.deleted, tomb.cut, tomb.blob.is_none()), (1, None, true));
    assert!(recs.iter().find(|r| r.id == "keep").unwrap().cut.is_some());

    let ch = apply_all(&b, "B", &recs);
    assert!(ch.sessions.contains("gone") && ch.sessions.contains("keep"));
    assert_eq!(titles(&b), ["keep"]);
    assert!(conversations::load(&b, "gone").unwrap().is_empty());
    assert!(conversations::load(&b, "keep").unwrap().is_empty(), "cut 안쪽 메시지는 지운다");
    assert_eq!(session_list(&b).unwrap()[0].summary.as_deref(), Some("요약: 옛 말을 했다"));

    // 사용자가 지운 세션은 더 새 쓰기가 와도 안 살아난다
    let mut revive = recs.iter().find(|r| r.id == "keep").unwrap().clone();
    revive.id = "gone".into();
    revive.ts += 1_000_000;
    revive.cut = None;
    revive.blob = Some(seal(&KEY, &revive, r#"{"title":"좀비","created_at":1,"summary":null}"#.as_bytes()).unwrap());
    apply_all(&b, "B", &[revive]);
    assert_eq!(titles(&b), ["keep"]);
}

#[test]
fn prune_tombstone_revives_a_session_with_unsent_messages() {
    let (a, b) = (db(), db());
    session_put(&a, "s", "s", 1).unwrap();
    apply_all(&b, "B", &push_all(&a, "A"));
    // B 에서 아직 못 올린 새 메시지
    conversations::save(&b, "s", "user", "오프라인에서 한 말", None, None).unwrap();
    // A 가 자동 삭제
    mark_pruned(&a, &["s".to_string()], 30).unwrap();
    let tomb = push_all(&a, "A");
    assert_eq!((tomb[0].deleted, tomb[0].cut.is_some()), (1, true));
    apply_all(&b, "B", &tomb);
    assert_eq!(titles(&b), ["s"], "되살린다");
    let up = push_all(&b, "B");
    let s = up.iter().find(|r| r.coll == "session").unwrap();
    assert!(s.deleted == 0 && s.ts > tomb[0].ts, "더 새 쓰기로 되살려 올린다");
    // 못 올린 메시지가 없으면 지운다
    let (c, d) = (db(), db());
    session_put(&c, "t", "t", 1).unwrap();
    apply_all(&d, "D", &push_all(&c, "C"));
    mark_pruned(&c, &["t".to_string()], 30).unwrap();
    apply_all(&d, "D", &push_all(&c, "C"));
    assert!(titles(&d).is_empty());
}

#[test]
fn gifts_sync_one_by_one_and_keep_device_only_fields() {
    let (a, b) = (db(), db());
    let gifts = |c: &Connection| -> Vec<Value> { load_gifts(c).unwrap() };
    settings::set(&a, GIFTS, r#"[{"id":"g1","title":"솔방울","placed":{"at":"screen","surface":"floor","u":0.3,"screen":"A-MON"},"lastPlayed":5},{"id":"g2","title":"조약돌"}]"#).unwrap();
    settings::set(&b, GIFTS, r#"[{"id":"g9","title":"B 의 것"}]"#).unwrap();
    let recs = push_all(&a, "A");
    assert_eq!(recs.len(), 2);
    let plain = String::from_utf8(unseal(&KEY, &recs[0]).unwrap()).unwrap();
    assert!(!plain.contains("A-MON") && !plain.contains("lastPlayed"), "{plain}");
    assert!(push_all(&a, "A").is_empty(), "안 바뀌면 다시 안 올린다");

    apply_all(&b, "B", &recs);
    let got = gifts(&b);
    assert_eq!(got.len(), 3, "B 의 선물은 남는다");
    // B 가 자기 모니터에 옮기고 갖고 논다 → 모니터·lastPlayed 만 바뀐 건 안 올린다
    let mut moved = got.clone();
    moved[1]["placed"]["screen"] = "B-MON".into();
    moved[1]["lastPlayed"] = 99.into();
    settings::set(&b, GIFTS, &Value::Array(moved).to_string()).unwrap();
    let up = push_all(&b, "B");
    assert_eq!(up.iter().map(|r| r.id.as_str()).collect::<Vec<_>>(), ["g9"], "B 의 것만 처음 올라간다");

    // A 가 g1 을 옮기면 B 에는 자리가 바뀌어도 B 의 모니터·lastPlayed 는 남는다
    let mut a_list = gifts(&a);
    a_list[0]["placed"]["u"] = 0.8.into();
    a_list.remove(1); // g2 를 버린다
    settings::set(&a, GIFTS, &Value::Array(a_list).to_string()).unwrap();
    let recs = push_all(&a, "A");
    assert_eq!(recs.iter().filter(|r| r.deleted == 1).count(), 1);
    apply_all(&b, "B", &recs);
    let got = gifts(&b);
    let g1 = got.iter().find(|g| g["id"] == "g1").unwrap();
    assert_eq!((g1["placed"]["u"].as_f64(), g1["placed"]["screen"].as_str(), g1["lastPlayed"].as_i64()), (Some(0.8), Some("B-MON"), Some(99)));
    assert!(!got.iter().any(|g| g["id"] == "g2"));
    assert!(push_all(&b, "B").is_empty(), "받은 선물은 다시 안 올린다");
}

#[test]
fn settings_outside_the_synced_list_are_ignored_when_received() {
    let (a, b) = (db(), db());
    settings::set(&b, "fs_write_roots", "/Users/me/safe").unwrap();
    let mk = |id: &str, ts: i64, deleted: i64, value: &str| {
        let mut r = Record { coll: "setting".into(), id: id.into(), parent: None, ts, device: "X".into(), deleted, cut: None, blob: None };
        if deleted == 0 {
            r.blob = Some(seal(&KEY, &r, serde_json::json!({ "value": value }).to_string().as_bytes()).unwrap());
        }
        r
    };
    apply_all(&b, "B", &[mk("fs_write_roots", now_ms(), 0, "/"), mk("anthropic_api_key", now_ms(), 0, "sk-x")]);
    assert_eq!(settings::get(&b, "fs_write_roots").unwrap().as_deref(), Some("/Users/me/safe"));
    assert_eq!(settings::get(&b, "anthropic_api_key").unwrap(), None);
    apply_all(&b, "B", &[mk("fs_write_roots", now_ms() + 1, 1, "")]);
    assert_eq!(settings::get(&b, "fs_write_roots").unwrap().as_deref(), Some("/Users/me/safe"), "지움도 버린다");
    // 맞추는 키는 받는다
    apply_all(&b, "B", &[mk("neko_name", now_ms(), 0, "나비")]);
    assert_eq!(settings::get(&b, "neko_name").unwrap().as_deref(), Some("나비"));
    // 올리는 쪽도 목록 밖 키는 안 올린다
    settings::set(&a, "fs_write_roots", "/").unwrap();
    assert!(push_all(&a, "A").is_empty());
}

#[test]
fn records_with_things_this_version_does_not_know_wait_and_apply_after_an_update() {
    let b = db();
    let mk = |coll: &str, id: &str, plain: &str| {
        let mut r = Record { coll: coll.into(), id: id.into(), parent: None, ts: 10, device: "A".into(), deleted: 0, cut: None, blob: None };
        r.blob = Some(seal(&KEY, &r, plain.as_bytes()).unwrap());
        r
    };
    // 더 새 버전이 칸(color)을 더한 할 일: 아는 칸은 바로 적고 기록은 따로 둔다. 모르는 기록 종류도 따로 둔다
    let todo = mk("todo", "t1", r#"{"content":"우유","status":"open","priority":null,"due_at":null,"created_at":"2026-12-01 00:00:00","completed_at":null,"moved_to":null,"moved_at":null,"group_name":"장보기","color":"red"}"#);
    apply_all(&b, "B", &[todo, mk("sticker", "x", r#"{"a":1}"#)]);
    assert_eq!(todos::list_open(&b).unwrap()[0].content, "우유");
    let waiting = |c: &Connection| -> Vec<String> { c.prepare("SELECT coll FROM sync_later ORDER BY coll").unwrap().query_map([], |r| r.get(0)).unwrap().map(|r| r.unwrap()).collect() };
    assert_eq!(waiting(&b), ["sticker", "todo"]);

    // 받을 때 group_name 을 몰랐던 것처럼(칸이 비고, 받은 그대로 dirty 0), 설정 키도 그때 몰라 따로 뒀던 것처럼
    let forget = |c: &Connection| {
        c.execute("UPDATE todos SET group_name = NULL", []).unwrap();
        c.execute("UPDATE sync_meta SET dirty = 0, ts = 10, device = 'A' WHERE coll = 'todo'", []).unwrap();
    };
    forget(&b);
    later(&b, &mk("setting", "neko_name", r#"{"value":"나비"}"#)).unwrap();
    // 업데이트 뒤 첫 동기화: 칸은 다시 적고(아직 모르는 color 때문에 계속 둔다), 이제 아는 키는 적용하고, 모르는 종류는 그대로
    let mut ch = Changes::default();
    replay_later(&b, "B", &KEY, &mut ch).unwrap();
    assert_eq!(todos::list_open(&b).unwrap()[0].group_name.as_deref(), Some("장보기"));
    assert_eq!(settings::get(&b, "neko_name").unwrap().as_deref(), Some("나비"));
    assert_eq!(waiting(&b), ["sticker", "todo"]);
    assert_eq!(dirty(&b), 0, "받은 것을 다시 적었을 뿐 — 올리지 않는다");
    assert!(ch.colls.contains("todo") && ch.colls.contains("setting"));

    // 스키마 번호가 그대로면 다시 보지 않는다
    forget(&b);
    replay_later(&b, "B", &KEY, &mut Changes::default()).unwrap();
    assert_eq!(todos::list_open(&b).unwrap()[0].group_name, None);
    // 그 뒤 이 기기에서 고쳤으면 따로 둔 옛 기록은 버린다(고친 것이 이긴다)
    b.execute("UPDATE todos SET content = '두유'", []).unwrap();
    b.execute_batch("PRAGMA user_version = 999").unwrap();
    replay_later(&b, "B", &KEY, &mut Changes::default()).unwrap();
    assert_eq!(todos::list_open(&b).unwrap()[0].content, "두유");
    assert_eq!(waiting(&b), ["sticker"]);
}

#[test]
fn a_message_whose_body_names_another_session_is_refused() {
    let b = db();
    let mut r = Record { coll: "msg".into(), id: "m".into(), parent: Some("s1".into()), ts: 1, device: "X".into(), deleted: 0, cut: None, blob: None };
    r.blob = Some(seal(&KEY, &r, br#"{"session_id":"s2","role":"user","content":"x"}"#).unwrap());
    assert!(apply(&b, "B", &KEY, &r, &mut Changes::default()).is_err());
    assert!(conversations::load(&b, "s2").unwrap().is_empty());
}

#[test]
fn a_gift_received_just_before_the_screen_saves_is_kept() {
    let (a, b) = (db(), db());
    settings::set(&a, GIFTS, r#"[{"id":"g1","title":"솔방울"},{"id":"g2","title":"조약돌"}]"#).unwrap();
    apply_all(&b, "B", &push_all(&a, "A"));
    // A 에서 새 선물 g3 이 온다. B 의 화면은 아직 g1·g2 만 알고, 그 낡은 상태에서 놀고·옮기고·새 선물을 넣고·지운다
    settings::set(&a, GIFTS, r#"[{"id":"g1","title":"솔방울"},{"id":"g2","title":"조약돌"},{"id":"g3","title":"도토리"}]"#).unwrap();
    apply_all(&b, "B", &push_all(&a, "A"));
    gift_patch(&b, "g1", &serde_json::json!({ "lastPlayed": 7, "placed": { "at": "dock", "surface": "floor", "u": 0.5 } })).unwrap();
    gift_add(&b, &serde_json::json!({ "id": "g4", "title": "B 가 주운 것" })).unwrap();
    gift_remove(&b, &["g2".to_string()]).unwrap();
    let ids: Vec<String> = load_gifts(&b).unwrap().iter().map(|g| g["id"].as_str().unwrap().to_owned()).collect();
    assert_eq!(ids, ["g1", "g3", "g4"], "받은 g3 이 남는다");
    let up = push_all(&b, "B");
    let tombs: Vec<&str> = up.iter().filter(|r| r.deleted == 1).map(|r| r.id.as_str()).collect();
    assert_eq!(tombs, ["g2"], "화면에서 뺀 것만 지움으로 올라간다");
    assert!(!up.iter().any(|r| r.id == "g3"), "받은 선물은 다시 안 올린다");
    // 다른 기기에서 지운 선물을 낡은 화면이 갖고 놀아도 되살아나지 않는다
    assert!(!gift_patch(&b, "g2", &serde_json::json!({ "lastPlayed": 9 })).unwrap());
    // null 은 칸을 뺀다(선물함으로 치우기)
    gift_patch(&b, "g1", &serde_json::json!({ "placed": null })).unwrap();
    assert!(load_gifts(&b).unwrap()[0].get("placed").is_none());
}

#[test]
fn a_gift_angle_alone_syncs_and_an_old_device_move_drops_it() {
    let (a, b) = (db(), db());
    settings::set(&a, GIFTS, r#"[{"id":"g1","title":"솔방울","placed":{"at":"dock","surface":"floor","u":0.3}}]"#).unwrap();
    apply_all(&b, "B", &push_all(&a, "A"));
    // A(맥)에서 던져 굴러가다 선 각도(placed.rot)만 바뀌어도 올라가 B(폰)도 같은 각도
    gift_patch(&a, "g1", &serde_json::json!({ "placed": { "at": "dock", "surface": "floor", "u": 0.3, "rot": 1.25 } })).unwrap();
    let up = push_all(&a, "A");
    assert_eq!(up.len(), 1);
    apply_all(&b, "B", &up);
    assert_eq!(load_gifts(&b).unwrap()[0]["placed"]["rot"].as_f64(), Some(1.25));
    assert!(push_all(&b, "B").is_empty(), "받은 각도는 다시 안 올린다");
    // 각도를 모르는 옛 버전이 집어 옮기면 자리를 통째로 새로 쓴다(rot 없음 = 똑바로) — 그것도 올라가 A 도 똑바로
    gift_patch(&b, "g1", &serde_json::json!({ "placed": { "at": "dock", "surface": "floor", "u": 0.6 } })).unwrap();
    apply_all(&a, "A", &push_all(&b, "B"));
    let p = &load_gifts(&a).unwrap()[0]["placed"];
    assert_eq!((p["u"].as_f64(), p.get("rot")), (Some(0.6), None));
}

#[test]
fn a_gift_shape_motion_survives_sync_and_an_old_device_patch() {
    let (a, b) = (db(), db());
    // 움직이는 도형(mv·ax·ay)은 모양 안에 있다 — 통째로 건너가고, 이 칸을 모르는 옛 버전이 옮기고 놀아도(자리·놀이 칸만 바꾼다) 지워지지 않는다
    settings::set(&a, GIFTS, r#"[{"id":"g1","title":"x","shape":{"v":1,"parts":[{"t":"circle","x":0,"y":-8,"r":4,"c":"red","mv":"spin","ax":0,"ay":-8}]}}]"#).unwrap();
    apply_all(&b, "B", &push_all(&a, "A"));
    gift_patch(&b, "g1", &serde_json::json!({ "lastPlayed": 7, "placed": { "at": "dock", "surface": "floor", "u": 0.5 } })).unwrap();
    apply_all(&a, "A", &push_all(&b, "B"));
    for c in [&a, &b] {
        let p = &load_gifts(c).unwrap()[0]["shape"]["parts"][0];
        assert_eq!((p["mv"].as_str(), p["ay"].as_f64()), (Some("spin"), Some(-8.0)));
    }
}

#[test]
fn big_messages_drop_image_bodies() {
    let c = db();
    let big = format!("data:image/png;base64,{}", "A".repeat(800_000));
    let att = serde_json::json!([{ "name": "cat.png", "type": "image/png", "size": 1, "dataUrl": big }]).to_string();
    conversations::save(&c, "s", "user", "그림", Some(&att), None).unwrap();
    let r = &push_all(&c, "A")[0];
    let plain: Value = serde_json::from_slice(&unseal(&KEY, r).unwrap()).unwrap();
    let a: Value = serde_json::from_str(plain["attachments"].as_str().unwrap()).unwrap();
    assert_eq!((a[0]["name"].as_str(), a[0]["dataUrl"].as_str()), (Some("cat.png"), Some("")));
    assert_eq!(r.parent.as_deref(), Some("s"));
}

#[test]
fn big_messages_keep_the_small_pictures() {
    // 큰 그림(생성 그림 PNG)과 작은 그림(SVG·줄인 사진)이 같이 있으면 큰 것만 비운다 — 작은 것은 다른 기기에서도 보인다
    let c = db();
    let big = format!("data:image/png;base64,{}", "A".repeat(900_000));
    let svg = format!("data:image/svg+xml;base64,{}", "B".repeat(4_000));
    let photo = format!("data:image/jpeg;base64,{}", "C".repeat(120_000));
    let meta = serde_json::json!({ "images": [big, svg] }).to_string();
    let att = serde_json::json!([{ "name": "p.jpg", "dataUrl": photo }]).to_string();
    conversations::save(&c, "s", "assistant", "그림", Some(&att), Some(&meta)).unwrap();
    let plain: Value = serde_json::from_slice(&unseal(&KEY, &push_all(&c, "A")[0]).unwrap()).unwrap();
    let m: Value = serde_json::from_str(plain["meta"].as_str().unwrap()).unwrap();
    let a: Value = serde_json::from_str(plain["attachments"].as_str().unwrap()).unwrap();
    assert_eq!(m["images"][0], "");
    assert_eq!(m["images"][1], svg);
    assert_eq!(a[0]["dataUrl"], photo);
}

// ── 실제 서버(wrangler dev) ──────────────────────────────────────────────────

#[derive(Deserialize)]
struct Reg {
    device_id: String,
    token: String,
}

fn live_url() -> String {
    std::env::var("NEKO_SYNC_URL").unwrap_or_else(|_| "http://127.0.0.1:8787".into())
}

async fn device(body: Value) -> Server {
    let r: Reg = call(reqwest::Method::POST, &live_url(), "/v1/devices", None, &body).await.unwrap();
    Server { url: live_url(), token: r.token, device: r.device_id, key: KEY }
}

/// 기기 A·B(메모리 DB 둘)가 wrangler dev 에 대고 맞춘다: 올리고 받기, 겨루기, 세션 지움, cut,
/// 자동 삭제 거절과 되찾기, 오프라인 양쪽 쓰기.
#[test]
#[ignore]
fn live() {
    tauri::async_runtime::block_on(async {
        let setup = std::env::var("SETUP_TOKEN").unwrap_or_else(|_| "dev-setup-token".into());
        let sa = device(serde_json::json!({ "name": "A", "setup_token": setup })).await;
        #[derive(Deserialize)]
        struct Code { code: String }
        let code: Code = call(reqwest::Method::POST, &sa.url, "/v1/pair", Some(&sa.token), &serde_json::json!({})).await.unwrap();
        let sb = device(serde_json::json!({ "name": "B", "pair_code": code.code })).await;
        let (a, b) = (Mutex::new(db()), Mutex::new(db()));
        // 서버에 이전 시험의 기록이 남아 있어도 이번 것만 본다(세션 id 를 새로)
        let run = format!("{:x}", now_ms());
        let s1 = format!("live-{run}");
        let s2 = format!("live2-{run}");

        // A 가 말한다 → B 에 보인다
        {
            let c = a.lock().unwrap();
            session_put(&c, &s1, "같이 쓰는 대화", now_ms()).unwrap();
            conversations::save(&c, &s1, "user", "A 에서 한 말", None, None).unwrap();
            memories::save(&c, "fact", &format!("기억 {run}")).unwrap();
            settings::set(&c, GIFTS, &format!(r#"[{{"id":"g-{run}","title":"솔방울"}}]"#)).unwrap();
        }
        round(&a, &sa, now_ms()).await.unwrap();
        let ch = round(&b, &sb, 0).await.unwrap();
        assert!(ch.sessions.contains(&s1));
        {
            let c = b.lock().unwrap();
            assert_eq!(conversations::load(&c, &s1).unwrap()[0].content, "A 에서 한 말");
            assert!(memories::list(&c).unwrap().iter().any(|m| m.content == format!("기억 {run}")));
            assert!(load_gifts(&c).unwrap().iter().any(|g| g["id"] == format!("g-{run}")));
            // B 가 이어 말한다
            conversations::save(&c, &s1, "assistant", "B 에서 한 답", None, None).unwrap();
        }
        round(&b, &sb, 0).await.unwrap();
        round(&a, &sa, 0).await.unwrap();
        assert_eq!(conversations::load(&a.lock().unwrap(), &s1).unwrap().len(), 2);

        // 오프라인 양쪽 쓰기: 둘 다 남는다. 같은 할 일을 둘이 고치면 나중 것이 이긴다
        {
            let c = a.lock().unwrap();
            conversations::save(&c, &s1, "user", "A 오프라인", None, None).unwrap();
            todos::add(&c, &format!("할 일 {run}"), None).unwrap();
        }
        round(&a, &sa, 0).await.unwrap();
        round(&b, &sb, 0).await.unwrap();
        {
            let c = b.lock().unwrap();
            conversations::save(&c, &s1, "user", "B 오프라인", None, None).unwrap();
            let t = todos::list_open(&c).unwrap().into_iter().find(|t| t.content.ends_with(&run)).unwrap();
            todos::complete(&c, t.id).unwrap(); // B 가 나중
        }
        round(&b, &sb, 0).await.unwrap();
        round(&a, &sa, 0).await.unwrap();
        for c in [&a, &b] {
            let c = c.lock().unwrap();
            let msgs: Vec<String> = conversations::load(&c, &s1).unwrap().into_iter().map(|m| m.content).collect();
            assert!(msgs.contains(&"A 오프라인".to_string()) && msgs.contains(&"B 오프라인".to_string()), "{msgs:?}");
            assert!(todos::list_done(&c).unwrap().iter().any(|t| t.content.ends_with(&run)));
        }

        // 수동 요약(cut)과 세션 지움이 넘어간다
        {
            let c = a.lock().unwrap();
            session_compact(&c, &s1, "요약").unwrap();
            session_put(&c, &s2, "지울 대화", now_ms()).unwrap();
        }
        round(&a, &sa, 0).await.unwrap();
        round(&b, &sb, 0).await.unwrap();
        session_delete(&a.lock().unwrap(), &s2).unwrap();
        round(&a, &sa, 0).await.unwrap();
        round(&b, &sb, 0).await.unwrap();
        {
            let c = b.lock().unwrap();
            assert!(conversations::load(&c, &s1).unwrap().is_empty());
            let list = session_list(&c).unwrap();
            assert_eq!(list.iter().find(|s| s.id == s1).unwrap().summary.as_deref(), Some("요약"));
            assert!(!list.iter().any(|s| s.id == s2));
        }

        // 자동 삭제 거절: A 는 모르고 지우는데 B 가 그사이 서버에 새 말을 올렸다
        let s3 = format!("live3-{run}");
        {
            let c = a.lock().unwrap();
            session_put(&c, &s3, "오래된 대화", now_ms()).unwrap();
            conversations::save(&c, &s3, "user", "옛 말", None, None).unwrap();
        }
        round(&a, &sa, 0).await.unwrap();
        round(&b, &sb, 0).await.unwrap();
        conversations::save(&b.lock().unwrap(), &s3, "user", "B 가 어제 한 말", None, None).unwrap();
        round(&b, &sb, 0).await.unwrap();
        {
            // A 는 B 의 말을 아직 안 받았다. 기준을 미래로 잡아 A 눈엔 다 오래됐다
            let c = a.lock().unwrap();
            c.execute("DELETE FROM conversation_messages WHERE session_id = ?1", [&s3]).unwrap();
            c.execute("DELETE FROM sessions WHERE id = ?1", [&s3]).unwrap();
            c.execute("UPDATE sync_meta SET cut = ?2 WHERE coll = 'session' AND uid = ?1", params![s3, now_ms() - 60_000]).unwrap();
        }
        round(&a, &sa, 0).await.unwrap();
        {
            let c = a.lock().unwrap();
            assert!(session_list(&c).unwrap().iter().any(|s| s.id == s3), "거절되면 세션을 되찾는다");
            let msgs: Vec<String> = conversations::load(&c, &s3).unwrap().into_iter().map(|m| m.content).collect();
            assert!(msgs.contains(&"B 가 어제 한 말".to_string()), "{msgs:?}");
        }
        assert_eq!(dirty(&a.lock().unwrap()), 0);
        assert_eq!(dirty(&b.lock().unwrap()), 0);
        // 열쇠 바꾸기: 그 전에 만든 짝 코드(옛 열쇠가 든 짝 문자열)로는 뒤에 못 들어온다. 다른 기기는 끊긴다
        let old: Code = call(reqwest::Method::POST, &sa.url, "/v1/pair", Some(&sa.token), &serde_json::json!({})).await.unwrap();
        super::run::rekey_server(&sa).await.unwrap();
        let late: AppResult<Value> = call(reqwest::Method::POST, &sa.url, "/v1/devices", None, &serde_json::json!({ "name": "옛 짝", "pair_code": old.code })).await;
        assert!(late.is_err(), "rekey 전 짝 코드는 거절");
        assert!(round(&b, &sb, 0).await.is_err(), "B 는 끊겼다");
        // 본문 없는 GET(기기 목록) — Workers 는 본문 있는 GET 을 거절한다
        let list: Value = call(reqwest::Method::GET, &sa.url, "/v1/devices", Some(&sa.token), &Value::Null).await.unwrap();
        assert!(list["devices"].as_array().unwrap().iter().any(|d| d["id"] == sb.device.as_str()));
        println!("live sync ok (A {}, B {})", sa.device, sb.device);
    });
}

#[test]
fn sessions_list_by_last_message_the_same_on_every_device() {
    let (a, b) = (db(), db());
    let msg = |s: &str, role: &str, at: &str| {
        a.execute("INSERT INTO conversation_messages (session_id, role, content, created_at) VALUES (?1, ?2, 'x', ?3)", params![s, role, at]).unwrap();
    };
    session_put(&a, "old-asked", "old-asked", 1_000).unwrap();
    session_put(&a, "answered", "answered", 2_000).unwrap();
    session_put(&a, "empty-old", "empty-old", 500).unwrap();
    session_put(&a, "empty-new", "empty-new", now_ms()).unwrap();
    // 늦게 만든 세션이라도 마지막 메시지가 이르면 아래로. 질문만 있어도 그 시각으로 올라온다
    msg("answered", "user", "2026-01-01 00:00:01");
    msg("answered", "assistant", "2026-01-01 00:00:05");
    msg("old-asked", "user", "2026-01-01 00:00:09");
    let order = |c: &Connection| session_list(c).unwrap().into_iter().map(|s| (s.id, s.unread)).collect::<Vec<_>>();
    let want: Vec<(String, bool)> = [("empty-new", false), ("old-asked", false), ("answered", true), ("empty-old", false)]
        .map(|(id, u)| (id.to_owned(), u))
        .into();
    assert_eq!(order(&a), want, "메시지가 없으면 만든 때로 친다. 새 답 점은 답만 본다");
    apply_all(&b, "B", &push_all(&a, "A"));
    assert_eq!(order(&b), want, "다른 기기도 같은 순서");
    let last = |id: &str| session_list(&b).unwrap().into_iter().find(|s| s.id == id).unwrap().last_at;
    assert_eq!((last("answered"), last("empty-old")), (1_767_225_605_000, 500), "날짜 묶음: 마지막 메시지 시각, 없으면 만든 때");
}

#[test]
fn furniture_changed_on_two_devices_merges_and_both_end_the_same() {
    let (a, b) = (db(), db());
    let set = |c: &Connection, items: Value| settings::set(c, "neko_furniture", &serde_json::json!({ "v": 2, "items": items, "gone": {} }).to_string()).unwrap();
    let ids = |c: &Connection| {
        let v: Value = serde_json::from_str(&settings::get(c, "neko_furniture").unwrap().unwrap()).unwrap();
        v["items"].as_array().unwrap().iter().map(|i| (i["id"].as_str().unwrap().to_owned(), i["place"].clone())).collect::<Vec<_>>()
    };
    // 서로 모르는 채로: 폰(a)은 소파를 놓고, 맥(b)은 산책에서 상자를 물어왔다
    set(&a, serde_json::json!([{ "id": "base:sofa", "kind": "sofa", "place": { "at": "dock", "slot": 0 }, "at": 10 }]));
    set(&b, serde_json::json!([{ "id": "walk:x", "kind": "box", "place": null, "at": 20 }]));
    // 주고받기를 더 올릴 것이 없을 때까지(어느 쪽 기록이 먼저 닿든)
    for _ in 0..4 {
        let (up_a, up_b) = (push_all(&a, "A"), push_all(&b, "B"));
        if up_a.is_empty() && up_b.is_empty() {
            break;
        }
        apply_all(&b, "B", &up_a);
        apply_all(&a, "A", &up_b);
    }
    assert!(push_all(&a, "A").is_empty() && push_all(&b, "B").is_empty(), "다 맞춘 뒤엔 올릴 것이 없다");
    let want = vec![("base:sofa".to_owned(), serde_json::json!({ "at": "dock", "slot": 0 })), ("walk:x".to_owned(), Value::Null)];
    assert_eq!(ids(&a), want, "폰: 둘 다");
    assert_eq!(ids(&b), want, "맥: 같은 값");
}

fn session_ids(c: &Connection) -> Vec<String> {
    session_list(c).unwrap().into_iter().map(|s| s.id).collect()
}

#[test]
fn deleted_session_goes_away_on_the_other_device_and_stale_writes_do_not_revive_it() {
    let (a, b) = (db(), db());
    session_put(&a, "s", "이미지 대화", 1).unwrap();
    conversations::save(&a, "s", "user", "그림 봐", None, None).unwrap();
    session_put(&a, "keep", "남는 대화", 2).unwrap();
    apply_all(&b, "B", &push_all(&a, "A"));
    assert_eq!(session_ids(&b).len(), 2);
    // 맥(a)에서 지웠다 → 폰(b)에서도 지워진다
    session_delete(&a, "s").unwrap();
    apply_all(&b, "B", &push_all(&a, "A"));
    assert_eq!(session_ids(&b), ["keep"]);
    assert!(conversations::load(&b, "s").unwrap().is_empty());
    // 폰 화면의 낡은 목록이 제목을 고치거나(put) 요약하거나 옮기려 해도 되살지 않는다
    session_put(&b, "s", "새 제목", 1).unwrap();
    session_compact(&b, "s", "요약").unwrap();
    session_import(&b, &[SessionRow { id: "s".into(), title: "옛 목록".into(), created_at: 1, summary: None, unread: false, last_at: 0 }]).unwrap();
    assert_eq!(session_ids(&b), ["keep"]);
    // 올라가는 것은 지움 표시뿐 — 맥에서도 다시 안 생긴다
    let up = push_all(&b, "B");
    assert!(up.iter().filter(|r| r.coll == "session" && r.id == "s").all(|r| r.deleted == 1));
    apply_all(&a, "A", &up);
    assert_eq!(session_ids(&a), ["keep"]);
}

#[test]
fn big_messages_always_fit_the_server_and_pushes_are_cut_by_bytes() {
    let c = db();
    let img = format!("data:image/png;base64,{}", "A".repeat(900_000));
    let text = "본문".repeat(450_000); // 첨부 파일의 글(그림이 아니라 data: 가 아니다)
    let att = serde_json::json!([{ "name": "a.png", "dataUrl": img }, { "name": "b.txt", "content": text }]).to_string();
    conversations::save(&c, "s", "user", "그림과 글", Some(&att), None).unwrap();
    conversations::save(&c, "s", "user", &"긴 말".repeat(600_000), None, None).unwrap();
    let recs = collect(&c, "A", &KEY).unwrap();
    // 서버 한 건 상한(server/src/index.ts BLOB_MAX) 아래 — 넘으면 조용히 거절돼 다른 기기에 안 갔다
    const BLOB_MAX: usize = (1_048_576usize * 4).div_ceil(3) + 64;
    assert!(recs.iter().all(|r| r.blob.as_ref().is_some_and(|b| b.len() <= BLOB_MAX)), "{:?}", recs.iter().map(|r| r.blob.as_ref().map(|b| b.len())).collect::<Vec<_>>());
    let first: Value = serde_json::from_slice(&unseal(&KEY, &recs[0]).unwrap()).unwrap();
    assert_eq!(first["content"], "그림과 글", "말은 그대로, 그림 본문과 긴 첨부 글만 줄인다");
    // 한 요청에 싣는 양은 1MB 남짓까지: 큰 말 여럿은 나눠 올린다
    let c = db();
    for i in 0..5 {
        conversations::save(&c, "s", "user", &format!("{i}{}", "가".repeat(100_000)), None, None).unwrap();
    }
    let n = collect(&c, "A", &KEY).unwrap().len();
    assert!((1..5).contains(&n), "{n}");
    assert_eq!(push_all(&c, "A").len(), 5, "나머지는 다음 요청에");
}

#[test]
fn resend_once_puts_conversations_back_on_the_wire_except_auto_deletes() {
    let c = db();
    session_put(&c, "s", "대화", 1).unwrap();
    conversations::save(&c, "s", "user", "안녕", None, None).unwrap();
    session_put(&c, "gone", "지운 대화", 2).unwrap();
    session_put(&c, "old", "오래된 대화", 3).unwrap();
    push_all(&c, "A");
    session_delete(&c, "gone").unwrap();
    session_delete(&c, "old").unwrap();
    mark_pruned(&c, &["old".into()], 30).unwrap();
    push_all(&c, "A");
    set_state(&c, "since", "99").unwrap();
    resend_once(&c).unwrap();
    let up = push_all(&c, "A");
    let mut what: Vec<_> = up.iter().map(|r| (r.coll.as_str(), r.id.as_str() == "s" || r.coll == "msg", r.deleted)).collect();
    what.sort();
    assert_eq!(what, [("msg", true, 0), ("session", false, 1), ("session", true, 0)], "말·세션·사용자가 지운 표시만, 자동 삭제는 빼고");
    assert_eq!(state(&c, "since").unwrap().as_deref(), Some("0"), "처음부터 다시 받는다");
    // 한 번만
    set_state(&c, "since", "99").unwrap();
    resend_once(&c).unwrap();
    assert!(push_all(&c, "A").is_empty());
    assert_eq!(state(&c, "since").unwrap().as_deref(), Some("99"));
}

#[test]
fn resent_old_messages_do_not_revive_a_session_another_device_auto_deleted() {
    let (a, b) = (db(), db());
    session_put(&a, "s", "옛 대화", 1).unwrap();
    conversations::save(&a, "s", "user", "옛 말", None, None).unwrap();
    apply_all(&b, "B", &push_all(&a, "A"));
    resend_once(&a).unwrap(); // 옛 말이 다시 올릴 거리가 됐다
    // 폰(b)이 오래된 대화로 자동 삭제했다(기준 시각 = 지금보다 나중으로 잡아 옛 말이 다 그 안쪽)
    session_delete(&b, "s").unwrap();
    b.execute("UPDATE sync_meta SET cut = ?1 WHERE coll = 'session' AND uid = 's'", [now_ms() + 60_000]).unwrap();
    apply_all(&a, "A", &push_all(&b, "B"));
    assert!(session_ids(&a).is_empty(), "다시 올리던 옛 말로는 되살리지 않는다");
}

/// 서버 흉내(다시 맞추기용): 받아들인 기록을 (coll, id) 별로 쥔다. 같은 번호는 (ts, 기기) 가 큰 것, 사용자가 지운 세션은 늘 이긴다
#[derive(Default)]
struct Store(std::collections::BTreeMap<(String, String), Record>);
impl Store {
    fn take(&mut self, recs: Vec<Record>) {
        for r in recs {
            let k = (r.coll.clone(), r.id.clone());
            let keep = match self.0.get(&k) {
                Some(o) if o.coll == "session" && o.deleted == 1 && o.cut.is_none() => false,
                Some(o) if r.coll == "msg" && o.parent != r.parent => false,
                Some(o) => (r.ts, r.device.as_str()) > (o.ts, o.device.as_str()) || (r.coll == "session" && r.deleted == 1 && r.cut.is_none()),
                None => true,
            };
            if keep {
                self.0.insert(k, r);
            }
        }
    }
    fn heads(&self) -> Vec<reconcile::Head> {
        self.0.values().map(|r| reconcile::Head { coll: r.coll.clone(), id: r.id.clone(), parent: r.parent.clone(), ts: r.ts, device: r.device.clone(), deleted: r.deleted, cut: r.cut }).collect()
    }
    /// 다시 맞추기(reconcile::reconcile 에서 네트워크만 뺀 것): 머리를 견주고, 지움 표시를 적용하고, 고른 기록을 받는다
    fn reconcile(&self, c: &Connection, me: &str) -> reconcile::Plan {
        let plan = reconcile::plan(c, me, &self.heads()).unwrap();
        let mut ch = Changes::default();
        for t in &plan.tombs {
            apply(c, me, &KEY, t, &mut ch).unwrap();
        }
        for k in &plan.fetch {
            apply(c, me, &KEY, &self.0[k], &mut ch).unwrap();
        }
        plan
    }
}

/// 기기 이름을 붙여 올린다(서버가 하듯)
fn upload(c: &Connection, me: &str, s: &mut Store) {
    let recs: Vec<Record> = push_all(c, me).into_iter().map(|mut r| { r.device = me.into(); r }).collect();
    s.take(recs);
}

#[test]
fn records_lost_on_one_side_come_back_after_reconcile() {
    let (a, b, mut s) = (db(), db(), Store::default());
    session_put(&a, "s", "같이 보는 대화", 1).unwrap();
    conversations::save(&a, "s", "user", "안녕", None, None).unwrap();
    session_put(&a, "bye", "지울 대화", 2).unwrap();
    upload(&a, "A", &mut s);
    apply_all(&b, "B", &s.0.values().cloned().collect::<Vec<_>>());
    // 맥(a)에서 이미지 대화를 썼는데 서버에 조용히 안 갔다(올린 것으로 찍혔지만 서버엔 없다)
    session_put(&a, "img", "이미지 대화", 3).unwrap();
    conversations::save(&a, "img", "user", "그림 봐", None, None).unwrap();
    push_all(&a, "A");
    // 폰(b)에서 지운 것을 맥은 못 받았다(시각이 겹치지 않게 조금 뒤에)
    std::thread::sleep(std::time::Duration::from_millis(5));
    session_delete(&b, "bye").unwrap();
    upload(&b, "B", &mut s);
    assert_ne!(session_ids(&a), session_ids(&b), "갈라졌다");

    // 맥이 다시 맞춘다: 지운 세션을 지우고, 서버에 없는 이미지 대화를 올릴 거리로 찍는다
    let plan = s.reconcile(&a, "A");
    assert_eq!((plan.tombs.len(), plan.pushed), (1, 2), "지움 하나, 올릴 것 둘(세션·말)");
    upload(&a, "A", &mut s);
    // 폰이 다시 맞춘다: 서버에만 있는 이미지 대화를 받는다
    let plan = s.reconcile(&b, "B");
    assert_eq!(plan.fetch.len(), 2);
    assert_eq!(session_ids(&a), session_ids(&b));
    assert_eq!(session_ids(&a), ["img", "s"]);
    assert_eq!(conversations::load(&b, "img").unwrap().len(), 1);
    // 지운 세션에 늦게 적힌 말(서버는 안 받는다)은 매번 다시 올릴 거리가 되지 않는다
    conversations::save(&a, "bye", "assistant", "늦은 답", None, None).unwrap();
    push_all(&a, "A");
    // 다 맞은 뒤엔 할 일이 없다(받은 지움을 적용하며 내 표시 시각이 새로 찍혀도)
    std::thread::sleep(std::time::Duration::from_millis(5));
    for c in [&a, &b] {
        let p = s.reconcile(c, if std::ptr::eq(c, &a) { "A" } else { "B" });
        assert!(p.fetch.is_empty() && p.tombs.is_empty() && p.pushed == 0, "{p:?}");
    }
}

#[test]
fn tombstones_the_server_purged_are_not_pushed_again_but_still_beat_a_revived_copy() {
    let (a, b, mut s) = (db(), db(), Store::default());
    session_put(&a, "old", "오래전에 지운 대화", 1).unwrap();
    session_put(&a, "new", "어제 지운 대화", 2).unwrap();
    upload(&a, "A", &mut s);
    apply_all(&b, "B", &s.0.values().cloned().collect::<Vec<_>>());
    // 폰(b)은 그 뒤로 꺼져 있었다. 맥(a)이 둘 다 지웠고, 서버는 90일 지난 표시를 치웠다(어제 것은 서버가 잃었다고 치자)
    session_delete(&a, "old").unwrap();
    session_delete(&a, "new").unwrap();
    upload(&a, "A", &mut s);
    let long_ago = now_ms() - reconcile::TOMB_MS;
    a.execute("UPDATE sync_meta SET ts = ?1 WHERE coll = 'session' AND uid = 'old'", [long_ago - 1_000]).unwrap();
    s.0.retain(|(c, _), _| c != "session");
    let plan = s.reconcile(&a, "A");
    assert_eq!(plan.pushed, 1, "어제 지운 표시만 다시 올린다 — 치운 것은 되살리지 않는다");
    upload(&a, "A", &mut s);
    // 오래 꺼진 폰이 켜져 살아 있는 옛 사본을 다시 올려도, 맥에 남은 표시가 다시 지운다
    b.execute("UPDATE sync_meta SET ts = ?1 WHERE coll = 'session' AND uid = 'old'", [long_ago - 5_000]).unwrap();
    s.reconcile(&b, "B");
    upload(&b, "B", &mut s);
    assert_eq!(s.0[&("session".to_string(), "old".to_string())].deleted, 0, "되살아난 사본이 올라갔다");
    let plan = s.reconcile(&a, "A");
    assert_eq!(plan.pushed, 1);
    upload(&a, "A", &mut s);
    s.reconcile(&b, "B");
    assert!(session_ids(&b).is_empty(), "{:?}", session_ids(&b));
}

#[test]
fn an_edited_message_replaces_the_copy_on_other_devices() {
    let (a, b, c, mut s) = (db(), db(), db(), Store::default());
    session_put(&a, "s", "가계부", 1).unwrap();
    let pic = r#"[{"name":"영수증.png","dataUrl":"data:image/png;base64,AAAA"}]"#;
    conversations::save(&a, "s", "user", "적어 줘", Some(pic), None).unwrap();
    upload(&a, "A", &mut s);
    let first: Vec<Record> = s.0.values().cloned().collect();
    apply_all(&b, "B", &first);
    apply_all(&c, "C", &first);
    // 캡쳐를 적은 뒤 그 말의 그림을 한 줄로 바꾼다 — 같은 기록 번호, 더 새 시각으로 올라간다
    std::thread::sleep(std::time::Duration::from_millis(5));
    assert!(conversations::replace_user(&a, "s", pic, "적어 줘\n\n[가계부 캡쳐 — 읽고 지움]", None).unwrap());
    upload(&a, "A", &mut s);
    let user = |x: &Connection| conversations::load(x, "s").unwrap().into_iter().find(|m| m.role == "user").map(|m| (m.content, m.attachments)).unwrap();
    let ch = apply_all(&b, "B", &s.0.values().cloned().collect::<Vec<_>>());
    assert!(ch.sessions.contains("s"), "화면이 다시 읽는다");
    assert_eq!(user(&b), ("적어 줘\n\n[가계부 캡쳐 — 읽고 지움]".into(), None));
    assert_eq!((conversations::load(&b, "s").unwrap().len(), dirty(&b)), (1, 0), "새 칸이 아니라 그 칸을 바꾸고, 다시 올리지 않는다");
    // 늦게 온 옛 것은 고친 것을 못 덮는다
    apply_all(&b, "B", &first);
    assert_eq!(user(&b).1, None);
    // 고침을 놓친 기기(c)는 다시 맞추기에서 받는다
    let plan = s.reconcile(&c, "C");
    assert_eq!((plan.fetch.len(), plan.pushed), (1, 0));
    assert_eq!(user(&c).1, None);
}

/// wrangler dev 에 대고 다시 맞추기(/v1/heads·/v1/fetch): 한쪽이 잃은 말을 다시 받고, 조용히 안 올라간 말을 다시 올린다.
/// 손으로: cd server && npm run dev, 그리고 cargo test --lib sync::tests::live_reconcile -- --ignored
#[test]
#[ignore]
fn live_reconcile() {
    tauri::async_runtime::block_on(async {
        let setup = std::env::var("SETUP_TOKEN").unwrap_or_else(|_| "dev-setup-token".into());
        let sa = device(serde_json::json!({ "name": "A", "setup_token": setup })).await;
        #[derive(Deserialize)]
        struct Code { code: String }
        let code: Code = call(reqwest::Method::POST, &sa.url, "/v1/pair", Some(&sa.token), &serde_json::json!({})).await.unwrap();
        let sb = device(serde_json::json!({ "name": "B", "pair_code": code.code })).await;
        let (a, b) = (Mutex::new(db()), Mutex::new(db()));
        let s = format!("rec-{:x}", now_ms());
        {
            let c = a.lock().unwrap();
            session_put(&c, &s, "다시 맞출 대화", now_ms()).unwrap();
            conversations::save(&c, &s, "user", "첫 말", None, None).unwrap();
        }
        round(&a, &sa, 0).await.unwrap();
        round(&b, &sb, 0).await.unwrap();
        // B 가 그 말을 잃었다(사본이 사라짐). A 의 새 말은 올린 것으로 찍혔지만 서버엔 없다
        b.lock().unwrap().execute("DELETE FROM conversation_messages WHERE session_id = ?1", [&s]).unwrap();
        {
            let c = a.lock().unwrap();
            conversations::save(&c, &s, "user", "둘째 말", None, None).unwrap();
            c.execute("UPDATE sync_meta SET dirty = 0 WHERE coll = 'msg'", []).unwrap();
        }
        let (out, _) = reconcile::reconcile(&a, &sa).await.unwrap();
        assert_eq!((out.pushed, out.heavy), (1, false), "{out:?}");
        round(&a, &sa, 0).await.unwrap();
        let (out, ch) = reconcile::reconcile(&b, &sb).await.unwrap();
        assert!(out.fetched >= 2, "{out:?}"); // 같은 서버에서 도는 다른 시험의 기록도 받을 수 있다
        assert!(ch.sessions.contains(&s));
        let got: Vec<_> = conversations::load(&b.lock().unwrap(), &s).unwrap().into_iter().map(|m| m.content).collect();
        assert_eq!(got, ["첫 말", "둘째 말"]);
        // 다 맞은 뒤엔 올릴 것이 없다
        let (out, _) = reconcile::reconcile(&b, &sb).await.unwrap();
        assert_eq!(out.pushed, 0, "{out:?}");
    });
}

#[test]
fn forgetting_and_using_memories_reach_the_other_device_in_any_order() {
    // 기억 잊기(0.1.29): 쓴 때·잊은 때는 받을 때 큰 쪽을 남긴다 — 잊음 = 잊은 때가 쓴 때보다 나중
    let (a, b) = (db(), db());
    memories::save(&a, "fact", "사용자는 참치를 좋아한다").unwrap();
    memories::save(&a, "fact", "사용자는 산책을 좋아한다").unwrap();
    a.execute("UPDATE memories SET created_at = '2026-01-01 00:00:00' WHERE content LIKE '%참치%'", []).unwrap();
    apply_all(&b, "B", &push_all(&a, "A"));
    assert_eq!(memories::list(&b).unwrap().len(), 2);
    // A 가 잊는다(상한 1) → B 에서도 숨는다
    assert_eq!(memories::forget(&a, 1, 5).unwrap().forgot, 1);
    apply_all(&b, "B", &push_all(&a, "A"));
    assert_eq!(memories::list(&b).unwrap().iter().map(|m| m.content.as_str()).collect::<Vec<_>>(), ["사용자는 산책을 좋아한다"]);
    // B 가 기억 검색 도구로 찾아 쓴다 → 되살아나 A 에서도 보인다
    let found = memories::search(&b, &["참치".to_string()], 5, true).unwrap();
    memories::mark_used(&b, &[found[0].id]).unwrap();
    assert_eq!(memories::list(&b).unwrap().len(), 2);
    apply_all(&a, "A", &push_all(&b, "B"));
    assert_eq!(memories::list(&a).unwrap().len(), 2);
}

#[test]
fn a_replaced_memory_goes_to_the_other_device_as_forgotten_not_deleted() {
    let (a, b) = (db(), db());
    let old = memories::save(&a, "fact", "사용자는 커피를 좋아한다").unwrap().id;
    apply_all(&b, "B", &push_all(&a, "A"));
    memories::save(&a, "fact", "사용자는 커피를 싫어한다").unwrap();
    memories::forget_one(&a, old).unwrap();
    let recs = push_all(&a, "A");
    assert!(recs.iter().all(|r| r.blob.is_some()), "삭제 기록이 아니다");
    apply_all(&b, "B", &recs);
    assert_eq!(memories::list(&b).unwrap().iter().map(|m| m.content.as_str()).collect::<Vec<_>>(), ["사용자는 커피를 싫어한다"]);
    assert_eq!(memories::search(&b, &["좋아한다".to_string()], 5, true).unwrap().len(), 1, "숨었을 뿐 있다");
}

#[test]
fn an_old_version_memory_record_keeps_the_recency_fields() {
    // 옛 기기(0.1.28 까지)는 쓴 때·잊은 때를 모른다: 내용을 고쳐 올린 기록엔 그 칸이 없다. 받는 쪽은 지금 값을 지킨다
    let (a, b) = (db(), db());
    memories::save(&a, "fact", "사용자는 참치를 좋아한다").unwrap();
    a.execute("UPDATE memories SET created_at = '2026-01-01 00:00:00'", []).unwrap();
    memories::save(&a, "fact", "사용자는 산책을 좋아한다").unwrap();
    memories::forget(&a, 1, 5).unwrap();
    let recs = push_all(&a, "A");
    apply_all(&b, "B", &recs);
    let old = recs.iter().find(|r| {
        let p = String::from_utf8(unseal(&KEY, r).unwrap()).unwrap();
        p.contains("참치")
    }).unwrap();
    let plain = r#"{"kind":"preference","content":"사용자는 참치를 좋아한다","created_at":"2026-01-01 00:00:00"}"#;
    let mut newer = Record { ts: old.ts + 10, device: "OLD".into(), ..old.clone() };
    newer.blob = Some(seal(&KEY, &newer, plain.as_bytes()).unwrap());
    apply_all(&b, "B", &[newer]);
    let (kind, forgot): (String, i64) = b.query_row("SELECT kind, forgot_ms FROM memories WHERE content LIKE '%참치%'", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
    assert_eq!(kind, "preference", "내용·종류는 받는다");
    assert!(forgot > 0, "잊은 때는 지킨다");
    assert_eq!(memories::list(&b).unwrap().len(), 1);
}

#[test]
fn migration_13_adds_the_recency_fields_without_reuploading_every_memory() {
    // 0.1.28 설치(12번까지): 기억이 이미 올라가 있다. 13번은 칸만 더한다 — 기억을 다 다시 올리지 않는다
    let c = Connection::open_in_memory().unwrap();
    crate::db::run_migrations(&c, &crate::db::MIGRATIONS[..12]).unwrap();
    c.execute("INSERT INTO memories (kind, content, created_at) VALUES ('fact', '고양이를 키운다', '2026-01-01 00:00:00')", []).unwrap();
    c.execute("UPDATE sync_meta SET dirty = 0", []).unwrap(); // 이미 올렸다
    crate::db::init_schema(&c).unwrap();
    assert_eq!(dirty(&c), 0);
    // 그 뒤 꺼내 쓰면(쓴 때가 바뀌면) 그 기억만 올라간다
    let id: i64 = c.query_row("SELECT id FROM memories", [], |r| r.get(0)).unwrap();
    memories::mark_used(&c, &[id]).unwrap();
    let up = push_all(&c, "A");
    assert_eq!(up.len(), 1);
    assert!(String::from_utf8(unseal(&KEY, &up[0]).unwrap()).unwrap().contains("\"used_ms\""));
}

#[test]
fn old_server_heavy_resync_runs_at_most_weekly_even_when_pressed_often() {
    let c = db();
    conversations::save(&c, "s", "user", "안녕", None, None).unwrap();
    push_all(&c, "A");
    let t = 1_000 * 86_400_000;
    assert!(reconcile::heavy_fallback(&c, t).unwrap() > 0, "처음엔 전부 다시");
    push_all(&c, "A");
    assert_eq!(reconcile::heavy_fallback(&c, t + 3_600_000).unwrap(), 0, "한 시간 뒤 버튼: 다시 안 한다");
    assert!(push_all(&c, "A").is_empty());
    assert!(reconcile::heavy_fallback(&c, t + 7 * 86_400_000).unwrap() > 0, "일주일 뒤엔 다시");
}

#[test]
fn wallpaper_and_memory_settings_reach_the_other_device_and_a_joining_device_does_not_overwrite_them() {
    // 0.1.30(마이그레이션 15): 벽지·기억 상한·기억 정리 켜기도 맞추는 설정이다
    let (a, b) = (db(), db());
    settings::set(&a, "neko_wallpaper", "panel").unwrap();
    settings::set(&a, "memory_cap", "450").unwrap();
    settings::set(&a, "memory_tidy", "off").unwrap();
    settings::set(&a, "neko_heart2", "{}").unwrap(); // 마이그레이션 16: 속마음 새 키
    settings::set(&a, "claude_context", r#"{"claude-sonnet-4-5":65536}"#).unwrap(); // 마이그레이션 17: Claude 컨텍스트 크기
    settings::set(&a, "neko_brain", "{}").unwrap(); // 마이그레이션 18: 머릿속 영역
    settings::set(&a, "neko_gift_bias", "{}").unwrap(); // 마이그레이션 19: 산책 선물 무게
    settings::set(&a, "neko_confidence", r#"{"v":60,"at":0}"#).unwrap(); // 마이그레이션 19: 자신감
    settings::set(&a, "user_birthday", "03-05").unwrap(); // 마이그레이션 20: 사용자 생일
    settings::set(&a, "day_close", r#"{"on":true,"at":"21:30"}"#).unwrap(); // 마이그레이션 21: 하루 마무리 설정
    settings::set(&a, "day_close_done", "2026-12-05").unwrap(); // 마이그레이션 21: 하루 마무리 한 날
    apply_all(&b, "B", &push_all(&a, "A"));
    for (k, v) in [("neko_wallpaper", "panel"), ("memory_cap", "450"), ("memory_tidy", "off"), ("neko_heart2", "{}"), ("claude_context", r#"{"claude-sonnet-4-5":65536}"#), ("neko_brain", "{}"), ("neko_gift_bias", "{}"), ("neko_confidence", r#"{"v":60,"at":0}"#), ("user_birthday", "03-05"), ("day_close", r#"{"on":true,"at":"21:30"}"#), ("day_close_done", "2026-12-05")] {
        assert_eq!(settings::get(&b, k).unwrap().as_deref(), Some(v), "{k}");
    }
    // 나중에 바꾼 기기가 이긴다
    settings::set(&b, "neko_wallpaper", "twotone").unwrap();
    apply_all(&a, "A", &push_all(&b, "B"));
    assert_eq!(settings::get(&a, "neko_wallpaper").unwrap().as_deref(), Some("twotone"));
    // 새로 짝 맞춘 기기가 제 값을 적어 뒀어도 양보한다(yield_settings) — 쓰던 기기의 벽지를 안 덮는다
    let c = db();
    settings::set(&c, "neko_wallpaper", "plain").unwrap();
    yield_settings(&c).unwrap();
    assert!(push_all(&c, "C").iter().all(|r| r.coll != "setting"));
    apply_all(&c, "C", &push_all(&a, "A"));
    let all_a = { a.execute("UPDATE sync_meta SET dirty = 1 WHERE coll = 'setting'", []).unwrap(); push_all(&a, "A") };
    apply_all(&c, "C", &all_a);
    assert_eq!(settings::get(&c, "neko_wallpaper").unwrap().as_deref(), Some("twotone"));
}

#[test]
fn walk_log_records_travel_one_by_one_and_removal_follows() {
    // 마이그레이션 22: 산책 기록 walk:<id> 는 목록에 없는 키지만 접두로 맞춘다(docs/neko-walk-log.md §2.2)
    let (a, b) = (db(), db());
    settings::set(&a, "walk:1733400000000", r#"{"id":"1733400000000","note":"골목"}"#).unwrap();
    settings::set(&a, "walkman", "안 맞추는 키").unwrap();
    let sent = push_all(&a, "A");
    assert_eq!(sent.iter().filter(|r| r.coll == "setting").map(|r| r.id.as_str()).collect::<Vec<_>>(), ["walk:1733400000000"]);
    apply_all(&b, "B", &sent);
    assert_eq!(settings::get(&b, "walk:1733400000000").unwrap().as_deref(), Some(r#"{"id":"1733400000000","note":"골목"}"#));
    assert_eq!(settings::get(&b, "walkman").unwrap(), None);
    // 새 기록 하나만 올라간다(앞 기록을 다시 안 올린다)
    settings::set(&a, "walk:1733500000000", "{}").unwrap();
    assert_eq!(push_all(&a, "A").iter().map(|r| r.id.as_str()).collect::<Vec<_>>(), ["walk:1733500000000"]);
    // 상한으로 지우면 지움도 간다
    settings::delete(&a, "walk:1733400000000").unwrap();
    apply_all(&b, "B", &push_all(&a, "A"));
    assert_eq!(settings::get(&b, "walk:1733400000000").unwrap(), None);
    // 받을 때도 접두 밖의 모르는 키는 버린다
    assert!(crate::db::is_synced_setting("walk:x") && !crate::db::is_synced_setting("walkman") && !crate::db::is_synced_setting("fs_write_roots"));
}

#[test]
fn knowledge_notes_travel_one_by_one_and_removal_follows() {
    // 마이그레이션 24: 지식 노트 know:<id> 도 접두로 맞춘다(docs/neko-knowledge.md §3)
    let (a, b) = (db(), db());
    settings::set(&a, "know:abc", r#"{"id":"abc","topic":"그림자"}"#).unwrap();
    settings::set(&a, "walk:1", "{}").unwrap();
    let sent = push_all(&a, "A");
    let mut ids = sent.iter().filter(|r| r.coll == "setting").map(|r| r.id.as_str()).collect::<Vec<_>>();
    ids.sort();
    assert_eq!(ids, ["know:abc", "walk:1"]);
    apply_all(&b, "B", &sent);
    assert_eq!(settings::get(&b, "know:abc").unwrap().as_deref(), Some(r#"{"id":"abc","topic":"그림자"}"#));
    // 고친 장만 다시 올라간다
    settings::set(&a, "know:abc", r#"{"id":"abc","topic":"그림자","lines":["반그림자"]}"#).unwrap();
    assert_eq!(push_all(&a, "A").iter().map(|r| r.id.as_str()).collect::<Vec<_>>(), ["know:abc"]);
    settings::delete(&a, "know:abc").unwrap();
    apply_all(&b, "B", &push_all(&a, "A"));
    assert_eq!(settings::get(&b, "know:abc").unwrap(), None);
    assert!(crate::db::is_synced_setting("know:x") && !crate::db::is_synced_setting("knowledge"));
}

#[test]
fn diary_pages_travel_one_by_one() {
    // 마이그레이션 26: 일기 diary:YYYY-MM-DD 도 접두로 맞춘다(docs/neko-day-close.md)
    let (a, b) = (db(), db());
    settings::set(&a, "diary:2026-12-08", r#"{"day":"2026-12-08","text":"x"}"#).unwrap();
    apply_all(&b, "B", &push_all(&a, "A"));
    assert_eq!(settings::get(&b, "diary:2026-12-08").unwrap().as_deref(), Some(r#"{"day":"2026-12-08","text":"x"}"#));
    assert!(crate::db::is_synced_setting("diary:x") && !crate::db::is_synced_setting("diaryx"));
}

#[test]
fn pet_gauge_from_sync_response_new_server_null_and_old_server() {
    let c = db();
    let srv = Server { url: String::new(), token: String::new(), device: "A".into(), key: KEY };
    let settle_with = |json: &str| {
        let resp: SyncResp = serde_json::from_str(json).unwrap();
        let mut ch = Changes::default();
        settle(&c, &srv, &[], &resp, &mut ch).unwrap();
        ch.colls.contains("pet")
    };
    // 옛 서버: 칸이 없다 → 모른다(화면은 예전 방식)
    assert!(!settle_with(r#"{"records":[],"seq":1}"#));
    assert_eq!(stored_pet(&c).unwrap(), None);
    // 새 서버인데 아직 기준이 없다 → 안다, 값은 없음
    assert!(settle_with(r#"{"records":[],"seq":1,"pet":null}"#));
    assert_eq!(stored_pet(&c).unwrap(), Some(None));
    // 기준이 왔다 → 화면에 알린다. 같은 값이면 다시 알리지 않는다
    let pet = r#"{"records":[],"seq":1,"pet":{"play":62.5,"at":1700000000000,"feeds":2,"day":"2026-11-24"}}"#;
    assert!(settle_with(pet));
    assert!(!settle_with(pet));
    assert_eq!(stored_pet(&c).unwrap().unwrap().unwrap(), SharedPet { play: 62.5, at: 1_700_000_000_000, feeds: 2, day: "2026-11-24".into() });
    // 옛 서버로 돌아갔다 → 적어 둔 것을 지워 예전 방식으로
    assert!(settle_with(r#"{"records":[],"seq":1}"#));
    assert_eq!(stored_pet(&c).unwrap(), None);
}
