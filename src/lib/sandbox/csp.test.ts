import { describe, expect, it } from "vitest";
import conf from "../../../src-tauri/tauri.conf.json";
import { FRAME_CSP } from "./pyBox";

/**
 * 앱 웹뷰의 CSP(src-tauri/tauri.conf.json, docs/neko-csp.md). 빌드된 앱의 모든 창에 걸린다. 느슨해지면 조용히 구멍이 되고
 * 조이면 조용히 기능이 깨지니, 지켜야 할 선을 여기 적어 둔다
 */
const csp = conf.app.security.csp as Record<string, string>;
const list = (d: string) => (csp[d] ?? "").split(/\s+/).filter(Boolean);

describe("앱 CSP", () => {
  it("스크립트: 앱 자체 파일뿐 — 인라인·eval·data:·blob:·밖의 주소 없음(WASM 만 허락: 폰 파이썬)", () => {
    expect(list("script-src").sort()).toEqual(["'self'", "'wasm-unsafe-eval'"]);
    expect(list("default-src")).toEqual(["'self'"]);
    expect(list("object-src")).toEqual(["'none'"]);
    expect(list("base-uri")).toEqual(["'self'"]);
    expect(list("form-action")).toEqual(["'none'"]);
  });

  it("그림: 앱 자체·data:·blob: 만 — 밖의 그림은 불러오지 않는다", () => {
    expect(list("img-src").sort()).toEqual(["'self'", "blob:", "data:"]);
  });

  it("틀·워커: 밖의 페이지를 틀에 넣지 않고(네코가 만든 HTML 실험의 격리 보기 nekoexp: 만 — 틀이 바깥 주소로 옮겨 가지도 못한다, lib/expView), 워커는 blob: 만(폰 파이썬의 숨은 틀은 srcdoc 라 frame-src 에 안 걸린다)", () => {
    expect(list("frame-src")).toEqual(["nekoexp:"]);
    expect(list("worker-src")).toEqual(["blob:"]);
  });

  it("연결: Tauri IPC 와 사용자가 정한 서버(로컬 모델·MCP·업로드)·GitHub 릴리스. 웹소켓은 없다", () => {
    const c = list("connect-src");
    for (const need of ["'self'", "ipc:", "http://ipc.localhost", "data:", "https:", "http:"]) expect(c).toContain(need);
    expect(c.some((x) => /^wss?:/.test(x) || x === "*")).toBe(false);
  });

  it("스타일은 Tauri 가 nonce 를 붙이지 않게 둔다(붙으면 'unsafe-inline' 이 무시돼 런타임 스타일이 막힌다)", () => {
    expect(list("style-src").sort()).toEqual(["'self'", "'unsafe-inline'"]);
    expect(conf.app.security.dangerousDisableAssetCspModification).toEqual(["style-src"]);
  });

  it("폰 파이썬의 틀 CSP 는 앱 CSP 보다 좁다(둘 다 지켜야 한다): 앱 CSP 가 허락하는 것만 쓴다", () => {
    const frame = Object.fromEntries(FRAME_CSP.split(";").map((d) => { const [k, ...v] = d.trim().split(/\s+/); return [k, v]; }));
    for (const src of frame["script-src"]) expect(list("script-src")).toContain(src);
    for (const src of frame["worker-src"]) expect(list("worker-src")).toContain(src);
    expect(frame["connect-src"]).toEqual(["'none'"]);
  });
});
