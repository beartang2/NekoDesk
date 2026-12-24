// 기억·속마음·생각·지식 노트·생각 기록(SettingsModal 에서 옮김)
import { useState, useEffect, useCallback, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { memoryApi } from "../../api/tauri";
import { appEvents } from "../../lib/events";
import { Trash2, ChevronUp, ChevronDown } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import type { Memory } from "../../agent/types";
import { forgetNote, loadMind, type MindNote } from "../../agent/mind/neko-mind";
import { listKnowledge, type KnowNote } from "../../agent/mind/knowledge-notes";
import { heartNow, removeTrait, TRAIT_KINDS, TRAIT_NAME, type NekoHeart, type Trait } from "../../agent/mind/neko-heart";
import { loadBrain, loadThinkLog, type Brain, type ThinkDay } from "../../agent/mind/neko-brain";
import { NekoBrain, regionColor } from "../../neko/settings/NekoBrain";
import { useNekoStore } from "../../neko/nekoStore";
import { Collapse, IconButton, listItem, smoothToggle, useRowsTween } from "../ui";
import { Fold } from "../Fold";
import { openWalkLog } from "../../neko/walk/walkLogOpen";
import { MEMORY_CAP, nekoNameOf, useSettingsStore } from "../../stores/settingsStore";
import { josa } from "../../lib/hangul";

const MEMORY_KIND_LABELS: Record<string, string> = {
  fact: "사실",
  preference: "취향",
  project: "진행 중",
  reference: "자료",
  // 산책에서 알게 된 것 + 속마음 굳히기가 기억으로 보낸 것(agent/heart-fold, docs/neko-heart.md §9)
  neko: "네코",
};

/**
 * 기억·정리 기록·속마음은 5개씩 넘겨 본다. 지워서 줄면 마지막 쪽으로 당긴다(쪽 번호를 그릴 때 자른다).
 * 한 줄로 잘린 줄은 눌러서 펼친다(open·toggle) — 한 목록에서 하나만(사용자 결정 2026-12-11: 다른 줄을 펴면 앞의 것은 접힌다),
 * 쪽을 넘기면 접는다(돌아와도 접혀 있다)
 */
const PAGE = 5;
function usePage<T>(items: T[]) {
  const [want, setWant] = useState(0);
  const [open, setOpen] = useState<string | number | null>(null);
  const last = Math.max(0, Math.ceil(items.length / PAGE) - 1);
  const page = Math.min(want, last);
  const setPage = (p: number) => { setWant(p); setOpen(null); };
  const toggle = (id: string | number) => setOpen((prev) => (prev === id ? null : id));
  return { page, last, setPage, shown: items.slice(page * PAGE, page * PAGE + PAGE), total: items.length, open, toggle };
}

function Pager({ page, last, setPage, total }: ReturnType<typeof usePage>) {
  if (total <= PAGE) return null;
  return (
    <div className="memory-pager">
      <span className="memory-pager__at">{page * PAGE + 1}–{Math.min(total, page * PAGE + PAGE)} / {total}</span>
      <IconButton label="이전 5개" disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronUp size={12} /></IconButton>
      <IconButton label="다음 5개" disabled={page === last} onClick={() => setPage(page + 1)}><ChevronDown size={12} /></IconButton>
    </div>
  );
}

/**
 * 고양이가 기억해둔 것들. 지우는 수단이 없으면 기억은 무섭기만 하다 — 무엇을
 * 알고 있는지 보이고 지울 수 있어야 한다.
 */
export function MemoriesSection() {
  const [memories, setMemories] = useState<Memory[]>([]);

  const refresh = useCallback(async () => {
    try {
      setMemories(await memoryApi.list());
    } catch {
      setMemories([]);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  // 다른 기기에서 기억이 왔다
  useEffect(() => appEvents.on("syncChanged", ({ colls }) => { if (colls.includes("memory")) void refresh(); }), [refresh]);

  const name = useSettingsStore(nekoNameOf);
  // 목록은 최근 저장한 것이 위(memory_list 가 created_at DESC 로 준다)
  const memPage = usePage(memories);
  // 한 줄로 잘린 기억은 눌러서 펼쳐 읽는다(쪽을 넘기면 접힌다)
  const { open, toggle } = memPage;
  // 펼친 줄은 높이째 열리고 아래 줄이 같이 밀린다. 옆 줄의 자리 움직임(motion layout)은 줄이 빠지고 들 때만
  const listRef = useRef<HTMLDivElement>(null);
  useRowsTween(listRef, open);
  const ids = memPage.shown.map((m) => m.id).join();

  async function remove(id: number) {
    await memoryApi.delete(id).catch(() => {});
    setMemories((prev) => prev.filter((m) => m.id !== id));
  }

  return (
    <section className="settings-section">
      <h3 className="settings-section__title">{name}의 기억</h3>
      <p className="settings-section__desc">
        대화하면서 알게 된 것입니다. 다음 대화에서 관련된 것만 자동으로 떠올립니다.
      </p>
      {memories.length === 0 ? (
        <div className="settings-empty">기억한 것이 없습니다.</div>
      ) : (
        <div className="rule-list" ref={listRef}>
          <AnimatePresence mode="popLayout" initial={false}>
            {memPage.shown.map((m) => (
              // layout="position": 크기까지 늘려 그리면 글자가 찌그러진다. 펼치기는 높이째(useRowsTween) — layout 은 줄이 빠지고 들 때만(ids)
              <motion.div className={`rule-row${open === m.id ? " memory-row--open" : ""}`} key={m.id} data-tween={m.id} {...listItem} layout="position" layoutDependency={ids}>
                <span className="memory-row__kind">{MEMORY_KIND_LABELS[m.kind] ?? m.kind}</span>
                <button type="button" className="memory-row__text" aria-expanded={open === m.id} onClick={() => toggle(m.id)}>
                  <span className="rule-row__key">{m.content}</span>
                </button>
                <IconButton label="잊기" danger onClick={() => remove(m.id)}><Trash2 size={12} /></IconButton>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}
      <Pager {...memPage} />
    </section>
  );
}

const MIND_AT = new Intl.DateTimeFormat("ko-KR", { month: "numeric", day: "numeric" });

/**
 * 네코의 생각(옛 이름 속마음 — agent/neko-heart, docs/neko-heart.md §9, 이름은 docs/neko-about-page.md §1): 관심사·교양·철학·성격·
 * 가치관·정체성 — 쉴 때 하루 한 번 노트(사건)가 굳은 것, 하나씩 지울 수 있다(사용자 결정: 고치지는 않고 지우기만). 비밀은 접힌 칸,
 * 눌러야 보인다(사용자 결정). 노트는 머릿속 칸(BrainSection), 정리 기록은 생각 정리 칸(ThinkLogSection). 맥·폰이 같이 본다(neko_heart2)
 */
export function MindNotesSection() {
  const name = useSettingsStore(nekoNameOf);
  const [heart, setHeart] = useState<NekoHeart>(heartNow());
  // loadMind 가 성격도 같이 읽는다(heartNow)
  const refresh = useCallback(() => { void loadMind().then(() => setHeart(heartNow())); }, []);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => appEvents.on("syncChanged", ({ colls }) => { if (colls.includes("setting")) refresh(); }), [refresh]);
  async function drop(t: Trait) {
    setHeart(await removeTrait(t.id));
  }
  const byKind = TRAIT_KINDS.filter((k) => k !== "secret").map((k) => [k, heart.traits.filter((t) => t.kind === k)] as const).filter(([, ts]) => ts.length);
  const secrets = heart.traits.filter((t) => t.kind === "secret");
  const untold = secrets.filter((t) => !t.told).length;
  // 속마음·비밀도 기억처럼 5개씩 넘겨 본다(사용자: 속마음 목록 페이징이 빠졌다 — 최대 40줄이 한 번에 늘어섰다). 줄은 눌러서 펼친다
  const traitPage = usePage(byKind.flatMap(([k, ts]) => ts.map((t) => [t, TRAIT_NAME[k]] as const)));
  const secretPage = usePage(secrets);
  // 줄 펼치기는 높이째, 쪽을 넘기면 기억 목록처럼 줄이 빠지고 든다
  const traitsRef = useRef<HTMLDivElement>(null);
  const secretsRef = useRef<HTMLDivElement>(null);
  useRowsTween(traitsRef, traitPage.open);
  useRowsTween(secretsRef, secretPage.open);
  const traitIds = traitPage.shown.map(([t]) => t.id).join();
  const secretIds = secretPage.shown.map((t) => t.id).join();
  const traitRow = (t: Trait, kind: string, p: { open: string | number | null; toggle: (id: string) => void }, ids: string) => (
    <motion.div className={`rule-row${p.open === t.id ? " memory-row--open" : ""}`} key={t.id} data-tween={t.id} {...listItem} layout="position" layoutDependency={ids}>
      <span className="memory-row__kind">{kind}</span>
      <button type="button" className="memory-row__text" aria-expanded={p.open === t.id} onClick={() => p.toggle(t.id)}>
        <span className="rule-row__key">{t.text}</span>
      </button>
      <span className="mind-row__at">{t.n}번 · {MIND_AT.format(new Date(t.since))}부터</span>
      <IconButton label="지우기" danger onClick={() => void drop(t)}><Trash2 size={12} /></IconButton>
    </motion.div>
  );
  return (
    <section className="settings-section">
      <h3 className="settings-section__title">{name}의 생각</h3>
      <p className="settings-section__desc">
        {josa(name, "이/가")} 어떤 생각을 하는 고양이인지입니다. 낮잠 잘 때 하루 한 번 최근 노트를 보고 관심사·교양·철학·성격·가치관·정체성을
        정리하고, 알게 된 사실은 기억으로 옮깁니다. 맥과 폰이 같이 씁니다.
      </p>
      {byKind.length === 0 && secrets.length === 0 ? (
        <div className="settings-empty">아직 정리된 생각이 없습니다.</div>
      ) : (
        <>
          <div className="rule-list" ref={traitsRef}>
            <AnimatePresence mode="popLayout" initial={false}>
              {traitPage.shown.map(([t, kind]) => traitRow(t, kind, traitPage, traitIds))}
            </AnimatePresence>
          </div>
          <Pager {...traitPage} />
        </>
      )}
      {secrets.length > 0 && (
        <details className="memory-tidy-log">
          <summary onClick={smoothToggle}>비밀 {secrets.length}개{untold ? ` — 아직 말 안 함 ${untold}개` : ""}, 눌러서 보기</summary>
          <div className="rule-list" ref={secretsRef}>
            <AnimatePresence mode="popLayout" initial={false}>
              {secretPage.shown.map((t) => traitRow(t, t.told ? "털어놓음" : "비밀", secretPage, secretIds))}
            </AnimatePresence>
          </div>
          <Pager {...secretPage} />
        </details>
      )}
    </section>
  );
}

/**
 * 네코의 머릿속(docs/neko-about-page.md §2·§3, docs/neko-knowledge.md §10): 고양이 옆모습 안의 뇌 그림(영역 = 요즘 생각하는 큰 주제,
 * 크기 = 비중)과 그 아래 두 목록 — 아직 못 푼 '궁금한 것'(최근 5개)과 궁금증을 풀어 굳힌 '지식 노트'(주제 · 고친 날, 눌러서 알게 된 줄·
 * 출처·산책 기록). 영역을 누르면(그림이나 칩) 그 영역 칸(이름·한 줄·탐구 주제)이 열리고 두 목록이 그 영역 것으로 — 다시 누르면 전체로.
 * 하고 싶은 것·꿈 노트는 안에서만 쓰고 여기엔 안 보인다(사용자 결정). 주제가 없으면 빈 뇌만(글 없이)
 */
function BrainSection() {
  const name = useSettingsStore(nekoNameOf);
  const appearance = useNekoStore((s) => s.appearance);
  const [brain, setBrain] = useState<Brain>({ regions: [] });
  const [wonders, setWonders] = useState<MindNote[]>([]);
  const [know, setKnow] = useState<KnowNote[]>([]);
  const [pick, setPick] = useState<string | null>(null);
  const refresh = useCallback(() => {
    void loadBrain().then(setBrain).catch(() => {});
    void loadMind().then((m) => setWonders(m.notes.filter((n) => n.kind === "wonder").reverse())).catch(() => {});
    void listKnowledge().then(setKnow).catch(() => {});
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => appEvents.on("syncChanged", ({ colls }) => { if (colls.includes("setting")) refresh(); }), [refresh]);
  const region = brain.regions.find((r) => r.id === pick) ?? null;
  const asks = (region ? region.notes.filter((n) => n.kind === "wonder") : wonders).slice(0, WONDERS_SHOWN);
  const page = usePage(region ? region.knowledge : know);
  const choose = (id: string | null) => { setPick(id); page.setPage(0); };
  async function remove(n: MindNote) {
    await forgetNote(n);
    refresh();
  }
  return (
    <section className="settings-section">
      <h3 className="settings-section__title">{name}의 머릿속</h3>
      <NekoBrain regions={brain.regions} picked={region ? region.id : null} onPick={choose} appearance={appearance} />
      {brain.regions.length > 0 && (
        <div className="brain-chips">
          {brain.regions.map((r) => (
            <button key={r.id} type="button" className="brain-chip" aria-pressed={region?.id === r.id} onClick={() => choose(region?.id === r.id ? null : r.id)}>
              <span className="brain-chip__dot" style={{ background: regionColor(r) }} />
              <span className="brain-chip__name">{r.name}</span>
            </button>
          ))}
        </div>
      )}
      <Collapse open={!!region} swap={region?.id ?? null}>
        {region && (
        <div className="brain-region">
          <div className="brain-region__name"><span className="brain-chip__dot" style={{ background: regionColor(region) }} />{region.name}</div>
          {region.line && <p className="brain-region__line">{region.line}</p>}
          {region.topics.length > 0 && (
            <ul className="brain-region__topics">
              {region.topics.map((t) => (
                <li key={t.topic}>
                  <span className="brain-region__topic">{t.topic}</span>
                  <span className="mind-row__at">{t.times}번 · {dayShort(t.last)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        )}
      </Collapse>
      {asks.length > 0 && (
        <>
          <div className="brain-notes__label">궁금한 것</div>
          <div className="rule-list">
            {asks.map((n) => (
              <div className="rule-row memory-row--open" key={`${n.at}${n.text}`}>
                <span className="memory-row__text"><span className="rule-row__key">{n.text}</span></span>
                <span className="mind-row__at">{MIND_AT.format(new Date(n.at))}</span>
                <IconButton label="지우기" danger onClick={() => void remove(n)}><Trash2 size={12} /></IconButton>
              </div>
            ))}
          </div>
        </>
      )}
      {page.total > 0 && (
        <>
          <div className="brain-notes__label">지식 노트</div>
          <div className="rule-list">
            {page.shown.map((k) => {
              // 기억 목록처럼 눌러서 펼친다(쪽을 넘기면 접힌다). 펼치면 알게 된 줄·출처·산책 기록
              const isOpen = page.open === k.id;
              return (
                <div key={k.id}>
                  <div className={`rule-row${isOpen ? " memory-row--open" : ""}`}>
                    <button type="button" className="memory-row__text" aria-expanded={isOpen} onClick={() => page.toggle(k.id)}>
                      <span className="rule-row__key">{k.topic}</span>
                    </button>
                    <span className="mind-row__at">{MIND_AT.format(new Date(k.updated || k.created))}</span>
                  </div>
                  <Fold open={isOpen}><KnowBody k={k} /></Fold>
                </div>
              );
            })}
          </div>
          <Pager {...page} />
        </>
      )}
    </section>
  );
}

/** 궁금한 것은 최근 것부터 이만큼(짧은 목록) */
const WONDERS_SHOWN = 5;

/** 지식 노트를 펼친 칸: 알게 된 줄, 출처(기본 브라우저로 — http·https 만), 이 노트를 자라게 한 산책(그 날짜 — 산책 기록이 열린다) */
function KnowBody({ k }: { k: KnowNote }) {
  const day = (ms: string) => { const d = new Date(Number(ms)); return Number.isFinite(d.getTime()) ? `${d.getMonth() + 1}월 ${d.getDate()}일` : ""; };
  return (
    <div className="know-body">
      <ul className="know-body__lines">{k.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
      {(k.sources.length > 0 || k.walks.length > 0) && (
        <div className="know-body__links">
          {k.sources.filter((s) => /^https?:\/\//.test(s.url)).map((s) => (
            <a key={s.url} href={s.url} onClick={(e) => { e.preventDefault(); void invoke("open_external_url", { url: s.url }).catch(() => {}); }}>{s.title}</a>
          ))}
          {k.walks.map((w) => day(w) && (
            <button key={w} type="button" className="know-body__walk" onClick={() => void openWalkLog(w)}>{day(w)}</button>
          ))}
        </div>
      )}
    </div>
  );
}

/** "2026-11-29" → "11. 29."(노트 날짜와 같은 꼴 — 날짜만 있는 글이라 시간대로 하루 밀리지 않게 글자로 읽는다) */
const dayShort = (day: string) => { const [, m, d] = day.slice(0, 10).split("-"); return `${Number(m)}. ${Number(d)}.`; };
/** "2026-11-29" → "11월 29일" */
const dayLabel = (day: string) => { const [, m, d] = day.split("-"); return `${Number(m)}월 ${Number(d)}일`; };

/**
 * 생각 정리(docs/neko-about-page.md §4): 쉴 때 한 기억 정리·생각 굳히기·머릿속 묶기 기록을 하루 한 칸으로(agent/neko-brain loadThinkLog).
 * 접힌 칸, 5일씩 넘겨 본다. 기록이 없으면 칸도 없다
 */
function ThinkLogSection() {
  const [days, setDays] = useState<ThinkDay[]>([]);
  useEffect(() => { void loadThinkLog().then(setDays).catch(() => {}); }, []);
  const page = usePage(days);
  if (!days.length) return null;
  // from = 없어진 글(줄 그음), to = 새 글, note = 그 밖의 알림(줄 없이 흐리게)
  const row = (key: string, from: string | null, to: string | null, note?: string) => (
    <div key={key} className="memory-tidy-log__merge">
      {from !== null && <span className="memory-tidy-log__from">{from}</span>}
      {note && <span className="think-log__note">{note}</span>}
      {to !== null && <span className="memory-tidy-log__to">{to}</span>}
    </div>
  );
  return (
    <section className="settings-section">
      <details className="memory-tidy-log think-log">
        <summary onClick={smoothToggle}>생각 정리 {days.length}번</summary>
        {page.shown.map((d) => {
          const memory = d.merges.length + d.drops.length > 0;
          const thought = d.add.length + d.revise.length + d.drop.length + d.remember.length > 0 || d.keep > 0;
          return (
            <div key={d.day} className="memory-tidy-log__day">
              <div className="memory-tidy-log__at">{dayLabel(d.day)}</div>
              {memory && <div className="think-log__part">기억</div>}
              {d.merges.map((m, i) => row(`m${i}`, m.from.join(" · "), `→ ${m.to}`))}
              {d.drops.map((x, i) => row(`md${i}`, x, "→ 지움(찾아볼 수 있어서)"))}
              {thought && <div className="think-log__part">생각</div>}
              {d.add.map((x, i) => row(`a${i}`, null, `+ ${x}`))}
              {d.revise.map((x, i) => row(`r${i}`, x.from, `→ ${x.to}`))}
              {d.drop.map((x, i) => row(`d${i}`, `− ${x}`, null))}
              {d.remember.map((x, i) => row(`k${i}`, null, null, `기억으로: ${x}`))}
              {d.keep > 0 && row("keep", null, null, `다시 확인 ${d.keep}개`)}
              {d.brain && d.brain.regions.length > 0 && <div className="think-log__part">머릿속</div>}
              {d.brain && d.brain.regions.length > 0 && row("b", null, d.brain.added.length ? `+ ${d.brain.added.join(" · ")}` : null, d.brain.regions.join(" · "))}
              {d.brain && d.brain.removed.length > 0 && row("br", `− ${d.brain.removed.join(" · ")}`, null)}
            </div>
          );
        })}
        <Pager {...page} />
      </details>
    </section>
  );
}

/**
 * 기억 상한(기억 잊기, 0.1.29): 넘으면 졸 때 오래 안 쓴 것부터 하루 5개씩 잊는다. 페이지 맨 아래에 한 줄 설명과 함께(사용자).
 * 다 적고 나서(blur) 정한다 — 적는 중에 범위로 바꾸지 않게. 맥·폰이 같이 쓴다
 */
function MemoryCapSection() {
  const cap = useSettingsStore((s) => s.memoryCap);
  const setCap = useSettingsStore((s) => s.setMemoryCap);
  return (
    <section className="settings-section">
      <div className="gen-params-grid">
        <label className="gen-param">
          <span className="gen-param__label">기억 상한</span>
          <input
            key={cap} className="gen-param__input" type="number" step="50" min={MEMORY_CAP.min} max={MEMORY_CAP.max} defaultValue={cap}
            onBlur={(e) => setCap(Number(e.target.value))}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
          />
        </label>
      </div>
      <p className="settings-section__desc">기억이 이 수를 넘으면 오래 안 쓴 것부터 잊습니다.</p>
    </section>
  );
}

/**
 * "{이름}에 대해" 페이지(docs/neko-about-page.md): 머릿속 → 기억 → 생각 → 생각 정리 → 기억 상한. 맥은 설정 창 안의 하위 페이지
 * (SettingsModal), 폰은 전체 화면 한 장(neko/PhonePanel)
 */
export function NekoAboutPage() {
  return (
    <>
      <BrainSection />
      <MemoriesSection />
      <MindNotesSection />
      <ThinkLogSection />
      <MemoryCapSection />
    </>
  );
}
