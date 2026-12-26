/** 복셀을 화면에 그리는 WebGL2. 라이브러리를 안 쓴다: 셰이더 하나로 블록·그림자·빛무리를 다 그린다 */
import { STRIDE, type MeshData } from "./voxel-mesh";

/** 열 우선 4×4 */
export type Mat4 = Float32Array;
export const ident = (): Mat4 => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
/** 그 틀의 점 → 세계 */
export const at3 = (m: Mat4, p: readonly number[]) => [0, 1, 2].map((a) => m[a] * p[0] + m[4 + a] * p[1] + m[8 + a] * p[2] + m[12 + a]) as [number, number, number];
export function mul(a: Mat4, b: Mat4): Mat4 { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; }
/** 옮기고 → 돌리고(y·x·z) → 키운다 */
export function place(x: number, y: number, z: number, ry = 0, rx = 0, rz = 0, s: number | readonly [number, number, number] = 1): Mat4 {
  const [a, b] = [Math.cos(ry), Math.sin(ry)], [c, d] = [Math.cos(rx), Math.sin(rx)], [e, f] = [Math.cos(rz), Math.sin(rz)], [sx, sy, sz] = typeof s === "number" ? [s, s, s] : s;
  return new Float32Array([(a * e + b * d * f) * sx, c * f * sx, (a * d * f - b * e) * sx, 0, (b * d * e - a * f) * sy, c * e * sy, (b * f + a * d * e) * sy, 0, b * c * sz, -d * sz, a * c * sz, 0, x, y, z, 1]);
}
/** at 을 축으로 돌린다 */
export const around = (at: readonly [number, number, number], m: Mat4): Mat4 => mul(mul(place(at[0], at[1], at[2]), m), place(-at[0], -at[1], -at[2]));

/** half 가 있으면 멀고 가까움이 없는 카메라(화면 반 높이), 없으면 fov 로 원근 */
export interface Camera { yaw: number; pitch: number; at: readonly [number, number, number]; dist: number; half?: number; fov?: number; aspect: number }
export function viewOf(c: Camera): { m: Mat4; /** 카메라를 마주 보는 판(빛무리) */ face: (x: number, y: number, z: number, r: number) => Mat4 } {
  const ex = c.at[0] + Math.sin(c.yaw) * Math.cos(c.pitch) * c.dist, ey = c.at[1] + Math.sin(c.pitch) * c.dist, ez = c.at[2] + Math.cos(c.yaw) * Math.cos(c.pitch) * c.dist;
  // place 의 회전은 직교라 뒤집은 것이 역변환이다
  const r = place(0, 0, 0, c.yaw, -c.pitch), back = new Float32Array([r[0], r[4], r[8], 0, r[1], r[5], r[9], 0, r[2], r[6], r[10], 0, 0, 0, 0, 1]), v = mul(back, place(-ex, -ey, -ez)), n = Math.max(1, c.dist * 0.2), f = c.dist * 2.2; // 깊이 눈금을 아낀다: 멀고 가까운 끝이 넓으면 붙은 면끼리 앞뒤가 뒤섞인다
  const p = new Float32Array(16);
  if (c.half) { p[0] = 1 / (c.half * c.aspect); p[5] = 1 / c.half; p[10] = -2 / (f - n); p[14] = -(f + n) / (f - n); p[15] = 1; }
  else { const t = 1 / Math.tan((c.fov ?? 0.44) / 2); p[0] = t / c.aspect; p[5] = t; p[10] = (f + n) / (n - f); p[11] = -1; p[14] = (2 * f * n) / (n - f); }
  return { m: mul(p, v), face: (x, y, z, s) => place(x, y, z, c.yaw, -c.pitch, 0, s) };
}

export interface GpuMesh { readonly data: MeshData; readonly tris: number }
export interface Draw { mesh: GpuMesh; m: Mat4; /** 바닥과 뒷벽에 그림자를 드리우나 */ cast?: boolean; /** 뒷벽 너머로 나간 데는 벽의 구멍(Tone.hole)으로만 보인다 */ behind?: boolean }
export interface VoxelView {
  upload(d: MeshData): GpuMesh;
  free(m: GpuMesh): void;
  /** 안 비치는 것 먼저, 비치는 것은 준 순서대로 */
  draw(cam: Mat4, list: readonly Draw[], tone?: Tone): void;
  resize(w: number, h: number, dpr?: number): void;
  destroy(): void;
}
/** 빛: 물건마다 다르게 두지 않고 장면에 하나 — 네코·가구·선물이 한 그림으로 보이게 하는 첫째 규칙 */
export interface Tone { /** 햇빛이 오는 쪽 */ sun?: readonly [number, number, number]; /** 그늘이 물드는 색(0~1) */ shade?: readonly [number, number, number]; /** 그늘 세기 */ deep?: number; /** 드리우는 그림자: 짙기와 방의 폭·깊이(그 밖으로는 안 샌다) */ cast?: { a: number; w: number; d: number }; /** 뒷벽의 고양이 문: 가운데 x, 반폭, 높이, 위 모서리의 둥글기와 카메라 쪽. 그림자가 이 구멍에는 안 앉는다 */ hole?: { x: number; half: number; high: number; round: number; eye: readonly [number, number, number] } }
/**
 * 한쪽으로 눕는 블록 그림자(사용자 2026-12-26). 그림자 지도 없이, 같은 도형을 바닥(y)과 뒷벽(z)에 납작하게 눌러 한 번 더 그린다. 눕는 쪽은 장면에 하나.
 * 벽 뒤·바닥 밑·방 밖으로 나간 몫은 셰이더가 버린다. 누르는 면보다 낮은(벽이면 뒤인) 데도 버린다 — 빛이 거꾸로 가 발과 물건 밑 앞쪽에 1px 도 안 되는
 * 점선이 생기고, 조금만 움직여도 깜빡였다(사용자 2026-12-26)
 */
