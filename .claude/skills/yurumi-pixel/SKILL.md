---
name: yurumi-pixel
description: 유르미(사용자의 고양이 캐릭터, NekoDesk의 네코)를 도트(픽셀) 스프라이트로 쓰게 해 준다. 미리 뽑아 둔 유르미 스프라이트(서기·걷기·앉기·점프·표정·활동, 도트 크기 30·44·80칸)가 들어 있고, 묶어 둔 네코 엔진으로 다른 동작·크기·생김새도 새로 뽑는다. 유르미나 네코를 도트·픽셀·스프라이트·8비트·레트로 그림으로 그리거나, 컨셉아트·픽셀 장면·게임풍 화면·움직이는 그림에 유르미를 넣거나, 걷기·앉기 같은 동작 프레임이 필요할 때는 직접 그리거나 다른 그림을 줄이지 말고 이 스킬을 먼저 쓴다. pixelcore·pixelfx 같은 픽셀 스킬로 장면을 만들 때도 유르미 자체는 여기 것을 쓴다.
---

# 유르미 도트 스프라이트

유르미를 손으로 도트로 그리거나 큰 그림을 그냥 줄이면 예쁠 때와 못생길 때가 갈린다. 눈 테두리가 도트 한 칸 굵기쯤이라 격자가 걸리는 자리에 따라 두 눈이 다른 모양이 되고, 색을 평균 내면 탁해지고, 걸을 때마다 가장자리가 자글거린다. 이 스킬의 스프라이트는 그 문제를 풀어 둔 방식(앱의 픽셀 모드와 같다)으로 **앱의 진짜 유르미**를 뽑은 것이다. 유르미가 들어가는 픽셀 작업은 이것을 재료로 시작한다.

꾸러미로 받은 스킬은 저장소 없이 혼자 돈다. NekoDesk 저장소 안의 원본에는 `assets/engine.js`와 `assets/sprites/`가 없으니(git 에 올리지 않는다) 1번을 건너뛰고, 저장소 뿌리에서 2번의 `sprite.mjs`로 뽑는다. 아래 경로는 모두 이 스킬 폴더 기준이다.

## 1. 먼저: 미리 뽑아 둔 것을 쓴다

`assets/sprites/yurumi/dots-30/`, `dots-44/`, `dots-80/` 에 같은 동작들이 세 가지 도트 크기로 들어 있다. 대부분의 작업은 이것으로 된다 — 브라우저도 설치도 필요 없다.

30칸과 44칸은 **PNG 의 2px 이 도트 한 칸**이다. 몸과 바깥 윤곽선은 큰 도트(2×2px 덩어리)이고, 눈과 수염만 그 절반(1px)으로 가늘게 그렸다 — 앱의 픽셀 모드와 같은 모습이다. 80칸은 도트가 이미 잘아서 1px 이 한 칸이고 수염이 없다. 어느 쪽인지는 `sprites.json` 의 `px` 에 적혀 있다.

| 파일 | 내용 |
|---|---|
| `stand.png` `sit.png` `loaf.png`(식빵) `lie.png`(누워 자기) | 자세, 한 장 |
| `happy.png` `sleepy.png` `curious.png` | 표정, 한 장 |
| `idle.png` `walk.png` `jump.png` | 숨쉬기·걷기·점프, 8장 |
| `reading.png` `typing.png` `music.png` `groom.png` `stretch.png` `think.png` | 활동(소품 포함), 8장 |
| `sprites.json` | 프레임 크기·기준점·fps |
| `preview.png` | 전부를 키워 모은 확인용 그림. 무엇이 있는지 볼 때 먼저 연다 |

쓸 폴더를 작업 폴더로 복사해서 쓴다(스킬 폴더 안의 것을 고치지 않는다).

## 2. 없는 것이 필요하면 새로 뽑는다

다른 동작·도트 크기·생김새가 필요할 때만. Node 와 Playwright(Chromium)가 있어야 한다.

