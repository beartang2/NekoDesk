/**
 * 방·거실의 복셀 화면 하나(room/VoxelRoom 이 만들고 버린다). 판단은 2D 엔진이 하고(그리기만 쉬게 한다) 여기는 매 장 그 모습(NekoController.stage)을 읽어
 * 방 → 가구·선물(furnish) → 네코(actor) 순서로 그린다. ctrl 이 없으면 네코가 없는 빈 방이라 바뀔 때만 그린다
 */
import { onShapeImage, setShapeAccent } from "../../engine/gift-shape";
import type { NekoController } from "../../engine/neko-engine";
import { onStir } from "../../engine/stir";
import { useNekoFurniture } from "../../furniture/furniture";
import { useNekoGifts } from "../../gifts";
import { place, type GpuMesh, type VoxelView } from "../../voxel/voxel-gl";
import { project, screenBox } from "../../voxel/voxel-pick";
import { HALF } from "../../voxel/voxel-place";
import { camOf, floorGrid, mixCam, roomLight, roomOf, roomShell, toScreen, viewIn, type Cam, type RoomLook, type RoomPlace, type Shot } from "../../voxel/voxel-room";
import { useVoxelMade } from "../../voxel/voxelMade";
import { gathered, gathers, setRoomBurst, setVoxelMap } from "../voxelRoomOn";
import { CatActor, type CatLook } from "./actor";
import type { Gate } from "./door";
import { Arranger } from "./arrange";
import { EmptyHand } from "./empty-hand";
import { emptyStage, rgbOf, type Frame } from "./frame";
import { Furnishing } from "./furnish";
import { Morph } from "./morph";
import { photoOf } from "./photo";
import { Pointer } from "./pointer";
import { Shelf, textOf } from "./shelf";
import { Toss } from "./toss";

/** 화면이 정하는 것(꾸미기·벽지·날씨·카메라) */
export interface SceneLook extends CatLook { accent: string; room: RoomLook; shot: Shot }

export class RoomScene {
  readonly arranger: Arranger;
  private shelf: Shelf; private furnish: Furnishing; private pointer: Pointer; private toss: Toss; private hand: EmptyHand | null; private morph: Morph; private actor: CatActor | null; private calm = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  private last: Frame | null = null; private room: { key: string; shell: GpuMesh; sun: GpuMesh; grid: GpuMesh } | null = null;
  private cam: Cam | null = null; private glide: { from: Cam; t: number; to: Shot } | null = null; private shot: Shot;
  private was = 0; private owed = 0; private raf = 0; private timer = 0; private gone = false; private offs: (() => void)[] = [];

