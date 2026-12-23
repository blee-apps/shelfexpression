// Where things are in the Still Life layout: the camera, the lamp, how a book
// stands on the surface, and fitting an arrangement to its space. Only sums, no
// drawing.

export type Vec = [number, number, number];
export type Pt = [number, number];
export type Box = { x: number; y: number; w: number; h: number };

// In book heights: x to the right, z toward you, on the surface. turn: degrees;
// positive faces the cover to the right (a flat book's top leans left).
export type Pose = 'flat' | 'stand' | 'ajar';
export type Spot = { x: number; z: number; turn: number; pose: Pose };
export type Size = { w: number; h: number; d: number };

const RAD = Math.PI / 180;
// How far the camera looks down, and how wide an ajar book opens. Standing books
// stand upright, as real ones do: the camera is low enough that their covers
// read tall, and lying ones read as lying.
const PITCH = 36;
export const SIN = Math.sin(PITCH * Math.PI / 180);
export const AJAR = 13 * RAD;
// Toward the lamp: low, to the right and in front, so covers catch the light
// and shadows run back to the left.
const EL = 38 * RAD, AZ = 38 * RAD;
export const LAMP: Vec = [Math.cos(EL) * Math.cos(AZ), Math.sin(EL), Math.cos(EL) * Math.sin(AZ)];

export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a: Vec): Vec => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// --- Camera -------------------------------------------------------------------

// s: pixels per book height at the surface's middle, which lands on (cx, cy).
// D: how far away the camera is, in book heights (always the same in pixels).
export type Camera = { s: number; D: number; cx: number; cy: number; up: Vec; toward: Vec };
export function camera(s: number, cx: number, cy: number): Camera {
  const c = Math.cos(PITCH * RAD), t = Math.sin(PITCH * RAD);
  return { s, D: 6900 / s, cx, cy, up: [0, c, -t], toward: [0, t, c] };
}
export function project(c: Camera, v: Vec): Pt {
  const k = c.s * c.D / (c.D - dot(v, c.toward));
  return [c.cx + v[0] * k, c.cy - dot(v, c.up) * k];
}

// --- Books --------------------------------------------------------------------

// From a book's own space (x from spine to fore edge, y up, z out of the
// cover, about its middle) to the surface.
export function placer(b: Size, p: Spot) {
  const c = Math.cos(p.turn * RAD), s = Math.sin(p.turn * RAD);
  const at = (x: number, y: number, z: number): Vec => [x * c + z * s + p.x, y, z * c - x * s + p.z];
  if (p.pose === 'flat') return (v: Vec) => at(v[0], v[2] + b.d / 2, -v[1]);
  // Standing on its bottom edge, the back cover at its spot.
  return (v: Vec) => at(v[0], v[1] + b.h / 2, v[2] + b.d / 2);
}

function hull(p: Pt[]): Pt[] {
  const a = [...p].sort((u, v) => u[0] - v[0] || u[1] - v[1]);
  const turn = (o: Pt, u: Pt, v: Pt) => (u[0] - o[0]) * (v[1] - o[1]) - (u[1] - o[1]) * (v[0] - o[0]);
  const half = (q: Pt[]) => {
    const out: Pt[] = [];
    for (const v of q) { while (out.length > 1 && turn(out[out.length - 2], out[out.length - 1], v) <= 0) out.pop(); out.push(v); }
    return out.slice(0, -1);
  };
  return half(a).concat(half(a.reverse()));
}

export function corners(b: Size, p: Spot): Vec[] {
  const put = placer(b, p), wide = p.pose === 'ajar' ? b.w * Math.sin(AJAR) : 0, out: Vec[] = [];
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) out.push(put([x * b.w / 2, y * b.h / 2, z * (b.d / 2 + (x > 0 ? wide : 0))]));
  return out;
}
// A book's outline on the slide.
export const outline = (c: Camera, b: Size, p: Spot) => hull(corners(b, p).map(v => project(c, v)));

