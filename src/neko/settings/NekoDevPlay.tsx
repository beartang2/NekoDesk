import { Fragment, useEffect, useState, type ReactNode } from "react";
import * as rig from "../engine/fly-rig";
import { ACT_LABEL, RIDE_LABEL } from "../actLabels";
import { SOLO_KEYS, soloBlock } from "../director/needs";
import { ONE_SHOT } from "../director/toolActivity";
import { useNekoApp } from "../director/stores";
import { CHOSEN_MS, CHOSEN_ONE_SHOT_MS } from "../nekoAct";
import { useNekoController } from "../nekoHost";
import { useNekoStore } from "../nekoStore";
import { devBuildSnowman, devMakeSnowman, devMeltSnowman, playWeather } from "../weather/snowman";
import { FAKE_WEATHER, useDevTools, type FakeMusic, type FakeWeather } from "../devTools";
import { readMusic } from "../ambient";
import { DEV_SNAP } from "../nekoPhotos";
import { nekoWeather, weatherNowSnapshot } from "../weather/weatherNow";
import { IS_PHONE } from "../../lib/platform";
import { getXmasDev, setXmasDev } from "../xmasClock";
import { getSeason, type SeasonDev } from "../xmasDay";
import type { NekoActivity } from "../engine/neko-engine";

/**
 * 개발자 칸(NekoDevSection)의 애니메이션 바로 보기(사용자 결정 2026-12-16): 혼자 놀기 놀이·날기(탈것 × 상황, 착지)·날씨와 소리 흉내.
 * 목록은 손으로 적지 않는다 — 놀이는 MIX 의 혼자 놀기(SOLO_KEYS), 탈것은 fly-rig RIDES, 착지는 fly-rig LANDS(아직 없으면 그 줄을 안 그린다).
 * 대상은 지금 네코가 있는 곳의 엔진(방·거실은 엔진, 마당은 화면 창 엔진의 대리 — neko-cmd).
 */

const WHY_LABEL: Record<string, string> = { down: "내려오기", up: "오르기", back: "돌아오기" };
const WEATHER_LABEL: Record<FakeWeather, string> = { snow: "눈", rain: "비", leaves: "낙엽", storm: "천둥" };
const LAND_LABEL: Record<string, string> = { soft: "사뿐히", roll: "데굴데굴", tada: "짠", bump: "엉덩방아", hero: "히어로" };
const WHYS = ["down", "up", "back"] as const;

const row = { display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center" } as const;

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details>
      <summary className="settings-section__desc" style={{ cursor: "pointer" }}>{title}</summary>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4 }}>{children}</div>
    </details>
  );
}

