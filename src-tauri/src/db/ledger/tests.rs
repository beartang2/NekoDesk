//! 가계부 계산·겹침·고정 항목 시험(docs/neko-ledger.md §10.1). 금액·이름은 지어낸 것이다

use super::*;

fn db() -> Connection {
    let c = Connection::open_in_memory().unwrap();
    crate::db::init_schema(&c).unwrap();
    c
}

fn item(day: &str, kind: &str, amount: i64, title: &str) -> Item {
    Item { day: day.into(), kind: kind.into(), amount, title: title.into(), category: None, memo: None }
}

fn spend(c: &Connection, today: &str, day: &str, amount: i64, title: &str) -> Line {
    add(c, &[item(day, "expense", amount, title)], today, "chat", false).unwrap().remove(0)
}

fn statuses(lines: &[Line]) -> Vec<Status> {
    lines.iter().map(|l| l.status).collect()
}

fn rec(kind: &str, title: &str, amount: i64, dom: u32) -> RecIn {
    RecIn { kind: kind.into(), title: title.into(), amount, varies: false, day_of_month: dom, category: None, from_month: None }
}

#[test]
fn dates_and_name_keys() {
    assert_eq!(days((1970, 1, 1)), 0);
    assert_eq!(days((2024, 3, 1)) - days((2024, 2, 28)), 2);
    assert_eq!(days((2026, 1, 1)) - days((2025, 12, 31)), 1);
    assert_eq!(shift(2026, 1, -1), (2025, 12));
    assert_eq!(shift(2026, 12, 1), (2027, 1));
    assert_eq!(due((2026, 2), 31), (2026, 2, 28));
    assert_eq!(due((2028, 2), 31), (2028, 2, 29));
    assert!(ymd("2026-02-29").is_none() && ymd("2026-13-01").is_none() && ymd("2026-1-01").is_none());
    assert_eq!(match_key("넷플릭스 12/05"), match_key("넷플릭스"));
    assert_eq!(match_key("(주)가나다마트 1234"), "가나다마트");
    assert_eq!(match_key("주식회사 가나다"), "가나다");
    assert_eq!(match_key("GS25"), "gs25");
    assert_ne!(match_key("가게A"), match_key("가게B"));
}

#[test]
fn month_counts_refunds_budget_categories_and_saved() {
    let c = db();
    let t = "2026-12-10";
    let food = category_add(&c, "expense", "식비").unwrap();
    add(&c, &[
        Item { category: Some("식비".into()), ..item("2026-12-01", "expense", 12_000, "가게 하나") },
        Item { category: Some("식비".into()), ..item("2026-12-03", "expense", -2_000, "가게 하나 취소") },
        item("2026-12-05", "expense", 30_000, "가게 둘"),
        item("2026-12-02", "income", 1_000_000, "월급"),
    ], t, "chat", false).unwrap();
    crate::db::settings::set(&c, BUDGET_KEY, "100000").unwrap();
    let m = month(&c, "2026-12", t).unwrap();
    assert_eq!((m.variable, m.fixed, m.income, m.saved), (40_000, 0, 1_000_000, 960_000));
    assert_eq!((m.budget, m.left), (Some(100_000), Some(60_000)));
    assert_eq!(m.by_category, vec![
        CatSum { id: None, name: ETC.into(), amount: 30_000 },
        CatSum { id: Some(food.id), name: "식비".into(), amount: 10_000 },
    ]);
    // 날짜 줄 합계: 변동지출만(수입·고정 빼고), 환불은 그날에서 빠진다, 날짜 내림차순
    let days: Vec<(&str, i64)> = m.by_day.iter().map(|d| (d.day.as_str(), d.amount)).collect();
    assert_eq!(days, vec![("2026-12-05", 30_000), ("2026-12-03", -2_000), ("2026-12-01", 12_000)]);
    assert_eq!(m.entries.len(), 4);
    assert_eq!(m.entries[0].day, "2026-12-05");
}