// How far apart two outlines are, and which way a sits from b. Negative when
// they overlap.
export function apart(a: Pt[], b: Pt[]): { gap: number; nx: number; ny: number } {
  let best = { gap: -Infinity, nx: 0, ny: 0 };
  for (const [P, Q, side] of [[a, b, -1], [b, a, 1]] as [Pt[], Pt[], number][]) for (let i = 0; i < P.length; i++) {
    const u = P[i], v = P[(i + 1) % P.length], l = Math.hypot(v[0] - u[0], v[1] - u[1]) || 1;
    const nx = (v[1] - u[1]) / l, ny = (u[0] - v[0]) / l;
    let p1 = -Infinity, q0 = Infinity;
    for (const q of P) p1 = Math.max(p1, q[0] * nx + q[1] * ny);
    for (const q of Q) q0 = Math.min(q0, q[0] * nx + q[1] * ny);
    if (q0 - p1 > best.gap) best = { gap: q0 - p1, nx: nx * side, ny: ny * side };
  }
  return best;
}
export function bounds(shapes: Pt[][]) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const s of shapes) for (const [x, y] of s) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return { x0, x1, y0, y1 };
}

// The least room between two books, in book heights.
const GAP = 0.07;
// The owner's rule: books at the left and right edges face inward, or the whole
// set faces front or right. Books of odd shapes can end up further over than
// their arrangement had them, so any that then break the rule are turned in.
// True if it turned one.
function faceIn(spots: Spot[]): boolean {
  if (spots.every(p => p.turn >= -4)) return false;
  const xs = spots.map(p => p.x), lo = Math.min(...xs), span = Math.max(...xs) - lo || 1;
  let turned = false;
  for (const p of spots) {
    const u = (p.x - lo) / span * 2 - 1;
    if ((u < -0.5 && p.turn < 4) || (u > 0.5 && p.turn > -4)) { p.turn = u < 0 ? 6 : -6; turned = true; }
  }
  return turned;
}

// Sizes an arrangement to the space for it. Books that would touch are moved
// apart, and the whole set spreads to fill a space that's taller or wider than
// the one it was made for.
export function settle(spots: Spot[], sizes: Size[], box: Box): { cam: Camera; spots: Spot[] } {
  const n = spots.length, out = spots.map(p => ({ ...p }));
  const tilt = Math.sin(PITCH * RAD);
  // One to three books don't grow to the very edges.
  const w = box.w * (n === 1 ? 0.66 : 1), h = box.h * (n === 1 ? 0.7 : 0.98), most = 1080 * (n < 3 ? 0.66 : 0.6);
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  // How far the set may spread. Two or three belong together, not in corners.
  const room = n < 4 ? 1.15 : 1.6;
  let wide = 1, tall = 1, s = 400, cam = camera(s, cx, cy);
  const shapes = () => out.map((p, i) => outline(cam, sizes[i], p));
  for (let k = 0; k < 24; k++) {
    let hit = k > 8 && faceIn(out);
    const hs = shapes();
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) {
      const a = apart(hs[i], hs[j]);
      if (a.gap >= GAP * s) continue;
      hit = true;
      const m = (GAP * s - a.gap) / s * 0.55;
      out[i].x += a.nx * m; out[i].z += a.ny * m / tilt;
      out[j].x -= a.nx * m; out[j].z -= a.ny * m / tilt;
    }
    const b = bounds(shapes()), kx = w / (b.x1 - b.x0), ky = h / (b.y1 - b.y0);
    s = Math.min(most, s * Math.min(kx, ky));
    if (n > 1 && k < 16) {
      const mx = out.reduce((a, p) => a + p.x, 0) / n, mz = out.reduce((a, p) => a + p.z, 0) / n;
      const spread = (r: number, so: number) => Math.max(1, Math.min(1.06, r, room / so));
      const fx = spread(kx / ky, wide), fz = spread(ky / kx, tall);
      wide *= fx; tall *= fz;
      for (const p of out) { p.x = mx + (p.x - mx) * fx; p.z = mz + (p.z - mz) * fz; }
    }
    cam = camera(s, cx, cy);
    if (k >= 16 && !hit) break;
  }
  // Sized once more, exactly, and centered.
  for (let k = 0; k < 4; k++) {
    const b = bounds(shapes());
    s = Math.min(most, s * Math.min(w / (b.x1 - b.x0), h / (b.y1 - b.y0)));
    cam = camera(s, cx, cy);
  }
  const b = bounds(shapes());
  // A lone book sits a little to the right, making room for its shadow.
  cam.cx += cx - (b.x0 + b.x1) / 2 + (n === 1 ? box.w * 0.05 : 0);
  cam.cy += cy - (b.y0 + b.y1) / 2;
  return { cam, spots: out };
}
