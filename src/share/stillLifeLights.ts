// The lights a Still Life can be shot in. Each is one lamp plus the light from
// all around, so they all take the same time to draw.

import { LAMP, SIN, cross, unit, type Vec } from './stillLifeLayout';

export type StillLifeLight = 'lamp' | 'soft' | 'window' | 'neon';

export type Lamp = { toward: Vec; color: Vec };

export type Light = {
  toward: Vec;            // the way to the lamp
  disc: number;           // its size, in degrees from its middle to its edge: bigger is softer
  ambient: { light: number; dark: number }; // how much of the light comes from all around
  key: Vec; shade: Vec;   // the color of the lamp's light, and of the light in its shadows
  // Whether its shadows are broad enough that the footer needs stronger ink.
  inkFooter?: boolean;
  // Colored lamps in place of the one, each throwing its own shadow, so one's
  // shadow holds the other's color. Several setups; the lamps share the points
  // on the one.
  setups?: Lamp[][];
  // Something between the lamp and the books, as a picture: white lets light
  // through. far: how far off it is and wide: how much it covers, in slide widths.
  // least: the light that still gets through it, on the surface and on books,
  // where the pattern is fainter so covers stay readable.
  screen?: { draw: (tall: number, scene: number) => HTMLCanvasElement; far: number; wide: number; least: number; onBooks: number };
};

const RAD = Math.PI / 180;
const toward = (el: number, az: number): Vec => unit([Math.cos(el * RAD) * Math.cos(az * RAD), Math.sin(el * RAD), Math.cos(el * RAD) * Math.sin(az * RAD)]);

export const LIGHTS: Record<StillLifeLight, Light> = {
  lamp: { toward: LAMP, disc: 4.6, ambient: { light: 0.44, dark: 0.3 }, key: [1, 1, 1], shade: [1.03, 0.97, 0.9] },
  soft: { toward: toward(58, 50), disc: 13, ambient: { light: 0.56, dark: 0.42 }, key: [1, 1, 1], shade: [1.02, 0.985, 0.95] },
  // Late sun: gold where it lands, brown where it doesn't.
  window: { toward: toward(36, 32), disc: 0.9, ambient: { light: 0.46, dark: 0.34 }, key: [1.42, 0.93, 0.46], shade: [1.16, 0.83, 0.57], inkFooter: true,
    screen: { draw: (tall, scene) => screen(tall, scene), far: 1.1, wide: 2.8, least: 0.16, onBooks: 0.45 } },
  // Two colored lamps standing close by (setups). The covers take their color,
  // on purpose. toward and key aren't used.
  neon: { toward: toward(38, 38), disc: 4, ambient: { light: 0.14, dark: 0.09 }, key: [1, 1, 1], shade: [1, 1, 1], inkFooter: true,
    get setups() { return NEON; } },
};

// How far off the neon lamps stand, in slide widths.
export const NEON_FAR = 2.8;

// One lamp to the right and one to the left, both forward, so covers catch them.
// Their light adds up: each pair was picked for what the two make together.
const pair = (right: Vec, left: Vec): Lamp[] => [{ toward: toward(42, 56), color: right }, { toward: toward(42, 124), color: left }];
const NEON: Lamp[][] = [
  pair([1, 0.01, 0.03], [0.01, 0.08, 1]),   // red and blue: magenta
  pair([1, 0.02, 0.45], [0, 0.6, 1]),       // pink and azure: white
  pair([1, 0.38, 0], [1, 0, 0.55]),         // amber and magenta: coral
  pair([0.5, 0, 1], [0, 0.75, 0.5]),        // violet and teal: ice blue
];
export const NEON_SETUPS = NEON.length;

// --- The window -----------------------------------------------------------------

const S = 1024, SOFT = 384;

