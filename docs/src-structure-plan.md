# src 폴더 구조 계획

2026-12-24 작성. 같은 날 A 단계 11걸음(파일 94개, 커밋 6f82b441 ~ 4da05546)과 B 단계 10걸음(파일 123개, 커밋 43b59672 ~ 935496d8)을 옮겼다. 걸음마다 한 커밋이다. B10(`neko/xmas`)은 철이 지난 뒤로 미뤘다(사용자 결정). C1 `agent/loop`·C2 `agent/llm`·C4 `agent/tools`(파일 57개, 커밋 d8b14a9d ~ 2df84649)를 옮겼고, "정해야 할 것" 2번이 "`agent` 밑에 둔다"로 정해져(사용자 결정) C3 `agent/walk`(15개, af44378b)와 D2 `agent/mind`(24개, a37b5440)도 옮겼다. C5 `neko/self`와 D1 `neko/giftbox`는 아직 옮기지 않았다. 원격의 복셀 작업이 `src/agent/walk/voxel-draw.ts`를 새로 만들었다(C3과 같은 폴더). `neko/usePixel`은 지웠다(사용자 결정).

확인한 것: A 단계는 걸음마다 경로 다시 풀기·`tsc`·딸린 테스트, 끝에 전체 테스트와 `vite build`. B 단계는 걸음마다 경로 다시 풀기·`tsc`·전체 테스트(2,914건 통과), 끝에 `vite build`. C1·C2·C3·C4·D2도 걸음마다 경로 다시 풀기·`tsc`·전체 테스트(2,926건 통과), 끝에 `vite build`. 기기 부하가 클 때 전체 테스트가 돌 때마다 다른 테스트 한두 개씩 떨어져서, C3부터는 `--maxWorkers=4`로 돌렸다. `qa/` 안의 `/src/…` 경로 9개는 모두 있는 파일을 가리킨다. `npm run qa:neko`는 Playwright가 깔려 있지 않아 돌리지 못했다. 실제 앱을 띄워 보지는 않았다.

## 한 줄 요약

지금의 네 층(`agent`, `neko`, `components`, `lib`)은 그대로 두고 그 안에 기능별 하위 폴더를 만든다. 510개 파일 가운데 354개를 29걸음에 나눠 옮기고, 156개(여러 곳이 불러 쓰는 파일, 요즘 자주 고치는 파일, 경로가 글자로 박힌 파일)는 제자리에 둔다.

먼저 할 일은 두 가지다.

1. **새 파일은 지금부터 목표 하위 폴더에 만든다.** 옮기는 일 없이 바로 시작할 수 있다.
2. **A 단계(한가한 폴더 11걸음)부터 옮긴다.** `agent` 쪽(C 단계)은 "정해야 할 것" 2번에 답이 난 뒤에 한다.

## 숫자가 나온 방법과 한계

- `src` 안의 모든 상대 경로(정적 import, `import()`, `vi.mock`, `?raw`, `.css`, 테스트의 `readFileSync("src/…")`)를 스크립트로 풀어서 셌다. TypeScript 컴파일러가 아니라 정규식이라 숫자는 몇 개쯤 어긋날 수 있다.
- 파일 배치는 기계로 확인했다(빠진 파일·두 번 들어간 파일 없음). 폴더의 쓰임 한 줄은 파일 첫 주석과 이름에서 따온 것이고 본문을 다 읽지는 않았다.
- 테스트, `tsc`, 빌드는 돌리지 않았다.

## 지킬 규칙

이미 있는 하위 폴더(`neko/engine`, `neko/director`, `agent/knowledge`, `components/settings`)의 방식을 따른다.

- 폴더 이름은 소문자 한 낱말.
- 테스트와 CSS는 제 소스와 같이 옮긴다.
- `index.ts` 묶음 파일을 만들지 않는다(아래 "돌고 도는 import" 참고).
- tsconfig 경로 별칭을 새로 만들지 않는다.

표기: `X{2}`는 소스와 테스트, `X{3}`은 소스·CSS·테스트.

---

## 1. 폴더별 제안

