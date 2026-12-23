// A paperback turning on the spot, drawn on a 2D canvas for Share Studio's
// video loops. Each face (cover, spine, back, fore edge) is drawn in thin
// vertical strips, each scaled for its distance, which gives true
// perspective without WebGL. The book turns about its own vertical center.

import { faceWearNow, drawEdgeWear, glossless, spineSource, type FaceWear, type Wear } from '../wear';
import { layoutBlurb, drawBlurb } from '../blurb';
import { spineStyle, type SpineStyle } from '../spineStyle';
import { drawBookGL, bookBounds, forgetTexture, type GLBookFaces } from './book3dgl';

const SANS = '"Scoutie Sans Variable", "Helvetica Neue", Arial, sans-serif';

// Same thickness as the open book on the site: 0.2 cm of covers plus
// 0.05 mm a page, over a 13 cm wide cover. Default 300 pages.
export const depthRatio = (pages?: number) => (0.2 + (pages && pages > 0 ? pages : 300) * 0.005) / 13;

// A book in 3D is the shape of its own cover, so nothing is stretched or
// cropped. tall: a paperback's height for it. A cover doesn't say how big its
// book is: wider than a paperback, it's taken to be shorter too, as square and
// landscape books usually are. Thickness goes by the pages, so d is measured on
// no more than a paperback's width (wide).
export function bookShape(ratio: number, tall: number) {
  const h = tall * Math.min(1, Math.sqrt(0.75 / ratio)), w = h * ratio;
  return { w, h, wide: Math.min(w, h * 0.68) };
}

type Faces = { wear?: FaceWear | null; spine: HTMLCanvasElement; back: HTMLCanvasElement; pages: HTMLCanvasElement; color: string; top?: HTMLCanvasElement; bottom?: HTMLCanvasElement };
const faceCache = new WeakMap<HTMLImageElement, Map<string, Faces>>();

// The spine's color: the cover's left edge, a touch darker (as on the site).
function spineColor(img: HTMLImageElement | HTMLCanvasElement) {
  const [w, h] = img instanceof HTMLImageElement ? [img.naturalWidth, img.naturalHeight] : [img.width, img.height];
  const c = document.createElement('canvas');
  c.width = 4; c.height = 64;
  const x = c.getContext('2d')!;
  x.drawImage(img, 0, 0, Math.max(1, w * 0.03), h, 0, 0, 4, 64);
  const d = x.getImageData(0, 0, 4, 64).data;
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
  const n = d.length / 4, k = 0.82;
  return `rgb(${Math.round(r / n * k)},${Math.round(g / n * k)},${Math.round(b / n * k)})`;
}
const inkFor = (rgb: string) => {
  const [r, g, b] = rgb.match(/\d+/g)!.map(Number);
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? 'rgba(20,20,20,0.85)' : 'rgba(255,255,255,0.9)';
};


const SERIF = '"DM Serif Text", Georgia, serif';

