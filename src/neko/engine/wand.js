/**
 * 낚싯대의 막대와 실(방·거실). 자리는 [가로, 아래, 앞]이고 단위는 무대 px 다. 앞뒤는 복셀 방에서만 쓴다(사용자 2026-12-26 — "장난감 막대기는 앞뒤가 없음").
 * 2D 방에서는 늘 0 이라 전과 똑같이 움직인다. 언제 쥐고 놓는지, 네코가 어떻게 쫓는지는 엔진(neko-engine)이 정한다
 */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (dt, rate) => 1 - Math.exp(-dt * rate);

/** 쥔 막대가 앞뒤로 기운 각(+ = 앞으로). 벽 앞에서는 앞으로, 앞 끝에서는 뒤로 — 가로처럼 방 안쪽을 본다 — 조금 기울고, 앞뒤로 옮기는 동안은 가는 쪽으로 더 기운다 */
export class Lean {
  a = 0; v = 0; z = null;
  /** z = 손의 앞뒤 자리, deep = 방의 앞뒤 길이, fast = 이만큼 빠르면 다 기운다(px/초), calm = 움직임 줄이기 */
  step(dt, z, deep, fast, calm = false) {
    const v = this.z === null || !(dt > 0) ? 0 : (z - this.z) / dt; this.z = z; this.v += (v - this.v) * ease(dt, 12);
    const to = 0.3 * clamp(1 - (2 * z) / deep, -1, 1) + (calm ? 0 : 0.55 * clamp(this.v / fast, -1, 1)); this.a += (to - this.a) * ease(dt, 9); return this.a;
  }
  reset() { this.a = this.v = 0; this.z = null; }
}
/** 손잡이에서 막대 끝까지. ang = 옆으로 기운 각(0 = 위), lean = 앞으로 기운 각. 막대 길이 L 은 늘 같다 */
export const rodTip = (hand, L, ang, lean) => [hand[0] + Math.sin(ang) * Math.cos(lean) * L, hand[1] - Math.cos(ang) * Math.cos(lean) * L, hand[2] + Math.sin(lean) * L];

/**
 * 실 한 스텝: 베를레(속도 = 이번 자리 − 지난 자리, 조금 줄인다) + 중력, 마디 길이 맞추기. 첫 마디는 막대 끝, 물고 있으면(bite) 끝 마디는 입으로 끌려온다.
 * g = 이번 스텝에 떨어지는 거리, seg = 마디 길이, floor = 바닥 y, wall = 이보다 뒤로는 못 간다(없으면 null)
 */
export function stepString(P, tip, { g, seg, floor, wall = null, bite = null }) {
  const last = P.length - 1;
  for (let i = 1; i <= last; i++) {
    const p = P[i], vx = (p.x - p.ox) * 0.985, vy = (p.y - p.oy) * 0.985, vz = (p.z - p.oz) * 0.985;
    p.ox = p.x; p.oy = p.y; p.oz = p.z; p.x += vx; p.y += vy + g; p.z += vz;
  }
  [P[0].x, P[0].y, P[0].z] = tip;
  for (let k = 0; k < 6; k++) {
    for (let i = 0; i < last; i++) {
      const a = P[i], b = P[i + 1], dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.hypot(dx, dy, dz) || 1e-6, f = (d - seg) / d, q = i === 0 ? 1 : 0.5;
      if (i > 0) { a.x += dx * f * q; a.y += dy * f * q; a.z += dz * f * q; } b.x -= dx * f * q; b.y -= dy * f * q; b.z -= dz * f * q;
    }
    if (bite) { const t = P[last]; t.x += (bite[0] - t.x) * 0.5; t.y += (bite[1] - t.y) * 0.5; t.z += (bite[2] - t.z) * 0.5; } // 순간이동 없이
    for (let i = 1; i <= last; i++) { const p = P[i]; p.y = Math.min(p.y, floor); if (wall !== null) p.z = Math.max(p.z, wall); }
  }
}
/**
 * 문 입이 실 끝(toy)을 끌어당기는 자리: k(0~1, 무는 순간부터 커진다)만큼 입으로, 실이 닿는 데까지만 — 늘어났다 튕겨 돌아오지 않는다.
 * 실이 닿는 데서 입이 slip 보다 멀면 놓친다(null)
 */
export function biteAt(toy, tip, mouth, k, reach, slip) {
  const d = Math.hypot(...mouth.map((v, i) => v - tip[i])), f = Math.min(1, reach / (d || 1)); if (d - reach > slip) return null;
  return mouth.map((v, i) => { const from = [toy.x, toy.y, toy.z][i]; return from + (tip[i] + (v - tip[i]) * f - from) * k; });
}
/** 통째로 그 깊이에 둔다(입체 화면이 막 떴거나 사라졌다). slack = 마디마다 이만큼 앞으로 — 남는 실이 앞으로 눕는다(곧으면 제자리에서 접혀 장난감이 거꾸로 선다) */
export function setDepth(P, z, slack = 0) { P.forEach((p, i) => { p.z = p.oz = z + i * slack; }); }