### src/agent (128개: 100개 이동, 28개 그대로)

| 폴더 | 쓰임 | 파일 |
| --- | --- | --- |
| `llm/` (20) | 모델 서버로 나가는 문과 Claude 배관 | `llm-transport{2}`, `claude-sdk.ts`, `claude-messages{2}`, `claudeCatalog.ts`, `cacheStats{2}`, `cachePrefix.test.ts`, `outbound-guard{2}`, `ask-json{2}`, `big-model.test.ts`, `json-stream{2}`, `tool-calls{2}`, `image-block.test.ts`, `native-search.test.ts` |
| `loop/` (17) | 에이전트 루프의 도우미(컨텍스트 예산, 확인 창, 계획, 하위 에이전트) | `agent-context{2}`, `failure-tracker{2}`, `danger-patterns{2}`, `permissions{2}`, `plan{2}`, `result-digest{2}`, `subagent{2}`, `token-estimate`(소스·테스트·통합 테스트) |
| `tools/` (20) | 도구 표가 부르는 도구 본체. `tool-registry.ts`를 쪼갤 때 받을 자리 | `tool-schemas{2}`, `ledger-tools{2}`, `line-trace{2}`, `doc-read{2}`, `doc-make{2}`, `program-add{2}`, `chatSearch{2}`, `mcp-client.ts`, `mcp-registry.ts`, `news{2}`, `newsFigures{2}` |
| `mind/` (24) | 네코의 속마음(노트, 마음, 기억, 일기 글) | `neko-mind`(소스·테스트·실서버 테스트), `neko-heart{2}`, `heart-fold{2}`, `neko-brain{2}`, `neko-persona{2}`, `knowledge-notes{2}`, `knowledge-grow{2}`, `memory-merge`(소스·테스트 2개), `memory-tidy{2}`, `day-close{2}`, `yard-note{2}` |
| `walk/` (15) | 산책과 산책이 가져오는 것·그리는 것 | `walk{2}`, `gift-draw{2}`, `furniture-draw{2}`, `wear-draw{2}`, `neko-drawing`(소스·테스트 2개), `made-titles{2}`, `program-make{2}` |
| `games/` (4) | 미니게임 두 개의 모델 쪽 | `drawing-game{2}`, `word-chain{2}` |

그대로 두는 것(28개):

- `types.ts`: 일곱 폴더의 99곳이 불러 쓴다.
- `llm-client.ts`와 그 테스트들: 64곳이 불러 쓰고 `vi.mock` 글자 31개가 가리킨다. 요즘 자주 고친다.
- `agent-loop.ts`와 그 테스트들: 자주 고친다. 갈 곳은 `loop/`인데, 맨 마지막에 해도 되고 안 해도 된다.
- `tool-registry.ts`와 딸린 테스트: 쪼갤 때 `tools/`로 간다. 그 전에는 안 옮긴다.
- `file-store.ts`: 22줄인데 `vi.mock` 글자 18개가 가리킨다.

`agent/knowledge/`는 건드리지 않는다.

### src/neko (174개: 130개 이동, 44개 그대로)

