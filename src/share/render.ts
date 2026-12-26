import { BOOK_ASPECT } from '../decor';
import { plainText, backTextOf } from '../books';
import { drawBook3D, glFacesFor, depthRatio, bookShape } from './book3d';
import { lampFor } from '../laminate';
import { mul, drawStackGL, stackBounds, viewMatrix, type StackItem } from './book3dgl';
// Draws the share images: Instagram-ready pictures of books you pick.
// Everything is drawn on a canvas at full size (1080 px wide).

import type { Wear } from '../wear';
import { noWidow } from '../noWidow';
import { FONTS, SANS, type FontChoice } from './fonts';
import { canStretch, capHeight, stretch, drawStretched, type Stretched } from './stretch';
import { drawStillLife } from './stillLife';
import { LIGHTS, type StillLifeLight } from './stillLifeLights';
import { fillPhoto, panFill } from '../photoFill';

export type ShareSize = 'story' | 'post' | 'square';
// 'shelf' is the Vitsoe 606 (its saved name from before Billy).
export type ShareLayout = 'grid' | 'shelf' | 'billy' | 'athenaeum' | 'ledge' | 'feature' | 'stack' | 'fan' | 'stillLife';
// Stack: a pile lying flat with the spines out, or held at an angle like a
// handful of books, the first one's cover showing.
export type StackPose = 'pile' | 'held' | FanPose;
export const STACK_MAX = 8;
// Fan: up to five books spread like a hand of cards, covers out, their
// bottom edges on an arc. Hand puts the first book on top at the right, the
// rest tucked behind it to the left; Center puts it in the middle, on top.
export type FanPose = 'hand' | 'center';
export const FAN_MAX = 5;
export const isFanPose = (p: StackPose): p is FanPose => p === 'hand' || p === 'center';
export type ShareBg = 'paper' | 'white' | 'dark' | 'cover' | 'custom' | 'photo';
export type FeaturedText = 'off' | 'synopsis' | 'quote';
// 'mark': a big hanging quote mark; 'dropcap': a chapter-opening drop cap;
// 'pull': a magazine pull quote between heavy rules.
export type QuoteStyle = 'mark' | 'dropcap' | 'pull';

export interface ShareOptions {
  size: ShareSize;
  layout: ShareLayout;
  bg: ShareBg;
  custom: string;             // the color for bg 'custom'
  wear: Wear;                 // New, Light or Well-loved covers (drawn into the images beforehand)
  align: 'left' | 'center';   // feature layout
  featured: FeaturedText;     // feature layout: the text under the book
  quoteStyle: QuoteStyle;     // how a quote is set, on every feature slide
  featureTitles: boolean;     // feature slides: the title and author under the book
  stackPose: StackPose;       // stack layout
  fanPose: FanPose;           // fan layout
  stackTitles: boolean;       // stack layout: the titles and authors listed under it
  stillLifeMix: number;       // Still Life layout: how many times it's been shuffled
  stillLifeLight: StillLifeLight;
  stillLifeScene: number;     // Still Life layout: which window the window light comes through
  stillLifeNeon: number;      // Still Life layout: which colors the neon light uses
  stackTurn?: number;         // stack layout: how you've turned it (this visit only)
  stackTilt?: number;
  stackZoom?: number;         // stack layout: how far you've pinched it bigger or smaller (this visit only)
  titles: boolean;            // grid layout
  shelfCard: 'off' | 'titles' | 'ratings';  // shelf layouts: what the card under each book says
  ratings: boolean;           // star ratings, under the titles (grid and feature)
  pattern: boolean;           // feature layout: contour lines traced from the cover
  heading: string;
  headingFont: FontChoice;    // heading and feature titles
  stretchOn: boolean;         // headings and feature titles in Google Sans: capitals, some letters wide
  synopsisFont: FontChoice;
  quoteFont: FontChoice;
  stackTitleFont: FontChoice; // the list under a stack or fan
  stackAuthorFont: FontChoice;
  photoBlur: number;          // 0 to 100, for bg 'photo' (grid and feature)
  photoLight: number;         // -100 (darker) to 100 (lighter)
  photoKey: number;           // changes when a new photo is picked
  photoX: number;             // where the photo sits: 0 = left edge, 1 = right edge
  photoY: number;             // 0 = top, 1 = bottom
  photoZoom: number;          // 100 = just fills the frame
  footerOn: boolean;
  footer: string;
  largeText?: boolean;        // Large text: small print bigger, books smaller, nothing cut
}

export interface ShareBook {
  title: string;
  author: string;
  year?: number;
  synopsis?: string;
  blurb?: boolean;            // false: no synopsis on the turning book's back
  quote?: string;             // a line or two from the book, for Featured Text: Quote
  rating?: number;            // 0.5 to 5, in half stars
  pages?: number;             // page count, for the hint of depth on shelves
  img: HTMLImageElement | null;
  // A decoration: its height next to a paperback (1 = as tall). It stands at
  // the bottom of its row, at that size, instead of filling the row.
  decor?: number;
  ghost?: boolean;            // an empty spot on a full shelf
  nudge?: number;             // full shelves: shift right by this many slots (a short row centered)
  // Feature slides: how the book is turned (degrees; positive turns the spine
  // away) and tipped (positive brings the top toward you). Facing you when absent.
  pose?: { turn: number; tilt: number };
}

export const SIZES: Record<ShareSize, { w: number; h: number; label: string; hint: string }> = {
  story: { w: 1080, h: 1920, label: 'Story', hint: '9:16' },
  post: { w: 1080, h: 1350, label: 'Post', hint: '4:5' },
  square: { w: 1080, h: 1080, label: 'Square', hint: '1:1' },
};

export const DEFAULT_OPTIONS: ShareOptions = {
  size: 'story', layout: 'grid', bg: 'paper', custom: '#3d4a5c', wear: 'new', align: 'center',
  featured: 'off', quoteStyle: 'mark', featureTitles: true, stackPose: 'held', fanPose: 'hand', stackTitles: true, stillLifeMix: 0, stillLifeLight: 'lamp', stillLifeScene: 0, stillLifeNeon: 0, titles: false, shelfCard: 'off', ratings: true, pattern: true, heading: '', headingFont: 'serif', stretchOn: false, synopsisFont: 'google', quoteFont: 'serif', stackTitleFont: 'serif', stackAuthorFont: 'google', largeText: false,
  photoBlur: 40, photoLight: -20, photoKey: 0, photoX: 0.5, photoY: 0.5, photoZoom: 100, footerOn: true, footer: '',
};


type Palette = { bg: string; text: string; sub: string; shadow: number; dark: boolean; photo?: HTMLCanvasElement; lumAt?: (x: number, y: number, w: number, h: number) => number };

// The heading and title font.
const display = (o: ShareOptions) => ({ family: FONTS[o.headingFont].family, ...FONTS[o.headingFont].head });
const stretches = (o: ShareOptions, text: string) => o.headingFont === 'google' && o.stretchOn && canStretch(text);
// Stretched capitals stand a little taller than the same size set as usual.
const STRETCH_CAP = 1.1;

// --- Your own photo as the background (Grid and Feature) --------------------------
// Kept in memory only, never saved or published.

let sharePhoto: HTMLImageElement | null = null;
export const setSharePhoto = (img: HTMLImageElement | null) => { sharePhoto = img; photoCache = null; };
export const hasSharePhoto = () => !!sharePhoto;
let photoCache: { key: string; canvas: HTMLCanvasElement; lum: number; lumAt: (x: number, y: number, w: number, h: number) => number } | null = null;

// The photo cropped to fill the frame, softened and lightened or darkened.
// Blur is done by shrinking and enlarging, which every browser supports.
// The photo's size and place in the frame, from your zoom and position.
/** Dragging the preview by (dx, dy) canvas pixels: the new photo position. */
export function panPhoto(o: ShareOptions, dx: number, dy: number): { photoX: number; photoY: number } {
  if (!sharePhoto) return { photoX: o.photoX, photoY: o.photoY };
  const { w: W, h: H } = SIZES[o.size];
  const p = panFill(sharePhoto, W, H, { x: o.photoX, y: o.photoY, zoom: o.photoZoom }, dx, dy);
  return { photoX: p.x, photoY: p.y };
}

function processedPhoto(img: HTMLImageElement, W: number, H: number, o: ShareOptions) {
  const blur = o.photoBlur, light = o.photoLight;
  const key = [img.src.length, img.naturalWidth, W, H, blur, light, o.photoX.toFixed(4), o.photoY.toFixed(4), o.photoZoom].join('|');
  if (photoCache && photoCache.key === key) return photoCache;
  // A true Gaussian blur, up to 48px at full size (see src/photoFill.ts).
  const out = fillPhoto(img, W, H, { x: o.photoX, y: o.photoY, zoom: o.photoZoom }, (o.photoBlur / 100) * 48);
  const c = out.getContext('2d')!;
  if (light) {
    c.fillStyle = light < 0 ? `rgba(0,0,0,${-light / 100 * 0.75})` : `rgba(255,255,255,${light / 100 * 0.75})`;
    c.fillRect(0, 0, W, H);
  }
  // How light it is, overall and patch by patch, from a small copy, so each
  // line of text can pick dark or light ink for what's right behind it.
  const GW = 54, GH = Math.max(1, Math.round(54 * H / W));
  const t = document.createElement('canvas'); t.width = GW; t.height = GH;
  const tc = t.getContext('2d')!; tc.drawImage(out, 0, 0, GW, GH);
  const d = tc.getImageData(0, 0, GW, GH).data;
  const grid = new Float32Array(GW * GH);
  let sum = 0;
  for (let i = 0; i < grid.length; i++) { grid[i] = luminanceOf(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]); sum += grid[i]; }
  const lumAt = (x: number, y: number, w: number, h: number) => {
    const x0 = Math.max(0, Math.floor(x / W * GW)), x1 = Math.min(GW - 1, Math.ceil((x + w) / W * GW));
    const y0 = Math.max(0, Math.floor(y / H * GH)), y1 = Math.min(GH - 1, Math.ceil((y + h) / H * GH));
    let s2 = 0, n = 0;
    for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) { s2 += grid[yy * GW + xx]; n++; }
    return n ? s2 / n : sum / grid.length;
  };
  photoCache = { key, canvas: out, lum: sum / grid.length, lumAt };
  return photoCache;
}
const luminanceOf = (r: number, g: number, b: number) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

// Text over a photo picks dark or light ink for the patch right behind it,
// with a soft halo so it stays readable on busy spots. (Off a photo, does nothing.)
const ink = (ctx: CanvasRenderingContext2D, p: Palette, role: 'text' | 'sub', x: number, y: number, w: number, h: number) => {
  if (!p.photo || !p.lumAt) return;
  const light = p.lumAt(x, y, w, h) > 0.58;
  ctx.fillStyle = role === 'text' ? (light ? '#161513' : '#ffffff') : (light ? 'rgba(22,21,19,0.78)' : 'rgba(255,255,255,0.88)');
  ctx.shadowColor = light ? 'rgba(255,255,255,0.7)' : 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 16; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
};
const noInk = (ctx: CanvasRenderingContext2D) => { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; };

// --- Star ratings -----------------------------------------------------------
// Five stars filled to a rating in half stars, `size` px each, in the current
// fill color (empty stars at a faint tint of it).
const STAR_GAP = 0.16;
export const starsWidth = (size: number) => size * 5 + size * STAR_GAP * 4;
const starPath = (ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) => {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5;
    const rr = i % 2 ? r * 0.45 : r;
    ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  ctx.closePath();
};
function drawStars(ctx: CanvasRenderingContext2D, rating: number, x: number, y: number, size: number) {
  const r = size / 2, cy = y + r * 1.05;
  for (let i = 0; i < 5; i++) {
    const cx = x + i * size * (1 + STAR_GAP) + r;
    const fill = rating >= i + 1 ? 1 : rating >= i + 0.5 ? 0.5 : 0;
    ctx.save();
    ctx.globalAlpha *= 0.22;
    starPath(ctx, cx, cy, r); ctx.fill();
    ctx.restore();
    if (fill) {
      ctx.save();
      if (fill < 1) { ctx.beginPath(); ctx.rect(cx - r - 1, cy - r - 1, r + 1, size + 2); ctx.clip(); }
      starPath(ctx, cx, cy, r); ctx.fill();
      ctx.restore();
    }
  }
}

// --- Colors ---------------------------------------------------------------

const hex = (r: number, g: number, b: number) =>
  '#' + [r, g, b].map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const luminance = (r: number, g: number, b: number) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

// A calm background color taken from a cover: the average of its more
// colorful pixels, softened so the cover still stands out against it.
export function coverColor(img: HTMLImageElement | null): [number, number, number] | null {
  if (!img) return null;
  try {
    const c = document.createElement('canvas');
    c.width = 24; c.height = 36;
    const x = c.getContext('2d', { willReadFrequently: true })!;
    x.drawImage(img, 0, 0, c.width, c.height);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    let r = 0, g = 0, b = 0, wsum = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) continue; // see-through parts of a decoration
      const max = Math.max(d[i], d[i + 1], d[i + 2]), min = Math.min(d[i], d[i + 1], d[i + 2]);
      const w = 0.15 + (max - min) / 255; // favor colorful pixels
      r += d[i] * w; g += d[i + 1] * w; b += d[i + 2] * w; wsum += w;
    }
    if (!wsum) return null;
    r /= wsum; g /= wsum; b /= wsum;
    // Pull toward a muted middle so it's never neon or pure black.
    const l = luminance(r, g, b);
    const target = l > 0.5 ? 0.82 : 0.2;
    const mix = 0.45;
    const t = target * 255;
    return [r + (t - r) * mix, g + (t - g) * mix, b + (t - b) * mix];
  } catch { return null; }
}

const hexToRgb = (h: string): [number, number, number] | null => {
  const m = /^#?([0-9a-f]{6})$/i.exec(h || '');
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

function palette(o: ShareOptions, tint: [number, number, number] | null, layout: ShareLayout): Palette {
  if (o.bg === 'photo' && sharePhoto && (layout === 'grid' || layout === 'feature')) {
    const { w, h } = SIZES[o.size];
    const ph = processedPhoto(sharePhoto, w, h, o);
    const light = ph.lum > 0.55;
    return {
      bg: light ? '#e8e4dd' : '#222',
      text: light ? '#161513' : '#ffffff',
      sub: light ? 'rgba(22,21,19,0.72)' : 'rgba(255,255,255,0.82)',
      shadow: light ? 0.3 : 0.5,
      dark: !light,
      photo: ph.canvas,
      lumAt: ph.lumAt,
    };
  }
  // A picked color is drawn like a cover color: the text turns light or
  // dark to suit it.
  if (o.bg === 'custom') tint = hexToRgb(o.custom);
  if ((o.bg === 'cover' || o.bg === 'custom') && tint) {
    // The neon lamps leave a surface darker than its own color, at the heading most.
    const light = luminance(...tint) > (layout === 'stillLife' && o.stillLifeLight === 'neon' ? 0.8 : 0.55);
    return {
      bg: hex(...tint),
      text: light ? '#1c1b19' : '#fbfaf7',
      sub: light ? 'rgba(28,27,25,0.62)' : 'rgba(251,250,247,0.7)',
      shadow: light ? 0.28 : 0.45,
      dark: !light,
    };
  }
  if (o.bg === 'dark') return { bg: '#151515', text: '#f5f4f1', sub: '#a6a39d', shadow: 0.55, dark: true };
  if (o.bg === 'white') return { bg: '#ffffff', text: '#1a1a1a', sub: '#7a7a7a', shadow: 0.22, dark: false };
  return { bg: '#f3eee6', text: '#1f1d1a', sub: '#716a60', shadow: 0.26, dark: false };
}

// --- Text -----------------------------------------------------------------

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const lines: string[] = [];
  for (const para of text.split(/\n+/)) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const test = line ? line + ' ' + word : word;
      if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = word; }
      else line = test;
    }
    if (line) lines.push(line);
  }
  return lines;
}

// A string as whole characters, so a cut never splits an emoji or an accent.
const graphemes = (s: string): string[] => {
  const Seg = (Intl as any).Segmenter;
  return Seg ? Array.from(new Seg().segment(s), (x: any) => x.segment as string) : Array.from(s);
};

function ellipsize(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  const t = graphemes(text);
  while (t.length > 1 && ctx.measureText(t.join('') + '\u2026').width > maxW) t.pop();
  return t.join('').trimEnd() + '\u2026';
}

// Wraps to at most `max` lines, ending with an ellipsis if it had to cut.
function clampLines(ctx: CanvasRenderingContext2D, text: string, maxW: number, max: number): string[] {
  const lines = wrap(ctx, text, maxW);
  if (lines.length <= max) return lines;
  const kept = lines.slice(0, max);
  kept[max - 1] = ellipsize(ctx, kept[max - 1] + ' ' + lines[max], maxW);
  return kept;
}

// The same, with no widow when it all fits (for running text, not titles).
function clampText(ctx: CanvasRenderingContext2D, text: string, maxW: number, max: number): string[] {
  const lines = clampLines(ctx, text, maxW, max);
  if (lines.length === max && wrap(ctx, text, maxW).length > max) return lines;
  return noWidow(lines, (_i, t) => ctx.measureText(t).width <= maxW);
}

// Google Sans's bold runs about 4% wider than Scoutie's did, at much the same
// cap height, so it's set that much smaller: captions break where they used to.
const setFont = (ctx: CanvasRenderingContext2D, size: number, family: string, weight = 400) => {
  ctx.font = `${weight} ${family === SANS && weight >= 600 ? size * 0.96 : size}px ${family}`;
};

// --- Drawing helpers --------------------------------------------------------

// For the layout morph: while capturing, each cover's place (and how to draw
// it) is recorded instead of drawn, so the rest of the image can be drawn
// on its own and the covers moved on top.
type CoverDraw = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => void;
type Placed = { x: number; y: number; w: number; h: number; draw: CoverDraw };
let capture: Map<HTMLImageElement, Placed> | null = null;
// Full shelves draw the books after the shelving has been faded, so the fade
// never touches a book.
let deferred: (() => void)[] | null = null;
const later = (f: () => void) => { if (deferred) deferred.push(f); else f(); };
// While deferring, how far up and down the books (and decorations) reach, so
// the fade can stay clear of them and of the shelf they stand on.
let span = { top: Infinity, bot: -Infinity };
// How much deeper Billy and Athenaeum shelves are than the seat the books
// stand on: extra top surface in front of the books.
const BILLY_DEEP = 14, LIB_DEEP = 8;
// Extra headroom between a Vitsoe shelf's books and the shelf above, so the
// deeper top surface doesn't crowd them (about Billy's clearance).
const V_ROOM = 32;
const mark = (y: number, h: number) => { if (deferred) { span.top = Math.min(span.top, y); span.bot = Math.max(span.bot, y + h); } };
const captured = (img: HTMLImageElement | null, x: number, y: number, w: number, h: number, draw: CoverDraw) => {
  if (!capture || !img) return false;
  capture.set(img, { x, y, w, h, draw });
  return true;
};

function drawCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement | null, x: number, y: number, w: number, h: number, p: Palette, strength = 1) {
  if (captured(img, x, y, w, h, (c, x2, y2, w2, h2) => drawCover(c, img, x2, y2, w2, h2, p, strength))) return;
  ctx.save();
  ctx.shadowColor = `rgba(0,0,0,${p.shadow * strength})`;
  ctx.shadowBlur = Math.max(10, w * 0.09);
  ctx.shadowOffsetY = Math.max(4, w * 0.035);
  if (img) ctx.drawImage(img, x, y, w, h);
  else { ctx.fillStyle = 'rgba(128,128,128,0.25)'; ctx.fillRect(x, y, w, h); }
  ctx.restore();
}

const imgRatio = (b: ShareBook) => (b.img && b.img.naturalHeight ? b.img.naturalWidth / b.img.naturalHeight : BOOK_ASPECT);

// A decoration drawn in the box x, y, w, h (its base at y + h).
// Its shadows follow its outline: a soft one behind, and a tight one where it
// touches the surface.
function drawDecor(ctx: CanvasRenderingContext2D, b: ShareBook, x: number, top: number, w: number, h: number, p: Palette, wall: boolean, lean = false) {
  const img = b.img;
  const draw: CoverDraw = (c, dx, dy, dw, dh) => {
    c.save();
    // Contact shadow: a flat soft ellipse under its base.
    const cx = dx + dw / 2, cy = dy + dh;
    const rx = dw * 0.42, ry = Math.max(3, dh * 0.025);
    const g = c.createRadialGradient(cx, cy, 0, cx, cy, rx);
    g.addColorStop(0, `rgba(0,0,0,${p.dark ? 0.55 : 0.28})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.translate(cx, cy);
    c.scale(1, ry / rx);
    c.translate(-cx, -cy);
    c.fillStyle = g;
    c.beginPath(); c.arc(cx, cy, rx, 0, Math.PI * 2); c.fill();
    c.restore();
    c.save();
    if (lean) {
      // Ledge and Vitsoe: the books' shadow strength, blur and reach, in the
      // decoration's own shape (it stands upright, so no lean). Matches the
      // site's drop-shadow(6px 2px 10px), scaled to the shelf: a typical decoration stands about 2/3 of a 245px site cover.
      const k = dh / 160;
      c.shadowColor = `rgba(0,0,0,${p.dark ? 0.23 : 0.17})`;
      c.shadowBlur = 10 * k; c.shadowOffsetX = 6 * k; c.shadowOffsetY = 2 * k;
    } else {
      c.shadowColor = `rgba(0,0,0,${wall ? (p.dark ? 0.45 : 0.14) : p.shadow * 0.6})`;
      c.shadowBlur = Math.max(10, dw * 0.06);
      c.shadowOffsetX = wall ? 5 : 0;
      c.shadowOffsetY = wall ? -4 : Math.max(3, dh * 0.02);
    }
    if (img) c.drawImage(img, dx, dy, dw, dh);
    c.restore();
  };
  mark(top, h);
  if (!captured(img, x, top, w, h, draw)) later(() => draw(ctx, x, top, w, h));
}

// Every item stands in a slot the shape of a paperback (BOOK_ASPECT), and every
// slot in the image is the same size, so books keep their sizes relative to
// each other whatever is next to them: a decoration, or empty space at the end
// of a short row. A book fits inside its slot by its own shape (a wide cover
// fills the width and is shorter, a tall narrow one fills the height and is
// narrower) and stands at the bottom, centered. A decoration stands at its
// height next to a paperback; one wider than a slot takes two.
type Slotted = { k: number; span: number };
type SlotRow = { items: Slotted[]; cols: number };
type SlotLayout = { rows: SlotRow[]; slotW: number; slotH: number; cols: number };

const decorWidth = (b: ShareBook, slotH: number) => slotH * (b.decor ?? 1) * imgRatio(b);
// How many slots an item takes. Decided from slot proportions, so it doesn't
// depend on the final size.
const spanOf = (b: ShareBook, cols: number) => (b.decor && cols >= 2 && decorWidth(b, 1 / BOOK_ASPECT) > 1 ? 2 : 1);

function packRows(books: ShareBook[], cols: number): SlotRow[] {
  const rows: SlotRow[] = [];
  let row: SlotRow = { items: [], cols: 0 };
  books.forEach((b, k) => {
    const span = spanOf(b, cols);
    if (row.cols + span > cols && row.items.length) { rows.push(row); row = { items: [], cols: 0 }; }
    row.items.push({ k, span });
    row.cols += span;
  });
  if (row.items.length) rows.push(row);
  return rows;
}

// Picks the number of columns that makes the slots (and so the books) biggest
// within the box.
let FORCE_COLS = 0;
// Full Vitsoe wall: 1 = tracks and books only, 2 = shelves only, run edge to
// edge, so neighboring units' shelves don't overlap at the tracks.
let WALL_PASS = 0;
let TRACK_CUT = false; // Vitsoe on a full wall: tracks end just above the top row
function slotLayout(books: ShareBook[], boxW: number, boxH: number, gap: number, rowGap: number, extraPerRow: number, maxSlotH: number): SlotLayout {
  let best: SlotLayout | null = null;
  const n = books.length;
  for (let cols = FORCE_COLS || 1; cols <= (FORCE_COLS || n); cols++) {
    const rows = packRows(books, cols);
    const used = Math.max(...rows.map(r => r.cols));
    if (used < cols && !FORCE_COLS) break; // more columns than any row fills: no bigger
    const r = rows.length;
    const byWidth = (boxW - gap * (cols - 1)) / cols;
    const byHeight = ((boxH - (r - 1) * rowGap - r * extraPerRow) / (r * (1 + TAG_ROOM))) * BOOK_ASPECT;
    const slotW = Math.min(byWidth, byHeight, maxSlotH * BOOK_ASPECT);
    if (slotW <= 0) continue;
    // Prefer bigger slots; between near-equal ones, the one with fewer empty slots.
    const empty = (l: SlotLayout) => l.rows.length * l.cols - l.rows.reduce((s, x) => s + x.cols, 0);
    const cand = { rows, slotW, slotH: slotW / BOOK_ASPECT, cols };
    if (!best || slotW > best.slotW * 1.02 || (slotW > best.slotW * 0.98 && empty(cand) < empty(best))) best = cand;
  }
  return best!;
}

// Where each item in a row goes: rows are centered, each item in its slot(s).
// Returns the item's slot box and the drawn box inside it.
function placeRow(books: ShareBook[], row: SlotRow, L: SlotLayout, boxX: number, boxW: number, y: number, gap: number) {
  const rowW = row.cols * L.slotW + (row.cols - 1) * gap;
  let x = boxX + (boxW - rowW) / 2;
  return row.items.map(({ k, span }) => {
    const b = books[k];
    const sw = span * L.slotW + (span - 1) * gap;
    let w: number, h: number;
    if (b.decor) {
      h = L.slotH * b.decor; w = h * imgRatio(b);
      if (w > sw) { h *= sw / w; w = sw; } // never wider than its slots
    } else {
      const ar = imgRatio(b);
      w = Math.min(L.slotW, L.slotH * ar); h = w / ar;
    }
    const dx = (b.nudge || 0) * (L.slotW + gap);
    const item = { k, b, slotX: x + dx, slotW: sw, x: x + dx + (sw - w) / 2, y: y + L.slotH - h, w, h };
    x += sw + gap;
    return item;
  });
}

// --- Main -----------------------------------------------------------------


// --- Background pattern ---------------------------------------------------------
// Faint contour lines, like a relief map, traced from the cover: its blurred
// brightness sets the hills, gentle noise seeded from its own pixels keeps
// them organic (the same cover always gives the same terrain). The lines are
// a shade of the background, lighter on dark and darker on light.
const CONTOUR = { blur: 7, levels: 10, width: 2, shift: 0.08, noise: 0.45 };

function drawContours(ctx: CanvasRenderingContext2D, img: HTMLImageElement, p: Palette, W: number, H: number) {
  const gw = 120, gh = Math.round(gw * H / W);
  const c = document.createElement('canvas'); c.width = gw; c.height = gh;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  // Cover cropped to fill the frame, shrunk and blurred.
  const ir = img.naturalWidth / img.naturalHeight, fr = W / H;
  let sw = img.naturalWidth, sh = img.naturalHeight, sx = 0, sy = 0;
  if (ir > fr) { sw = sh * fr; sx = (img.naturalWidth - sw) / 2; } else { sh = sw / fr; sy = (img.naturalHeight - sh) / 2; }
  const pad = CONTOUR.blur * 3;
  g.drawImage(img, sx, sy, sw, sh, -pad, -pad, gw + pad * 2, gh + pad * 2);
  let d: Uint8ClampedArray;
  try { d = g.getImageData(0, 0, gw, gh).data; } catch { return; } // a cover the browser won't let us read
  const f = new Float32Array(gw * gh);
  let lo = 1, hi = 0;
  for (let i = 0; i < gw * gh; i++) {
    const v = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255;
    f[i] = v;
  }
  // Blur it here rather than with the canvas filter, which Safari ignores
  // (it left the lines tracing the cover's type). Three box passes each way
  // come close to a Gaussian of the same size.
  {
    const r = Math.max(1, Math.round(Math.sqrt((12 * CONTOUR.blur * CONTOUR.blur) / 3 + 1) / 2 - 0.5));
    const tmp = new Float32Array(f.length);
    const pass = (src: Float32Array, dst: Float32Array, n: number, m: number, at: (i: number, j: number) => number) => {
      for (let j = 0; j < m; j++) {
        let acc = 0;
        for (let k = -r; k <= r; k++) acc += src[at(Math.min(n - 1, Math.max(0, k)), j)];
        for (let i = 0; i < n; i++) {
          dst[at(i, j)] = acc / (2 * r + 1);
          acc += src[at(Math.min(n - 1, i + r + 1), j)] - src[at(Math.max(0, i - r), j)];
        }
      }
    };
    for (let k = 0; k < 3; k++) {
      pass(f, tmp, gw, gh, (i, j) => j * gw + i);
      pass(tmp, f, gh, gw, (i, j) => i * gw + j);
    }
  }
  for (const v of f) { if (v < lo) lo = v; if (v > hi) hi = v; }
  {
    // Seeded terrain: gentle noise, seeded from the cover's own pixels, laid
    // over its blurred brightness so the hills wander naturally.
    let seed = 2166136261;
    for (let i = 0; i < d.length; i += 97) seed = Math.imul(seed ^ d[i], 16777619);
    const rand = () => { seed = Math.imul(seed ^ (seed >>> 15), 2246822507); seed = Math.imul(seed ^ (seed >>> 13), 3266489909); return ((seed ^= seed >>> 16) >>> 0) / 4294967296; };
    const span = hi - lo || 1;
    for (let i = 0; i < f.length; i++) f[i] = (f[i] - lo) / span;
    const octave = (cell: number, amp: number) => {
      const cw = Math.ceil(gw / cell) + 2, ch = Math.ceil(gh / cell) + 2;
      const lat = new Float32Array(cw * ch).map(() => rand());
      const sm = (t: number) => t * t * (3 - 2 * t);
      for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
        const fx = x / cell, fy = y / cell, ix = Math.floor(fx), iy = Math.floor(fy), tx = sm(fx - ix), ty = sm(fy - iy);
        const a = lat[iy * cw + ix], b = lat[iy * cw + ix + 1], c2 = lat[(iy + 1) * cw + ix], d2 = lat[(iy + 1) * cw + ix + 1];
        f[y * gw + x] += amp * CONTOUR.noise * ((a + (b - a) * tx) + ((c2 + (d2 - c2) * tx) - (a + (b - a) * tx)) * ty - 0.5);
      }
    };
    octave(40, 1); octave(18, 0.5); octave(8, 0.2);
    lo = 1e9; hi = -1e9;
    for (const v of f) { if (v < lo) lo = v; if (v > hi) hi = v; }
  }
  if (hi - lo < 0.02) return;
  // Line color: the background, a little lighter on dark, darker on light.
  const m = p.bg.match(/^#(..)(..)(..)$/);
  const rgb = m ? [1, 2, 3].map(i => parseInt(m[i], 16)) : [128, 128, 128];
  const t = p.dark ? 255 : 0, k = CONTOUR.shift * (p.dark ? 1.3 : 1);
  const col = rgb.map(v => Math.round(v + (t - v) * k));
  ctx.save();
  ctx.strokeStyle = `rgb(${col[0]},${col[1]},${col[2]})`;
  ctx.lineWidth = CONTOUR.width; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const sx2 = W / (gw - 1), sy2 = H / (gh - 1);
  ctx.beginPath();
  for (let L = 1; L <= CONTOUR.levels; L++) {
    const lv = lo + (hi - lo) * L / (CONTOUR.levels + 1);
    for (let y = 0; y < gh - 1; y++) for (let x = 0; x < gw - 1; x++) {
      const a = f[y * gw + x], b = f[y * gw + x + 1], cc = f[(y + 1) * gw + x + 1], dd = f[(y + 1) * gw + x];
      const idx = (a > lv ? 8 : 0) | (b > lv ? 4 : 0) | (cc > lv ? 2 : 0) | (dd > lv ? 1 : 0);
      if (idx === 0 || idx === 15) continue;
      const lerp = (p1: number, p2: number) => (lv - p1) / (p2 - p1);
      const top = [x + lerp(a, b), y], right = [x + 1, y + lerp(b, cc)], bot = [x + lerp(dd, cc), y + 1], left = [x, y + lerp(a, dd)];
      const segs: number[][][] = ({
        1: [[left, bot]], 2: [[bot, right]], 3: [[left, right]], 4: [[top, right]], 5: [[left, top], [bot, right]],
        6: [[top, bot]], 7: [[left, top]], 8: [[left, top]], 9: [[top, bot]], 10: [[top, right], [left, bot]],
        11: [[top, right]], 12: [[left, right]], 13: [[bot, right]], 14: [[left, bot]],
      } as Record<number, number[][][]>)[idx];
      for (const [p1, p2] of segs) { ctx.moveTo(p1[0] * sx2, p1[1] * sy2); ctx.lineTo(p2[0] * sx2, p2[1] * sy2); }
    }
  }
  ctx.stroke();
  ctx.restore();
}

// Video: a feature slide drawn without its book, so each frame only redraws
// the turning book over it (see video.ts). Records where the cover would be.
export type FeatureSpot = { x: number; y: number; w: number; h: number; shadow: number };
let featureHide = false;
// Where the feature's book was last drawn on each canvas, so the preview can
// tell a drag on the book from a swipe.
export const featureRects = new WeakMap<HTMLCanvasElement | OffscreenCanvas, FeatureSpot>();
let featureSpot: FeatureSpot | null = null;
export function renderFeatureBase(canvas: HTMLCanvasElement, book: ShareBook, o: ShareOptions, tint: [number, number, number] | null): FeatureSpot | null {
  featureHide = true; featureSpot = null;
  try { renderShare(canvas, [book], { ...o, layout: 'feature' }, tint); }
  finally { featureHide = false; }
  return featureSpot;
}

export function renderShare(canvas: HTMLCanvasElement, books: ShareBook[], o: ShareOptions, tint: [number, number, number] | null) {
  const { w: W, h: H } = SIZES[o.size];
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  // One book in a grid is a feature; a feature with several books uses a grid.
  const layout: ShareLayout = books.length === 1 && o.layout === 'grid' ? 'feature' : books.length > 1 && o.layout === 'feature' ? 'grid' : o.layout;
  const p = palette(o, tint, layout);
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, W, H);
  if (p.photo) ctx.drawImage(p.photo, 0, 0);
  ctx.textBaseline = 'alphabetic';
  if (!books.length) return;
  if (o.pattern && !p.photo && layout === 'feature' && books[0].img && !books[0].decor) drawContours(ctx, books[0].img, p, W, H);

  const pad = 84;
  const story = o.size === 'story';
  const large = !!o.largeText;
  // Large text takes some of the side margins for itself.
  const padX = large ? 56 : pad;
  const featureLeft = layout === 'feature' && o.align === 'left';
  // Full shelves: the heading and footer go on a layer drawn over the shelf
  // after it, with the shelf faded out beneath them.
  const full = layout === 'shelf' || layout === 'billy' || layout === 'athenaeum' || layout === 'ledge';
  // Ratings with no rated book counts as off: its switch is hidden then.
  TAG_STARS = o.shelfCard === 'ratings';
  SHELF_TAGS = full && (o.shelfCard === 'titles' || (TAG_STARS && books.some(b => b.rating)));
  TAG_ROOM = !SHELF_TAGS ? 0 : TAG_STARS ? 0.15 : 0.3;
  // Still Life covers the whole slide too, its text on top.
  const stillLife = layout === 'stillLife';
  const layer = full || stillLife ? document.createElement('canvas') : null;
  if (layer) { layer.width = W; layer.height = H; }
  const main = ctx;
  let top = pad + (story ? 60 : 0);
  let bottom = H - pad - (story ? 60 : 0);
  let headEnd = 0, footStart = H;
  {
  const ctx = layer ? layer.getContext('2d')! : main;
  ctx.textBaseline = 'alphabetic';

  // Heading at the top.
  const heading = o.heading.trim();
  if (heading) {
    const df = display(o);
    const size = Math.round((story ? 66 : 58) * df.scale);
    setFont(ctx, size, df.family, df.weight);
    if (o.headingFont === 'google' && 'letterSpacing' in ctx) (ctx as any).letterSpacing = '-0.5px';
    ctx.fillStyle = p.text;
    ctx.textAlign = featureLeft ? 'left' : 'center';
    let lines = clampLines(ctx, heading, W - pad * 2, 2);
    const wide = stretches(o, heading) ? stretch(lines, capHeight(size) * STRETCH_CAP, W - pad * 2) : null;
    const lineH = size * 1.12 * (wide ? STRETCH_CAP : 1);
    if (wide) lines = wide.lines.map(l => l.chars.join(''));
    lines.forEach((line, i) => {
      const lw = wide ? wide.lines[i].width : ctx.measureText(line).width;
      const x = featureLeft ? pad : W / 2, y = top + i * lineH, x0 = featureLeft ? x : x - lw / 2;
      ink(ctx, p, 'text', x0, y, lw, size);
      if (wide) drawStretched(ctx, wide.lines[i], wide.size, x0, y + wide.size);
      else ctx.fillText(line, x, y + size * 0.82);
    });
    if ('letterSpacing' in ctx) (ctx as any).letterSpacing = '0px';
    noInk(ctx);
    headEnd = top + lines.length * lineH;
    top += lines.length * lineH + (story ? 70 : 48);
  }

  // Footer at the bottom.
  const footer = o.footerOn ? o.footer.trim() : '';
  if (footer) {
    // Pinned near the bottom edge, well clear of the books and text.
    let size = large ? 34 : 26;
    setFont(ctx, size, SANS, 500);
    // Window shadows run under the footer, so there it takes the stronger ink.
    ctx.fillStyle = stillLife && LIGHTS[o.stillLifeLight].inkFooter ? p.text : p.sub;
    ctx.textAlign = featureLeft ? 'left' : 'center';
    if ('letterSpacing' in ctx) (ctx as any).letterSpacing = '1.5px';
    // Large text never cuts a footer the normal size would show whole: it
    // steps down until the line fits, no smaller than the normal size.
    while (size > 26 && ctx.measureText(footer).width > W - pad * 2) setFont(ctx, --size, SANS, 500);
    const ft = ellipsize(ctx, footer, W - pad * 2), fw = ctx.measureText(ft).width;
    ink(ctx, p, 'sub', featureLeft ? pad : W / 2 - fw / 2, H - 46 - size, fw, size);
    ctx.fillText(ft, featureLeft ? pad : W / 2, H - 46);
    noInk(ctx);
    if ('letterSpacing' in ctx) (ctx as any).letterSpacing = '0px';
    bottom = Math.min(bottom, H - 46 - size - 64);
    footStart = H - 46 - size;
  }
  }

  const box = { x: pad, y: top, w: W - pad * 2, h: bottom - top };
  const tbox = { ...box, x: padX, w: W - padX * 2 };
  if (full) { drawFullShelf(ctx, books, p, box, W, H, layout, headEnd, footStart, pad); ctx.drawImage(layer!, 0, 0); }
  else if (stillLife) {
    const mid = (story ? 110 : 56), y0 = headEnd ? headEnd + (story ? 40 : 24) : mid, y1 = footStart < H ? footStart - (story ? 56 : 34) : H - mid;
    if (!drawStillLife(ctx, books, { size: o.size, wear: o.wear, mix: o.stillLifeMix, light: o.stillLifeLight, scene: o.stillLifeLight === 'neon' ? o.stillLifeNeon : o.stillLifeScene, color: surface(p.bg), dark: p.dark }, { x: 48, y: y0, w: W - 96, h: y1 - y0 }, W, H))
      drawGrid(ctx, books.some(b => !b.decor) ? books.filter(b => !b.decor) : books, { ...o, titles: false, ratings: false }, p, { ...box, x: 52, w: W - 104 });
    else if (o.stillLifeLight === 'neon' && footStart < H) inkFooterFor(ctx, layer!, footStart);
    ctx.drawImage(layer!, 0, 0);
  }
  else if (layout === 'feature') drawFeature(ctx, books[0], o, p, tbox, W);
  else if (layout === 'stack') drawStack(ctx, books, o, p, tbox, W);
  else if (layout === 'fan') drawStack(ctx, books, { ...o, stackPose: o.fanPose === 'center' ? 'center' : 'hand' }, p, tbox, W);
  // A square grid of three or four books, with titles, sets the titles beside
  // the covers, two by two, so the covers can be taller.
  else if (o.size === 'square' && o.titles && books.length >= 3 && books.length <= 4 && books.some(b => !b.decor)) drawGridSide(ctx, books, o, p, tbox);
  // A grid may use more of the width than the heading and footer do: its
  // covers are usually limited by width, not height.
  else if (large) drawGridLarge(ctx, books, o, p, { ...box, x: 36, w: W - 72 });
  else drawGrid(ctx, books, o, p, { ...box, x: 52, w: W - 104 });
  ctx.textAlign = 'left';
}

type Box = { x: number; y: number; w: number; h: number };

// The neon lamps make the foot of the slide far lighter or darker than the
// background color, so the footer takes whichever ink reads better on what was
// drawn there. layer holds the footer; only its letters are repainted.
function inkFooterFor(ctx: CanvasRenderingContext2D, layer: HTMLCanvasElement, top: number) {
  const { width: W, height: H } = layer, y = Math.round(top);
  const d = ctx.getImageData(Math.round(W * 0.3), y, Math.round(W * 0.4), H - 40 - y).data;
  const lin = (v: number) => Math.pow(v / 255, 2.2);
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += 0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]);
  const under = sum / (d.length / 4);
  // Contrast with near-black against contrast with near-white.
  const ink = (under + 0.05) / 0.061 > 1.005 / (under + 0.05) ? '#1c1b19' : '#fbfaf7';
  const l = layer.getContext('2d')!;
  l.save();
  l.globalCompositeOperation = 'source-atop';
  l.fillStyle = ink;
  l.fillRect(0, y - 8, W, H - y + 8);
  l.restore();
}

// The Still Life layout's surface: the background color, or, when that's nearly
// black, a lighter shade of it, since a shadow can't show on black.
function surface(bg: string): string {
  const [r, g, b] = hexToRgb(bg)!, l = luminance(r, g, b), least = 0.16;
  if (l >= least) return bg;
  const k = (least - l) / (1 - l);
  return hex(r + (255 - r) * k, g + (248 - g) * k, b + (240 - b) * k);
}

// A wall of shelving: units side by side running off every edge, the books
// in the middle bay and the other spots empty. The shelving fades out at the
// top and bottom only where a heading or footer sits, so the text reads
// on the background; an edge with no text stays full bleed.
function drawFullShelf(ctx: CanvasRenderingContext2D, books: ShareBook[], p: Palette, area: Box, W: number, H: number,
  layout: ShareLayout, headEnd: number, footStart: number, pad: number) {
  const spec = layout === 'ledge' ? { gap: FL_GAP, inset: FL_INSET, pitch: FL_PITCH, join: 70 } : layout === 'shelf' ? { gap: 18, inset: 18, pitch: 90 + V_ROOM, join: 50 } : layout === 'billy' ? { gap: 40, inset: 51, pitch: 86, join: 82 } : { gap: 40, inset: 60, pitch: 88, join: 80 };
  // Books as big as a single unit would hold them: the books are the focus,
  // and the shelving around them may run off the edges.
  // One or two books: bigger, centered like any other set.
  const few = books.length <= 2;
  const cap = few ? 0.8 : 0.55;
  // A lone book in Billy or Athenaeum is sized so its two-book nook fits.
  const lone = books.length === 1 && (layout === 'billy' || layout === 'athenaeum');
  const fit = (w: number) => lone ? (w - spec.gap) / 2 : w;
  const L0 = layout === 'ledge'
    ? slotLayout(books, area.w - FL_INSET * 2, area.h, FL_GAP, FL_PITCH, 0, area.h * 0.55)
    : layout === 'shelf'
    ? slotLayout(books, area.w - 36, area.h, spec.gap, 84 + V_ROOM, 0, area.h * cap)
    : layout === 'billy'
      ? slotLayout(books, fit(area.w - 102), area.h - 78, spec.gap, 0, 44 + 16 * 0.45 + BILLY_DEEP + 20, (area.h - 78) * cap)
      : slotLayout(books, fit(area.w - 120), area.h - 166, spec.gap, 0, 46 + 22 * 0.45 + LIB_DEEP + 22, (area.h - 166) * cap);
  // A lone Billy or Athenaeum book sits centered in a nook sized for two.
  const nook = lone && L0.rows.length === 1;
  // One or two Billy or Athenaeum books: the cabinet's top shows above them,
  // with the books still centered in the image.
  const topped = few && L0.rows.length === 1 && (layout === 'billy' || layout === 'athenaeum');
  // Vitsoe: the books' top row is the wall's top shelf, so there's no shelf
  // above it and the tracks are cut off just above the books, like the site.
  const open = layout === 'shelf';
  const slotW = L0.slotW, slotH = slotW / BOOK_ASPECT;
  spec.pitch += slotH * TAG_ROOM;
  const C0 = L0.cols, R0 = L0.rows.length;
  // Floating shelves aren't a continuous unit, so there's no wall of them:
  // just a plank under each row of books, longer than the row so there's
  // room on either side of the last books.
  if (layout === 'ledge') {
    const rowW = C0 * slotW + (C0 - 1) * FL_GAP;
    const plankW = Math.min(W - 40, rowW + slotW * 1.5 + 2 * FL_INSET);
    const inset = (plankW - rowW) / 2;
    FORCE_COLS = C0;
    try { drawLedge(ctx, books, p, { x: W / 2 - plankW / 2, y: area.y, w: plankW, h: area.h }, inset); }
    finally { FORCE_COLS = 0; }
    return;
  }
  // A bay is as wide as the books' columns, so they fill the middle one.
  // A single book gets a nook wide enough for two, and sits centered in it.
  const BAY = C0 === 1 ? (nook ? 2 : 3) : C0;
  const bayIn = BAY * slotW + (BAY - 1) * spec.gap;       // books' room in a bay
  const bayW = bayIn + spec.inset * 2;                     // the box a bay is drawn in
  const step = bayW + spec.join;                           // one unit to the next
  const nb = Math.ceil(W / step / 2) * 2 + 3;              // odd, past both edges
  const C = nb * BAY;
  const extraR = Math.ceil((H / 2) / (slotH + spec.pitch)) + 1;
  const above = topped || open ? 0 : extraR;                       // rows over the books
  const R = R0 + above + extraR;
  // Every spot: a book, an empty spot, or null under a two-slot decoration.
  const ghost: ShareBook = { title: '', author: '', img: null, ghost: true };
  const grid: (ShareBook | null)[] = Array.from({ length: C * R }, () => ghost);
  const c0 = Math.floor((C - C0) / 2);
  L0.rows.forEach((row, j) => {
    // A short row sits centered under the row above, half a slot over when
    // it's an odd number of spots short. Shelves have no fixed spots.
    const half = (Math.max(C0, nook ? BAY : 0) - row.cols) / 2;
    let col = c0 + Math.floor(half);
    const nudge = half - Math.floor(half);
    row.items.forEach(it => {
      grid[(above + j) * C + col] = nudge ? { ...books[it.k], nudge } : books[it.k];
      for (let s = 1; s < it.span; s++) grid[(above + j) * C + col + s] = null;
      col += it.span;
    });
  });
  const bh = R * (slotH + spec.pitch) + 400;
  const cy = area.y + area.h / 2;
  // The books' middle sits at the canvas middle.
  const colX = (c: number) => Math.floor(c / BAY) * step + spec.inset + (c % BAY) * (slotW + spec.gap);
  const cN = nook ? Math.max(C0, BAY) : C0;
  const x0 = W / 2 - (colX(c0) + colX(c0 + cN - 1) + slotW) / 2;

  // Drawn on its own layer, then faded at the top and bottom, so it fades
  // into any background, a photo included.
  const layer = document.createElement('canvas');
  layer.width = W; layer.height = H;
  const lc = layer.getContext('2d')!;
  const drawWall = (target: CanvasRenderingContext2D, top: number) => {
    FORCE_COLS = BAY;
    // Vitsoe: one continuous run of shelves across the whole wall, drawn
    // after every unit's tracks so the shelves sit in front of them.
    const shelfCanvas = document.createElement('canvas');
    shelfCanvas.width = layout === 'shelf' ? target.canvas.width : 1; shelfCanvas.height = layout === 'shelf' ? target.canvas.height : 1;
    const shelfLayer = shelfCanvas.getContext('2d')!;
    let shelvesDone = false;
    if (layout === 'shelf') { WALL_PASS = 1; TRACK_CUT = true; }
    LATE = [];
    try {
      for (let k = 0; k < nb; k++) {
        const box = { x: x0 + k * step, y: top, w: bayW, h: bh };
        if (box.x > W + 200 || box.x + bayW < -200) continue;
        const sub: ShareBook[] = [];
        for (let r = 0; r < R; r++) for (let c = 0; c < BAY; c++) { const b = grid[r * C + k * BAY + c]; if (b) sub.push(b); }
        if (layout === 'shelf') {
          drawShelf(target, sub, p, box, W, H);
          if (!shelvesDone) { WALL_PASS = 2; drawShelf(shelfLayer, sub, p, box, W, H); WALL_PASS = 1; shelvesDone = true; }
        }
        else if (layout === 'billy') drawBilly(target, sub, p, box, W);
        else drawAthenaeum(target, sub, p, box, W);
      }
      if (shelvesDone) target.drawImage(shelfCanvas, 0, 0);
      const late = LATE, td = TAG_DARK, paint = TAG_STARS ? paintStarTags : paintTags;
      later(() => paint(target, late, td));
    } finally { FORCE_COLS = 0; WALL_PASS = 0; TRACK_CUT = false; LATE = null; }
  };
  // Measure first: books centered on their area, unless they're taller than
  // it, in which case they start just below the heading and the overflow
  // goes down instead of up into the text (staying clear of a footer).
  let top0 = cy - bh / 2;
  deferred = [];
  span = { top: Infinity, bot: -Infinity };
  const scratch = document.createElement('canvas'); scratch.width = 1; scratch.height = 1;
  try { drawWall(scratch.getContext('2d')!, top0); } finally { deferred = null; }
  if ((topped || open) && span.bot > span.top) {
    // No shelving above the books, so center the books themselves.
    const mid = (span.top + span.bot) / 2;
    top0 += cy - mid;
    span = { top: span.top + cy - mid, bot: span.bot + cy - mid };
  }
  if (span.bot > span.top && span.top < area.y) {
    const limit = footStart < H ? footStart - 40 : H - 24;
    const dy = Math.max(0, Math.min(area.y - span.top, limit - span.bot));
    top0 += dy;
  }
  deferred = [];
  span = { top: Infinity, bot: -Infinity };
  const books2 = deferred;
  try { drawWall(lc, top0); } finally { deferred = null; }

  // Solid under the heading and footer, then easing in toward the books.
  let topSolid = headEnd ? headEnd + 30 : pad;
  let topEnd = topSolid + (headEnd ? 200 : 160);
  let botSolid = footStart < H ? footStart - 30 : H - pad;
  let botEnd = botSolid - 180;
  // Never fade the books' rows: keep the shelving solid from a little above
  // the top book to below the shelf the bottom books stand on, and squeeze
  // the fade into whatever room is left.
  if (span.bot > span.top) {
    const keepTop = span.top - 24;
    const keepBot = span.bot + (layout === 'shelf' ? 70 : layout === 'billy' ? 60 : 80);
    if (topEnd > keepTop) { topEnd = keepTop; topSolid = Math.min(topSolid, topEnd - 60); }
    if (botEnd < keepBot) { botEnd = keepBot; botSolid = Math.max(botSolid, Math.min(H, botEnd + 60)); }
  }
  // Fade only toward an edge that has text on it; with no heading (or no
  // footer) the shelving runs full bleed to that edge.
  const fadeTop = headEnd > 0 && !topped && !open, fadeBot = footStart < H;
  if (fadeTop || fadeBot) {
    const g = lc.createLinearGradient(0, 0, 0, H);
    const at = (y: number) => Math.max(0, Math.min(1, y / H));
    if (fadeTop) {
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(at(topSolid), 'rgba(0,0,0,0)');
      g.addColorStop(at((topSolid + topEnd) / 2), 'rgba(0,0,0,0.45)');
      g.addColorStop(at(topEnd), 'rgba(0,0,0,1)');
    } else g.addColorStop(0, 'rgba(0,0,0,1)');
    if (fadeBot) {
      g.addColorStop(at(botEnd), 'rgba(0,0,0,1)');
      g.addColorStop(at((botSolid + botEnd) / 2), 'rgba(0,0,0,0.45)');
      g.addColorStop(at(botSolid), 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
    } else g.addColorStop(1, 'rgba(0,0,0,1)');
    lc.globalCompositeOperation = 'destination-in';
    lc.fillStyle = g;
    lc.fillRect(0, 0, W, H);
    lc.globalCompositeOperation = 'source-over';
  }
  books2.forEach(f => f());
  ctx.drawImage(layer, 0, 0);
}

function drawGrid(ctx: CanvasRenderingContext2D, books: ShareBook[], o: ShareOptions, p: Palette, box: Box, measure = false): number {
  const gap = books.length > 6 ? 22 : 30;
  // Stars go under the title and author (or under the cover alone, with
  // titles off), only when some book has a rating.
  const stars = o.ratings && books.some(b => !b.decor && b.rating);
  const titled = o.titles;
  const labels = titled || stars;
  // Label size depends on how big the covers end up, so try once, then refine.
  const labelFor = (rowH: number) => {
    const t = Math.max(17, Math.min(32, rowH * 0.075));
    const s = t * 0.78;
    return { t, a: t * 0.82, s, h: labels ? (titled ? t * 1.25 + t * 0.82 * 1.3 : 0) + (stars ? s * 1.5 : 0) + 22 : 0 };
  };
  let L = slotLayout(books, box.w, box.h, gap, gap + 6, labelFor(400).h, box.h * 0.62);
  let lab = labelFor(L.slotH);
  L = slotLayout(books, box.w, box.h, gap, gap + 6, lab.h, box.h * 0.62);
  const rowGap = gap + 6;
  // A label is about as wide as its cover: out to the slot's edge (a narrow
  // cover is centered in its slot) and a little into the gap, never more,
  // so long titles don't run off and unbalance the grid.
  const reach = 0.4;
  const labelW = (coverW: number, slotW: number) => (slotW + coverW) / 2 + gap * reach;
  const coverW = (b: ShareBook) => Math.min(L.slotW, L.slotH * imgRatio(b));
  // A title longer than that wraps to a second line, and the covers shrink
  // a little to make room for it.
  let extra = 0;
  if (titled) {
    const long = () => {
      setFont(ctx, lab.t, SANS, 600);
      return books.some(b => !b.decor && ctx.measureText(b.title).width > labelW(coverW(b), L.slotW));
    };
    if (long()) {
      for (let i = 0; i < 2; i++) {
        L = slotLayout(books, box.w, box.h, gap, gap + 6, lab.h + lab.t * 1.12, box.h * 0.62);
        lab = labelFor(L.slotH);
      }
      extra = lab.t * 1.12;
    }
  }
  if (measure) return L.cols;
  // A caption has up to four lines: an author too long for one line takes two,
  // and a title may take three when its author takes one. Every row keeps room
  // for the tallest caption (a decoration has none). Grids whose captions
  // already fit don't change.
  const authorLines = (b: ShareBook, w: number) => {
    setFont(ctx, lab.a, SANS, 400);
    const cut = capLines(ctx, b.author, w, 2, gap * reach);
    // Even the two lines out, but keep initials together (J. R. R. / Tolkien).
    // Initials stay together, and a hyphenated word stays where it was broken.
    const lines = cut.length > 1 && /[-.]$/.test(cut[0]) ? cut : noWidow(cut, (_i, s) => ctx.measureText(s).width <= w);
    return lines.length ? lines.map(l => ellipsize(ctx, l, w)) : [''];
  };
  const titleLines = (b: ShareBook, w: number) => {
    const max = authorLines(b, w).length > 1 ? 2 : 3;
    setFont(ctx, lab.t, SANS, 600);
    return capLines(ctx, b.title, w, max, gap * reach);
  };
  const base = extra;
  let room = base;
  // Narrower covers can wrap more text, so refit until it settles. The room
  // only ever grows, so a caption can't flip back and forth.
  if (titled) for (let i = 0; i < 8; i++) {
    const need = Math.max(0, ...books.filter(b => !b.decor).map(b => {
      const w = labelW(coverW(b), L.slotW);
      return (Math.max(1, titleLines(b, w).length) - 1) * lab.t * 1.12 + (authorLines(b, w).length - 1) * lab.a * 1.2;
    }));
    if (need <= room + 0.01) break;
    room = need;
    // The covers shrink; long names and titles never change the columns.
    FORCE_COLS = L.cols;
    try { L = slotLayout(books, box.w, box.h, gap, gap + 6, lab.h + room, box.h * 0.62); } finally { FORCE_COLS = 0; }
    lab = labelFor(L.slotH);
  }
  const lineH = lab.t * 1.12;
  const labH = lab.h + room;
  const total = L.rows.length * (L.slotH + labH) + rowGap * (L.rows.length - 1);
  let y = box.y + (box.h - total) / 2;
  for (const row of L.rows) {
    const items = placeRow(books, row, L, box.x, box.w, y, gap);
    // Each author sits right under its own title, so a title that wraps
    // doesn't push the others' authors down.
    setFont(ctx, lab.t, SANS, 600);
    const lw = (it: (typeof items)[number]) => Math.min(labelW(it.w, it.slotW), box.x + box.w - it.x);
    const titles = items.map(it => it.b.decor || !titled ? [] : titleLines(it.b, lw(it)));
    items.forEach((it, n) => {
      const b = it.b;
      if (b.decor) { drawDecor(ctx, b, it.x, it.y, it.w, it.h, p, false); return; }
      const authors = titled ? authorLines(b, lw(it)) : [];
      const down = (Math.max(1, titles[n].length) - 1) * lineH;
      const more = (Math.max(1, authors.length) - 1) * lab.a * 1.2;
      drawCover(ctx, b.img, it.x, it.y, it.w, it.h, p);
      if (labels) {
        const w = lw(it);
        ctx.textAlign = 'left';
        const ty = y + L.slotH + 20;
        const textH = titled ? lab.t * 1.25 + lab.a * 1.3 + down + more : 0;
        const inkH = textH + (stars ? lab.s * 1.5 : 0);
        if (titled) {
          setFont(ctx, lab.t, SANS, 600);
          ctx.fillStyle = p.text;
          ink(ctx, p, 'text', it.x, ty, w, inkH);
          titles[n].forEach((line, i) => ctx.fillText(line, it.x, ty + lab.t * 0.9 + i * lineH));
          setFont(ctx, lab.a, SANS, 400);
          ctx.fillStyle = p.sub;
          ink(ctx, p, 'sub', it.x, ty, w, inkH);
          authors.forEach((line, i) => ctx.fillText(line, it.x, ty + lab.t * 1.25 + lab.a * 0.95 + down + i * lab.a * 1.2));
        }
        if (stars && b.rating) {
          // Fit the stars to the label width on very narrow covers.
          const size = Math.min(lab.s, w / (5 + STAR_GAP * 4));
          ctx.fillStyle = p.text;
          ink(ctx, p, 'text', it.x, ty, w, inkH);
          drawStars(ctx, b.rating, it.x, ty + textH + (titled ? lab.s * 0.2 : 0), size);
        }
        noInk(ctx);
      }
    });
    y += L.slotH + labH + rowGap;
  }
  return L.cols;
}

// Large text: titles and authors bigger and set in full, wrapping to as many
// lines as they need; the covers shrink to make room. The text steps down, one
// size for the whole grid, until every word fits its column and the covers
// aren't too small, but never below LARGE_FLOOR; there, a word that still
// doesn't fit is hyphenated. So is a very long word at any size, rather than
// shrink the whole grid for it. If no size leaves the covers big enough, it's
// set as a regular grid.
const LARGE_FLOOR = 22, LONG_WORD = 14;
function wrapAll(ctx: CanvasRenderingContext2D, text: string, w: number) {
  if (!text) return [];
  // Words that have to be hyphenated are left where the breaks put them.
  if (text.split(/\s+/).some(x => ctx.measureText(x).width > w)) return cardLines(ctx, text, w, 99);
  return noWidow(wrap(ctx, text, w), (_i, s) => ctx.measureText(s).width <= w);
}
function drawGridLarge(ctx: CanvasRenderingContext2D, books: ShareBook[], o: ShareOptions, p: Palette, box: Box) {
  const gap = books.length > 6 ? 22 : 30, rowGap = gap + 10;
  const stars = o.ratings && books.some(b => !b.decor && b.rating);
  const titled = o.titles;
  const labelW = (coverW: number, slotW: number) => (slotW + coverW) / 2 + gap * 0.4;
  const floor = box.h * (books.length > 6 ? 0.1 : 0.16);
  // Each book's label as set at a slot width: its lines and height.
  const label = (b: ShareBook, sw: number, t: number, a: number, s: number) => {
    if (b.decor) return { tl: [] as string[], al: [] as string[], h: 0, fits: true };
    const floorSize = t <= LARGE_FLOOR;
    const cw = Math.min(sw, (sw / BOOK_ASPECT) * imgRatio(b)), w = labelW(cw, sw);
    setFont(ctx, t, SANS, 600); const tl = titled ? wrapAll(ctx, b.title, w) : [];
    setFont(ctx, a, SANS, 400); const al = titled ? wrapAll(ctx, b.author, w) : [];
    // A word wider than its label would run into the next book.
    let fits = true;
    const check = (text: string) => { if (!floorSize && text.split(/\s+/).some(x => x.length <= LONG_WORD && ctx.measureText(x).width > w)) fits = false; };
    if (titled) { setFont(ctx, t, SANS, 600); check(b.title); setFont(ctx, a, SANS, 400); check(b.author); }
    const h = 22 + (titled ? Math.max(1, tl.length) * t * 1.12 + t * 0.13 + (al.length ? 6 + al.length * a * 1.2 : 0) : 0) + (stars && b.rating ? s * 1.5 : 0) + 6;
    return { tl, al, h, fits };
  };
  type Pick = { rows: SlotRow[]; sw: number; t: number; a: number; s: number; rowH: number[] };
  const maxCols = drawGrid(ctx, books, { ...o, largeText: false }, p, { ...box, x: box.x + 16, w: box.w - 32 }, true);
  let pick: Pick | null = null;
  for (const t of [40, 38, 36, 34, 32, 30, 28, 26, 24, LARGE_FLOOR]) {
    const a = t < 30 ? Math.round(t * 0.85) : Math.max(28, Math.round(t * 0.85)), s = t < 30 ? Math.round(t * 0.78) : Math.max(26, Math.round(t * 0.78));
    // Each column count at the widest slots whose covers and labels fit (a
    // row's labels are as tall as its tallest); the biggest covers win.
    let best: Pick | null = null;
    // Never more columns than the regular grid uses: larger text shrinks the
    // books rather than reflowing the grid (a 2 by 2 stays 2 by 2).
    for (let cols = 1; cols <= maxCols; cols++) {
      const rows = packRows(books, cols);
      if (Math.max(...rows.map(r => r.cols)) < cols) break;
      const maxW = Math.min((box.w - gap * (cols - 1)) / cols, box.h * 0.62 * BOOK_ASPECT);
      for (let sw = Math.floor(maxW); sw > 20; sw -= 4) {
        const labs = rows.map(r => r.items.map(it => label(books[it.k], sw, t, a, s)));
        // Narrower slots only fit fewer words, so there's no use going on.
        if (labs.some(r => r.some(l => !l.fits))) break;
        const rowH = labs.map(r => Math.max(...r.map(l => l.h)));
        const total = rows.length * (sw / BOOK_ASPECT) + rowH.reduce((x, y) => x + y, 0) + (rows.length - 1) * rowGap;
        if (total <= box.h) { if (!best || sw > best.sw * 1.02) best = { rows, sw, t, a, s, rowH }; break; }
      }
    }
    if (best && best.sw / BOOK_ASPECT >= floor) { pick = best; break; }
  }
  if (!pick) { drawGrid(ctx, books, { ...o, largeText: false }, p, box); return; }
  const { rows, sw, t, a, s, rowH } = pick;
  const L: SlotLayout = { rows, slotW: sw, slotH: sw / BOOK_ASPECT, cols: Math.max(...rows.map(r => r.cols)) };
  const lineH = t * 1.12;
  const total = rows.length * L.slotH + rowH.reduce((x, y) => x + y, 0) + rowGap * (rows.length - 1);
  let y = box.y + (box.h - total) / 2;
  rows.forEach((row, j) => {
    const items = placeRow(books, row, L, box.x, box.w, y, gap);
    for (const it of items) {
      const b = it.b;
      if (b.decor) { drawDecor(ctx, b, it.x, it.y, it.w, it.h, p, false); continue; }
      drawCover(ctx, b.img, it.x, it.y, it.w, it.h, p);
      const lab = label(b, sw, t, a, s);
      let ty = y + L.slotH + 20;
      ctx.textAlign = 'left';
      if (titled) {
        setFont(ctx, t, SANS, 600);
        ctx.fillStyle = p.text;
        lab.tl.forEach((line, i) => ctx.fillText(line, it.x, ty + t * 0.9 + i * lineH));
        ty += Math.max(1, lab.tl.length) * lineH + t * 0.13;
        setFont(ctx, a, SANS, 400);
        ctx.fillStyle = p.sub;
        if (lab.al.length) { ty += 6; lab.al.forEach((line, i) => ctx.fillText(line, it.x, ty + a * 0.95 + i * a * 1.2)); ty += lab.al.length * a * 1.2; }
      }
      if (stars && b.rating) {
        ctx.fillStyle = p.text;
        drawStars(ctx, b.rating, it.x, ty + (titled ? s * 0.25 : 0), Math.min(s, labelW(it.w, it.slotW) / (5 + STAR_GAP * 4)));
      }
    }
    y += L.slotH + rowH[j] + rowGap;
  });
}

// A caption as `clampLines` sets it, unless a word is too wide to stand whole.
function capLines(ctx: CanvasRenderingContext2D, text: string, w: number, max: number, over = 0) {
  return text.split(/\s+/).some(x => ctx.measureText(x).width > w + over) ? cardLines(ctx, text, w, max, over) : clampLines(ctx, text, w, max);
}

// Two columns, two rows at most, each cover at the outer edge of its half
// with its title, author and stars beside it. Three books leave the last
// spot empty rather than centering the third, so the grid stays even.
function drawGridSide(ctx: CanvasRenderingContext2D, books: ShareBook[], o: ShareOptions, p: Palette, box: Box) {
  const stars = o.ratings && books.some(b => !b.decor && b.rating);
  const rows = Math.ceil(books.length / 2);
  const colGap = 40, rowGap = 44, gutter = 22;
  const cellW = (box.w - colGap) / 2;
  const rowH = rows > 1 ? (box.h - rowGap) / 2 : box.h;
  const large = !!o.largeText;
  // Large text: the text column takes more of each half, and the text steps
  // down only if a title and author can't otherwise fit beside the cover.
  const sizeFor = (t: number) => {
    const a = large ? Math.max(28, Math.round(t * 0.85)) : t * 0.82, s = large ? Math.max(26, t * 0.78) : t * 0.78;
    const coverAt = (b: ShareBook) => {
      const ar = imgRatio(b);
      const w = Math.min(rowH * ar, cellW - gutter - Math.max(cellW * (large ? 0.52 : 0.38), t * 6.5));
      return { w, h: w / ar };
    };
    return { t, a, s, lineH: t * 1.16, coverAt };
  };
  let S = sizeFor(Math.max(20, Math.min(28, rowH * 0.064)));
  if (large) for (const t0 of [38, 36, 34, 32, 30, 28]) {
    S = sizeFor(t0);
    const fits = books.every(b => {
      if (b.decor) return true;
      const c = S.coverAt(b), tw = cellW - c.w - gutter;
      setFont(ctx, S.t, SANS, 600); const tl = capLines(ctx, b.title, tw, 99).length;
      setFont(ctx, S.a, SANS, 400); const al = b.author ? capLines(ctx, b.author, tw, 99).length : 0;
      return tl * S.lineH + (al ? 8 + al * S.a * 1.2 : 0) + (stars && b.rating ? 14 + S.s : 0) <= rowH;
    });
    if (fits) break;
  }
  const { t, a, s, lineH, coverAt } = S;
  const top = box.y + (box.h - (rows * rowH + (rows - 1) * rowGap)) / 2;
  // A decoration stands in its spot at its height beside a paperback, its
  // base on the covers' baseline, with no caption.
  const ref = books.filter(b => !b.decor).map(b => coverAt(b));
  const bookH = Math.max(...ref.map(c => c.h)), bookW = Math.max(...ref.map(c => c.w));
  books.forEach((b, i) => {
    const col = i % 2, row = Math.floor(i / 2);
    if (b.decor) {
      const h = Math.min(rowH, bookH * b.decor), w = Math.min(cellW, h * imgRatio(b));
      const x = box.x + col * (cellW + colGap) + Math.max(0, (bookW - w) / 2);
      const y = top + row * (rowH + rowGap) + (rowH + bookH) / 2 - h;
      drawDecor(ctx, b, x, y, w, h, p, false);
      return;
    }
    const c = coverAt(b);
    const x = box.x + col * (cellW + colGap);
    const y = top + row * (rowH + rowGap) + (rowH - c.h) / 2;
    drawCover(ctx, b.img, x, y, c.w, c.h, p);
    const tx = x + c.w + gutter, tw = box.x + col * (cellW + colGap) + cellW - tx;
    setFont(ctx, t, SANS, 600);
    const title = large ? wrapAll(ctx, b.title, tw) : capLines(ctx, b.title, tw, 4);
    setFont(ctx, a, SANS, 400);
    const author = !b.author ? [] : large ? wrapAll(ctx, b.author, tw) : capLines(ctx, b.author, tw, 3);
    const rated = stars && b.rating ? b.rating : 0;
    const textH = title.length * lineH + (author.length ? 8 + author.length * a * 1.2 : 0) + (rated ? 14 + s : 0);
    // Centered on the cover by its ink: from the top of the title's capitals
    // to the last baseline (or the foot of the stars).
    const inkTop = t * 0.2;
    let inkBottom = t * 0.9 + (title.length - 1) * lineH;
    if (author.length) inkBottom = title.length * lineH + 8 + a * 0.92 + (author.length - 1) * a * 1.2;
    if (rated) inkBottom = textH;
    let ty = y + c.h / 2 - (inkTop + inkBottom) / 2;
    ctx.textAlign = 'left';
    setFont(ctx, t, SANS, 600);
    ctx.fillStyle = p.text;
    ink(ctx, p, 'text', tx, ty, tw, textH);
    title.forEach((line, k) => ctx.fillText(line, tx, ty + t * 0.9 + k * lineH));
    ty += title.length * lineH;
    if (author.length) {
      ty += 8;
      setFont(ctx, a, SANS, 400);
      ctx.fillStyle = p.sub;
      ink(ctx, p, 'sub', tx, ty, tw, textH);
      author.forEach((line, k) => ctx.fillText(line, tx, ty + a * 0.92 + k * a * 1.2));
      ty += author.length * a * 1.2;
    }
    if (rated) {
      ctx.fillStyle = p.text;
      ink(ctx, p, 'text', tx, ty, tw, textH);
      drawStars(ctx, rated, tx, ty + 14, Math.min(s, tw / (5 + STAR_GAP * 4)));
    }
    noInk(ctx);
  });
}

function drawShelf(ctx: CanvasRenderingContext2D, books: ShareBook[], p: Palette, box: Box, W: number, H: number) {
  TAGS = [];
  // A Vitsoe 606, matching the site: slim aluminium tracks up both sides and
  // thin powder-coated steel shelves with a folded front lip. The books stand
  // on the front of each shelf's top surface, so no cover is hidden.
  const gap = 18;
  const LIP_MAX = 40, below = 44; // deepest lip, then room for its shadow
  const inner = { ...box, x: box.x + 18, w: box.w - 36 };
  const reserve = LIP_MAX + below + V_ROOM;
  // Every shelf is the same height apart: a paperback's height plus the shelf.
  const L = slotLayout(books, inner.w, inner.h, gap, reserve, 0, inner.h * 0.55);
  const rows = L.rows;
  const total = (L.slotH + reserve) * rows.length - below - V_ROOM;
  let y = inner.y + (inner.h - total) / 2;

  const dark = p.dark;
  const TRACK = 14;
  const xL = box.x - 32, xR = box.x + box.w + 32 - TRACK;

  // E-Track: satin aluminium with a column of slots.
  // On a full wall the tracks end a little above the top row of books,
  // cut clean with slightly rounded ends.
  const t0 = TRACK_CUT ? Math.round(y - Math.max(10, L.slotH * 0.06)) : 0;
  const track = (x: number) => {
    const g = ctx.createLinearGradient(x, 0, x + TRACK, 0);
    const stops = dark
      ? ['#4a4b4e', '#6d6f73', '#7a7c80', '#66686c', '#3e3f42']
      : ['#b9bbbe', '#d8dadd', '#e6e7e9', '#d4d6d9', '#b3b5b8'];
    stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
    ctx.fillStyle = g;
    if (t0 > 0) {
      ctx.beginPath(); ctx.roundRect(x, t0, TRACK, H - t0, [3, 3, 0, 0]); ctx.fill();
      // A faint highlight along the cut end.
      ctx.fillStyle = dark ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.7)';
      ctx.fillRect(x + 1, t0, TRACK - 2, 1);
    } else ctx.fillRect(x, 0, TRACK, H);
    ctx.fillStyle = dark ? 'rgba(0,0,0,0.45)' : 'rgba(40,42,46,0.32)';
    for (let sy = t0 > 0 ? t0 + 14 : 16; sy < H; sy += 22) ctx.fillRect(x + TRACK / 2 - 1.5, sy, 3, 10);
  };
  if (WALL_PASS !== 2) { track(xL); track(xR); }

  const sx = WALL_PASS === 2 ? 0 : xL - 6, sw = WALL_PASS === 2 ? W : xR + TRACK + 6 - sx;
  for (const row of rows) {
    if (WALL_PASS !== 1) {
    const lip = Math.round(Math.min(LIP_MAX, Math.max(22, L.slotH * 0.08)));
    const seat = Math.round(lip * 0.4), surface = Math.round(lip * 0.8);
    const top = y + L.slotH - Math.round(seat * 0.55);
    const face = top + surface;

    // Soft shadow on the wall under the shelf.
    ctx.save();
    ctx.shadowColor = `rgba(0,0,0,${dark ? 0.5 : 0.2})`;
    ctx.shadowBlur = 26;
    ctx.shadowOffsetY = 14;
    ctx.fillStyle = dark ? '#2c2d30' : '#e4e2dc';
    ctx.fillRect(sx, face, sw, lip);
    ctx.restore();

    // Top surface, a touch darker toward the wall.
    const tg = ctx.createLinearGradient(0, top, 0, face);
    tg.addColorStop(0, dark ? '#3c3d41' : '#e9e7e2');
    tg.addColorStop(1, dark ? '#4a4b4f' : '#f6f5f1');
    ctx.fillStyle = tg;
    ctx.fillRect(sx, top, sw, surface);

    // Front lip: a bright folded edge, then shading down.
    const fg = ctx.createLinearGradient(0, face, 0, face + lip);
    if (dark) {
      fg.addColorStop(0, '#55575b'); fg.addColorStop(0.08, '#36373a');
      fg.addColorStop(0.6, '#2e2f32'); fg.addColorStop(1, '#202124');
    } else {
      fg.addColorStop(0, '#fcfbf9'); fg.addColorStop(0.08, '#ebe9e4');
      fg.addColorStop(0.6, '#e4e2dc'); fg.addColorStop(0.95, '#d9d7d0'); fg.addColorStop(1, '#c6c4bd');
    }
    ctx.fillStyle = fg;
    ctx.fillRect(sx, face, sw, lip);
    }

    if (WALL_PASS !== 2) for (const it of placeRow(books, row, L, inner.x, inner.w, y, gap)) {
      if (it.b.ghost) continue;
      if (it.b.decor) { drawDecor(ctx, it.b, it.x, it.y, it.w, it.h, p, true, true); continue; }
      drawStanding(ctx, it.b.img, it.x, it.y, it.w, it.h, dark, true, true, it.b.pages);
      { const lip = Math.round(Math.min(LIP_MAX, Math.max(22, L.slotH * 0.08))), seat = Math.round(lip * 0.4);
        tagOf(it, y + L.slotH - Math.round(seat * 0.55) + Math.round(lip * 0.8)); }
    }
    y += L.slotH + reserve;
  }
  drawTags(ctx, p.dark);
}

// Ledge (floating shelves): wooden planks on the wall with no visible brackets, seen
// a little from above, so each plank's top runs back toward a vanishing point
// at the middle of the image, like the old Leopard dock. Light oak, or walnut
// on dark backgrounds.
const FL_GAP = 40, FL_INSET = 64, FL_PITCH = 120;

// Shelf tags: a small card under each book with its title and author, or
// its star rating, like a bookshop shelf label. Collected while books are
// placed and drawn after, so they sit over the shelf front.
type Tag = { x: number; w: number; y: number; b: ShareBook };
let TAGS: Tag[] | null = null;
let SHELF_TAGS = false;          // set per render from o.shelfCard on shelf layouts
let TAG_STARS = false;          // the cards show star ratings (unrated books get none)
let TAG_ROOM = 0;               // extra room under each row for the tags, as a share of the book height
let LATE: Tag[] | null = null;  // full shelves: tags drawn after the shelving
let TAG_DARK = false;
const tagOf = (it: { x: number; w: number; y: number; h: number; b: ShareBook }, y: number) => {
  if (TAGS && SHELF_TAGS && !it.b.ghost && (!TAG_STARS || it.b.rating)) TAGS.push({ x: it.x, w: it.w, y, b: it.b });
};
function drawTags(ctx: CanvasRenderingContext2D, dark: boolean) {
  if (!TAGS) return;
  const list = TAGS; TAGS = null;
  const stars = TAG_STARS;
  if (list.length) {
    // The cards' real height, so the shelves are placed clear of the footer.
    ctx.save();
    const h = stars ? Math.max(...list.map(t => t.w)) * 0.25 : textCards(ctx, list).h;
    ctx.restore();
    for (const t of list) mark(t.y, h);
  }
  if (LATE) { LATE.push(...list); TAG_DARK = dark; return; }
  later(() => (stars ? paintStarTags : paintTags)(ctx, list, dark));
}
// The card itself, in every shelf layout and for both kinds of text.
function paintCard(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, dark: boolean) {
  mark(y, h);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.25)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 2;
  ctx.fillStyle = dark ? '#ece6d8' : '#fbf8f1';
  ctx.beginPath(); ctx.roundRect(x, y, w, h, Math.max(2, w * 0.02)); ctx.fill();
  ctx.restore();
}
// Star cards: the same width as the text cards, as tall as the stars need.
function paintStarTags(ctx: CanvasRenderingContext2D, list: Tag[], dark: boolean) {
  if (!list.length) return;
  const w = Math.max(...list.map(t => t.w)) * 0.92, pad = Math.round(w * 0.07);
  const size = w * 0.13, h = size + pad * 2;
  for (const t of list) {
    paintCard(ctx, t.x + (t.w - w) / 2, t.y, w, h, dark);
    ctx.fillStyle = '#1d1a16';
    drawStars(ctx, t.b.rating!, t.x + (t.w - starsWidth(size)) / 2, t.y + pad, size);
  }
}
// Caption and card text: a word too wide on its own is hyphenated, and past
// `max` lines the text ends with an ellipsis.
const TITLE_LINES = 3, AUTHOR_LINES = 2;
// Where to break a word, at or before `fit` letters, leaving at least three on
// each side. A hyphen already in the word comes first. The canvas can't
// hyphenate, so otherwise this takes the nearest likely syllable break (between
// two consonants, or before a consonant and vowel), else just what fits.
// Accents are ignored in telling vowels from consonants.
function breakAt(word: string, fit: number) {
  const vowel = (c = '') => /[aeiouy\u00f8\u00e6\u0153\u0131\u0430\u0435\u0438\u043e\u0443\u044b\u044d\u044e\u044f\u0456\u0454\u03b1\u03b5\u03b7\u03b9\u03bf\u03c5\u03c9]/i.test(c.normalize('NFD').charAt(0));
  const last = Math.min(fit, word.length - 3);
  const dash = Math.max(...['-', '\u2010', '\u2013', '\u2014', '/'].map(d => word.lastIndexOf(d, fit - 1)));
  if (dash >= 2 && word.length - dash > 3) return dash + 1;
  for (let i = last; i >= Math.max(3, last - 6); i--) {
    const a = word[i - 1], b = word[i];
    // Never start a line with the hyphen or slash that was in the word.
    if (/[-\u2010\u2013\u2014\/]/.test(b)) continue;
    if (/(th|ch|sh|ph|ck|gh|wh|qu)/i.test(a + b)) continue;
    if ((!vowel(a) && !vowel(b) && vowel(word[i - 2])) || (vowel(a) && !vowel(b) && vowel(word[i + 1]))) return i;
  }
  const n = last >= 3 ? last : fit;
  return n > 1 && /[-\u2010\u2013\u2014\/]/.test(word[n] ?? '') ? n - 1 : n;
}
// `over` is how far a word may run past the width before it's broken.
function cardLines(ctx: CanvasRenderingContext2D, text: string, maxW: number, max: number, over = 0): string[] {
  const fits = (t: string) => ctx.measureText(t).width <= maxW;
  const whole = (t: string) => ctx.measureText(t).width <= maxW + over;
  // `cut`: this line stops partway through a word; `added`: with our hyphen.
  const lines: { text: string; cut: boolean; added: boolean }[] = [];
  let line = '';
  for (let word of text.normalize('NFC').split(/\s+/).filter(Boolean)) {
    if (line && fits(line + ' ' + word)) { line += ' ' + word; continue; }
    if (line) lines.push({ text: line, cut: false, added: false });
    // Only Latin, Greek and Cyrillic take a hyphen; other scripts just break.
    const hyphen = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]/u.test(word) ? '-' : '';
    let parts = graphemes(word);
    while (!whole(word) && parts.length > 1) {
      let n = parts.length - 1;
      while (n > 1 && !fits(parts.slice(0, n).join('') + hyphen)) n--;
      // The syllable guess counts letters, so only where each is one unit.
      if (hyphen && parts.length === word.length) n = breakAt(word, n);
      const head = parts.slice(0, n).join('');
      const added = !!hyphen && !/[-\u2010\u2013\u2014\/]$/.test(head);
      lines.push({ text: added ? head + '-' : head, cut: true, added });
      parts = parts.slice(n);
      word = parts.join('');
    }
    line = word;
  }
  if (line) lines.push({ text: line, cut: false, added: false });
  if (lines.length <= max) return lines.map(l => l.text);
  const kept = lines.slice(0, max).map(l => l.text);
  const { cut, added } = lines[max - 1];
  const rest = (!cut ? kept[max - 1] + ' ' : added ? kept[max - 1].slice(0, -1) : kept[max - 1]) + lines[max].text;
  // Always marked as cut, even when the joined text happens to fit.
  let end = rest;
  if (!fits(end + '\u2026')) {
    // Back to the last whole word, unless the line is all one word.
    const short = ellipsize(ctx, rest, maxW).slice(0, -1);
    const space = short.lastIndexOf(' ');
    end = rest[short.length] !== ' ' && space > 0 ? short.slice(0, space) : short;
  }
  kept[max - 1] = end.replace(/[\s,;:.\-\u2013\u2014]+$/, '') + '\u2026';
  return kept;
}
// Every card in an image is the same size, that of the largest: as wide as the
// widest book calls for, then as tall as the longest text needs at that width.
// The type sizes follow the width, so they match too.
function textCards(ctx: CanvasRenderingContext2D, list: Tag[]) {
  const w = Math.max(...list.map(t => t.w)) * 0.92, pad = Math.round(w * 0.07);
  const ts = Math.max(11, Math.round(w * 0.085)), as = Math.max(10, Math.round(w * 0.072));
  const cards = list.map(t => {
    setFont(ctx, ts, SANS, 650); const tl = cardLines(ctx, t.b.title || '', w - pad * 2, TITLE_LINES);
    setFont(ctx, as, SANS, 400); const al = t.b.author ? cardLines(ctx, t.b.author, w - pad * 2, AUTHOR_LINES) : [];
    const textH = tl.length * ts * 1.15 + (al.length ? as * 0.3 + al.length * as * 1.2 : 0);
    return { t, tl, al, textH };
  });
  return { w, pad, ts, as, cards, h: pad * 1.6 + Math.max(...cards.map(c => c.textH)) };
}
function paintTags(ctx: CanvasRenderingContext2D, list: Tag[], dark: boolean) {
  if (!list.length) return;
  const { w, ts, as, cards, h } = textCards(ctx, list);
  for (const { t, tl, al, textH } of cards) {
    const x = t.x + (t.w - w) / 2;
    paintCard(ctx, x, t.y, w, h, dark);
    ctx.fillStyle = '#1d1a16'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    let yy = t.y + (h - textH) / 2;    // centered in the card
    setFont(ctx, ts, SANS, 650); for (const l of tl) { ctx.fillText(l, x + w / 2, yy); yy += ts * 1.15; }
    yy += as * 0.3; ctx.fillStyle = '#5c554b';
    setFont(ctx, as, SANS, 400); for (const l of al) { ctx.fillText(l, x + w / 2, yy); yy += as * 1.2; }
  }
  ctx.textAlign = 'left';
}

function drawLedge(ctx: CanvasRenderingContext2D, books: ShareBook[], p: Palette, box: Box, inset = FL_INSET) {
  TAGS = [];
  const dark = p.dark;
  const C = dark
    ? { top: '#5b3b25', topBack: '#3a2416', face: '#4a2e1c', faceLo: '#2c190e', edge: 'rgba(255,214,170,0.22)', shadow: 'rgba(0,0,0,0.6)' }
    : { top: '#d2a777', topBack: '#b98a5c', face: '#c08e5e', faceLo: '#9c6c42', edge: 'rgba(255,244,226,0.7)', shadow: 'rgba(60,40,20,0.32)' };
  const inner = { ...box, x: box.x + inset, w: box.w - inset * 2 };
  const L = slotLayout(books, inner.w, inner.h, FL_GAP, FL_PITCH, 0, inner.h * 0.55);
  const total = (L.slotH + FL_PITCH) * L.rows.length - FL_PITCH;
  let y = inner.y + (inner.h - total) / 2;
  // Seen a little from above: each plank's top shows, and its sides run back
  // and in toward the wall, so the back edge is shorter than the front.
  const depth = Math.max(16, Math.round(L.slotW * 0.2));
  const tuck = depth * 0.95;
  const thick = Math.max(18, Math.round(L.slotW * 0.1));
  const px0 = box.x, px1 = box.x + box.w;
  const GRAIN = 0.3;
  for (const row of L.rows) {
    const front = Math.round(y + L.slotH + depth * 0.4);
    const back = front - depth;
    const bx0 = px0 + tuck, bx1 = px1 - tuck;

    // Soft shadow on the wall under the plank.
    ctx.save();
    ctx.shadowColor = C.shadow;
    ctx.shadowBlur = thick * 1.6;
    ctx.shadowOffsetY = thick * 0.9;
    ctx.fillStyle = C.faceLo;
    ctx.fillRect(px0 + 8, front, px1 - px0 - 16, thick);
    ctx.restore();

    // Top: a trapezoid narrowing toward the wall, darker at the back.
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(bx0, back); ctx.lineTo(bx1, back); ctx.lineTo(px1, front); ctx.lineTo(px0, front); ctx.closePath();
    ctx.clip();
    wood(ctx, px0, back, px1 - px0, depth + 1, C.top, 'h', GRAIN);
    const tg = ctx.createLinearGradient(0, back, 0, front);
    tg.addColorStop(0, dark ? 'rgba(0,0,0,0.45)' : 'rgba(90,55,25,0.32)');
    tg.addColorStop(0.5, 'rgba(0,0,0,0.06)');
    tg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = tg;
    ctx.fillRect(px0, back, px1 - px0, depth + 1);
    ctx.restore();

    // Front face, with a bright edge where it meets the top.
    wood(ctx, px0, front, px1 - px0, thick, C.face, 'h', GRAIN);
    vgrad(ctx, px0, front, px1 - px0, thick, [[0, 'rgba(255,255,255,0.06)'], [1, dark ? 'rgba(0,0,0,0.35)' : 'rgba(80,45,15,0.22)']]);
    ctx.fillStyle = C.edge;
    ctx.fillRect(px0, front, px1 - px0, 1.5);

    // Books stand a little back from the front edge.
    const standY = front - depth * 0.42;
    for (const it of placeRow(books, row, L, inner.x, inner.w, standY - L.slotH, FL_GAP)) {
      if (it.b.ghost) continue;
      if (it.b.decor) { drawDecor(ctx, it.b, it.x, it.y, it.w, it.h, p, true, true); continue; }
      drawStanding(ctx, it.b.img, it.x, it.y, it.w, it.h, dark, true, true, it.b.pages);
      tagOf(it, front);
    }
    y += L.slotH + FL_PITCH;
  }
  drawTags(ctx, dark);
}

// A book standing on a shelf: a tight contact shadow where it stands, and a
// soft one on the back behind it (up and to the side, so it doesn't float).
// A hint of the book's depth on shelves: its pages, seen from a little above.
// A leaning book shows a thin line of page tops; a standing one a sliver of
// its fore edge down the right side. Sized from the page count, like the
// open book's thickness (default 300 pages).
const pageDepth = (w: number, pages?: number) => w * (0.2 + (pages && pages > 0 ? pages : 300) * 0.005) / 13;
function drawPageEdge(c: CanvasRenderingContext2D, bx: number, by: number, bw: number, bh: number, lean: boolean, pages?: number) {
  const t = Math.max(1.5, pageDepth(bw, pages) * (lean ? 0.2 : 0.16));
  c.save();
  if (lean) {
    // Page tops: a strip above the cover.
    const x0 = bx, x1 = bx + bw;  // flush: a paperback
    const g = c.createLinearGradient(0, by - t, 0, by);
    g.addColorStop(0, '#ddd4bf'); g.addColorStop(1, '#f2ebdb');
    c.fillStyle = g;
    c.beginPath(); c.moveTo(x0 + t * 0.4, by - t); c.lineTo(x1 - t * 0.2, by - t); c.lineTo(x1, by); c.lineTo(x0, by); c.closePath(); c.fill();
  } else {
    // Fore edge: a sliver down the right, a touch shaded, turned from the light.
    const y0 = by, y1 = by + bh;  // flush: a paperback
    const g = c.createLinearGradient(bx + bw, 0, bx + bw + t, 0);
    g.addColorStop(0, '#e6dec9'); g.addColorStop(1, '#cfc6b0');
    c.fillStyle = g;
    c.beginPath(); c.moveTo(bx + bw, y0); c.lineTo(bx + bw + t, y0 - t * 0.35); c.lineTo(bx + bw + t, y1 - t * 0.35); c.lineTo(bx + bw, y1); c.closePath(); c.fill();
  }
  // Very faint page lines, unevenly spaced, only where the edge is wide
  // enough for them to read as pages rather than noise.
  if (t >= 4) {
    c.clip();
    c.strokeStyle = 'rgba(110,92,64,0.13)'; c.lineWidth = 0.6;
    let seed = Math.round(bx * 7 + by * 13) % 997 + 1;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    c.beginPath();
    for (let d = 0.8 + rnd() * 1.2; d < t - 0.6; d += 0.9 + rnd() * 1.8) {
      if (lean) { c.moveTo(bx, by - d); c.lineTo(bx + bw, by - d); }
      else { c.moveTo(bx + bw + d, by - t); c.lineTo(bx + bw + d, by + bh); }
    }
    c.stroke();
  }
  c.restore();
}

// Leaning books (Ledge and Vitsoe), as on the site: backs against the wall,
// so a thicker book sits a little lower (further forward), and the whole book
// with its shadows tipped back 12 degrees in perspective about its base.
const LEAN_DEG = 12, LEAN_PERSP = 6.4;
const backsOffset = (w: number, pages?: number) =>
  w * Math.max(-0.02, Math.min(0.07, (pageDepth(w, pages) - pageDepth(w, 300)) / w * 0.2));
function drawLeaning(c: CanvasRenderingContext2D, bx: number, by: number, bw: number, bh: number, flat: CoverDraw) {
  const m = c.getTransform(), k = Math.max(1, Math.hypot(m.a, m.b));
  const pad = Math.ceil(bw * 0.25 + 24);
  const W = bw + pad * 2, H = bh + pad * 2;
  const off = document.createElement('canvas');
  off.width = Math.ceil(W * k); off.height = Math.ceil(H * k);
  const o = off.getContext('2d')!;
  o.scale(k, k);
  flat(o, pad, pad, bw, bh);
  const a = (LEAN_DEG * Math.PI) / 180, D = bw * LEAN_PERSP, sin = Math.sin(a), cos = Math.cos(a);
  const base = by + bh, cx = bx + bw / 2;
  // Height above the base (negative below it) to its place on screen, and back.
  const sc = (hh: number) => D / (D + hh * sin);
  const yAt = (hh: number) => base - hh * cos * sc(hh);
  const hAt = (yd: number) => { const u = base - yd; return (u * D) / (D * cos - u * sin); };
  // One screen row at a time, so neighbouring rows never overlap (which
  // shows as lines through the soft shadows).
  const step = 1 / k;
  const top = Math.floor(yAt(pad + bh) * k) / k, bot = Math.ceil(yAt(-pad) * k) / k;
  for (let yd = top; yd < bot; yd += step) {
    const h0 = hAt(yd), h1 = hAt(yd + step);
    const s0 = pad + bh - h0, s1 = pad + bh - h1;
    if (s1 <= 0 || s0 >= H) continue;
    const a0 = Math.max(0, s0), a1 = Math.min(H, s1);
    const s = sc((h0 + h1) / 2);
    c.drawImage(off, 0, a0 * k, off.width, Math.max(0.01, (a1 - a0) * k), cx + (-pad - bw / 2) * s, yd, W * s, step);
  }
}

function drawStanding(ctx: CanvasRenderingContext2D, img: HTMLImageElement | null, x: number, y: number, w: number, h: number, dark: boolean, topLit = true, lean = false, pages?: number) {
  const standing: CoverDraw = (c, bx, by, bw, bh) => {
    if (lean) { drawLeaning(c, bx, by + backsOffset(bw, pages), bw, bh, flatStanding); return; }
    flatStanding(c, bx, by, bw, bh);
  };
  const flatStanding: CoverDraw = (c, bx, by, bw, bh) => {
    if (!lean) {
      c.fillStyle = `rgba(0,0,0,${dark ? 0.5 : 0.22})`;
      c.fillRect(bx + 1, by + bh - 1, bw - 2, 3);
    }
    c.save();
    if (lean) {
      // Ledge and Vitsoe: the book leans back, its top on the wall and its
      // base a little forward. Same shape as the site's .ledge-lean, scaled
      // from a 156px-wide site cover: a body under the book plus a wedge whose
      // edge runs straight from the top corner out to the base, then blurred.
      const k = bw / 156, sigma = 5 * k, pad = Math.ceil(sigma * 3 + 15 * k) + 8;
      const sc = document.createElement('canvas');
      sc.width = Math.ceil(bw + pad * 2); sc.height = Math.ceil(bh + pad * 2);
      const s = sc.getContext('2d')!;
      const X = 10000, ox = pad - X;
      // Contact where it touches (site: 0 1px 2px).
      s.shadowColor = `rgba(0,0,0,${dark ? 0.55 : 0.32})`;
      s.shadowBlur = 4 * k; s.shadowOffsetX = X; s.shadowOffsetY = 1 * k;
      s.fillStyle = '#000'; s.fillRect(ox, pad, bw, bh);
      // The lean shadow (site: blur 7px, ink .17 / dark .23).
      s.shadowColor = `rgba(0,0,0,${dark ? 0.23 : 0.17})`;
      s.shadowBlur = 2 * sigma; s.shadowOffsetY = 0;
      s.beginPath();
      s.moveTo(ox + 12 * k, pad + 8 * k); s.lineTo(ox + bw + 2 * k, pad + 8 * k);
      s.lineTo(ox + bw + 15 * k, pad + bh + 3 * k); s.lineTo(ox + 12 * k, pad + bh + 3 * k);
      s.closePath(); s.fill();
      c.drawImage(sc, bx - pad, by - pad);
    } else if (topLit) {
      // Vitsoe: lit from above, so the wall shadow is gone at the top edge
      // and pools toward the base, matching the site.
      const blur = Math.max(14, bw * 0.08), pad = Math.ceil(blur * 2) + 8;
      const sc = document.createElement('canvas');
      sc.width = Math.ceil(bw + pad * 2); sc.height = Math.ceil(bh + pad * 2);
      const s = sc.getContext('2d')!;
      s.shadowColor = `rgba(0,0,0,${dark ? 0.7 : 0.3})`;
      s.shadowBlur = blur; s.shadowOffsetX = 10000 + 5; s.shadowOffsetY = 2;
      s.fillStyle = '#000'; s.fillRect(pad - 10000, pad, bw, bh);
      s.globalCompositeOperation = 'destination-in';
      const g = s.createLinearGradient(0, pad, 0, pad + bh);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.35, 'rgba(0,0,0,0.15)'); g.addColorStop(1, 'rgba(0,0,0,1)');
      s.fillStyle = g; s.fillRect(0, 0, sc.width, sc.height);
      c.drawImage(sc, bx - pad, by - pad);
    } else {
      c.shadowColor = `rgba(0,0,0,${dark ? 0.45 : 0.14})`;
      c.shadowBlur = Math.max(12, bw * 0.07);
      c.shadowOffsetX = 5;
      c.shadowOffsetY = -4;
    }
    if (img) drawPageEdge(c, bx, by, bw, bh, lean, pages);
    if (img) c.drawImage(img, bx, by, bw, bh);
    else { c.fillStyle = 'rgba(128,128,128,0.25)'; c.fillRect(bx, by, bw, bh); }
    c.restore();
  };
  mark(y, h);
  if (!captured(img, x, y, w, h, standing)) later(() => standing(ctx, x, y, w, h));
}

function drawBilly(ctx: CanvasRenderingContext2D, books: ShareBook[], p: Palette, box: Box, W: number) {
  TAGS = [];
  // An IKEA Billy, matching the site: a closed white box (black-brown when
  // dark) with thick sides, a back panel, inner walls seen as slivers with
  // their pin holes, shelves showing their top surface, and a plinth.
  const dark = p.dark;
  const C = dark
    ? { front: '#3a332e', edge: '#241f1b', topBack: '#2a2521', topFront: '#362f2a', lip: '#4a423b', back: '#1e1b18', wall: '#2b2622', hole: 'rgba(0,0,0,0.75)' }
    : { front: '#f8f7f3', edge: '#d9d6cf', topBack: '#e9e6df', topFront: '#f5f3ee', lip: '#fdfcfa', back: '#e7e4dd', wall: '#d8d4cb', hole: 'rgba(60,55,45,0.45)' };
  const SIDE = 24, BOARD = 20, SEAT = 16, SURFACE = SEAT + BILLY_DEEP, SLIVER = 11, PLINTH = 58, HEAD = 44;
  const ox = box.x - 40, ow = box.w + 80;          // the cabinet
  const ix = ox + SIDE, iw = ow - SIDE * 2;         // inside it
  const margin = 56;                                // books keep clear of the walls
  const inner = { x: ix + SLIVER + margin, w: iw - (SLIVER + margin) * 2 };
  const gap = 40;
  const perRow = HEAD + SURFACE - SEAT * 0.55 + BOARD;
  const avail = box.h - BOARD - PLINTH;
  const L = slotLayout(books, inner.w, avail, gap, 0, perRow, avail * 0.55);
  const rowH = L.slotH + perRow;
  const total = BOARD + rowH * L.rows.length + PLINTH;
  const y0 = box.y + (box.h - total) / 2;

  // The cabinet, with a soft shadow on the wall and floor.
  ctx.save();
  ctx.shadowColor = `rgba(0,0,0,${dark ? 0.6 : 0.22})`;
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 18;
  ctx.fillStyle = C.front;
  ctx.fillRect(ox, y0, ow, total);
  ctx.restore();
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.08)';
  ctx.lineWidth = 1;
  ctx.strokeRect(ox + 0.5, y0 + 0.5, ow - 1, total - 1);

  // Each bay: back panel shaded under the shelf above, then the side slivers.
  const shelfTops: number[] = [];
  L.rows.forEach((_, i) => {
    const top = y0 + BOARD + rowH * i;
    const shelf = top + HEAD + L.slotH - SEAT * 0.55;
    shelfTops.push(shelf);
    const bh = shelf - top;
    ctx.fillStyle = C.back;
    ctx.fillRect(ix, top, iw, bh);
    const g = ctx.createLinearGradient(0, top, 0, top + bh);
    g.addColorStop(0, 'rgba(0,0,0,0.20)');
    g.addColorStop(Math.min(0.3, 18 / bh), 'rgba(0,0,0,0.07)');
    g.addColorStop(Math.min(0.45, 60 / bh), 'rgba(0,0,0,0.02)');
    g.addColorStop(0.5, 'rgba(0,0,0,0)');
    g.addColorStop(1 - Math.min(0.3, 30 / bh), 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.05)');
    ctx.fillStyle = g;
    ctx.fillRect(ix, top, iw, bh);
    for (const [sx, dir] of [[ix, 1], [ix + iw - SLIVER, -1]] as const) {
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.07)';
      ctx.shadowBlur = 5;
      ctx.shadowOffsetX = 2 * dir;
      ctx.fillStyle = C.wall;
      ctx.fillRect(sx, top, SLIVER, bh);
      ctx.restore();
      ctx.fillStyle = C.hole;
      for (let hy = top + 10; hy < top + bh - 4; hy += 30) {
        ctx.beginPath(); ctx.arc(sx + SLIVER / 2, hy, 2, 0, Math.PI * 2); ctx.fill();
      }
    }
  });

  // Shelves: the top surface (darker toward the back), a bright edge, the front.
  shelfTops.forEach((t, i) => {
    const base = i === shelfTops.length - 1;
    const x = base ? ox : ix, w = base ? ow : iw;
    const tg = ctx.createLinearGradient(0, t, 0, t + SURFACE);
    tg.addColorStop(0, C.topBack);
    tg.addColorStop(1, C.topFront);
    ctx.fillStyle = tg;
    ctx.fillRect(x, t, w, SURFACE);
    ctx.fillStyle = dark ? 'rgba(0,0,0,0.4)' : 'rgba(0,0,0,0.10)';
    ctx.fillRect(x, t, w, 1);
    ctx.fillStyle = C.lip;
    ctx.fillRect(x, t + SURFACE, w, 2);
    ctx.fillStyle = C.front;
    ctx.fillRect(x, t + SURFACE + 2, w, BOARD - 4);
    ctx.fillStyle = C.edge;
    ctx.fillRect(x, t + SURFACE + BOARD - 2, w, 2);
  });

  // Plinth: the sides run to the floor, the toe kick between them is set back.
  const py = shelfTops[shelfTops.length - 1] + SURFACE + BOARD;
  const pg = ctx.createLinearGradient(0, py, 0, py + PLINTH);
  pg.addColorStop(0, dark ? 'rgba(0,0,0,0.35)' : 'rgba(0,0,0,0.16)');
  pg.addColorStop(Math.min(0.3, 8 / PLINTH), dark ? 'rgba(0,0,0,0.15)' : 'rgba(0,0,0,0.04)');
  pg.addColorStop(0.4, 'rgba(0,0,0,0)');
  ctx.fillStyle = pg;
  ctx.fillRect(ox + SIDE / 2, py, ow - SIDE, PLINTH);

  // Books and decorations, standing on the front half of each surface.
  L.rows.forEach((row, i) => {
    const y = y0 + BOARD + rowH * i + HEAD;
    for (const it of placeRow(books, row, L, inner.x, inner.w, y, gap)) {
      if (it.b.ghost) continue;
      if (it.b.decor) { drawDecor(ctx, it.b, it.x, it.y, it.w, it.h, p, true); continue; }
      drawStanding(ctx, it.b.img, it.x, it.y, it.w, it.h, dark, true, false, it.b.pages);
      { const bot = it.y + it.h; const t = shelfTops.reduce((a, v) => Math.abs(v - bot) < Math.abs(a - bot) ? v : a, bot + 1e9); tagOf(it, t + SURFACE); }
    }
  });
  drawTags(ctx, p.dark);
}

// Walnut grain: thin, slightly wavy streaks, drawn once and tiled. Horizontal
// for shelves and moldings, vertical for posts and the back.
const grainCache: Partial<Record<'h' | 'v', HTMLCanvasElement>> = {};
function grain(dir: 'h' | 'v'): HTMLCanvasElement {
  const hit = grainCache[dir];
  if (hit) return hit;
  const S = 512, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  let seed = dir === 'h' ? 7 : 13;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 220; i++) {
    const y = rnd() * S, amp = 1 + rnd() * 4, len = 0.004 + rnd() * 0.01, ph = rnd() * 6.28;
    g.strokeStyle = rnd() < 0.75 ? `rgba(20,10,4,${0.08 + rnd() * 0.22})` : `rgba(255,215,170,${0.03 + rnd() * 0.06})`;
    g.lineWidth = 0.6 + rnd() * 1.8;
    g.beginPath();
    for (let x = -4; x <= S + 4; x += 8) {
      const yy = y + Math.sin(x * len * 6.28 + ph) * amp;
      x < 0 ? g.moveTo(x, yy) : g.lineTo(x, yy);
    }
    g.stroke();
  }
  let out = c;
  if (dir === 'v') {
    out = document.createElement('canvas');
    out.width = out.height = S;
    const o = out.getContext('2d')!;
    o.translate(S / 2, S / 2); o.rotate(Math.PI / 2); o.drawImage(c, -S / 2, -S / 2);
  }
  grainCache[dir] = out;
  return out;
}
function wood(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, dir: 'h' | 'v', strength = 1) {
  if (w <= 0 || h <= 0) return;
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
  const pat = ctx.createPattern(grain(dir), 'repeat');
  if (!pat) return;
  ctx.save();
  ctx.globalAlpha *= strength;
  pat.setTransform?.(new DOMMatrix().translate(x * 0.37, y * 0.61));
  ctx.fillStyle = pat;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}
function vgrad(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, stops: [number, string][]) {
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  stops.forEach(([o, c]) => g.addColorStop(Math.max(0, Math.min(1, o)), c));
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
}

function drawAthenaeum(ctx: CanvasRenderingContext2D, books: ShareBook[], p: Palette, box: Box, W: number) {
  TAGS = [];
  // A Georgian library bookcase in dark walnut, matching the site: a crown
  // cornice with dentils and a gold bead, fluted posts, a boarded back, shelves
  // with forest green leather dust edging, and a molded plinth. One bay.
  const dark = p.dark;
  const C = dark
    ? { wood: '#3b2214', hi: '#573420', lo: '#22130a', back: '#1d0f08' }
    : { wood: '#4a2c1a', hi: '#6b4129', lo: '#2e1a0f', back: '#2a170d' };
  const GOLD = '#c9a45c', GOLD_LO = '#8a6a30', LEATHER = '#0f3d26';
  const SIDE = 40, BOARD = 22, SEAT = 22, SURFACE = SEAT + LIB_DEEP, PLINTH = 70, CORNICE = 74, OVER = 16, HEAD = 46, FRINGE = 13;
  const ox = box.x - 40, ow = box.w + 80;
  const ix = ox + SIDE, iw = ow - SIDE * 2;
  const margin = 60;
  const inner = { x: ix + margin, w: iw - margin * 2 };
  const gap = 40;
  const perRow = HEAD + SURFACE - SEAT * 0.55 + BOARD;
  const avail = box.h - CORNICE - BOARD - PLINTH;
  const L = slotLayout(books, inner.w, avail, gap, 0, perRow, avail * 0.55);
  const rowH = L.slotH + perRow;
  const total = CORNICE + BOARD + rowH * L.rows.length + PLINTH;
  const top0 = box.y + (box.h - total) / 2;   // top of the cornice
  const y0 = top0 + CORNICE;                    // top of the carcass

  // Carcass, with a soft shadow on the wall and floor.
  const bodyH = total - CORNICE;
  ctx.save();
  ctx.shadowColor = `rgba(0,0,0,${dark ? 0.7 : 0.4})`;
  ctx.shadowBlur = 50;
  ctx.shadowOffsetY = 24;
  ctx.fillStyle = C.wood;
  ctx.fillRect(ox, y0, ow, bodyH);
  ctx.restore();
  wood(ctx, ox, y0, ow, bodyH, C.wood, 'v');

  // Bays: boarded back, shadowed under each shelf and toward the sides.
  const shelfTops: number[] = [];
  L.rows.forEach((_, i) => {
    const top = y0 + BOARD + rowH * i;
    const shelf = top + HEAD + L.slotH - SEAT * 0.55;
    shelfTops.push(shelf);
    const bh = shelf - top;
    wood(ctx, ix, top, iw, bh, C.back, 'v');
    ctx.fillStyle = 'rgba(42,23,13,0.55)';
    ctx.fillRect(ix, top, iw, bh);
    for (let bx = ix + 120; bx < ix + iw - 4; bx += 120) {
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(bx, top, 1.5, bh);
      ctx.fillStyle = 'rgba(255,210,170,0.06)'; ctx.fillRect(bx + 1.5, top, 1.5, bh);
    }
    vgrad(ctx, ix, top, iw, bh, [[0, 'rgba(0,0,0,0.6)'], [26 / bh, 'rgba(0,0,0,0.25)'], [80 / bh, 'rgba(0,0,0,0.08)'], [0.55, 'rgba(0,0,0,0)'], [1 - 34 / bh, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.25)']]);
    const sg = ctx.createLinearGradient(ix, 0, ix + iw, 0);
    sg.addColorStop(0, 'rgba(0,0,0,0.4)'); sg.addColorStop(18 / iw, 'rgba(0,0,0,0)');
    sg.addColorStop(1 - 18 / iw, 'rgba(0,0,0,0)'); sg.addColorStop(1, 'rgba(0,0,0,0.4)');
    ctx.fillStyle = sg; ctx.fillRect(ix, top, iw, bh);
  });

  // Fluted posts down both sides.
  const postTop = y0 + BOARD, postH = shelfTops[shelfTops.length - 1] + SURFACE + BOARD - postTop;
  for (const px of [ox + 6, ox + ow - SIDE + 6]) {
    const pw = SIDE - 12;
    ctx.fillStyle = 'rgba(255,220,180,0.12)'; ctx.fillRect(px, postTop, 1, postH);
    ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillRect(px + pw - 1, postTop, 1, postH);
    for (let fx = px + 4; fx < px + pw - 4; fx += 6) {
      ctx.fillStyle = 'rgba(0,0,0,0.38)'; ctx.fillRect(fx, postTop + 6, 1.5, postH - 12);
      ctx.fillStyle = 'rgba(255,220,180,0.10)'; ctx.fillRect(fx + 1.5, postTop + 6, 1.5, postH - 12);
    }
  }

  // Leather dust edging hanging from a board's front edge at fy.
  const fringe = (fy: number) => {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 4; ctx.shadowOffsetY = 2;
    ctx.fillStyle = LEATHER;
    ctx.beginPath();
    ctx.moveTo(ix, fy);
    ctx.lineTo(ix + iw, fy);
    const R = 9, n = Math.max(1, Math.round(iw / (R * 2))), step = iw / n;
    for (let k = n - 1; k >= 0; k--) {
      const cx = ix + step * (k + 0.5);
      ctx.lineTo(cx + step / 2, fy + 4);
      ctx.arc(cx, fy + 4, step / 2, 0, Math.PI);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    vgrad(ctx, ix, fy, iw, FRINGE, [[0, 'rgba(255,255,255,0.10)'], [0.6, 'rgba(255,255,255,0)']]);
    ctx.fillStyle = GOLD; ctx.fillRect(ix, fy + 3, iw, 1.5);
  };

  // Shelves: dark top surface, a lit front edge with a bead, then the leather.
  shelfTops.forEach((t, i) => {
    const base = i === shelfTops.length - 1;
    vgrad(ctx, ix, t, iw, SURFACE, [[0, '#1a0e07'], [1, '#3a2214']]);
    wood(ctx, ix, t + SURFACE, iw, BOARD, C.hi, 'h');
    vgrad(ctx, ix, t + SURFACE, iw, BOARD, [[0, 'rgba(255,215,170,0.22)'], [0.1, 'rgba(0,0,0,0)'], [0.42, 'rgba(255,215,170,0.12)'], [0.52, 'rgba(0,0,0,0.35)'], [0.6, 'rgba(0,0,0,0.05)'], [0.9, 'rgba(0,0,0,0.15)'], [1, 'rgba(0,0,0,0.5)']]);
    if (!base) fringe(t + SURFACE + BOARD);
  });
  fringe(y0 + BOARD); // the top board's edge, over the top row

  // Plinth: an ogee cap with a gold bead, a raised band, and the floor line.
  const py = shelfTops[shelfTops.length - 1] + SURFACE + BOARD;
  wood(ctx, ox - 8, py, ow + 16, PLINTH, C.wood, 'h');
  vgrad(ctx, ox - 8, py, ow + 16, PLINTH, [[0, 'rgba(0,0,0,0.55)'], [0.1, 'rgba(255,215,170,0.12)'], [0.21, 'rgba(0,0,0,0.3)'], [0.22, GOLD], [0.25, GOLD_LO], [0.26, 'rgba(0,0,0,0.25)'], [0.33, 'rgba(0,0,0,0)'], [0.4, 'rgba(0,0,0,0)'], [0.41, 'rgba(255,215,170,0.15)'], [0.43, 'rgba(0,0,0,0)'], [0.84, 'rgba(0,0,0,0)'], [0.85, 'rgba(0,0,0,0.45)'], [1, 'rgba(0,0,0,0.6)']]);

  // Cornice: a projecting cap, a cove, a dentil course, a gold bead.
  const cx0 = ox - OVER, cw = ow + OVER * 2;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 6;
  ctx.fillStyle = C.wood; ctx.fillRect(cx0, top0, cw, CORNICE);
  ctx.restore();
  wood(ctx, cx0, top0, cw, CORNICE, C.wood, 'h');
  const H_ = CORNICE;
  vgrad(ctx, cx0, top0, cw, H_ * 0.18, [[0, C.hi], [0.75, C.wood], [1, C.lo]]);
  vgrad(ctx, cx0 + 4, top0 + H_ * 0.18, cw - 8, H_ * 0.28, [[0, '#1f110a'], [1, C.hi]]);
  const dy = top0 + H_ * 0.48, dh = H_ * 0.22;
  ctx.fillStyle = '#1a0e07'; ctx.fillRect(cx0 + 8, dy, cw - 16, dh);
  for (let x = cx0 + 10; x < cx0 + cw - 20; x += 22) {
    vgrad(ctx, x, dy, 14, dh, [[0, C.hi], [1, C.wood]]);
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(x + 12, dy, 2, dh);
  }
  ctx.fillStyle = GOLD; ctx.fillRect(cx0 + 4, top0 + H_ * 0.74, cw - 8, H_ * 0.03);
  ctx.fillStyle = GOLD_LO; ctx.fillRect(cx0 + 4, top0 + H_ * 0.77, cw - 8, H_ * 0.02);
  vgrad(ctx, cx0 + 6, top0 + H_ * 0.79, cw - 12, H_ * 0.21, [[0, C.hi], [1, C.lo]]);

  // Books and decorations, standing on the front half of each surface.
  L.rows.forEach((row, i) => {
    const y = y0 + BOARD + rowH * i + HEAD;
    for (const it of placeRow(books, row, L, inner.x, inner.w, y, gap)) {
      if (it.b.ghost) continue;
      if (it.b.decor) { drawDecor(ctx, it.b, it.x, it.y, it.w, it.h, p, true); continue; }
      drawStanding(ctx, it.b.img, it.x, it.y, it.w, it.h, true, true, false, it.b.pages);
      { const bot = it.y + it.h; const t = shelfTops.reduce((a, v) => Math.abs(v - bot) < Math.abs(a - bot) ? v : a, bot + 1e9); tagOf(it, t + SURFACE); }
    }
  });
  drawTags(ctx, true);
}

// --- Quotes -------------------------------------------------------------------
// A quote set in one of three styles. Measured first (its height), then drawn.

type QuoteBlock = { h: number; draw: (x: number, y: number, align: 'left' | 'center') => void };

const spacing = (ctx: CanvasRenderingContext2D, px: number) => {
  if ('letterSpacing' in ctx) (ctx as any).letterSpacing = `${px}px`;
};

// Wraps words into lines whose widths and fonts can differ line by line (a
// drop cap narrows the first lines; the first line is in small capitals).
// Cuts to `max` lines with an ellipsis.
function wrapLines(ctx: CanvasRenderingContext2D, text: string, widthAt: (i: number) => number, fontAt: (i: number) => void,
  shape: (i: number, s: string) => string, max: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  const fits = (i: number, s: string) => { fontAt(i); return ctx.measureText(shape(i, s)).width <= widthAt(i); };
  for (let w = 0; w < words.length; w++) {
    const test = line ? line + ' ' + words[w] : words[w];
    if (line && !fits(lines.length, test)) { lines.push(line); line = words[w]; }
    else line = test;
    if (lines.length === max) {
      // Out of room: the last line ends with an ellipsis.
      let last = lines[max - 1] + ' ' + words.slice(w).join(' ');
      while (last.length > 1 && !fits(max - 1, last + '\u2026')) last = last.slice(0, -1);
      lines[max - 1] = last.trimEnd() + '\u2026';
      return lines;
    }
  }
  if (line) lines.push(line);
  return noWidow(lines, fits);
}

function quoteBlock(ctx: CanvasRenderingContext2D, text: string, style: QuoteStyle, tw: number, qs: number, p: Palette, max: number, font: FontChoice): QuoteBlock {
  const { family, body } = FONTS[font];
  qs = Math.round(qs * body);
  const face = (ctx: CanvasRenderingContext2D, size: number, italic = false) => {
    ctx.font = `${italic ? 'italic ' : ''}400 ${size}px ${family}`;
  };
  if (style === 'pull') {
    // Upright, larger and tighter, in quote marks, between two heavy rules.
    const size = Math.round(qs * 1.15), lh = size * 1.14, rule = Math.max(4, Math.round(qs * 0.1)), gap = Math.round(qs * 0.75);
    face(ctx, size);
    const lines = wrapLines(ctx, `\u201c${text}\u201d`, () => tw, () => face(ctx, size), (_i, s) => s, max);
    const h = rule + gap + lines.length * lh + gap * 0.8 + rule;
    return { h, draw: (x, y, align) => {
      ctx.fillStyle = p.text;
      const rx = align === 'center' ? x - tw / 2 : x;
      ctx.fillRect(rx, y, tw, rule);
      face(ctx, size);
      ctx.textAlign = align;
      lines.forEach((l, i) => ctx.fillText(l, x, y + rule + gap + size * 0.8 + i * lh));
      ctx.fillRect(rx, y + h - rule, tw, rule);
    } };
  }
  if (style === 'dropcap') {
    // The first letter drops through the first lines; the rest of the first
    // line is in small capitals. Set ragged right, even when centered.
    const lh = qs * 1.32;
    let body = text.replace(/^[\u201c\u2018"'(\s]+/, '');
    const cap = body.slice(0, 1).toUpperCase();
    body = body.slice(1);
    const sc = Math.round(qs * 0.8);
    const lay = (span: number) => {
      // Tall enough to reach from the first line's cap height to the last
      // spanned line's baseline.
      const capSize = Math.round(((span - 1) * lh + qs * 0.7) / 0.7);
      face(ctx, capSize);
      const capW = ctx.measureText(cap).width + qs * 0.3;
      const fontAt = (i: number) => { if (i === 0) { face(ctx, sc); spacing(ctx, sc * 0.08); } else { face(ctx, qs); spacing(ctx, 0); } };
      const lines = wrapLines(ctx, body, i => i < span ? tw - capW : tw, fontAt, (i, s) => i === 0 ? s.toUpperCase() : s, max);
      spacing(ctx, 0);
      return { capSize, capW, lines };
    };
    let span = 3, L = lay(3);
    if (L.lines.length < 3) { span = 2; L = lay(2); }
    // Too short to carry a drop cap: set plainly instead.
    if (L.lines.length < 2) {
      face(ctx, qs);
      const lines = wrapLines(ctx, text, () => tw, () => face(ctx, qs), (_i, s) => s, max);
      const h = qs * 0.95 + (lines.length - 1) * lh + qs * 0.3;
      return { h, draw: (x, y, align) => {
        ctx.fillStyle = p.text; ctx.textAlign = align; face(ctx, qs);
        lines.forEach((l, i) => ctx.fillText(l, x, y + qs * 0.95 + i * lh));
      } };
    }
    const n = Math.max(L.lines.length, span);
    const h = qs * 0.95 + (n - 1) * lh + qs * 0.3;
    return { h, draw: (x, y, align) => {
      const left = align === 'center' ? x - tw / 2 : x;
      const base = y + qs * 0.95;
      ctx.textAlign = 'left';
      ctx.fillStyle = p.text;
      face(ctx, L.capSize);
      ctx.fillText(cap, left, base + (span - 1) * lh);
      L.lines.forEach((l, i) => {
        if (i === 0) { face(ctx, sc); spacing(ctx, sc * 0.08); } else { face(ctx, qs); spacing(ctx, 0); }
        ctx.fillText(i === 0 ? l.toUpperCase() : l, left + (i < span ? L.capW : 0), base + i * lh);
      });
      spacing(ctx, 0);
    } };
  }
  // 'mark': italic, under a big pale quote mark that hangs off its top.
  const lh = qs * 1.3, M = Math.round(qs * 3.4);
  face(ctx, qs, true);
  const lines = wrapLines(ctx, text, () => tw, () => face(ctx, qs, true), (_i, s) => s, max);
  const top = M * 0.42;
  const h = top + qs * 0.95 + (lines.length - 1) * lh + qs * 0.3;
  return { h, draw: (x, y, align) => {
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = p.text;
    face(ctx, M);
    ctx.textAlign = align;
    ctx.fillText('\u201c', align === 'center' ? x : x - M * 0.06, y + M * 0.7);
    ctx.restore();
    ctx.fillStyle = p.text;
    ctx.textAlign = align;
    face(ctx, qs, true);
    lines.forEach((l, i) => ctx.fillText(l, x, y + top + qs * 0.95 + i * lh));
  } };
}

function drawFeature(ctx: CanvasRenderingContext2D, book: ShareBook, o: ShareOptions, p: Palette, box: Box, W: number) {
  const ar = imgRatio(book);
  const left = o.align === 'left';
  const byline = [book.author, book.year ? String(book.year) : ''].filter(Boolean).join('  \u00b7  ');
  const synopsis = o.featured === 'synopsis' ? plainText(book.synopsis).trim() : '';
  const quote = o.featured === 'quote' && !book.decor ? (book.quote ?? '').replace(/\s+/g, ' ').trim() : '';
  const rated = o.ratings && !book.decor && book.rating ? book.rating : 0;
  const large = !!o.largeText;
  const tw = left || large ? box.w : box.w * 0.88;

  // Measures the text block for a given width and sizes. With a quote, the
  // quote leads and the title steps down to sit with the author under it.
  const measure = (tw: number, ts: number, ss: number, maxSynLines: number) => {
    const tsz = quote ? Math.round(ts * 0.5) : ts;
    const df = display(o), dsz = Math.round(tsz * df.scale);
    const named = o.featureTitles !== false;
    // Stretched, a subtitle drops to a plain smaller line under the title.
    const wide = named && stretches(o, book.title);
    const cut = wide ? book.title.match(/^(.*?)(?:\s*:\s*|\s*;\s*(?=or\b)|\s+[\u2013\u2014]\s+)(.+)$/) : null;
    setFont(ctx, dsz, df.family, df.weight);
    let title = named ? clampLines(ctx, cut ? cut[1] : book.title, tw, quote ? 2 : 3) : [];
    const st2: Stretched | null = wide ? stretch(title, capHeight(dsz) * STRETCH_CAP, tw) : null;
    if (st2) title = st2.lines.map(l => l.chars.join(''));
    const lineH = tsz * 1.08 * (st2 ? STRETCH_CAP : 1);
    const subSize = Math.round(tsz * 0.55);
    if (cut) setFont(ctx, subSize, df.family, 500);
    const sub = cut ? clampLines(ctx, cut[2], tw, 2) : [];
    const titleH = title.length * lineH + (sub.length ? 8 + sub.length * subSize * 1.3 : 0);
    const sf = FONTS[o.synopsisFont], sss = Math.round(ss * sf.body);
    setFont(ctx, sss, sf.family);
    const syn = synopsis ? clampText(ctx, synopsis, tw, maxSynLines) : [];
    const q = quote ? quoteBlock(ctx, quote, o.quoteStyle, tw, ss, p, Math.max(1, maxSynLines), o.quoteFont) : null;
    const as = named ? Math.round(large ? Math.max(30, ts * 0.46) : ts * 0.42) : 0;
    const st = rated ? Math.round(large ? Math.max(30, ts * 0.46) : ts * 0.42) : 0;
    // Without the title and author, whatever comes next takes their place.
    const qgap = q && (named || st || syn.length) ? Math.round(ss * 1.4) : 0;
    const stGap = named ? 20 : 0, synGap = named || st ? 44 : 0;
    const h = (q ? q.h + qgap : 0) + (named ? titleH + 18 + as * 1.2 : 0) + (st ? stGap + st * 1.1 : 0) + (syn.length ? synGap + syn.length * ss * 1.5 : 0);
    return { title, st2, lineH, sub, subSize, titleH, syn, q, qgap, ts: tsz, ss, as, st, h, named, stGap, synGap };
  };

  const drawText = (t: ReturnType<typeof measure>, x: number, y: number, align: 'left' | 'center') => {
    // Over your photo, a soft halo keeps the text readable on busy spots.
    if (p.photo) { ctx.shadowColor = p.dark ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.7)'; ctx.shadowBlur = 16; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0; }
    if (t.q) { t.q.draw(x, y, align); y += t.q.h + t.qgap; }
    ctx.textAlign = align;
    ctx.fillStyle = p.text;
    if (t.named) {
      const df = display(o);
      setFont(ctx, Math.round(t.ts * df.scale), df.family, df.weight);
      if (t.st2) {
        const { size, lines } = t.st2;
        lines.forEach((l, i) => drawStretched(ctx, l, size, align === 'center' ? x - l.width / 2 : x, y + size + i * t.lineH));
      } else t.title.forEach((line, i) => ctx.fillText(line, x, y + t.ts * 0.85 + i * t.lineH));
      if (t.sub.length) {
        setFont(ctx, t.subSize, df.family, 500);
        const y0 = y + t.title.length * t.lineH + 8;
        t.sub.forEach((line, i) => ctx.fillText(line, x, y0 + t.subSize + i * t.subSize * 1.3));
      }
      y += t.titleH + 18;
      setFont(ctx, t.as, SANS, 500);
      ctx.fillStyle = p.sub;
      if ('letterSpacing' in ctx) (ctx as any).letterSpacing = '1px';
      ctx.fillText(byline.toUpperCase(), x, y + t.as * 0.9);
      if ('letterSpacing' in ctx) (ctx as any).letterSpacing = '0px';
      y += t.as * 1.2;
    }
    if (t.st) {
      // The stars, under the byline.
      y += t.stGap;
      const sw = starsWidth(t.st);
      ctx.fillStyle = p.text;
      drawStars(ctx, rated, align === 'center' ? x - sw / 2 : x, y, t.st);
      y += t.st * 1.1;
    }
    if (t.syn.length) {
      y += t.synGap;
      const sf = FONTS[o.synopsisFont];
      setFont(ctx, Math.round(t.ss * sf.body), sf.family);
      ctx.fillStyle = p.text;
      t.syn.forEach((line, i) => ctx.fillText(line, x, y + t.ss * 1.0 + i * t.ss * 1.5));
    }
    noInk(ctx);
  };

  // Cover on top, text below, at every size. Left or centered.
  // A quote's sizes run larger than a synopsis's: it's set in the serif, as
  // the slide's main text.
  const regular = quote
    ? (o.size === 'story' ? [[76, 54], [76, 48], [66, 43], [60, 38], [56, 34], [50, 30]] : [[60, 44], [60, 40], [52, 36], [46, 32], [42, 29], [40, 26]])
    : o.size === 'story' ? [[76, 34], [66, 31], [58, 28], [50, 26]] : [[60, 28], [52, 26], [46, 24], [40, 22]];
  // Large text: a synopsis starts bigger and the cover may get much smaller
  // before the text gives way; it steps down to the usual sizes, never below,
  // and is cut only past all that. Quotes are already big.
  const steps = !large || quote ? regular
    : (o.size === 'story' ? [[76, 46], [72, 44], [66, 42], [60, 40], [58, 38], [56, 36], [54, 34]] : [[60, 38], [56, 37], [52, 36], [48, 35], [46, 34], [44, 32], [42, 30], [40, 28]]);
  const minCoverH = box.h * (large ? 0.22 : synopsis || quote ? 0.42 : 0.55);
  const allLines = large ? 400 : 40;
  let t = measure(tw, steps[0][0], steps[0][1], allLines);
  for (const [ts, ss] of steps) {
    t = measure(tw, ts, ss, allLines);
    if (box.h - t.h - 64 >= minCoverH) break;
  }
  if (box.h - t.h - 64 < minCoverH && (t.syn.length || t.q)) {
    const [ts, ss] = steps[steps.length - 1];
    const lh = quote ? ss * 1.3 : ss * 1.5;
    for (let n = allLines; n >= 1; n--) { t = measure(tw, ts, ss, n); if (box.h - t.h - 64 >= minCoverH || n === 1) break; if (!quote) { const room = box.h - 64 - minCoverH - measure(tw, ts, ss, 0).h; t = measure(tw, ts, ss, Math.max(0, Math.floor((room - 44) / lh))); break; } }
  }
  // A Story's tall frame lets the cover come out nearly to the edges.
  let coverH = Math.min(box.h - t.h - 64, (o.size === 'story' ? box.w * 0.9 : box.w * 0.62) / ar);
  let cw = coverH * ar;
  if (cw > box.w) { cw = box.w; coverH = cw / ar; }
  const blockH = coverH + 64 + t.h;
  const y0 = box.y + (box.h - blockH) / 2;
  const cx = left ? box.x : box.x + (box.w - cw) / 2;
  if (book.decor) drawDecor(ctx, book, cx, y0, cw, coverH, p, false);
  else if (featureHide && book.img) featureSpot = { x: cx, y: y0, w: cw, h: coverH, shadow: p.shadow };
  else if (book.img && book.pose && (book.pose.turn || book.pose.tilt)) {
    // Turned in 3D, as you set it in the preview.
    const img = book.img, pose = book.pose;
    const draw: CoverDraw = (c, x2, y2, w2, h2) => drawBook3D(c, img, x2, y2, w2, h2, pose.turn,
      { tilt: pose.tilt, pages: book.pages, title: book.title, author: book.author, synopsis: backTextOf(book), shadow: p.shadow, wear: o.wear });
    if (!captured(img, cx, y0, cw, coverH, draw)) draw(ctx, cx, y0, cw, coverH);
  }
  else drawCover(ctx, book.img, cx, y0, cw, coverH, p);
  if (!book.decor && book.img) featureRects.set(ctx.canvas, { x: cx, y: y0, w: cw, h: coverH, shadow: p.shadow });
  drawText(t, left ? box.x : W / 2, y0 + coverH + 64, left ? 'left' : 'center');
}


// --- Stack ------------------------------------------------------------------
// Up to eight books in one 3D stack, with their titles and authors listed
// under it (the covers are mostly hidden).

// A steady little number from a book, for its own small quirks in the stack.
const quirk = (b: ShareBook, salt: number) => {
  let h = 2166136261 ^ salt;
  for (const c of b.title + '|' + b.author) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return ((h >>> 0) % 10000) / 10000 * 2 - 1;   // -1 to 1
};

// How each pose is seen before you turn it, and how far it may turn.
export const STACK_VIEW = {
  pile: { turn: 10, tilt: 16, roll: 0 },
  held: { turn: -38, tilt: -14, roll: -18 },
  // A fan faces you, turned and tipped just enough to show it's books.
  hand: { turn: -12, tilt: -10, roll: 0 },
  center: { turn: 0, tilt: -12, roll: 0 },
  turn: 75, tilt: 60,
};
// Held may turn all the way round to its spines (and on to the fore edges),
// so the books can stand straight up, spine on.
const turnLimit = (pose: StackPose) => (pose === 'held' ? 90 : STACK_VIEW.turn);
// The pose's start plus your turn and tip, kept in range. Held lets go of its
// lean as it turns spine on, and settles square when you get close.
export function stackAngles(pose: StackPose, turn: number, tilt: number) {
  const base = STACK_VIEW[pose];
  const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
  let T = clamp(base.turn + turn, turnLimit(pose)), L = clamp(base.tilt + tilt, STACK_VIEW.tilt), roll = base.roll;
  if (pose === 'held') {
    if (Math.abs(Math.abs(T) - 90) < 4) T = Math.sign(T) * 90;
    if (Math.abs(L) < 3) L = 0;
    const from = Math.abs(base.turn);
    roll = base.roll * Math.max(0, Math.min(1, (90 - Math.abs(T)) / (90 - from)));
  }
  return { turn: T, tilt: L, roll };
}

// The books placed in the stack's space (book height about 1000).
function stackItems(books: ShareBook[], pose: StackPose, wear: Wear): StackItem[] {
  const U = 1000;
  const items: StackItem[] = [];
  let acc = 0;
  books.forEach((b, i) => {
    const { w, h, wide } = bookShape(imgRatio(b), U * (1 + quirk(b, 1) * 0.05));
    const d = Math.max(U * 0.045, wide * depthRatio(b.pages));
    const faces = glFacesFor(b.img!, w, h, d, { title: b.title, author: b.author, synopsis: backTextOf(b), wear });
    if (isFanPose(pose)) {
      items.push({ faces, w, h, d, R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0, 0, 0] });
    } else if (pose === 'pile') {
      // Lying flat, cover up, spine toward you; the first book on top.
      // Local x (spine to fore edge) runs away from you, the top of the book
      // to the left, so the spine reads left to right.
      const P = [[0, 1, 0], [0, 0, -1], [-1, 0, 0]];
      // Spines flush along the front; each book centered along its length.
      items.push({ faces, w, h, d, R: P, t: [0, 0, -w / 2] });
    } else {
      // Standing in a row front to back, the first book in front: spines
      // flush on the left, each book centered top to bottom.
      items.push({ faces, w, h, d, R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [w / 2, 0, -acc - d / 2] });
      acc += d + U * 0.004;
    }
  });
  if (isFanPose(pose)) fanOut(items, pose, U);
  if (pose === 'pile') {
    // Stacked up from the bottom (the last book).
    let y = 0;
    for (let i = items.length - 1; i >= 0; i--) { items[i].t[1] = y - items[i].d / 2; y -= items[i].d + U * 0.002; }
  }
  // Centered on the middle of the whole stack, so it turns about itself.
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const it of items) for (const x of [-it.w / 2, it.w / 2]) for (const y of [-it.h / 2, it.h / 2]) for (const z of [-it.d / 2, it.d / 2]) {
    for (let a = 0; a < 3; a++) {
      const v = it.R[a][0] * x + it.R[a][1] * y + it.R[a][2] * z + it.t[a];
      lo[a] = Math.min(lo[a], v); hi[a] = Math.max(hi[a], v);
    }
  }
  for (const it of items) it.t = it.t.map((v, a) => v - (lo[a] + hi[a]) / 2);
  return items;
}

// Spreads the books like a hand of cards: each turned in the picture's plane
// about a point below them, its bottom edge on an arc, each one a book's
// thickness in front of the one it covers (so they never cut into each other).
function fanOut(items: StackItem[], pose: FanPose, U: number) {
  const n = items.length;
  if (!n) return;
  // Angles (degrees, clockwise) and layer (0 = on top) for each book, in order.
  // Center spreads more gently: smaller angles about a pivot further down,
  // so the bottom edges make a softer arc.
  const step = pose === 'center' ? Math.min(10, 40 / Math.max(1, n - 1)) : Math.min(16, 64 / Math.max(1, n - 1));
  const slots: { a: number; layer: number }[] = items.map((_, i) => pose === 'hand'
    // The first on top at the right, the rest fanning back to the left.
    ? { a: ((n - 1) / 2 - i) * step, layer: i }
    // The first in the middle; the rest alternate left and right behind it.
    : { a: (i === 0 ? 0 : (i % 2 ? -1 : 1) * Math.ceil(i / 2)) * step, layer: i === 0 ? 0 : Math.ceil(i / 2) });
  const r = U * (pose === 'center' ? 0.75 : 0.3);   // the gap from the pivot to the bottom edges
  let z = 0;
  const depthAt: number[] = [];
  const order = [...slots.keys()].sort((x, y) => slots[x].layer - slots[y].layer || x - y);
  for (const i of order) { depthAt[i] = z - items[i].d / 2; z -= items[i].d + U * 0.003; }
  items.forEach((it, i) => {
    const a = (slots[i].a * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    it.R = [[c, -s, 0], [s, c, 0], [0, 0, 1]];
    // Book center: from the pivot (0, 0), up the turned axis past the gap.
    const L = r + it.h / 2;
    it.t = [s * L, -c * L, depthAt[i]];
  });
}

// The titles in a run: Title – Author • Title – Author, titles and authors each
// in their own font (serif and sans unless changed), so each entry stands apart
// without italics.
type Run = { text: string; by: boolean; sub: boolean };
function titleRuns(books: ShareBook[]): Run[][] {
  return books.map((b, i) => [
    { text: b.title, by: false, sub: false },
    // The dash and the author's name stay together on one line.
    ...(b.author ? [{ text: ` \u2013\u00a0${b.author.replace(/ /g, '\u00a0')}`, by: true, sub: false }] : []),
    ...(i < books.length - 1 ? [{ text: '  \u2022  ', by: true, sub: true }] : []),
  ]);
}
// Lays the runs out in centered lines, breaking between words.
function layoutRuns(ctx: CanvasRenderingContext2D, entries: Run[][], size: number, maxW: number, o: ShareOptions) {
  type Piece = Run & { w: number };
  const t = FONTS[o.stackTitleFont], a = FONTS[o.stackAuthorFont];
  const font = (r: Run) => {
    if (r.by) setFont(ctx, Math.round(size * (o.largeText ? 0.88 : 0.8) * a.body), a.family);
    else setFont(ctx, Math.round(size * t.head.scale), t.family, t.head.weight);
  };
  const words: Piece[] = [];
  for (const e of entries) for (const r of e) {
    // Keep a bullet with the entry before it; split the rest into words.
    const parts = r.sub ? [r.text] : r.text.split(/(?<= )/);
    for (const t of parts) { if (!t) continue; font(r); words.push({ ...r, text: t, w: ctx.measureText(t).width }); }
  }
  const lines: Piece[][] = [[]];
  let lw = 0;
  for (const wd of words) {
    const tw = wd.text.trimEnd() === wd.text ? wd.w : (font(wd), ctx.measureText(wd.text.trimEnd()).width);
    if (lw + tw > maxW && lines[lines.length - 1].length && !wd.sub) { lines.push([]); lw = 0; }
    if (!lines[lines.length - 1].length && wd.text.trim() === '') continue;
    lines[lines.length - 1].push(wd); lw += wd.w;
  }
  return { lines, font };
}

function drawStack(ctx: CanvasRenderingContext2D, all: ShareBook[], o: ShareOptions, p: Palette, box: Box, W: number) {
  const fan = isFanPose(o.stackPose);
  const books = all.filter(b => !b.decor && b.img).slice(0, fan ? FAN_MAX : STACK_MAX);
  if (!books.length) return;
  const pose: StackPose = fan ? o.stackPose : o.stackPose === 'pile' ? 'pile' : 'held';
  const base = STACK_VIEW[pose];
  // Sized and placed as the pose starts, so turning it never moves the text
  // or resizes the stack; it turns about where it sits.
  const V0 = viewMatrix(base.turn, base.tilt, base.roll);
  const V = stackView(pose, o.stackTurn ?? 0, o.stackTilt ?? 0);

  // The list under it, sized down until it fits in a few lines.
  const left = o.align === 'left';
  const entries = o.stackTitles ? titleRuns(books) : [];
  const large = !!o.largeText;
  let size = o.size === 'story' ? (large ? 52 : 42) : large ? 40 : 30, L = layoutRuns(ctx, entries, size, box.w, o);
  // Large text never goes below 34; past that the list simply takes more lines.
  const minSize = large ? 34 : 22, maxLines = (o.size === 'story' ? 6 : 4) + (large ? 1 : 0);
  while (entries.length && L.lines.length > maxLines && size > minSize) { size -= 2; L = layoutRuns(ctx, entries, size, box.w, o); }
  const lh = size * 1.45;
  const textH = entries.length ? L.lines.length * lh : 0;
  const gap = entries.length ? (o.size === 'story' ? 90 : 64) : 0;

  // Sized to fill what's left, measured at book height 1000.
  const items = stackItems(books, pose, o.wear);
  const D = 1000 * 3.2;
  const b0 = stackBounds(items, 0, 0, V0, D);
  // In Post and Story the stack may reach past the margins, close to the
  // frame's edges: tilted, it's wider than tall, so width is what limits it.
  const availH = Math.max(box.h * 0.2, box.h - textH - gap), availW = o.size === 'square' ? box.w * 0.8 : W - 72;
  const k = Math.min(availW / (b0.x1 - b0.x0), availH * 0.94 / (b0.y1 - b0.y0), 1.3);
  const blockH = (b0.y1 - b0.y0) * k + gap + textH;
  const top = box.y + (box.h - blockH) / 2;
  // A pinch grows or shrinks the stack about its middle; the list stays put,
  // and a stack grown over it covers it.
  const zoom = Math.max(0.4, Math.min(2.5, o.stackZoom ?? 1)), kz = k * zoom;
  const midY = top + ((b0.y1 - b0.y0) * k) / 2;
  const sc = (it: StackItem): StackItem => ({ ...it, w: it.w * kz, h: it.h * kz, d: it.d * kz, t: it.t.map(v => v * kz) });
  const scaled = items.map(sc);
  const cx = W / 2 - ((b0.x0 + b0.x1) / 2) * kz;
  const cy = midY - ((b0.y0 + b0.y1) / 2) * kz;
  const spot: StackSpot = { items: scaled, cx, cy, D: D * kz, shadow: p.shadow, pose, mid: W / 2, lamp: lampFor(mul(V0, items[0].R)) };
  // The list first, so the books go over it.
  drawList();
  if (stackHide) stackSpot = spot;
  else {
    const bb = drawStackAt(ctx, spot, V);
    if (!bb) {
      // No 3D here: the covers fanned flat instead.
      const n = books.length, ch = (b0.y1 - b0.y0) * k * 0.8;
      books.slice().reverse().forEach((b, j) => {
        const i = n - 1 - j, cw = ch * imgRatio(b);
        drawCover(ctx, b.img, W / 2 - cw / 2 - i * ch * 0.06, top + i * ch * 0.04, cw, ch, p);
      });
    }
  }
  { const bb = stackBounds(scaled, cx, cy, V, D * kz); featureRects.set(ctx.canvas, { x: bb.x0, y: bb.y0, w: bb.x1 - bb.x0, h: bb.y1 - bb.y0, shadow: p.shadow }); }
  function drawList() {
  if (entries.length) {
    let y = top + (b0.y1 - b0.y0) * k + gap;
    for (const line of L.lines) {
      const width = line.reduce((a, wd, i) => a + (i === line.length - 1 ? (L.font(wd), ctx.measureText(wd.text.trimEnd()).width) : wd.w), 0);
      let x = left ? box.x : W / 2 - width / 2;
      ctx.textAlign = 'left';
      for (const wd of line) {
        L.font(wd);
        ctx.fillStyle = wd.sub ? p.sub : p.text;
        ctx.fillText(wd.text, x, y + size * 0.95);
        x += wd.w;
      }
      y += lh;
    }
  }
  }
}

// The stack's view: its pose's start, plus how you've turned and tipped it.
export function stackView(pose: StackPose, turn: number, tilt: number) {
  const a = stackAngles(pose, turn, tilt);
  return viewMatrix(a.turn, a.tilt, a.roll);
}

// Where a stack sits on its slide, for redrawing only the stack while you
// turn it (the rest of the slide is drawn once, without it).
export type StackSpot = { items: StackItem[]; cx: number; cy: number; D: number; shadow: number; pose: StackPose; mid: number; lamp: number[] };
let stackHide = false;
let stackSpot: StackSpot | null = null;
export function renderStackBase(canvas: HTMLCanvasElement, books: ShareBook[], o: ShareOptions, tint: [number, number, number] | null): StackSpot | null {
  stackHide = true; stackSpot = null;
  try { renderShare(canvas, books, { ...o, layout: o.layout === 'fan' ? 'fan' : 'stack' }, tint); }
  finally { stackHide = false; }
  return stackSpot;
}

// Draws the stack and its shadow; returns where it landed (with room for the
// shadow), or null without 3D.
export function drawStackAt(ctx: CanvasRenderingContext2D, sp0: StackSpot, V: number[][]) {
  // Kept centered side to side at whatever angle it's turned to: seen from
  // another angle its outline sits off to one side of where it started.
  const b1 = stackBounds(sp0.items, sp0.cx, sp0.cy, V, sp0.D);
  const sp = { ...sp0, cx: sp0.cx + sp0.mid - (b1.x0 + b1.x1) / 2 };
  const bb = stackBounds(sp.items, sp.cx, sp.cy, V, sp.D);
  ctx.save();
  ctx.shadowColor = `rgba(0,0,0,${sp.shadow})`;
  const blur = Math.max(14, (bb.x1 - bb.x0) * 0.05), off = Math.max(6, (bb.y1 - bb.y0) * 0.025);
  ctx.shadowBlur = blur;
  ctx.shadowOffsetY = off;
  ctx.shadowOffsetX = 10000;
  ctx.fillStyle = '#000';
  const mx = (bb.x0 + bb.x1) / 2, my = (bb.y0 + bb.y1) / 2;
  ctx.beginPath();
  bb.outline.forEach(([px, py], i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, mx + (px - mx) * 0.985 - 10000, my + (py - my) * 0.985));
  ctx.closePath(); ctx.fill();
  ctx.restore();
  if (!drawStackGL(ctx, sp.items, sp.cx, sp.cy, V, sp.D, sp.lamp)) return null;
  const m = blur * 2 + off;
  return { x: bb.x0 - m, y: bb.y0 - m, w: bb.x1 - bb.x0 + m * 2, h: bb.y1 - bb.y0 + m * 2 };
}

// --- Layout morph -------------------------------------------------------------
// Switching layout (or reordering, or turning titles on) glides each cover from
// where it was to where it goes, while everything else crossfades.

function layoutOnly(books: ShareBook[], o: ShareOptions, tint: [number, number, number] | null) {
  const canvas = document.createElement('canvas');
  capture = new Map();
  try {
    renderShare(canvas, books, o, tint);
    return { canvas, placed: capture };
  } finally {
    capture = null;
  }
}

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Animates the canvas from one set of options to another. Returns a cancel function. */
export function morphShare(canvas: HTMLCanvasElement, fromBooks: ShareBook[], from: ShareOptions, books: ShareBook[], to: ShareOptions,
  tint: [number, number, number] | null, ms = 480, done?: () => void): () => void {
  const W2 = SIZES[to.size].w, H2 = SIZES[to.size].h;
  const finish = () => { canvas.style.aspectRatio = `${W2} / ${H2}`; renderShare(canvas, books, to, tint); done?.(); };
  if (typeof requestAnimationFrame === 'undefined') { finish(); return () => {}; }
  const a = layoutOnly(fromBooks, from, tint);
  const b = layoutOnly(books, to, tint);
  const W1 = a.canvas.width, H1 = a.canvas.height;
  const resizing = W1 !== W2 || H1 !== H2;
  // Edges that open up while the frame changes size take the new background.
  const px = b.canvas.getContext('2d')!.getImageData(1, 1, 1, 1).data;
  const bg = `rgb(${px[0]},${px[1]},${px[2]})`;
  const start = performance.now();
  let frame = 0;
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / ms);
    if (t >= 1) { finish(); return; }
    const e = easeInOut(t);
    const l = (u: number, v: number) => u + (v - u) * e;
    // When the size changes (Story, Post, Square) the frame itself grows or
    // shrinks; both layouts stay centered in it while the covers travel.
    const W = Math.round(l(W1, W2)), H = Math.round(l(H1, H2));
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W; canvas.height = H;
      canvas.style.aspectRatio = `${W} / ${H}`;
    }
    const ax = (W - W1) / 2, ay = (H - H1) / 2, bx = (W - W2) / 2, by = (H - H2) / 2;
    const ctx = canvas.getContext('2d')!;
    ctx.globalAlpha = 1;
    if (resizing) { ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H); }
    ctx.globalAlpha = resizing ? 1 - e : 1;
    ctx.drawImage(a.canvas, ax, ay);
    ctx.globalAlpha = e;
    ctx.drawImage(b.canvas, bx, by);
    // Covers leaving fade out; covers arriving fade in; the rest travel.
    a.placed.forEach((pa, img) => {
      if (b.placed.has(img)) return;
      ctx.globalAlpha = 1 - e; pa.draw(ctx, pa.x + ax, pa.y + ay, pa.w, pa.h);
    });
    b.placed.forEach((pb, img) => {
      const pa = a.placed.get(img);
      if (!pa) { ctx.globalAlpha = e; pb.draw(ctx, pb.x + bx, pb.y + by, pb.w, pb.h); return; }
      ctx.globalAlpha = 1;
      // Mid-way it takes on its new look (shadow style) as well as its new place.
      (e < 0.5 ? pa.draw : pb.draw)(ctx, l(pa.x + ax, pb.x + bx), l(pa.y + ay, pb.y + by), l(pa.w, pb.w), l(pa.h, pb.h));
    });
    ctx.globalAlpha = 1;
    frame = requestAnimationFrame(step);
  };
  // First frame now, so the browser never paints the canvas cleared.
  step(start);
  return () => cancelAnimationFrame(frame);
}