#[test]
fn last_month_is_counted_up_to_the_same_day() {
    let c = db();
    // 10월 31일 → 11월(30일까지)
    for (d, a) in [("2026-10-05", 1_000), ("2026-10-30", 2_000), ("2026-10-31", 4_000), ("2026-11-30", 8_000)] {
        spend(&c, "2026-12-31", d, a, &format!("가게 {a}"));
    }
    assert_eq!(month(&c, "2026-11", "2026-11-30").unwrap().last_month, 3_000);
    // 이번 달이 아닌 달을 보면 지난달 전부
    assert_eq!(month(&c, "2026-11", "2026-12-31").unwrap().last_month, 7_000);
    // 12월 31일에 보면 11월은 말일(30일)까지 전부
    assert_eq!(month(&c, "2026-12", "2026-12-31").unwrap().last_month, 8_000);
}

#[test]
fn checks_refuse_bad_lines_and_move_future_dates_to_last_year() {
    let c = db();
    let t = "2026-03-10";
    let lines = check(&c, &[
        item("2026-03-01", "expense", 0, "영"),
        item("2026-03-01", "expense", MAX_AMOUNT + 1, "큼"),
        item("2026-03-01", "income", -5, "음수 수입"),
        item("2026-03-01", "expense", 100, "  "),
        item("2026-02-30", "expense", 100, "없는 날"),
        item("2026-03-01", "loan", 100, "종류"),
        item("2027-01-01", "expense", 100, "내년"),
        item("2026-12-20", "expense", 100, "연도 없는 캡쳐"),
        item("2024-12-01", "expense", 100, "오래됨"),
    ], t, false).unwrap();
    assert_eq!(statuses(&lines), [vec![Status::Invalid; 7], vec![Status::New, Status::Old]].concat());
    assert_eq!(lines[7].day, "2025-12-20");
    assert_eq!(check(&c, &[item("2024-12-01", "expense", 100, "오래됨")], t, true).unwrap()[0].status, Status::New);
    // 상한 그대로는 된다, 환불(음수 지출)도 된다
    let ok = check(&c, &[item("2026-03-01", "expense", MAX_AMOUNT, "큰 것"), item("2026-03-01", "expense", -MAX_AMOUNT, "큰 환불")], t, false).unwrap();
    assert_eq!(statuses(&ok), vec![Status::New, Status::New]);
}

#[test]
fn same_day_amount_and_name_is_skipped_and_a_different_name_is_similar() {
    let c = db();
    let t = "2026-12-10";
    let shot = vec![
        item("2026-12-01", "expense", 4_500, "편의점 1234"),
        item("2026-12-01", "expense", 4_500, "편의점"),     // 묶음 안 겹침
        item("2026-12-01", "expense", 4_500, "다른 가게"),  // 같은 날·금액, 이름만 다름
        item("2026-12-02", "expense", 9_000, "식당"),
    ];
    let first = add(&c, &shot, t, "capture", false).unwrap();
    assert_eq!(statuses(&first), vec![Status::New, Status::Dup, Status::Similar, Status::New]);
    assert!(first[0].id.is_some() && first[1].id.is_none() && first[2].id.is_some());
    // 같은 캡쳐를 또 보내면 다 겹친다
    assert!(add(&c, &shot, t, "capture", false).unwrap().iter().all(|l| l.status == Status::Dup));
    assert_eq!(month(&c, "2026-12", t).unwrap().variable, 18_000);
}

#[test]
fn unknown_category_goes_to_etc_and_three_alike_hint_a_category() {
    let c = db();
    let t = "2026-12-10";
    let l = add(&c, &[Item { category: Some("없는 분류".into()), ..item("2026-12-01", "expense", 1_000, "빵집") }], t, "chat", false).unwrap();
    assert_eq!((l[0].category.as_str(), l[0].unknown_category.as_deref(), l[0].etc_hint), (ETC, Some("없는 분류"), false));
    spend(&c, t, "2026-12-02", 1_100, "빵집");
    assert!(spend(&c, t, "2026-12-03", 1_200, "빵집").etc_hint);
}