export function NekoDevPlay() {
  const ctrl = useNekoController();
  const yard = useNekoStore((s) => s.stage.placement === "screen");
  const fake = useDevTools((s) => s.fakeWeather);
  const fm = useDevTools((s) => s.fakeMusic);
  const [land, setLand] = useState("");
  const [xmas, setXmas] = useState<SeasonDev | null>(getXmasDev);
  const showXmas = (k: SeasonDev | null) => { setXmasDev(k); setXmas(k); };
  const xmasNow = getSeason().tree;
  const [denied, setDenied] = useState<{ ride: string; block: string } | null>(null);
  // 날기는 엔진이 답한다(마당은 다른 창이라 늦게 온다): 날면 설정을 닫아 네코가 보이게 하고, 못 하면 까닭을 그 자리에
  useEffect(() => ctrl?.on?.("devFlyResult", (r) => { if (r.block) setDenied({ ride: r.ride, block: r.block }); }), [ctrl]);
  if (!import.meta.env.DEV) return null;

  const c = ctrl as unknown as { decorCount?: number; towerOk?: boolean; furniture?: { kind: string; uses?: string[] }[] } | null;
  const furn = c?.furniture ?? [];
  const weather = playWeather(fake ? FAKE_WEATHER[fake] : nekoWeather(weatherNowSnapshot()));
  // 이어폰 연결·해제·노래 시작·끝을 기기 없이: 감독이 읽는 outside 를 흉내로 바꾼다 — 실제와 같은 길(감독 곁들임 → 엔진 헤드폰·까딱)을 탄다. 날씨처럼 "실제"로 되돌린다
  const music = (patch: Partial<FakeMusic>) => {
    const o = useNekoApp.getState().outside, next = { ...(useDevTools.getState().fakeMusic ?? { out: o.musicOut ?? "speaker", playing: !!o.music }), ...patch };
    useDevTools.setState({ fakeMusic: next });
    useNekoApp.getState().setOutside({ ...o, music: next.playing, musicOut: next.out });
  };
  const realMusic = () => { useDevTools.setState({ fakeMusic: null }); void readMusic().then((m) => useNekoApp.getState().setOutside({ ...useNekoApp.getState().outside, ...m })); };
  const play = (k: NekoActivity) => useNekoApp.getState().choose(k, ONE_SHOT.has(k) ? CHOSEN_ONE_SHOT_MS : CHOSEN_MS);
  const rides = rig.RIDES as Record<string, Partial<Record<string, boolean>> & { yard?: boolean }>;
  const lands = (rig as unknown as { LANDS?: readonly string[] }).LANDS;

  return (
    <>
      <Group title="놀이">
        <div style={row}>
          {SOLO_KEYS.map((k) => {
            const why = soloBlock(k, {
              hasGifts: !!c?.decorCount, towerOk: c?.towerOk === true, furniture: furn.map((f) => f.kind), lampWant: true,
              furnitureUses: furn.flatMap((f) => f.uses ?? []), weather,
            });
            return (
              <button key={k} type="button" className="settings-btn" disabled={!ctrl || !!why} title={why ?? k} onClick={() => { play(k); }}>
                {ACT_LABEL[k] ?? k}
              </button>
            );
          })}
        </div>
      </Group>

      {!IS_PHONE && (
        <Group title="날기">
          {lands && (
            <div style={row}>
              <span>착지</span>
              {["", ...lands].map((l) => (
                <button key={l} type="button" className="settings-btn" aria-pressed={land === l} onClick={() => setLand(l)}>
                  {l ? LAND_LABEL[l] ?? l : "고르는 대로"}
                </button>
              ))}
            </div>
          )}
          {Object.keys(rides).map((r) => (
            <Fragment key={r}>
            <div style={row}>
              <span>{RIDE_LABEL[r] ?? r}</span>
              {WHYS.filter((w) => rides[r][w]).map((w) => {
                // 마당은 대리라 devFlyBlock 을 모른다(undefined) — 그땐 엔진이 누를 때 거른다
                const block = rides[r].yard && !yard ? "마당에서만" : w === "up" && c?.towerOk !== true ? "오를 창 없음" : ctrl?.devFlyBlock?.(r, w) ?? null;
                return (
                  <button key={w} type="button" className="settings-btn" disabled={!ctrl || !!block} title={block ?? undefined} onClick={() => { setDenied(null); ctrl?.devFly(r, w, land || null); }}>
                    {WHY_LABEL[w]}
                  </button>
                );
              })}
            </div>
            {/* 까닭은 누른 줄 바로 밑에 — 목록 끝에 두면 스크롤 밖이라 아무것도 안 한 것처럼 보였다(사용자 2026-12-21) */}
            {denied?.ride === r && <div className="settings-section__desc" role="status">{`${RIDE_LABEL[r] ?? r}: ${denied.block}`}</div>}
            </Fragment>
          ))}
        </Group>
      )}

      {!IS_PHONE && (
        <Group title="놓인 뒤">
          <div style={row}>
            <span>잡았다 놓기</span>
            {([["light", "가볍게"], ["high", "높이"], ["often", "자주"]] as const).map(([k, label]) => (
              <button key={k} type="button" className="settings-btn" disabled={!ctrl} title="놓이면 머쓱한 그루밍(높이는 겁, 자주는 화)" onClick={() => { ctrl?.devDrop(k); }}>
                {label}
              </button>
            ))}
          </div>
        </Group>
      )}

      <Group title="흉내">
        <div style={row}>
          <span>날씨</span>
          {(Object.keys(FAKE_WEATHER) as FakeWeather[]).map((w) => (
            <button key={w} type="button" className="settings-btn" aria-pressed={fake === w} onClick={() => useDevTools.setState({ fakeWeather: w })}>
              {WEATHER_LABEL[w]}
            </button>
          ))}
          <button type="button" className="settings-btn" aria-pressed={!fake} onClick={() => useDevTools.setState({ fakeWeather: null })}>실제</button>
        </div>
        <div style={row}>
          <span>눈사람</span>
          <button type="button" className="settings-btn" disabled={!yard} title={yard ? undefined : "마당에서만"} onClick={() => { devMakeSnowman(); }}>만들기</button>
          <button type="button" className="settings-btn" disabled={!yard} title={yard ? undefined : "마당에서만"} onClick={() => { devBuildSnowman(); ctrl?.setWeather(playWeather(fake ? FAKE_WEATHER[fake] : nekoWeather(weatherNowSnapshot()))); play("snowman") }}>쌓기 연출</button>
          <button type="button" className="settings-btn" disabled={!yard} title={yard ? undefined : "마당에서만"} onClick={() => { devMeltSnowman(); }}>녹이기</button>
        </div>
        <div style={row}>
          <span>크리스마스</span>
          <button type="button" className="settings-btn" aria-pressed={xmas === "tree"} onClick={() => { showXmas("tree"); }}>모자·트리</button>
          <button type="button" className="settings-btn" aria-pressed={xmas === "box"} onClick={() => { showXmas("box"); }}>상자</button>
          <button type="button" className="settings-btn" aria-pressed={!xmas} onClick={() => showXmas(null)}>날짜대로</button>
          <button type="button" className="settings-btn" disabled={!xmas && !xmasNow} title={xmas || xmasNow ? "트리·상자·모자가 처음 생기는 연출을 다시" : "크리스마스 기간이 아니다 — 모자·트리나 상자를 먼저"} onClick={() => { void import("../xmasPlay").then((m) => m.replayArrival()) }}>생기는 연출</button>
        </div>
        <div style={row}>
          <span>음악</span>
          <button type="button" className="settings-btn" aria-pressed={fm?.out === "earbuds"} onClick={() => music({ out: "earbuds" })}>이어폰 연결</button>
          <button type="button" className="settings-btn" aria-pressed={fm?.out === "speaker"} onClick={() => music({ out: "speaker" })}>연결 해제</button>
          <button type="button" className="settings-btn" aria-pressed={fm?.playing === true} onClick={() => music({ playing: true })}>노래 시작</button>
          <button type="button" className="settings-btn" aria-pressed={fm?.playing === false} onClick={() => music({ playing: false })}>노래 끝</button>
          <button type="button" className="settings-btn" aria-pressed={!fm} onClick={realMusic}>실제 기기</button>
        </div>
        <div style={row}>
          <span>사진</span>
          <button type="button" className="settings-btn" disabled={!ctrl} onClick={() => ctrl?.snap(DEV_SNAP)}>{DEV_SNAP}</button>
        </div>
      </Group>
    </>
  );
}
