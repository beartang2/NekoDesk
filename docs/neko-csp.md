# 앱 웹뷰의 CSP 와 답변 속 원격 이미지

앱 화면(웹뷰)에는 모델이 쓴 글과 밖에서 가져온 글이 그대로 그려진다. 그 글이 화면을 통해 밖으로 무언가를 내보내지 못하게 두 겹으로 막는다.

1. 마크다운 렌더러가 원격 이미지를 불러오지 않는다(`src/lib/markdown.tsx`의 `MD_SAFE`).
2. 빌드된 앱의 모든 창에 CSP 가 걸린다(`src-tauri/tauri.conf.json`의 `app.security.csp`).

지켜야 할 선은 `src/lib/csp.test.ts`, `src/lib/markdown.test.tsx`, `src/lib/pyBox.test.ts`가 잡는다.

## 1. 마크다운

마크다운을 그리는 곳은 넷이고 모두 `MD_SAFE`를 쓴다: 답변 본문, 접힌 요약 두 곳(`src/App.tsx`), 업데이트 노트(`src/components/Update.tsx`).

- 이미지: `data:image/…`·`blob:`만 그린다. 그 밖의 주소(http·https 등)는 그림을 불러오지 않고, 대체 글(없으면 "그림")을 링크로 보인다. 누르면 기본 브라우저에서 열린다 — 볼지 말지는 사용자가 정한다.
- 링크: 앱 창 안에서 열리지 않는다. 눌렀을 때만 `open_external_url`(Rust)로 기본 브라우저에 넘긴다.

답변의 SVG 코드 블록은 앱이 `data:` 그림으로 바꿔 그리므로 그대로 보인다.

## 2. CSP

```
default-src 'self';
script-src 'self' 'wasm-unsafe-eval';
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:;
connect-src 'self' ipc: http://ipc.localhost data: https: http:;
worker-src blob:;
frame-src 'none';
object-src 'none';
base-uri 'self';
form-action 'none'
```

창은 전부 `index.html` 하나를 쓰므로(main·quick·viewer·glow·neko-screen·neko-customize·neko-gifts·capture-N, 폰 화면) 같은 정책이 걸린다.

| 앱이 쓰는 것 | 어디서 | 허용하는 지시어 |
|---|---|---|
| 앱 스크립트 묶음(`/assets/*.js`), `pyframe.js` | 모든 창 | `script-src 'self'` |
| `index.html`의 인라인 스크립트 하나(테마 미리 적용) | 모든 창 | Tauri 가 빌드 때 해시를 `script-src`에 덧붙인다 |
| Tauri 초기화 스크립트 | 모든 창 | Tauri 가 nonce·해시를 덧붙인다 |
| 스타일시트, React 의 `style` 속성 | 모든 창 | `style-src 'self' 'unsafe-inline'` |
| 앱 그림, 캡처·첨부·SVG 변환 그림(`data:`), 그림판·미리보기(`blob:`) | 대화, 뷰어, 네코 방 | `img-src 'self' data: blob:` |
| Rust 호출(invoke·이벤트) | 모든 창 | `connect-src ipc: http://ipc.localhost` |
| 로컬·원격 LLM 서버(사용자가 정한 주소, 스트리밍 포함) | 대화 | `connect-src https: http:` |
| MCP http-sse 서버(사용자가 정한 주소) | 도구 | `connect-src https: http:` |
| 파일 올리기 도구(`file.upload`, 사용자가 승인한 주소) | 도구 | `connect-src https: http:` |
| 업데이트 노트(GitHub 릴리스 API) | 설정 | `connect-src https:` |
| `fetch(data:…)`로 그림을 바이트로 바꾸기 | 산책, 도구, 빠른 창, 네코 화면 | `connect-src data:` |
| Claude | — | 웹뷰가 직접 부르지 않는다(Rust 가 대신 보낸다) |
| 폰 파이썬: 숨은 틀(`srcdoc`) | 폰 | `frame-src`에 걸리지 않는다(주소가 없는 틀). 부모 CSP 를 물려받고 제 `<meta>` CSP 를 더 건다 |
| 폰 파이썬: 틀 스크립트 `pyframe.js`, Pyodide 모듈(`/pyodide/*.mjs`) | 폰 | `script-src 'self'` |
| 폰 파이썬: 워커 | 폰 | `worker-src blob:` |
| 폰 파이썬: WebAssembly | 폰 | `script-src 'wasm-unsafe-eval'` |
| 폰 파이썬: wasm·표준 라이브러리·잠금 파일 읽기 | 폰 | `connect-src 'self'`(앱이 읽어 틀에 건넨다. 틀 안은 `connect-src 'none'`) |
| 산책 지도 | 폰·맥 | Rust 가 MapKit 으로 지도를 PNG 로 구워 `data:`로 건넨다(웹뷰는 지도 서버를 부르지 않는다). `img-src data:` |
| QR 카메라 미리보기 | 폰 | 주소가 아니라 스트림 객체라 CSP 와 무관 |
| 글꼴 | 모든 창 | 시스템 글꼴만 쓴다(웹 글꼴 없음). `default-src 'self'` |
| 플러그인이 띄우는 화면 | — | 없다(대화 상자·공유 시트는 네이티브) |