| 폴더 | 쓰임 | 파일 |
| --- | --- | --- |
| `giftbox/` (15) | 선물함 화면과 거기 들어가는 것 | `NekoGiftBox{3}`, `GiftLab.tsx`, `Paged.tsx`, `PlacePicker.tsx`, `ProgramTab{2}`, `FurnitureTab{2}`, `pictureGift{2}`, `nekoPhotos{2}`, `moments.ts` |
| `furniture/` (6) | 가구 데이터, 검사, 엔진 전달, 층 | `furniture{2}`, `furnitureHost.ts`, `furnitureUses{2}`, `FurnitureLayer.tsx` |
| `look/` (19) | 겉모습: 꾸미기 창, 옷장, 옷, 초상 | `NekoCustomizeModal{3}`, `NekoGlyph.tsx`, `Wardrobe{2}`, `WearThumb.tsx`, `wear{2}`, `wearHost{2}`, `wearSlots{2}`, `summarize{2}`, `pixelMode.test.ts`, `NekoPortrait.tsx`, `nekoRim{2}` |
| `walk/` (11) | 산책 일지와 그 화면, 외출 장면, 지도 위 네코 | `walkLog{2}`, `walkLogOpen.ts`, `walkWatch{2}`, `WalkLogPage{3}`, `NekoWalker.tsx`, `NekoAway`(tsx·css) |
| `diary/` (7) | 일기 화면, 저장, 하루 마무리 타이머 | `DiaryPage{3}`, `nekoDiary{2}`, `dayClose{2}` |
| `weather/` (13) | 날씨, 방 창문, 배경 빛, 마당 눈사람 | `weatherNow.ts`, `WeatherWindow{3}`, `weatherWindowDraw{2}`, `weatherWindowPixel{2}`, `weatherPlay.test.ts`, `snowman{2}`, `Wallpaper`(tsx·css) |
| `xmas/` (6) | 크리스마스 장식 | `xmasBox.ts`, `xmasClock.ts`, `xmasDay.ts`, `xmasPlay.ts`, `xmasShapes.ts`, `xmas.test.ts` |
| `self/` (20) | 모델에게 알려 주는 네코 상태와 네코가 할 수 있는 행동 | `selfState{2}`, `nekoAct{2}`, `nekoErrand.ts`, `nekoLook{2}`, `selfPortrait{2}`, `actLabels{2}`, `feeling{2}`, `confidence{2}`, `specialDays{2}`, `said.ts`, `emotionMap{2}` |
| `room/` (10) | 본 창에서 네코가 그려지는 자리 | `NekoRoom{3}`, `NekoSlot`(tsx·css·테스트 2개), `NekoSays{3}` |
| `screen/` (9) | 화면 모드(마당) 창 | `NekoScreen{3}`, `NekoDecorScreen{2}`, `NekoFileArch`(tsx·css·테스트 2개) |
| `program/` (5) | 실험 선물을 돌리는 창 | `ProgramRunner{3}`, `ProgramLink.tsx`, `programWindow.ts` |
| `settings/` (9) | 설정 창 안의 네코 쪽 칸(개발자 칸 포함) | `NekoSettingsSection.tsx`, `NekoBrain{3}`, `NekoDevSection.tsx`, `NekoDevPlay`(tsx·테스트 2개), `NekoNeedsDev.tsx` |

그대로 두는 것(44개):

- 여러 곳이 불러 쓰는 파일: `nekoStore{2}`(67곳), `gifts{2}`(66곳).
- 돌아가는 뼈대라 자주 고치거나 테스트가 경로로 읽는 파일: `nekoHost.ts`, `remoteNeko`와 그 테스트, `giftDrop.ts`, `useNekoDirector`와 그 테스트, `devTools.ts`, `roomHidden{2}`, `roomScene{2}`, `holding.ts`, `keepInside.ts`, `windowSync{2}`, `presence{2}`, `lead.ts`, `place{2}`, `panel.ts`, `NekoPanelWindow.tsx`, `ambient{2}`, `musicOut.test.ts`, `pixelHost.test.ts`.
- 쉴 때 일을 시작시키는 작은 파일: `memoryTidy{2}`, `dream{2}`.
- 2번 표의 결정을 기다리는 것: `PhonePanel{3}`, `ExpWindow`(tsx·css).

`neko/engine/`과 `neko/director/`는 건드리지 않는다.

### src/components (107개: 82개 이동, 25개 그대로)