#[test]
fn categories_delete_to_etc_merge_and_refuse_bad_names() {
    let c = db();
    let t = "2026-12-10";
    let a = category_add(&c, "expense", "카페").unwrap();
    let b = category_add(&c, "expense", "간식").unwrap();
    let inc = category_add(&c, "income", "용돈").unwrap();
    assert!(category_add(&c, "expense", ETC).is_err());
    assert!(category_add(&c, "expense", "카페").is_err());
    assert!(category_add(&c, "income", "카페").is_ok()); // 종류가 다르면 같은 이름도 된다
    assert!(category_rename(&c, &b.id, "카페").is_err());
    for (d, cat) in [("2026-12-01", "카페"), ("2026-12-02", "카페"), ("2026-12-03", "간식")] {
        add(&c, &[Item { category: Some(cat.into()), ..item(d, "expense", 3_000, d) }], t, "hand", false).unwrap();
    }
    assert!(category_merge(&c, &a.id, &inc.id).is_err());
    assert_eq!(category_merge(&c, &a.id, &b.id).unwrap(), 2);
    assert_eq!(categories(&c).unwrap().iter().find(|x| x.id == b.id).unwrap().count, 3);
    assert_eq!(category_delete(&c, &b.id).unwrap(), 3);
    let m = month(&c, "2026-12", t).unwrap();
    assert_eq!(m.by_category, vec![CatSum { id: None, name: ETC.into(), amount: 9_000 }]);
    // 거절했던 이름을 직접 만들면 거절 기록이 지워진다
    dismiss(&c, "category:add:모임").unwrap();
    category_add(&c, "expense", "모임").unwrap();
    assert!(dismissed(&c).unwrap().is_empty());
}

#[test]
fn edit_and_delete() {
    let c = db();
    let t = "2026-12-10";
    category_add(&c, "expense", "식비").unwrap();
    let id = spend(&c, t, "2026-12-01", 9_000, "점심").id.unwrap();
    let e = edit(&c, id, &Patch { amount: Some(8_000), category: Some("식비".into()), ..Default::default() }, t).unwrap();
    assert_eq!((e.amount, e.category.as_str(), e.title.as_str()), (8_000, "식비", "점심"));
    assert!(edit(&c, id, &Patch { category: Some("없음".into()), ..Default::default() }, t).is_err());
    assert!(edit(&c, id, &Patch { day: Some("2026-12-11".into()), ..Default::default() }, t).is_err());
    assert!(edit(&c, id, &Patch { amount: Some(0), ..Default::default() }, t).is_err());
    assert_eq!(edit(&c, id, &Patch { category: Some(ETC.into()), ..Default::default() }, t).unwrap().category_id, None);
    assert_eq!(entries(&c, &[999, id]).unwrap().iter().map(|e| e.id).collect::<Vec<_>>(), vec![Some(id)]);
    assert_eq!(delete(&c, &[id, 999]).unwrap(), 1);
    assert_eq!(month(&c, "2026-12", t).unwrap().variable, 0);
}

#[test]
fn candidates_need_two_months_about_a_month_apart() {
    let c = db();
    let t = "2026-12-10";
    // 한 달 간격·비슷한 날·비슷한 금액
    spend(&c, t, "2026-11-03", 13_500, "영상 구독");
    spend(&c, t, "2026-12-03", 13_500, "영상 구독 12/03");
    // 금액이 많이 달라도 날짜·이름이 맞으면 varies
    spend(&c, t, "2026-11-20", 40_000, "통신");
    spend(&c, t, "2026-12-05", 61_000, "통신"); // 15일 간격 — 아님
    spend(&c, t, "2026-10-21", 40_000, "전기");
    spend(&c, t, "2026-11-22", 61_000, "전기");
    // 첫 달 한 번뿐
    spend(&c, t, "2026-12-01", 9_900, "음악 구독");
    // 날은 맞지만 한 달에 여러 번(자주 가는 가게)
    for d in ["2026-11-04", "2026-11-18", "2026-12-04"] {
        spend(&c, t, d, 5_000, "커피");
    }
    let got = candidates(&c, t).unwrap();
    let names: Vec<(&str, bool)> = got.iter().map(|x| (x.title.as_str(), x.varies)).collect();
    assert_eq!(names, vec![("영상 구독 12/03", false), ("전기", true)]);
    assert_eq!(got[0].day_of_month, 3);
    // 거절하면 빠진다
    dismiss(&c, &got[0].dismiss_key).unwrap();
    assert_eq!(candidates(&c, t).unwrap().len(), 1);
    // 마지막 것이 45일보다 오래되면 후보가 아니다
    assert!(candidates(&c, "2027-01-10").unwrap().is_empty());
}

