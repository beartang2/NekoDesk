// 연동: 뉴스·그림 만들기·MCP·폰 권한·도구 목록(SettingsModal 에서 옮김)
import React, { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { newsApi, settingsApi } from "../../api/tauri";
import { X, Zap, Pencil, Trash2, Plus, Loader2, ChevronRight, Info } from "lucide-react";
import { Accordion, Popover } from "radix-ui";
import { AnimatePresence, motion } from "motion/react";
import { Collapse, EASE, IconButton, Segmented, Switch, listItem } from "../ui";
import { getMcpTools, loadMcpServers as syncMcpRegistry, readMcpServerConfigs, writeMcpServerConfigs } from "../../agent/tools/mcp-registry";
import { nekoNameOf, refreshNews, useSettingsStore, type ImageProvider } from "../../stores/settingsStore";
import { josa } from "../../lib/hangul";
import { getAllTools, getTool } from "../../agent/tool-registry";
import { ConnStatus, StatusDot } from "./StatusDot";
import { flushSecretSaves, SecretInput } from "./SecretInput";
import { Swap } from "../Fold";

// MCP 서버 설정은 mcp-registry 가 SQLite 에 보관한다(예전 localStorage 값은 거기서
// 한 번 옮겨온다). 저장 위치를 두 곳에서 알면 어긋난다.
export interface McpServer {
  id: string;
  name: string;
  url: string;
  transport: "http-sse" | "stdio";
  command: string; // for stdio
  enabled: boolean;
}

interface McpFormProps {
  initial?: Partial<McpServer>;
  onSave: (s: McpServer) => void;
  onCancel: () => void;
}

function McpServerForm({ initial, onSave, onCancel }: McpFormProps) {
  const [name, setName] = useState(initial?.name ?? "");
  const [transport, setTransport] = useState<McpServer["transport"]>(
    initial?.transport ?? "http-sse"
  );
  const [url, setUrl] = useState(initial?.url ?? "");
  const [command, setCommand] = useState(initial?.command ?? "");

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const ok = transport === "http-sse" ? url.trim() : command.trim();
    if (!ok) return;

    onSave({
      id: initial?.id ?? crypto.randomUUID(),
      name: name.trim(),
      transport,
      url: url.trim(),
      command: command.trim(),
      enabled: initial?.enabled ?? true,
    });
  }

  return (
    <form className="mcp-form" onSubmit={submit}>
      <div className="mcp-form__row">
        <label className="mcp-form__label">이름</label>
        <input
          className="mcp-form__input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="예: 파일 서버"
          autoFocus
        />
      </div>

      <div className="mcp-form__row">
        <label className="mcp-form__label">전송 방식</label>
        <Segmented
          value={transport}
          onChange={setTransport}
          options={[
            { value: "http-sse", label: "HTTP (SSE)" },
            { value: "stdio", label: "stdio (명령어)" },
          ]}
        />
      </div>

      {transport === "http-sse" ? (
        <div className="mcp-form__row">
          <label className="mcp-form__label">URL</label>
          <input
            className="mcp-form__input"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="http://127.0.0.1:3000/sse"
          />
        </div>
      ) : (
        <div className="mcp-form__row">
          <label className="mcp-form__label">명령어</label>
          <input
            className="mcp-form__input"
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            placeholder="npx -y @modelcontextprotocol/server-filesystem /"
          />
        </div>
      )}

      <div className="mcp-form__actions">
        <button type="button" className="mcp-form__btn mcp-form__btn--cancel" onClick={onCancel}>
          취소
        </button>
        <button type="submit" className="mcp-form__btn mcp-form__btn--save">
          저장
        </button>
      </div>
    </form>
  );
}