```bash
node <스킬 폴더>/scripts/sprite.mjs --out <폴더> --dots 44 --shots stand,walk,sit,happy
```

| 옵션 | 뜻 | 기본 |
|---|---|---|
| `--out` | 결과 폴더 | `yurumi-sprites` |
| `--dots` | 서 있을 때 키(칸). 쉼표로 여러 개면 `dots-44/`처럼 폴더를 나눈다. 60 이하면 눈·수염을 가늘게(px 2) | `44` |
| `--shots` | 뽑을 동작(쉼표) | `stand,walk,sit,loaf,lie,happy,sleepy` |
| `--frames` | 움직이는 동작의 프레임 수 | `8` |
| `--fps` | 프레임 간격(1초에 몇 장) | `12` |
| `--look` | 생김새: `yurumi`·`black`·`cheese` 또는 JSON 파일 경로 | `yurumi` |
| `--set` | 생김새 일부 덮어쓰기(JSON) | 없음 |
| `--preview` | preview.png 의 확대 배율 | `6` |

동작 이름:
- 한 장: `stand` `sit` `loaf` `lie` `happy` `sleepy` `curious`
- 여러 장: `walk` `idle` `jump`
- 활동(여러 장, 소품 포함): `reading` `typing` `music` `groom` `draw` `think` `stretch` `yarn` `box` `meal` `snack` `butterfly` `knead` `stamp` `window` `climb` `wait` `hungry` `dig` `calendar` `erase` `gaze`

Playwright가 없다고 나오면 `npm i -g playwright && npx playwright install chromium`을 한 번 돌린다. 설치할 수 없는 곳이면 1번의 미리 뽑아 둔 것 가운데 가장 가까운 것을 쓰고, 그렇게 했다고 사용자에게 알린다.

뽑은 뒤에는 `preview.png`를 열어 눈과 윤곽이 깨끗한지 본다. 이상하면 손으로 고치기보다 `--dots`를 바꿔 다시 뽑는 편이 빠르다.

## 3. 결과물 읽기

배경은 투명하고, 여러 장인 동작은 프레임을 가로로 이어 붙인 시트다. `sprites.json` 의 `px` 가 **도트 한 칸의 px 수**다: 2 면 큰 도트가 2×2px 이고 눈·수염만 1px 로 가늘게 그린 것(키 60칸 이하), 1 이면 1px 이 한 칸(그보다 잔 것).

`sprites.json`의 `sprites.walk`는 `{ file, frames, w, h, anchor: { x, y }, fps }`다. `w`×`h`가 한 프레임(px), `anchor`는 그 프레임 안에서 **몸 가운데(x)와 바닥(y)** 이다(px). 프레임마다 이 점이 같은 자리라서, 이 점을 장면의 바닥 위 한 점에 맞추면 발이 미끄러지지 않는다.

## 4. 장면에 넣기

화면에 키울 때 지킬 것 세 가지와 그 까닭:

1. **정수 배로만 키운다**(×4, ×6 …). 3.5배 같은 값이면 칸마다 굵기가 달라져 도트가 울퉁불퉁해 보인다.
2. **부드럽게 다듬기를 끈다**: 캔버스는 `ctx.imageSmoothingEnabled = false`, CSS는 `image-rendering: pixelated`. 켜 두면 가장자리가 번져 도트가 아니게 된다.
3. **장면의 도트 크기를 유르미와 맞춘다**. 배경과 소품의 한 칸이 유르미의 큰 도트 한 칸과 같아야 한 그림으로 보인다. `px` 가 2 인 스프라이트라면 장면의 도트도 2×2px 덩어리로 그리고(바깥 모양과 윤곽선은 2px 단위), 눈·글자처럼 디테일이 필요한 곳만 1px 로 가늘게 쓴다 — 유르미와 같은 규칙이다. 다 같이 한 번에 키운다.

