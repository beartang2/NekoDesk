# 모듈화 후보 파일 목록 (2026-12-18 조사, 코드는 바꾸지 않음)

기준: 추적 중인 소스 파일의 줄 수(시험·`.d.ts`·생성물 제외)와 최근 21일 커밋 수(변경 빈도). 크고 자주 바뀌는 파일이 충돌과 실수의 원인이 된다
(2026-12-18 하루에 `neko-engine.js` 커밋 충돌로 도트 렌더·눈 색 변경이 되돌려진 일이 두 번 있었다: 280b981, 3665670).
구조 판단은 함수·훅 개수와 최상위 이름을 본 것이고, App.tsx·RightPanel.tsx·llm-client.ts·lib.rs 는 전체를 읽지는 않았다(분리선은 착수 때 확인).

## 1순위 — 크고 자주 바뀜

1. `src/neko/engine/neko-engine.js` — 10,373줄, 21일 동안 112 커밋(전체 1위). `createNeko` 클로저 하나, 섹션 85개, `defineActivity` 47개.
   분리선(대략): 활동 도우미와 활동 47개 약 3,800줄(3361~7195행) · 날기(날개·낙하산·제트팩·풍선·착지) 약 1,400줄(7195~8589행) ·
   몸 그리기(실루엣·털 길이·털 무늬·꼬리) 약 1,150줄(1203~2352행) · 가구·캣타워·가장자리·다른 장소로 가기 약 1,100줄(9249~10373행) ·
   한 스텝·상태 전환·합성·옷·물기 약 2,100줄. 이미 분리된 모듈 12개(decor-draw, snowman, weather-play, fly-rig, pixel-render, wear-cut …)가 본보기.
   어려운 점: 클로저 상태(S·ctx·floorY·cat·effects·PIX)를 환경 객체로 넘겨야 함, 같은 장면 캡처가 픽셀 단위로 같은지 보는 안전망이 먼저 필요, 동시 편집 충돌.
2. `src-tauri/src/lib.rs` — 1,738줄, 52 커밋. `mod` 30여 개 선언 + 상태 구조체 + 앱 조립 사이에 창 부팅·크기 맞춤 코드(boot_*, grow_after, settle_main_window,
   apply_main_min, fit_min_frame, refit_on_screen, keep_size_across_screens …)가 섞여 있다. 분리: 창 부팅·크기 맞춤은 `window_boot.rs`·`window_fit.rs`, lib.rs 는 조립만.
3. `src/App.tsx` — 1,391줄, 46 커밋. export 2개에 `useState/useEffect` 49개: 거대한 컴포넌트. 분리: 창 부팅·동기화·단축키·모달 라우팅을 훅과 하위 컴포넌트로.
4. `src/agent/tool-registry.ts` — 1,613줄, 36 커밋. 도구 62개가 한 객체에 있다. 분리: 도메인별 파일(파일·웹·달력·가계부·음악·네코·exec·그림 …) + 합치는 index.
5. `src-tauri/src/neko_screen.rs` — 2,701줄, 22 커밋. 함수 130개, 도메인이 섞임: 선물·파일 끌기와 놓기(gift_drag, gift_drop, file_drag_step, decor_*) ·
   발판·창 타기(perch_*, ride_*, hold_perch, send_perches) · 창 만들기·동기화(create, create_decor, sync, start_poller, follow_owner, space_changed) ·
   가장자리·건너기(cross, beyond, walk_to, move_to) · 뒤 화면 읽기(backdrop*). 분리: `neko_screen/{gift,perch,window,cross,backdrop}.rs`.

## 2순위 — 크지만 변경 빈도는 중간

6. `src/components/RightPanel.tsx` — 1,602줄(훅 38개, 함수 23개) + `RightPanel.css` 1,365줄.
7. `src/agent/llm-client.ts` 1,269줄(export 27, 함수 35) · `src/hooks/useAgentLoop.ts` 1,226줄(export 29) · `src/agent/agent-loop.ts` 1,085줄 — 에이전트 루프 계열. 시스템 프롬프트·클라이언트·태그 처리·루프 상태가 섞였을 가능성(착수 때 확인).
8. CSS: `src/App.css` 2,181줄(규칙 326개, 20 커밋) · `RightPanel.css` 1,365줄 · `SettingsModal.css` 1,294줄 — 컴포넌트별 CSS 로 나누기.
9. `src/neko/NekoScreen.tsx` 618줄(25 커밋) — 크기는 작지만 변경이 잦아 충돌 지점(FORWARD 목록 등).

## 3순위 — 크지만 변경이 드묾(급하지 않음)

- Rust: `db/ledger.rs` 1,339줄(명령 22) · `apple_cal.rs` 1,296줄(명령 15) · `sync/mod.rs` 1,113줄 · `http/news.rs` 958줄 · `capture.rs` 913줄 · `sync/run.rs` 865줄 · `db/mod.rs` 788줄.
- TS: `src/agent/walk.ts` 771줄 · `neko-mind.ts` 693줄 · `CaptureOverlay.tsx` 672줄.
- 대상 아님: `src-tauri/src/sync/tests.rs`(1,408줄, 시험 파일).

## 순서 제안

1. 새 코드는 별도 모듈에 넣고 큰 파일에는 호출 지점만 둔다(지금부터, 증가 멈춤).
2. `neko-engine.js` 분리를 먼저 — 안전망(장면 캡처 비교) → 순수 그리기 → 날기 → 활동 가족별. 다른 세션이 쉬는 때에 한 세션이 맡는다.
3. 그다음 `lib.rs`·`neko_screen.rs`(Rust), `tool-registry.ts`·`App.tsx`(TS).