| 폴더 | 쓰임 | 파일 |
| --- | --- | --- |
| `chat/` (23) | 메시지 목록, 입력창, 배너, 도구 단계 접이 | `ChatMessages.tsx`, `ChatBanners.tsx`, `ChatEmptyState{3}`, `Composer.tsx`, `AgentStepAccordion{3}`, `PlanChecklist{3}`, `ConfirmPreview{2}`, `Attachments`(tsx·css·테스트 2개), `EffortPicker{3}`, `ScrollBottomButton{2}` |
| `sidebar/` (14) | 사이드바와 대화 목록 | `Sidebar.tsx`, `SessionList{3}`, `SessionMark{2}`, `SessionSearch{3}`, `CatStatusPanel`(tsx·css), `Counter`(tsx·css), `GameSpeechBubble.tsx` |
| `rightpanel/` (10) | 오른쪽 패널. 쪼갤 때 받을 자리 | `RightPanel`(tsx·css·테스트), `DrawingPad.test.tsx`, `DrawingPad.share.test.tsx`, `PomodoroCard.test.tsx`, `Shelf.test.tsx`, `TodoCard.test.tsx`, `shelfPick{2}` |
| `viewer/` (9) | 그림·파일·실험 보기 창 | `Viewer`(tsx·css), `PhoneViewer`(tsx·css), `ExpFrame`(tsx·css·테스트), `docOpen.ts`, `madeOpen.phone.test.tsx` |
| `windows/` (10) | `main.tsx`에서 여는 따로 뜨는 창 | `QuickAsk`(tsx·css·테스트 2개), `CaptureOverlay{3}`, `GlowAlert.tsx`, `edge-flow{2}` |
| `settings/` (있는 6개 + 16개) | 설정 창 | `SettingsModal`(tsx·css), `MemoriesSection.test.tsx`, `ModelProfilesSection.test.tsx`, `NekoAbout.test.tsx`, `SyncPair.test.tsx`, `SyncedText{2}`, `AppleCalendarSection{3}`, `DayCloseSetting.tsx`, `ClaudeUsage`(tsx·css), `QrScan`(tsx·css) |

그대로 두는 것(25개):

- 공용 부품: `ui`(tsx·css), `Fold{3}`, `ErrorBoundary.tsx`, `LatticeLoader`(tsx·css), `motionPolish.test.tsx`.
- `App.tsx`가 바로 불러 쓰는 껍데기: `TitleBar.tsx`, `MenuModal{3}`, `CommandPalette`(tsx·css), `Update`(tsx·css·테스트), `PairLink.tsx`.
- `Ledger{3}`: 부품 하나짜리 기능이고 다섯 곳에서 쓴다.
- 2번 표의 결정을 기다리는 것: `WalkMap{3}`.

### src/lib (101개: 42개 이동, 59개 그대로)

`lib`는 잡동사니 서랍이라, 소스가 셋 이상 뭉친 것만 폴더로 만든다.

| 폴더 | 쓰임 | 파일 |
| --- | --- | --- |
| `apple/` (6) | 애플 캘린더와 미리알림 | `appleCal{2}`, `appleMove{2}`, `appleReminders{2}` |
| `walk/` (5) | 산책 길, 계획, 동네 위치 | `walk{2}`, `walkPlan{2}`, `here.ts` |
| `sandbox/` (9) | 모델이 쓴 코드를 돌리는 워커 | `progBox{2}`, `progProbe{2}`, `pyBox`(소스·테스트 2개), `workerLock.ts`, `csp.test.ts` |
| `chat/` (15) | 채팅 그리기와 입력의 순수 도우미 | `markdown`(tsx·테스트), `markdown-table.test.tsx`, `markdownBlocks{2}`, `svgBlocks{2}`, `tableWheel{2}`, `imageStick{2}`, `chatJump{2}`, `input-history{2}` |
| `image/` (7) | 모델에 보내는 그림과 기사 그림 굽기 | `image{2}`, `imageBlock.ts`, `photoNotice{2}`, `newsFigure{2}` |

그대로 두는 것(59개):

- 여러 곳이 불러 쓰는 파일(17개): `platform.ts`(74곳), `events{2}`(52곳), `time{2}`, `hangul{2}`, `claude-models{2}`, `replyTags{2}`, `home{2}`, `docs.ts`, `notify{2}`, `effort.ts`.
- 2번 표의 결정을 기다리는 것(11개): `eventAlerts{2}`, `expView`(소스·테스트), `phone`(소스·테스트), `windowMin{2}`, `sync.ts`, `useShown{2}`.
- 쓰는 곳이 하나뿐인 도우미(31개). 쓰는 쪽을 쪼갤 때 한 번에 같이 옮긴다: `canvas{2}`, `strokeSmooth{2}`, `swipe{2}`, `decode{2}`, `quick-ask{2}`, `petGauge{2}`, `ledger.ts`, `game-intent{2}`, `wordchainOffer{2}`, `emojiKey{2}`, `backdrop`(소스·테스트), `aurora{2}`, `bootSplash{2}`, `theme{2}`, `window-theme{2}`, `standby{2}`.