export const CAST = { x: -0.85, z: -0.35, y: 0.72, wall: 0.5 };
const flatDown = (): Mat4 => new Float32Array([1, 0, 0, 0, CAST.x, 0, CAST.z, 0, 0, 0, 1, 0, -CAST.x * CAST.y, CAST.y, -CAST.z * CAST.y, 1]);
const flatBack = (): Mat4 => { const a = CAST.x / -CAST.z, b = -1 / -CAST.z; return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, a, b, 0, 0, -a * CAST.wall, -b * CAST.wall, CAST.wall, 1]); };
/** 그림자를 누르는 두 틀(바닥, 뒷벽)과, 그 면을 a·y + b·z = c 로 적은 것 — 이보다 작은 데는 그림자가 없다 */
export const castMaps = (): { m: Mat4; over: [number, number, number] }[] => [{ m: flatDown(), over: [1, 0, CAST.y] }, { m: flatBack(), over: [0, 1, CAST.wall] }];

/** 누르지 않는다 */
const AS_IS = ident();
const VS = `#version 300 es
in vec3 p;in vec3 n;in vec4 c;in float l;uniform mat4 cam,m,press;uniform vec3 over;out vec3 N;out vec4 C;out float L;out vec3 Q;out float T;
void main(){N=mat3(m)*n;C=c;L=l;vec4 q=m*vec4(p,1.);T=dot(q.yz,over.xy)-over.z;q=press*q;Q=q.xyz;gl_Position=cam*q;}`;
// 그늘은 검정이 아니라 보랏빛 갈색 쪽으로(2D 그림의 그늘과 같은 규칙, gift-shape INK)
const FS = `#version 300 es
precision highp float;in vec3 N;in vec4 C;in float L;in vec3 Q;in float T;uniform vec3 sun,shade;uniform float deep;uniform vec4 ink;uniform vec2 room;uniform sampler2D pic;uniform float on,behind;uniform vec4 hole;uniform vec3 eye;out vec4 o;
bool inHole(vec2 p){vec2 a=vec2(abs(p.x-hole.x)-hole.y,p.y-hole.z)+hole.w;return a.x<hole.w&&a.y<hole.w&&(min(a.x,a.y)<0.||dot(a,a)<hole.w*hole.w);}
void main(){if(behind>.5&&Q.z<0.&&!inHole(Q.xy-eye.xy*Q.z/eye.z))discard;if(ink.a>0.){if(T<0.||(Q.z<.6&&inHole(Q.xy))||(L>1.&&L<1.5)||Q.y<.7||Q.z<.4||Q.z>room.y||abs(Q.x)>room.x*.5)discard;o=vec4(ink.rgb*ink.a,ink.a);return;}vec3 c=C.rgb;if(on>.5){vec4 t=texture(pic,C.rg,-.6);if(t.a<.5)discard;c=t.rgb;}if(L<1.5){vec3 n=normalize(N);float d=clamp(dot(n,sun)*.5+.5,0.,1.);float k=clamp((1.-d)*deep+(1.-min(L,1.))*.9,0.,1.);c=mix(c,c*shade,k);c+=max(0.,n.y)*.035;}
o=vec4(c*C.a,C.a);}`;

