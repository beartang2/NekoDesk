import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Eye, Feather, Palette, Shirt, Sparkles, Waves, type LucideIcon } from "lucide-react";
import { createNeko, type NekoAppearance, type NekoController, type NekoEyeShape, type NekoPattern, type NekoPose } from "../engine/neko-engine";
import { useNekoStore } from "../nekoStore";
import { CatGlyph, EyeGlyph, FurGlyph, PatternGlyph, PoseGlyph } from "./NekoGlyph";
import { coatSwatch, summarizeAppearance } from "./summarize";
import { altBody } from "../engine/coat-colors";
import { eyeShapeOf } from "../engine/eye-shape";
import { Fold } from "../../components/Fold";
import { useNekoGifts } from "../gifts";
import { useWorn } from "./wear";
import { WEAR_SLOTS } from "./wearSlots";
import { Wardrobe } from "./Wardrobe";
import "./NekoCustomizeModal.css";

/**
 * 네코 꾸미기 창. 시안 페이지처럼 위엔 미리보기 무대(따로 돌리는 엔진 하나), 아래엔 고르기 칩.
 * 고르면 바로 미리보기와 앱의 네코에 함께 반영되고 저장된다. '처음대로'는 창을 열 때의 모습으로 되돌린다.
 */

type Opt<K extends string> = { key: K; name: string; swatch?: string };

type CoatKey = Exclude<NekoAppearance["coat"], "custom">;
const COATS: Opt<CoatKey>[] = [
  { key: "black", name: "까망", swatch: "#161418" },
  { key: "cheese", name: "치즈", swatch: "#e2984a" },
  { key: "gray", name: "회색", swatch: "#8f8b98" },
  { key: "cream", name: "크림", swatch: "#ead2ac" },
  { key: "white", name: "하양", swatch: "#f2efe9" },
];
const EYES: Opt<Exclude<NekoAppearance["eye"], "custom">>[] = [
  { key: "yellow", name: "노랑", swatch: "#f2cd3a" },
  { key: "white", name: "하양", swatch: "#f4f0e8" },
  { key: "green", name: "연두", swatch: "#c1dc62" },
  { key: "blue", name: "파랑", swatch: "#8ec5ec" },
];
const EYE_SHAPES: Opt<NekoEyeShape>[] = [{ key: "round", name: "동그란 눈" }, { key: "up", name: "올라간 눈" }, { key: "chic", name: "시크한 눈" }];
const PATTERNS: Opt<NekoPattern>[] = [
  { key: "white", name: "흰 반점" }, { key: "calico", name: "삼색" }, { key: "tabby", name: "줄무늬" }, { key: "point", name: "포인트" },
];
const BUILDS: Opt<NekoAppearance["build"]>[] = [{ key: "slim", name: "날씬" }, { key: "normal", name: "보통" }, { key: "chubby", name: "통통" }];
const LEGS: Opt<NekoAppearance["legs"]>[] = [{ key: "short", name: "짧게" }, { key: "normal", name: "보통" }, { key: "long", name: "길게" }];
const FURS: Opt<NekoAppearance["fur"]>[] = [{ key: "short", name: "단모" }, { key: "medium", name: "중모" }, { key: "long", name: "장모" }];
const EARS: Opt<NekoAppearance["ear"]>[] = [{ key: "pointy", name: "뾰족" }, { key: "round", name: "짧은 귀" }, { key: "fold", name: "접힌 귀" }];
const TAILS: Opt<NekoAppearance["tail"]>[] = [{ key: "long", name: "길쭉" }, { key: "fluffy", name: "복슬" }, { key: "bob", name: "짧은 꼬리" }];
const POSES: Opt<NekoPose>[] = [{ key: "stand", name: "서기" }, { key: "sit", name: "앉기" }, { key: "loaf", name: "식빵" }, { key: "lie", name: "누워 자기" }];

const isDarkNow = () => !document.documentElement.classList.contains("light");

