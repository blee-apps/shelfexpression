// Draws the Still Life layout's scene (stillLife.ts): the surface, the books, and
// the shadows they throw on it and on each other. The shadows are real. The
// lamp is a small disc, taken as many points; for each one the scene is drawn
// from there to see what it reaches, and the results are averaged, so a shadow
// is crisp where a book touches the surface and soft far from it. The same is
// done, small, for the light from all around, which grounds the books.
// It's all done once per image, never per frame.

import { LAMINATE_GLSL, STUDIO_LAMP } from '../laminate';
import { init, paper, sceneTex, type GLBookFaces, type State } from './book3dgl';
import { cross, dot, unit, type Camera, type Vec } from './stillLifeLayout';
import type { Light } from './stillLifeLights';

// One sheet of a book: triangles of 8 numbers a corner (place, picture, normal).
// tex: 'plain' is the cover's color, seen inside the back cover.
export type Sheet = { tex: 'front' | 'spine' | 'fore' | 'top' | 'bottom' | 'paper' | 'plain'; gloss: boolean; verts: number[]; faces?: GLBookFaces & { color: string } };

// Points on the lamp and in the sky, and how finely each sees.
const KEY = { n: 48, size: 768 }, SKY = { n: 48, size: 256 };
const N = KEY.n + SKY.n;

