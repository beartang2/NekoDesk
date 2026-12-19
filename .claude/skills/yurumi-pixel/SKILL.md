---
name: yurumi-pixel
description: 유르미(NekoDesk의 네코)를 도트(픽셀) 스프라이트로 뽑아 컨셉아트·픽셀 아트 장면·애니메이션에 넣는다. 앱의 네코 엔진으로 실제 모습과 동작을 그린 뒤 앱 픽셀 모드와 같은 방식으로 줄여 PNG·스프라이트 시트·sprites.json을 만든다. 유르미나 네코를 도트·픽셀·스프라이트·8비트·레트로 그림으로 그리거나, 컨셉아트·픽셀 장면·게임풍 화면에 유르미를 넣거나, 걷기·앉기·점프 같은 동작 프레임이 필요할 때는 직접 그리거나 그림을 줄이지 말고 이 스킬을 먼저 쓴다. pixelcore·pixelfx 같은 픽셀 스킬로 장면을 만들 때도 유르미 자체는 여기서 뽑는다.
---

# 유르미 도트 스프라이트

유르미를 손으로 도트로 그리거나, 큰 그림을 그냥 줄이면 예쁠 때와 못생길 때가 갈린다. 눈 테두리가 도트 한 칸 굵기쯤이라 격자가 걸리는 자리에 따라 두 눈이 다른 모양이 되고, 색을 평균 내면 탁해지고, 걸을 때마다 가장자리가 자글거린다. 이 스킬의 스크립트는 그 문제를 이미 풀어 둔 방식(앱 픽셀 모드와 같은 `src/neko/engine/pixelate.js`)으로 **앱의 진짜 유르미**를 뽑는다. 그래서 유르미가 들어가는 픽셀 작업은 여기서 뽑은 스프라이트를 재료로 시작한다.

## 뽑기

NekoDesk 저장소 뿌리에서 돌린다(엔진과 vite를 쓴다).

```bash
node .claude/skills/yurumi-pixel/scripts/sprite.mjs --out <폴더> --dots 44 --shots stand,walk,sit,happy
```

| 옵션 | 뜻 | 기본 |
|---|---|---|
| `--out` | 결과 폴더 | `yurumi-sprites` |
| `--dots` | 서 있을 때 키(칸). 쉼표로 여러 개면 `dots-44/`처럼 폴더를 나눈다 | `44` |
| `--shots` | 뽑을 동작(쉼표) | `stand,walk,sit,loaf,lie,happy,sleepy` |
| `--frames` | 움직이는 동작의 프레임 수 | `8` |
| `--fps` | 프레임 간격(1초에 몇 장) | `12` |
| `--look` | 생김새: `yurumi`·`black`·`cheese` 또는 JSON 파일 경로 | `yurumi` |
| `--set` | 생김새 일부 덮어쓰기(JSON) | 없음 |
| `--preview` | preview.png 의 확대 배율 | `6` |

동작 이름:
- 한 장: `stand` `sit` `loaf`(식빵) `lie`(누워 자기) `happy` `sleepy` `curious`
- 여러 장: `walk` `idle`(숨쉬기·꼬리·눈 깜빡임) `jump`
- 활동(여러 장, 소품 포함): `reading` `typing` `music` `groom` `draw` `think` `stretch` `yarn` `box` `meal` `snack` `butterfly` `knead` `stamp` `window` `climb` `wait` `hungry` `dig` `calendar` `erase` `gaze`

Playwright가 없다고 나오면 `npm i -D playwright && npx playwright install chromium`을 돌린다(저장소의 `package.json`을 바꾸니 커밋에 섞이지 않게 한다).

뽑은 뒤에는 `preview.png`를 열어 눈과 윤곽이 깨끗한지 본다. 이상하면 `--dots`를 바꿔 다시 뽑는 것이 손으로 고치는 것보다 빠르다.

## 결과물

```
<폴더>/
  stand.png      1px = 도트 한 칸, 투명 배경
  walk.png       여러 장이면 가로로 이어 붙인 시트
  sprites.json   프레임 크기·기준점·fps
  preview.png    전부를 키워 모은 확인용 그림(작업에 쓰지 않는다)
```

