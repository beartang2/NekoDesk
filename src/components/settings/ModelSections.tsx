// 모델 프로필·응답 토큰·도구 호출 방식(SettingsModal 에서 옮김)
import React, { useState, useEffect, useCallback, useRef } from "react";
import { IS_PHONE } from "../../lib/platform";
import { invoke } from "@tauri-apps/api/core";
import { Pencil, Trash2, Plus, RefreshCw, Loader2 } from "lucide-react";
import { AnimatePresence, Reorder, useDragControls } from "motion/react";
import { Collapse, IconButton, Segmented, Select, SwitchRow, listItem } from "../ui";
import { isBigModel, useSettingsStore, type ToolMode } from "../../stores/settingsStore";
import { agentMaxTokens } from "../../agent/llm-client";
import { DEFAULT_LLAMA_CONFIG, activateProfile, isClaudeProfile, loadProfiles, modelLabel, newClaudeProfile, newId, probe, profileUrl, saveProfiles, type LlamaConfig, type ModelProfile, type ProfileState } from "../../stores/modelProfiles";
import { DEFAULT_CLAUDE_MODEL, claudeContextCap, claudeLabel, claudeModelOf, claudeUrl, findClaudeModel, fullRequestUsd, maxOutputTokensFor } from "../../lib/claude-models";
import { CLAUDE_KEY, PLAIN_HTTP_HINT, isPlainHttp } from "../../agent/llm/llm-transport";
import { refreshClaudeModels, useClaudeModels } from "../../agent/llm/claudeCatalog";
import { ClaudeBudgetFields, ClaudeUsageMeter } from "./ClaudeUsage";
import { SecretInput } from "./SecretInput";

/** 관리형 프로필의 llama-server 실행 인자 편집기. */
const KV_OPTIONS = ["q4_0", "q8_0", "f16"].map((v) => ({ value: v, label: v }));