interface McpRowProps {
  server: McpServer;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

function McpRow({ server, onToggle, onEdit, onDelete }: McpRowProps) {
  const [status, setStatus] = useState<ConnStatus>("idle");

  const check = useCallback(async () => {
    if (server.transport !== "http-sse" || !server.url) return;
    setStatus("checking");
    try {
      const res = await fetch(server.url, { signal: AbortSignal.timeout(3000) });
      setStatus(res.ok || res.status === 405 ? "ok" : "fail");
    } catch {
      setStatus("fail");
    }
  }, [server.url, server.transport]);

  return (
    <div className={`mcp-row ${!server.enabled ? "mcp-row--disabled" : ""}`}>
      <div className="mcp-row__header">
        <Switch checked={server.enabled} onChange={onToggle} label={`${server.name} 켜기`} />
        <span className="mcp-row__name">{server.name}</span>
        <span className="mcp-row__tag">{server.transport}</span>
        <div className="mcp-row__btns">
          {server.transport === "http-sse" && (
            <IconButton label="연결 확인" onClick={check}><Zap size={12} /></IconButton>
          )}
          <IconButton label="편집" onClick={onEdit}><Pencil size={12} /></IconButton>
          <IconButton label="삭제" danger onClick={onDelete}><Trash2 size={12} /></IconButton>
        </div>
      </div>
      <div className="mcp-row__detail">
        <span className="mcp-row__url">
          {server.transport === "http-sse" ? server.url : server.command}
        </span>
        <AnimatePresence>
          {server.transport === "http-sse" && status !== "idle" && (
            <motion.span key="status" initial={{ opacity: 0, x: 4 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} transition={EASE}>
              <StatusDot status={status} />
            </motion.span>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

/**
 * 네코가 기사를 올리는 사용자 사이트(docs/neko-news.md §5): 주소·토큰 칸 둘. 둘 다 키체인 묶음에.
 * 주소를 바꾸면 Rust 가 토큰을 지운다(토큰은 넣을 때의 사이트로만 간다) — 그래서 토큰 칸은 주소를 저장한 뒤에 보이고,
 * 주소가 바뀌면 새로 그린다(key).
 */
export function NewsSection() {
  const site = useSettingsStore((s) => s.newsSite);
  const [draft, setDraft] = useState(site);
  const [err, setErr] = useState("");
  useEffect(() => setDraft(site), [site]);

  function saveSite() {
    if (draft.trim() === site) return;
    newsApi.setSite(draft).then(() => { setErr(""); return refreshNews(); }, (e) => setErr(String(e).replace(/^Error:\s*/, "")));
  }

  return (
    <section className="settings-section">
      <h3 className="settings-section__title">뉴스</h3>
      <div className="settings-field">
        <span className="settings-field__label">사이트</span>
        <input className="settings-input" value={draft} placeholder="https://"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={saveSite}
          onKeyDown={(e) => { if (e.key === "Enter") saveSite(); }} />
      </div>
      <Collapse open={!!err}><p className="settings-section__desc settings-section__desc--error">{err}</p></Collapse>
      <Collapse open={!!site}>
        <div className="settings-field">
          <span className="settings-field__label">토큰</span>
          <SecretInput key={site} secretKey="news_token" onChange={() => void refreshNews()} />
        </div>
      </Collapse>
    </section>
  );
}

const CF_IMAGE_MODELS = [
  "@cf/black-forest-labs/flux-1-schnell",
  "@cf/bytedance/stable-diffusion-xl-lightning",
  "@cf/lykon/dreamshaper-8-lcm",
  "@cf/stabilityai/stable-diffusion-xl-base-1.0",
];
const GOOGLE_IMAGE_MODELS = [
  "gemini-3.1-flash-image",
  "gemini-3.1-flash-lite-image",
  "gemini-3-pro-image",
  "gemini-2.5-flash-image",
];

/** 네코가 그림을 그릴 때 쓰는 서비스. 토큰·키는 키체인에 두고 백엔드만 읽는다(계정 ID 는 DB). */
export function ImageGenSection() {
  const imageGen = useSettingsStore((s) => s.imageGen);
  const setImageGen = useSettingsStore((s) => s.setImageGen);
  const name = useSettingsStore(nekoNameOf);
  const [accountId, setAccountId] = useState("");
  const [test, setTest] = useState<{ busy?: boolean; url?: string; error?: string }>({});

  useEffect(() => {
    settingsApi.get("cf_account_id").then((v) => setAccountId(v ?? "")).catch(() => {});
  }, []);

  function saveAccountId() {
    return settingsApi.set("cf_account_id", accountId.trim());
  }

  async function runTest() {
    setTest({ busy: true });
    try {
      // 칸을 벗어나며 시작한 저장과 경주하지 않게, 지금 값을 먼저 써 두고 키 저장도 기다린다.
      await Promise.all([saveAccountId(), flushSecretSaves()]);
      // 에이전트가 쓰는 길을 그대로 탄다.
      const res = await getTool("image.generate").execute({ prompt: "a cute pixel art cat sitting on a desk" });
      setTest({ url: (res as { image_data_url: string }).image_data_url });
    } catch (e) {
      setTest({ error: String(e) });
    }
  }

  const secretRow = (k: string, label: string) => (
    <div className="settings-field">
      <span className="settings-field__label">{label}</span>
      <SecretInput secretKey={k} />
    </div>
  );

  const modelRow = (field: "cfModel" | "googleModel", options: string[]) => (
    <div className="settings-field">
      <span className="settings-field__label">모델</span>
      <input className="settings-input" list={`${field}-options`} value={imageGen[field]}
        onChange={(e) => setImageGen({ ...imageGen, [field]: e.target.value })} />
      <datalist id={`${field}-options`}>
        {options.map((m) => <option key={m} value={m} />)}
      </datalist>
    </div>
  );

  return (
    <section className="settings-section">
      <h3 className="settings-section__title">이미지 생성</h3>
      <p className="settings-section__desc">
        {josa(name, "이/가")} 그림을 그릴 때 쓰는 서비스입니다. Cloudflare Workers AI 는 하루 무료 사용량이 있고
        계정 ID 와 Workers AI 권한 토큰이 필요합니다. Google 은 AI Studio 의 Gemini API 키를 쓰며 모델에 따라 요금이 나옵니다.
      </p>
      <Segmented<ImageProvider>
        value={imageGen.provider}
        onChange={(provider) => { setImageGen({ ...imageGen, provider }); setTest({}); }}
        options={[
          { value: "off", label: "끄기" },
          { value: "cloudflare", label: "Cloudflare" },
          { value: "google", label: "Google Gemini" },
        ]}
      />
      <Collapse open={imageGen.provider === "cloudflare"}>
        <div className="settings-field">
          <span className="settings-field__label">계정 ID</span>
          <input className="settings-input" value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            onBlur={() => saveAccountId().catch(console.warn)} />
        </div>
        {secretRow("cf_api_token", "API 토큰")}
        {modelRow("cfModel", CF_IMAGE_MODELS)}
      </Collapse>
      <Collapse open={imageGen.provider === "google"}>
        {secretRow("google_api_key", "API 키")}
        {modelRow("googleModel", GOOGLE_IMAGE_MODELS)}
      </Collapse>
      <Collapse open={imageGen.provider !== "off"}>
        <div className="settings-row settings-row--right">
          <button className="settings-btn" onClick={runTest} disabled={test.busy}>
            {test.busy && <Loader2 size={12} className="ui-spin" />}
            {test.busy ? "그리는 중" : "테스트"}
          </button>
        </div>
      </Collapse>
      <Collapse open={!!test.error}>
        <div className="server-error" onClick={() => setTest({})}>{test.error}</div>
      </Collapse>
      <Collapse open={!!test.url}>
        <img src={test.url} alt="고양이 테스트 그림" className="image-test" />
      </Collapse>
    </section>
  );
}

type PermState = "allowed" | "denied" | "ask";
type PhonePerms = Record<"location" | "music" | "camera" | "paste", PermState>;

const PHONE_PERMS: { key: keyof PhonePerms; label: string; desc: string }[] = [
  { key: "location", label: "위치", desc: "날씨·산책 지도의 집" },
  { key: "music", label: "음악 보관함", desc: "곡을 찾아 틀기·지금 듣는 곡" },
  { key: "camera", label: "카메라", desc: "맥 화면의 연결 QR 찍기" },
  { key: "paste", label: "붙여넣기", desc: "다른 앱에서 복사한 글" },
];

/** 폰이 쓰는 권한. 아직 안 물은 것은 누르면 iOS 권한 창, 나머지는 설정 앱의 이 앱 화면 */
export function PhonePermSection() {
  const [perms, setPerms] = useState<PhonePerms | null>(null);
  const refresh = useCallback(() => {
    invoke<PhonePerms>("phone_permissions").then(setPerms).catch(console.warn);
  }, []);
  // 설정 앱에서 바꾸고 돌아오면 다시 읽는다
  useEffect(() => {
    refresh();
    const onShow = () => { if (!document.hidden) refresh(); };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [refresh]);

  function press(key: keyof PhonePerms) {
    if (key !== "paste" && perms?.[key] === "ask") {
      invoke<PhonePerms>("phone_permission_ask", { kind: key }).then(setPerms).catch(console.warn);
    } else {
      invoke("phone_open_settings").catch(console.warn);
    }
  }

  const stateText = (key: keyof PhonePerms) =>
    key === "paste" ? "붙여넣을 때 묻습니다"
    : !perms ? ""
    : perms[key] === "allowed" ? "허용"
    : perms[key] === "denied" ? "거절"
    : "아직 묻지 않음";

  return (
    <section className="settings-section">
      <h3 className="settings-section__title">권한 설정</h3>
      <p className="settings-section__desc">
        폰 앱이 쓰는 권한입니다. 아직 묻지 않은 권한은 누르면 묻고, 나머지는 설정 앱에서 바꿉니다.
      </p>
      <div className="perm-grid">
        {PHONE_PERMS.map(({ key, label, desc }) => (
          <button key={key} className="perm-btn" onClick={() => press(key)}>
            <span className="perm-btn__label">{label}</span>
            <span className="perm-btn__desc">{desc}</span>
            <span className="perm-btn__state" data-state={key === "paste" ? "ask" : perms?.[key]}>{stateText(key)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function McpSection() {
  const name = useSettingsStore(nekoNameOf);
  // 설정은 DB 에 있으므로 비동기로 읽어온다.
  const [servers, setServers] = useState<McpServer[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [addingNew, setAddingNew] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const serverIds = servers.map((x) => x.id).join();

  useEffect(() => {
    readMcpServerConfigs()
      .then((list) => setServers(list as McpServer[]))
      .catch(console.warn)
      .finally(() => setLoaded(true));
  }, []);

  // 바꿀 때만 저장하고 다시 붙는다. 열 때마다 동기화하면 stdio 서버가 매번 재시작된다
  // (앱 시작 시 로드는 initMcpFromStorage 가 한다).
  function commit(next: McpServer[]) {
    setServers(next);
    writeMcpServerConfigs(next)
      .catch(console.warn)
      .then(() => syncMcpRegistry(next))
      // 맥의 확인 창에서 거절한 서버는 꺼졌다 — 스위치도 맞춘다
      .then(async (changed) => { if (changed) setServers((await readMcpServerConfigs()) as McpServer[]); })
      .catch(console.warn);
  }

  function addServer(s: McpServer) {
    commit([...servers, s]);
    setAddingNew(false);
  }

  function updateServer(s: McpServer) {
    commit(servers.map((x) => (x.id === s.id ? s : x)));
    setEditingId(null);
  }

  function toggleServer(id: string) {
    commit(servers.map((x) => (x.id === id ? { ...x, enabled: !x.enabled } : x)));
  }

  function deleteServer(id: string) {
    commit(servers.filter((x) => x.id !== id));
    if (editingId === id) setEditingId(null);
  }

  return (
    <section className="settings-section">
      <div className="settings-section__header">
        <h3 className="settings-section__title">MCP 서버</h3>
        <button
          className="settings-add-btn"
          onClick={() => { setAddingNew(true); setEditingId(null); }}
          disabled={addingNew || !loaded}
        >
          <Plus size={12} />추가
        </button>
      </div>
      <p className="settings-section__desc">
        MCP 서버를 연결하면 {josa(name, "이/가")} 쓸 수 있는 도구가 늘어납니다.
      </p>

      <Collapse open={addingNew}>
        <McpServerForm
          onSave={addServer}
          onCancel={() => setAddingNew(false)}
        />
      </Collapse>

      <Collapse open={servers.length === 0 && !addingNew}>
        <div className="settings-empty">연결된 MCP 서버가 없습니다.</div>
      </Collapse>

      <div className="mcp-list">
        <AnimatePresence mode="popLayout" initial={false}>
          {servers.map((s) => (
            // 줄 ↔ 고치는 칸: 크기째 늘여 그리면 글자가 늘었다 줄어든다 — 자리만 움직이고(줄이 빠지고 들 때만), 높이는 Swap 이 잇는다
            <motion.div key={s.id} {...listItem} layout="position" layoutDependency={serverIds}>
              <Swap id={editingId === s.id ? "edit" : "row"} grow>
              {editingId === s.id ? (
                <McpServerForm
                  initial={s}
                  onSave={updateServer}
                  onCancel={() => setEditingId(null)}
                />
              ) : (
                <McpRow
                  server={s}
                  onToggle={() => toggleServer(s.id)}
                  onEdit={() => { setEditingId(s.id); setAddingNew(false); }}
                  onDelete={() => deleteServer(s.id)}
                />
              )}
              </Swap>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </section>
  );
}

// 이름 앞부분(todo.add → todo)으로 묶는다. 표에 없는 새 툴은 유틸리티로 간다.
const TOOL_CATEGORY: Record<string, string> = {
  plan: "빌트인", user: "빌트인", agent: "빌트인", skill: "빌트인", memory: "빌트인",
  fs: "파일·코드", file: "파일·코드", code: "파일·코드", airdrop: "파일·코드",
  web: "웹", news: "웹",
};

interface ToolInfo {
  name: string;
  description: string;
  server?: string;
  params?: {
    properties?: Record<string, { type?: string; description?: string; enum?: readonly string[]; items?: { type: string } }>;
    required?: string[];
  };
}

export function ToolsSection() {
  const name = useSettingsStore(nekoNameOf);
  // 모델에게 실제로 보내는 목록과 같은 소스를 읽는다 — 꺼둔 이미지 생성은 여기서도 빠진다.
  const groups = new Map<string, ToolInfo[]>(
    ["빌트인", "파일·코드", "웹", "유틸리티"].map((c) => [c, []])
  );
  for (const t of getAllTools()) {
    groups.get(TOOL_CATEGORY[t.name.split(".")[0]] ?? "유틸리티")!.push(t);
  }
  groups.set("MCP", getMcpTools().map((e) => ({ ...e.tool, server: e.serverName, params: e.tool.inputSchema })));

  return (
    <section className="settings-section">
      <h3 className="settings-section__title">도구</h3>
      <p className="settings-section__desc">{josa(name, "이/가")} 쓸 수 있는 도구입니다. 누르면 설명을 볼 수 있습니다.</p>
      <Accordion.Root type="multiple" className="tool-acc">
        {[...groups].map(([category, tools]) => (
          <Accordion.Item key={category} value={category} className="tool-group">
            <Accordion.Header className="tool-group__header">
              <Accordion.Trigger className="tool-group__trigger">
                <ChevronRight size={13} className="tool-group__chevron" />
                {category}
                <span className="tool-group__count">{tools.length}</span>
              </Accordion.Trigger>
            </Accordion.Header>
            <Accordion.Content className="tool-group__content">
              {tools.length === 0 ? (
                <div className="settings-empty tool-group__empty">연결된 MCP 도구가 없습니다. 아래 MCP 서버에서 추가할 수 있습니다.</div>
              ) : (
                <ul className="tool-group__list">
                  {tools.map((t, i) => (
                    // 펼칠 때 위에서부터 차례로 내려앉는다. 길어도 지연은 12번째에서 멈춘다.
                    <li key={t.name} style={{ "--i": Math.min(i, 12) } as React.CSSProperties}>
                      <ToolRow tool={t} />
                    </li>
                  ))}
                </ul>
              )}
            </Accordion.Content>
          </Accordion.Item>
        ))}
      </Accordion.Root>
    </section>
  );
}

/** 목록엔 이름만. 누르면 설명·매개변수를 행 바로 아래 팝업으로 보여준다. */
function ToolRow({ tool }: { tool: ToolInfo }) {
  const params = Object.entries(tool.params?.properties ?? {});
  const required = new Set(tool.params?.required ?? []);

  return (
    <Popover.Root>
      <Popover.Trigger className="tool-row">
        <span className="tool-row__name">{tool.name}</span>
        {tool.server && <span className="mcp-row__tag">{tool.server}</span>}
        <Info size={12} className="tool-row__icon" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="tool-pop" side="bottom" align="start" sideOffset={4} collisionPadding={12}>
          <div className="tool-pop__head">
            <span className="tool-pop__name">{tool.name}</span>
            {tool.server && <span className="mcp-row__tag">{tool.server}</span>}
            <Popover.Close className="ui-icon-btn tool-pop__close" aria-label="닫기"><X size={12} /></Popover.Close>
          </div>
          <p className="tool-pop__desc">{tool.description || "설명이 없습니다."}</p>

          <div className="tool-pop__label">매개변수</div>
          {params.length === 0 ? (
            <p className="tool-pop__none">없음</p>
          ) : (
            <ul className="tool-pop__params">
              {params.map(([key, p]) => (
                <li key={key} className="tool-param">
                  <div className="tool-param__head">
                    <code className="tool-param__name">{key}</code>
                    <span className="tool-param__type">{p.enum ? p.enum.join(" | ") : p.items ? `${p.items.type}[]` : p.type ?? "any"}</span>
                    {required.has(key) && <span className="tool-param__req">필수</span>}
                  </div>
                  {p.description && <p className="tool-param__desc">{p.description}</p>}
                </li>
              ))}
            </ul>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