#[test]
fn month_end_payments_that_slip_into_the_next_month_still_count() {
    let c = db();
    // 1월 31일 → 3월 2일(2월 말일에서 이틀 밀림), 30일 간격
    spend(&c, "2026-03-05", "2026-01-31", 50_000, "관리비");
    spend(&c, "2026-03-05", "2026-03-02", 50_000, "관리비");
    // 1월 31일 → 2월 24일: 2월 말일에서 나흘 안이지만 24일 간격이라 아님
    spend(&c, "2026-03-05", "2026-01-31", 20_000, "가스");
    spend(&c, "2026-03-05", "2026-02-24", 20_000, "가스");
    let got = candidates(&c, "2026-03-05").unwrap();
    assert_eq!(got.iter().map(|x| x.title.as_str()).collect::<Vec<_>>(), vec!["관리비"]);
}

#[test]
fn recurring_links_past_entries_plans_and_replaces() {
    let c = db();
    let t = "2026-12-10";
    let rent = category_add(&c, "expense", "집").unwrap();
    spend(&c, t, "2026-10-25", 500_000, "월세");
    spend(&c, t, "2026-11-25", 500_000, "월세");
    let r = recurring_add(&c, &RecIn { category: Some("집".into()), ..rec("expense", "월세", 500_000, 25) }, t).unwrap();
    // 지난 내역이 이어지고(10·11월 고정) 그 마지막 달부터 예정을 만든다
    assert_eq!((r.from_month.as_str(), r.next_day.as_deref(), r.count), ("2026-11", Some("2026-12-25"), 2));
    let nov = month(&c, "2026-11", t).unwrap();
    assert_eq!((nov.variable, nov.fixed), (0, 500_000));
    assert!(nov.entries.iter().all(|e| !e.planned && e.category_id.as_ref() == Some(&rent.id)));
    // 12월: 아직 안 지난 예정은 안 센다, 나갈 것 전부엔 든다
    let dec = month(&c, "2026-12", t).unwrap();
    assert_eq!((dec.fixed, dec.fixed_all), (0, 500_000));
    assert!(dec.entries.iter().any(|e| e.planned && e.day == "2026-12-25" && e.id.is_none()));
    // 그날이 지나면 예정대로 나간 것으로 센다
    assert_eq!(month(&c, "2026-12", "2026-12-26").unwrap().fixed, 500_000);
    // 실제가 오면(±5일, 금액 범위 안) 바꿔치기 — 예정은 사라지고 고정 금액은 실제 것으로
    let l = spend(&c, "2026-12-28", "2026-12-27", 510_000, "월세");
    assert_eq!(l.fixed.as_deref(), Some("월세"));
    assert_eq!(l.category, "집");
    let dec = month(&c, "2026-12", "2026-12-28").unwrap();
    assert_eq!((dec.variable, dec.fixed, dec.entries.len()), (0, 510_000, 1));
    assert!(dec.by_day.is_empty(), "고정은 날짜 줄 합계에 안 든다");
    assert_eq!(recurring(&c, "2026-12-28").unwrap()[0].amount, 510_000);
    // 이미 채운 달에 또 오면 잇지 않는다(변동으로)
    assert!(spend(&c, "2026-12-29", "2026-12-28", 510_000, "월세").fixed.is_none());
    // 범위 밖 금액은 잇지 않는다
    assert!(spend(&c, "2027-01-30", "2027-01-25", 900_000, "월세").fixed.is_none());
}

