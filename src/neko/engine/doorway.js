/**
 * 고양이 문을 지나는 차례(사용자 2026-12-26 — 방 ↔ 거실, 2026-12-31 — 마당과 산책도). 방·거실에서는 옆 벽에, 마당에서는 네코 곁에 홀로 선다. 문의 셈은 cat-door, 2D 그림은 cat-door-art.
 *   나가기 leave: 하던 것을 마치면 문이 솟고 → 문 앞까지 걷고 → 열리면 지나가 문 너머로(gone) → 문이 닫혀 가라앉으면 "exit" 한 번
 *   들어오기 enter: 문이 솟는 동안은 문 너머 → 열리면 지나 들어와 → 제 갈 길로(eng.arrive)
 * 지나는 동안(busy) 엔진은 걸음을 여기에 맡긴다. 복셀이면 저쪽 몸이 걷고(mover.pass) 문짝·귀도 저쪽이 민다
 * eng(엔진이 주는 것): view() 무대 치수 · plant(side, way) 문 자리를 정하고 실제로 쓸 쪽을 답한다(마당은 자리가 모자라면 반대쪽) · mover() 입체 몸(near = 문 앞에 다 왔나) · calm() 움직임 줄이기 · ready() 나설 수 있나 · afoot() 걷거나 서 있나 · rise() 다 일어섰나(앉아 있으면 일으킨다) · pace() 걸음 빠르기 · walk(dt, x, pace) 그리로 한 스텝(닿았으면 true)
 *   · place(x, dir) 그 자리에 세우기 · high() 지날 문의 높이 · line() 몸의 윗선 · ears(b) b 만큼 접은 귀 · left() 다 나갔다 · exit(side) 문까지 닫혔다 · arrive(side) 다 들어왔다 · stand() 무대 안에 세우기 · bare() 복셀 방인데 입체 몸이 아직 없나 · free() 받아 둔 활동을 해도 된다
 */
import { CatDoor, EarFold, flapCeil, flapNeed, foldNeed } from "./cat-door.js";
import { doorAt, doorClip, doorReach, drawDoor } from "./cat-door-art.js";

const /** 문까지는 총총(FAR 보다 멀면 멀수록 RUN 까지 빨리), 문을 지날 땐 조금 천천히 */ TROT = 1.8, RUN = 3.2, FAR = 350, SQUEEZE = 1.35, /** 문 앞에 서는 자리(몸 가운데에서 문까지) */ FRONT = 74, /** 이만큼(초) 꼼짝 못 하면 지난 셈 친다 */ STUCK = 6;
/** 문 너머에서 아무도 안 불러들이면 이만큼(초) 뒤 스스로 돌아온다. 엔진이 도는 동안만 센다 — 마당·산책 중엔 방 엔진이 멈춰 있다 */
export const LOST = 6;

export class Doorway {
  door = null; /** 문 너머에 있다(안 보인다) */ gone = false; /** 문으로 가거나 지나는 중 */ passing = false;
  wish = null; /** 나가는 대로 돌아온다 */ recall = false; side = "right"; high = 0; near = false; still = 0; lost = 0; was = 0; held = false; ears = new EarFold();
  constructor(eng) { this.eng = eng; }
  get busy() { return this.passing || this.gone; }
  /** 나서려 할 때부터 다 들어올 때까지: 그사이 고른 활동은 받아 둔다 */
  get away() { return this.busy || !!this.wish; }
  /** 문간이다: 잡거나 누를 수 없다(벽 너머로 끌려 나온다) */
  get between() { return this.gone || this.near; }
  /** 2D 문의 자리. 무대 크기가 바뀌면 따라 옮긴다 */
  spot(side = this.side, grow = this.door ? this.door.grow : 1) { return doorAt(side, this.eng.view(), this.high || undefined, grow); }

  /** 이쪽 문으로 나간다. 여러 번 일러도 된다 */
  leave(side) { this.recall = false; if (!this.busy) this.wish = side; }
  /** 이쪽 문으로 들어온다 */
  enter(side) {
    if (this.passing && this.door && this.door.way > 0) return; // 이미 들어오는 중
    this.side = this.eng.plant(side, 1); this.wish = null; this.recall = false; this.behind(); this.open(1); this.gone = this.passing = true;
  }
  /** 나가려던 것을 그만둔다. 문에 닿기 전이면 그 자리에 서고 문은 도로 닫힌다. 이미 문간이거나 나갔으면 문이 닫힌 뒤 바로 같은 문으로 돌아온다 */
  turnBack() {
    if (!this.wish && !this.gone) return;
    if (this.between) { if (this.wish) this.recall = true; else if (!this.passing) this.lost = LOST; return; }
    this.wish = null; if (this.passing) { this.passing = false; if (this.door) this.door.pass(); this.eng.stand(); }
  }
  /** 문 너머 선 자리. 문의 높이도 그 무대에서 잰다 */
  behind() { this.high = this.eng.high(); const d = this.spot(this.side, 1); this.eng.place(d.x + d.out * FRONT * this.eng.view().S, -d.out); }
  /** 다 걷고 무대에 그냥 서 있는 것으로 */
  home() { this.door = this.wish = null; this.recall = false; this.gone = this.passing = this.near = false; this.lost = 0; }
  open(way) { this.door = new CatDoor(this.side, way, this.eng.calm()); this.near = false; this.still = 0; }
  /**
   * 방(moved)이나 그리는 쪽이 바뀌었다: 서 있던 문은 두고 온다. 들어오던 길이면 새 무대에서 처음부터 들어오고, 다 나갔으면 나간 것이고, 나가던 길이면
   * 안에 서서 다시 나선다(방이 바뀌었으면 그만둔다). 걷던 채로 두면 안 된다 — 엔진의 걸음은 갈 곳이 있어야 한다
   */
  settle(moved) {
    const { eng, wish, gone, passing } = this; this.door = null; this.passing = this.near = false;
    if (passing && !wish) this.enter(this.side); else if (gone) { this.wish = null; this.lost = LOST - 1; if (wish) eng.exit(wish); } else { if (passing) eng.stand(); if (moved) this.wish = null; }
  }