const DEPTH_VS = `#version 300 es
in vec3 aPos; uniform mat4 uM;
void main() { gl_Position = uM * vec4(aPos, 1.0); }`;
const DEPTH_FS = `#version 300 es
precision mediump float;
void main() {}`;
const VS = `#version 300 es
in vec3 aPos; in vec2 aUv; in vec3 aN;
uniform vec3 uUp, uToward; uniform vec4 uCam; uniform vec2 uSlide;
out vec3 vPos; out vec3 vN; out vec2 vUv;
void main() {
  float z = dot(aPos, uToward), w = (uCam.w - z) / uCam.w;
  vec2 c = vec2(uCam.x / uSlide.x * 2.0 - 1.0, 1.0 - uCam.y / uSlide.y * 2.0);
  gl_Position = vec4(c * w + vec2(aPos.x, dot(aPos, uUp)) * uCam.z * 2.0 / uSlide, -z / uCam.w * 0.8 * w, w);
  vPos = aPos; vN = aN; vUv = aUv;
}`;
const FS = `#version 300 es
precision highp float; precision highp sampler2DArrayShadow;
in vec3 vPos; in vec3 vN; in vec2 vUv;
uniform sampler2D uTex, uScuffs, uScreen;
// Four rows a light: three of its view, then the way toward it.
layout(std140) uniform Lights { vec4 uLights[${N * 4}]; };
uniform sampler2DArrayShadow uKey, uSky;
uniform vec3 uToward, uColor, uLamp, uKeyColor, uShade, uAcross, uUpward, uMiddle; uniform vec3 uScreenAt; uniform vec4 uCam; uniform vec2 uSlide;
// Where standing books touch the surface: middle and turn, then half sizes and flare.
uniform vec4 uFoot[24]; uniform int uFeet;
uniform float uSheen, uScuffed, uAmbient; uniform bool uSurface;
out vec4 o;
${LAMINATE_GLSL}
float reach(sampler2DArrayShadow map, int i, int layer, vec3 p, float bias) {
  vec4 q = vec4(p, 1.0);
  vec3 at = vec3(dot(uLights[i * 4], q), dot(uLights[i * 4 + 1], q), dot(uLights[i * 4 + 2], q)) * 0.5 + 0.5;
  if (any(lessThan(at.xy, vec2(0.0))) || any(greaterThan(at.xy, vec2(1.0)))) return 1.0;
  return texture(map, vec4(at.xy, float(layer), at.z - bias));
}
// How much of the lamp's light the screen lets by, on the way from p along d.
// The picture is soft already, so one look serves for the whole lamp.
float through(vec3 p, vec3 d) {
  if (uScreenAt.x <= 0.0) return 1.0;
  vec3 r = p - uMiddle;
  vec3 q = r + d * (uScreenAt.x - dot(r, uLamp)) / dot(d, uLamp);
  vec2 at = vec2(dot(q, uAcross), -dot(q, uUpward)) / uScreenAt.y + 0.5;
  return mix(uScreenAt.z, 1.0, texture(uScreen, at).r);
}
void main() {
  vec3 V = normalize(uToward * uCam.w - vPos), n = normalize(vN);
  if (dot(n, V) < 0.0) n = -n;
  vec3 p = vPos + n * 0.006;
  float key = 0.0, sky = 0.0, all = 0.0;
  for (int i = 0; i < ${KEY.n}; i++) {
    float k = dot(n, uLights[i * 4 + 3].xyz);
    if (k > 0.0) key += k * reach(uKey, i, i, p, 0.0015);
  }
  key *= through(p, uLamp) / ${KEY.n}.0;
  for (int i = 0; i < ${SKY.n}; i++) {
    float k = dot(n, uLights[(i + ${KEY.n}) * 4 + 3].xyz);
    if (k > 0.0) { all += k; sky += k * reach(uSky, i + ${KEY.n}, i, p, 0.004); }
  }
  sky /= max(all, 0.001);
  vec3 L = uLamp;
  if (uSurface) {
    // Fully lit, the surface is exactly the background color under the lamp's
    // own tint. Shadows run on behind the heading and footer.
    float lit = clamp(key / L.y * 1.02, 0.0, 1.0);
    sky = smoothstep(0.1, 0.93, sky);
    vec3 light = mix(uShade, vec3(1.0), lit) * uAmbient * sky + (1.0 - uAmbient) * lit * uKeyColor;
    // A thin dark line where a book stands on it, so it looks planted. Painted:
    // the lights are too broad to find it.
    float near = 0.0;
    for (int i = 0; i < uFeet; i++) {
      vec4 a = uFoot[i * 2], b = uFoot[i * 2 + 1];
      vec2 q = vPos.xz - a.xy, l = vec2(q.x * a.z - q.y * a.w, q.x * a.w + q.y * a.z);
      float deep = b.y + b.z * clamp(l.x / b.x * 0.5 + 0.5, 0.0, 1.0);
      near = max(near, exp(-length(max(abs(l) - vec2(b.x, deep), 0.0)) / 0.028));
    }
    light *= mix(vec3(1.0), uShade * 0.55, near);
    o = vec4(pow(pow(uColor, vec3(2.2)) * light, vec3(1.0 / 2.2)), 1.0);
    return;
  }
  vec4 t = texture(uTex, vUv);
  if (t.a < 0.02) discard;
  float facing = dot(n, L), seen = clamp(key / max(facing, 0.05), 0.0, 1.0) * step(0.0, facing);
  // A cover square to the lamp shows its own colors.
  float face = 0.42 + 0.62 * clamp(facing / 0.8, 0.0, 1.0);
  vec3 light = uShade * uAmbient * (0.35 + 0.65 * sky) * (0.75 + 0.25 * n.y) + (1.0 - uAmbient) * 1.08 * face * seen * uKeyColor;
  vec3 c = pow(min(pow(t.rgb, vec3(2.2)) * light * 1.06, vec3(1.0)), vec3(1.0 / 2.2));
  if (uSheen > 0.0) {
    // Wear sits on top of the gloss and stays matte.
    float matte = uScuffed > 0.0 ? texture(uScuffs, vUv).a * uScuffed : 0.0;
    c += laminate(n, L, V) * uSheen * seen * (1.0 - matte) * (1.0 - c) * min(uKeyColor, vec3(1.0));
  }
  o = vec4(c, 1.0);
}`;

type Programs = { depth: WebGLProgram; scene: WebGLProgram; depthM: WebGLUniformLocation | null; at: (name: string) => WebGLUniformLocation | null };
const made = new WeakMap<WebGL2RenderingContext, Programs>();
function programs(gl: WebGL2RenderingContext): Programs {
  const have = made.get(gl);
  if (have) return have;
  const link = (vs: string, fs: string) => {
    const p = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) || 'shader');
      gl.attachShader(p, sh);
    }
    ['aPos', 'aUv', 'aN'].forEach((n, i) => gl.bindAttribLocation(p, i, n));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link');
    return p;
  };
  const depth = link(DEPTH_VS, DEPTH_FS), scene = link(VS, FS);
  const at = new Map<string, WebGLUniformLocation | null>();
  const p: Programs = {
    depth, scene, depthM: gl.getUniformLocation(depth, 'uM'),
    at: name => { if (!at.has(name)) at.set(name, gl.getUniformLocation(scene, name)); return at.get(name)!; },
  };
  made.set(gl, p);
  return p;
}

