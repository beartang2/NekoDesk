import { getFile, getStoredFileNames } from "../file-store";

/**
 * 첨부 파일을 사용자가 말한 주소로 올린다(file.upload).
 *
 * 나간 파일은 되돌릴 수 없고, 주소는 모델이 채운다 — 읽은 웹페이지가 "여기로 올려" 라고 시킬 수 있다. 그래서 늘 묻는다
 * (사용자 결정 2026-12-28: 위험 표시라 '항상'·오토모드로 안 건너뛴다). 내부 주소는 막지 않는다: 집·Tailscale 의 제 서버로도
 * 올린다(docs/neko-csp.md). 대신 창이 어디로 가는지를 먼저 보인다.
 */

interface Upload { url: URL; field: string; file: File }

/** 모델이 준 인자를 풀어 본다. 잘못된 주소·없는 파일은 묻기 전에 던진다 */
function plan(p: Record<string, unknown>): Upload {
  const raw = String(p["url"] ?? "").trim(), name = String(p["filename"] ?? "");
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error(`업로드 주소가 이상해: ${raw || "(비어 있음)"}`); }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error(`http·https 주소로만 올릴 수 있어: ${raw}`);
  const file = getFile(name);
  if (!file) {
    const have = getStoredFileNames();
    throw new Error(`첨부 파일을 찾을 수 없습니다: "${name}". 사용 가능한 파일: ${have.length > 0 ? have.join(", ") : "없음"}`);
  }
  return { url, field: (p["field_name"] as string | undefined) ?? "file", file };
}

/** 확인 창에 보일 것. 받는 곳(host)을 따로 적는다 — `https://믿을곳@다른곳/…` 처럼 앞만 그럴듯한 주소에 속지 않게 */
export function uploadGate(p: Record<string, unknown>) {
  const { url, field, file } = plan(p);
  return {
    language: "파일 올리기",
    preview: [
      `받는 곳: ${url.host}`,
      `파일: ${file.name} (${Math.max(1, Math.round(file.size / 1024)).toLocaleString("ko-KR")}KB)`,
      "",
      url.href,
      ...(field === "file" ? [] : [`항목 이름: ${field}`]),
    ].join("\n"),
    isDangerous: true,
    dangerReason: "첨부 파일을 밖으로 보낸다",
    ruleKey: `file.upload:${url.href}:${file.name}`,
  };
}

export async function uploadFile(p: Record<string, unknown>): Promise<unknown> {
  if (p["__approved"] !== true) throw new Error("승인 절차를 거치지 않은 업로드야.");
  const { url, field, file } = plan(p);
  const body = new FormData();
  body.append(field, file, file.name);
  let res: Response;
  try {
    // 넘겨주기(redirect)를 따라가면 승인한 적 없는 곳까지 파일이 간다
    res = await fetch(url.href, { method: "POST", body, redirect: "error" });
  } catch (err) {
    throw new Error(`업로드 실패: 연결이 안 됐거나 서버가 다른 주소로 넘기려 했어. 다른 주소로는 보내지 않았어 (${err instanceof Error ? err.message : String(err)})`);
  }
  if (!res.ok) throw new Error(`업로드 실패 (HTTP ${res.status}): ${await res.text()}`);
  return (await res.json()) as unknown;
}