  /** 한 스텝. true = 걸음을 여기서 했다 */
  step(dt) {
    const { eng } = this, was = this.held; this.held = this.away; if (was && !this.held) eng.free();
    if (this.gone && !this.wish && eng.bare()) return true; // 복셀 방이 아직 안 떴다: 문 너머에서 기다린다(2D 로 먼저 들어오다 말지 않게)
    if (!this.door && this.gone && (this.lost += dt) > LOST) this.enter(this.side);
    if (!this.busy && !this.door && this.wish && eng.ready()) { this.side = this.wish = eng.plant(this.wish, -1); this.high = eng.high(); this.passing = true; this.near = false; this.still = 0; }
    const shut = this.door && this.door.step(dt);
    if (this.passing) this.walk(dt);
    if (!eng.mover()) this.squeeze(dt);
    if (shut) { this.door = null; if (this.gone && this.wish) { const side = this.wish; this.wish = null; this.lost = this.recall ? LOST : 0; this.recall = false; eng.exit(side); } }
    return this.busy;
  }
  walk(dt) {
    const { eng } = this, { S } = eng.view(), d = this.spot(), x = eng.x(), pace = eng.pace() * (this.near ? SQUEEZE : Math.min(RUN, TROT * Math.max(1, Math.abs(x - d.x) / (FAR * S)))), mover = eng.mover();
    if (!this.gone && !eng.afoot()) { this.passing = this.near = false; if (this.door) this.door.pass(); return; } // 잡혔다: 문은 도로 닫힌다. 내려오면 다시 나선다(wish)
    if ((this.still += dt) > STUCK) { this.through(); return; }
    if (!this.gone && !eng.rise()) return; // 앉거나 누워 있었으면 일어난 뒤에
    if (mover) {
      if (!this.door) this.open(-1); if (this.door.way > 0 && !this.door.open) return;
      const r = mover.pass(dt, this.door, pace); if (!r) return; this.gone = false; this.near = r.near; if (r.far > 1e-3) this.still = 0; eng.moved(dt, r); if (r.done) this.through(); return;
    }
    const off = (x - d.x) * d.out; if (Math.abs(x - this.was) > 0.02 * S) this.still = 0; this.was = x;
    if (!this.door && off <= -FRONT * S * 0.97) this.open(-1); // 문이 솟을 자리에서 비켜난 뒤에 연다
    if (!this.door || !this.door.open) { if (this.gone) this.behind(); else eng.walk(dt, d.x - d.out * FRONT * S, pace); return; } // 기다리는 사이 무대 크기가 잡히면 따라 옮긴다
    this.gone = false; this.near ||= this.door.way > 0 || off > -FRONT * 1.4 * S; eng.walk(dt, d.x - d.out * this.door.way * 190 * S, pace);
  }
  /** 다 지났다 */
  through() { this.passing = this.near = false; if (this.door) this.door.pass(); if (this.wish) { this.gone = true; if (!this.door) this.open(-1), this.door.pass(); this.eng.left(); } else { this.gone = false; this.eng.arrive(this.side); } }
  /** 2D: 몸이 문짝을 밀고, 문짝과 틀 밑에서 귀가 접힌다 */
  squeeze(dt) {
    const { eng, door } = this; let fold = 0;
    if (door) {
      const { S, floorY } = eng.view(), d = this.spot(this.side, 1), dir = -d.out * door.way, put = ([x, y]) => [((x - d.x) * dir) / S, (floorY - y) / S], line = this.near ? [...eng.line(), ...eng.ears(1)].map(put) : []; // 다 접힌 귀는 단단하다
      door.flap.step(dt, flapNeed(line, d.size), dir, door.calm);
      if (this.near) { fold = foldNeed((b) => eng.ears(b).every((p) => { const [u, y] = put(p), c = flapCeil(u, door.flap.a * dir, d.size); return (Math.abs(u) > 5 || y < d.size.H - 1) && (c === null || y <= c); })); if (line.every(([u]) => u > 2)) this.through(); }
      if (door.calm) this.ears.b = fold;
    }
    this.ears.step(dt, fold);
  }

  /* ----- 2D 그리기 ----- */
  /** ink = { dark, ptc } */
  draw(g, ink) { drawDoor(g, this.spot(), { ...ink, a: this.door.flap.a }); }
  reach(add) { doorReach(this.spot())(add); }
  /** 네코 그리기(paint)를 문에 맞춰 오려 낸다 */
  within(g, paint) { if (!this.door || !this.near) { paint(); return; } g.save(); const d = this.spot(); doorClip(g, d, this.door.flap.a, -d.out * this.door.way); try { paint(); } finally { g.restore(); } }
}