function drawSpineText(s: CanvasRenderingContext2D, W: number, H: number, title: string, author: string, ink: string, style: SpineStyle) {
  s.save();
  // Along the spine, reading top to bottom: x runs down its length, y across.
  s.translate(W / 2, H / 2); s.rotate(Math.PI / 2);
  s.textBaseline = 'middle';
  s.fillStyle = ink;
  const S = 2;
  const space = (px: number) => { if ('letterSpacing' in s) (s as any).letterSpacing = `${px}px`; };
  if (style === 'sans') {
    const L = H * 0.86;
    let size = Math.min(W * 0.42, 28 * S);
    s.font = `600 ${size}px ${SANS}`;
    const gap = size * 0.9;
    const tw = s.measureText(title).width;
    s.font = `400 ${size}px ${SANS}`;
    const aw = author ? s.measureText(author).width : 0;
    const total = tw + (author ? gap + aw : 0);
    if (total > L) size *= L / total;
    const k = size / Math.min(W * 0.42, 28 * S);
    const x0 = -(tw + (author ? gap + aw : 0)) * k / 2;
    s.font = `600 ${size}px ${SANS}`; s.fillText(title, x0, 0);
    if (author) { s.globalAlpha = 0.75; s.font = `400 ${size}px ${SANS}`; s.fillText(author, x0 + (tw + gap) * k, 0); }
    s.restore();
    return;
  }
  // The author at the foot, in small spaced capitals.
  const end = H / 2 - H * 0.05;
  let as = Math.min(W * 0.3, 18 * S);
  const auth = author.toUpperCase();
  s.font = `500 ${as}px ${SANS}`; space(as * 0.12);
  let aw = auth ? s.measureText(auth).width : 0;
  const maxA = H * 0.34;
  if (aw > maxA) { as *= maxA / aw; s.font = `500 ${as}px ${SANS}`; space(as * 0.12); aw = s.measureText(auth).width; }
  if (auth) { s.globalAlpha = 0.8; s.textAlign = 'right'; s.fillText(auth, end, 0); s.globalAlpha = 1; }
  space(0);
  const start = -H / 2 + H * 0.06, room = end - (auth ? aw + H * 0.06 : 0) - start;
  if (style === 'serif') {
    // The title from the top, in the serif.
    let ts = Math.min(W * 0.5, 32 * S);
    s.font = `400 ${ts}px ${SERIF}`;
    const tw = s.measureText(title).width;
    if (tw > room) { ts *= room / tw; s.font = `400 ${ts}px ${SERIF}`; }
    s.textAlign = 'left';
    s.fillText(title, start, ts * 0.04);
  } else {
    // Spaced capitals from the top; one thin rule before the author.
    const t = title.toUpperCase();
    let ts = Math.min(W * 0.36, 22 * S);
    const fit = () => { s.font = `600 ${ts}px ${SANS}`; space(ts * 0.18); return s.measureText(t).width; };
    let tw = fit();
    const inner = room - H * 0.04;
    if (tw > inner) { ts *= inner / tw; tw = fit(); }
    s.textAlign = 'left';
    s.fillText(t, start, 0);
    space(0);
    if (auth) {
      const r = Math.max(1, W * 0.04), half = W * 0.32;
      s.globalAlpha = 0.6;
      s.fillRect(end - aw - H * 0.03 - r / 2, -half, r, half * 2);
    }
  }
  s.restore();
}