// One window in a wall, and what's outside it. panes: how many across and up;
// bar: their bars' width, in slide widths; yaw: how the wall is turned, in
// degrees; size: how much of the slide the light covers, across and down; shift:
// where its middle falls. Branches: where each starts, which way it heads
// (degrees), how long, and a seed. They're ready-made, so every one has been
// looked at.
type Scene = { panes: [number, number]; bar: number; yaw: number; size: [number, number]; shift: [number, number]; branches: number[][] };
const SCENES: Scene[] = [
  { panes: [2, 3], bar: 0.06, yaw: 0, size: [0.83, 0.86], shift: [0, 0], branches: [
    [0.58, -0.92, 160, 0.8, 1], [0.6, -0.72, 130, 0.6, 7], [0.56, -0.4, 188, 0.55, 2], [-0.56, -0.56, 24, 0.5, 4],
    [0.58, 0.34, 196, 0.6, 5], [0.56, 0.7, 214, 0.62, 8], [-0.58, 0.82, -32, 0.72, 3], [-0.56, 0.3, -14, 0.46, 6]] },
  // Leaves mostly to the left, narrower panes.
  { panes: [3, 2], bar: 0.05, yaw: -7, size: [0.84, 0.86], shift: [0.02, 0], branches: [
    [-0.58, -0.9, 22, 0.82, 11], [-0.58, -0.6, 52, 0.55, 12], [-0.56, -0.16, -8, 0.6, 13], [-0.56, 0.4, 20, 0.55, 14],
    [-0.58, 0.9, -40, 0.7, 15], [0.58, 0.6, 204, 0.55, 16], [0.56, -0.66, 164, 0.44, 17]] },
  // Big panes, a bough across the top.
  { panes: [2, 2], bar: 0.07, yaw: 8, size: [0.82, 0.86], shift: [-0.02, 0.02], branches: [
    [0.62, -0.86, 184, 1.1, 21], [0.6, -0.96, 156, 0.8, 22], [-0.6, -0.76, 8, 0.6, 23], [0.58, -0.3, 176, 0.5, 24],
    [-0.58, 0.72, -20, 0.8, 25], [0.56, 0.86, 208, 0.7, 26], [0.58, 0.2, 200, 0.4, 27]] },
  // Small panes, sprigs from every side.
  { panes: [3, 4], bar: 0.036, yaw: 0, size: [0.83, 0.88], shift: [0, 0], branches: [
    [0.58, -0.8, 148, 0.6, 31], [-0.58, -0.38, 14, 0.5, 32], [0.58, -0.04, 192, 0.5, 33], [-0.58, 0.56, -18, 0.6, 34],
    [0.58, 0.7, 220, 0.55, 35], [-0.2, -1.04, 74, 0.45, 36], [0.14, 1.04, -108, 0.45, 37]] },
  // Leaves hang from above.
  { panes: [2, 4], bar: 0.05, yaw: 10, size: [0.82, 0.86], shift: [0, -0.02], branches: [
    [-0.34, -1.08, 78, 0.8, 41], [0.08, -1.08, 104, 0.6, 42], [0.42, -1.06, 96, 0.9, 43], [0.6, -0.6, 140, 0.7, 44],
    [-0.6, -0.5, 36, 0.55, 45], [0.58, 0.5, 164, 0.6, 46], [-0.58, 0.66, 6, 0.5, 47]] },
  // Leaves climb from below.
  { panes: [1, 3], bar: 0.07, yaw: -10, size: [0.8, 0.86], shift: [0.02, 0], branches: [
    [-0.4, 1.08, -76, 0.8, 51], [0.02, 1.08, -100, 0.55, 52], [0.4, 1.08, -84, 0.85, 53], [-0.6, 0.5, -28, 0.7, 54],
    [0.6, 0.3, 208, 0.65, 55], [0.6, -0.7, 156, 0.6, 56], [-0.58, -0.82, 30, 0.5, 57]] },
];
export const WINDOW_SCENES = SCENES.length;