  constructor(private cv: HTMLCanvasElement, private view: VoxelView, private at: RoomPlace, private ctrl: NekoController | null, private look: () => SceneLook) {
    this.shot = look().shot; this.shelf = new Shelf(view, this.calm); this.furnish = new Furnishing(this.shelf); this.morph = new Morph(view); this.toss = this.furnish.toss = new Toss(this.furnish, () => this.last, () => this.actor?.at ?? null, this.calm);
    this.pointer = new Pointer(ctrl, () => this.last, this.furnish, () => (this.actor?.parts.length ? this.actor : null), this.toss); this.hand = ctrl ? null : new EmptyHand(this.toss, this.furnish, () => this.last, this.ask);
    this.actor = ctrl && new CatActor(view, ctrl, this.furnish, this.shelf, this.pointer, this.morph, this.calm); this.arranger = new Arranger(this.furnish, () => this.last, this.ask);
    if (ctrl && this.actor) {
      if (gathers()) this.morph.start("in", gathered); setRoomBurst((dir) => new Promise((ok) => { this.morph.start(dir, ok); this.ask(); }));
      ctrl.setShown(false); ctrl.setPointMap(this.pointer.toStage); ctrl.setPicker(this.pointer.picker); ctrl.setTosser?.(this.toss); ctrl.setMover?.(this.actor.mover); ctrl.setSnapWhole((max) => this.photo(max));
    }
    // 크기가 바뀌면 그 자리에서 바로 그린다: 다음 장까지 미루면 옛 그림이 새 크기로 늘어나 물건이 커졌다 작아졌다 했다
    const ro = new ResizeObserver(() => { if (this.gone) return; this.halt(); this.draw(performance.now()); }), wake = () => { this.was = 0; this.ask(); }; ro.observe(cv);
    document.addEventListener("visibilitychange", wake); cv.addEventListener("webglcontextrestored", this.ask); void useVoxelMade.getState().load();
    this.offs = [() => ro.disconnect(), () => document.removeEventListener("visibilitychange", wake), () => cv.removeEventListener("webglcontextrestored", this.ask), onShapeImage(() => { this.furnish.pictureCame(); this.ask(); }), onStir(this.ask), useNekoGifts.subscribe(this.ask), useNekoFurniture.subscribe(this.ask), useVoxelMade.subscribe(this.ask)];
    this.ask();
  }
  destroy() {
    this.gone = true; this.halt(); this.hand?.destroy(); this.offs.forEach((f) => f()); setVoxelMap(this.at, null);
    if (this.ctrl) { const c = this.ctrl; setRoomBurst(null); c.setPointMap(null); c.setPicker(null); c.setTosser?.(null); c.setMover?.(null); c.setSnapWhole(null); c.setShown(true); } this.view.destroy();
  }
  /** 다음 장을 그려 달라 */
  readonly ask = () => { if (!this.gone && !this.raf && !this.timer) this.raf = requestAnimationFrame(this.draw); };
  private halt() { cancelAnimationFrame(this.raf); clearTimeout(this.timer); this.raf = this.timer = 0; }
  /** 네코가 있으면 1초 30장(누워 자면 15장), 빈 방은 바뀔 때만 */
  private next(ms: number, fps: number) { if (this.raf || this.timer) return; const wait = 1000 / fps - (performance.now() - ms) - 8; if (wait > 8) this.timer = window.setTimeout(() => { this.timer = 0; this.raf = requestAnimationFrame(this.draw); }, wait); else this.raf = requestAnimationFrame(this.draw); }
  private tone = (f: Frame) => ({ cast: { a: 0.22, w: f.room.w, d: f.room.d }, hole: this.actor?.gate.hole(f) });
  private photo(max: number): string | null { const f = this.last, a = this.actor; return f?.stage.cat && a && !this.morph.busy ? photoOf(this.cv, this.view, f, this.tone(f), a.at, max) : null; }