---

## 2. 지금 층이 어긋난 파일

1번 표에서는 전부 제자리에 뒀다(같은 파일을 두 번 옮기지 않으려고). 하나하나 결정이 필요하다.

| 파일 | 문제 | 갈 곳 |
| --- | --- | --- |
| `lib/eventAlerts.ts` | 1,601줄짜리 `components/RightPanel.tsx`에서 `parseEventDate`를 불러 쓴다 | 파일을 옮기지 말고 그 함수 하나를 `lib`로 꺼낸다 |
| `lib/expView.ts` | `components/PhoneViewer`를 불러 쓴다 | `components/viewer/` |
| `lib/phone.ts` | `neko/nekoStore`, `neko/panel`을 쓰고 폰의 `main.tsx`에서만 돈다 | `main.tsx` 옆 |
| `lib/sync.ts` | `neko/gifts`, `neko/nekoStore`와 저장소 셋을 쓰고 `main.tsx`만 불러 쓴다 | `main.tsx` 옆 |
| `lib/windowMin.ts` | `neko/nekoStore`의 값을 쓴다 | 앱 껍데기 쪽, 또는 값을 인자로 받기 |
| `lib/useShown.ts` | 이름이 훅이다(React 훅인지는 확인 안 함) | `hooks/` |
| `lib/markdown.tsx` | `lib`의 하나뿐인 `.tsx`(부품을 그리는지는 확인 안 함) | 그린다면 `components/chat/` |
| `components/WalkMap{3}` | `neko`의 두 파일만 쓰고, `neko/NekoWalker`를 불러 쓴다 | `neko/walk/` |
| `neko/PhonePanel{3}` | 폰 앱 껍데기. `components/Ledger`, `components/SettingsModal`을 쓴다 | `components/` |
| `neko/ExpWindow` | `components/ExpFrame`과 `lib/expView`만 쓴다 | `components/viewer/` |
| `hooks/useTrackpadPet{2}` | `NekoScreen.tsx`, `NekoSlot.tsx`만 쓰고 엔진을 불러 쓴다 | `neko/` |
| `hooks/useAgentLoop.ts`의 `ChatMessage` 타입 | `stores/messageStore.ts`가 1,231줄짜리 훅에서 타입을 가져간다 | 타입을 `agent/types.ts`로 |
| `agent/neko-mind.ts:508` | `neko/actLabels`의 `ACT_LABEL`을 층을 넘어 다시 내보낸다 | 쓰는 쪽이 `neko`에서 바로 가져온다 |

알아 둘 것:

- `agent/types.ts`는 사실 앱 전체의 도메인 타입이다. 옮기지 않는다.
- `agent`의 네코 쪽 모듈(`mind/`, `walk/` 39개)은 `neko`를 62번 불러 쓰고, `neko`는 `agent`를 25번 불러 쓴다. 이것들이 `agent` 밑에 있는 게 맞는지가 "정해야 할 것" 2번이다.

---

## 3. 여러 곳이 불러 쓰는 파일과 돌고 도는 import

### 불러 쓰는 곳이 많은 파일

| 파일 | 불러 쓰는 곳(전체 / 테스트 제외) | 비고 |
| --- | --- | --- |
| `api/tauri.ts` | 155 / 69 | `vi.mock` 글자 84개 |
| `agent/types.ts` | 99 / 51 | |
| `neko/engine/neko-engine.js` | 99 / 44 | |
| `stores/settingsStore.ts` | 98 / 49 | |
| `lib/platform.ts` | 74 / 49 | `vi.mock` 글자 25개 |
| `neko/nekoStore.ts` | 67 / 41 | |
| `neko/gifts.ts` | 66 / 40 | |
| `agent/llm-client.ts` | 64 / 24 | `vi.mock` 글자 31개 |
| `lib/events.ts` | 52 / 26 | `vi.mock` 글자 18개 |

