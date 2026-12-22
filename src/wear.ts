// Wear: how used a cover looks, from straight off the shop's table to read
// many times.
//
// New has no wear: its cover is finished like a real paperback fresh from the
// printer, with nothing distressed about it (see "New books" below).
//
// The wear comes in parts (spine creases, edges, surface, corners, a ring
// stain), cut from photos of worn paperbacks: black where it darkens a crease,
// pale paper where ink has rubbed off. Each book gets its own mix of parts,
// picked from its title and author so it always looks the same, put together
// into one overlay and laid over the cover at the level's strength, with a
// slight fading of the cover's color.

import { laminateFlat } from './laminate';

export type Wear = 'new' | 'light' | 'heavy';
export const WEAR_OPTIONS: { value: Wear; label: string }[] = [
  { value: 'new', label: 'New' }, { value: 'light', label: 'Light' }, { value: 'heavy', label: 'Well-loved' },
];
export const isWear = (v: unknown): v is Wear => v === 'new' || v === 'light' || v === 'heavy';

// strength: how strongly the wear shows. fade: how much the cover's color
// fades. stain: whether ring stains can appear. cut: how big a bite the worn
// corners take out of the cover (1 = the full worn corner).
type Level = { strength: number; fade: number; stain: boolean; cut: number };
const LEVEL: Record<Exclude<Wear, 'new'>, Level> = {
  light: { strength: 0.3, fade: 0.05, stain: false, cut: 0.5 },
  heavy: { strength: 1, fade: 0.25, stain: true, cut: 1 },
};

export const wearLevel = (w: Wear) => (w === 'new' ? null : LEVEL[w]);

// The parts, each a piece of a 400 x 600 cover: [x, y, width, height].
// Corners are all drawn as the top-right one; turned upside down they're the
// bottom-right. The spine side (left) is never turned. Each corner has a
// matching cut (cut-N): the bit of cover that corner has worn away, which is
// cut out of the cover itself so no crisp printed corner shows past it.
const SIZE = { w: 400, h: 600 };
const BOX: Record<string, [number, number, number, number]> = {"cut-1": [352, 0, 48, 48], "cut-2": [352, 0, 48, 48], "cut-3": [352, 0, 48, 48], "cut-4": [352, 0, 48, 48], "cut-5": [352, 0, 48, 48], "cut-6": [352, 0, 48, 48], "spine-1": [0, 0, 85, 600], "spine-2": [0, 0, 85, 600], "spine-3": [0, 0, 85, 600], "spine-4": [0, 0, 84, 600], "edge-1": [60, 0, 340, 600], "corner-1": [266, 0, 134, 134], "corner-2": [265, 0, 135, 136], "surface-1": [52, 13, 337, 577], "edge-2": [60, 0, 340, 600], "corner-3": [264, 0, 136, 134], "corner-4": [264, 0, 136, 136], "surface-2": [52, 12, 337, 578], "edge-3": [60, 0, 340, 600], "corner-5": [268, 0, 132, 134], "corner-6": [264, 0, 136, 136], "surface-3": [51, 13, 338, 577], "stain-1": [128, 326, 250, 251]};
const COUNT = { spine: 4, edge: 3, surface: 3, corner: 6 };

// A small seeded random generator, so a book's wear never changes.
const rng = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
};

type Part = { name: string; flip: boolean };
// Which parts a book gets: a spine, edges, surface, a top and a bottom
// corner, and now and then a ring stain. About 15,000 combinations.
export function wearParts(title: string, author: string): Part[] {
  const r = rng(`${title.toLowerCase()}|${author.toLowerCase()}`);
  const pick = (n: number) => 1 + Math.floor(r() * n);
  const parts: Part[] = [
    { name: `surface-${pick(COUNT.surface)}`, flip: r() < 0.5 },
    { name: `edge-${pick(COUNT.edge)}`, flip: r() < 0.5 },
    { name: `spine-${pick(COUNT.spine)}`, flip: false },
    { name: `corner-${pick(COUNT.corner)}`, flip: false },
    { name: `corner-${pick(COUNT.corner)}`, flip: true },
  ];
  if (r() < 0.2) parts.push({ name: 'stain-1', flip: r() < 0.5 });
  return parts;
}

