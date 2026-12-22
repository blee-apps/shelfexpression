// The Share Studio book in true 3D: a box with the cover, back, spine and the
// three page edges, drawn with WebGL on a small canvas of its own and copied
// onto the slide. Turns on two axes (left and right, and tipped toward or
// away from you), in perspective, with every face lit from above the front.
// Returns false when WebGL 2 isn't available, so the caller can fall back to
// the flat strip drawing.

import { LAMINATE_GLSL, STUDIO_LAMP } from '../laminate';
import type { FaceWear } from '../wear';

export type GLFace = { tex: TexImageSource & { width: number; height: number } | HTMLImageElement; key: object };

const VS = `#version 300 es
in vec3 aPos; in vec2 aUv; in vec3 aN;
uniform mat3 uR; uniform float uD; uniform vec2 uC; uniform vec4 uView;
out vec2 vUv; out float vShade; out vec3 vPos; out vec3 vN;
void main() {
  vec3 p = uR * aPos;
  float w = (uD - p.z) / uD;
  vec2 c = vec2((uC.x - uView.x) / uView.z * 2.0 - 1.0, 1.0 - (uC.y - uView.y) / uView.w * 2.0);
  gl_Position = vec4(c * w + vec2(p.x * 2.0 / uView.z, -p.y * 2.0 / uView.w), -p.z / uD * 0.5 * w, w);
  vec3 n = normalize(uR * aN);
  // Light from in front and a little above (y points down).
  vec3 L = normalize(vec3(0.0, -0.6, 1.0));
  float k = clamp(dot(n, L) / L.z, 0.0, 1.0);
  vShade = 0.45 + 0.55 * k;
  vUv = aUv;
  // For the sheen: where this point is, about the view's center.
  vPos = vec3(uC.x - (uView.x + uView.z * 0.5) + p.x, uC.y - (uView.y + uView.w * 0.5) + p.y, p.z);
  vN = n;
}`;
const FS = `#version 300 es
precision highp float;
in vec2 vUv; in float vShade; in vec3 vPos; in vec3 vN;
uniform sampler2D uTex;
uniform float uD; uniform float uSheen; uniform vec3 uLight;
uniform float uDim;
uniform sampler2D uScuffs; uniform vec2 uScuffed;
out vec4 o;
${LAMINATE_GLSL}
void main() {
  vec4 t = texture(uTex, vUv); if (t.a < 0.004) discard;
  vec3 N = normalize(vN), L = normalize(uLight - vPos);
  vec3 c = t.rgb * vShade;
  // Sheen (0 on page edges): laminated gloss (laminate.ts) from a light at
  // uLight, seen from the camera, so it slides as a face turns. Wear
  // sits on top and doesn't shine, so what the overlay (already in the
  // picture) added is set aside and put back over the gloss. uScuffed: how
  // strong the wear is, and 1 if it runs the other way (the back).
  if (uSheen > 0.0) {
    vec3 V = normalize(vec3(0.0, 0.0, uD) - vPos);
    vec4 scuff = uScuffed.x > 0.0 ? texture(uScuffs, vec2(mix(vUv.x, 1.0 - vUv.x, uScuffed.y), vUv.y)) : vec4(0.0);
    float dim = uDim > 0.0 ? uDim * unlit(N, L, V) : 0.0;
    float a = scuff.a * uScuffed.x;
    vec3 wear = min(scuff.rgb * a * vShade, c), cover = c - wear;
    float gloss = laminate(N, L, V) * uSheen;
    c = min(cover * (1.0 - dim) + gloss * (1.0 - a), max(vec3(1.0 - a), cover)) + wear;
  }
  o = vec4(min(c, vec3(1.0)), t.a);
}`;

export type State = {
  canvas: HTMLCanvasElement; gl: WebGL2RenderingContext; prog: WebGLProgram; buf: WebGLBuffer;
  loc: { R: WebGLUniformLocation; D: WebGLUniformLocation; C: WebGLUniformLocation; View: WebGLUniformLocation; Sheen: WebGLUniformLocation; Light: WebGLUniformLocation; Dim: WebGLUniformLocation; Scuffed: WebGLUniformLocation };
  tex: Map<object, { t: WebGLTexture; bytes: number }>; texBytes: number; aniso: number; ext: EXT_texture_filter_anisotropic | null;
};
let st: State | null | undefined;

