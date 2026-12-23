# 채팅에서 만든 파일 — 카드와 실험 탭

2026-12-09. 상태: 구현됨, 실제 앱 확인 전. 사용자 결정(2026-12-09):
- 네코가 채팅에서 만든 파일을 채팅 카드로 보여 준다(맥·폰).
- 만든 프로그램은 네코가 골라 실험 탭에 넣는다.

사용자 결정(2026-12-10, 실험 HTML 카드가 미리보기에서 제대로 안 나오고 실험 탭에 넣는 길이 없었다):
- HTML 은 맥·폰 둘 다 앱 안에서 격리 실행한다. 스크립트는 돌고, 바깥 연결과 앱 자료·Tauri 호출은 막는다(§2.3).
- 실험 탭 넣기는 버튼 없이, 폰 네코도 고를 수 있게(§2.2). 넣을지는 모델이 정한다.

## 0. 한눈에

- 코드 실행(`code.exec`)이 새로 만든 그림 아닌 파일(html·csv·txt·pdf …)은 답 밑에 파일 카드로 붙는다.
- 카드의 모양과 여는 길은 오피스 문서 카드(`docs/neko-office-docs.md` §10.3)와 같다. 그림은 지금처럼 채팅에 그대로 뜬다.
- 파일 본문은 대화와 같이 저장되고, 동기화로 폰에도 간다. 폰에서도 카드를 눌러 연다.
- 돌려 볼 수 있는 프로그램이면 네코가 `program.add` 로 선물함 '실험' 탭에 넣는다.
  - 넣을지는 모델이 정한다. 빈도·비중·강제는 없다.
  - 사용자가 "넣어 줘"라고 해도 된다.
- 시스템 프롬프트는 그대로다. 코드 실행 설명은 출력 폴더 안내를 카드 안내로 바꾸기만 했고, 전보다 길지 않다.

## 1. 파일 카드

### 1.1 줍기

- **맥:** `exec::collect_made_files`
  - 이번 실행 중에 실행 폴더(한 겹)에 생기거나 바뀐 파일만 줍는다. 숨은 파일·폴더는 뺀다.
  - 그림(png·jpg·webp·svg)은 뺀다. 지금처럼 채팅에 그림으로 뜬다.
  - 이번에 만든 그림과 이름이 같은 파일도 뺀다. `neko_draw.save` 가 그림 옆에 남기는 그린 코드(.py)다.
  - 최근 것부터 8개까지 줍는다.
- **폰:** `lib/pyBox` 워커가 같은 규칙으로 줍는다. 종류는 앱이 이름으로 정하고, 워커가 준 꼴은 검사한다(`madeFiles`).
- 결과 `CodeExecResult.files`: `{ name, mime, size, data(data URL), path }`.
- 한계(ponytail): 한 겹만 본다. 하위 폴더, `/tmp`, 절대 경로로 딴 데 쓴 파일은 카드가 안 된다.

### 1.2 모델에게 가는 것

- 루프(`agent-loop` runCall)가 본문을 `step.madeFiles` 로 옮긴다. 결과에는 이름만 남기고, 요약에 한 줄을 붙인다:
  - 카드가 된 파일: "만든 파일(답 밑에 카드로 붙는다): 이름…"
  - 상한을 넘은 파일: "카드로 못 붙인 큰 파일(1MB 넘음): 경로…"
- 지난 차례의 대화 기록에도 이름 한 줄만 간다("네가 만든 파일 — 채팅에 카드로 붙어 있다"). 본문은 다시 싣지 않는다.
- 저장하는 단계 기록(meta)에도 본문을 안 남긴다.

### 1.3 저장·동기화와 크기

| 무엇 | 한도 |
|---|---|
| 카드 하나 | 1MB(1,000,000바이트). 넘으면 카드 없이 모델에게 경로만(맥) |
| 한 번 실행 | 8개 |
| 한 답의 저장 | 그림과 같이 2MB 예산(`serializeAttachments`). 넘치면 그 파일은 본문 없는 카드로 남는다 |
| 다른 기기로 | 말 한 건이 700KB 를 넘으면 동기화가 큰 본문부터 비운다(`sync::shrink`). 대략 한 답의 파일 합이 500KB 안이면 폰에도 본문이 간다 |

