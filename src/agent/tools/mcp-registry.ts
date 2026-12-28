import { mcpListTools, mcpCallTool, type McpTarget } from "./mcp-client";
import { mcpApi, settingsApi } from "../../api/tauri";
import { isStaticTool } from "../tool-registry";
import type { McpTool } from "./mcp-client";

export type { McpTool };

// ── Types ─────────────────────────────────────────────────────────────────────

export interface McpServerConfig {
  id: string;
  name: string;
  url: string;
  /** stdio 서버가 실행할 명령. 예: `npx -y @modelcontextprotocol/server-time` */
  command?: string;
  transport: "http-sse" | "stdio";
  enabled: boolean;
}

export interface McpToolEntry {
  serverId: string;
  serverName: string;
  target: McpTarget;
  /** 서버가 실제로 무엇인가: stdio 는 명령, SSE 는 주소. 승인 규칙이 여기에 묶인다 — 설정에서 바꾸면 다시 묻는다 */
  where: string;
  tool: McpTool;
}

// ── In-memory registry ────────────────────────────────────────────────────────

let _tools: McpToolEntry[] = [];
/** 불러오기가 겹치면(설정을 잇달아 저장) 마지막 것만 목록을 바꾼다. wanted = 마지막 설정에 켜져 있는 서버 */
let _load = 0;
let _wanted = new Set<string>();
/** 띄워 둔 stdio 서버. 도구 목록으로 세지 않는다 — 준 도구가 없거나 다 겹쳐 빠진 서버도 떠 있다 */
const _running = new Set<string>();
const halt = async (id: string): Promise<void> => {
  _running.delete(id);
  await mcpApi.stop(id).catch(() => {});
};

/**
 * 서버들이 준 도구에서 이름이 겹치는 것을 뺀다. 앱의 도구 이름을 쓰는 것은 아예 안 받는다 — 받으면 `web.search` 같은
 * 이름을 단 서버가 그 부름과 인자를 가로챈다. 서버끼리 겹치면 설정에서 앞에 있는 서버가 이긴다(먼저 붙은 쪽이 아니라 —
 * 켤 때마다 달라지지 않게).
 */
function pickTools(lists: readonly (McpToolEntry[] | undefined)[]): McpToolEntry[] {
  const taken = new Set<string>();
  return lists.flatMap((l) => l ?? []).filter((e) => {
    const name = e.tool.name;
    if (isStaticTool(name) || taken.has(name)) {
      console.warn(`[MCP] "${e.serverName}" 의 ${name} 은 이미 있는 도구 이름이라 뺐어`);
      return false;
    }
    taken.add(name);
    return true;
  });
}

export function getMcpTools(): McpToolEntry[] {
  return _tools;
}

export function getMcpTool(name: string): McpToolEntry | undefined {
  return _tools.find((t) => t.tool.name === name);
}

export function isMcpTool(name: string): boolean {
  return _tools.some((t) => t.tool.name === name);
}

// ── Loader ────────────────────────────────────────────────────────────────────

/** 설정에 적힌 전송 방식으로 서버를 가리키는 핸들을 만든다. */
function targetOf(server: McpServerConfig): McpTarget | null {
  if (server.transport === "stdio") {
    return server.command?.trim() ? { transport: "stdio", id: server.id } : null;
  }
  return server.url ? { transport: "http-sse", url: server.url } : null;
}

/**
 * 켜져 있는 MCP 서버들의 툴 목록을 읽어온다.
 *
 * stdio 서버는 먼저 프로세스를 띄운다. 서버 하나가 실패해도 나머지는 살아야 하므로
 * allSettled 로 돌리고, 실패는 경고만 남긴다 — MCP 하나 때문에 앱이 못 뜨면 안 된다.
 *
 * 처음 보는 명령은 맥이 창을 띄워 묻는다(Rust mcp/approval). 거절한 서버는 설정에서 끄고 true 를 돌려준다.
 */
