/** 앞발 하나(px): at = [몸 자리에서 앞으로, 바닥에서 위로], w = 섞는 정도 0~1. face 가 있으면 얼굴의 그 점에 댄다(얼굴 가운데에서 [앞, 아래], S 단위) */
export interface ActPaw { at: readonly [number, number]; w: number; face: readonly [number, number] | null }
/** 활동 몸짓(stage.cat.acting) */
export interface Acting {
  /** 화면 쪽 앞발·먼 앞발 */ near: ActPaw | null; far: ActPaw | null;
  /** 고개를 제자리에서 옮긴 만큼 [앞, 위](px) */ head: readonly [number, number];
  /** 고개 숙임·몸 앞이 내려간 각(라디안) */ nod: number; tilt: number;
  /** 몸을 낮춘 만큼·앞으로 내민 만큼(px) */ drop: number; lean: number;
  /** 벽에 붙었다: up = 서 있을 때보다 몸이 오른 높이(px), k = 붙은 정도 0~1, feet = 다리마다(먼 뒤·먼 앞·가까운 뒤·가까운 앞) 엉덩이에서 위로 짚은 만큼(px) */ wall: { up: number; k: number; feet: readonly number[] } | null;
}
interface Leg { aim: { at: readonly [number, number]; w: number; face: readonly [number, number] | null } | null; hipW: readonly [number, number] }
interface Cat { x: number; face: number; mode: string; actP: Record<string, unknown> | null; act: { wallK?: number } | null; headAnc0: readonly [number, number]; legs: readonly Leg[] }
export function actingOf(c: Cat, S: number, floorY: number, standH: number): Acting | null;