- 본문은 답 메시지의 첨부(`AttachedFile.data`)로 저장한다. 대화와 같이 암호문으로 동기화된다.
- 본문이 빈 카드는 "만든 기기에서 볼 수 있습니다"로 자리만 보이고 누를 수 없다.

### 1.4 열기

- **HTML(맥·폰):** 격리 보기(§2.3)로 연다. 맥은 따로 뜨는 보기 창, 폰은 앱 안의 장(`PhoneViewer`).
  - 처음(f944cde)엔 폰은 `sandbox=""` 틀 + `HTML_GUARD`, 맥은 `qlmanage` 였다. 둘 다 스크립트가 안 돌아 실험이 제대로 안 나왔다(사용자 2026-12-10).
- **그 밖:** 본문을 원래 이름으로 임시 폴더에 풀어 기기 훑어보기로 연다(맥 `qlmanage` — 명령 `made_preview`, 앱 밖 프로세스, 폰 QLPreviewController).
- 훑어보기를 못 띄우면 글 종류 파일은 지금 뷰어의 글 보기(글자로만)로 연다.

## 2. 실험 탭에 넣기 — `program.add`

- 큰 모델(Claude, 또는 서버가 알려 준 파라미터 수가 20B 이상 — `isBigModel`)일 때만 보인다(맥·폰). 넣을지는 모델이 정한다 — 빈도·비중·규칙 없음, 버튼 없음.
- 인자: `title`, `about`, `how`, `file`(이번 대화에서 만든 HTML 파일 이름), 맥만 `code`.
  - 폰은 설명·칸에서 `code` 를 뺀다(상자는 맥에서만 — §11 의 11 그대로). 폰 설명은 맥보다 짧고, 맥 설명은 그대로다. 시스템 프롬프트·예시 없음.
- 둘 다 실험 탭이 꽉 찼으면(30개, `PROGRAM_MAX`) 알리고 안 넣는다.

### 2.1 상자 JS(`code`, 맥)

- `code` 도 `file` 도 없이 부르면 쓰는 법을 돌려준다(`program.md` 의 코드 모양·`app` 설명). 산책의 공부 원칙·고치기 원칙은 뺀다.
- 산책 실험과 같은 확인 단계(`progBox.checkProgram`, §5.1)로 돌려 본다. 오류면 넣지 않고 그 보고(`checkReport`)를 오류로 돌려준다 — 대화의 모델이 고쳐 다시 부른다.
- 통과하면 산책 실험과 같은 꼴(`GiftProgram`)로 넣는다. 공부 글·출처는 빈 칸이다.

### 2.2 HTML 실험(`file`, 맥·폰)

- 이 도구를 부른 대화(답을 쓰는 중인 대화, 아니면 열린 대화)에서 그 이름의 HTML 파일을 최근 것부터 찾는다: 이번 답의 단계(`madeFiles`), 지난 답의 파일 카드(첨부의 `data`).
- 못 찾으면, 동기화로 본문이 빠졌으면(만든 기기에서 넣어야 한다), 600KB(`PROG_HTML_MAX`, UTF-8)를 넘으면 넣지 않고 까닭을 돌려준다.
- 본문은 맞추는 설정 `proghtml:<선물 id>` 에 따로 둔다(먼저 쓴다), 선물 칸은 `program: { html: true, code: "" … }`.
  - 선물 배열(`neko_gifts`)은 고칠 때마다 통째로 다시 쓰여, 큰 본문을 거기 두지 않는다. 동기화도 한 건씩(마이그레이션 29 — 산책 기록·지식 노트·일기와 같은 접두 방식).
  - 크기: 맞추는 설정 한 건(암호문 base64)이 서버 한 건 1MB 에 들게 600KB. 채팅 카드(하나 1MB)는 메시지 동기화에서 700KB 넘으면 본문이 빠지지만, 실험 본문은 빠지지 않고 폰까지 간다.
  - 버리면 본문 키도 지운다(`prog_html_remove` — 그 접두의 키만, 지움도 동기화된다).