/** 한 번에 다 고르지 않고 단계별로: 색 → 무늬 → 눈 → 몸 → 털·귀·꼬리 → 옷장 → 말랑함·확인 */
const STEPS = [
  { key: "coat", icon: Palette, title: "털 색", desc: "기본 색을 고르거나 '직접 고르기'로 RGB 색을 고릅니다. 줄무늬·포인트 색은 고른 색에서 만듭니다." },
  { key: "pattern", icon: Waves, title: "무늬", desc: "겹쳐서 고를 수 있습니다(줄무늬 + 흰 반점 = 고등어 턱시도). 모양이 마음에 들 때까지 다시 뽑습니다." },
  { key: "eye", icon: Eye, title: "눈", desc: "눈 모양과 색을 고릅니다. 색은 '직접 고르기'로 RGB 색도 고를 수 있습니다." },
  { key: "body", icon: null, title: "체형·다리", desc: "몸통 크기와 다리 길이를 고릅니다. 미리보기 자세를 바꿔 앉은 모습도 봅니다." },
  { key: "fur", icon: Feather, title: "털·귀·꼬리", desc: "털 길이, 귀 모양, 꼬리를 고릅니다." },
  { key: "wear", icon: Shirt, title: "옷장", desc: "네코가 산책에서 물어 온 입을 것입니다. 누르면 입고, 입은 것을 다시 누르면 벗습니다. 자리마다 하나만 입습니다." },
  { key: "finish", icon: Sparkles, title: "말랑함·확인", desc: "말랑할수록 몸이 크게·오래 출렁이고 배가 살짝 처집니다. 값을 바꾸거나 '콕 눌러 보기'를 누르면 미리보기가 눌렸다 출렁입니다." },
] as const satisfies readonly { key: string; icon: LucideIcon | null; title: string; desc: string }[];