function LlamaConfigFields({
  config,
  models,
  onChange,
}: {
  config: LlamaConfig;
  models: string[];
  onChange: (patch: Partial<LlamaConfig>) => void;
}) {
  const fileOption = (m: string) => ({ value: m, label: m.split("/").pop() ?? m });
  const mainModels = models.filter((m) => !m.toLowerCase().includes("mmproj")).map(fileOption);
  const mmprojModels = models.filter((m) => m.toLowerCase().includes("mmproj")).map(fileOption);

  return (
    <>
      <div className="settings-field">
        <span className="settings-field__label">모델</span>
        <Select value={config.model} onChange={(model) => onChange({ model })}
          placeholder="모델 선택" options={[{ value: "", label: "선택 안 함" }, ...mainModels]} />
      </div>

      <div className="settings-field">
        <span className="settings-field__label">mmproj</span>
        <Select value={config.mmproj} onChange={(mmproj) => onChange({ mmproj })}
          options={[{ value: "", label: "없음" }, ...mmprojModels]} />
      </div>

      <div className="settings-field">
        <span className="settings-field__label">MTP 모델</span>
        <Select value={config.model_draft} onChange={(model_draft) => onChange({ model_draft })}
          options={[{ value: "", label: "없음" }, ...mainModels]} />
      </div>

      <div className="gen-params-grid">
        <label className="gen-param">
          <span className="gen-param__label">GPU 레이어</span>
          <input className="gen-param__input" type="number" step="1" min="0"
            value={config.ngl}
            onChange={(e) => onChange({ ngl: parseInt(e.target.value, 10) || 0 })} />
        </label>
        <label className="gen-param">
          <span className="gen-param__label">컨텍스트</span>
          <input className="gen-param__input" type="number" step="512" min="512"
            value={config.context}
            onChange={(e) => onChange({ context: parseInt(e.target.value, 10) || 2048 })} />
        </label>
        <label className="gen-param">
          <span className="gen-param__label">포트</span>
          <input className="gen-param__input" type="number" step="1" min="1024"
            value={config.port}
            onChange={(e) => onChange({ port: parseInt(e.target.value, 10) || 8803 })} />
        </label>
        <label className="gen-param">
          <span className="gen-param__label">호스트</span>
          <input className="gen-param__input" type="text"
            value={config.host}
            onChange={(e) => onChange({ host: e.target.value })} />
        </label>
        <label className="gen-param">
          <span className="gen-param__label">Temperature</span>
          <input className="gen-param__input" type="number" step="0.05" min="0" max="2"
            value={config.temp}
            onChange={(e) => onChange({ temp: parseFloat(e.target.value) || 1.0 })} />
        </label>
        <label className="gen-param">
          <span className="gen-param__label">Top-K</span>
          <input className="gen-param__input" type="number" step="1" min="0"
            value={config.top_k}
            onChange={(e) => onChange({ top_k: parseInt(e.target.value, 10) || 0 })} />
        </label>
        <label className="gen-param">
          <span className="gen-param__label">Top-P</span>
          <input className="gen-param__input" type="number" step="0.05" min="0" max="1"
            value={config.top_p}
            onChange={(e) => onChange({ top_p: parseFloat(e.target.value) || 0 })} />
        </label>
        <label className="gen-param">
          <span className="gen-param__label">Min-P</span>
          <input className="gen-param__input" type="number" step="0.01" min="0" max="1"
            value={config.min_p}
            onChange={(e) => onChange({ min_p: parseFloat(e.target.value) || 0 })} />
        </label>
        <div className="gen-param">
          <span className="gen-param__label">KV Cache K</span>
          <Segmented value={config.ctk} onChange={(ctk) => onChange({ ctk })} options={KV_OPTIONS} />
        </div>
        <div className="gen-param">
          <span className="gen-param__label">KV Cache V</span>
          <Segmented value={config.ctv} onChange={(ctv) => onChange({ ctv })} options={KV_OPTIONS} />
        </div>
        <div className="gen-param">
          <span className="gen-param__label">Reasoning Format</span>
          <Segmented value={config.reasoning_format} onChange={(reasoning_format) => onChange({ reasoning_format })}
            options={[{ value: "none", label: "none" }, { value: "deepseek-r1", label: "deepseek-r1" }]} />
        </div>
        <label className="gen-param">
          <span className="gen-param__label">Reasoning Budget</span>
          <input className="gen-param__input" type="number" step="64" min="-1"
            title="생각에 쓰는 토큰 상한입니다(-1: 제한 없음, 0: 생각 안 함). 생각이 너무 길면 512 정도를 권장합니다."
            value={config.reasoning_budget}
            onChange={(e) => onChange({ reasoning_budget: Number.isNaN(parseInt(e.target.value, 10)) ? -1 : parseInt(e.target.value, 10) })} />
        </label>
        <label className="gen-param">
          <span className="gen-param__label">MTP Draft</span>
          <input className="gen-param__input" type="number" step="1" min="0" max="8"
            title="미리 예측할 토큰 수입니다(0: 끔, 1~4 권장). MTP 모델에서 답이 빨라집니다."
            value={config.mtp_n_draft}
            onChange={(e) => onChange({ mtp_n_draft: parseInt(e.target.value, 10) || 0 })} />
        </label>
      </div>

      <div className="switch-list">
        <SwitchRow label="Reasoning" checked={config.reasoning === "on"}
          onChange={(on) => onChange({ reasoning: on ? "on" : "off" })} />
        <SwitchRow label="Flash Attn" checked={config.flash_attn} onChange={(flash_attn) => onChange({ flash_attn })} />
        <SwitchRow label="Jinja" checked={config.jinja} onChange={(jinja) => onChange({ jinja })} />
      </div>
    </>
  );
}

/**
 * Claude 프로필 편집기 — 모델, API 키, 예산.
 *
 * 키는 다른 API 키처럼 키체인에만 둔다. 화면은 저장 여부만 알고, 값을 붙여 보내는 건
 * Rust(claude.rs) 다. 모델을 바꾸면 이름이 기본값 그대로일 때만 이름도 따라 바꾼다 —
 * 사용자가 붙인 이름("네코 두뇌")은 건드리지 않는다.
 */
