// 기기 동기화(SettingsModal 에서 옮김)
import React, { useState, useEffect, useCallback } from "react";
import { QrScan } from "../QrScan";
import { IS_PHONE } from "../../lib/platform";
import { invoke } from "@tauri-apps/api/core";
import { secretsApi, syncApi, type SyncDevice, type SyncStatus } from "../../api/tauri";
import { AlertDialog } from "radix-ui";
import { useNekoStore } from "../../neko/nekoStore";
import { Collapse, Segmented } from "../ui";
import { useLeaving } from "../Fold";

/** 동기화 시각: 오늘이면 "오전 9:33", 아니면 "11월 18일 오전 9:33", 다른 해면 연도까지. 초는 안 보인다 */
function syncTime(ms: number): string {
  const d = new Date(ms), now = new Date();
  const time: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString("ko-KR", time);
  return d.toLocaleString("ko-KR", { ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}), month: "long", day: "numeric", ...time });
}

/** Rust 가 한글 문구를 주면 그대로, 아니면(연결 실패 등 영어 오류) 사람이 읽을 말로 */
const syncError = (e: unknown): string => {
  const msg = String(e);
  return /[가-힣]/.test(msg) ? msg.replace(/^Error:\s*/, "") : "서버에 연결하지 못했습니다. 서버 주소와 인터넷 연결을 확인하십시오.";
};

/** 되돌릴 수 없는 일 확인(기기 끊기·암호 키 재설정). 처음 포커스는 취소, Esc 도 취소 */
interface SyncAsk { title: string; desc: string; ok: string; run: () => Promise<void> }

/** 기기 연결 코드가 사는 시간(서버 PAIR_MS) */
const PAIR_MS = 10 * 60_000;

/**
 * 발바닥 타이머: 남은 시간 → 조각 다섯(발가락 넷을 차례로, 마지막에 발바닥)의 불투명도. 2분마다 한 조각이 서서히 사라진다.
 * QR 그림(sync_pair_qr)의 `--paw0`~`--paw4` 에 넣는다
 */
export function pawFade(left: number): number[] {
  const gone = (5 * (PAIR_MS - Math.min(Math.max(left, 0), PAIR_MS))) / PAIR_MS; // 사라진 조각 수(0~5)
  return [0, 1, 2, 3, 4].map((k) => Math.min(Math.max(k + 1 - gone, 0), 1));
}

/**
 * 설정 › 연동 › 동기화(docs/neko-sync.md). 기본은 꺼져 있고, 켜기 전엔 아무것도 밖으로 안 나간다.
 * 첫 맥: 서버 주소 + 배포 때 정한 SETUP_TOKEN 으로 등록. 다음 기기: 다른 기기가 만든 기기 연결 코드를 붙여넣는다.
 */