- 실험 탭에서 누르면 맥·폰 둘 다 실행(격리 보기)과 조작 글이 있다. 본문이 아직 이 기기에 안 왔으면 그 말 한 줄을 글 보기로.
- 옛 버전은 `html` 칸을 모르고 코드가 비어 이 선물을 보통 물건(기본 모양)으로 읽는다 — 맥·폰을 같이 올린다.

### 2.3 격리 보기(`nekoexp://`, 맥·폰 같은 방식)

- 화면이 본문을 Rust 에 맡기면(`exp_stage`, 1MB 까지, 메모리에 최근 6개) 표를 받고, `nekoexp://localhost/<표>` 를 `sandbox="allow-scripts"` 틀(`ExpFrame`)로 띄운다(`src/lib/expView.ts`, `src-tauri/src/exp_view.rs`).
- 다른 출처라 앱 CSP(`script-src 'self'`)가 물려 내려가지 않는다 — `srcdoc`·`blob:`·`data:` 틀은 물려받아 인라인 스크립트가 안 돌았다(`docs/neko-program-gift.md` §4.1).
- 그 문서의 CSP(응답 머리): `default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob: data:; style-src 'unsafe-inline' data:; img-src data: blob:; media-src data: blob:; font-src data:; worker-src blob:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'; sandbox allow-scripts`. 바깥 연결·바깥 스크립트·바깥 그림·폼·틀 안 틀이 없다.
- 틀: `allow-same-origin`·팝업·폼·위 창 이동 없음, 권한(`allow`) 없음, `referrerpolicy=no-referrer`. 출처가 비어(opaque) 앱 저장소·쿠키에 못 닿는다.
- 앱 CSP 의 `frame-src` 는 `'none'` → `nekoexp:` — 이 출처만 틀에 든다.
- 이동 문지기: 틀이 스스로 바깥 주소로 옮겨 가는 것(`location.href = …`)은 frame-src 로 안 막혔다(실기 — example.com 이 틀에 떴다). 웹뷰의 이동 판정은 맨 위 문서·틀 모두 앱에 묻는다(wry `decidePolicyForNavigationAction`). 앱 플러그인 `nav-guard`(`exp_view::nav_allowed`)가 모든 웹뷰에서 바깥 http(s) 이동을 거절한다 — 그 밖의 체계(tauri:·nekoexp:·about:srcdoc·data:·blob:)와 Windows·Android 앱 출처(tauri.localhost), 개발 서버(개발 빌드의 localhost)만. 앱은 바깥 주소로 옮겨 가는 일이 없다(링크는 `open_external_url` 로 기본 브라우저). 막으면 로그(target nav)에 체계만 남긴다.
- Tauri 호출 통로: Tauri 는 사용자 주소 체계를 앱 출처(local)로 치지만, 호출 열쇠(`__TAURI_INVOKE_KEY__`)와 `__TAURI_INTERNALS__` 는 맨 위 문서에만 심는다(tauri 2.11 의 초기화 스크립트가 모두 main frame only). 틀 속 문서는 열쇠가 없어 `webkit.messageHandlers.ipc` 로 보내도 버려진다. 그래서 이 문서를 창의 맨 위 문서로는 절대 띄우지 않는다(그러면 열쇠가 심긴다) — 늘 앱 화면 안의 틀로만.
- 멈춤: WKWebView 는 다른 출처 틀도 앱 화면과 같은 웹 프로세스·스레드에서 돌린다(사이트 격리가 기본이 아니다). 그래서
  - **맥:** 따로 뜨는 보기 창 `neko-exp`(`ExpWindow` — 창 하나에 틀 하나, 실험 이름이 제목)에서 연다. 무한 반복이면 그 창만 멈추고, 닫으면 끝난다. 새 창은 localStorage, 떠 있는 창은 `exp-open` 알림으로 받는다(실행 창 `neko-program` 과 같은 길, 권한은 `capabilities/program.json`).
  - **폰:** 창이 하나라 앱 안의 장(`PhoneViewer`)에서 연다. 무한 반복 HTML 이면 앱 화면이 멈출 수 있다 — 고를 길은 §4.

