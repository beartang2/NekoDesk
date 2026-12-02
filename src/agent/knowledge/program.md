# 작은 프로그램 만들기

공부 노트를 바탕으로, 사용자가 열어서 만져 볼 작은 프로그램 하나를 만든다. 프로그램은 앱 안의 격리된 워커에서 돈다.

## 만들기 원칙

- 노트에 있는 방법만 구현한다. 화면 글에 노트 밖 수치나 주장을 쓰지 않는다.
- 하나를 보여 준다. 알고리즘·기술이 어떻게 움직이는지 눈으로 보이게 하고, 사용자가 값을 바꾸거나 눌러 볼 수 있게 한다.
- 열자마자 무언가 보인다. 조작하지 않아도 상태가 보인다.
- 화면 글은 한국어로 짧게 쓴다.
- 손가락(포인터)만으로 다 쓸 수 있게 한다. 키보드는 없을 수 있다.
- 좁은 세로 화면과 넓은 창 둘 다에서 쓸 수 있게 크기 바뀜을 처리한다.
- 앱 테마 색(`app.theme`)을 쓴다.
- 무거운 계산은 프레임마다 나눈다. 2초 넘게 답이 없으면 멈춘 것으로 보고 끊는다.
- 쓸 수 있는 것은 아래 `app` 과 JS 표준 기능뿐이다. 필요한 데이터(모양·무늬·값)는 프로그램 안에서 만든다.
- 40,000자를 넘지 않는다. 전에 만든 것과 겹치지 않는다.

## 코드 모양

- 브라우저 워커에서 도는 평범한 JS 한 덩이다. 모듈 문법(`import`·`export`)은 쓰지 않는다.
- 맨 위 코드는 바로 끝나야 한다. 계속 움직이는 것은 `app.frame` 으로 돌린다.
- 없는 것: `window`·`document`·DOM·HTML, 네트워크(`fetch`·`XMLHttpRequest`·`WebSocket`), 저장소(`localStorage`·`indexedDB`), 다른 스크립트 불러오기, `eval`·`new Function`. 열 때마다 처음부터 시작한다.
- 바깥 파일(3D 모델·그림·글꼴·소리)은 못 쓴다. 정점·면·텍스처·값은 계산해 만든다. 글자는 캔버스의 시스템 글꼴로 쓴다.

## `app`

| 이름 | 뜻 |
|---|---|
| `app.size` | `{w, h, dpr}`. 그릴 크기(CSS px)와 배율. 바뀔 수 있으니 쓸 때마다 읽는다 |
| `app.canvas2d()` | 2D 컨텍스트. 배율이 걸려 있어 CSS px 로 그린다. 변환을 처음으로 돌릴 땐 `setTransform(app.size.dpr, 0, 0, app.size.dpr, 0, 0)` |
| `app.webgl()` | WebGL2 컨텍스트. 캔버스는 실제 픽셀 크기(`gl.canvas.width`·`height`). 그리기는 `app.frame` 안에서 한다 |
| `app.frame(fn)` | 프레임마다 `fn(dt)`. `dt` 는 지난 프레임에서 지난 초. 초당 30번까지. 안 보이면 안 부른다 |
| `app.onPointer(fn)` | `{type: "down"·"move"·"up", x, y}`. CSS px. 마우스·손가락 같다 |
| `app.onKey(fn)` | `{type: "down"·"up", key}`. 없을 수 있다 |
| `app.controls(list)` | 앱이 그려 주는 조작 칸. 8개까지. 바꿀 때마다 목록 전체를 다시 준다 |
| `app.onControl(fn)` | `fn(id, value)`. 버튼은 `true` |
| `app.print(text)` | 캔버스 아래 글 칸을 이 글로 바꾼다. 2,000자까지, 글자로만 보인다 |
| `app.onResize(fn)` | 크기가 바뀌면 `fn({w, h, dpr})`. 캔버스는 이미 새 크기다(2D 배율도 다시 걸려 있다) |
| `app.theme` | `{dark, fg, bg, accent}`. CSS 색 글 |

- 2D 와 WebGL 중 하나만 쓴다.
- 조작 칸 하나의 모양(`id` 와 `label` 은 40자까지):
  - `{id, kind: "button", label}`
  - `{id, kind: "slider", label, min, max, step, value}`
  - `{id, kind: "toggle", label, value}`
  - `{id, kind: "select", label, options, value}` — `options` 는 글 목록
  - `{id, kind: "text", label, value}` — 한 줄 입력
- 셰이더 컴파일·연결이 실패하면 `compileShader`·`linkProgram` 이 로그를 담은 예외를 던진다.

## 고치기 원칙

- 보고된 오류만 고친다. 프로그램이 보여 주려던 것과 기능은 그대로 둔다.
- 너무 크거나 무거우면 줄이거나 가볍게 한다.
- WebGL 을 못 쓰는 기기면 2D 로 바꿔도 된다.
- 고친 코드 전체를 낸다.