const drawn = new Map<string, HTMLCanvasElement>();
// Window bars with leaves outside them. tall: the slide's height over its width.
function screen(tall: number, scene: number): HTMLCanvasElement {
  const key = tall + ':' + scene, have = drawn.get(key);
  if (have) return have;
  const { panes, bar, yaw, size, shift, branches } = SCENES[scene % SCENES.length];
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d')!;
  // All wall, to start with.
  x.fillStyle = '#000'; x.fillRect(0, 0, S, S);
  const { toward: L, screen: sc } = LIGHTS.window, k = S / sc!.wide;
  // From here on, things are placed as they fall on the surface, so they keep
  // their shape there: x across the slide from -0.5 to 0.5, z down it from
  // -half to half.
  const u = unit(cross([0, 1, 0], L)), v = cross(L, u), half = tall / (2 * SIN);
  x.setTransform(u[0] * k, -v[0] * k, u[2] * k, -v[2] * k, S / 2, S / 2);
  // The window stands in a wall to the right. So its sides fall as lines down
  // the slide, and its top and bottom run the way the sun does.
  const sun = unit([L[0], 0, L[2]]), sill: Vec = [Math.sin(yaw * RAD), 0, Math.cos(yaw * RAD)];
  const wide = size[0] / 2 / sun[0], high = Math.max(0.3, size[1] * half - size[0] / 2 * sun[2] / sun[0] * 0.5);
  // p across the window and q up it, each from -1 to 1.
  const quad = (p0: number, p1: number, q0: number, q1: number) => {
    x.beginPath();
    for (const [p, q] of [[p0, q0], [p1, q0], [p1, q1], [p0, q1]]) {
      x.lineTo(shift[0] + sun[0] * wide * p + sill[0] * high * q, shift[1] * half + sun[2] * wide * p + sill[2] * high * q);
    }
    x.fill();
  };
  x.fillStyle = '#fff'; quad(-1, 1, -1, 1);
  x.fillStyle = '#000';
  for (let i = 1; i < panes[0]; i++) { const m = i / panes[0] * 2 - 1, t = bar / 2 / wide; quad(m - t, m + t, -1, 1); }
  for (let i = 1; i < panes[1]; i++) { const m = i / panes[1] * 2 - 1, t = bar / 2 / high; quad(-1, 1, m - t, m + t); }
  x.strokeStyle = '#000';
  for (const [px, pz, angle, length, seed] of branches) branch(x, px, pz * half, angle, length, seed);
  // Softened, since it's some way off: made small, then averaged with copies of
  // itself a little to each side.
  const small = document.createElement('canvas'), soft = document.createElement('canvas');
  small.width = small.height = soft.width = soft.height = SOFT;
  const sx = small.getContext('2d')!, o = soft.getContext('2d')!;
  sx.imageSmoothingQuality = 'high';
  sx.drawImage(c, 0, 0, SOFT, SOFT);
  o.fillStyle = '#000';
  o.fillRect(0, 0, SOFT, SOFT);
  for (let i = 0; i < 24; i++) {
    const r = Math.sqrt((i + 0.5) / 24) * 2.4, t = i * 2.39996;
    o.globalAlpha = 1 / (i + 1);
    o.drawImage(small, Math.cos(t) * r, Math.sin(t) * r);
  }
  if (drawn.size > 4) drawn.clear();
  drawn.set(key, soft);
  return soft;
}
// A stem that droops from (px, py) at an angle, with leaves on alternate sides.
function branch(x: CanvasRenderingContext2D, px: number, py: number, angle: number, length: number, seed: number) {
  const r = (i: number) => { const t = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453; return t - Math.floor(t); };
  const n = Math.round(length / 0.036);
  let a = angle * RAD;
  for (let i = 0; i < n; i++) {
    const step = length / n, qx = px + Math.cos(a) * step, qy = py + Math.sin(a) * step;
    x.lineWidth = 0.012 * (1 - i / n) + 0.004; x.lineCap = 'round';
    x.beginPath(); x.moveTo(px, py); x.lineTo(qx, qy); x.stroke();
    const side = i % 2 ? 1 : -1, l = (0.12 + 0.08 * r(i)) * (1 - 0.3 * i / n), w = l * (0.23 + 0.07 * r(i + 50));
    x.save(); x.translate(qx, qy); x.rotate(a + side * (0.6 + 0.6 * r(i + 90)));
    x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(l * 0.4, -w * 1.5, l, 0); x.quadraticCurveTo(l * 0.4, w * 1.5, 0, 0); x.fill();
    x.restore();
    a -= 0.05 * (r(i + 7) - 0.2); px = qx; py = qy;
  }
}
