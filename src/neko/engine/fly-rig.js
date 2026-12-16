/**
 * 유르미가 난다(사용자 2026-12-15): 탈것을 고르고, 탈것의 리그·물리(줄·천·날개 뼈·풍선)를 계산한다. 그리기·엔진 상태 없이 순수 함수라
 * 시험이 그대로 잡는다. 엔진(neko-engine.js 의 '날기')이 이 값으로 몸을 움직이고 고양이와 같은 칠(무늬 텍스처·같은 색 실루엣·그림자)로 그린다.
 *
 * 탈것 틀 — 새 탈것(예: 마법 부유)은 두 곳에 더한다:
 *   1) 여기 RIDES 에 쓰임: down(높은 데서 내려오기) · up(못 닿는 창에 오르기) · back(세게 던져져 돌아오기)
 *   2) 엔진의 RIDE_SPECS 에 { open(F) 펴기, step(F, dt) 리그 물리, move(F, dt) 몸을 움직이는 힘(없으면 기본), pose(F) 몸 반응,
 *      draw(F, layer) 그리기("back" 고양이 뒤 / "front" 고양이 앞), close(F) 접기 } — 단위는 S 를 곱한 화면 좌표
 */

/** 이만큼(S) 넘게 남은 높이에서 떨어지면 편다. 제 힘으로 뛴 꼭대기(약 144)보다 높을 때만 */
export const FLY_OPEN_H = 150;
/** 이보다(S/초) 세게 던지면 날아가다 멈추고 날아서 돌아온다(놓을 때 속도 상한 1500) */
export const THROW_BACK_V = 1100;

export const RIDES = {
  chute: { down: true },
  wings: { down: true, up: true, back: true },
  jet: { up: true, back: true },
  balloons: { down: true, up: true, back: true },
  magic: { down: true, up: true, back: true }, // 마법 부유: 고깔모자·별 지팡이로 별빛에 감싸여 뜬다(엔진의 마법 소품을 쓴다)
  bubble: { down: true, back: true }, // 비눗방울 타기: 큰 방울 안에 쏙 들어가 둥실(사용자 2026-12-16). 누르면 터져 낙하산으로 갈아탄다
  star: { up: true, back: true }, // 별 타기: 지팡이를 휘둘러 끝 별을 키우고 그 위에 앉아 빠르게(사용자 2026-12-16 — 마법 소품을 쓴다)
};

/** 그 상황(why)에 쓰는 탈것들 */
export function ridesFor(why, rides = RIDES) {
  return Object.keys(rides).filter((k) => rides[k] && rides[k][why]);
}

/** 그 상황에 맞는 것 중 하나. 바로 앞에 쓴 것(last)은 다른 게 있으면 고르지 않는다 */
export function pickRide(why, last, rnd = Math.random, rides = RIDES) {
  const all = ridesFor(why, rides), pool = all.length > 1 ? all.filter((k) => k !== last) : all;
  if (!pool.length) return null;
  return pool[Math.min(pool.length - 1, Math.floor(rnd() * pool.length))];
}

/** 떨어지는 중에 펼까: 무장(높은 데서 놓임·떨어짐)했고, 내려가는 중이고, 발 아래 바닥까지 FLY_OPEN_H 넘게 남았다 */
export function shouldOpen({ armed, vy, remain, S }) {
  return !!armed && vy > 0 && remain > FLY_OPEN_H * S;
}

/**
 * 목표로 날아간다: 멀면 vmax 로, 가까우면 거리에 비례해 줄이며(도착) 가속은 amax 까지. 새 속도 [vx, vy]
 */
export function steer(x, y, vx, vy, gx, gy, dt, { vmax, amax, k = 2.6 }) {
  const dx = gx - x, dy = gy - y, d = Math.hypot(dx, dy) || 1, sp = Math.min(vmax, d * k);
  const ax = (dx / d) * sp - vx, ay = (dy / d) * sp - vy, a = Math.hypot(ax, ay), lim = amax * dt;
  const s = a > lim ? lim / a : 1;
  return [vx + ax * s, vy + ay * s];
}