```js
// meta = sprites.json 의 sprites.walk, img = walk.png, (x, floorY) = 장면에서 유르미가 설 자리(px 정수 — px 가 2 면 짝수로)
const f = Math.floor(t * meta.fps) % meta.frames;
ctx.imageSmoothingEnabled = false;
ctx.drawImage(img, f * meta.w, 0, meta.w, meta.h, x - meta.anchor.x, floorY - meta.anchor.y, meta.w, meta.h);
// 반대쪽을 보게 하려면 ctx.scale(-1, 1) 로 뒤집어 그린다
```

걷게 할 때는 자리를 도트 단위로 옮긴다(`px` 가 2 면 2px 씩). 소수 자리로 옮기면 스프라이트가 칸 사이에 걸쳐 흐려지고, 반 도트씩 옮기면 큰 도트 격자가 장면과 어긋난다. 움직임은 1초에 8~12장이 도트 그림답다. HTML 한 파일로 만들 때는 PNG 를 data URL 로 넣는다.

## 5. 도트 크기 고르기

사용자가 실험으로 고른 세 가지다. 따로 말이 없으면 44칸으로 시작한다.

| 키(칸) | 느낌 | 알아 둘 것 |
|---|---|---|
| 30 | 큰 도트, 레트로 | 몸은 굵직하고 눈·수염만 가늘다(px 2) |
| 44 | 기본 | 눈 테두리·반짝임·수염이 깨끗하다(px 2) |
| 80 | 잔 도트 | 긴 털 끝이 자잘해진다. 수염이 없다(px 1). 크게 보여 줄 때 |

같은 장면 안에서는 한 가지 크기만 쓴다. 섞으면 서로 다른 그림을 붙인 것처럼 보인다.

## 6. 생김새

유르미는 연보라 장모에 포인트·줄무늬, 파란 눈, 동글 귀, 복슬 꼬리다(`--look yurumi`, 털 색 `#8b5cf6`). 사진을 보고 맞춘 값이라 다리 길이·체형은 보통으로 두었다. 사용자가 다르다고 하면 `--set '{"legs":"short"}'`처럼 고쳐 다시 뽑는다.

고칠 수 있는 값: `coat`(black·cheese·gray·cream·white·custom) `color`(#rrggbb, custom일 때) `patterns`(white·calico·tabby·point의 배열) `eye`(yellow·white·green·blue·custom) `eyeColor`(#rrggbb, eye 가 custom일 때) `fur`(short·medium·long) `ear`(pointy·round·fold) `tail`(long·fluffy·bob) `build`(slim·normal·chubby) `legs`(short·normal·long).

수염은 `px` 가 2 인 크기에서만 1px 선으로 나온다(도트 한 칸보다 가늘어 큰 도트로는 못 그린다).

활동 스프라이트의 소품(책·노트북 등)은 유르미와 한 장으로 줄여서 큰 도트로만 나온다. 앱에서는 소품 속을 가늘게 그리지만 여기서는 아니다 — 소품의 디테일이 중요하면 소품을 장면에서 따로 그린다.

## 7. 하지 않는 것

- 스프라이트 PNG를 다시 줄이거나 다른 도구로 한 번 더 도트화하지 않는다. 이미 칸마다 색을 정한 그림이라 다시 줄이면 눈과 윤곽선이 깨진다. 크기를 바꾸려면 다른 `dots-*` 폴더를 쓰거나 `--dots`로 다시 뽑는다.
- `preview.png`를 재료로 쓰지 않는다. 확인용으로 키운 그림이다.
- 유르미를 새로 그리지 않는다. 장면의 다른 것(배경·소품·효과)은 자유롭게 그리되 유르미는 스프라이트를 쓴다 — 그래야 앱의 유르미와 같은 아이로 보인다.

## 고치는 사람에게

`assets/engine.js`(네코 엔진 묶음)와 `assets/sprites/`는 NekoDesk 저장소에서 `node <스킬 폴더>/scripts/build.mjs`로 만든다. 앱의 엔진이나 픽셀 모드가 바뀌면 다시 만들어 꾸러미를 새로 낸다.
