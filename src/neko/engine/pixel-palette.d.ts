/** 팔레트 스냅(pixel-palette.js): 많이 쓰인 색 몇 개로 섞인 중간색을 모은다 */
export function labOf(r: number, g: number, b: number, out: number[]): void;
export function createPalette(k?: number): { observe(d: Uint8ClampedArray, mask: Uint8Array, w: number, h: number): void; snap(d: Uint8ClampedArray, mask: Uint8Array, w: number, h: number): void; colors(): number[][] };
export function rgbOfLab(L: number, a: number, b: number, out: number[]): void;
export function createRamp(k?: number): { setBases(list: number[][] | null): void; snap(d: Uint8ClampedArray, mask: Uint8Array, w: number, h: number, own?: boolean): void; steps(): number[][] };
