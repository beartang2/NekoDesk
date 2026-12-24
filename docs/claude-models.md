# Claude 모델 목록과 요청 꼴

## 목록 (사용자 2026-12-22: 새 모델이 나오면 자동으로 불러와 설정에서 고르게)

- 설정에서 Claude 프로필을 열 때와 키를 새로 넣었을 때 Models API(`GET /v1/models?limit=1000`)를 부른다(`agent/claudeCatalog`). 값이 안 드는 호출이다. 키는 다른 호출처럼 Rust(`claude.rs`)가 붙이고, 그 물음 하나만 연다.
- 받은 목록은 이 기기(localStorage `nekodesk_claude_models`)에 둔다. 못 받으면 있던 목록, 한 번도 못 받았으면 앱이 아는 목록(`CLAUDE_MODELS`)이다.
- 적응형 생각(`thinking: adaptive`)을 안 받는 옛 모델과 곧 없어질 모델(`lifecycle` 이 `active` 가 아닌 것)은 뺀다.
- API 가 주는 것: 이름, 컨텍스트·응답 상한, 받는 생각 깊이. 안 주는 것: **가격**. 앱이 모르는 모델은 같은 계열에서 가장 비싼 값으로 예산을 세고 설정에 그렇게 적는다. 새 모델의 정확한 가격은 `CLAUDE_MODELS` 에 한 칸 더한다.

## 새 모델들의 요청 꼴

- 생각은 `adaptive` 만, 샘플링 값(temperature 등)·강제 `tool_choice`·답 미리 채우기는 안 보낸다(`claude-messages`).
- 지난 생각 블록이 안 맞으면 5.6 부터 모든 계정에서 400 이다. `block_binding: drop_block` 으로 그 블록만 버리게 한다.
- 정해진 JSON 꼴로 받는 호출은 `stop_reason: schema_enforcement_failed` 면 읽지 않고 던진다.
- 고른 생각 깊이를 그 모델이 안 받으면 안 싣는다.
- 요약(compaction)의 `max_tokens` 는 16,000.
- 생각 요약은 한 덩이가 끝나야 온다. 그래서 전체 3분 상한 대신, 2분 동안 아무 사건도 없으면 끊고 전체는 10분까지 둔다.

아직 안 한 것: 거절됐을 때 다른 모델로 이어 답하기(`fallbacks`). 웹 검색·짧은 정리는 Haiku 5.5, 문서 만들기는 Sonnet 5.5 고정 그대로다.