export function init(): State | null {
  if (st !== undefined) return st;
  st = null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 2; canvas.height = 2;
    const gl = canvas.getContext('webgl2', { antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: true, alpha: true });
    if (!gl) return null;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.bindAttribLocation(prog, 0, 'aPos'); gl.bindAttribLocation(prog, 1, 'aUv'); gl.bindAttribLocation(prog, 2, 'aN');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'link');
    // The face's picture is texture 0, its wear overlay texture 1.
    gl.useProgram(prog);
    gl.uniform1i(gl.getUniformLocation(prog, 'uTex'), 0); gl.uniform1i(gl.getUniformLocation(prog, 'uScuffs'), 1);
    const buf = gl.createBuffer()!;
    const ext = gl.getExtension('EXT_texture_filter_anisotropic');
    const u = (n: string) => gl.getUniformLocation(prog, n)!;
    st = {
      canvas, gl, prog, buf, tex: new Map(), texBytes: 0, ext,
      aniso: ext ? Math.min(8, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) : 0,
      loc: { R: u('uR'), D: u('uD'), C: u('uC'), View: u('uView'), Sheen: u('uSheen'), Light: u('uLight'), Dim: u('uDim'), Scuffed: u('uScuffed') },
    };
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); st = undefined; });
  } catch { st = null; }
  return st;
}

export const glAvailable = () => !!init();

// Textures on the graphics card are kept for the faces drawn most recently,
// up to about 64 MB (iPhones close a page that holds much more), and freed
// oldest first.
const TEX_BUDGET = 64 * 1024 * 1024, MAX_TEX = 1280;
function texFor(s: State, src: TexImageSource & { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number }, key: object, maxTex = MAX_TEX, sharp = true) {
  const hit = s.tex.get(key);
  if (hit) { s.tex.delete(key); s.tex.set(key, hit); return hit.t; }
  const { gl } = s;
  let w = (src as HTMLImageElement).naturalWidth || src.width || 1, h = (src as HTMLImageElement).naturalHeight || src.height || 1;
  // Big pictures (a full-size cover, the back drawn at twice size) are
  // shrunk to at most MAX_TEX on their long side first: a book on a slide is
  // about 1,000 pixels tall, and on an iPhone every extra megabyte of
  // graphics memory slows the drawing down.
  let up: TexImageSource = src, tmp: HTMLCanvasElement | null = null;
  if (Math.max(w, h) > maxTex) {
    const k = maxTex / Math.max(w, h);
    tmp = document.createElement('canvas');
    tmp.width = Math.max(1, Math.round(w * k)); tmp.height = Math.max(1, Math.round(h * k));
    const x = tmp.getContext('2d')!; x.imageSmoothingQuality = 'high';
    x.drawImage(src as CanvasImageSource, 0, 0, tmp.width, tmp.height);
    up = tmp; w = tmp.width; h = tmp.height;
  }
  const bytes = Math.round(w * h * 4 * 1.34);
  for (const [k, v] of s.tex) {
    if (s.texBytes + bytes <= TEX_BUDGET) break;
    gl.deleteTexture(v.t); s.texBytes -= v.bytes; s.tex.delete(k);
  }
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, up);
  if (tmp) tmp.width = tmp.height = 0;
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (sharp && s.ext && s.aniso) gl.texParameterf(gl.TEXTURE_2D, s.ext.TEXTURE_MAX_ANISOTROPY_EXT, s.aniso);
  s.tex.set(key, { t, bytes }); s.texBytes += bytes;
  return t;
}

// Frees a face's texture straight away (its canvas is being let go).
export function forgetTexture(key: object) {
  const s = st;
  if (!s) return;
  // Its smaller copy for stacks too.
  const small = smallKeys.get(key);
  for (const k of small ? [key, small] : [key]) {
    const v = s.tex.get(k);
    if (v) { s.gl.deleteTexture(v.t); s.texBytes -= v.bytes; s.tex.delete(k); }
  }
}