### 2.4 맥 실기(개발 앱, 2026-12-10, 사용자와 — 앱을 켜면 점검 HTML 을 보기 창에 띄우는 임시 줄로, 커밋 안 함)

| 점검 | 결과 |
|---|---|
| 스크립트·캔버스 | 돈다 |
| 틀의 `__TAURI_INTERNALS__`·`__TAURI__` | undefined |
| 출처 | null(opaque) |
| 부모 창 읽기·localStorage | 막힘(SecurityError) |
| 쿠키 | 막힘 |
| `webkit.messageHandlers.ipc` 로 보낸 호출 | 앱이 거절("missing field `__TAURI_INVOKE_KEY__`") |
| 바깥 그림·`fetch https`·`ipc://` fetch | 막힘 |
| 바깥 주소로 옮겨 가기 | 처음엔 옮겨 갔다 → 문지기를 넣고 막힘(로그 "바깥 주소로 옮겨 가려 해서 막았다") |
| 새 창(`window.open`) | 막힘 |
| 무한 반복 | 보기 창만 멈추고 메인 창은 그대로, 보기 창은 닫힌다 |

### 2.5 실험의 저장 버튼(사용자 승인 2026-12-22)

- 증상: 실험의 `<a download>` 저장 버튼을 눌러도 아무 일이 없었다. 앱에 다운로드 처리기가 없어 wry 가 그 이동을 취소한다(WKWebView 로 재현).
- 틀에 `allow-downloads` 를 주지 않는다. 내보낼 때 본문의 doctype 뒤에 다리(`src-tauri/src/exp_save.js`)를 심는다 — 이미 저장된 실험에도 듣고, 저장된 본문은 그대로다.
  - 다리는 `<a download>` 의 click(화면에 안 붙인 것, `dispatchEvent` 포함)을 받아 `blob:`·`data:` 본문을 앱에 보낸다. 실험과 같은 자리의 코드라 다리의 검사는 믿지 않는다.
- 앱(`ExpFrame`)이 보는 것: 보낸 창이 그 틀인지, 방금 눌렀는지(`navigator.userActivation` — 웹뷰가 부모 문서에 적어 틀이 못 꾸민다), 앞 저장에서 5.5초가 지났는지, 크기.
  - 웹뷰는 한 번 누른 것을 5초 동안 친다. 그보다 길게 쉬어 한 번 누른 것으로 두 개가 저장되지 않는다.
  - 앱 화면을 누른 것(실험 열기, 알림의 버튼)도 같은 신호를 켠다. 그 뒤 5.5초도 쉰다.
  - 한계: 저장 버튼을 눌렀는지, 실험의 다른 곳을 눌렀는지는 가르지 못한다.
- Rust(`exp_save`)가 보는 것: 20MB, 형식(svg·png·jpg·gif·webp·txt·csv·json·md)과 본문이 맞는지, svg 에 그리는 태그만 있고 스크립트·바깥 주소·`foreignObject` 가 없는지, 이름(폴더·숨김 점·제어 문자·글 방향 문자·길이). 새 파일로만 쓰고 같은 이름은 번호를 붙인다.
- 맥은 `exp_save` 로 `~/Downloads`, 폰은 `exp_share` 로 공유 창(그림판과 같은 길). 결과와 거절은 틀 위에 한 줄로 알린다.
- 시험: Rust `exp_save::tests`, `src/components/ExpFrame.save.test.tsx`(앱 쪽 확인과 다리).

## 3. 시험

