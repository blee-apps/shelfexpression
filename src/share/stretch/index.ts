// Stretch: Google Sans set in capitals, one letter in each word drawn wide.
// Canvas can't set a font's width, so the letters are drawn from their outlines
// (glyphs.json, built by scripts/stretch-glyphs.py), fetched only when needed.

type Glyph = { a: number[]; ops: string[]; p: number[][] };
type Data = { w: number[]; upm: number; cap: number; g: Record<string, Glyph>; k: Record<string, number[]> };
export type StretchLine = { chars: string[]; widths: number[]; width: number };
export type Stretched = { lines: StretchLine[]; size: number };   // size: cap height in px

let F: Data | null = null;
export const stretchLoaded = () => !!F;
export const loadStretch = async () => { F ??= (await import('./glyphs.json')).default as unknown as Data; };

const caps = (s: string) => s.normalize('NFC').toUpperCase().replace(/\s+/g, ' ').trim();
// False for a heading with any letter the outlines don't cover (another
// script, an emoji); it is then set the usual way, whole.
export const canStretch = (s: string) => !!F && !!s && [...caps(s)].every(c => c in F!.g);
/** The cap height, in px, of the font set at `size`. */
export const capHeight = (size: number) => size * F!.cap / F!.upm;

// Where width w falls among the drawn widths: the one below, and how far on.
const at = (w: number): [number, number] => {
  const ws = F!.w;
  let i = 0;
  while (i < ws.length - 2 && w > ws[i + 1]) i++;
  return [i, (w - ws[i]) / (ws[i + 1] - ws[i])];
};
const between = (v: number[], w: number) => { const [i, t] = at(w); return v[i] + (v[i + 1] - v[i]) * t; };
// Accented letters kern as their base letters do.
const base = (c: string) => c.normalize('NFD')[0];
const advance = (chars: string[], ws: number[], i: number) => {
  const k = i + 1 < chars.length ? F!.k[base(chars[i]) + base(chars[i + 1])] : undefined;
  return between(F!.g[chars[i]].a, ws[i]) + (k ? between(k, (ws[i] + ws[i + 1]) / 2) : 0);
};
const measure = (chars: string[], ws: number[], size: number) =>
  chars.reduce((x, _, i) => x + advance(chars, ws, i), 0) * size / F!.cap;

export function drawStretched(ctx: CanvasRenderingContext2D, line: StretchLine, size: number, x: number, baseline: number) {
  const s = size / F!.cap;
  line.chars.forEach((c, i) => {
    const g = F!.g[c], [j, t] = at(line.widths[i]);
    const A = g.p[j], B = g.p[j + 1], path = new Path2D();
    let q = 0;
    const pt = (): [number, number] => {
      const X = x + (A[q] + (B[q] - A[q]) * t) * s, Y = baseline - (A[q + 1] + (B[q + 1] - A[q + 1]) * t) * s;
      q += 2;
      return [X, Y];
    };
    for (const op of g.ops) {
      const k = op[0], n = +op.slice(1);
      if (k === 'M') path.moveTo(...pt());
      else if (k === 'L') path.lineTo(...pt());
      else if (k === 'C') { const a = pt(), b = pt(), c2 = pt(); path.bezierCurveTo(a[0], a[1], b[0], b[1], c2[0], c2[1]); }
      else if (k === 'Q') {
        // TrueType run of off-curve points: the on-curve ones lie midway.
        const pts = Array.from({ length: n }, pt);
        for (let m = 0; m < n - 1; m++) {
          const c1 = pts[m], e = m === n - 2 ? pts[n - 1] : [(c1[0] + pts[m + 1][0]) / 2, (c1[1] + pts[m + 1][1]) / 2];
          path.quadraticCurveTo(c1[0], c1[1], e[0], e[1]);
        }
      } else path.closePath();
    }
    ctx.fill(path);
    x += advance(line.chars, line.widths, i) * s;
  });
}