층 사이 import(테스트 제외): `agent`→`neko` 62, `neko`→`agent` 25, `components`→`lib` 80, `neko`→`lib` 77, `agent`→`components` 0. `agent`와 `neko` 사이만 빼면 층이 지켜지고 있다.

### 돌고 도는 import

- `agent`와 `neko`의 14개 파일이 한 고리로 묶여 있다. `agent`의 `ask-json`, `knowledge-notes`, `llm-client`, `memory-merge`, `neko-mind`, `neko-persona`, `tool-registry`, `tool-schemas`와 `neko`의 `director/session`, `director/stores`, `director/toolActivity`, `pictureGift`, `presence`, `selfState`다.
- 지금 돌아가는 까닭은 일부를 `import()`로 늦게 불러서다(`tool-registry.ts`, `neko-mind.ts`, `neko/selfState.ts`, `neko/place.ts`에 있다).
- 파일을 옮기기만 하면 고리는 달라지지 않는다. 깨지는 경우는 두 가지다.
  - `index.ts` 묶음 파일을 만들면 늦게 부르던 import가 한꺼번에 불려 온다. 그래서 묶음 파일을 만들지 않는다.
  - 옮기면서 "정리"한다고 `import()`를 정적 import로 바꾸면 모듈 초기화 순서가 깨진다. import 줄은 글자 그대로 경로만 고친다.
- `docs/modularization-candidates.md`가 말하는 `tool-registry.ts` 쪼개기는 이 고리에 바로 걸린다. 그 문서에는 이 얘기가 없다.

---

## 4. 옮기는 순서

숫자는 그 걸음만 따로 했을 때의 값이다. "글자"는 고쳐야 할 경로 글자 수, 괄호 안은 `tsc`가 못 잡는 글자 수다.

### A 단계: 한가한 폴더

| 걸음 | 파일 | 글자 | 건드리는 자주 고치는 파일 |
| --- | --- | --- | --- |
| A1 `agent/games` | 4 | 7 (2) | 없음 |
| A2 `lib/chat` | 15 | 12 (0) | 없음 |
| A3 `components/windows` | 10 | 20 (5) | `main.tsx` |
| A4 `lib/sandbox` | 9 | 20 (9) | `tool-registry.ts` |
| A5 `neko/program` | 5 | 25 (4) | `main.tsx` |
| A6 `lib/walk` | 5 | 25 (2) | `App.tsx`, `useNekoDirector.ts` |
| A7 `lib/apple` | 6 | 27 (7) | `tool-registry.ts`, `agent-loop.ts`, `RightPanel.tsx`, `SettingsModal.tsx` |
| A8 `lib/image` | 7 | 28 (9) | `tool-registry.ts`, `useAgentLoop.ts`, `agent-loop.ts`, `llm-client.ts` |
| A9 `components/viewer` | 9 | 25 (4) | `App.tsx`, `main.tsx` |
| A10 `components/sidebar` | 14 | 33 (2) | `App.tsx` |
| A11 `components/rightpanel` | 10 | 27 (4) | `App.tsx` |

### B 단계: 네코 기능과 화면

| 걸음 | 파일 | 글자 | 비고 |
| --- | --- | --- | --- |
| B1 `neko/walk` | 11 | 51 (8) | |
| B2 `neko/furniture` | 6 | 58 (6) | 26개 파일의 경로를 고친다 |
| B3 `neko/room` | 10 | 69 (22) | |
| B4 `neko/settings` | 9 | 65 (10) | |
| B5 `components/settings` | 16 | 71 (16) | |
| B6 `components/chat` | 23 | 75 (6) | |
| B7 `neko/diary` | 7 | 47 (12) | |
| B8 `neko/weather` | 13 | 71 (13) | |
| B9 `neko/look` | 19 | 81 (14) | 31개 파일의 경로를 고친다 |
| B10 `neko/xmas` | 6 | 48 (4) | 철이 지난 뒤에 |
| B11 `neko/screen` | 9 | 26 (5) | `NekoScreen.tsx`를 요즘 가장 자주 고친다. B의 맨 끝 |

