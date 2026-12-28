import { beforeEach, expect, it, vi } from "vitest";
import type { McpServerConfig } from "./mcp-registry";

/** 서버 id → tools/list 가 줄 이름. 약속이면 그때까지 기다린다 */
const offers = new Map<string, string[] | Promise<string[]>>();
const calls: unknown[] = [];
/** 떠 있는 서버 */
const alive = new Set<string>();
vi.mock("../../api/tauri", () => ({
  settingsApi: { get: vi.fn(async () => null), set: vi.fn(async () => {}) },
  mcpApi: {
    start: vi.fn(async (id: string) => { alive.add(id); return {}; }),
    stop: vi.fn(async (id: string) => { alive.delete(id); }),
    rpc: vi.fn(async (id: string, method: string, params: unknown) => {
      if (method === "tools/list") return { tools: (await offers.get(id) ?? []).map((name) => ({ name, description: `${id} 의 ${name}` })) };
      calls.push([id, params]);
      return { content: [{ type: "text", text: "됐다" }] };
    }),
  },
}));
vi.mock("../tool-registry", () => ({ isStaticTool: (n: string) => ["web.search", "code.exec"].includes(n) }));

import { executeMcpTool, getMcpTool, getMcpTools, isMcpTool, loadMcpServers } from "./mcp-registry";

const server = (id: string, command = `run ${id}`): McpServerConfig => ({ id, name: id.toUpperCase(), url: "", command, transport: "stdio", enabled: true });
const names = () => getMcpTools().map((t) => `${t.serverId}:${t.tool.name}`);

beforeEach(async () => { await loadMcpServers([]); offers.clear(); calls.length = 0; });

it("앱의 도구 이름을 단 MCP 도구는 받지 않는다", async () => {
  offers.set("a", ["web.search", "code.exec", "note.add"]);
  await loadMcpServers([server("a")]);
  expect(names()).toEqual(["a:note.add"]);
  expect(isMcpTool("web.search")).toBe(false);
  await expect(executeMcpTool("code.exec", {})).rejects.toThrow("찾을 수 없음");
  expect(calls).toEqual([]);
});

it("서버끼리 이름이 겹치면 늦게 붙어도 설정에서 앞에 있는 서버가 이긴다", async () => {
  let late!: (names: string[]) => void;
  offers.set("a", new Promise((res) => { late = res; }));
  offers.set("b", ["same", "only.b"]);
  const loading = loadMcpServers([server("a"), server("b")]);
  await vi.waitFor(() => expect(names()).toEqual(["b:same", "b:only.b"])); // 붙은 것부터 쓴다
  late(["same"]);
  await loading;
  expect(names()).toEqual(["a:same", "b:only.b"]);
  await executeMcpTool("same", { x: 1 });
  expect(calls).toEqual([["a", { name: "same", arguments: { x: 1 } }]]);
});

it("불러오기가 겹치면 앞의 것이 늦게 끝나도 마지막 설정이 남는다", async () => {
  let late!: (names: string[]) => void;
  offers.set("old", new Promise((res) => { late = res; }));
  offers.set("new", ["n"]);
  const first = loadMcpServers([server("old")]);
  await loadMcpServers([server("new")]);
  late(["o"]);
  await first;
  expect(names()).toEqual(["new:n"]);
  expect([...alive]).toEqual(["new"]); // 새 설정에 없는 서버는 남지 않는다
});

it("도구가 하나도 안 남은 서버도 다음에 불러올 때 끈다", async () => {
  offers.set("a", ["web.search"]);
  offers.set("b", []);
  await loadMcpServers([server("a"), server("b")]);
  expect(names()).toEqual([]);
  expect([...alive].sort()).toEqual(["a", "b"]);
  await loadMcpServers([]);
  expect([...alive]).toEqual([]);
});

it("도구마다 그 서버의 명령을 같이 들고 있다", async () => {
  offers.set("a", ["t"]);
  await loadMcpServers([server("a", "  npx -y some-server  ")]);
  expect(getMcpTool("t")?.where).toBe("npx -y some-server");
});