function ClaudeProfileFields({
  profile,
  onChange,
  onKeySaved,
}: {
  profile: ModelProfile;
  onChange: (patch: Partial<ModelProfile>) => void;
  onKeySaved: () => void;
}) {
  const models = useClaudeModels();
  const [listing, setListing] = useState<"loading" | "ok" | "failed">("loading");
  // 열 때마다(키를 새로 넣었을 때도) 이 키로 쓸 수 있는 모델을 새로 받는다. 못 받으면 있던 목록 그대로
  const refresh = useCallback(() => {
    setListing("loading");
    refreshClaudeModels().then(() => setListing("ok"), () => setListing("failed"));
  }, []);
  useEffect(refresh, [refresh]);
  const model = claudeModelOf(profile.url) ?? DEFAULT_CLAUDE_MODEL;
  const info = findClaudeModel(model);
  const chosen = useSettingsStore((s) => s.claudeContext[model]);
  const setClaudeContext = useSettingsStore((s) => s.setClaudeContext);
  const context = claudeContextCap(model, chosen);
  const full = fullRequestUsd(model, context);

  function setModel(next: string) {
    const renamed = profile.name === claudeLabel(model) ? { name: claudeLabel(next) } : {};
    onChange({ url: claudeUrl(next), ...renamed });
  }

  return (
    <>
      <div className="settings-field">
        <span className="settings-field__label">모델</span>
        <Select value={model} onChange={(v) => v && setModel(v)}
          options={[
            ...(models.some((m) => m.id === model) ? [] : [{ value: model, label: `${info?.label ?? model} (목록에 없음)` }]),
            ...models.map((m) => ({ value: m.id, label: m.label })),
          ]} />
        <IconButton label="모델 목록 새로 받기" onClick={refresh} disabled={listing === "loading"}>
          {listing === "loading" ? <Loader2 size={12} className="ui-spin" /> : <RefreshCw size={12} />}
        </IconButton>
      </div>
      {listing === "failed" && (
        <p className="settings-section__desc">모델 목록을 받지 못해 저장된 목록을 표시합니다. API 키와 인터넷 연결을 확인하십시오.</p>
      )}
      {info && (
        <p className="settings-section__desc">
          {info.hint} · 100만 토큰당 입력 ${info.price.input} / 출력 ${info.price.output}
          {info.price.longThreshold
            ? ` (${info.price.longThreshold / 1000}K 토큰을 넘는 요청은 $${info.price.longInput} / $${info.price.longOutput})`
            : ""}
          {info.price.estimated ? " · 앱에 가격 정보가 없는 모델이라 같은 계열의 가장 비싼 값으로 계산합니다" : ""}
        </p>
      )}
      {info && (
        <>
          <div className="settings-field">
            <span className="settings-field__label">컨텍스트</span>
            <Segmented value={String(context)} onChange={(v) => setClaudeContext(model, Number(v))}
              options={info.contextOptions.map((n) => ({
                value: String(n),
                label: n >= 1_000_000 ? `${n / 1_000_000}M` : `${n / 1000}K`,
              }))} />
          </div>
          <p className="settings-section__desc">
            컨텍스트를 가득 채우면 요청 한 번의 입력 비용은 최대 ${full < 0.01 ? full.toFixed(4) : full.toFixed(3)}입니다.
            {info.price.longThreshold && context > info.price.longThreshold
              ? ` ${info.price.longThreshold / 1000}K 토큰을 넘는 요청은 입력·출력 모두 ${info.price.longInput! / info.price.input}배 요금입니다.`
              : ""}
          </p>
        </>
      )}
      <div className="settings-field">
        <span className="settings-field__label">API 키</span>
        <SecretInput secretKey={CLAUDE_KEY} placeholder="sk-ant-…" onSaved={() => { onKeySaved(); refresh(); }} />
      </div>
      <p className="settings-section__desc">
        Max 요금제의 월 API 크레딧을 쓰려면 claude.ai 설정 → 결제에서 Console 조직을 연결하고 그 조직의 키를 입력합니다.
      </p>
      <ClaudeBudgetFields />
    </>
  );
}