### C 단계: agent 쪽 ("정해야 할 것" 2번이 난 뒤)

| 걸음 | 파일 | 글자 | 비고 |
| --- | --- | --- | --- |
| C1 `agent/loop` | 17 | 73 (10) | |
| C2 `agent/llm` | 20 | 78 (10) | 요즘 사흘 커밋 19개 |
| C3 `agent/walk` | 15 | 114 (24) | |
| C4 `agent/tools` | 20 | 136 (21) | `tool-registry.ts`를 쪼갤 때 같이 하는 게 좋다 |
| C5 `neko/self` | 20 | 141 (14) | 돌고 도는 고리 안에 있다 |

### D 단계: 맨 끝

| 걸음 | 파일 | 글자 | 비고 |
| --- | --- | --- | --- |
| D1 `neko/giftbox` | 15 | 82 (12) | 사진첩 탭 작업이 막 들어온 곳 |
| D2 `agent/mind` | 24 | 192 (57) | 기억 대체 작업이 막 들어온 곳 |

`agent-loop.ts`를 `loop/`로, `llm-client.ts`를 `llm/`로 넣는 일은 해도 되고 안 해도 된다.

### 걸음마다 확인할 것

1. 한 커밋에는 `git mv`와 경로 글자 고치기만 담는다(다른 브랜치에서 이름 바뀜을 알아보게).
2. 경로는 파일 이름 찾아 바꾸기가 아니라, 풀어 낸 경로 표로 고친다. 이름이 같은 파일이 있다: `agent/walk.ts`와 `lib/walk.ts`, `agent/day-close.ts`와 `neko/dayClose.ts`, `agent/memory-tidy.ts`와 `neko/memoryTidy.ts`, `neko/snowman.ts`와 `neko/engine/snowman.js`, `lib/ledger.ts`와 `components/Ledger.tsx`.
3. 모든 상대 경로와 `readFileSync("src/…")` 글자가 있는 파일을 가리키는지 다시 풀어 본다.
4. `npm run typecheck`.
5. `npm test` 전체. 옮긴 폴더만 돌리면 안 된다(다른 테스트가 옮긴 모듈을 `vi.mock` 한다).
6. `npx vite build`.
7. B2와 D1은 `npm run qa:neko`도.

`tsc`가 못 잡아서 3·5·6번이 필요한 것:

- `vi.mock` 경로 글자 361개(141개 파일). 틀린 경로는 실패하지 않고 그냥 흉내 내기를 멈출 수 있다. 테스트가 초록이라는 것만으로는 증거가 안 된다.
- `.css`와 `?raw` import. 어떤 경로든 타입 검사를 통과한다.
- 테스트의 `readFileSync("src/…")` 글자.
- `qa/neko/regress.mjs`의 두 줄(`/src/neko/pictureGift.ts`, `/src/neko/furnitureUses.ts`).

옛 경로에 한 줄짜리 다시 내보내기 파일을 남기는 방법은 권하지 않는다. 그 파일을 겨눈 `vi.mock`은 진짜 모듈을 흉내 내지 못한다.

---

## 5. 옮기면 안 되는 것

