// The synopsis set on the back of the open book (and the share video's
// turning book), the way a publisher sets a blurb: a justified column,
// centered and hung from the top. Short blurbs get a narrower column, longer
// ones a wider one; very long ones shrink a little, then trim, so they never
// run into the barcode. Laid out once here so the site and the video break the
// lines in the same places.

export const BLURB_FONT = '"DM Serif Text", Georgia, serif';
export type Blurb = { lines: string[]; size: number; lineH: number; top: number; colX: number; colW: number };

let mctx: CanvasRenderingContext2D | null = null;
const measure = (s: string, size: number) => {
  mctx ??= document.createElement('canvas').getContext('2d');
  if (!mctx) return s.length * size * 0.5;
  mctx.font = `400 ${size}px ${BLURB_FONT}`;
  return mctx.measureText(s).width;
};

const wrap = (words: string[], size: number, w: number) => {
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    const t = cur ? `${cur} ${word}` : word;
    if (cur && measure(t, size) > w) { lines.push(cur); cur = word; } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines;
};

// w, h: the back's size in px.
export function layoutBlurb(text: string, w: number, h: number): Blurb | null {
  const words = (text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (!words.length || w < 40) return null;
  const short = text.length < 220;
  const colW = w * (short ? 0.62 : 0.74);
  const colX = (w - colW) / 2;
  const top = h * 0.1;
  const bottom = h * 0.74; // clear of the barcode
  let size = w * (short ? 0.045 : 0.043);
  const min = size * 0.72;
  let lines = wrap(words, size, colW);
  while (lines.length * size * 1.42 > bottom - top && size > min) {
    size *= 0.94;
    lines = wrap(words, size, colW);
  }
  const lineH = size * 1.42;
  const max = Math.max(1, Math.floor((bottom - top) / lineH));
  if (lines.length > max) {
    lines = lines.slice(0, max);
    let last = lines[max - 1];
    while (last.includes(' ') && measure(`${last}…`, size) > colW) last = last.slice(0, last.lastIndexOf(' '));
    lines[max - 1] = `${last.replace(/[,;:.\s]+$/, '')}…`;
  }
  return { lines, size, lineH, top, colX, colW };
}

// Draws it on a canvas, each line but the last spread to the column's width.
// The type face must be loaded before a canvas can use it.
export const blurbFontReady = () => document.fonts?.load(`400 20px ${BLURB_FONT}`).catch(() => []) ?? Promise.resolve([]);

export function drawBlurb(x: CanvasRenderingContext2D, b: Blurb, ink: string) {
  x.save();
  x.font = `400 ${b.size}px ${BLURB_FONT}`;
  x.fillStyle = ink;
  x.textBaseline = 'alphabetic';
  b.lines.forEach((line, i) => {
    const y = b.top + b.lineH * i + b.size;
    const words = line.split(' ');
    const last = i === b.lines.length - 1;
    if (last || words.length < 2) {
      x.fillText(line, b.colX, y);
      return;
    }
    const ws = words.map(wd => x.measureText(wd).width);
    const gap = (b.colW - ws.reduce((a, c) => a + c, 0)) / (words.length - 1);
    let cx = b.colX;
    words.forEach((wd, j) => { x.fillText(wd, cx, y); cx += ws[j] + gap; });
  });
  x.restore();
}