function makeFaces(img: HTMLImageElement, title: string, author: string, w: number, h: number, d: number, wear?: FaceWear | null, synopsis = '', wearOf?: Wear): Faces {
  const color = spineColor(spineSource(img));
  const S = 2; // draw faces at twice size so strips stay sharp
  // Spine: title then author, reading top to bottom, shrunk to fit.
  const spine = document.createElement('canvas');
  spine.width = Math.max(4, Math.round(d * S)); spine.height = Math.round(h * S);
  const s = spine.getContext('2d')!;
  s.fillStyle = color; s.fillRect(0, 0, spine.width, spine.height);
  drawSpineText(s, spine.width, spine.height, title, author, inkFor(color), spineStyle(title, author));
  // Spine wear: creases down its length, scuffed ends (as on the site).
  if (wear?.spine) { s.globalAlpha = wear.strength; s.drawImage(wear.spine, 0, 0, spine.width, spine.height); s.globalAlpha = 1; }
  // Back: a darker shade of the spine, with a small white barcode panel.
  const back = document.createElement('canvas');
  back.width = Math.round(w * S); back.height = Math.round(h * S);
  const b = back.getContext('2d')!;
  b.fillStyle = color; b.fillRect(0, 0, back.width, back.height);
  b.fillStyle = 'rgba(0,0,0,0.28)'; b.fillRect(0, 0, back.width, back.height);
  // The synopsis, set like a blurb (under the wear, so creases cross it).
  const blurb = layoutBlurb(synopsis, back.width, back.height);
  if (blurb) {
    const [r, g, bl] = color.match(/\d+/g)!.map(v => Number(v) * 0.72);
    drawBlurb(b, blurb, r * 0.299 + g * 0.587 + bl * 0.114 > 118 ? 'rgba(20,20,20,0.78)' : 'rgba(255,255,255,0.82)');
  }
  const bw = back.width * 0.34, bh = bw * 0.42, bx = back.width * 0.58, by = back.height * 0.95 - bh;
  b.fillStyle = '#fff'; b.fillRect(bx, by, bw, bh);
  b.fillStyle = '#111';
  let seed = title.length * 31 + 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // Back wear: the cover's own, mirrored, so its creases run along the spine
  // (on the right as you look at the back) and its worn corners sit at the
  // fore edge. Drawn under the barcode sticker, like the site.
  if (wear?.overlay || wear?.mask) {
    b.save(); b.translate(back.width, 0); b.scale(-1, 1);
    b.globalCompositeOperation = 'saturation'; b.globalAlpha = wear.fade; b.fillStyle = '#808080'; b.fillRect(0, 0, back.width, back.height);
    b.globalCompositeOperation = 'source-over';
    if (wear.overlay) { b.globalAlpha = wear.strength; b.drawImage(wear.overlay, 0, 0, back.width, back.height); }
    b.restore();
    b.fillStyle = '#fff'; b.fillRect(bx, by, bw, bh);
    b.fillStyle = '#111';
  }
  for (let x = bx + bw * 0.06; x < bx + bw * 0.94;) { const lw = 1 + Math.floor(rnd() * 3) * S; if (rnd() > 0.45) b.fillRect(x, by + bh * 0.1, lw, bh * 0.66); x += lw + S; }
  if (wear?.mask) {
    b.save(); b.translate(back.width, 0); b.scale(-1, 1);
    b.globalCompositeOperation = 'destination-in'; b.drawImage(wear.mask, 0, 0, back.width, back.height);
    b.restore();
  }
  // Fore edge: cream pages with faint, unevenly spaced lines.
  const pages = document.createElement('canvas');
  const ph = wear ? Math.max(8, Math.round(h * S)) : 8;
  pages.width = Math.max(4, Math.round(d * S)); pages.height = ph;
  const p = pages.getContext('2d')!;
  const g = p.createLinearGradient(0, 0, pages.width, 0);
  g.addColorStop(0, '#efe7d5'); g.addColorStop(1, '#e6ddc8');
  p.fillStyle = g; p.fillRect(0, 0, pages.width, ph);
  p.fillStyle = 'rgba(110,92,64,0.12)';
  for (let x = 1 + rnd() * 2; x < pages.width - 1; x += 1.5 + rnd() * 3) p.fillRect(x, 0, 0.8, ph);
  // The page edges age with the cover (same drawing as the site's).
  if (wear && wearOf) { p.save(); p.translate(pages.width, 0); p.rotate(Math.PI / 2); drawEdgeWear(p, ph, pages.width, title, author, wearOf, 'fore'); p.restore(); }
  return { spine, back, pages, color, wear };
}

// The top and bottom page edges, for the book in 3D: cream, with faint lines
// running along the cover (each page's edge), aged like the fore edge. Seen
// from above with the cover nearest you, so the lines run left to right.
function makeEnds(w: number, d: number, title: string, author: string, wearOf?: Wear) {
  const S = 2;
  const make = (face: 'top' | 'bottom') => {
    const c = document.createElement('canvas');
    c.width = Math.max(8, Math.round(w * S)); c.height = Math.max(4, Math.round(d * S));
    const p = c.getContext('2d')!;
    const g = p.createLinearGradient(0, 0, 0, c.height);
    g.addColorStop(0, '#efe7d5'); g.addColorStop(1, '#e6ddc8');
    p.fillStyle = g; p.fillRect(0, 0, c.width, c.height);
    let seed = title.length * 17 + (face === 'top' ? 3 : 11);
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    p.fillStyle = 'rgba(110,92,64,0.12)';
    for (let y = 1 + rnd() * 2; y < c.height - 1; y += 1.5 + rnd() * 3) p.fillRect(0, y, c.width, 0.8);
    if (wearOf && wearOf !== 'new') drawEdgeWear(p, c.width, c.height, title, author, wearOf, face);
    return c;
  };
  return { top: make('top'), bottom: make('bottom') };
}