// --- Making the overlay ------------------------------------------------------

const images = new Map<string, Promise<HTMLImageElement | null>>();
const loadImg = (src: string) => {
  let p = images.get(src);
  if (!p) {
    p = new Promise(resolve => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
    images.set(src, p);
  }
  return p;
};

// One book's wear, put together for its cover's own shape: a transparent
// overlay (so the shelf only ever lays one layer over a cover) and a mask that
// cuts away the worn corners. Both are blob URLs.
//
// The parts are drawn for a 400 x 600 cover and then fitted, not stretched:
// corners and the ring stain keep their shape, the spine and edges keep their
// width, and only the open middle stretches to a taller or squatter cover.
export type WearArt = { overlay: string; mask: string };
const arts = new Map<string, Promise<WearArt | null>>();
const shapeOf = (aspect: number) => {
  const a = Number.isFinite(aspect) && aspect > 0 ? Math.min(1.25, Math.max(0.4, aspect)) : 2 / 3;
  return { w: SIZE.w, h: Math.round(SIZE.w / a) };
};
const toUrl = (c: HTMLCanvasElement) => new Promise<string | null>(r => c.toBlob(b => r(b ? URL.createObjectURL(b) : null), 'image/png'));

function drawPart(x: CanvasRenderingContext2D, img: HTMLImageElement, name: string, flip: boolean, h: number, cut = 1) {
  const b = BOX[name];
  if (!b) return;
  const [bx, by, bw, bh] = b;
  const k = h / SIZE.h;
  x.save();
  if (flip) { x.translate(0, h); x.scale(1, -1); }
  const kind = name.split('-')[0];
  if (kind === 'cut') {
    x.drawImage(img, bx + bw * (1 - cut), by, bw * cut, bh * cut); // a smaller bite, still in the corner
  } else if (kind === 'corner') {
    x.drawImage(img, bx, by, bw, bh); // pinned to the corner, never resized
  } else if (kind === 'stain') {
    const cy = (by + bh / 2) * k;
    x.drawImage(img, bx, cy - bh / 2, bw, bh);
  } else if (kind === 'edge' && h >= 120) {
    // Top and bottom strips as they are; only the middle stretches.
    const sw = img.naturalWidth, sh = img.naturalHeight, s = sh / bh, e = 48;
    x.drawImage(img, 0, 0, sw, e * s, bx, by, bw, e);
    x.drawImage(img, 0, e * s, sw, sh - 2 * e * s, bx, by + e, bw, h - 2 * e);
    x.drawImage(img, 0, sh - e * s, sw, e * s, bx, h - e, bw, e);
  } else {
    x.drawImage(img, bx, by * k, bw, bh * k);
  }
  x.restore();
}

export function wearArt(title: string, author: string, aspect: number, wear: Wear = 'heavy'): Promise<WearArt | null> {
  const lv = wearLevel(wear) ?? LEVEL.heavy;
  const { w, h } = shapeOf(aspect);
  const key = `${title.toLowerCase()}|${author.toLowerCase()}|${h}|${wear}`;
  let p = arts.get(key);
  if (!p) {
    p = (async () => {
      const parts = wearParts(title, author).filter(pt => lv.stain || !pt.name.startsWith('stain'));
      const cuts = parts.filter(pt => pt.name.startsWith('corner-')).map(pt => ({ name: pt.name.replace('corner', 'cut'), flip: pt.flip }));
      const [imgs, cutImgs] = await Promise.all([
        Promise.all(parts.map(pt => loadImg(`/wear/${pt.name}.webp`))),
        Promise.all(cuts.map(pt => loadImg(`/wear/${pt.name}.webp`))),
      ]);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const x = c.getContext('2d');
      if (!x) return null;
      parts.forEach((pt, i) => { const img = imgs[i]; if (img) drawPart(x, img, pt.name, pt.flip, h); });
      const m = document.createElement('canvas');
      m.width = w; m.height = h;
      const mx = m.getContext('2d');
      if (!mx) return null;
      mx.fillStyle = '#fff';
      mx.fillRect(0, 0, w, h);
      mx.globalCompositeOperation = 'destination-out';
      cuts.forEach((pt, i) => { const img = cutImgs[i]; if (img) drawPart(mx, img, pt.name, pt.flip, h, lv.cut); });
      const [overlay, mask] = await Promise.all([toUrl(c), toUrl(m)]);
      return overlay && mask ? { overlay, mask } : null;
    })();
    arts.set(key, p);
  }
  return p;
}

// --- Share images ----------------------------------------------------------

// --- New books ---

// The marks of a freshly made paperback, drawn over a cover: the card rolling
// into the spine, and the clean cut of the other three edges. No line runs
// beside the spine on purpose: a fold there reads as a hardcover's groove.
function finishEdges(x: CanvasRenderingContext2D, w: number, h: number) {
  const u = h / 1200;
  x.save();
  x.globalCompositeOperation = 'source-atop';
  const roll = w * 0.031;
  const g = x.createLinearGradient(0, 0, roll, 0);
  g.addColorStop(0, 'rgba(0,0,0,0.153)'); g.addColorStop(0.35, 'rgba(0,0,0,0.045)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, roll, h);
  x.fillStyle = 'rgba(255,255,255,0.336)'; x.fillRect(0, 0, w, 3 * u);
  x.fillStyle = 'rgba(0,0,0,0.176)'; x.fillRect(w - 3 * u, 0, 3 * u, h); x.fillRect(0, h - 4 * u, w, 4 * u);
  x.restore();
}

// Small covers are drawn bigger first (at least `min` tall), so the fine edges
// stay fine.
function newCanvas(img: HTMLImageElement, min = 900) {
  const h = Math.min(1200, Math.max(Math.round(min), img.naturalHeight)), w = Math.round(h * img.naturalWidth / img.naturalHeight);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d')!;
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, 0, 0, w, h);
  finishEdges(x, w, h);
  return { c, x };
}

// Finished covers have their gloss drawn in, lit as they lie flat. In 3D the
// light is worked out as the book turns, so a book there needs the same cover
// without it. These remember what each finished cover was made from.
const newFrom = new WeakMap<HTMLImageElement, HTMLImageElement>();
const wornFrom = new WeakMap<HTMLImageElement, { img: HTMLImageElement; art: FaceWear }>();
const bare = new WeakMap<HTMLImageElement, HTMLCanvasElement>();
// A cover without its gloss, for a book drawn h pixels tall: from a finished
// cover, or a New book's plain one. Made the first time it's wanted.
export function glossless(img: HTMLImageElement, h: number, wear?: Wear): HTMLImageElement | HTMLCanvasElement {
  const worn = wornFrom.get(img), src = newFrom.get(img) ?? img;
  if (!worn && src === img && wear !== 'new') return img; // not finished (yet)
  let c = bare.get(src);
  if (!c) bare.set(src, c = worn ? wornCanvas(worn.img, worn.art, false) : newCanvas(src, Math.min(900, h * 1.5)).c);
  return c;
}
// The cover a spine takes its color from: no gloss, and none of the shading
// New adds along the spine.
export const spineSource = (img: HTMLImageElement) => newFrom.get(img) ?? glossless(img, 0);

const fresh = new WeakMap<HTMLImageElement, Promise<HTMLImageElement>>();
function newCover(img: HTMLImageElement): Promise<HTMLImageElement> {
  let p = fresh.get(img);
  if (!p) {
    p = (async () => {
      try {
        const { c, x } = newCanvas(img);
        laminateFlat(x, c.width, c.height);
        const blob = await new Promise<Blob | null>(r => c.toBlob(r, 'image/png'));
        c.width = c.height = 0;
        if (!blob) return img;
        const out = new Image();
        out.src = URL.createObjectURL(blob);
        await out.decode();
        newFrom.set(out, img);
        return out;
      } catch {
        return img; // e.g. a cover from a site that doesn't allow it
      }
    })();
    fresh.set(img, p);
  }
  return p;
}

// --- Worn books ---

// A cover with its wear, and with or without its gloss.
function wornCanvas(img: HTMLImageElement, art: FaceWear, gloss: boolean) {
  const scale = Math.min(1, 1200 / img.naturalHeight);
  const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d')!;
  x.drawImage(img, 0, 0, w, h);
  // Faded color.
  x.globalCompositeOperation = 'saturation';
  x.globalAlpha = art.fade;
  x.fillStyle = '#808080';
  x.fillRect(0, 0, w, h);
  // The gloss goes under the wear: creases and rubbed patches don't shine.
  x.globalAlpha = 1;
  if (gloss) laminateFlat(x, w, h);
  x.globalCompositeOperation = 'source-over';
  x.globalAlpha = art.strength;
  if (art.overlay) x.drawImage(art.overlay, 0, 0, w, h);
  x.globalAlpha = 1;
  // Cut the worn corners away (PNG, so they stay see-through).
  if (art.mask) {
    x.globalCompositeOperation = 'destination-in';
    x.drawImage(art.mask, 0, 0, w, h);
  }
  return c;
}

// A copy of a cover at a wear level, as an image the share renderer can draw
// like any other.
const baked = new Map<string, Promise<HTMLImageElement>>();
export function wornCover(img: HTMLImageElement, title: string, author: string, wear: Wear): Promise<HTMLImageElement> {
  if (!img.naturalWidth) return Promise.resolve(img);
  const lv = wearLevel(wear);
  if (!lv) return newCover(img);
  const key = `${img.src}|${title}|${author}|${wear}`;
  let p = baked.get(key);
  if (!p) {
    p = (async () => {
      const art = await loadFaceWear(title, author, img.naturalWidth / img.naturalHeight, wear)
        ?? { overlay: null, mask: null, spine: null, strength: lv.strength, fade: lv.fade };
      try {
        const c = wornCanvas(img, art, true);
        const blob = await new Promise<Blob | null>(r => c.toBlob(r, 'image/png'));
        c.width = c.height = 0;
        if (!blob) return img;
        const out = new Image();
        out.src = URL.createObjectURL(blob);
        await out.decode();
        wornFrom.set(out, { img, art });
        return out;
      } catch {
        return img; // e.g. a cover from a site that doesn't allow it
      }
    })();
    baked.set(key, p);
  }
  return p;
}

// --- Spine ------------------------------------------------------------------

// The open book's spine: the creases and rubbing from the hinge strip of one of
// the spine parts (a different pick from the cover's), squeezed onto the spine,
// plus scuffed paler ends at the head and tail where a spine wears first.
// Drawn tall and narrow; the spine face stretches it to fit.
const SPINE = { w: 44, h: 600 };
const spines = new Map<string, Promise<string | null>>();
export function spineWear(title: string, author: string, wear: Wear = 'heavy'): Promise<string | null> {
  const lv = wearLevel(wear) ?? LEVEL.heavy;
  const key = `${title.toLowerCase()}|${author.toLowerCase()}|${wear}`;
  let p = spines.get(key);
  if (!p) {
    p = (async () => {
      const r = rng(`${title.toLowerCase()}|${author.toLowerCase()}|spine`);
      const img = await loadImg(`/wear/spine-${1 + Math.floor(r() * COUNT.spine)}.webp`);
      const c = document.createElement('canvas');
      c.width = SPINE.w; c.height = SPINE.h;
      const x = c.getContext('2d');
      if (!x) return null;
      if (img) {
        // The left 44 of the part's 85 is the folded strip with the long creases.
        const flip = r() < 0.5;
        x.save();
        if (flip) { x.translate(0, SPINE.h); x.scale(1, -1); }
        x.drawImage(img, 0, 0, 44 * (img.naturalWidth / 85), img.naturalHeight, 0, 0, SPINE.w, SPINE.h);
        x.restore();
      }
      // Head and tail: rubbed through to pale paper, worst right at the end.
      const rub = (y0: number, dir: 1 | -1) => {
        const reach = 10 + r() * 14;
        for (let i = 0; i < 260; i++) {
          const d = Math.pow(r(), 2.2) * reach;
          const y = y0 + dir * d;
          const a = (1 - d / reach) * (0.25 + r() * 0.55) * (lv.stain ? 1 : 0.6);
          x.fillStyle = `rgba(238,230,214,${a.toFixed(3)})`;
          x.fillRect(r() * SPINE.w, y - 0.5, 1 + r() * 4, 0.6 + r() * 1.4);
        }
        // A thin worn line right along the end.
        x.fillStyle = 'rgba(238,230,214,0.55)';
        x.fillRect(0, dir === 1 ? 0 : SPINE.h - 2, SPINE.w, 2);
      };
      rub(0, 1);
      rub(SPINE.h, -1);
      return toUrl(c);
    })();
    spines.set(key, p);
  }
  return p;
}

// --- Share video: the turning book's spine and back ----------------------------

// The pieces a turning book in a share video needs, as loaded images: the
// cover's wear (overlay and corner mask, for the back, mirrored) and the
// spine's. Kept once ready, so each video frame can draw them at once.
export type FaceWear = { overlay: HTMLImageElement | null; mask: HTMLImageElement | null; spine: HTMLImageElement | null; strength: number; fade: number };
const faceWear = new Map<string, FaceWear | null>();
const faceWearP = new Map<string, Promise<FaceWear | null>>();
const fwKey = (title: string, author: string, aspect: number, wear: Wear) => `${title.toLowerCase()}|${author.toLowerCase()}|${aspect.toFixed(3)}|${wear}`;
export function faceWearNow(title: string, author: string, aspect: number, wear: Wear): FaceWear | null | undefined {
  if (wear === 'new') return null;
  const k = fwKey(title, author, aspect, wear);
  if (!faceWear.has(k)) void loadFaceWear(title, author, aspect, wear);
  return faceWear.get(k);
}
export function loadFaceWear(title: string, author: string, aspect: number, wear: Wear): Promise<FaceWear | null> {
  const lv = wearLevel(wear);
  if (!lv) return Promise.resolve(null);
  const k = fwKey(title, author, aspect, wear);
  let p = faceWearP.get(k);
  if (!p) {
    p = (async () => {
      const [art, spineUrl] = await Promise.all([wearArt(title, author, aspect, wear), spineWear(title, author, wear)]);
      const [overlay, mask, spine] = await Promise.all([
        art ? loadImg(art.overlay) : null, art ? loadImg(art.mask) : null, spineUrl ? loadImg(spineUrl) : null,
      ]);
      const f: FaceWear = { overlay, mask, spine, strength: lv.strength, fade: lv.fade };
      faceWear.set(k, f);
      return f;
    })().catch(() => { faceWear.set(k, null); return null; });
    faceWearP.set(k, p);
  }
  return p;
}

// ---------------------------------------------------------------------------
// Page edges: the paper block (fore edge, top and bottom) ages with the cover.
// Drawn in code, seeded by the book, so a copy always looks the same and no
// image files ship. Light: warmer paper, dust on top, a touch of thumb grime
// at the fore edge's corners. Well Loved: yellowed toward the outer edges,
// thumb grime mid-edge, foxing spots, uneven page lines, and on books whose
// cover has a ring stain, a faint water tide.
// The canvas runs `len` along the edge and `dep` across the page block.
export type EdgeFace = 'fore' | 'top' | 'bottom';
export function drawEdgeWear(ctx: CanvasRenderingContext2D, len: number, dep: number, title: string, author: string, wear: Wear, face: EdgeFace) {
  const lv = wearLevel(wear);
  if (!lv) return;
  const heavy = wear === 'heavy';
  const r = rng(`${title}|${author}|edge|${face}`);
  const stained = lv.stain && wearParts(title, author).some(p => p.name.startsWith('stain'));
  ctx.save();
  // Yellowing, deeper toward both ends of the edge.
  const yel = heavy ? 0.16 : 0.06;
  const g = ctx.createLinearGradient(0, 0, len, 0);
  g.addColorStop(0, `rgba(176,128,52,${yel * 1.9})`); g.addColorStop(0.18, `rgba(176,128,52,${yel})`);
  g.addColorStop(0.82, `rgba(176,128,52,${yel})`); g.addColorStop(1, `rgba(176,128,52,${yel * 1.9})`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, len, dep);
  // Darker along the cover sides of the block, where air gets in.
  const s = ctx.createLinearGradient(0, 0, 0, dep);
  const sa = heavy ? 0.14 : 0.05;
  s.addColorStop(0, `rgba(150,108,48,${sa})`); s.addColorStop(0.25, 'rgba(150,108,48,0)');
  s.addColorStop(0.75, 'rgba(150,108,48,0)'); s.addColorStop(1, `rgba(150,108,48,${sa})`);
  ctx.fillStyle = s; ctx.fillRect(0, 0, len, dep);
  // Dust settles on the top edge.
  if (face === 'top') {
    const n = Math.round(len * dep / (heavy ? 40 : 90));
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = `rgba(90,78,64,${(heavy ? 0.12 : 0.07) * (0.4 + r())})`;
      ctx.fillRect(r() * len, r() * dep, 1, 1);
    }
  }
  // Thumb grime on the fore edge: near the corners (light), mid-edge (heavy).
  if (face === 'fore') {
    const spots = heavy ? [0.42 + r() * 0.16, 0.08 + r() * 0.1, 0.82 + r() * 0.1] : [0.06 + r() * 0.08, 0.86 + r() * 0.08];
    spots.forEach((p, i) => {
      const rad = len * (heavy && i === 0 ? 0.2 : 0.1);
      const tg = ctx.createRadialGradient(p * len, dep / 2, 0, p * len, dep / 2, rad);
      tg.addColorStop(0, `rgba(86,66,46,${heavy ? (i === 0 ? 0.2 : 0.13) : 0.08})`); tg.addColorStop(1, 'rgba(86,66,46,0)');
      ctx.fillStyle = tg; ctx.fillRect(0, 0, len, dep);
    });
  }
  if (heavy) {
    // Uneven page lines, as if the block has swelled a little.
    for (let i = 0, n = 3 + Math.floor(r() * 4); i < n; i++) {
      const y0 = (0.15 + r() * 0.7) * dep;
      ctx.strokeStyle = `rgba(110,84,50,${0.10 + r() * 0.1})`; ctx.lineWidth = 0.6 + r() * 0.6;
      ctx.beginPath(); ctx.moveTo(0, y0);
      for (let x = 0; x <= len; x += len / 12) ctx.lineTo(x, y0 + (r() - 0.5) * dep * 0.06);
      ctx.stroke();
    }
    // Foxing: a few small brown spots.
    for (let i = 0, n = 3 + Math.floor(r() * 6); i < n; i++) {
      const fx = r() * len, fy = r() * dep, fr = 0.6 + r() * Math.min(2.2, dep * 0.08);
      const fg = ctx.createRadialGradient(fx, fy, 0, fx, fy, fr);
      fg.addColorStop(0, 'rgba(140,86,36,0.45)'); fg.addColorStop(1, 'rgba(140,86,36,0)');
      ctx.fillStyle = fg; ctx.beginPath(); ctx.arc(fx, fy, fr, 0, Math.PI * 2); ctx.fill();
    }
    // A water tide on the fore edge of books with a ring-stained cover.
    if (stained && face === 'fore') {
      const start = r() < 0.5, at = (0.12 + r() * 0.2) * len;
      ctx.beginPath();
      const xs: number[] = [];
      for (let y = 0; y <= dep; y += dep / 8) xs.push(at + (r() - 0.5) * len * 0.03);
      xs.forEach((x, i) => { const px = start ? x : len - x; const py = (i / (xs.length - 1)) * dep; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
      ctx.strokeStyle = 'rgba(132,92,48,0.28)'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.lineTo(start ? 0 : len, dep); ctx.lineTo(start ? 0 : len, 0); ctx.closePath();
      ctx.fillStyle = 'rgba(150,110,60,0.07)'; ctx.fill();
    }
  }
  ctx.restore();
}

// The same, as an image the site lays over its page-edge faces. Fore edge
// art runs top to bottom (tall); top and bottom run left to right (wide).
const edgeCache = new Map<string, string>();
export function edgeWear(title: string, author: string, wear: Wear, face: EdgeFace): string | null {
  if (wear === 'new') return null;
  const key = `${title}|${author}|${wear}|${face}`;
  const hit = edgeCache.get(key);
  if (hit) return hit;
  const len = 480, dep = 40;
  const c = document.createElement('canvas');
  const tall = face === 'fore';
  c.width = tall ? dep : len; c.height = tall ? len : dep;
  const x = c.getContext('2d')!;
  if (tall) { x.translate(dep, 0); x.rotate(Math.PI / 2); }
  drawEdgeWear(x, len, dep, title, author, wear, face);
  const url = c.toDataURL('image/png');
  edgeCache.set(key, url);
  return url;
}