#[test]
fn recurring_due_on_the_31st_falls_on_the_last_day_and_links_across_months() {
    let c = db();
    let r = recurring_add(&c, &RecIn { from_month: Some("2026-01".into()), ..rec("expense", "보험", 30_000, 31) }, "2026-01-05").unwrap();
    assert_eq!(r.next_day.as_deref(), Some("2026-01-31"));
    let feb = month(&c, "2026-02", "2026-03-10").unwrap();
    assert!(feb.entries.iter().any(|e| e.planned && e.day == "2026-02-28"));
    // 1월 말 몫이 2월 2일에 나갔다 — 1월 몫을 채운다(2월 몫은 그대로 예정)
    let l = spend(&c, "2026-02-03", "2026-02-02", 30_000, "보험");
    assert!(l.fixed.is_some());
    let jan = month(&c, "2026-01", "2026-02-03").unwrap();
    assert_eq!((jan.fixed, jan.entries.len()), (0, 0));
    let feb = month(&c, "2026-02", "2026-03-01").unwrap();
    assert_eq!((feb.fixed, feb.entries.len()), (60_000, 2));
}

#[test]
fn stopping_ends_plans_from_that_month_and_deleting_unlinks() {
    let c = db();
    let t = "2026-12-10";
    spend(&c, t, "2026-11-01", 9_900, "구독");
    let r = recurring_add(&c, &rec("expense", "구독", 9_900, 1), t).unwrap();
    assert!(recurring_add(&c, &rec("expense", "구독", 9_900, 1), t).is_err());
    // 12월 몫(1일)은 지나서 센다
    assert_eq!(month(&c, "2026-12", t).unwrap().fixed, 9_900);
    recurring_stop(&c, &r.id, Some("2026-12")).unwrap();
    assert_eq!(month(&c, "2026-12", t).unwrap().fixed_all, 0);
    assert_eq!(month(&c, "2026-11", t).unwrap().fixed, 9_900); // 지난 것은 고정으로 남는다
    assert_eq!(recurring(&c, t).unwrap()[0].next_day, None);
    recurring_stop(&c, &r.id, None).unwrap();
    assert_eq!(month(&c, "2026-12", t).unwrap().fixed, 9_900);
    // 지우면 이어 둔 내역은 변동으로 돌아가고 다시 묻지 않는다
    assert_eq!(recurring_delete(&c, &r.id).unwrap(), 1);
    let nov = month(&c, "2026-11", t).unwrap();
    assert_eq!((nov.variable, nov.fixed), (9_900, 0));
    assert_eq!(month(&c, "2026-12", t).unwrap().fixed_all, 0);
    assert_eq!(dismissed(&c).unwrap(), vec![format!("recurring:{}", match_key("구독"))]);
    // 이름으로 거절해도 같은 꼴로 남는다(말로 넣다가 거절)
    dismiss(&c, "recurring:구독 12/01").unwrap();
    assert_eq!(dismissed(&c).unwrap().len(), 1);
}

#[test]
fn recurring_edit_changes_name_key_and_category() {
    let c = db();
    let t = "2026-12-10";
    category_add(&c, "income", "일").unwrap();
    let r = recurring_add(&c, &rec("income", "월급", 2_000_000, 25), t).unwrap();
    assert!(recurring_edit(&c, &r.id, &RecPatch { title: Some("급여".into()), category: Some("일".into()), ..Default::default() }).unwrap());
    let got = &recurring(&c, t).unwrap()[0];
    assert_eq!((got.title.as_str(), got.category.as_str()), ("급여", "일"));
    assert!(recurring_edit(&c, &r.id, &RecPatch { category: Some("없음".into()), ..Default::default() }).is_err());
    assert!(recurring_edit(&c, &r.id, &RecPatch { day_of_month: Some(32), ..Default::default() }).is_err());
    // 고정 수입: 25일이 지나면 수입으로 센다
    assert_eq!(month(&c, "2026-12", "2026-12-26").unwrap().income, 2_000_000);
    assert_eq!(month(&c, "2026-12", t).unwrap().income, 0);
}