- **`src/neko/engine/`**: `qa/neko/`의 HTML과 `regress.mjs` 열다섯 군데쯤이 절대 경로로 불러 쓰고, 유르미 픽셀 스킬의 스크립트도 가리킨다. 쪼개기는 `modularization-candidates.md`의 따로 있는 일이다.
- **`src/neko/director/`**: 이미 하위 폴더고, 엔진 테스트 두 개가 경로로 읽는다.
- **`src/agent/knowledge/`**: `?raw` 마크다운 import가 11개 있다.
- **`src/main.tsx`, `src/App.tsx`, `src/App.css`**: `index.html`이 `/src/main.tsx`를 부르고, 테스트 일곱 개가 경로로 읽는다.
- **`src/api/tauri.ts`**와 1번의 "그대로 두는 것".
- **테스트가 경로로 읽는 파일**: 옮길 수는 있지만 그 글자를 손으로 고쳐야 한다. `neko/nekoHost.ts`, `neko/NekoScreen.tsx`, `neko/FurnitureLayer.tsx`, `neko/NekoRoom.tsx`, `neko/WeatherWindow.tsx`, `neko/DiaryPage.css`, `neko/NekoCustomizeModal`(css·tsx), `components/ChatMessages.tsx`, `components/SessionList.css`.
- **`src` 밖을 가리키는 경로 5개**: `lib/pyBox`와 그 테스트, `lib/progBox.test.ts`, `lib/csp.test.ts`, `components/ExpFrame.save.test.tsx`. 깊이가 바뀌면 같이 고친다.
- **폴더를 넘어 이름으로 불러 쓰는 CSS**: `components/Update.css`, `components/Fold.css`.

Rust 쪽(`src-tauri`)에는 프런트 경로를 빌드 때 읽는 곳이 없었다(주석 20곳뿐). `vite.config.ts`도 `src` 경로를 이름으로 가리키지 않는다.

---

## 6. 정해야 할 것

1. **불편한 게 평평한 폴더인가, 크고 자주 고치는 파일인가.** `modularization-candidates.md`는 뒤쪽 얘기다. 폴더를 나눠도 `neko-engine.js`나 `tool-registry.ts`는 작아지지 않고, 옮길 때마다 같이 일하는 세션들이 이름 바뀜을 따라와야 한다. 제안: 지금은 "새 파일은 목표 폴더에"와 A 단계만 하고, 나머지는 그 폴더가 한가할 때 한다.
2. **(정해짐 2026-12-24: `agent` 밑에 둔다.) 네코의 속마음은 어디에 두나.** `agent/mind`와 `agent/walk`(39개)는 에이전트 루프보다 `neko`에 더 기댄다. `agent` 밑에 둘지 `neko` 밑으로 보낼지 C 단계 전에 정해야 한 번만 옮긴다.
3. **층 먼저인가 기능 먼저인가.** 이 계획은 층을 지켜서 `agent/walk`, `lib/walk`, `neko/walk`가 따로 생긴다. `src/features/walk` 식이 읽기는 더 깔끔하지만 경로 글자 1,445개를 거의 다 고쳐야 한다. 층 먼저를 권한다.
4. **2번 표의 자리 옮기기 가운데 무엇을 할지.**
5. **폴더 이름**: `rightpanel`, `giftbox`, `look`, `self`, `mind`, 그리고 `components`와 `neko` 양쪽에 생기는 `settings`.
6. **누가 언제 옮기나.** 한 세션이, 한 걸음에 한 커밋으로, 다른 세션이 쉴 때.
7. **문서와 주석의 옛 경로**(문서 164곳, 코드 주석 337곳쯤, Rust 주석 20곳)를 같은 커밋에서 고칠지, 나중에 할지, 그냥 둘지.
8. **(정해짐 2026-12-24: 지웠다.)** `neko/usePixel.ts`는 제 테스트 말고 쓰는 곳이 없었다.
9. **크리스마스 코드**는 철이 지난 뒤 옮길지, 아예 뺄지.

## modularization-candidates.md 와 다른 점

- 그 문서는 크기와 고친 횟수로 순위를 매겨 파일을 쪼개자고 한다. `neko-engine.js` 충돌 같은 불편에는 그게 맞는 처방이다. 폴더 나누기는 다른, 더 작은 이득이고, 그 문서가 자주 고친다고 한 파일은 건드리지 않는다.
- 그 문서의 첫 규칙("새 코드는 따로 모듈로")에는 갈 곳이 없다. 이 계획이 갈 곳을 준다.
- `agent`와 `neko`의 14개 파일 고리 얘기가 없다.
- `App.css`를 쪼개려면 테스트 다섯 개를 같이 고쳐야 하는데 적혀 있지 않다.
- 줄 수가 조금 낡았다.