`sprites.json`의 `sprites.walk`는 `{ file, frames, w, h, anchor: { x, y }, fps }`다. `w`×`h`가 한 프레임이고, `anchor`는 그 프레임 안에서 **몸 가운데(x)와 바닥(y)** 이다. 프레임마다 이 점이 같은 자리라서, 이 점을 장면의 바닥 위 한 점에 맞추면 발이 미끄러지지 않는다.

## 장면에 넣기

스프라이트는 이미 도트 한 칸이 1px이다. 화면에 키울 때 지킬 것 세 가지와 그 까닭:

1. **정수 배로만 키운다**(×4, ×6 …). 3.5배 같은 값이면 칸마다 굵기가 달라져 도트가 울퉁불퉁해 보인다.
2. **부드럽게 다듬기를 끈다**: 캔버스는 `ctx.imageSmoothingEnabled = false`, CSS는 `image-rendering: pixelated`. 켜 두면 가장자리가 번져 도트가 아니게 된다.
3. **장면의 도트 크기를 유르미와 맞춘다**. 배경과 소품의 한 칸이 유르미의 한 칸과 같아야 한 그림으로 보인다. 유르미가 44칸 키라면 장면 전체를 그 칸 단위로 설계하고, 다 같이 한 번에 키운다.

```js
// meta = sprites.json 의 sprites.walk, img = walk.png, (x, floorY) = 장면에서 유르미가 설 자리(도트 단위)
const f = Math.floor(t * meta.fps) % meta.frames;
ctx.imageSmoothingEnabled = false;
ctx.drawImage(img, f * meta.w, 0, meta.w, meta.h, x - meta.anchor.x, floorY - meta.anchor.y, meta.w, meta.h);
// 왼쪽을 보게 하려면 ctx.scale(-1, 1) 로 뒤집어 그린다(스프라이트는 보던 쪽 그대로 뽑힌다)
```

걷게 할 때는 자리를 도트 단위 정수로 옮긴다. 소수 자리로 옮기면 스프라이트가 칸 사이에 걸쳐 흐려진다. 움직임은 1초에 8~12장이 도트 그림답다.

## 도트 크기 고르기

사용자가 실험으로 고른 세 가지다. 따로 말이 없으면 44칸으로 시작한다.

| 키(칸) | 느낌 | 알아 둘 것 |
|---|---|---|
| 30 | 큰 도트, 레트로 | 눈이 네모나게 뭉친다. 표정 차이가 작게 보인다 |
| 44 | 기본 | 눈 테두리·반짝임이 깨끗하다 |
| 80 | 잔 도트 | 긴 털 끝이 자잘해진다. 크게 보여 줄 때 |

같은 장면 안에서는 한 가지 크기만 쓴다. 섞으면 서로 다른 그림을 붙인 것처럼 보인다.

## 생김새

`--look yurumi`는 사진을 보고 맞춘 값이다(연보라 장모, 포인트·줄무늬, 파란 눈, 동글 귀, 복슬 꼬리, 털 색 `#8b5cf6`). 실제 유르미와 다르면 앱의 꾸미기 값(설정 `neko_appearance`의 JSON)을 파일로 받아 `--look 그파일.json`으로 넘기거나, `--set '{"legs":"short"}'`처럼 일부만 고친다. 쓸 수 있는 값은 `src/neko/engine/neko-engine.d.ts`의 `NekoAppearance`에 있다.

수염은 도트 한 칸보다 가늘어서 뽑지 않는다. 필요하면 장면에서 한 칸 굵기 선으로 따로 그린다.

## 하지 않는 것

- 뽑은 PNG를 다시 줄이거나 다른 도구로 한 번 더 도트화하지 않는다. 이미 칸마다 색을 정한 그림이라 다시 줄이면 눈과 윤곽선이 깨진다. 크기를 바꾸려면 `--dots`로 다시 뽑는다.
- `preview.png`를 재료로 쓰지 않는다. 확인용으로 키운 그림이다.
- 없는 동작이 필요하면 가까운 동작을 뽑아 손보는 대신, 엔진에 있는 활동 이름(`src/neko/engine/neko-engine.d.ts`의 `NekoActivity`)을 먼저 찾아본다.