  /** 네코의 시간도 여기서 흐른다: 한 장이 잘못돼도 멈춰 버리지 않고 1초 뒤에 다시 그린다 */
  private draw = (ms: number) => { try { this.paint(ms); } catch (e) { console.error("[neko] 복셀 방", e); this.next(ms, 1); } };
  private paint(ms: number) {
    this.raf = 0; const { ctrl, at, view } = this, W = this.cv.clientWidth, H = this.cv.clientHeight; if (!W || !H) return; const look = this.look(), dt = this.was ? Math.min(0.1, (ms - this.was) / 1000) : 0; this.was = ms;
    // 창 크기를 끄는 중: 엔진이 새 크기를 아직 모르면 먼저 알린다. 옛 자리를 새 방에 그리면 튄다
    if (ctrl) { const s = ctrl.stage; if (Math.abs(s.W - W) >= 1 || Math.abs(s.H - H) >= 1) ctrl.resize(); }
    this.hand?.tick(dt); if (ctrl) { this.owed += dt; const n = Math.floor(this.owed * 120) / 120; if (n > 0) { if (!this.morph.leaving) ctrl.advance(n); this.owed -= n; } }
    const live = ctrl?.stage, stage = live && Math.abs(live.W - W) < 2 && Math.abs(live.H - H) < 2 ? { ...live, cat: live.out ? null : live.cat } : { ...emptyStage(at, W, H), cat: live && !live.out ? live.cat : null, door: live?.door ?? null }, room = roomOf(at, { W, H, S: stage.S, floorY: stage.floorY });
    view.resize(W, H, Math.min(2, window.devicePixelRatio || 1)); setShapeAccent(look.accent); const cam = this.camera(room, look.shot, W / H, dt), eye = viewIn(cam, W / H);
    const f: Frame = { at, W, H, ms, dt, calm: this.calm, resized: !!this.last && (this.last.W !== W || this.last.H !== H), tone: look.accent, ink: rgbOf(look.accent), room, cam, view: eye, stage, wait: live?.out ? live.cat : null, out: [], sheer: [], moving: !!this.glide || !!live?.out };
    this.last = f; if (this.arranger.tick(f)) f.moving = true; ctrl?.repoint?.(); // 마우스는 가만히 있어도 카메라와 네코가 움직인다
    this.furnish.draw(f); this.actor?.draw(f, look); this.shelf.sweep(); const shell = this.shellOf(room, look.room, this.actor?.gate.cut ?? null); f.out.unshift({ mesh: shell.shell, m: place(0, 0, 0) }); f.sheer.unshift({ mesh: shell.sun, m: place(0, 0, 0) }); if (look.shot === "decor") this.grid(f, shell.grid);
    view.draw(eye.m, [...f.out, ...f.sheer], this.tone(f)); this.publish(f); if (f.moving) this.next(ms, stage.cat?.mode === "lie" ? 15 : 30); else this.was = 0;
  }
  /** 카메라: 구도를 바꾸면 0.7초에 걸쳐 돈다. 방 크기가 바뀌면 그 자리에서 맞춘다 */
  private camera(room: Frame["room"], want: Shot, aspect: number, dt: number): Cam {
    if (want !== this.shot) { if (this.cam && !this.calm) this.glide = { from: this.cam, t: 0, to: want }; this.shot = want; } const g = this.glide; if (!g) return (this.cam = camOf(room, this.shot, aspect));
    g.t = Math.min(1, g.t + dt / 0.7); if (g.t >= 1) this.glide = null; return (this.cam = mixCam(g.from, camOf(room, g.to, aspect), g.t));
  }
  /** 벽·바닥은 무대 크기·벽지·하늘·문 구멍이 바뀔 때만 다시 쌓는다 */
  private shellOf(room: Frame["room"], look: RoomLook, cut: Gate["cut"]) {
    const { W, H } = room.stage, key = `${W}|${H}|${room.k}|${textOf(look)}|${cut?.key ?? ""}`, old = this.room; if (old?.key === key) return old; if (old) [old.shell, old.sun, old.grid].forEach((m) => this.view.free(m));
    return (this.room = { key, shell: this.view.upload(roomShell(room, look, cut?.hit)), sun: this.view.upload(roomLight(room, look)), grid: this.view.upload(floorGrid(room, look.accent, HALF)) });
  }
  /** 꾸미기: 바닥의 칸과, 들고 있는 것이 놓일 자리(못 놓으면 붉게) */
  private grid(f: Frame, mesh: GpuMesh) {
    f.sheer.push({ mesh, m: place(0, 0, 0) }); const c = this.furnish.carry, t = this.furnish.find(c?.id); if (!c || !t) return; const m = this.shelf.mark(c.ok ? f.ink : [226, 92, 86]);
    f.sheer.push({ mesh: m, m: c.on === "wall" ? place(c.x, c.y + t.tall / 2, 0.5, 0, 0, 0, [t.hw + 1.5, t.tall / 2 + 1.5, 1]) : place(c.x, c.y + 0.95, c.z, c.yaw, -Math.PI / 2, 0, [t.hw + 1.2, t.hz + 1.2, 1]) });
    if (c.hang) { const { x, y, p } = c.hang, q = f.calm ? 1 : p; f.sheer.push({ mesh: this.shelf.mark(f.ink), m: place(x, y + t.tall / 2, 0.5, 0, 0, 0, [(t.hw + 1.5) * q, (t.tall / 2 + 1.5) * q, 1]) }); } // 벽에 걸리는 중: 걸릴 자리가 차오른다
  }
  /** 화면 쪽(메뉴·말풍선·쓰다듬기)이 읽는 자리 */
  private publish(f: Frame) {
    const { W, H, room, view: { m } } = f, p = this.pointer, a = this.actor;
    setVoxelMap(this.at, {
      picker: p.picker, hand: this.hand, toStage: p.toStage, pointer: () => p.px, toScreen: (x, y) => toScreen(room, m, x, y, a?.at[2] ?? room.shelf),
      corner: (id) => { const t = this.furnish.find(id); if (!t) return null; const b = screenBox(m, W, H, t.m, t.b); return [b.x1, b.y0]; },
      head: () => { if (!f.stage.cat || !a) return null; const [x, y] = project(m, W, H, a.head); return { x, y, r: (11 * H) / (2 * f.cam.half) }; },
    });
  }
}