#[test]
fn year_sums_months_average_and_saved_line() {
    let c = db();
    let t = "2026-04-15";
    spend(&c, t, "2026-02-10", 100_000, "가게");
    spend(&c, t, "2026-04-01", 50_000, "가게 둘");
    add(&c, &[item("2026-03-25", "income", 300_000, "용돈")], t, "chat", false).unwrap();
    let y = year(&c, 2026, t).unwrap();
    assert_eq!(y.months.len(), 12);
    assert_eq!((y.spent, y.income, y.saved), (150_000, 300_000, 150_000));
    // 처음 적은 2월부터 이번 달(4월)까지 석 달
    assert_eq!(y.avg_spent, 50_000);
    let line: Vec<i64> = y.months.iter().map(|m| m.saved_total).collect();
    assert_eq!(&line[..5], &[0, -100_000, 200_000, 150_000, 150_000]);
    // 지난 해는 첫 달부터 12월까지, 앞날의 해는 0
    assert_eq!(year(&c, 2026, "2027-01-02").unwrap().avg_spent, 150_000 / 11);
    assert_eq!(year(&c, 2027, t).unwrap().avg_spent, 0);
}

// ── 자산(§13) ────────────────────────────────────────────────────────────────

/// 내역을 적고 적은 때를 정한다(목돈 기준일 당일은 기준 뒤에 적힌 것만 센다)
fn spend_at(c: &Connection, today: &str, day: &str, kind: &str, amount: i64, title: &str, at: &str) {
    let id = add(c, &[item(day, kind, amount, title)], today, "chat", false).unwrap()[0].id.unwrap();
    c.execute("UPDATE ledger_entries SET created_at = ?1 WHERE id = ?2", params![at, id]).unwrap();
}

#[test]
fn cash_is_base_plus_later_entries_and_rebase_starts_over() {
    let c = db();
    let t = "2026-12-08";
    spend_at(&c, t, "2026-11-30", "expense", 5_000, "기준 앞날", "2026-11-30 10:00:00");
    spend_at(&c, t, "2026-12-01", "expense", 3_000, "기준 전에 적음", "2026-12-01 08:00:00");
    asset_set(&c, "cash", 1_000_000, "2026-12-01", t, "2026-12-01 09:00:00").unwrap();
    spend_at(&c, t, "2026-12-01", "expense", 2_000, "기준 뒤에 적음", "2026-12-01 10:00:00");
    spend_at(&c, t, "2026-12-05", "income", 50_000, "용돈", "2026-12-05 08:00:00");
    spend_at(&c, t, "2026-12-06", "expense", -1_000, "환불", "2026-12-06 08:00:00");
    let a = assets(&c, t).unwrap().unwrap();
    assert_eq!((a.total, a.cash, a.invest), (1_049_000, Some(1_049_000), None));
    assert_eq!(a.cash_day.as_deref(), Some("2026-12-01"));
    // 그날 끝의 값: 12월 3일엔 기준일 당일 뒤 것만
    assert_eq!(assets_on(&c, &asset_recs(&c).unwrap(), "2026-12-03", t).unwrap().unwrap().cash, Some(998_000));
    // 다시 적으면 그날이 새 기준 — 그날 기준 전에 적힌 용돈은 이미 잔고에 들었다
    asset_set(&c, "cash", 900_000, "2026-12-05", t, "2026-12-05 12:00:00").unwrap();
    assert_eq!(assets(&c, t).unwrap().unwrap().cash, Some(901_000));
    // 같은 날을 다시 적으면 그 기록을 바꾼다(키 하나)
    asset_set(&c, "cash", 950_000, "2026-12-05", t, "2026-12-05 13:00:00").unwrap();
    assert_eq!(crate::db::settings::with_prefix(&c, crate::db::LEDGER_ASSET_PREFIX).unwrap().len(), 2);
    assert_eq!(assets(&c, t).unwrap().unwrap().cash, Some(951_000));
    // 앞 기준은 그 앞 날들에 그대로 쓴다
    assert_eq!(assets_on(&c, &asset_recs(&c).unwrap(), "2026-12-03", t).unwrap().unwrap().cash, Some(998_000));
}