// Rotation: turned `turn` degrees about the book's own vertical center line
// (positive turns the spine away, as in the strip drawing), then tipped `tilt`
// degrees about the horizontal (positive brings the top toward you). With the
// tilt applied last, a book that spins keeps its tilt, like a tilted turntable.
export function bookMatrix(turn: number, tilt: number) {
  const a = (-turn * Math.PI) / 180, b = (-tilt * Math.PI) / 180;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  // Ry(a): x' = x ca + z sa; z' = -x sa + z ca.  Rx(b): y' = y cb - z sb; z' = y sb + z cb.
  // M = Rx(b) * Ry(a), rows:
  return [
    [ca, 0, sa],
    [sb * sa, cb, -sb * ca],
    [-cb * sa, sb, cb * ca],
  ];
}

// The outline around a set of points (Andrew's monotone chain).
function hull(p: [number, number][]) {
  const a = [...p].sort((u, v) => u[0] - v[0] || u[1] - v[1]);
  const cross = (o: number[], u: number[], v: number[]) => (u[0] - o[0]) * (v[1] - o[1]) - (u[1] - o[1]) * (v[0] - o[0]);
  const lo: [number, number][] = [], up: [number, number][] = [];
  for (const q of a) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of a.reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

// Where the eight corners land on the slide, for the shadow and the copy.
export function bookBounds(cx: number, cy: number, w: number, h: number, d: number, turn: number, tilt: number, D: number) {
  const m = bookMatrix(turn, tilt);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const pts: [number, number][] = [];
  for (const x of [-w / 2, w / 2]) for (const y of [-h / 2, h / 2]) for (const z of [-d / 2, d / 2]) {
    const px = m[0][0] * x + m[0][1] * y + m[0][2] * z;
    const py = m[1][0] * x + m[1][1] * y + m[1][2] * z;
    const pz = m[2][0] * x + m[2][1] * y + m[2][2] * z;
    const s = D / (D - pz);
    x0 = Math.min(x0, cx + px * s); x1 = Math.max(x1, cx + px * s);
    y0 = Math.min(y0, cy + py * s); y1 = Math.max(y1, cy + py * s);
    pts.push([cx + px * s, cy + py * s]);
  }
  return { x0, x1, y0, y1, outline: hull(pts) };
}

// The paper of the page block, seen past a worn corner.
let paperC: HTMLCanvasElement | null = null;
export function paper() {
  if (!paperC) {
    paperC = document.createElement('canvas'); paperC.width = paperC.height = 4;
    const x = paperC.getContext('2d')!; x.fillStyle = '#ebe3d0'; x.fillRect(0, 0, 4, 4);
  }
  return paperC;
}

export type GLBookFaces = {
  front: TexImageSource; back: TexImageSource; spine: TexImageSource; fore: TexImageSource; top: TexImageSource; bottom: TexImageSource;
  wear?: FaceWear | null; // a worn book's, to break up its gloss
};

// Readies a face to be drawn: its picture, and its gloss, k strong (covers and
// spine only, never page edges). max: the size its pictures are kept at, for
// books that are small on the slide.
function dress(s: State, f: GLBookFaces, tex: TexImageSource, k: number, max?: number) {
  const { gl } = s;
  const cover = tex === f.front || tex === f.back, glossy = k > 0 && (cover || tex === f.spine);
  const scuffs = glossy ? (cover ? f.wear?.overlay : f.wear?.spine) : null;
  const main = max ? texFor(s, tex, smallKey(tex as object), max) : texFor(s, tex, tex as object);
  // Where the shine breaks is soft enough to be kept small, and read cheaply.
  const over = scuffs && texFor(s, scuffs, smallKey(scuffs), max ?? STACK_TEX, false);
  gl.uniform1f(s.loc.Sheen, glossy ? k : 0);
  gl.uniform2f(s.loc.Scuffed, scuffs ? f.wear!.strength : 0, tex === f.back ? 1 : 0);
  if (over) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, over); gl.activeTexture(gl.TEXTURE0); }
  gl.bindTexture(gl.TEXTURE_2D, main);
}

// The studio's lamp, for a book or stack centered (dx, dy) left and above
// the view's center, which is what the shader measures from.
function studioLight(s: State, dx: number, dy: number, D: number, [x, y, z] = [STUDIO_LAMP.x, STUDIO_LAMP.y, STUDIO_LAMP.z] as number[]) {
  const { gl } = s, u = D / 3.2; // one book height
  gl.uniform3f(s.loc.Light, x * u - dx, y * u - dy, z * u);
  gl.uniform1f(s.loc.Dim, STUDIO_LAMP.dim);
}

