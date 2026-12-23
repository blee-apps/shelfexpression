// The Still Life layout: books standing and lying about on a plain surface, seen
// from above at an angle, one low lamp throwing long shadows. This file decides
// where each book goes; stillLifegl.ts draws the scene.
//
// The arrangements are ready-made (stillLifeSpots.ts), several for each number of
// books and image size. They're for average books, so once the real ones are in
// place they're nudged apart and sized to fill the space the text leaves.

import type { ShareBook, ShareSize } from './render';
import type { Wear } from '../wear';
import { backTextOf } from '../books';
import { glFacesFor, depthRatio, bookShape } from './book3d';
import { AJAR, cross, placer, settle, unit, type Box, type Size, type Spot, type Vec } from './stillLifeLayout';
import { SPOTS } from './stillLifeSpots';
import { LIGHTS, type StillLifeLight } from './stillLifeLights';
import { paintStillLife, type Sheet } from './stillLifegl';

// The book as sheets, standing on the surface.
type Faces = ReturnType<typeof glFacesFor>;
function sheets(f: Faces, b: Size, p: Spot): Sheet[] {
  const put = placer(b, p), out: Sheet[] = [];
  const hw = b.w / 2, hh = b.h / 2, hd = b.d / 2;
  // fn: a point on the sheet, from its top left corner (0, 0) as you face it.
  const sheet = (tex: Sheet['tex'], gloss: boolean, fn: (u: number, v: number) => Vec, nu = 1, into?: Sheet) => {
    const s = into ?? { tex, gloss, verts: [] };
    const point = (u: number, v: number) => {
      const o = put(fn(u, v)), a = put(fn(u + 0.02, v)), d = put(fn(u, v + 0.02));
      const n = unit(cross([d[0] - o[0], d[1] - o[1], d[2] - o[2]], [a[0] - o[0], a[1] - o[1], a[2] - o[2]]));
      return [...o, u, v, ...n];
    };
    for (let i = 0; i < nu; i++) {
      const A = point(i / nu, 0), B = point((i + 1) / nu, 0), C = point((i + 1) / nu, 1), E = point(i / nu, 1);
      s.verts.push(...A, ...B, ...C, ...A, ...C, ...E);
    }
    if (!into) out.push(s);
    return s;
  };
  // Paper and pages sit just inside the covers.
  const e = 0.004, t = 0.006;
  if (p.pose === 'ajar') {
    // Each cover and leaf leaves the spine straight, then curves away.
    const leaf = (z: number, a: number, len = 1) => (u: number, v: number): Vec =>
      [-hw + b.w * len * u * Math.cos(a * u), hh - b.h * v, z + b.w * len * Math.sin(a) * Math.pow(Math.max(0, u), 1.25)];
    sheet('front', true, leaf(hd, AJAR), 10);
    sheet('plain', false, (u, v) => leaf(-hd, -AJAR)(1 - u, v), 10);
    sheet('spine', true, (u, v) => [-hw, hh - b.h * v, -hd + b.d * u]);
    const N = 46;
    let pages: Sheet | undefined;
    for (let i = 1; i < N; i++) {
      const q = i / N * 2 - 1;
      const a = AJAR * (Math.sign(q) * Math.pow(Math.abs(q), 0.85) * 0.97 + Math.sin(i * 12.9) * 0.012);
      const l = leaf(hd * q, a, 0.985 + 0.003 * Math.sin(i * 7.7));
      pages = sheet('paper', false, (u, v) => { const r = l(u, v); return [r[0] + e, r[1] * 0.992, r[2]]; }, 8, pages);
    }
    return finish();
  }
  // Closed: the cover lifts a hair at its fore edge, as a paperback's does.
  const lift = p.pose === 'flat' ? 0.022 : 0.008, z1 = hd - 0.003;
  const top = (u: number) => hd + lift * Math.pow(Math.max(0, u), 3);
  sheet('front', true, (u, v) => [-hw + b.w * u, hh - b.h * v, top(u)], 10);
  sheet('paper', false, (u, v) => [-hw + e + (b.w - 2 * e) * u, hh - e - (b.h - 2 * e) * v, top(u) - 0.004], 10);
  sheet('plain', false, (u, v) => [hw - b.w * u, hh - b.h * v, -hd]);
  sheet('spine', true, (u, v) => [-hw, hh - b.h * v, -hd + b.d * u]);
  sheet('fore', false, (u, v) => [hw - t, hh - t - (b.h - 2 * t) * v, z1 - (z1 + hd) * u]);
  sheet('top', false, (u, v) => [-hw + e + (b.w - t - e) * u, hh - t, -hd + (z1 + hd) * v]);
  sheet('bottom', false, (u, v) => [-hw + e + (b.w - t - e) * u, -hh + t, z1 - (z1 + hd) * v]);
  sheet('paper', false, (u, v) => [-hw + e + (b.w - t - e) * u, hh - t - (b.h - 2 * t) * v, z1]);
  return finish();
  function finish() { for (const s of out) s.faces = f; return out; }
}