- **Rust:** `collects_made_non_image_files` — 이번 것만, 숨은 파일·그림·그린 코드는 빼고, 상한을 넘으면 본문 없이 경로.
- **Rust:** `exp_view::serves_staged_pages_with_their_own_locked_down_csp` — 맡긴 본문, CSP 머리(스크립트 됨·바깥 연결·폼·틀 없음·sandbox, 'self'·http(s)·allow-same-origin 없음), 모르는 표·밀려난 표, 큰 본문. `exp_view::the_gatekeeper_only_lets_in_app_addresses_through` — 앱 안 주소만, 바깥 http(s)·배포판의 localhost 는 막힘.
- **루프:** `src/agent/madeFiles.test.ts` — 본문은 step 에만, 결과·요약엔 이름. 도구 설명에 출력 폴더가 없고 전보다 길지 않다.
- **저장·카드:** `src/hooks/madeFiles.test.tsx`
  - 저장 예산, meta 에 본문 없음, 모델엔 이름 한 줄.
  - 카드를 누르면 훑어보기(HTML 은 격리 보기 창), 본문이 비면 자리만.
  - 폰 워커 목록 검사.
- **폰:** `src/components/madeOpen.phone.test.tsx` — HTML 은 nekoexp:// sandbox 틀(srcdoc 없음, 따로 뜨는 창 없음), 나머지는 훑어보기.
- **격리 보기:** `src/lib/expView.test.tsx` — 틀 속성, 맥 보기 창(맡기기·띄우기·알림·바꿔 달기·망가진 알림), HTML 실험 칸·열기·본문 없음·버리면 본문 지움. `src/lib/csp.test.ts` — 앱 frame-src 는 nekoexp: 만.
- **실험 넣기:** `src/agent/program-add.test.ts` — 쓰는 법, 넣음, 확인 실패, 꽉 참, 큰 모델만(맥·폰), HTML 파일(맥·폰·이번 답·없음·본문 빠짐·너무 큼·꽉 참·폰은 code 안 받음).
- **실험 탭:** `src/neko/ProgramTab.test.tsx` — 폰의 HTML 실험은 실행과 조작 글이 있다.

## 4. 확인 못 한 것

- 실제 앱에서 카드 모양과 훑어보기 창. 맥 qlmanage 와 폰 Quick Look 이 CSV·PDF 를 어떻게 그리는지.
- 실제 Claude 가 `program.add` 를 언제 부르는지, 쓰는 법을 읽고 상자 꼴로 잘 쓰는지, HTML 파일을 `file` 로 넣는지.
- 맥 배포판: 개발 앱에서만 봤다(배포판은 앱 출처가 tauri:// — 같은 규칙).
- 폰 실기(메인이 병합 뒤): 격리 틀에서 HTML 스크립트가 도는지, 틀에 `__TAURI_INTERNALS__` 가 없고 `webkit.messageHandlers.ipc` 로 보내도 Tauri 가 안 받는지, 바깥 주소로 옮겨 가거나(문지기) 연결하지 못하는지, 실험 탭 동기화(본문이 폰에 오는지), 폰 HTML 실험 넣기(`program.add` file).
- 실험의 저장 버튼(§2.5): 실제 앱과 폰 공유 창에서는 안 눌러 봤다.
- 폰의 무한 반복 HTML — 고를 길:
  1. 그대로(지금): 앱 안 장의 틀. 멈추면 앱을 다시 띄워야 한다.
  2. 따로 된 웹뷰(네이티브): 실험만 새 WKWebView(다른 웹 프로세스 — 같은 앱 웹 프로세스와 안 묶이게)로 띄워 장처럼 덮는다. 멈춰도 닫으면 끝난다. iOS 코드(objc2)와 Tauri 바깥 웹뷰라 IPC 가 아예 없다.
  3. 틀 안 감시: 틀 속 문서에 심을 수 없는 길이라(같은 스레드가 멈추면 감시도 멈춘다) 고르지 않는다.