const hash = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
// Which letters go wide: one in each word of two or more, a round or open one
// if there is one, and not the same letter as the last two words' where the
// word has another. The same words always give the same letters.
function heroes(words: string[]): boolean[][] {
  const used: string[] = [];
  return words.map((word, wi) => {
    const all = [...word].map((c, i) => [c, i] as const).filter(([c]) => /[\p{L}\p{N}]/u.test(c));
    const round = all.filter(([c]) => 'OAECSGRUD0'.includes(base(c)));
    const from = round.length ? round : all;
    let pick = -1;
    if (all.length >= 2) {
      const seed = hash(word + wi);
      // Unlike both of the last two, failing that unlike the last one.
      const fresh = [2, 1, 0].map(n => from.filter(([c]) => !used.slice(used.length - n).includes(base(c)))).find(f => f.length)!;
      const usual = from[seed % from.length];
      const [c, i] = fresh.includes(usual) ? usual : fresh[seed % fresh.length];
      used.push(base(c));
      pick = i;
    }
    return [...word].map((_, i) => i === pick);
  });
}

// Every way of breaking the words into n lines.
const breaks = (words: string[], n: number, from = 0): number[][] => n === 1 ? [[words.length - from]]
  : words.slice(from + 1).flatMap((_, i) => breaks(words, n - 1, from + i + 1).map(r => [i + 1, ...r]));

const NEAR = 92, HERO = 151;
/**
 * Sets `lines` (the breaks the unstretched text takes) with a cap height of
 * `size`: chosen letters take up spare width, the rest stay near normal, and a
 * line may stop short. A line with no room to stretch is broken once more, up
 * to three lines, rather than squeezed.
 */
export function stretch(lines: string[], size: number, room: number): Stretched {
  const set = lines.map(caps).filter(Boolean);
  const words = set.join(' ').split(' ');
  const wide = heroes(words);
  const lo = F!.w[0], hi = Math.min(HERO, F!.w[F!.w.length - 1]);
  // Fits one line of words, the first of them words[from].
  const fit = (from: number, count: number) => {
    const chars = [...words.slice(from, from + count).join(' ')];
    const isHero = wide.slice(from, from + count).flatMap((w, i) => i ? [false, ...w] : w);
    const widths = (rest: number, hero: number) => isHero.map(h => h ? hero : rest);
    let rest = NEAR, hero = hi;
    while (hero > rest && measure(chars, widths(rest, hero), size) > room) hero -= 1;
    while (rest > lo && measure(chars, widths(rest, hero), size) > room) { rest -= 1; hero = Math.max(rest, Math.min(hero, rest + 30)); }
    const ws = widths(rest, hero);
    return { chars, widths: ws, width: measure(chars, ws, size), rest, hero };
  };
  const setAs = (counts: number[]) => { let from = 0; return counts.map(n => { const l = fit(from, n); from += n; return l; }); };
  let out = setAs(set.map(l => l.split(' ').length));
  for (let n = set.length; n <= Math.min(3, words.length); n++) {
    // The breaks whose longest line is shortest.
    let best: number[] = [], longest = Infinity;
    for (const counts of breaks(words, n)) {
      let from = 0, w = 0;
      for (const c of counts) { const chars = [...words.slice(from, from + c).join(' ')]; from += c; w = Math.max(w, measure(chars, chars.map(() => 100), size)); }
      if (w < longest) { longest = w; best = counts; }
    }
    out = setAs(best);
    if (out.every(l => l.rest >= 85 && l.hero >= 130)) break;
  }
  // A single word too long even at its narrowest: everything comes down to fit.
  const over = Math.max(...out.map(l => l.width)) / room;
  const k = over > 1.001 ? 1 / over : 1;
  return { size: size * k, lines: out.map(l => ({ chars: l.chars, widths: l.widths, width: l.width * k })) };
}