// Draws the book turned `deg` degrees (0 = cover facing forward; positive
// turns the spine toward the viewer). (x, y, w, h) is where the flat cover
// would sit; the book turns about that box's vertical center line.
// The faces of a book in 3D (spine, back, page edges), made once and kept
// for each cover at its size and wear.
function facesFor(img: HTMLImageElement, w: number, h: number, d: number,
  opts: { title?: string; author?: string; synopsis?: string; wear?: Wear }): Faces {
  // The spine and back take the book's wear once it's ready (until then, plain).
  const fw = opts.wear && opts.wear !== 'new' && img.naturalWidth
    ? faceWearNow(opts.title || '', opts.author || '', img.naturalWidth / img.naturalHeight, opts.wear) : null;
  const key = `${Math.round(w)}|${Math.round(h)}|${Math.round(d)}|${opts.title}|${fw ? opts.wear : 'plain'}|${opts.synopsis ? opts.synopsis.length : 0}`;
  let m = faceCache.get(img); if (!m) faceCache.set(img, m = new Map());
  let f = m.get(key);
  // Only the latest two sets of faces per cover are kept (a size or wear
  // change makes new ones); older ones are let go at once, canvases emptied,
  // since Safari is slow to free canvas memory on its own.
  if (!f && m.size >= 2) {
    const [k0, old] = m.entries().next().value as [string, Faces];
    m.delete(k0);
    for (const c of [old.spine, old.back, old.pages, old.top, old.bottom]) if (c) { forgetTexture(c); c.width = c.height = 0; }
  }
  if (!f) m.set(key, f = makeFaces(img, opts.title || '', opts.author || '', w, h, d, fw, opts.synopsis, fw ? opts.wear : undefined));
  if (!f.top) Object.assign(f, makeEnds(w, d, opts.title || '', opts.author || '', fw ? opts.wear : undefined));
  return f;
}

// The six faces for the 3D drawing (the cover is the picture itself).
export function glFacesFor(img: HTMLImageElement, w: number, h: number, d: number,
  opts: { title?: string; author?: string; synopsis?: string; wear?: Wear }): GLBookFaces & { color: string } {
  const f = facesFor(img, w, h, d, opts);
  return { front: glossless(img, h, opts.wear), back: f.back, spine: f.spine, fore: f.pages, top: f.top!, bottom: f.bottom!, wear: f.wear, color: f.color };
}