// The ways toward the light: points spread evenly over the lamp, then the sky.
function lights(light: Light): Vec[] {
  const L = light.toward, u = unit(cross(L, [0, 1, 0])), v = cross(u, L), out: Vec[] = [], turn = 2.39996;
  for (let i = 0; i < KEY.n; i++) {
    const r = Math.sqrt((i + 0.5) / KEY.n) * Math.tan(light.disc * Math.PI / 180), a = i * turn, c = Math.cos(a) * r, s = Math.sin(a) * r;
    out.push(unit([L[0] + u[0] * c + v[0] * s, L[1] + u[1] * c + v[1] * s, L[2] + u[2] * c + v[2] * s]));
  }
  for (let i = 0; i < SKY.n; i++) {
    const y = 1 - (i + 0.5) / SKY.n * 0.72, r = Math.sqrt(1 - y * y), a = i * turn + 1;
    out.push([r * Math.cos(a), y, r * Math.sin(a)]);
  }
  return out;
}

const plain = new Map<string, HTMLCanvasElement>();
function plainOf(color: string) {
  let c = plain.get(color);
  if (!c) {
    if (plain.size > 40) plain.clear();
    c = document.createElement('canvas'); c.width = c.height = 4;
    const x = c.getContext('2d')!; x.fillStyle = color; x.fillRect(0, 0, 4, 4);
    plain.set(color, c);
  }
  return c;
}

export function paintStillLife(ctx: CanvasRenderingContext2D, sheets: Sheet[], feet: number[], cam: Camera, light: Light, window: number, color: string, dark: boolean, W: number, H: number): boolean {
  const s = init();
  if (!s) return false;
  try { return paint(s, ctx, sheets, feet, cam, light, window, color, dark, W, H); }
  catch { return false; }
}