/** 이만큼 누르고 있으면 끌기가 시작된다. 그보다 짧으면 그냥 클릭(연결). */
const LONG_PRESS_MS = 350;
/** 누르는 사이 이보다 많이 움직이면 끌려는 게 아니라 스크롤·선택이다. */
const PRESS_SLOP_PX = 6;

/**
 * 프로필 한 줄. 누르면 연결하고, 꾹 누르면 들어 올려 순서를 바꾼다.
 *
 * 바로 끌리게 하면 연결하려고 누르다 살짝만 움직여도 줄이 따라 움직인다. 그래서
 * 끌기는 길게 눌렀을 때만 손으로 시작한다(dragListener 끔 + dragControls).
 */
function ProfileRow({
  profile: p, isDefault, isActive, live, busy, disabled, editing, canRemove, onConnect, onEdit, onRemove,
}: {
  profile: ModelProfile;
  isDefault: boolean;
  isActive: boolean;
  live: boolean | null;
  busy: boolean;
  disabled: boolean;
  editing: boolean;
  canRemove: boolean;
  onConnect: () => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const controls = useDragControls();
  const press = useRef<{ timer: number; x: number; y: number } | null>(null);
  // 끌고 나서 손을 떼면 그 자리에 click 이 온다. 연결로 이어지지 않게 한 번 삼킨다.
  const dragged = useRef(false);
  const [lifted, setLifted] = useState(false);

  function cancelPress() {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  }

  useEffect(() => cancelPress, []);

  function onPointerDown(e: React.PointerEvent) {
    dragged.current = false;
    if (e.button !== 0 || (e.target as HTMLElement).closest(".mcp-row__btns")) return;
    const native = e.nativeEvent;
    press.current = {
      x: e.clientX,
      y: e.clientY,
      timer: window.setTimeout(() => {
        press.current = null;
        dragged.current = true;
        setLifted(true);
        controls.start(native);
      }, LONG_PRESS_MS),
    };
  }

  function onPointerMove(e: React.PointerEvent) {
    const start = press.current;
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > PRESS_SLOP_PX) cancelPress();
  }

  return (
    <Reorder.Item
      as="div"
      value={p}
      {...listItem}
      dragListener={false}
      dragControls={controls}
      onDragEnd={() => setLifted(false)}
      whileDrag={{ scale: 1.02 }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      // 들어 올리고 움직이지 않은 채 떼면 drag 가 시작되지 않아 onDragEnd 가 안 온다.
      onPointerUp={() => { cancelPress(); setLifted(false); }}
      onPointerCancel={() => { cancelPress(); setLifted(false); }}
      onClickCapture={(e) => {
        if (!dragged.current) return;
        dragged.current = false;
        e.stopPropagation();
        e.preventDefault();
      }}
      className={`profile-row ${isActive ? "profile-row--active" : ""} ${editing ? "profile-row--editing" : ""} ${lifted ? "profile-row--lifted" : ""}`}
    >
      <button className="profile-row__main" onClick={onConnect} disabled={disabled}>
        <span className={`profile-row__dot ${isActive && live ? "profile-row__dot--live" : ""}`} />
        <span className="profile-row__text">
          <span className="profile-row__name">
            {p.name}
            {isDefault && <span className="profile-row__default">기본</span>}
          </span>
          <span className="profile-row__sub">{modelLabel(p)}</span>
        </span>
        <span className="profile-row__state">
          {busy
            ? <><Loader2 size={11} className="ui-spin" />연결 중</>
            : isActive
            ? (live ? "연결됨" : isClaudeProfile(p) ? "키 없음" : "중지됨")
            : isClaudeProfile(p) ? "Claude" : p.config ? "로컬" : "외부"}
        </span>
      </button>
      <div className="mcp-row__btns">
        <IconButton label="편집" onClick={onEdit}><Pencil size={12} /></IconButton>
        <IconButton label="삭제" danger disabled={!canRemove} onClick={onRemove}><Trash2 size={12} /></IconButton>
      </div>
    </Reorder.Item>
  );
}

export function ModelProfilesSection() {
  const [state, setState] = useState<ProfileState>(loadProfiles);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<boolean | null>(null);
  // 중지 직후 유예: 포트가 잠깐 살아있어 헬스체크가 "연결됨" 으로 오진하는 것을 막는다.
  const stoppedAtRef = useRef(0);

  const active = state.profiles.find((p) => p.id === state.activeId) ?? null;
  const editing = state.profiles.find((p) => p.id === editingId) ?? null;

  function commit(next: ProfileState) {
    setState(next);
    saveProfiles(next);
  }

  function patchProfile(id: string, patch: Partial<ModelProfile>) {
    commit({ ...state, profiles: state.profiles.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
  }

  const [scanning, setScanning] = useState(false);
  const scanModels = useCallback(async () => {
    setScanning(true);
    try {
      setModels(await invoke<string[]>("llama_scan_models"));
    } catch (e) {
      console.warn("llama_scan_models failed:", e);
    } finally {
      setScanning(false);
    }
  }, []);

  // 폰은 로컬 모델(llama.cpp)을 띄우지 못한다
  useEffect(() => { if (!IS_PHONE) scanModels(); }, [scanModels]);

  // 활성 프로필이 실제로 응답하는지 주기적으로 확인한다. 외부 서버든 앱이 띄운
  // 서버든 판정 방법은 같다 — 그 주소가 OpenAI 호환 응답을 주는가.
  useEffect(() => {
    let cancelled = false;
    const url = active ? profileUrl(active) : null;
    async function check() {
      if (!url) return;
      if (Date.now() - stoppedAtRef.current < 3000) {
        if (!cancelled) setLive(false);
        return;
      }
      const id = await probe(url, 1500);
      if (!cancelled) setLive(id !== null);
    }
    check();
    const t = setInterval(check, 3000);
    return () => { cancelled = true; clearInterval(t); };
  }, [active?.id, active && profileUrl(active)]);

  async function connect(p: ModelProfile) {
    setBusyId(p.id);
    setError(null);
    stoppedAtRef.current = 0;
    try {
      const prev = active;
      commit({ ...state, activeId: p.id });
      await activateProfile(p, prev);
      setLive(true);
    } catch (e) {
      setError(String(e));
      setLive(false);
    } finally {
      setBusyId(null);
    }
  }

  async function stopManaged(p: ModelProfile) {
    if (!p.config) return;
    setBusyId(p.id);
    stoppedAtRef.current = Date.now();
    try {
      await invoke("llama_stop", { port: p.config.port });
      setLive(false);
    } catch (e) {
      console.warn("llama_stop failed:", e);
    } finally {
      setBusyId(null);
    }
  }

  function addProfile(kind: "local" | "external" | "claude") {
    const p: ModelProfile =
      kind === "local"
        ? { id: newId(), name: "새 로컬 모델", url: "", config: { ...DEFAULT_LLAMA_CONFIG } }
        : kind === "claude"
        ? newClaudeProfile()
        : { id: newId(), name: "새 외부 서버", url: "http://", config: null };
    commit({ ...state, profiles: [...state.profiles, p] });
    setEditingId(p.id);
  }

  // 맨 위가 앱을 켤 때 연결되는 기본 프로필이다(App 의 시작 연결). 순서만 바꾸고
  // 지금 연결은 건드리지 않는다.
  function reorder(profiles: ModelProfile[]) {
    commit({ ...state, profiles });
  }

  function removeProfile(id: string) {
    const profiles = state.profiles.filter((p) => p.id !== id);
    if (!profiles.length) return; // 마지막 하나는 남긴다
    commit({ profiles, activeId: state.activeId === id ? profiles[0].id : state.activeId });
    if (editingId === id) setEditingId(null);
  }

  return (
    <>
      {/* Claude 로 묻는 동안엔 이번 주기에 얼마 썼는지가 늘 보여야 한다 — 돈이 나간다. */}
      <Collapse open={!!active && isClaudeProfile(active)}>
        <section className="settings-section">
          <ClaudeUsageMeter />
        </section>
      </Collapse>
      <section className="settings-section">
        <div className="settings-section__header">
          <h3 className="settings-section__title">모델 프로필</h3>
          {!IS_PHONE && (
            <button className="settings-btn settings-btn--ghost" onClick={scanModels} disabled={scanning}>
              <RefreshCw size={12} className={scanning ? "ui-spin" : undefined} />
              모델 새로고침
            </button>
          )}
        </div>
        {/* 사진을 처음 붙일 때 한 번 뜨는 안내(lib/photoNotice)를 다시 보는 자리 */}
        <p className="settings-section__desc">
          Claude·외부 프로필에서는 첨부한 사진과 파일이 그 서버로 전송됩니다. 사진 속 글자는 가려지지 않으니 민감한 정보는 가리고 보내십시오.
        </p>
        <Collapse open={!!error}>
          <div className="server-error" onClick={() => setError(null)}>{error}</div>
        </Collapse>

        <Reorder.Group as="div" axis="y" values={state.profiles} onReorder={reorder} className="profile-list">
          <AnimatePresence mode="popLayout" initial={false}>
            {state.profiles.map((p, i) => (
              <ProfileRow
                key={p.id}
                profile={p}
                isDefault={i === 0}
                isActive={p.id === state.activeId}
                live={live}
                busy={busyId === p.id}
                disabled={busyId !== null}
                editing={editingId === p.id}
                canRemove={state.profiles.length > 1}
                onConnect={() => connect(p)}
                onEdit={() => setEditingId(editingId === p.id ? null : p.id)}
                onRemove={() => removeProfile(p.id)}
              />
            ))}
          </AnimatePresence>
        </Reorder.Group>

        <div className="settings-row">
          {!IS_PHONE && <button className="settings-btn settings-btn--ghost" onClick={() => addProfile("local")}><Plus size={12} />로컬 모델</button>}
          <button className="settings-btn settings-btn--ghost" onClick={() => addProfile("external")}><Plus size={12} />외부 서버</button>
          <button className="settings-btn settings-btn--ghost" onClick={() => addProfile("claude")}><Plus size={12} />Claude</button>
        </div>

        <Collapse open={!!editing} swap={editing?.id ?? null}>
          {editing && (
            <div className="profile-editor">
              <div className="settings-field">
                <span className="settings-field__label">이름</span>
                <input className="settings-input" value={editing.name}
                  onChange={(e) => patchProfile(editing.id, { name: e.target.value })} />
              </div>

              {editing.config ? (
                <>
                  <LlamaConfigFields
                    config={editing.config}
                    models={models}
                    onChange={(patch) => patchProfile(editing.id, { config: { ...editing.config!, ...patch } })}
                  />
                  <div className="settings-row settings-row--right">
                    <button className="settings-btn settings-btn--stop"
                      onClick={() => stopManaged(editing)}
                      disabled={busyId !== null || !(editing.id === state.activeId && live)}>
                      중지
                    </button>
                    <button className="settings-btn settings-btn--start"
                      onClick={() => connect(editing)}
                      disabled={busyId !== null || !editing.config.model}>
                      {busyId === editing.id ? <Loader2 size={12} className="ui-spin" /> : "실행"}
                    </button>
                  </div>
                </>
              ) : isClaudeProfile(editing) ? (
                <ClaudeProfileFields
                  profile={editing}
                  onChange={(patch) => patchProfile(editing.id, patch)}
                  onKeySaved={() => { if (editing.id === state.activeId) setLive(true); }}
                />
              ) : (
                <>
                  <div className="settings-field">
                    <span className="settings-field__label">주소</span>
                    <input className="settings-input" value={editing.url}
                      placeholder="https://my-server.example.com"
                      onChange={(e) => patchProfile(editing.id, { url: e.target.value })} />
                  </div>
                  {/* 경고는 주소 줄 아래 — 같은 줄에 두면 긴 글이 입력칸을 눌러 없앤다 */}
                  <Collapse open={isPlainHttp(editing.url)}>
                    {/* 스위치는 맥만 — 폰은 켜 둔 값이 있어도 막는다(modelProfiles.plainHttpAllowed) */}
                    {!IS_PHONE && (
                      <SwitchRow label="암호화 없이 보내기" checked={editing.allowPlainHttp === true}
                        onChange={(on) => patchProfile(editing.id, { allowPlainHttp: on })} />
                    )}
                    <div className="server-error">
                      {!IS_PHONE && editing.allowPlainHttp ? "대화가 암호화 없이 네트워크를 지나간다." : `${PLAIN_HTTP_HINT} 이 주소로는 연결하지 않아.`}
                    </div>
                  </Collapse>
                </>
              )}
            </div>
          )}
        </Collapse>
      </section>
    </>
  );
}

export function GenParamsSection() {
  // 스토어를 직접 읽는다. 위의 프로필 목록에서 Claude 로 바꾸면 스토어가 값을 천장 안으로
  // 맞추는데, 여기서 따로 들고 있으면 옛 값이 화면에 남고 다시 저장된다.
  const params = useSettingsStore((s) => s.genParams);
  const setParams = useSettingsStore((s) => s.setGenParams);
  const llmUrl = useSettingsStore((s) => s.llmUrl);
  const cap = maxOutputTokensFor(llmUrl);
  const claude = claudeModelOf(llmUrl);
  useSettingsStore((s) => s.modelParams); // 서버가 모델을 알려 주면 다시 그린다
  const auto = isBigModel() && !claude; // 큰 로컬 모델은 서버의 컨텍스트 크기를 따른다 — 보내는 값을 보이고 고치지 않는다

  return (
    <section className="settings-section">
      <h3 className="settings-section__title">최대 응답 토큰</h3>
      {cap !== null && claude && (
        <p className="settings-section__desc">
          {claudeLabel(claude)}의 최대 답변 길이는 {cap.toLocaleString()} 토큰입니다.
        </p>
      )}
      <div className="gen-params-grid">
        <label className="gen-param">
          <span className="gen-param__label">에이전트</span>
          <input
            className="gen-param__input"
            type="number"
            step="128"
            min="64"
            max={cap ?? undefined}
            disabled={auto}
            value={auto ? agentMaxTokens() : params.max_tokens_agent}
            onChange={(e) => setParams({ ...params, max_tokens_agent: parseInt(e.target.value, 10) || 2048 })}
          />
        </label>
        <label className="gen-param">
          <span className="gen-param__label">채팅</span>
          <input
            className="gen-param__input"
            type="number"
            step="128"
            min="64"
            max={cap ?? undefined}
            value={params.max_tokens_chat}
            onChange={(e) => setParams({ ...params, max_tokens_chat: parseInt(e.target.value, 10) || 512 })}
          />
        </label>
      </div>
    </section>
  );
}

const TOOL_MODE_LABELS: Record<ToolMode, string> = {
  auto: "자동 (권장)",
  native: "네이티브 강제",
  json: "JSON 강제",
};

export function ToolModeSection() {
  const toolMode = useSettingsStore((s) => s.toolMode);
  const degraded = useSettingsStore((s) => s.nativeToolsDegraded);
  const setToolMode = useSettingsStore((s) => s.setToolMode);

  return (
    <section className="settings-section">
      <h3 className="settings-section__title">도구 사용 방식</h3>
      <p className="settings-section__desc">
        네이티브는 도구 여러 개를 한 번에 사용합니다. llama-server 를 <code>--jinja</code> 로 실행해야 합니다.
        JSON 은 한 번에 도구 하나만 사용합니다.
      </p>
      <Segmented
        value={toolMode}
        onChange={setToolMode}
        options={(Object.keys(TOOL_MODE_LABELS) as ToolMode[]).map((m) => ({ value: m, label: TOOL_MODE_LABELS[m] }))}
      />
      <Collapse open={toolMode === "auto" && degraded}>
        <div className="settings-feedback">
          서버가 네이티브 방식을 지원하지 않아 JSON 방식으로 동작 중입니다.
          llama-server 를 <code>--jinja</code> 로 다시 실행하면 자동으로 돌아갑니다.
        </div>
      </Collapse>
    </section>
  );
}