// Draws the book turned `deg` degrees (0 = cover facing forward; positive
// turns the spine toward the viewer). (x, y, w, h) is where the flat cover
// would sit; the book turns about that box's vertical center line.
export function drawBook3D(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number,
  deg: number, opts: { pages?: number; title?: string; author?: string; synopsis?: string; shadow?: number; wear?: Wear; tilt?: number } = {}) {
  const d = Math.max(4, w * depthRatio(opts.pages));
  const f = facesFor(img, w, h, d, opts);

  const D = h * 3.2;                 // camera distance: a gentle perspective
  // In true 3D when the device can (both axes); otherwise the strip drawing,
  // which turns left and right only.
  const tilt = opts.tilt ?? 0;
  if (opts.shadow) {
    const bb = bookBounds(x + w / 2, y + h / 2, w, h, d, deg, tilt, D);
    ctx.save();
    ctx.shadowColor = `rgba(0,0,0,${opts.shadow})`;
    ctx.shadowBlur = Math.max(10, w * 0.09);
    ctx.shadowOffsetY = Math.max(4, w * 0.035);
    ctx.shadowOffsetX = 10000;
    ctx.fillStyle = '#000';
    // Under the book's outline as you see it, pulled in a little.
    const mx = (bb.x0 + bb.x1) / 2, my = (bb.y0 + bb.y1) / 2;
    const k = (v: number, m: number) => m + (v - m) * 0.985;
    ctx.beginPath();
    bb.outline.forEach(([px, py], i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, k(px, mx) - 10000, k(py, my)));
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  if (drawBookGL(ctx, glFacesFor(img, w, h, d, opts), x, y, w, h, d, deg, tilt, D)) return;

  const th = (deg * Math.PI) / 180, cos = Math.cos(th), sin = Math.sin(th);                 // camera distance: a gentle perspective
  const cx = x + w / 2, cy = y + h / 2;
  // 3D point (px, pz) at the book's mid height, rotated about Y and projected.
  const proj = (px: number, pz: number) => {
    const rx = px * cos - pz * sin;   // positive deg brings the left (spine) side forward
    const rz = px * sin + pz * cos;
    const s = D / (D - rz);
    return { X: cx + rx * s, s, z: rz };
  };
  const hw = w / 2, hd = d / 2;
  // Each face: its two horizontal end points (left to right as seen when it
  // faces you), its texture, and its outward normal before turning.
  const faces = [
    { a: [-hw, hd], b: [hw, hd], tex: img as CanvasImageSource, tw: img.naturalWidth, th: img.naturalHeight, n: [0, 1] },
    { a: [hw, -hd], b: [-hw, -hd], tex: f.back, tw: f.back.width, th: f.back.height, n: [0, -1] },
    { a: [-hw, -hd], b: [-hw, hd], tex: f.spine, tw: f.spine.width, th: f.spine.height, n: [-1, 0] },
    { a: [hw, hd], b: [hw, -hd], tex: f.pages, tw: f.pages.width, th: f.pages.height, n: [1, 0] },
  ].map(fc => {
    const nz = fc.n[0] * sin + fc.n[1] * cos;            // normal's z after turning
    const mid = proj((fc.a[0] + fc.b[0]) / 2, (fc.a[1] + fc.b[1]) / 2);
    return { ...fc, nz, depth: mid.z };
  }).filter(fc => fc.nz > 0.001).sort((p, q) => p.depth - q.depth);

  ctx.save();
  ctx.imageSmoothingQuality = 'high';
  for (const fc of faces) {
    const A = proj(fc.a[0], fc.a[1]), B = proj(fc.b[0], fc.b[1]);
    const span = Math.abs(B.X - A.X);
    const n = Math.max(1, Math.min(400, Math.ceil(span / 1.5)));
    // Light: faces turned away from the viewer get a little darker.
    const shade = 0.55 * (1 - fc.nz);
    for (let i = 0; i < n; i++) {
      const u0 = i / n, u1 = (i + 1) / n;
      const P0 = proj(fc.a[0] + (fc.b[0] - fc.a[0]) * u0, fc.a[1] + (fc.b[1] - fc.a[1]) * u0);
      const P1 = proj(fc.a[0] + (fc.b[0] - fc.a[0]) * u1, fc.a[1] + (fc.b[1] - fc.a[1]) * u1);
      const s = (P0.s + P1.s) / 2;
      const sh = h * s, sy = cy - sh / 2;
      const x0 = Math.min(P0.X, P1.X), x1 = Math.max(P0.X, P1.X);
      // +0.6px overlap hides seams between strips.
      ctx.drawImage(fc.tex, fc.tw * u0, 0, Math.max(1, fc.tw * (u1 - u0)), fc.th, x0, sy, x1 - x0 + 0.6, sh);
    }
    if (shade > 0.01) {
      ctx.fillStyle = `rgba(0,0,0,${shade.toFixed(3)})`;
      const sa = h * A.s, sb = h * B.s;
      ctx.beginPath();
      ctx.moveTo(A.X, cy - sa / 2); ctx.lineTo(B.X, cy - sb / 2); ctx.lineTo(B.X, cy + sb / 2); ctx.lineTo(A.X, cy + sa / 2);
      ctx.closePath(); ctx.fill();
    }
  }
  ctx.restore();
}

// The video motion: a full turn every 5 s, still in between, three turns
// in 15 s (still 1.5 s, turn 1.6 s, still 1.9 s). Instagram doesn't loop
// video posts, so it starts and ends with the cover facing forward, and the
// first frame makes a clean thumbnail. A continuously turning version was
// tried and dropped: it pulls the eye away from the text below.
const easeInOut = (u: number) => u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
export const TWIRL = {
  seconds: 15,
  // Negative: the cover swings right, so the spine (title and author) comes
  // round first, then the back, then the page edges.
  angle: (t: number) => -360 * easeInOut(Math.min(1, Math.max(0, ((t % 5) - 1.5) / 1.6))),
};

// The part of a slide a turning book (and its shadow) can ever cover, so each
// frame only needs to restore that much of the slide under it.
export function bookArea(spot: { x: number; y: number; w: number; h: number }, W: number, H: number) {
  const x0 = Math.max(0, Math.floor(spot.x - spot.w * 0.4)), x1 = Math.min(W, Math.ceil(spot.x + spot.w * 1.4));
  const y0 = Math.max(0, Math.floor(spot.y - spot.h * 0.18)), y1 = Math.min(H, Math.ceil(spot.y + spot.h * 1.25));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
