import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { NekoAppearance } from "./engine/neko-engine";
import { useNekoStore, type NekoStageSettings } from "./nekoStore";
import { touchGift, useNekoGifts, type NekoGift } from "./gifts";

/**
 * 메인 창과 따로 뜬 네코 창(꾸미기·선물함)이 네코 외형·자리와 선물함을 같이 본다. 스토어는 창마다 따로라, 한쪽에서 바뀌면 알리고
 * 다른 창이 받아 맞춘다(저장은 바꾼 창이 이미 했다 — 받은 창은 저장하지 않는다). 받은 것을 맞추는 동안은 다시 알리지 않는다.
 * 외형·자리는 값을 통째로 덮는다. 선물은 바뀐 선물의 바뀐 칸만 주고받는다(사용자 2026-12-22: 선물함에서 바꾼 크기가 그 순간 메인 창이
 * 보낸 목록 — 자리·갖고 논 때만 바뀐 — 에 덮여 되돌아갔다). 그래서 두 창이 거의 같이 다른 칸을 바꿔도 둘 다 남는다
 */
type Msg<T> = { from: string; v: T };

/** 선물 목록의 바뀐 것: 칸 고침(set 바뀐 칸, drop 뺀 칸), 넣은 것, 뺀 것, 순서(id) */
export type GiftOps = { set: { id: string; v: Partial<NekoGift>; drop: string[] }[]; add: NekoGift[]; remove: string[]; order: string[] };

/** 앞 목록 p 에서 뒤 목록 s 로 바뀐 것. 안 바뀌었으면 null. 칸은 같은 객체인지로 본다(스토어는 안 바꾼 칸을 그대로 둔다) */
export function giftOps(p: NekoGift[], s: NekoGift[]): GiftOps | null {
  const before = new Map(p.map((g) => [g.id, g])), now = new Set(s.map((g) => g.id));
  const ops: GiftOps = { set: [], add: [], remove: p.filter((g) => !now.has(g.id)).map((g) => g.id), order: s.map((g) => g.id) };
  for (const g of s) {
    const o = before.get(g.id);
    if (!o) { ops.add.push(g); continue; }
    if (o === g) continue;
    const a = o as unknown as Record<string, unknown>, b = g as unknown as Record<string, unknown>, v: Record<string, unknown> = {}, drop: string[] = [];
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!(k in b)) drop.push(k);
      else if (a[k] !== b[k]) v[k] = b[k];
    }
    if (Object.keys(v).length || drop.length) ops.set.push({ id: g.id, v: v as Partial<NekoGift>, drop });
  }
  const sameOrder = p.length === s.length && p.every((g, i) => g.id === s[i].id);
  return ops.set.length || ops.add.length || ops.remove.length || !sameOrder ? ops : null;
}

/** 받은 바뀐 것을 이 창 목록에 얹는다. 이 창에만 있는 것은 그대로(순서는 끝 쪽) */
export function applyGiftOps(list: NekoGift[], ops: GiftOps): NekoGift[] {
  const gone = new Set(ops.remove);
  let out = list.filter((g) => !gone.has(g.id)).map((g) => {
    const c = ops.set.find((x) => x.id === g.id);
    if (!c) return g;
    const m: Record<string, unknown> = { ...g, ...c.v };
    for (const k of c.drop) delete m[k];
    return m as unknown as NekoGift;
  });
  for (const g of ops.add) if (!gone.has(g.id) && !out.some((o) => o.id === g.id)) out.push(g);
  const at = new Map(ops.order.map((id, i) => [id, i]));
  out = out.map((g, i) => ({ g, i })).sort((a, b) => (at.get(a.g.id) ?? ops.order.length + a.i) - (at.get(b.g.id) ?? ops.order.length + b.i)).map((x) => x.g);
  return out;
}

let started = false;

export function startNekoWindowSync() {
  if (started) return;
  started = true;
  const me = getCurrentWindow().label;
  let applying = false;
  const send = <T>(ev: string, v: T) => { if (!applying) void emit(ev, { from: me, v } satisfies Msg<T>).catch(() => {}); };
  const on = <T>(ev: string, apply: (v: T) => void) =>
    void listen<Msg<T>>(ev, ({ payload }) => {
      if (payload.from === me) return;
      applying = true;
      try { apply(payload.v); } finally { applying = false; }
    }).catch(() => {});

  useNekoStore.subscribe((s, p) => {
    if (s.appearance !== p.appearance) send("neko-sync-appearance", s.appearance);
    if (s.stage !== p.stage) send("neko-sync-stage", s.stage);
  });
  useNekoGifts.subscribe((s, p) => {
    const ops = s.gifts !== p.gifts ? giftOps(p.gifts, s.gifts) : null;
    if (ops) send("neko-sync-gifts", ops);
  });

  on<NekoAppearance>("neko-sync-appearance", (appearance) => useNekoStore.setState({ appearance }));
  on<NekoStageSettings>("neko-sync-stage", (stage) => useNekoStore.setState({ stage }));
  on<GiftOps>("neko-sync-gifts", (ops) => {
    if (!ops || !Array.isArray(ops.order)) return; // 옛 꼴(목록 통째)은 안 받는다 — 같은 버전 창끼리만 뜬다
    // 받은 칸도 이 창에서 방금 바뀐 칸이다: 늦게 도착한 옛 목록(reload)이 덮지 않게
    for (const c of ops.set) touchGift(c.id, [...Object.keys(c.v), ...c.drop]);
    for (const id of [...ops.remove, ...ops.add.map((g) => g.id)]) touchGift(id);
    useNekoGifts.setState((st) => ({ gifts: applyGiftOps(st.gifts, ops) }));
  });
}