// --- The slide ------------------------------------------------------------------

const hash = (t: string) => { let h = 2166136261; for (const c of t) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

function sizeOf(b: ShareBook): Size {
  const r = b.img!.naturalWidth / b.img!.naturalHeight || 2 / 3;
  const tall = 1 + ((hash(b.title + '|' + b.author) % 1000) / 1000 - 0.5) * 0.09;
  const { w, h, wide } = bookShape(r, tall);
  return { w, h, d: Math.min(0.17, Math.max(0.05, wide * depthRatio(b.pages))) };
}

// Which arrangement these books get: always the same one for the same books,
// in any order, until they're shuffled.
export function arrangement(books: ShareBook[], size: ShareSize, mix: number): Spot[] {
  const sets = SPOTS[size][books.length - 1];
  const own = books.reduce((a, b) => (a + hash(b.title + '|' + b.author)) % 1000003, 0);
  return sets[(own + mix) % sets.length].map(([x, z, turn, pose]) => ({ x: x / 100, z: z / 100, turn, pose: (['flat', 'stand', 'ajar'] as const)[pose] }));
}

// The latest scene, kept so that typing a heading doesn't light it again.
let last: { key: string; imgs: (HTMLImageElement | null)[]; canvas: HTMLCanvasElement } | null = null;

// Draws the surface, the books and their shadows over the whole slide. box:
// where the books may go. False without WebGL.
export function drawStillLife(ctx: CanvasRenderingContext2D, all: ShareBook[], o: { size: ShareSize; wear: Wear; mix: number; light: StillLifeLight; scene: number; color: string; dark: boolean },
  box: Box, W: number, H: number): boolean {
  // Decorations sit this one out, as in Stack and Fan.
  const books = all.filter(b => !b.decor && b.img);
  if (!books.length) return false;
  const key = JSON.stringify([o, box, books.map(b => [b.title, b.author, b.pages])]);
  if (last && last.key === key && last.canvas.width && last.imgs.every((m, i) => m === books[i].img)) { ctx.drawImage(last.canvas, 0, 0); return true; }
  const sizes = books.map(sizeOf);
  const { cam, spots } = settle(arrangement(books, o.size, o.mix), sizes, box);
  // The spines and page edges are drawn at about the size they show.
  const px = books.length > 3 ? 320 : 480;
  const scene = books.flatMap((b, i) => sheets(
    glFacesFor(b.img!, sizes[i].w * px, sizes[i].h * px, sizes[i].d * px, { title: b.title, author: b.author, synopsis: backTextOf(b), wear: o.wear }),
    sizes[i], spots[i]));
  const feet = spots.flatMap((p, i) => {
    if (p.pose === 'flat') return [];
    const b = sizes[i], a = p.turn * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    return [p.x + s * b.d / 2, p.z + c * b.d / 2, c, s, b.w / 2, b.d / 2, p.pose === 'ajar' ? b.w * Math.sin(AJAR) : 0, 0];
  });
  const canvas = last?.canvas ?? document.createElement('canvas');
  last = null;
  canvas.width = W; canvas.height = H;
  if (!paintStillLife(canvas.getContext('2d')!, scene, feet, cam, LIGHTS[o.light], o.scene, o.color, o.dark, W, H)) return false;
  last = { key, imgs: books.map(b => b.img), canvas };
  ctx.drawImage(canvas, 0, 0);
  return true;
}