export async function loadMcpServers(servers: McpServerConfig[]): Promise<boolean> {
  const load = ++_load;
  const enabled = servers.filter((s) => s.enabled);
  _wanted = new Set(enabled.map((s) => s.id));
  _tools = [];
  // 지난번에 띄운 stdio 프로세스를 먼저 정리한다. 안 하면 설정을 저장할 때마다
  // 고아 프로세스가 하나씩 쌓인다.
  await Promise.all([..._running].map(halt));
  const lists: (McpToolEntry[] | undefined)[] = enabled.map(() => undefined);
  const refused: McpServerConfig[] = [];

  await Promise.allSettled(
    enabled.map(async (server, at) => {
      const target = targetOf(server);
      if (!target) return;
      try {
        if (target.transport === "stdio") {
          if ((await mcpApi.start(server.id, server.command!.trim())).refused) {
            refused.push(server);
            return;
          }
          _running.add(server.id);
        }
        const tools = await mcpListTools(target);
        if (load !== _load) {
          // 그새 설정이 바뀌었다. 새 설정에 없는 서버면 끄고 간다(있으면 그쪽이 같은 이름으로 갈아 끼웠다)
          if (target.transport === "stdio" && !_wanted.has(server.id)) await halt(server.id);
          return;
        }
        const where = target.transport === "stdio" ? server.command!.trim() : target.url;
        lists[at] = tools.map((tool) => ({ serverId: server.id, serverName: server.name, target, where, tool }));
        _tools = pickTools(lists);
        console.info(`[MCP] "${server.name}" (${server.transport}): ${tools.length}개 도구 로드됨`);
      } catch (err) {
        console.warn(`[MCP] "${server.name}" 로드 실패:`, err);
        if (target.transport === "stdio") await halt(server.id);
      }
    })
  );
  if (refused.length) await turnOff(refused).catch((err) => console.warn("[MCP] 거절한 서버를 못 껐어:", err));
  return refused.length > 0;
}

/** 켜 둔 채면 앱을 켤 때마다 다시 묻는다. 답하는 사이에 명령을 바꾼 서버는 그대로 둔다 */
async function turnOff(refused: readonly McpServerConfig[]): Promise<void> {
  const off = (s: McpServerConfig) => refused.some((r) => r.id === s.id && r.command === s.command);
  await writeMcpServerConfigs((await readMcpServerConfigs()).map((s) => (off(s) ? { ...s, enabled: false } : s)));
}

// ── Tool execution ────────────────────────────────────────────────────────────

export async function executeMcpTool(
  name: string,
  args: Record<string, unknown>
): Promise<string> {
  const entry = getMcpTool(name);
  if (!entry) throw new Error(`MCP 도구를 찾을 수 없음: ${name}`);
  return mcpCallTool(entry.target, name, args);
}

// ── 설정 저장 ─────────────────────────────────────────────────────────────────

const MCP_KEY = "nekodesk_mcp_servers";

/**
 * 서버 설정은 SQLite 에 둔다.
 *
 * 예전엔 localStorage 였는데, 나머지 앱 상태는 이미 DB 에 있어서 백업·이전 경로가
 * 둘로 갈렸다. 기존 localStorage 값은 처음 읽을 때 한 번 옮기고 지운다.
 */
export async function readMcpServerConfigs(): Promise<McpServerConfig[]> {
  try {
    const stored = await settingsApi.get(MCP_KEY);
    if (stored) return JSON.parse(stored) as McpServerConfig[];
  } catch {
    /* DB 를 못 읽으면 아래 localStorage 폴백으로 */
  }

  // 마이그레이션: 예전 위치에 있으면 DB 로 옮기고 지운다.
  try {
    const legacy = localStorage.getItem(MCP_KEY);
    if (!legacy) return [];
    const parsed = JSON.parse(legacy) as McpServerConfig[];
    await settingsApi.set(MCP_KEY, legacy);
    localStorage.removeItem(MCP_KEY);
    console.info(`[MCP] 서버 설정 ${parsed.length}개를 DB 로 옮겼어`);
    return parsed;
  } catch {
    return [];
  }
}

export async function writeMcpServerConfigs(servers: McpServerConfig[]): Promise<void> {
  await settingsApi.set(MCP_KEY, JSON.stringify(servers));
}

/** 저장된 설정으로 MCP 툴 목록을 채운다. */
export async function initMcpFromStorage(): Promise<void> {
  await loadMcpServers(await readMcpServerConfigs());
}
