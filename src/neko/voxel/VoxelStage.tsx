import { useEffect, useMemo, useRef, useState } from "react";
import type { NekoAppearance } from "../engine/neko-engine";
import { catFace, catMeshes, catPose, tailMatrices, tailRest } from "./voxel-cat";
import { createVoxelView, mul, place, viewOf, type Draw } from "./voxel-gl";
import { glowDisc, propMatrices, propOf, shadowAt, shadowDisc, type PropKind } from "./voxel-prop";
import type { VoxelShape } from "./voxel-shape";
import type { Cloth } from "./voxel-wear";

const HEIGHT = 260;
/** 물건 하나를 네코 옆에 세우거나(shape), 옷을 입혀(wear) 보여 준다. 끌면 돌아간다. 움직이는 부분이 없으면 돌릴 때만 그린다(가만히 두면 GPU 를 안 쓴다) */
export function VoxelStage({ shape, kind = "gift", wear, cat, label }: { shape?: VoxelShape; kind?: PropKind; wear?: readonly Cloth[]; cat: NekoAppearance; label: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null), look = useRef({ yaw: 0.5, pitch: 0.25 }), [dead, setDead] = useState(false);
  const prop = useMemo(() => (shape ? propOf(shape, kind) : null), [shape, kind]), me = useMemo(() => catMeshes(cat, wear), [cat, wear]);
  useEffect(() => {
    const cv = ref.current, view = cv && createVoxelView(cv);
    if (!cv || !view) { setDead(true); return; }
    const pose = { t: 0, sit: prop ? 1 : 0, still: true }, box = prop ?? { min: [0, 0, 0], max: [0, 0, 0] }, wide = box.max[0] - box.min[0], deep = box.max[2] - box.min[2], tall = Math.max(34, box.max[1]);
    // 네코는 왼쪽, 물건은 오른쪽. 둘의 가운데를 돌린다
    const x0 = prop ? -(wide + 6) / 2 : 0, x1 = 13, root = place(x1 - (box.max[0] + box.min[0]) / 2, 0, -(box.max[2] + box.min[2]) / 2), mid = prop ? (x0 - 11 + x1 + wide / 2) / 2 : 0, half = prop ? Math.hypot((x1 + wide / 2 - x0 + 11) / 2, Math.max(deep / 2, 12)) : 24;
    const at = place(x0, 0, prop ? 0 : 3, prop ? 0.35 : -0.9), M = catPose(pose, me, at), tail = tailMatrices(tailRest(pose, M.hip, me.tail.length), M.hip), disc = view.upload(shadowDisc()), still: Draw[] = [
      { mesh: view.upload(me.body), m: M.body }, { mesh: view.upload(me.head), m: M.head }, { mesh: view.upload(catFace(cat, "basic")), m: M.head },
      ...me.tail.map((t, i) => ({ mesh: view.upload(t), m: tail[i] })), ...me.legs.map((l, i) => ({ mesh: view.upload(l), m: M.legs[i] })),
      ...(me.drape?.rows ?? []).map((g, i) => ({ mesh: view.upload(g), m: M.drape[i] })),
      { mesh: disc, m: shadowAt(x0, 0, 0, prop ? 11 : 15, 14) }, ...(prop ? [{ mesh: disc, m: shadowAt(x1, 0, 0, wide * 0.62, deep * 0.7) }] : []),
    ], parts = prop?.parts.map((p) => view.upload(p.mesh)) ?? [], g = prop?.glow, halo = g && view.upload(glowDisc(g.rgb));
    const calm = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches, moving = !calm && !!prop?.parts.some((p) => p.mv);
    let raf = 0;
    const draw = (now: number) => {
      const w = cv.clientWidth || 320, aspect = w / HEIGHT; view.resize(w, HEIGHT, Math.min(2, window.devicePixelRatio || 1));
      const c = viewOf({ ...look.current, at: [mid, tall * 0.46, 0], dist: 400, half: Math.max(tall * 0.62, half / aspect) * 1.06, aspect }), list = [...still];
      if (prop) propMatrices(prop, moving ? now / 1000 : null, root).forEach((m, i) => list.push({ mesh: parts[i], m }));
      if (g && halo) { const p = mul(root, place(g.x, g.y, g.z)); list.push({ mesh: halo, m: c.face(p[12], p[13], p[14], g.r) }); }
      view.draw(c.m, list); raf = moving ? requestAnimationFrame(draw) : 0;
    };
    const ask = () => { if (!raf) raf = requestAnimationFrame(draw); };
    let from: [number, number] | null = null;
    const down = (e: PointerEvent) => { from = [e.clientX, e.clientY]; cv.setPointerCapture?.(e.pointerId); }, up = () => { from = null; };
    const move = (e: PointerEvent) => { if (!from) return; const l = look.current; l.yaw -= (e.clientX - from[0]) * 0.011; l.pitch = Math.min(1.45, Math.max(-0.1, l.pitch + (e.clientY - from[1]) * 0.009)); from = [e.clientX, e.clientY]; ask(); };
    const on = { pointerdown: down, pointermove: move, pointerup: up, pointercancel: up } as Record<string, (e: PointerEvent) => void>;
    Object.entries(on).forEach(([k, f]) => cv.addEventListener(k, f as EventListener)); window.addEventListener("resize", ask); cv.addEventListener("webglcontextrestored", ask); ask();
    return () => { cancelAnimationFrame(raf); Object.entries(on).forEach(([k, f]) => cv.removeEventListener(k, f as EventListener)); window.removeEventListener("resize", ask); cv.removeEventListener("webglcontextrestored", ask); view.destroy(); };
  }, [prop, me, cat]);
  if (dead) return <p className="settings-section__desc">이 기기에서는 3D 화면을 열 수 없습니다.</p>;
  return <canvas ref={ref} role="img" aria-label={label} style={{ display: "block", width: "100%", height: HEIGHT, touchAction: "none", cursor: "grab" }} />;
}