// Draws the book (cover box x, y, w, h; depth d) onto ctx. False if it can't.
export function drawBookGL(ctx: CanvasRenderingContext2D, faces: GLBookFaces, x: number, y: number, w: number, h: number, d: number,
  turn: number, tilt: number, D: number): boolean {
  const s = init();
  if (!s) return false;
  const { gl } = s;
  const cx = x + w / 2, cy = y + h / 2;
  const bb = bookBounds(cx, cy, w, h, d, turn, tilt, D);
  const vx = Math.floor(bb.x0) - 2, vy = Math.floor(bb.y0) - 2;
  const vw = Math.ceil(bb.x1) + 2 - vx, vh = Math.ceil(bb.y1) + 2 - vy;
  if (vw <= 0 || vh <= 0 || vw > 8192 || vh > 8192) return false;
  // The canvas only grows, so a turning book doesn't reallocate it each frame.
  if (s.canvas.width < vw || s.canvas.height < vh) {
    s.canvas.width = Math.max(s.canvas.width, vw); s.canvas.height = Math.max(s.canvas.height, vh);
  }
  const H = s.canvas.height;
  gl.viewport(0, H - vh, vw, vh);
  gl.enable(gl.SCISSOR_TEST); gl.scissor(0, H - vh, vw, vh);
  gl.clearColor(0, 0, 0, 0); gl.clearDepth(1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
  gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.frontFace(gl.CW);
  gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.useProgram(s.prog);
  const m = bookMatrix(turn, tilt);
  // Column-major for GLSL.
  gl.uniformMatrix3fv(s.loc.R, false, [m[0][0], m[1][0], m[2][0], m[0][1], m[1][1], m[2][1], m[0][2], m[1][2], m[2][2]]);
  gl.uniform1f(s.loc.D, D); gl.uniform2f(s.loc.C, cx, cy); gl.uniform4f(s.loc.View, vx, vy, vw, vh);
  studioLight(s, vx + vw / 2 - cx, vy + vh / 2 - cy, D);

  const hw = w / 2, hh = h / 2, hd = d / 2;
  // Each face as seen from outside: its top-left, top-right, bottom-left
  // corners (y points down), texture, and outward normal.
  type V = [number, number, number];
  // First the block of pages just inside each cover, so a worn corner cut out
  // of a cover shows paper behind it rather than a hole.
  const e = Math.min(0.6, hd * 0.3);
  const quads: { tl: V; tr: V; bl: V; n: V; tex: TexImageSource }[] = [
    { tl: [-hw, -hh, hd - e], tr: [hw, -hh, hd - e], bl: [-hw, hh, hd - e], n: [0, 0, 1], tex: paper() },
    { tl: [hw, -hh, -hd + e], tr: [-hw, -hh, -hd + e], bl: [hw, hh, -hd + e], n: [0, 0, -1], tex: paper() },
    { tl: [-hw, -hh, hd], tr: [hw, -hh, hd], bl: [-hw, hh, hd], n: [0, 0, 1], tex: faces.front },
    { tl: [hw, -hh, -hd], tr: [-hw, -hh, -hd], bl: [hw, hh, -hd], n: [0, 0, -1], tex: faces.back },
    { tl: [-hw, -hh, -hd], tr: [-hw, -hh, hd], bl: [-hw, hh, -hd], n: [-1, 0, 0], tex: faces.spine },
    { tl: [hw, -hh, hd], tr: [hw, -hh, -hd], bl: [hw, hh, hd], n: [1, 0, 0], tex: faces.fore },
    // Top, seen from above with the cover nearest you; bottom, from below.
    { tl: [-hw, -hh, -hd], tr: [hw, -hh, -hd], bl: [-hw, -hh, hd], n: [0, -1, 0], tex: faces.top },
    { tl: [-hw, hh, hd], tr: [hw, hh, hd], bl: [-hw, hh, -hd], n: [0, 1, 0], tex: faces.bottom },
  ];
  gl.bindBuffer(gl.ARRAY_BUFFER, s.buf);
  gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1); gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 32, 12);
  gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 32, 20);
  for (const q of quads) {
    const br: V = [q.tr[0] + q.bl[0] - q.tl[0], q.tr[1] + q.bl[1] - q.tl[1], q.tr[2] + q.bl[2] - q.tl[2]];
    const v = (p: V, u: number, t: number) => [...p, u, t, ...q.n];
    // Two triangles, clockwise on screen when facing you (y down).
    const data = new Float32Array([...v(q.tl, 0, 0), ...v(q.tr, 1, 0), ...v(br, 1, 1), ...v(q.tl, 0, 0), ...v(br, 1, 1), ...v(q.bl, 0, 1)]);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW);
    dress(s, faces, q.tex, STUDIO_LAMP.k);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
  gl.disable(gl.SCISSOR_TEST);
  ctx.save();
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(s.canvas, 0, 0, vw, vh, vx, vy, vw, vh);
  ctx.restore();
  return true;
}