#[test]
fn cash_counts_passed_fixed_plans_but_not_future_ones() {
    let c = db();
    let t = "2026-12-08";
    asset_set(&c, "cash", 1_000_000, "2026-12-01", t, "2026-12-01 09:00:00").unwrap();
    recurring_add(&c, &rec("expense", "월세", 30_000, 3), t).unwrap();
    recurring_add(&c, &rec("expense", "통신", 7_000, 20), t).unwrap();
    // 3일 예정은 지났으니 나간 것으로, 20일 예정은 아직
    assert_eq!(assets(&c, t).unwrap().unwrap().cash, Some(970_000));
}

#[test]
fn invest_carries_over_and_month_line_starts_at_first_record() {
    let c = db();
    let t = "2026-12-08";
    asset_set(&c, "invest", 3_000_000, "2026-10-15", t, "2026-10-15 09:00:00").unwrap();
    asset_set(&c, "invest", 3_500_000, "2026-12-02", t, "2026-12-02 09:00:00").unwrap();
    asset_set(&c, "cash", 1_000_000, "2026-12-01", t, "2026-12-01 09:00:00").unwrap();
    let y = year(&c, 2026, t).unwrap();
    assert_eq!(y.asset_months.len(), 12);
    assert!(y.asset_months[..9].iter().all(Option::is_none)); // 처음 적은 10월 앞은 빈다
    assert_eq!(&y.asset_months[9..], &[Some(3_000_000), Some(3_000_000), Some(4_500_000)]);
    let a = y.assets.unwrap();
    assert_eq!((a.total, a.cash, a.invest), (4_500_000, Some(1_000_000), Some(3_500_000)));
    assert_eq!((a.cash_day.as_deref(), a.invest_day.as_deref()), (Some("2026-12-01"), Some("2026-12-02")));
    // 지난 해는 그해 끝까지 적은 것이 없어 없다, 앞날의 해도 없다
    let before = year(&c, 2025, t).unwrap();
    assert!(before.assets.is_none() && before.asset_months.iter().all(Option::is_none));
    assert!(year(&c, 2027, t).unwrap().assets.is_none());
    // 한 번도 안 적었으면 없다
    assert!(assets(&db(), t).unwrap().is_none());
}

#[test]
fn asset_set_checks_shape_and_merges_two_devices_same_day() {
    let c = db();
    let t = "2026-12-08";
    assert!(asset_set(&c, "cash", 1, "2026-12-09", t, "x").is_err()); // 앞날
    assert!(asset_set(&c, "cash", -1, t, t, "x").is_err());
    assert!(asset_set(&c, "cash", ASSET_MAX + 1, t, t, "x").is_err());
    assert!(asset_set(&c, "stock", 1, t, t, "x").is_err());
    assert!(asset_set(&c, "invest", 0, "2026-02-30", t, "x").is_err());
    assert!(asset_set(&c, "invest", 0, t, t, "2026-12-08 09:00:00").is_ok()); // 다 팔면 0
    // 다른 기기가 같은 날을 따로 적었다: 나중에 적은 것을 쓰고, 다시 적으면 하나로 합친다
    let rec = |amount: i64, at: &str| serde_json::to_string(&AssetRec { kind: "cash".into(), day: t.into(), amount, at: at.into() }).unwrap();
    crate::db::settings::set(&c, "ledger_asset:a", &rec(100, "2026-12-08 09:00:00")).unwrap();
    crate::db::settings::set(&c, "ledger_asset:b", &rec(200, "2026-12-08 10:00:00")).unwrap();
    crate::db::settings::set(&c, "ledger_asset:c", "망가진 값").unwrap();
    assert_eq!(assets(&c, t).unwrap().unwrap().cash, Some(200));
    asset_set(&c, "cash", 300, t, t, "2026-12-08 11:00:00").unwrap();
    let cash_keys = crate::db::settings::with_prefix(&c, crate::db::LEDGER_ASSET_PREFIX).unwrap().into_iter().filter(|(_, v)| v.contains("\"cash\"")).count();
    assert_eq!(cash_keys, 1);
    assert_eq!(assets(&c, t).unwrap().unwrap().cash, Some(300));
}