/* ---------- 줄(점 사슬, 베를레) ---------- */
/** n 점의 줄: (x, y) 에서 (dx, dy) 쪽으로 seg 간격 */
export function makeRope(n, x, y, seg, dx = 0, dy = 1) {
  return Array.from({ length: n }, (_, i) => ({ x: x + dx * seg * i, y: y + dy * seg * i, px: x + dx * seg * i, py: y + dy * seg * i }));
}
/**
 * 줄 한 스텝: 첫 점은 a 에 묶고, b 가 있으면 끝 점도 묶는다. grav 는 줄 점마다, lift 는 끝 점(풍선)만 받는 위쪽 힘(화면 좌표 가속).
 * 길이는 iters 번 맞춘다 — 늘어나지 않는 줄
 */
export function stepRope(r, a, b, dt, { seg, grav = 0, lift = 0, drag = 1.5, iters = 8, wind = 0 }) {
  const keep = Math.exp(-drag * dt), n = r.length;
  for (let i = 1; i < n; i++) {
    const p = r[i], vx = (p.x - p.px) * keep, vy = (p.y - p.py) * keep;
    p.px = p.x; p.py = p.y;
    p.x += vx + wind * dt * dt;
    p.y += vy + (grav - (i === n - 1 ? lift : 0)) * dt * dt;
  }
  for (let k = 0; k < iters; k++) {
    r[0].x = a[0]; r[0].y = a[1];
    if (b) { r[n - 1].x = b[0]; r[n - 1].y = b[1]; }
    for (let i = 1; i < n; i++) {
      const p = r[i - 1], q = r[i], dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1e-6, e = (d - seg) / d;
      const pinP = i - 1 === 0, pinQ = !!b && i === n - 1; // 묶인 점은 안 움직이고 반대쪽이 다 움직인다
      const wp = pinP ? 0 : pinQ ? 1 : 0.5, wq = pinQ ? 0 : 1 - wp;
      p.x += dx * e * wp; p.y += dy * e * wp;
      q.x -= dx * e * wq; q.y -= dy * e * wq;
    }
  }
  r[0].x = a[0]; r[0].y = a[1];
  r[0].px = a[0]; r[0].py = a[1];
}

/** 원끼리(풍선) 겹치면 서로 민다 — 부딪혀 흔들린다. balls: [{ x, y, r }] 의 줄 끝 점들 */
export function pushApart(balls, k = 0.5) {
  for (let i = 0; i < balls.length; i++) {
    for (let j = i + 1; j < balls.length; j++) {
      const a = balls[i], b = balls[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1e-6, m = a.r + b.r - d;
      if (m <= 0) continue;
      const ux = dx / d, uy = dy / d;
      a.x -= ux * m * k; a.y -= uy * m * k; b.x += ux * m * k; b.y += uy * m * k;
    }
  }
}

/* ---------- 진자(낙하산에 매달린 몸) ---------- */
/**
 * 천이 몸 위에서 기우는 각(th, 라디안, 0 = 바로 위, + 면 오른쪽). 몸이 옆으로 가속(ax)하면 천은 뒤에 처졌다가 돌아온다.
 * 몸은 줄에 매달려 이 각을 따라 흔들린다
 */
export function stepSwing(sw, ax, dt, { len, k = 9, d = 2.2, lim = 1.1 }) {
  sw.w += (-k * Math.sin(sw.th) - d * sw.w - (ax / len) * Math.cos(sw.th)) * dt;
  sw.th += sw.w * dt;
  if (Math.abs(sw.th) > lim) { sw.th = Math.sign(sw.th) * lim; sw.w *= -0.3; } // 끝에 닿으면 살짝 되튄다
}

/* ---------- 천(낙하산 갓) ---------- */
/**
 * 갓의 테두리 점들: 가운데(cx, cy)를 중심으로 up 방향(th 각) 반원 위에 놓일 자리로 스프링, 이웃끼리 살짝 평균(덩어리째 출렁),
 * 바람결(ripple)이 지나간다. open 0..1 로 펴진 만큼 크기. 점마다 { x, y, vx, vy }
 */
export function canopyRest(n, cx, cy, th, R, open, t, ripple) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1), a = (-0.5 + u) * Math.PI * 0.92; // 테두리: 왼끝 → 꼭대기 → 오른끝
    const wob = 1 + ripple * Math.sin(t * 5.3 + u * 7.1) * Math.sin(Math.PI * u);
    const rx = Math.sin(a) * R * open * wob, ry = -Math.cos(a) * R * 0.76 * open * wob;
    const c = Math.cos(th), s = Math.sin(th);
    out.push([cx + rx * c - ry * s, cy + rx * s + ry * c]);
  }
  return out;
}
export function stepCanopy(pts, rest, dt, { k = 160, d = 11, mix = 0.2, maxDev = Infinity }) {
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], [tx, ty] = rest[i];
    p.vx += (-k * (p.x - tx) - d * p.vx) * dt; p.vy += (-k * (p.y - ty) - d * p.vy) * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    // 제자리에서 maxDev 넘게는 안 벌어진다: 빨리 움직여도 천이 꼬이거나 접혀 깨져 보이지 않게(넘친 만큼 빠르기도 덜어 낸다)
    const ex = p.x - tx, ey = p.y - ty, e = Math.hypot(ex, ey);
    if (e > maxDev) { const f = maxDev / e; p.x = tx + ex * f; p.y = ty + ey * f; p.vx *= 0.5; p.vy *= 0.5; }
  }
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    b.x += ((a.x + c.x) / 2 - b.x) * mix; b.y += ((a.y + c.y) / 2 - b.y) * mix;
  }
}