/** 못 열면(WebGL2 없음) null — 부르는 쪽이 2D 로 돌아간다 */
export function createVoxelView(canvas: HTMLCanvasElement): VoxelView | null {
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, stencil: true, premultipliedAlpha: true, powerPreference: "low-power" });
  if (!gl) return null;
  type Kept = GpuMesh & { vao: WebGLVertexArrayObject | null; bufs: (WebGLBuffer | null)[]; tex: WebGLTexture | null };
  const kept = new Set<Kept>();
  let prog: WebGLProgram | null = null, U: Record<string, WebGLUniformLocation | null> = {};
  const setup = () => {
    prog = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]] as const) { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s); gl.deleteShader(s); }
    ["p", "n", "c", "l"].forEach((a, i) => gl.bindAttribLocation(prog!, i, a));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error("복셀 셰이더: " + gl.getProgramInfoLog(prog));
    U = Object.fromEntries(["cam", "m", "press", "over", "sun", "shade", "deep", "ink", "room", "on", "behind", "hole", "eye"].map((u) => [u, gl.getUniformLocation(prog!, u)]));
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  };
  const send = (k: Kept) => {
    k.vao = gl.createVertexArray(); gl.bindVertexArray(k.vao);
    k.bufs = [gl.createBuffer(), gl.createBuffer()];
    gl.bindBuffer(gl.ARRAY_BUFFER, k.bufs[0]); gl.bufferData(gl.ARRAY_BUFFER, k.data.v, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, k.bufs[1]); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, k.data.i, gl.STATIC_DRAW);
    let off = 0; [3, 3, 4, 1].forEach((n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, STRIDE * 4, off); off += n * 4; });
    gl.bindVertexArray(null); if (!k.data.pic) return;
    k.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, k.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, k.data.pic); gl.generateMipmap(gl.TEXTURE_2D); // 작게 보일 때 자글거리지 않게 줄인 그림도 만들어 둔다
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); for (const s of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, s, gl.CLAMP_TO_EDGE);
  };
  const drop = (k: Kept) => { gl.deleteVertexArray(k.vao); k.bufs.forEach((b) => gl.deleteBuffer(b)); gl.deleteTexture(k.tex); };
  setup();
  // 폰은 앱이 뒤로 가면 GPU 를 뺏길 수 있다: 돌려받으면 다시 올린다
  const lost = (e: Event) => e.preventDefault(), back = () => { setup(); kept.forEach(send); };
  canvas.addEventListener("webglcontextlost", lost); canvas.addEventListener("webglcontextrestored", back);
  return {
    upload(data) { const k: Kept = { data, tris: data.i.length / 3, vao: null, bufs: [], tex: null }; kept.add(k); send(k); return k; },
    free(m) { const k = m as Kept; if (kept.delete(k)) drop(k); },
    draw(cam, list, tone = {}) {
      if (gl.isContextLost()) return;
      gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      gl.useProgram(prog); gl.uniformMatrix4fv(U["cam"], false, cam); gl.uniformMatrix4fv(U["press"], false, AS_IS);
      const s = tone.sun ?? [0.45, 0.75, 0.5], l = Math.hypot(s[0], s[1], s[2]) || 1, sh = tone.shade ?? [0.68, 0.58, 0.7];
      gl.uniform3f(U["sun"], s[0] / l, s[1] / l, s[2] / l); gl.uniform3f(U["shade"], sh[0], sh[1], sh[2]); gl.uniform1f(U["deep"], tone.deep ?? 0.78); gl.uniform4f(U["ink"], 0, 0, 0, 0);
      const h = tone.hole; gl.uniform4f(U["hole"], h?.x ?? 0, h?.half ?? 0, h?.high ?? 0, h?.round ?? 0); gl.uniform3f(U["eye"], ...(h?.eye ?? [0, 0, 1] as const));
      const put = (d: Draw) => { const k = d.mesh as Kept; gl.uniform1f(U["behind"], d.behind ? 1 : 0); gl.uniform1f(U["on"], k.tex ? 1 : 0); if (k.tex) gl.bindTexture(gl.TEXTURE_2D, k.tex); gl.uniformMatrix4fv(U["m"], false, d.m); gl.bindVertexArray(k.vao); gl.drawElements(gl.TRIANGLES, k.data.i.length, gl.UNSIGNED_INT, 0); };
      gl.disable(gl.BLEND); for (const d of list) if (!d.mesh.data.sheer) put(d);
      gl.enable(gl.BLEND); gl.depthMask(false);
      const casts = tone.cast ? list.filter((d) => d.cast) : [];
      if (casts.length) {
        // 겹친 그림자가 두 번 어두워지지 않게 한 점은 한 번만 칠한다. 앞뒤 면을 다 누른다 — 면 아래를 잘라 낸 덩이는 한쪽 면만으로는 구멍이 난다
        gl.uniform4f(U["ink"], 0.23, 0.15, 0.27, tone.cast!.a); gl.uniform2f(U["room"], tone.cast!.w, tone.cast!.d); gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.EQUAL, 0, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR); gl.disable(gl.CULL_FACE);
        for (const f of castMaps()) { gl.uniformMatrix4fv(U["press"], false, f.m); gl.uniform3f(U["over"], ...f.over); casts.forEach(put); }
        gl.disable(gl.STENCIL_TEST); gl.enable(gl.CULL_FACE); gl.uniform4f(U["ink"], 0, 0, 0, 0); gl.uniformMatrix4fv(U["press"], false, AS_IS);
      }
      for (const d of list) if (d.mesh.data.sheer) put(d);
      gl.depthMask(true); gl.bindVertexArray(null);
    },
    resize(w, h, dpr = 1) { const W = Math.max(1, Math.round(w * dpr)), H = Math.max(1, Math.round(h * dpr)); if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; } },
    destroy() { canvas.removeEventListener("webglcontextlost", lost); canvas.removeEventListener("webglcontextrestored", back); kept.forEach(drop); kept.clear(); gl.deleteProgram(prog); },
  };
}