쓰지 않아서 닫아 둔 것: 밖의 스크립트·인라인 스크립트·`eval`, 밖의 그림, 밖의 페이지를 넣는 틀, `<object>`·`<embed>`, 폼 보내기, `<base>` 바꾸기, 웹소켓(`ws:`·`wss:`), 웹 글꼴, 밖의 미디어.

### 왜 이렇게 됐나

- **`connect-src`가 넓다.** LLM 서버·MCP·올리기 주소는 사용자가 정하고, Tailscale 처럼 숫자 주소의 http 도 쓴다. CSP 로는 그 범위를 좁혀 적을 수 없다. 대신 글만으로 요청을 만드는 길(그림·틀·폼·object)은 다른 지시어로 전부 닫혀 있고, `connect-src`를 쓰려면 스크립트를 돌려야 하는데 `script-src`가 앱 파일만 허락한다. 더 조이려면 이 요청들을 Rust 로 옮기면 된다(Claude 는 이미 그렇다).
  모델 요청은 코드가 한 번 더 막는다: `llmFetch`(src/agent/llm-transport.ts)는 맥 밖 평문 http 주소(loopback·Tailscale 빼고)로 대화를 보내지 않는다. 외부 프로필에서 '암호화 없이 보내기'(맥만, 기본 꺼짐)를 켠 주소만 보낸다 — 프로필은 기기에만 있고 맞추지 않으며, 폰은 켠 값이 있어도 막는다.
  맥 앱은 `NSAllowsArbitraryLoadsInWebContent`(src-tauri/Info.plist)를 켠다: 없으면 ATS 가 웹뷰의 평문 http 요청을 모두 막아(-1022) 스위치를 켜도 연결이 안 됐다(2026-12-14). 어느 주소로 보낼지는 위의 코드가 정한다. 폰(Info.ios.plist)은 그대로.
- **`'wasm-unsafe-eval'`.** 폰 파이썬(Pyodide)에 필요하다. WebAssembly 컴파일만 허락하고 글자를 코드로 돌리는 `eval`은 여전히 막힌다.
- **`style-src 'unsafe-inline'`.** React 가 `style` 속성을 쓴다. Tauri 는 `style-src`에도 nonce 를 덧붙이는데, 그러면 브라우저가 `'unsafe-inline'`을 무시한다. 그래서 `dangerousDisableAssetCspModification: ["style-src"]`로 `style-src`만 손대지 않게 했다. `script-src`는 Tauri 가 그대로 관리한다.
- **`script-src`에 `data:`·`blob:`가 없다.** 폰 파이썬이 예전에는 인라인 스크립트와 blob 모듈을 썼다. 틀 스크립트를 `public/pyframe.js`로 빼고, 워커가 Pyodide 모듈을 앱 주소에서 바로 들여오게 바꿨다.

### 개발 모드

`tauri dev`는 Vite 개발 서버 화면을 그대로 띄우고 CSP 를 걸지 않는다(Tauri 는 빌드된 앱의 HTML 에만 CSP 를 넣는다). 그래서 `devCsp`는 두지 않았다. CSP 가 기능을 막는지는 빌드한 앱에서 확인한다.

### 고칠 때

- 새 창도 `index.html`을 쓰면 따로 할 일이 없다.
- 웹뷰에서 새로 밖을 부르는 코드를 넣으면 이 표와 `csp.test.ts`를 같이 고친다. 가능하면 Rust 로 보낸다.
- 지시어를 넓히기 전에, 같은 일을 앱 파일·`data:`·Rust 호출로 할 수 있는지 먼저 본다.