/* ---------- 날개 뼈(뿌리 → 끝 셋) ---------- */
/**
 * 날갯짓: 뿌리 각은 flap 으로 오르내리고, 가운데·끝 마디는 앞 마디를 스프링으로 늦게 따라온다(깃 끝이 뒤처지는 2차 운동).
 * w.a / w.v: 마디 셋의 각(라디안, 몸 기준)·각속도. ph: 날갯짓 위상(라디안). 날갯짓이 몸을 들어 올리는 힘(-1..1)을 돌려준다
 */
export function stepWing(w, dt, { rate, amp, rest = [-0.5, -0.25, -0.15], k = 260, d = 14 }) {
  w.ph += rate * dt;
  const flap = Math.sin(w.ph + 0.45 * Math.sin(w.ph)); // 힘 있는 날갯짓: 한쪽(내리치기)은 빠르게, 되돌리기는 느리게
  const goal = [rest[0] + amp * flap, 0, 0];
  for (let i = 0; i < 3; i++) {
    const tgt = i === 0 ? goal[0] : w.a[i - 1] + rest[i];
    // 가운데·끝 마디도 꽤 단단하게(흐물거리지 않게) — 끝은 살짝만 늦게 따라온다
    const kk = i === 0 ? k * 2.6 : (k * 1.6) / i, dd = i === 0 ? d * 1.6 : (d * 1.3) / Math.sqrt(i);
    w.v[i] += (-kk * (w.a[i] - tgt) - dd * w.v[i]) * dt;
    w.a[i] += w.v[i] * dt;
  }
  return -Math.cos(w.ph); // 내리칠 때(위상 0 근처 → π) 몸을 든다
}
export const makeWing = (rest = [-0.5, -0.25, -0.15]) => ({ ph: 0, a: [rest[0], rest[0] + rest[1], rest[0] + rest[1] + rest[2]], v: [0, 0, 0] });

/** 날개 마디 끝 폭(뿌리 → 끝, S): 몸통 쪽 관절을 도톰하게(사용자 2026-12-15) */
export const WING_WIDTH = [20, 24, 17, 5];
/** 뒷가장자리 가운데 깃이 더 긴 만큼(S): 깃 끝을 잇는 선이 안으로 오목한 아치(날카로워 보였다) 대신 바깥으로 살짝 볼록하다 */
export const WING_BULGE = 8;
/**
 * 뒷가장자리 깃 n 장(뿌리 쪽 → 끝 쪽): 뼈 위 자리 u, 방향(뼈 kd · 뒤쪽 kn 섞기), 길이 len, 반폭 w, 뼈에서 뿌리까지 base.
 * wdAt(u) = 그 자리 날개 폭, k = 길이 단위(S·펼친 정도). 끝으로 갈수록 뼈 쪽으로 눕고 조금 길며, 가운데 깃이 WING_BULGE 만큼 더 길다
 */
export function wingFeathers(n, wdAt, k) {
  return Array.from({ length: n }, (_, j) => {
    const v = n > 1 ? j / (n - 1) : 0.5, u = 0.12 + 0.7 * v, wd = wdAt(u);
    return { u, kd: 0.2 + 0.5 * v, kn: 1 - 0.45 * v, len: wd * 0.8 + (2.5 + 2 * v + WING_BULGE * Math.sin(Math.PI * v)) * k, w: (4.4 - 1.2 * v) * k, base: wd * 0.3 };
  });
}