function Chips<K extends string>({ name, opts, value, onPick, glyph, tile }: {
  name: string; opts: Opt<K>[]; value: K | null; onPick: (k: K) => void;
  /** 고르면 어떻게 보이는지 그린 작은 그림 */
  glyph?: (k: K) => ReactNode;
  /** 그림을 위, 이름을 아래에 놓는 카드 모양 */
  tile?: boolean;
}) {
  return (
    <div className="neko-cz__chips" role="radiogroup" aria-label={name}>
      {opts.map((o) => (
        <button
          key={o.key}
          type="button"
          role="radio"
          aria-checked={o.key === value}
          className={`neko-cz__chip${o.swatch && !glyph ? " neko-cz__chip--swatch" : ""}${glyph && !tile ? " neko-cz__chip--glyph" : ""}${tile ? " neko-cz__chip--tile" : ""}`}
          onClick={() => onPick(o.key)}
        >
          {glyph ? glyph(o.key) : o.swatch && <i className="neko-cz__swatch" style={{ background: o.swatch }} />}
          <span>{o.name}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * 색 고르기: ('자동') · 기본 칩 · 직접 고르기(시스템 RGB 창) — 직접이면 hex 칸. 털 색 단계와 삼색의 다른 한 색, 눈 색 단계가 같이 쓴다.
 * value = 고른 칩("auto"·기본 칩·"custom"), color = 직접 고른 색(직접이 아니면 창이 열릴 때 시작할 색). opts 를 안 주면 기본 털 칩.
 * glyph 를 주면 칩이 색 동그라미 대신 그 그림(눈 모양 — 직접 고른 뒤엔 그 색으로)이다
 */
function ColorPick<K extends string = CoatKey>({ name, value, color, auto, opts, glyph, onPick, onColor }: {
  name: string; value: string; color: string; auto?: boolean; opts?: Opt<K>[]; glyph?: (k: K | "custom", color?: string) => ReactNode;
  onPick: (k: K | "auto") => void; onColor: (hex: string) => void;
}) {
  const list = (opts ?? COATS) as Opt<K>[];
  const [hex, setHex] = useState(color);
  useEffect(() => { setHex(color); }, [color]);
  const apply = (v: string) => {
    const t = v.trim().startsWith("#") ? v.trim() : `#${v.trim()}`;
    if (/^#[0-9a-f]{6}$/i.test(t)) onColor(t.toLowerCase());
    else setHex(color);
  };
  return (
    <>
      <div className="neko-cz__chips" role="radiogroup" aria-label={name}>
        {auto && (
          <button type="button" role="radio" aria-checked={value === "auto"} className="neko-cz__chip" onClick={() => onPick("auto")}>자동</button>
        )}
        {list.map((o) => (
          <button key={o.key} type="button" role="radio" aria-checked={value === o.key}
            className={`neko-cz__chip ${glyph ? "neko-cz__chip--glyph" : "neko-cz__chip--swatch"}`} onClick={() => onPick(o.key)}>
            {glyph ? glyph(o.key) : <i className="neko-cz__swatch" style={{ background: o.swatch }} />}{o.name}
          </button>
        ))}
        {/* 직접 고르기: 시스템 색 고르기 창(RGB)을 연다 */}
        <label className={`neko-cz__chip ${glyph ? "neko-cz__chip--glyph" : "neko-cz__chip--swatch"} neko-cz__chip--picker${value === "custom" ? " is-selected" : ""}`}>
          <input type="color" value={color} onChange={(e) => onColor(e.target.value)} aria-label={`${name} 직접 고르기(RGB)`} />
          {glyph && value === "custom" ? glyph("custom", color) : <i className="neko-cz__swatch neko-cz__swatch--rainbow" style={{ background: value === "custom" ? color : undefined }} />}
          직접 고르기
        </label>
      </div>
      {value === "custom" && (
        <div className="neko-cz__hexrow">
          <span>RGB</span>
          <input
            className="neko-cz__hex"
            value={hex}
            onChange={(e) => setHex(e.target.value)}
            onBlur={(e) => apply(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") apply((e.target as HTMLInputElement).value); }}
            spellCheck={false}
            aria-label={`${name} RGB 값(#rrggbb)`}
          />
          <span className="neko-cz__rgb">{[1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)).join(" · ")}</span>
        </div>
      )}
    </>
  );
}

function Field({ legend, hint, children }: { legend: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="neko-cz__field">
      <legend>{legend}{hint && <span className="neko-cz__hint-inline">{hint}</span>}</legend>
      {children}
    </fieldset>
  );
}

/** 네코 꾸미기. 설정에서 따로 뜨는 창(panel_open "neko-customize")을 채운다 — 제목은 창 틀에, 완료·Esc 는 창을 닫는다 */
export function NekoCustomize({ onClose }: { onClose: () => void }) {
  const a = useNekoStore((s) => s.appearance);
  const setAppearance = useNekoStore((s) => s.setAppearance);
  const reroll = useNekoStore((s) => s.reroll);
  const initial = useRef(a);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [preview, setPreview] = useState<NekoController | null>(null);
  const [pose, setPose] = useState<NekoPose>("stand");
  const [step, setStep] = useState(0);
  const last = step === STEPS.length - 1;

  // 미리보기 엔진: 시안처럼 무대 배경을 그리고, 창을 닫으면 없앤다
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const c = createNeko(cv, { transparent: false, scaleMode: "height", dark: isDarkNow(), appearance: useNekoStore.getState().appearance });
    setPreview(c);
    const unsub = useNekoStore.subscribe((s, p) => { if (s.appearance !== p.appearance) c.setAppearance(s.appearance); });
    return () => { unsub(); c.destroy(); };
  }, []);
  useEffect(() => { preview?.setPose(pose); }, [preview, pose]);
  // 입은 것: 미리보기 고양이도 앱의 네코처럼 입는다(자리마다 하나 — neko/wear.ts). 이 창의 선물함을 읽어 둔다(창마다 스토어가 따로다)
  const worn = useWorn();
  useEffect(() => { void useNekoGifts.getState().load(); }, []);
  useEffect(() => { preview?.setWear(Object.fromEntries(WEAR_SLOTS.map((s) => [s, worn[s]?.shape ?? null]))); }, [preview, worn]);


  const eyeColor = a.eye === "custom" ? a.eyeColor ?? "#f2cd3a" : EYES.find((e) => e.key === a.eye)!.swatch!;
  const cat = (patch: Partial<NekoAppearance>) => <CatGlyph className="neko-cz__glyph" shape={{ ...a, ...patch }} />;
  const set = <K extends keyof NekoAppearance>(k: K) => (v: NekoAppearance[K]) => setAppearance({ [k]: v } as Partial<NekoAppearance>);
  const togglePattern = (p: NekoPattern) => {
    const cur = new Set(a.patterns);
    if (cur.has(p)) cur.delete(p); else cur.add(p);
    setAppearance({ patterns: [...cur] });
  };

  return (
    <div className="neko-cz neko-cz--window">

      <div className="neko-cz__body">
        <section className="neko-cz__stage-card" aria-label="미리보기">
          <canvas
            ref={canvasRef}
            className="neko-cz__stage"
            tabIndex={0}
            role="img"
            aria-label="미리보기 고양이. 누르면 쓰다듬고, 빠르게 두 번 누르면 뛰어오르고, 누른 채로 끌면 목덜미를 잡아요."
          />
          <div className="neko-cz__stage-bar">
            <Chips name="미리보기 자세" opts={POSES} value={pose} onPick={setPose} glyph={(k) => <PoseGlyph className="neko-cz__glyph neko-cz__glyph--sm" pose={k} ear={a.ear} />} />
            <button type="button" className="neko-cz__btn" onClick={() => preview?.jump()}>점프</button>
          </div>
          <p className="neko-cz__stage-hint">
            <span><b>누르기</b> 쓰다듬기</span><span><b>두 번 누르기</b> 점프</span><span><b>누른 채로 끌기</b> 목덜미 잡기</span>
            <span>자세는 미리보기에만 쓰입니다</span>
          </p>
        </section>

        <section className="neko-cz__controls">
          {/* 단계 표시: 눌러서 오갈 수 있다 */}
          <ol className="neko-cz__steps" aria-label="꾸미기 단계">
            {STEPS.map((st, i) => (
              <li key={st.key}>
                <button
                  type="button"
                  className={`neko-cz__step${i === step ? " is-current" : ""}${i < step ? " is-done" : ""}`}
                  aria-current={i === step ? "step" : undefined}
                  onClick={() => setStep(i)}
                >
                  <span className="neko-cz__step-no" aria-hidden="true">
                    {i < step ? <Check size={12} strokeWidth={3} /> : st.icon ? <st.icon size={12} strokeWidth={2.2} /> : <CatGlyph className="neko-cz__step-cat" shape={a} />}
                  </span>
                  <span className="neko-cz__step-name">{st.title}</span>
                </button>
              </li>
            ))}
          </ol>

          <div className="neko-cz__panel" key={STEPS[step].key}>
            <h3 className="neko-cz__panel-title">{STEPS[step].title}</h3>
            <p className="neko-cz__panel-desc">{STEPS[step].desc}</p>

            {STEPS[step].key === "coat" && (
              <ColorPick name="털 색" value={a.coat} color={a.color}
                onPick={(k) => setAppearance({ coat: k as CoatKey })} onColor={(c) => setAppearance({ coat: "custom", color: c })} />
            )}

            {STEPS[step].key === "pattern" && (
              <div>
                <div className="neko-cz__chips" role="group" aria-label="무늬">
                  {PATTERNS.map((p) => (
                    <button key={p.key} type="button" aria-pressed={a.patterns.includes(p.key)} className="neko-cz__chip neko-cz__chip--swatch" onClick={() => togglePattern(p.key)}>
                      <PatternGlyph className="neko-cz__swatch-glyph" pattern={p.key} base={coatSwatch(a)} alt={altBody(a)} />
                      {p.name}
                    </button>
                  ))}
                  <button type="button" className="neko-cz__btn" onClick={reroll}>무늬 다시 뽑기</button>
                </div>
                {/* 삼색의 다른 한 색: 삼색일 때만(접히면 자리도 안 남는다 — 위 칸과의 틈은 안쪽 여백) */}
                <Fold open={a.patterns.includes("calico")}>
                  <div className="neko-cz__sub">
                    <Field legend="삼색 추가 색">
                      <ColorPick name="삼색 추가 색" value={a.alt ?? "auto"} color={a.altColor ?? a.color} auto
                        onPick={(k) => setAppearance({ alt: k })} onColor={(c) => setAppearance({ alt: "custom", altColor: c })} />
                    </Field>
                  </div>
                </Fold>
              </div>
            )}

            {STEPS[step].key === "eye" && (
              <div className="neko-cz__pickers">
                <Field legend="눈 모양"><Chips name="눈 모양" opts={EYE_SHAPES} value={eyeShapeOf(a)} onPick={set("eyeShape")} tile glyph={(k) => <EyeGlyph className="neko-cz__glyph" color={eyeColor} shape={k} />} /></Field>
                <Field legend="눈 색">
                  <ColorPick name="눈 색" value={a.eye} color={eyeColor} opts={EYES}
                    glyph={(k, c) => <EyeGlyph className="neko-cz__glyph neko-cz__glyph--eye" color={c ?? EYES.find((e) => e.key === k)!.swatch!} shape={eyeShapeOf(a)} />}
                    onPick={(k) => setAppearance({ eye: k as NekoAppearance["eye"] })} onColor={(c) => setAppearance({ eye: "custom", eyeColor: c })} />
                </Field>
              </div>
            )}

            {STEPS[step].key === "body" && (
              <div className="neko-cz__pickers">
                <Field legend="체형"><Chips name="체형" opts={BUILDS} value={a.build} onPick={set("build")} tile glyph={(k) => cat({ build: k })} /></Field>
                <Field legend="다리 길이"><Chips name="다리 길이" opts={LEGS} value={a.legs} onPick={set("legs")} tile glyph={(k) => cat({ legs: k })} /></Field>
              </div>
            )}

            {STEPS[step].key === "fur" && (
              <div className="neko-cz__pickers">
                <Field legend="털 길이"><Chips name="털 길이" opts={FURS} value={a.fur} onPick={set("fur")} tile glyph={(k) => <FurGlyph className="neko-cz__glyph" fur={k} />} /></Field>
                <Field legend="귀"><Chips name="귀" opts={EARS} value={a.ear} onPick={set("ear")} tile glyph={(k) => cat({ ear: k })} /></Field>
                <Field legend="꼬리"><Chips name="꼬리" opts={TAILS} value={a.tail} onPick={set("tail")} tile glyph={(k) => cat({ tail: k })} /></Field>
              </div>
            )}

            {STEPS[step].key === "wear" && <Wardrobe />}

            {STEPS[step].key === "finish" && (
              <>
                <div className="neko-cz__tune">
                  <label htmlFor="neko-cz-soft">말랑함</label>
                  <span className="neko-cz__range">
                    <span aria-hidden="true">단단</span>
                    {/* 손을 떼면 미리보기를 콕 눌러 지금 말랑함을 바로 보여 준다 */}
                    <input id="neko-cz-soft" type="range" min={0} max={100} value={Math.round(a.soft * 100)}
                      style={{ "--fill": `${a.soft * 100}%` } as React.CSSProperties}
                      onChange={(e) => setAppearance({ soft: Number(e.target.value) / 100 })}
                      onPointerUp={() => preview?.boing(1)}
                      onKeyUp={(e) => { if (e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End") preview?.boing(1); }} />
                    <span aria-hidden="true">말랑</span>
                  </span>
                  <output htmlFor="neko-cz-soft">{Math.round(a.soft * 100)}</output>
                  <button type="button" className="neko-cz__btn" onClick={() => preview?.boing(1)}>콕 눌러 보기</button>
                </div>
                <p className="neko-cz__summary">
                  <i className="neko-cz__swatch" style={{ background: coatSwatch(a) }} />
                  {summarizeAppearance(a)}
                </p>
              </>
            )}
          </div>
        </section>
      </div>

      <footer className="neko-cz__footer">
        <button type="button" className="neko-cz__btn" onClick={() => setAppearance(initial.current)}>처음대로</button>
        <span className="neko-cz__footer-gap" />
        <span className="neko-cz__progress" aria-live="polite">{step + 1} / {STEPS.length}</span>
        <button type="button" className="neko-cz__btn" onClick={() => setStep((v) => Math.max(0, v - 1))} disabled={step === 0}>이전</button>
        {last
          ? <button type="button" className="neko-cz__btn neko-cz__btn--primary" onClick={onClose}>완료</button>
          : <button type="button" className="neko-cz__btn neko-cz__btn--primary" onClick={() => setStep((v) => v + 1)}>다음</button>}
      </footer>
    </div>
  );
}