// --- A stack of books ----------------------------------------------------------
// Several books in one scene, each placed by its own rotation and offset (in
// the stack's space), then the whole stack turned, tipped and rolled (turned
// in the picture's plane) as one.

type M3 = number[][];
export const mul = (a: M3, b: M3): M3 => a.map(r => [0, 1, 2].map(j => r[0] * b[0][j] + r[1] * b[1][j] + r[2] * b[2][j]));
const app = (m: M3, v: number[]) => [0, 1, 2].map(i => m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2]);

// Turn and tip as for one book, then roll `roll` degrees (positive turns it
// clockwise on the slide).
export function viewMatrix(turn: number, tilt: number, roll: number): M3 {
  const r = (roll * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return mul([[c, -s, 0], [s, c, 0], [0, 0, 1]], bookMatrix(turn, tilt));
}
// A turn about the stack's upright axis (y), for a book set a little askew.
export const yaw = (deg: number): M3 => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [[c, 0, s], [0, 1, 0], [-s, 0, c]];
};

// A stack's books are small on the slide, so their faces go to the graphics
// card smaller too (a separate copy from a feature's full-size one): eight
// books at full size overflowed the texture budget, and the stack slowed to a
// crawl re-sending them every frame.
const STACK_TEX = 560;
const smallKeys = new WeakMap<object, object>();
const smallKey = (o: object) => { let k = smallKeys.get(o); if (!k) smallKeys.set(o, k = {}); return k; };

// A picture for a scene of several books: full size when they're large, a
// stack's size when they're small.
export const sceneTex = (s: State, src: TexImageSource, large: boolean) =>
  large ? texFor(s, src, src as object) : texFor(s, src, smallKey(src as object), STACK_TEX);

export type StackItem = { faces: GLBookFaces; w: number; h: number; d: number; R: M3; t: number[] };

// Every corner of every book, in the stack's space.
function corners(items: StackItem[]) {
  const pts: number[][] = [];
  for (const it of items) for (const x of [-it.w / 2, it.w / 2]) for (const y of [-it.h / 2, it.h / 2]) for (const z of [-it.d / 2, it.d / 2]) {
    const p = app(it.R, [x, y, z]);
    pts.push([p[0] + it.t[0], p[1] + it.t[1], p[2] + it.t[2]]);
  }
  return pts;
}

// Where the stack lands, drawn about (cx, cy): its box and its outline.
export function stackBounds(items: StackItem[], cx: number, cy: number, V: M3, D: number) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const pts: [number, number][] = [];
  for (const q of corners(items)) {
    const p = app(V, q);
    const s = D / (D - p[2]);
    const X = cx + p[0] * s, Y = cy + p[1] * s;
    x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y);
    pts.push([X, Y]);
  }
  return { x0, x1, y0, y1, outline: hull(pts) };
}