export function SyncSection() {
  const [st, setSt] = useState<SyncStatus | null>(null);
  const [url, setUrl] = useState("");
  const [setup, setSetup] = useState("");
  const [pasted, setPasted] = useState("");
  const [pairing, setPairing] = useState("");
  // 코드가 죽는 때: 만들기를 누른 때부터 PAIR_MS — 서버가 코드를 만든 때보다 조금 이르니 죽은 코드를 산 것으로 안 보인다(맥 시계가
  // 서버와 달라도). 지나면 코드 칸과 QR 을 지우고 만들기 버튼이 '다시 만들기'가 된다
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!pairing) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [pairing]);
  useEffect(() => { if (pairing && now >= until) setPairing(""); }, [pairing, now, until]);
  const makePairing = () => run(async () => {
    const start = Date.now();
    const code = await syncApi.pairMake(hasClaude && withClaude);
    setNow(Date.now());
    setUntil(start + PAIR_MS);
    setPairing(code);
  });
  // 폰: 붙여넣기 버튼. 시스템 클립보드를 직접 읽고(웹뷰의 붙여넣기가 안 되는 일이 있다), 안 되면 웹 쪽으로 한 번 더
  async function pasteCode() {
    setErr("");
    const text = (await invoke<string | null>("paste_text").catch(() => null)) ?? (await navigator.clipboard.readText().catch(() => null));
    if (text === null) setErr("붙여넣지 못했습니다. 붙여넣기 허용 여부를 확인하십시오.");
    else if (!text.trim().startsWith("nekosync1:")) setErr("복사한 기기 연결 코드가 없습니다. 맥에서 코드를 복사한 뒤 다시 누르십시오.");
    else setPasted(text.trim());
  }
  // 폰: 앱 안에서 QR 찍기
  const [scanning, setScanning] = useState(false);
  const [scanShown, scanOut] = useLeaving(scanning, 200); // 닫혀도 옅어지는 동안 그린다
  // 맥: 코드를 QR 로도 보인다(폰에서는 긴 코드를 못 친다). 숨기면 같이 사라진다
  const [qr, setQr] = useState("");
  const ear = useNekoStore((s) => s.appearance.ear); // QR 얼굴이 네코 귀를 따른다
  useEffect(() => {
    setQr("");
    if (pairing && !IS_PHONE) void syncApi.pairQr(pairing, ear).then(setQr).catch(() => {});
  }, [pairing, ear]);
  // 기기 연결 코드에 Claude API 키도 싣는다(아이폰은 긴 키를 치기 어렵다). 키가 있을 때만 고를 수 있다
  const [hasClaude, setHasClaude] = useState(false);
  const [withClaude, setWithClaude] = useState(true);
  useEffect(() => { secretsApi.has("anthropic_api_key").then(setHasClaude).catch(() => {}); }, []);
  const [devices, setDevices] = useState<{ devices: SyncDevice[]; me: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [ask, setAsk] = useState<SyncAsk | null>(null);
  const [matched, setMatched] = useState("");
  // 동기화 = 서버와 견주고 바로 주고받기(sync_reconcile 이 주고받기까지 한다 — 예전 '지금 동기화'·'다시 맞추기' 두 버튼을 하나로)
  const syncNow = () => run(async () => {
    const r = await syncApi.reconcile();
    const n = r.fetched + r.pushed + r.deleted;
    // 옛 서버는 전부 다시 올리는 무거운 길을 주 1회만(그 사이엔 올림 0 — 보통 주고받기만, 우체부)
    setMatched(r.heavy ? (r.pushed ? "옛 서버라 전부 다시 맞추는 중입니다." : "옛 서버라 가볍게 맞췄습니다.") : n ? `받음 ${r.fetched} · 올림 ${r.pushed} · 지움 ${r.deleted}` : "이미 맞습니다.");
  });
  const refresh = useCallback(() => { syncApi.status().then(setSt).catch(() => {}); }, []);
  useEffect(() => {
    refresh();
    const t = window.setInterval(refresh, 5000);
    return () => window.clearInterval(t);
  }, [refresh]);

  const loadDevices = () => run(async () => setDevices(await syncApi.devices()));
  const revoke = (d: SyncDevice) => setAsk({
    title: `'${d.name}' 기기 연결을 끊으시겠습니까?`,
    desc: "그 기기는 더 이상 동기화할 수 없습니다. 잃어버린 기기라면 암호 키도 재설정하십시오.",
    ok: "끊기",
    run: async () => { await syncApi.revoke(d.id); setDevices(await syncApi.devices()); },
  });
  const rekey = () => setAsk({
    title: "암호 키를 재설정하시겠습니까?",
    desc: "다른 기기의 연결이 모두 끊기고, 서버 기록을 비운 뒤 이 맥의 내용을 새 암호 키로 다시 올립니다. 다른 기기는 새 기기 연결 코드로 다시 연결해야 합니다.",
    ok: "재설정",
    run: async () => { await syncApi.rekey(); setPairing(""); setDevices(await syncApi.devices()); },
  });

  async function run(job: () => Promise<unknown>) {
    setBusy(true);
    setErr("");
    try { await job(); } catch (e) { setErr(syncError(e)); } finally { setBusy(false); refresh(); }
  }

  return (
    <section className="settings-section">
      <h3 className="settings-section__title">동기화</h3>
      <p className="settings-section__desc">
        다른 기기와 대화, 기억, 할 일, 선물, 이름을 동기화합니다. 내용은 이 기기에서 암호화한 뒤 올리므로 서버는 읽을 수 없습니다.
        켜기 전에는 아무것도 보내지 않습니다.
      </p>
      {st?.registered ? (
        <>
          <Segmented
            value={st.enabled ? "on" : "off"}
            onChange={(v) => void run(() => syncApi.enable(v === "on"))}
            options={[{ value: "on", label: "켬" }, { value: "off", label: "끔" }]}
          />
          <p className="settings-section__desc">
            {st.url} · 마지막 동기화: {st.last_sync ? syncTime(st.last_sync) : "아직 없음"}
            {st.last_error ? ` · 동기화 실패: ${syncError(st.last_error)}` : ""}
          </p>
          <div className="settings-row">
            <button className="settings-btn settings-btn--ghost" disabled={busy || !st.enabled} onClick={() => void syncNow()}>동기화</button>
            <button className="settings-btn settings-btn--ghost" disabled={busy} onClick={() => void makePairing()}>
              {until && !pairing ? "다시 만들기" : "연결 코드 만들기"}
            </button>
            <button className="settings-btn settings-btn--ghost" disabled={busy} onClick={() => void loadDevices()}>연결된 기기</button>
          </div>
          <Collapse open={!!matched}><p className="settings-section__desc">{matched}</p></Collapse>
          {hasClaude && (
            <label className="settings-section__desc">
              <input type="checkbox" checked={withClaude} onChange={(e) => setWithClaude(e.target.checked)} />
              {" "}기기 연결 코드에 Claude API 키도 넣기(아이폰에서 키를 따로 넣지 않아도 됩니다)
            </label>
          )}
          {/* 연결 코드·QR·기기 목록·알림 글은 높이째 열리고 닫힌다(다른 설정 오류처럼) */}
          <Collapse open={!!pairing}>
              <p className="settings-section__desc">
                다른 기기의 메뉴 › 시스템 › 연동의 동기화에 붙여넣습니다. 10분 동안 한 번만 쓸 수 있습니다. 암호 키가 들어 있으므로 다른 사람에게 보내지 마십시오.
              </p>
              <div className="settings-row">
                <input className="settings-input" readOnly value={pairing} onFocus={(e) => e.currentTarget.select()} />
                <button className="settings-btn settings-btn--ghost" onClick={() => { void (IS_PHONE ? navigator.clipboard.writeText(pairing) : invoke("sync_pair_copy", { pairing })).catch(() => {}); }}>복사</button>
                <button className="settings-btn settings-btn--ghost" onClick={() => setPairing("")}>숨기기</button>
              </div>
              {qr && (
                <>
                  {/* 그림은 sync_pair_qr 이 칸 자리 숫자로만 그린 SVG(코드 글자는 안 든다). 발바닥 조각을 흐리려고 img 가 아니라 바로 넣는다 */}
                  <div
                    className="sync-qr"
                    role="img"
                    aria-label="기기 연결 QR"
                    style={Object.fromEntries(pawFade(until - now).map((o, i) => [`--paw${i}`, o])) as React.CSSProperties}
                    dangerouslySetInnerHTML={{ __html: qr }}
                  />
                  <p className="settings-section__desc">아이폰 카메라로 이 QR 을 찍으면 NekoDesk 가 열립니다.</p>
                </>
              )}
          </Collapse>
          <Collapse open={!!devices}>
            {devices && (
            <ul className="settings-section__desc sync-devices">
              {devices.devices.map((d) => (
                <li key={d.id}>
                  <span>
                    {d.name}{d.id === devices.me ? " (이 기기)" : ""}
                    {" · "}{d.revoked ? "연결 끊김" : d.last_seen ? `마지막 접속 ${syncTime(d.last_seen)}` : "아직 접속 안 함"}
                  </span>
                  {d.id !== devices.me && !d.revoked && (
                    <button className="settings-btn settings-btn--ghost" disabled={busy} onClick={() => revoke(d)}>끊기</button>
                  )}
                </li>
              ))}
            </ul>
            )}
          </Collapse>
          {/* 위험 동작: 다른 버튼과 떨어뜨려 맨 아래에 */}
          <p className="settings-section__desc sync-danger">
            기기를 잃어버렸다면 암호 키를 재설정하십시오. 다른 기기의 연결이 모두 끊깁니다.
          </p>
          <div className="settings-row">
            <button className="settings-btn settings-btn--stop" disabled={busy} onClick={rekey}>암호 키 재설정</button>
          </div>
        </>
      ) : (
        <>
          {!IS_PHONE && (
            <>
              <p className="settings-section__desc">처음 쓰는 맥이라면 서버 주소와 서버 배포 때 정한 설정 토큰(SETUP_TOKEN)을 입력하십시오.</p>
              <div className="settings-row">
                <input className="settings-input" value={url} placeholder="https://sync.example.com" onChange={(e) => setUrl(e.target.value)} />
                <input className="settings-input" type="password" value={setup} placeholder="SETUP_TOKEN" onChange={(e) => setSetup(e.target.value)} />
                <button className="settings-btn settings-btn--ghost" disabled={busy || !url || !setup} onClick={() => void run(() => syncApi.setup(url, setup).then(() => setSetup("")))}>
                  등록하고 켜기
                </button>
              </div>
            </>
          )}
          <p className="settings-section__desc">
            {IS_PHONE
              ? "맥의 메뉴 › 시스템 › 연동의 동기화에서 '기기 연결 코드 만들기'를 누르고, 나온 QR 을 찍으십시오. QR 을 찍을 수 없으면 코드를 복사해 아래에 붙여넣으십시오."
              : "다른 기기에서 이미 쓰고 있다면 그 기기에서 만든 기기 연결 코드를 붙여넣으십시오."}
          </p>
          {IS_PHONE && (
            <div className="settings-row">
              <button className="settings-btn" disabled={busy} onClick={() => setScanning(true)}>QR 찍기</button>
            </div>
          )}
          {scanShown && <QrScan onClose={() => setScanning(false)} leaving={scanOut} />}
          <div className="settings-row">
            <input className="settings-input" type="password" value={pasted} placeholder="nekosync1:…" onChange={(e) => setPasted(e.target.value)} />
            {/* 폰: 긴 코드를 손으로 칠 수는 없다. 길게 눌러 붙여넣기를 못 찾아도 한 번에 붙게(iOS 가 붙여넣기 허용을 묻는다) */}
            {IS_PHONE && (
              <button className="settings-btn settings-btn--ghost" disabled={busy}
                onClick={() => void pasteCode()}>
                붙여넣기
              </button>
            )}
            <button className="settings-btn settings-btn--ghost" disabled={busy || !pasted} onClick={() => void run(() => syncApi.pairJoin(pasted).then(() => setPasted("")))}>
              연결하기
            </button>
          </div>
        </>
      )}
      <Collapse open={!!err}><p className="settings-section__desc settings-section__desc--error">{err}</p></Collapse>
      <AlertDialog.Root open={!!ask} onOpenChange={(open) => { if (!open) setAsk(null); }}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="update-overlay">
            <AlertDialog.Content className="update-dialog">
              <AlertDialog.Title className="update-dialog__title">{ask?.title}</AlertDialog.Title>
              <AlertDialog.Description className="update-dialog__sub">{ask?.desc}</AlertDialog.Description>
              <div className="update-dialog__actions">
                <AlertDialog.Cancel className="update-dialog__btn">취소</AlertDialog.Cancel>
                <AlertDialog.Action className="update-dialog__btn update-dialog__btn--danger" onClick={() => { if (ask) void run(ask.run); }}>
                  {ask?.ok}
                </AlertDialog.Action>
              </div>
            </AlertDialog.Content>
          </AlertDialog.Overlay>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </section>
  );
}
