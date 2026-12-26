/** 움직이는 물건은 네코나 사용자가 건드려야 움직인다(stir.js) */
export const LOOP: number;
export function tauAt(e: number, n: number): number | null;
export function stir(id: string, o?: { kick?: boolean; far?: boolean; now?: number }): void;
/** 이 물건의 움직임 시각. 가만히 있으면 null */
export function motionOf(id: string | null | undefined, now?: number): number | null;
export function onStir(f: (id: string, o: { kick: boolean; far: boolean }) => void): () => void;
export function stillAll(): void;