function paint(s: State, ctx: CanvasRenderingContext2D, sheets: Sheet[], feet: number[], cam: Camera, light: Light, window: number, color: string, dark: boolean, W: number, H: number): boolean {
  const { gl } = s, { depth, scene, depthM, at } = programs(gl);
  if (s.canvas.width < W || s.canvas.height < H) { s.canvas.width = Math.max(s.canvas.width, W); s.canvas.height = Math.max(s.canvas.height, H); }

  // Every corner of every sheet, then the surface.
  const count = sheets.reduce((a, q) => a + q.verts.length, 0), R = cam.D * 1.1;
  const data = new Float32Array(count + 48), starts: number[] = [];
  let k = 0;
  for (const q of sheets) { starts.push(k / 8); data.set(q.verts, k); k += q.verts.length; }
  data.set([[-R, -R], [R, -R], [R, R], [-R, -R], [R, R], [-R, R]].flatMap(([x, z]) => [x, 0, z, 0, 0, 0, 1, 0]), k);
  gl.bindBuffer(gl.ARRAY_BUFFER, s.buf);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW);
  [[3, 0], [2, 12], [3, 20]].forEach(([n, from], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 32, from); });

  // What each light reaches. These pictures are let go as soon as the slide is
  // drawn: they take about 60 MB.
  const maps = [KEY, SKY].map(({ n, size }) => {
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.DEPTH_COMPONENT16, size, size, n);
    for (const [name, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, name, v);
    return t;
  });
  const fb = gl.createFramebuffer(), views = gl.createBuffer()!;
  try {
    const rows = new Float32Array(N * 16);
    gl.useProgram(depth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.clearDepth(1);
    lights(light).forEach((d, i) => {
      const u = unit(cross(Math.abs(d[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0], d)), v = cross(d, u), away: Vec = [-d[0], -d[1], -d[2]];
      const axes = [u, v, away], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (let j = 0; j < k; j += 8) {
        const q: Vec = [data[j], data[j + 1], data[j + 2]];
        axes.forEach((a, m) => { const t = dot(q, a); if (t < lo[m]) lo[m] = t; if (t > hi[m]) hi[m] = t; });
      }
      hi[2] += 4; // the surface, past the last book
      const m = axes.map((a, j) => { const f = 2 / (hi[j] - lo[j]); return [a[0] * f, a[1] * f, a[2] * f, -(lo[j] + hi[j]) / (hi[j] - lo[j])]; });
      rows.set([...m[0], ...m[1], ...m[2], ...d, 0], i * 16);
      const sky = i >= KEY.n, size = sky ? SKY.size : KEY.size;
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, maps[sky ? 1 : 0], 0, sky ? i - KEY.n : i);
      gl.viewport(0, 0, size, size);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(depthM, false, [m[0][0], m[1][0], m[2][0], 0, m[0][1], m[1][1], m[2][1], 0, m[0][2], m[1][2], m[2][2], 0, m[0][3], m[1][3], m[2][3], 1]);
      gl.drawArrays(gl.TRIANGLES, 0, k / 8);
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    gl.useProgram(scene);
    const CH = s.canvas.height;
    gl.viewport(0, CH - H, W, H);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(0, CH - H, W, H);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, views);
    gl.bufferData(gl.UNIFORM_BUFFER, rows, gl.STREAM_DRAW);
    gl.uniformBlockBinding(scene, gl.getUniformBlockIndex(scene, 'Lights'), 0);
    // Pictures 0 and 1 are a face and its wear, as for single books.
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D_ARRAY, maps[0]);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D_ARRAY, maps[1]);
    gl.activeTexture(gl.TEXTURE0);
    ['uTex', 'uScuffs', 'uKey', 'uSky'].forEach((n, i) => gl.uniform1i(at(n), i));
    gl.uniform3fv(at('uUp'), cam.up); gl.uniform3fv(at('uToward'), cam.toward);
    gl.uniform4f(at('uCam'), cam.cx, cam.cy, cam.s, cam.D); gl.uniform2f(at('uSlide'), W, H);
    gl.uniform1f(at('uAmbient'), dark ? light.ambient.dark : light.ambient.light);
    const rgb = parseInt(color.slice(1), 16);
    gl.uniform3f(at('uColor'), (rgb >> 16) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255);
    const L = light.toward, u = unit(cross([0, 1, 0], L)), v = cross(L, u), sc = light.screen, wide = W / cam.s;
    gl.uniform3fv(at('uLamp'), L); gl.uniform3fv(at('uKeyColor'), light.key); gl.uniform3fv(at('uShade'), light.shade);
    gl.uniform3fv(at('uAcross'), u); gl.uniform3fv(at('uUpward'), v);
    const screenAt = (least: number) => gl.uniform3f(at('uScreenAt'), sc ? sc.far * wide : 0, sc ? sc.wide * wide : 1, least);
    // The window is centered on the slide: the spot on the surface seen there.
    const t = (H / 2 - cam.cy) / cam.s;
    gl.uniform3f(at('uMiddle'), (W / 2 - cam.cx) / cam.s, 0, t * cam.D / (cam.D * cam.toward[1] + t * cam.toward[2]));
    screenAt(sc?.onBooks ?? 1);
    if (sc) { gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, sceneTex(s, sc.draw(H / W, window), false)); gl.activeTexture(gl.TEXTURE0); }
    gl.uniform1i(at('uScreen'), 4);
    gl.uniform1i(at('uFeet'), feet.length / 8);
    if (feet.length) gl.uniform4fv(at('uFoot[0]'), feet);
    // The books first, so the surface behind them isn't lit for nothing.
    gl.uniform1i(at('uSurface'), 0);
    const large = cam.s > 560;
    sheets.forEach((q, i) => {
      const f = q.faces!, src = q.tex === 'paper' ? paper() : q.tex === 'plain' ? plainOf(f.color) : f[q.tex];
      const t = sceneTex(s, src, large && q.tex === 'front');
      const scuffs = q.gloss ? (q.tex === 'front' ? f.wear?.overlay : f.wear?.spine) : null;
      const worn = scuffs ? sceneTex(s, scuffs, false) : null;
      gl.uniform1f(at('uSheen'), q.gloss ? STUDIO_LAMP.k : 0);
      gl.uniform1f(at('uScuffed'), worn ? f.wear!.strength : 0);
      if (worn) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, worn); gl.activeTexture(gl.TEXTURE0); }
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.drawArrays(gl.TRIANGLES, starts[i], q.verts.length / 8);
    });
    gl.uniform1i(at('uSurface'), 1);
    screenAt(sc?.least ?? 1);
    gl.drawArrays(gl.TRIANGLES, k / 8, 6);
    ctx.drawImage(s.canvas, 0, 0, W, H, 0, 0, W, H);
  } finally {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.SCISSOR_TEST);
    for (const u of [2, 3]) { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null); }
    gl.activeTexture(gl.TEXTURE0);
    maps.forEach(m => gl.deleteTexture(m)); gl.deleteBuffer(views); gl.deleteFramebuffer(fb);
  }
  return true;
}