// Draws the stack about (cx, cy) onto ctx, under a lamp (in book
// heights from the stack's center). False if WebGL isn't there.
export function drawStackGL(ctx: CanvasRenderingContext2D, items: StackItem[], cx: number, cy: number, V: M3, D: number, lamp: number[]): boolean {
  const s = init();
  if (!s || !items.length) return false;
  const { gl } = s;
  const bb = stackBounds(items, cx, cy, V, D);
  const vx = Math.floor(bb.x0) - 2, vy = Math.floor(bb.y0) - 2;
  const vw = Math.ceil(bb.x1) + 2 - vx, vh = Math.ceil(bb.y1) + 2 - vy;
  if (vw <= 0 || vh <= 0 || vw > 8192 || vh > 8192) return false;
  if (s.canvas.width < vw || s.canvas.height < vh) {
    s.canvas.width = Math.max(s.canvas.width, vw); s.canvas.height = Math.max(s.canvas.height, vh);
  }
  const H = s.canvas.height;
  gl.viewport(0, H - vh, vw, vh);
  gl.enable(gl.SCISSOR_TEST); gl.scissor(0, H - vh, vw, vh);
  gl.clearColor(0, 0, 0, 0); gl.clearDepth(1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
  gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.frontFace(gl.CW);
  gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.useProgram(s.prog);
  gl.uniformMatrix3fv(s.loc.R, false, [V[0][0], V[1][0], V[2][0], V[0][1], V[1][1], V[2][1], V[0][2], V[1][2], V[2][2]]);
  gl.uniform1f(s.loc.D, D); gl.uniform2f(s.loc.C, cx, cy); gl.uniform4f(s.loc.View, vx, vy, vw, vh);
  studioLight(s, vx + vw / 2 - cx, vy + vh / 2 - cy, D, lamp);
  gl.bindBuffer(gl.ARRAY_BUFFER, s.buf);
  gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1); gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 32, 12);
  gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 32, 20);
  type V3 = [number, number, number];
  for (const [idx, it] of items.entries()) {
    const hw = it.w / 2, hh = it.h / 2, hd = it.d / 2, f = it.faces;
    const e = Math.min(0.6, hd * 0.3);
    const quads: { tl: V3; tr: V3; bl: V3; n: V3; tex: TexImageSource }[] = [
      { tl: [-hw, -hh, hd - e], tr: [hw, -hh, hd - e], bl: [-hw, hh, hd - e], n: [0, 0, 1], tex: paper() },
      { tl: [hw, -hh, -hd + e], tr: [-hw, -hh, -hd + e], bl: [hw, hh, -hd + e], n: [0, 0, -1], tex: paper() },
      { tl: [-hw, -hh, hd], tr: [hw, -hh, hd], bl: [-hw, hh, hd], n: [0, 0, 1], tex: f.front },
      { tl: [hw, -hh, -hd], tr: [-hw, -hh, -hd], bl: [hw, hh, -hd], n: [0, 0, -1], tex: f.back },
      { tl: [-hw, -hh, -hd], tr: [-hw, -hh, hd], bl: [-hw, hh, -hd], n: [-1, 0, 0], tex: f.spine },
      { tl: [hw, -hh, hd], tr: [hw, -hh, -hd], bl: [hw, hh, hd], n: [1, 0, 0], tex: f.fore },
      { tl: [-hw, -hh, -hd], tr: [hw, -hh, -hd], bl: [-hw, -hh, hd], n: [0, -1, 0], tex: f.top },
      { tl: [-hw, hh, hd], tr: [hw, hh, hd], bl: [-hw, hh, -hd], n: [0, 1, 0], tex: f.bottom },
    ];
    const W = (p: V3) => { const q = app(it.R, p); return [q[0] + it.t[0], q[1] + it.t[1], q[2] + it.t[2]]; };
    for (const q of quads) {
      const br: V3 = [q.tr[0] + q.bl[0] - q.tl[0], q.tr[1] + q.bl[1] - q.tl[1], q.tr[2] + q.bl[2] - q.tl[2]];
      const n = app(it.R, q.n);
      const v = (p: V3, u: number, t: number) => [...W(p), u, t, ...n];
      const data = new Float32Array([...v(q.tl, 0, 0), ...v(q.tr, 1, 0), ...v(br, 1, 1), ...v(q.tl, 0, 0), ...v(br, 1, 1), ...v(q.bl, 0, 1)]);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW);
      // Pinched big, the top book's cover gets its full-size picture; the
      // rest stay small to keep within the graphics memory budget.
      const sharp = idx === 0 && q.tex === f.front && it.h > STACK_TEX * 1.25;
      dress(s, f, q.tex, STUDIO_LAMP.k, sharp ? undefined : STACK_TEX);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
  }
  gl.disable(gl.SCISSOR_TEST);
  ctx.save();
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(s.canvas, 0, 0, vw, vh, vx, vy, vw, vh);
  ctx.restore();
  return true;
}
