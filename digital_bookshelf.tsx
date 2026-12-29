import { spineStyle } from './src/spineStyle';
import { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback, useSyncExternalStore, lazy, Suspense } from 'react';
import { X, ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react';
import { Book, BOOKS, SHELF_ITEMS, MANUAL_ITEMS, USE_VITSOE_SHELF, BAY_SHELF, SHELF_STYLE, COLOR_MODE, WEAR, isDecor, normRating, linksOf, backTextOf, styledRuns } from './src/books';
import { wearArt, wearLevel, spineWear, edgeWear, type WearArt } from './src/wear';
import { coverLight, heldSpot, lightVars, shelfSpot, turnSpot, withLight, BACK_TURN, LIGHT_PROPERTIES, PICKED_UP, WALL } from './src/shelfLight';
import { layoutBlurb, BLURB_FONT } from './src/blurb';
import { decorDefOf, BOOK_ASPECT, DecorDef } from './src/decor';
import { SITE, coverInfo, EDITOR_AVAILABLE } from './src/shelfData';
import { Stars } from './src/Stars';

const AdminGate = lazy(() => import('./src/AdminGate'));


// --- UTILITIES ---
const hashString = (str: string) => {
  let hash = 0;
  for (let i = 0; i < str.length; i++) hash = str.charCodeAt(i) + ((hash << 5) - hash);
  return Math.abs(hash);
};

const getColorForString = (str: string) => `hsl(${hashString(str) % 360}, 40%, 26%)`;

// Each book always tilts the same way when hovered (between -4° and 4°, never flat),
// so moving the mouse off and back on doesn't make it wobble to a new angle.
export const getTiltAngle = (book: Book) => {
  const h = hashString(book.title + book.id);
  const mag = 2 + (h % 5) * 0.5;     // 2..4 degrees
  return h % 2 === 0 ? mag : -mag;
};

// Shared motion presets, so every animation feels like part of the same system.
export const MOTION = {
  move: 'cubic-bezier(0.22, 1, 0.36, 1)',   // things travelling somewhere (ease-out)
  exit: 'cubic-bezier(0.4, 0, 1, 1)',       // things leaving (ease-in)
  openMs: 520,
  closeMs: 420,
  navMs: 560,
  hoverMs: 350,
  hover: 'cubic-bezier(0.4, 0, 0.2, 1)',     // the original gentle pick-up easing
};

// Resolves once the cover image inside el is decoded and ready to paint
// (or after 250ms at most, so a slow cover never blocks navigation).
const coverReady = (el: HTMLElement | null): Promise<void> => {
  const img = el?.querySelector('img');
  if (!img) return Promise.resolve();
  const decoded = img.decode ? img.decode().catch(() => {}) : Promise.resolve();
  return Promise.race([decoded, new Promise<void>(r => setTimeout(r, 250))]).then(() => {});
};

// --- COVER CACHES (shared with the admin tool) ---
// coverCache: the image URL each book ended up using.
export const coverCache = new Map<string, string>();
export const aspectRatioCache = new Map<string, number>();
export const fetchingSet = new Set<string>();

// Tiny store so components re-render when a cover's size becomes known.
const coverStore = {
  version: 0,
  listeners: new Set<() => void>(),
  subscribe: (listener: () => void) => {
    coverStore.listeners.add(listener);
    return () => coverStore.listeners.delete(listener);
  },
  getSnapshot: () => coverStore.version,
  notify: () => {
    coverStore.version++;
    coverStore.listeners.forEach(fn => fn());
  },
};

const gbKey = import.meta.env.VITE_GOOGLE_BOOKS_API_KEY || '';
const gbUrl = (path: string) => path + (gbKey ? `&key=${gbKey}` : '');
const MIN_COVER_HEIGHT = 300;
const LOOKUP_TIMEOUT_MS = 3000;

const manifestEntry = (book: Book) => coverInfo(book);

// Covers we already have a URL for: the book's own coverUrl, then the copy
// downloaded at build time. No network lookups needed.
const knownCoverUrls = (book: Book) => {
  const urls: string[] = [];
  if (book.coverUrl) urls.push(book.coverUrl);
  const local = manifestEntry(book)?.path;
  if (local && !urls.includes(local)) urls.push(local);
  return urls;
};

// Last resort for a book with no known cover: ask OpenLibrary / Google Books.
// Each lookup gives up after a few seconds.
const lookupCoverUrls = async (book: Book): Promise<string[]> => {
  const urls: string[] = [];
  const signal = () => AbortSignal.timeout(LOOKUP_TIMEOUT_MS);
  try {
    const res = await fetch(`https://openlibrary.org/search.json?title=${encodeURIComponent(book.title)}&author=${encodeURIComponent(book.author)}&limit=1`, { signal: signal() });
    const coverI = (await res.json()).docs?.[0]?.cover_i;
    if (coverI) urls.push(`https://covers.openlibrary.org/b/id/${coverI}-L.jpg`);
  } catch {}
  if (book.isbn) {
    urls.push(`https://covers.openlibrary.org/b/isbn/${book.isbn}-L.jpg`);
    urls.push(`https://covers.goodreads.com/bisbn/${book.isbn}-L.jpg`);
  }
  try {
    const res = await fetch(gbUrl(`https://www.googleapis.com/books/v1/volumes?q=intitle:${encodeURIComponent(book.title)}+inauthor:${encodeURIComponent(book.author)}`), { signal: signal() });
    if (res.status !== 429) {
      const thumb = (await res.json()).items?.[0]?.volumeInfo?.imageLinks?.thumbnail;
      if (thumb) urls.push(thumb.replace('zoom=1', 'zoom=2').replace('http:', 'https:'));
    }
  } catch {}
  return urls;
};

// --- COVER HOOK ---
// Shows the gallery immediately: each cover is a normal lazy-loaded <img> that
// fades in when ready. If a URL fails (or is a tiny placeholder), try the next.
const useBookCover = (book: Book) => {
  const [candidates, setCandidates] = useState<string[]>(() => {
    const cached = coverCache.get(book.id);
    const known = knownCoverUrls(book);
    return cached && !cached.startsWith('blob:') && !known.includes(cached) ? [cached, ...known] : known;
  });
  const [index, setIndex] = useState(0);
  // Already shown elsewhere (e.g. on the shelf)? Then it's in the browser's
  // cache, so show it straight away instead of fading in again.
  const [loaded, setLoaded] = useState(() => !!coverCache.get(book.id) && coverCache.get(book.id) === candidates[0]);
  const [lookedUp, setLookedUp] = useState(false);

  const bookKey = `${book.id}|${book.coverUrl || ''}|${book.isbn || ''}`;
  const prevKey = useRef(bookKey);
  useEffect(() => {
    if (prevKey.current === bookKey) return;
    prevKey.current = bookKey;
    setCandidates(knownCoverUrls(book));
    setIndex(0);
    setLoaded(false);
    setLookedUp(false);
  }, [bookKey]);

  const exhausted = index >= candidates.length;

  // Ran out of known URLs: look further afield, once.
  useEffect(() => {
    if (!exhausted || lookedUp) return;
    let cancelled = false;
    setLookedUp(true);
    lookupCoverUrls(book).then(urls => {
      if (cancelled) return;
      const fresh = urls.filter(u => !candidates.includes(u));
      if (fresh.length) setCandidates(prev => [...prev, ...fresh]);
    });
    return () => { cancelled = true; };
  }, [exhausted, lookedUp]);

  const url = exhausted ? null : candidates[index];

  const onLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    const isLast = index >= candidates.length - 1 && lookedUp;
    if (img.naturalHeight < MIN_COVER_HEIGHT && !isLast) { setIndex(i => i + 1); return; }
    coverCache.set(book.id, img.currentSrc || img.src);
    const ratio = img.naturalWidth / img.naturalHeight;
    if (!manifestEntry(book)?.aspectRatio && Math.abs((aspectRatioCache.get(book.id) || 0) - ratio) > 0.005) {
      aspectRatioCache.set(book.id, ratio);
      coverStore.notify();
    }
    setLoaded(true);
  };
  const onError = () => { setLoaded(false); setIndex(i => i + 1); };

  return { url, loaded, failed: exhausted && lookedUp, onLoad, onError };
};

const useBookAspectRatio = (book: Book) => {
  useSyncExternalStore(coverStore.subscribe, coverStore.getSnapshot);
  const local = manifestEntry(book);
  if (local?.aspectRatio) return local.aspectRatio;
  return aspectRatioCache.get(book.id) || 2/3;
};

// --- COMPONENTS ---
const DynamicCover = ({ book, eager = false }: { book: Book; eager?: boolean }) => {
  const { url, loaded, failed, onLoad, onError } = useBookCover(book);
  const aspectRatio = useBookAspectRatio(book);
  const wear = useWearArt(book, aspectRatio, !!url && loaded);
  // The cover and its wear appear together: with wear on, the cover waits
  // until its wear is ready, so worn corners never show on a blank card.
  const ready = !!url && loaded && (!WEAR_LV || wear !== undefined);
  // Already cached when this copy mounted (the open book, a cover seen
  // before): show the wear at once, no fade, so nothing flickers.
  const instant = useRef(ready).current;
  // Worn corners are cut out of the cover itself.
  const cut: React.CSSProperties = wear && ready ? { WebkitMaskImage: `url(${wear.mask})`, maskImage: `url(${wear.mask})`, WebkitMaskSize: '100% 100%', maskSize: '100% 100%' } : {};

  return (
    <div className="relative w-full" style={{ aspectRatio, isolation: 'isolate', backgroundColor: failed ? getColorForString(book.title) : 'transparent', ...cut }}>
      {/* Holding shape while the cover loads: a dotted outline of the book */}
      {!ready && !failed && (
        <div aria-hidden className="absolute inset-0 rounded-xs border-2 border-dotted border-black/30 dark:border-white/30" />
      )}
      {url && (
        <img
          key={url}
          src={url}
          alt=""
          loading={eager ? 'eager' : 'lazy'}
          decoding={eager ? 'sync' : 'async'}
          onLoad={onLoad}
          onError={onError}
          className={`absolute inset-0 w-full h-full transition-opacity duration-300 ease-out ${ready ? 'opacity-100' : 'opacity-0'}`}
        />
      )}
      {ready && <div className={`absolute inset-0 ${instant ? '' : 'wear-in'}`}><WearLayers art={wear ?? null} light={<CoverLight aspect={aspectRatio} edges={!WEAR_LV} />} /></div>}
      {failed && (
        <div className="absolute inset-0 flex flex-col justify-between p-5 border border-white/10 shadow-[inset_0_0_40px_rgba(0,0,0,0.5)]">
          <div className="absolute inset-0 bg-gradient-to-br from-white/10 to-transparent pointer-events-none" />
          <span className="font-serif text-white text-2xl leading-tight drop-shadow-md z-10">{book.title}</span>
          <CoverLight aspect={aspectRatio} edges={!WEAR_LV} />
        </div>
      )}
    </div>
  );
};

// Worn look over a cover (see src/wear.ts): a slight fade, then the book's
// own wear overlay. The share images draw the same layers the same way.
const WEAR_LV = wearLevel(WEAR);
// Made once per book and kept, so the open book (a second copy of the
// cover) shows its wear at once instead of waiting for it again.
const wearCache = new Map<string, WearArt | null>();
// undefined while the wear is still being made; null when there's none.
const useWearArt = (book: Book, aspect: number, on: boolean): WearArt | null | undefined => {
  const key = `${book.title}|${book.author}|${aspect.toFixed(4)}`;
  const [art, setArt] = useState<WearArt | null | undefined>(() => wearCache.get(key));
  useEffect(() => {
    if (!WEAR_LV || !on) return;
    if (wearCache.has(key)) { setArt(wearCache.get(key)); return; }
    let live = true;
    setArt(undefined);
    wearArt(book.title, book.author, aspect, WEAR).then(a => { wearCache.set(key, a); if (live) setArt(a); }, () => { if (live) setArt(null); });
    return () => { live = false; };
  }, [key, on]);
  return WEAR_LV && on ? art : null;
};

// The open book's spine wear, made once per book.
const spineWearCache = new Map<string, string | null>();
const useSpineWear = (book: Book): string | null => {
  const key = `${book.title}|${book.author}`;
  const [url, setUrl] = useState<string | null>(() => spineWearCache.get(key) ?? null);
  useEffect(() => {
    if (!WEAR_LV) return;
    if (spineWearCache.has(key)) { setUrl(spineWearCache.get(key)!); return; }
    let live = true;
    spineWear(book.title, book.author, WEAR).then(u => { spineWearCache.set(key, u); if (live) setUrl(u); }, () => {});
    return () => { live = false; };
  }, [key]);
  return WEAR_LV ? url : null;
};

// The lamp's light on a cover (see src/shelfLight.ts).
const CoverLight = ({ aspect, edges }: { aspect: number; edges?: boolean }) => (
  <div aria-hidden className="absolute inset-0 pointer-events-none" style={{ background: coverLight(aspect, { edges, bookcase: BAY_SHELF }) }} />
);

// The light goes under the wear: creases and rubbed patches don't shine.
const WearLayers = ({ art, light }: { art: WearArt | null; light: React.ReactNode }) => {
  if (!WEAR_LV) return <>{light}</>;
  return (
    <div aria-hidden className="absolute inset-0" style={{ pointerEvents: 'none' }}>
      <div style={{ position: 'absolute', inset: 0, background: '#808080', mixBlendMode: 'saturation', opacity: WEAR_LV.fade }} />
      {light}
      {art && <img src={art.overlay} alt="" draggable={false} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: WEAR_LV.strength }} />}
    </div>
  );
};

// The open cover is a real book now: a box as deep as its page count, with a
// spine and back in a color taken from the cover's left edge, and cream page
// edges. You only see the sides while it turns.
type Tilt = { dx: number; ry: number; rx: number };
const NO_TILT: Tilt = { dx: 0, ry: 0, rx: 0 };
// Tipping comes first, so dragging up or down always tips the book toward or
// away from you, whichever way round it's turned.
const tiltCss = (t: Tilt) => `translateX(${t.dx.toFixed(2)}px) rotateX(${t.rx.toFixed(2)}deg) rotateY(${t.ry.toFixed(2)}deg)`;

// Depth as a share of the cover's width: a 13 cm paperback is about 0.2 cm of
// boards plus 0.05 mm a page.
const depthRatio = (pages?: number) => (0.2 + (pages && pages > 0 ? pages : 300) * 0.005) / 13;

const spineCache = new Map<string, string>();
const useSpineColor = (book: Book) => {
  const [color, setColor] = useState(() => spineCache.get(book.id) ?? getColorForString(book.title));
  useEffect(() => {
    if (spineCache.has(book.id)) { setColor(spineCache.get(book.id)!); return; }
    const src = coverCache.get(book.id) || knownCoverUrls(book)[0];
    if (!src) return;
    let live = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = 4; c.height = 16;
        const ctx = c.getContext('2d')!;
        // The cover's left edge, where the spine would wrap round.
        ctx.drawImage(img, 0, 0, img.naturalWidth * 0.06, img.naturalHeight, 0, 0, 4, 16);
        const d = ctx.getImageData(0, 0, 4, 16).data;
        let r = 0, g = 0, b = 0;
        for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
        const n = d.length / 4, k = 0.82;  // a touch darker: the spine is turned from the light
        const col = `rgb(${Math.round(r / n * k)}, ${Math.round(g / n * k)}, ${Math.round(b / n * k)})`;
        spineCache.set(book.id, col);
        if (live) setColor(col);
      } catch { /* a cover we can't read keeps the fallback */ }
    };
    img.src = src;
    return () => { live = false; };
  }, [book.id]);
  return color;
};

// Type on the back: the back is the spine's color 28% darker.
const backInk = (rgb: string) => {
  const m = rgb.match(/\d+/g);
  if (!m || !rgb.startsWith('rgb')) return 'rgba(255,255,255,0.82)';
  const [r, g, b] = m.map(v => Number(v) * 0.72);
  return (r * 0.299 + g * 0.587 + b * 0.114) > 118 ? 'rgba(20,20,20,0.78)' : 'rgba(255,255,255,0.82)';
};
const inkFor = (rgb: string) => {
  const m = rgb.match(/\d+/g);
  if (!m || !rgb.startsWith('rgb')) return 'rgba(255,255,255,0.85)';
  const [r, g, b] = m.map(Number);
  return (r * 0.299 + g * 0.587 + b * 0.114) > 150 ? 'rgba(20,20,20,0.8)' : 'rgba(255,255,255,0.85)';
};

// EAN-13 barcode for an ISBN-13, drawn on the back cover as an Easter egg.
const EAN_L = ['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
const EAN_G = ['0100111','0110011','0011011','0100001','0011101','0111001','0000101','0010001','0001001','0010111'];
const EAN_R = ['1110010','1100110','1101100','1000010','1011100','1001110','1010000','1000100','1001000','1110100'];
const EAN_FIRST = ['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
const eanBits = (code: string) => {
  const d = code.split('').map(Number);
  const pat = EAN_FIRST[d[0]];
  let bits = '101';
  for (let i = 1; i <= 6; i++) bits += (pat[i - 1] === 'L' ? EAN_L : EAN_G)[d[i]];
  bits += '01010';
  for (let i = 7; i <= 12; i++) bits += EAN_R[d[i]];
  return bits + '101';
};
const toIsbn13 = (raw: string) => {
  const s = (raw || '').replace(/[^0-9Xx]/g, '');
  if (/^97[89]\d{10}$/.test(s)) return s;
  if (/^\d{9}[\dXx]$/.test(s)) {
    const b = '978' + s.slice(0, 9);
    const sum = b.split('').reduce((t, c, i) => t + Number(c) * (i % 2 ? 3 : 1), 0);
    return b + ((10 - (sum % 10)) % 10);
  }
  return null;
};
// The synopsis on the back (see src/blurb.ts): the same line breaks as the
// share video's, left-aligned.
const BackBlurb = ({ text, w, h, ink }: { text: string; w: number; h: number; ink: string }) => {
  const b = useMemo(() => layoutBlurb(text, w, h), [text, w, h]);
  if (!b) return null;
  return (
    <div aria-hidden style={{ position: 'absolute', left: b.colX, top: b.top, width: b.colW, color: ink,
      font: `400 ${b.size}px/${b.lineH}px ${BLURB_FONT}`, pointerEvents: 'none' }}>
      {b.lines.map((l, i) => (
        <div key={i} style={{ whiteSpace: 'nowrap' }}>{l}</div>
      ))}
    </div>
  );
};

const Barcode = ({ isbn }: { isbn: string }) => {
  const code = toIsbn13(isbn);
  if (!code) return null;
  const bits = eanBits(code);
  const guard = (i: number) => i < 3 || (i >= 45 && i < 50) || i >= 92;
  return (
    <div style={{ position: 'absolute', right: '8%', bottom: '5%', width: '34%', background: '#fff', padding: '3% 3% 1.5%', borderRadius: 1 }}>
      {/* The digits live in the same drawing, stretched to the bars' width, so
          they scale with the book and always stay inside the white panel. */}
      <svg viewBox="0 0 95 42" style={{ display: 'block', width: '100%', height: 'auto' }}>
        {bits.split('').map((b, i) => b === '1'
          ? <rect key={i} x={i} y={0} width={1} height={guard(i) ? 34 : 29} fill="#111" /> : null)}
        <text x={47.5} y={41} textAnchor="middle" textLength={93} lengthAdjust="spacingAndGlyphs"
          style={{ font: '500 7.5px "Google Sans Flex Variable", system-ui, sans-serif' }} fill="#111">{code}</text>
      </svg>
    </div>
  );
};

// Spine lettering, fitted the way publishers set long spines: shrink the type
// to fit the spine's height, then drop the author, then set the title on two
// lines when the spine is thick enough, and only then trim with an ellipsis.
let measureCtx: CanvasRenderingContext2D | null = null;
const textW = (text: string, size: number, weight: number) => {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * size * 0.55;
  measureCtx.font = `${weight} ${size}px "Google Sans Flex Variable", system-ui, sans-serif`;
  return measureCtx.measureText(text).width + text.length * size * 0.04;  // + letter-spacing
};
type SpineFit = { size: number; lines: string[]; author: boolean; clip: boolean };
const splitTitle = (title: string, size: number) => {
  const words = title.split(/\s+/);
  let best: string[] = [title], bestW = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
    const w = Math.max(textW(a, size, 600), textW(b, size, 600));
    if (w < bestW) { bestW = w; best = [a, b]; }
  }
  return { lines: best, w: bestW };
};
const fitSpine = (title: string, author: string, depth: number, length: number): SpineFit => {
  const base = Math.max(6, Math.min(depth * 0.42, 14));
  const floor = Math.max(5, base * 0.72);
  const L = length * 0.88, T = depth * 0.8;
  // 1. Title and author on one line, shrunk to fit.
  if (author) {
    const w = textW(title, base, 600) + base * 0.9 + textW(author, base, 400);
    const size = Math.min(base, (base * L) / w);
    if (size >= floor) return { size, lines: [title], author: true, clip: false };
  }
  // 2. Title alone.
  const tw = textW(title, base, 600);
  const one = Math.min(base, (base * L) / tw);
  if (one >= floor) return { size: one, lines: [title], author: false, clip: false };
  // 3. Title on two lines, if the spine is thick enough for both.
  if (/\s/.test(title.trim())) {
    const { lines, w } = splitTitle(title.trim(), base);
    const size = Math.min(base, (base * L) / w, T / 2.2);
    if (size >= floor) return { size, lines, author: false, clip: false };
  }
  // 4. One line at the smallest size, trimmed.
  return { size: floor, lines: [title], author: false, clip: true };
};
// The serif and rules spine styles: the title from the top, the author in
// small spaced capitals at the foot (in rules, after a thin rule). Shrinks
// both to fit, then drops the author, then trims the title.
const SPINE_SERIF = '"DM Serif Text", Georgia, serif';
const SPINE_SANS = '"Google Sans Flex Variable", system-ui, sans-serif';
const textWf = (text: string, size: number, font: string, spacing: number) => {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * size * 0.6;
  measureCtx.font = font.startsWith('"DM') ? `400 ${size}px ${font}` : `600 ${size}px ${font}`;
  return measureCtx.measureText(text).width + text.length * size * spacing;
};
type EndsFit = { title: number; author: number; showAuthor: boolean; clip: boolean };
const fitEnds = (style: 'serif' | 'rules', title: string, author: string, depth: number, length: number): EndsFit => {
  const L = length * 0.88;
  const t = style === 'rules' ? title.toUpperCase() : title;
  const tFont = style === 'serif' ? SPINE_SERIF : SPINE_SANS, tSp = style === 'serif' ? 0 : 0.18;
  const tBase = Math.max(6, Math.min(depth * (style === 'serif' ? 0.5 : 0.36), style === 'serif' ? 16 : 11));
  const aBase = Math.max(5, Math.min(depth * 0.3, 9));
  const floor = 5;
  const tw = textWf(t, tBase, tFont, tSp);
  const aw = author ? textWf(author.toUpperCase(), aBase, SPINE_SANS, 0.12) : 0;
  const gap = length * 0.08 + (style === 'rules' ? depth * 0.5 : 0);
  if (author) {
    const k = Math.min(1, (L - gap) / (tw + aw));
    if (tBase * k >= floor && aBase * k >= floor * 0.9) return { title: tBase * k, author: aBase * k, showAuthor: true, clip: false };
  }
  const k = Math.min(1, L / tw);
  return { title: Math.max(floor, tBase * k), author: aBase, showAuthor: false, clip: tBase * k < floor };
};

const SpineText = ({ book, depth, ink }: { book: Book; depth: number; ink: string }) => {
  const ref = useRef<HTMLSpanElement>(null);
  const [length, setLength] = useState(0);
  const [fontsReady, setFontsReady] = useState(false);
  useLayoutEffect(() => {
    const box = ref.current?.parentElement;
    if (!box) return;
    const ro = new ResizeObserver(() => setLength(box.offsetHeight));
    ro.observe(box);
    setLength(box.offsetHeight);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { document.fonts?.ready.then(() => setFontsReady(true)); }, []);
  void fontsReady;
  const style = spineStyle(book.title || '', book.author || '');
  if (style !== 'sans') {
    const f = length ? fitEnds(style, book.title || '', book.author || '', depth, length) : null;
    return (
      <span ref={ref} style={{ writingMode: 'vertical-rl', color: ink, display: 'flex', alignItems: 'center',
        justifyContent: 'space-between', height: `${length * 0.88}px`, visibility: f ? 'visible' : 'hidden' }}>
        <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: f?.clip ? 'ellipsis' : undefined, minHeight: 0,
          font: style === 'serif' ? `400 ${f?.title ?? 6}px/1.1 ${SPINE_SERIF}` : `600 ${f?.title ?? 6}px/1.1 ${SPINE_SANS}`,
          letterSpacing: style === 'rules' ? '0.18em' : undefined, textTransform: style === 'rules' ? 'uppercase' : undefined }}>
          {book.title}
        </span>
        {f?.showAuthor && (
          <span style={{ display: 'flex', alignItems: 'center', flexShrink: 0, opacity: 0.8 }}>
            {style === 'rules' && <span style={{ width: depth * 0.64, height: Math.max(0.5, depth * 0.04), background: 'currentColor',
              opacity: 0.75, marginBottom: depth * 0.5 }} />}
            <span style={{ whiteSpace: 'nowrap', font: `500 ${f.author}px/1 ${SPINE_SANS}`, letterSpacing: '0.12em', textTransform: 'uppercase' }}>
              {book.author}
            </span>
          </span>
        )}
      </span>
    );
  }
  const fit = length ? fitSpine(book.title || '', book.author || '', depth, length) : null;
  return (
    <span ref={ref} style={{ writingMode: 'vertical-rl', color: ink,
      font: `600 ${fit?.size ?? 6}px/1.1 "Google Sans Flex Variable", system-ui, sans-serif`, letterSpacing: '0.04em', textAlign: 'center',
      maxHeight: `${length * 0.88}px`, visibility: fit ? 'visible' : 'hidden',
      display: 'block' }}>
      {fit?.lines.map((line, i) => (
        <span key={i} style={{ whiteSpace: 'nowrap', overflow: fit.clip ? 'hidden' : undefined, textOverflow: fit.clip ? 'ellipsis' : undefined,
          maxHeight: fit.clip ? `${length * 0.88}px` : undefined, display: 'block' }}>
          {line}{fit.author && i === 0 ? <span style={{ fontWeight: 400, opacity: 0.75 }}>{'\u2002\u2002'}{book.author}</span> : null}
        </span>
      ))}
    </span>
  );
};

// Page edges: cream, flush with the covers (a paperback, not a hardcover's
// overhanging boards), with very faint fine lines spaced unevenly, the way
// pages bunch. Two repeating layers with different periods (23px and 37px)
// so the pattern doesn't visibly repeat; the second adds a few slightly
// darker gaps where sections meet.
const pageLines = (period: number, at: number[], ink: string, w = 0.5) =>
  `repeating-linear-gradient(var(--pg-dir), ${at.map(x => `transparent ${x}px, ${ink} ${x}px ${x + w}px, transparent ${x + w}px`).join(', ')}, transparent ${period}px)`;
// A hint of the book's depth on the shelf, as in Share Studio: its pages,
// seen from a little above. A leaning book (Ledge, Vitsoe) shows a thin line
// of page tops; a standing one (Billy, Athenaeum) a sliver of fore edge down
// its right side. Sized from the page count, like the open book.
// Leaning books (Ledge and Vitsoe) rest with their backs against the wall,
// tipped back a little and seen from slightly above. Modeled as a box leaning
// on its bottom back edge, the page tops' screen height doesn't depend on the
// thickness, so a thicker book comes further forward: it sits lower by the
// difference in its strip of page tops. A typical book (300 pages) stays
// where it was. In cover widths.
const backsOffset = (pages: number | undefined) =>
  Math.max(-0.02, Math.min(0.07, (depthRatio(pages) - depthRatio(300)) * 0.2));
// The tip back itself: the cover turned away at the top, in perspective,
// about its bottom edge. --cw is the cover's width. Flat when picked up.
const LEAN_DEG = 12, LEAN_PERSP = 6.4;
const leanCss = (on: boolean) => `perspective(calc(var(--cw) * ${LEAN_PERSP})) rotateX(${on ? LEAN_DEG : 0}deg)`;
const LEAN_EASE = '420ms cubic-bezier(0.4, 0, 0.2, 1)';
const LEANING = SHELF_STYLE === 'ledge' || SHELF_STYLE === 'vitsoe';
const PageEdge = ({ pages, lean }: { pages?: number; lean: boolean }) => {
  // In cqw (the cover's width, via container-type on the book), at least 1.5px.
  const f = depthRatio(pages) * (lean ? 0.2 : 0.16) * 100;
  const t = `max(1.5px, ${f.toFixed(3)}cqw)`;
  const k = `max(0.5px, ${(f * 0.35).toFixed(3)}cqw)`;
  return lean ? (
    <div aria-hidden className="page-edge absolute pointer-events-none" style={{ left: 0, right: 0, bottom: '100%', height: t,
      background: 'linear-gradient(#ddd4bf, #f2ebdb)' }} />
  ) : (
    <div aria-hidden className="page-edge absolute pointer-events-none" style={{ left: '100%', top: `calc(-1 * ${k})`, bottom: 0, width: t,
      background: 'linear-gradient(to right, #e6dec9, #cfc6b0)', clipPath: `polygon(0 ${k}, 100% 0, 100% calc(100% - ${k}), 0 100%)` }} />
  );
};

const PAGES_BG = [
  pageLines(23, [0, 1.6, 2.9, 4.7, 5.8, 7.9, 9.1, 10.4, 12.6, 13.5, 15.2, 17.1, 18.0, 19.8, 21.7], 'rgba(110,92,64,0.10)'),
  pageLines(37, [3.3, 16.4, 29.8], 'rgba(110,92,64,0.12)', 0.7),
  'linear-gradient(var(--pg-dir), #f3ecdc, #ece4d1)',
].join(', ');

// The open book's shadow box is parked this far to the left, its shadow thrown
// back into place.
const SHADOW_PARK = 4000;
// How far a flight from the shelf has got (0 to 1, eased like the flight),
// or 1 when there isn't one.
const flyProgress = (sh: HTMLElement) => {
  const a = (sh as HTMLElement & { flight?: Animation }).flight;
  if (!a || a.playState !== 'running') return 1;
  return a.effect?.getComputedTiming().progress ?? 1;
};

const Book3D = ({ book, width, innerRef, tilt, noShadow, onShelf, shadowMs, rest = 0 }: {
  book: Book; width?: number; innerRef?: React.Ref<HTMLDivElement>; tilt: Tilt; noShadow?: boolean;
  onShelf?: boolean; shadowMs?: number; rest?: number;
}) => {
  const spine = useSpineColor(book);
  // Wear on the spine and back too: the back takes the cover's own wear,
  // mirrored so its creases sit along the spine and its worn corners at the
  // fore edge; the spine gets creases down its length and scuffed ends.
  const aspect = useBookAspectRatio(book);
  const backWear = useWearArt(book, aspect, true);
  const spineArt = useSpineWear(book);
  // The paper block ages with the cover too.
  const edgeBg = (face: 'fore' | 'top' | 'bottom') => {
    const art = WEAR_LV ? edgeWear(book.title, book.author, WEAR, face) : null;
    return art ? `url(${art}) 0 0 / 100% 100% no-repeat, ${PAGES_BG}` : PAGES_BG;
  };
  const depth = Math.max(4, Math.round((width ?? 0) * depthRatio(book.pages)));
  const face: React.CSSProperties = { position: 'absolute', backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden' };
  // The shadow isn't stuck to the cover: it's a soft patch under the whole
  // book, as wide and tall as the book looks from the front as it turns
  // (narrow side-on, wider when the spine or page edges show).
  const outerRef = useRef<HTMLDivElement | null>(null);
  const coreRef = useRef<HTMLDivElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);
  const setCore = (el: HTMLDivElement | null) => {
    coreRef.current = el;
    if (typeof innerRef === 'function') innerRef(el);
    else if (innerRef) (innerRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
  };
  const flying = noShadow || onShelf;
  // The patch follows the book the whole time it's off the shelf, the flight
  // included, so it can take over from the shelf shadow as the book lifts.
  useEffect(() => {
    if (noShadow) return;
    let raf = 0, last = '';
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const o = outerRef.current, c = coreRef.current, sh = shadowRef.current;
      if (!o || !c || !sh) return;
      const a = getComputedStyle(o).transform, b = getComputedStyle(c).transform;
      const W = o.offsetWidth, H = o.offsetHeight;
      const key = `${a}|${b}|${W}|${H}|${flyProgress(sh)}`;
      if (key === last) return;
      last = key;
      const mc = new DOMMatrix(b === 'none' ? undefined : b);
      const m = new DOMMatrix(a === 'none' ? undefined : a).multiply(mc);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const x of [-W / 2, W / 2]) for (const y of [-H / 2, H / 2]) for (const z of [0, -depth]) {
        const q = m.transformPoint(new DOMPoint(x, y, z));
        x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
      }
      // A book lifted toward you (scaled up as it rises, in the drop) doesn't
      // grow a bigger, darker shadow: the shadow stays the size of the book at
      // rest and turns fainter and softer the higher it is, then firms up as it
      // lands. Otherwise the last moment of the landing reads as a swap.
      const sc = Math.hypot(mc.m11, mc.m12, mc.m13) || 1;
      const lift = sc > 1.002 ? sc - 1 : 0;
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hw = (x1 - x0) / 2 / sc, hh = (y1 - y0) / 2 / sc;
      // Flying in from the shelf, it starts as the shelf's own shadow (small,
      // tight and faint) and grows into the open book's, landing with it.
      const g = flyProgress(sh);
      const op = (0.4 + 0.6 * g) * Math.max(0.3, 1 - lift * 3);
      const blur = 12 + 28 * g + lift * 100, drop = 3 + 17 * g;
      sh.style.left = `${W / 2 + cx - hw}px`; sh.style.top = `${H / 2 + cy - hh + drop}px`;
      sh.style.width = `${hw * 2}px`; sh.style.height = `${hh * 2}px`;
      // No CSS filter: Safari sometimes leaves a blurred layer that changes
      // every frame unpainted, so the shadow flickered and vanished at rest.
      // A box-shadow thrown back from a box parked off to the side is the
      // same soft patch, drawn reliably everywhere.
      const fill = sh.firstElementChild as HTMLElement | null;
      if (fill) fill.style.boxShadow = `${SHADOW_PARK}px 0 ${blur.toFixed(1)}px rgba(0,0,0,${(0.3 * op).toFixed(3)})`;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [noShadow, depth]);
  return (
    <>
    <div ref={shadowRef} aria-hidden className="open-book-shadow"
      style={{ opacity: flying ? 0 : 1, transition: `opacity ${shadowMs ?? 0}ms ease-in-out` }}><div className="open-book-shadow-fill" /></div>
    {/* Sometimes the open book comes to rest turned a few degrees, not square on. */}
    <div ref={outerRef} className="absolute inset-0" style={{ transformStyle: 'preserve-3d', transform: `rotateY(${rest}deg)`,
      transition: `transform ${rest ? 900 : 420}ms cubic-bezier(0.22, 1, 0.36, 1)` }}>
    <div ref={setCore} className="book3d absolute inset-0" style={{ transform: tiltCss(tilt), transformStyle: 'preserve-3d', ...turnSpot(tilt.ry, tilt.rx) } as React.CSSProperties}>
      {/* Spine on the left, turned back from the cover's edge */}
      <div aria-hidden style={{ ...face, left: -depth, top: 0, width: depth, height: '100%', background: spine,
        transformOrigin: 'right center', transform: 'rotateY(-90deg)', overflow: 'hidden',
        display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <SpineText book={book} depth={depth} ink={inkFor(spine)} />
        {spineArt && WEAR_LV && <img src={spineArt} alt="" draggable={false} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: WEAR_LV.strength, pointerEvents: 'none' }} />}
      </div>
      {/* Page edges: fore edge, top and bottom */}
      <div aria-hidden style={{ ...face, left: '100%', top: 0, width: depth, height: '100%', background: edgeBg('fore'),
        ['--pg-dir' as string]: '90deg', transformOrigin: 'left center', transform: 'rotateY(90deg)' } as React.CSSProperties} />
      <div aria-hidden style={{ ...face, left: 0, top: -depth, width: '100%', height: depth, background: edgeBg('top'),
        ['--pg-dir' as string]: '0deg', transformOrigin: 'bottom center', transform: 'rotateX(90deg)' } as React.CSSProperties} />
      <div aria-hidden style={{ ...face, left: 0, top: '100%', width: '100%', height: depth, background: edgeBg('bottom'),
        ['--pg-dir' as string]: '0deg', transformOrigin: 'top center', transform: 'rotateX(-90deg)' } as React.CSSProperties} />
      {/* The page block just inside each cover, so a worn corner cut from a
          cover shows paper behind it rather than a hole. */}
      <div aria-hidden style={{ ...face, inset: 0, borderRadius: 2, background: '#ebe3d0', transform: 'translateZ(-0.6px)' }} />
      <div aria-hidden style={{ ...face, inset: 0, borderRadius: 2, background: '#ebe3d0', transform: `translateZ(${-depth + 0.6}px) rotateY(180deg)` }} />
      {/* Back cover: a darker shade of the spine, with the ISBN's barcode. Its
          wear is the cover's, mirrored, so the creases sit along the spine and
          the worn corners at the fore edge. */}
      <div aria-hidden style={{ ...face, inset: 0, transform: `translateZ(${-depth}px) rotateY(180deg)`, '--turn-x': BACK_TURN } as React.CSSProperties}>
        <div style={{ position: 'absolute', inset: 0, transform: 'scaleX(-1)', borderRadius: 2, overflow: 'hidden',
          background: `color-mix(in srgb, ${spine} 72%, black)`,
          ...(backWear ? { WebkitMaskImage: `url(${backWear.mask})`, maskImage: `url(${backWear.mask})`, WebkitMaskSize: '100% 100%', maskSize: '100% 100%' } : {}) }}>
          {/* The blurb sits under the wear, so creases cross the type */}
          <div style={{ position: 'absolute', inset: 0, transform: 'scaleX(-1)' }}>
            <BackBlurb text={backTextOf(book)} w={width ?? 0} h={(width ?? 0) / aspect} ink={backInk(spine)} />
          </div>
          <WearLayers art={backWear ?? null} light={<CoverLight aspect={aspect} />} />
        </div>
        <Barcode isbn={book.isbn} />
      </div>
      {/* While it flies from or back to the shelf, its shadow eases to or from the
          shelf's own resting shadow, so there's nothing to swap when it lands. */}
      <div className={`flyer-cover absolute inset-0 rounded-xs overflow-hidden ${onShelf ? (USE_VITSOE_SHELF ? 'on-shelf-vitsoe' : 'on-shelf-minimal') : ''}`}
        style={{ backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden',
          // Opening, the cover's own shadow goes at once: the patch below takes
          // over from the same shelf look and grows with the flight. A shadow on
          // the cover itself turns with it and vanishes when it flips, which
          // read as a pop. Closing, it eases back to the shelf's.
          ...(noShadow ? { boxShadow: 'none' } : { transition: onShelf ? `box-shadow ${shadowMs ?? 0}ms ease-in-out` : 'none' }) }}>
        <DynamicCover book={book} eager />
      </div>
    </div>
    </div>
    </>
  );
};

// Tracks the window size so layouts switch between mobile and desktop on
// resize or rotation, not just on first load.
const useViewport = () => {
  const read = () => ({ w: window.innerWidth, h: window.innerHeight });
  const [vp, setVp] = useState(read);
  useEffect(() => {
    let frame = 0;
    const onResize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setVp(read()));
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);
  return vp;
};

// --- COLOR MODE ---
// True when the site should be dark: always, never, or following the
// visitor's device setting when the mode is 'auto'.
const useDarkMode = () => {
  const query = '(prefers-color-scheme: dark)';
  const [systemDark, setSystemDark] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(query).matches);
  useEffect(() => {
    if (COLOR_MODE !== 'auto') return;
    const mq = window.matchMedia(query);
    const on = () => setSystemDark(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const dark = COLOR_MODE === 'dark' || (COLOR_MODE === 'auto' && systemDark);
  // The page behind the app (seen when scrolling past the ends) and the browser chrome match.
  useEffect(() => {
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    document.body.style.background = dark ? '#121212' : '#FDFDFD';
  }, [dark]);
  return dark;
};


// --- BILLY (IKEA's 1979 bookcase, purely decorative) ---
// A white box: thick side panels, a top, a base on a recessed plinth, and a
// back panel inside. Wide screens get two units side by side. Each
// compartment shows a sliver of its inner side walls with the column of
// shelf-pin holes that makes a Billy a Billy.
const BillyStructure = ({ gridRef, animState }: { gridRef: React.RefObject<HTMLDivElement | null>; animState: string }) => {
  const { rows, gridOffsetTop } = useShelfRows(gridRef, animState);
  if (rows.length === 0) return null;
  const PAD = 24;
  const rowH = rows[0].bottom - rows[0].top;
  const board = Math.round(Math.min(22, Math.max(10, rowH * 0.075)));
  const plinth = Math.round(Math.min(64, Math.max(30, rowH * 0.26)));
  // Seen from a little above, like the Vitsoe shelf: a strip of each shelf's
  // top surface shows above its front edge, and the books stand on its front
  // half, so the back half shows behind them.
  // The books stand on a seat near the back; the rest of the top surface
  // runs in front of them, so they sit a little deeper in the case.
  const seat = Math.round(board * 1.2), surface = seat + Math.round(board * 0.7);
  const shelfTops = rows.map(r => r.bottom + PAD - Math.round(seat * 0.55));
  const last = shelfTops[shelfTops.length - 1];
  const height = last + surface + board + plinth;
  const holeStep = Math.max(14, Math.round(rowH * 0.15));
  const style = { top: gridOffsetTop - PAD, left: -PAD, right: -PAD, height, '--board': `${board}px`, '--surface': `${surface}px`, '--hole-step': `${holeStep}px` } as React.CSSProperties;
  return (
    <div className="billy" style={style} aria-hidden="true">
      {rows.map((_, i) => {
        const top = i === 0 ? board : shelfTops[i - 1] + surface + board;
        return <div key={`c-${i}`} className="billy-row" style={{ top, height: shelfTops[i] - top }}>
          <div className="billy-bay billy-bay-a" /><div className="billy-bay billy-bay-b" />
        </div>;
      })}
      {shelfTops.map((t, i) => <div key={`s-${i}`} className={`billy-shelf${i === shelfTops.length - 1 ? ' billy-base' : ''}`} style={{ top: t }} />)}
      <div className="billy-mid" style={{ height: last + surface }} />
      <div className="billy-plinth" style={{ top: last + surface + board, height: plinth }} />
    </div>
  );
};


// --- ATHENAEUM (a Georgian library bookcase in dark walnut, purely decorative) ---
// Same bays and pairs as Billy, dressed up: a crown cornice with dentils,
// fluted pilasters between the bays, shelves with a beaded front edge and a
// scalloped leather dust edging tooled in gold, and a molded plinth.
// Everything is CSS gradients plus an SVG noise filter for the grain.
const AthenaeumStructure = ({ gridRef, animState }: { gridRef: React.RefObject<HTMLDivElement | null>; animState: string }) => {
  const { rows, gridOffsetTop } = useShelfRows(gridRef, animState);
  if (rows.length === 0) return null;
  const PAD = 24;
  const rowH = rows[0].bottom - rows[0].top;
  const board = Math.round(Math.min(24, Math.max(12, rowH * 0.085)));
  const plinth = Math.round(Math.min(78, Math.max(36, rowH * 0.3)));
  const cornice = Math.round(Math.min(70, Math.max(34, rowH * 0.26)));
  const seat = Math.round(board * 1.1), surface = seat + Math.round(board * 0.4);
  const shelfTops = rows.map(r => r.bottom + PAD - Math.round(seat * 0.55));
  const last = shelfTops[shelfTops.length - 1];
  const height = last + surface + board + plinth;
  const style = { top: gridOffsetTop - PAD, left: -PAD, right: -PAD, height, '--board': `${board}px`, '--surface': `${surface}px`, '--cornice': `${cornice}px` } as React.CSSProperties;
  return (
    <div className="lib" style={style} aria-hidden="true">
      <div className="lib-cornice" />
      <div className="lib-top" style={{ height: board }}><div className="lib-fringe" /></div>
      {rows.map((_, i) => {
        const top = i === 0 ? board : shelfTops[i - 1] + surface + board;
        return <div key={`c-${i}`} className="lib-row" style={{ top, height: shelfTops[i] - top }}>
          <div className="lib-bay" /><div className="lib-bay lib-bay-b" />
        </div>;
      })}
      {shelfTops.map((t, i) => <div key={`s-${i}`} className={`lib-shelf${i === shelfTops.length - 1 ? ' lib-base' : ''}`} style={{ top: t }}>{i < shelfTops.length - 1 && <div className="lib-fringe" />}</div>)}
      <div className="lib-mid" style={{ height: last + surface }} />
      <div className="lib-plinth" style={{ top: last + surface + board, height: plinth }} />
    </div>
  );
};

// --- SHELF STRUCTURE (Vitsoe 606-style, purely decorative) ---

// Measures the books grid rows and the grid's own offsetTop from its parent
const useShelfRows = (gridRef: React.RefObject<HTMLDivElement | null>, animState: string) => {
  const [state, setState] = useState<{
    rows: { top: number; bottom: number }[];
    gridOffsetTop: number;
    gridHeight: number;
  }>({ rows: [], gridOffsetTop: 0, gridHeight: 0 });

  useEffect(() => {
    const compute = () => {
      if (animState !== 'idle') return;
      const grid = gridRef.current;
      if (!grid) return;
      const children = Array.from(grid.children) as HTMLElement[];
      if (children.length === 0) return;

      // Position of the grid relative to its offsetParent (the relative wrapper)
      const gridOffsetTop = grid.offsetTop;
      const gridHeight = grid.offsetHeight;

      const ROW_TOLERANCE = 4; // px — handles sub-pixel rendering differences
      const seen: { top: number; bottom: number }[] = [];
      const containerTop = grid.getBoundingClientRect().top;

      children.forEach((child) => {
        const r = child.getBoundingClientRect();
        const rowTop = r.top - containerTop;
        const rowBottom = r.bottom - containerTop;

        // Find an existing row within tolerance, otherwise start a new one.
        // Everything in a row stands on the same line (shorter decorations
        // too), so rows are matched by their bottom edge.
        const existing = seen.find(s => Math.abs(s.bottom - rowBottom) < ROW_TOLERANCE);
        if (existing) {
          existing.top = Math.min(existing.top, rowTop);
        } else {
          seen.push({ top: rowTop, bottom: rowBottom });
        }
      });

      const next = { rows: seen.sort((a, b) => a.top - b.top), gridOffsetTop, gridHeight };
      // Only re-render when the shelf rows actually moved.
      setState(prev => JSON.stringify(prev) === JSON.stringify(next) ? prev : next);
    };

    compute();
    const ro = new ResizeObserver(compute);
    if (gridRef.current) ro.observe(gridRef.current);
    return () => ro.disconnect();
  }, [gridRef, animState]);

  return state;
};

// Below the page: when you scroll past the end on a phone or trackpad, the
// page bounces and shows what's behind it. Rather than plain page color,
// the wall and tracks carry on down there, as if the shelf went further.
// The scrolling box's own background stays put while the page bounces, so
// once you reach the bottom it's painted with a strip of wall and tracks
// lined up with the real ones (hidden behind the real wall until the bounce).
const TAIL_H = '35%';
const useOverscrollTail = (wallRef: React.RefObject<HTMLDivElement | null>, rowsKey: string) => {
  useEffect(() => {
    const wall = wallRef.current;
    if (!wall) return;
    let scroller: HTMLElement | null = wall.parentElement;
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    if (!scroller) return;
    const box = scroller;
    let on = false;
    let raf = 0;
    const paint = () => {
      raf = 0;
      const atBottom = box.scrollHeight - box.clientHeight - box.scrollTop <= 2;
      if (!atBottom) {
        if (on) { box.style.backgroundImage = ''; on = false; }
        return;
      }
      const dark = !!box.closest('.dark') || box.classList.contains('dark');
      const ref = box.getBoundingClientRect();
      const w = wall.getBoundingClientRect();
      const tube = dark
        ? 'linear-gradient(to right, #3e3f42 0, #6d6f73 1px, #7a7c80 50%, #66686c calc(100% - 1px), #3e3f42 100%)'
        : 'linear-gradient(to right, #c3c5c8 0, #dcdee0 1px, #e6e7e9 50%, #d6d8db calc(100% - 1px), #b9bbbe 100%)';
      const slots = `repeating-linear-gradient(to bottom, ${dark ? 'rgba(0,0,0,0.45)' : 'rgba(40,42,46,0.32)'} 0 7px, transparent 7px 16px)`;
      const layers: string[] = [];
      const pos: string[] = [];
      const size: string[] = [];
      const xs = Array.from(wall.querySelectorAll<HTMLElement>('.shelf-track'))
        .map(t => t.getBoundingClientRect()).filter(r => r.width > 0).map(r => r.left - ref.left);
      xs.forEach(x => { layers.push(slots); pos.push(`${x + 4}px 100%`); size.push(`2px ${TAIL_H}`); });
      xs.forEach(x => { layers.push(tube); pos.push(`${x}px 100%`); size.push(`10px ${TAIL_H}`); });
      // The wall runs edge to edge, so its strip does too.
      layers.push(dark ? WALL.dark : WALL.light); pos.push('0 100%'); size.push(`100% ${TAIL_H}`);
      box.style.backgroundImage = layers.join(', ');
      box.style.backgroundPosition = pos.join(', ');
      box.style.backgroundSize = size.join(', ');
      box.style.backgroundRepeat = 'no-repeat';
      on = true;
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(paint); };
    schedule();
    box.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      box.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (raf) cancelAnimationFrame(raf);
      box.style.backgroundImage = ''; box.style.backgroundPosition = ''; box.style.backgroundSize = ''; box.style.backgroundRepeat = '';
    };
  }, [wallRef, rowsKey]);
};

// Ledge: floating shelves, a wooden plank under each row of books, with no
// brackets or uprights. Seen a little from above, so the plank's top shows,
// its sides running back and in to the wall. Light oak, or walnut in dark mode.
const LedgeStructure = ({ gridRef, animState }: { gridRef: React.RefObject<HTMLDivElement | null>; animState: string }) => {
  const { rows, gridOffsetTop } = useShelfRows(gridRef, animState);
  if (rows.length === 0) return null;
  const PAD = 24;
  return (
    <div className="ledge-wall" style={{ top: gridOffsetTop - PAD, left: -PAD, right: -PAD }} aria-hidden="true">
      {rows.map((row, i) => {
        const h = row.bottom - row.top;
        const depth = Math.round(Math.max(12, Math.min(40, h * 0.12)));
        const thick = Math.round(Math.max(10, Math.min(26, h * 0.065)));
        const top = row.bottom + PAD - Math.round(depth * 0.58);
        return (
          <div key={`plank-${i}`} className="plank" style={{ top, height: depth + thick, '--depth': `${depth}px`, '--thick': `${thick}px` } as React.CSSProperties}>
            <div className="plank-top" />
            <div className="plank-face" />
          </div>
        );
      })}
    </div>
  );
};

const ShelfStructure = ({ gridRef, animState }: { gridRef: React.RefObject<HTMLDivElement | null>; animState: string }) => {
  const { rows, gridOffsetTop } = useShelfRows(gridRef, animState);
  const wallRef = useRef<HTMLDivElement>(null);
  useOverscrollTail(wallRef, `${rows.length}:${rows[rows.length - 1]?.bottom ?? 0}:${COLOR_MODE}`);

  if (rows.length === 0) return null;

  // The wall sits behind the grid, a little wider than it. Aluminium tracks
  // run up each side (and down the middle on wider screens, making two bays),
  // and a thin steel shelf hangs in front of them under every row of books.
  const PAD = 24;

  return (
    <div
      ref={wallRef}
      className="shelf-wall"
      style={{ top: gridOffsetTop - PAD, left: -PAD, right: -PAD }}
      aria-hidden="true"
    >
      <div className="shelf-track" style={{ left: 10 }} />
      <div className="shelf-track shelf-track-mid" />
      <div className="shelf-track" style={{ right: 10 }} />

      {rows.map((row, i) => (
        // row.bottom is in grid coordinates; +PAD converts to wall coordinates.
        // The shelf's top edge tucks 2px behind the books so they sit on it.
        // A 606 shelf's front lip is about a tenth the height of a book. Above
        // the lip we see a strip of the shelf's top surface; the books stand
        // on its front half, so the back half shows behind them.
        (() => {
          const lip = Math.round(Math.min(34, Math.max(16, (row.bottom - row.top) * 0.08)));
          const seat = Math.round(lip * 0.4), surface = Math.round(lip * 0.8);
          return (
            <div
              key={`shelf-${i}`}
              className="shelf"
              style={{ top: row.bottom + PAD - Math.round(seat * 0.55), height: lip + surface, '--surface': `${surface}px` } as React.CSSProperties}
            />
          );
        })()
      ))}
    </div>
  );
};

// --- DECORATIONS ---
// A decoration stands in a slot like a book, at its true size next to a
// paperback, bottom-aligned on the shelf. It's just there: no hover, no click.
// Its slot is always as tall as a paperback, so a row with only decorations
// in it keeps the standard shelf height.
const DecorOnShelf = ({ def, height, slotHeight, slotStyle }: {
  def: DecorDef; height: number; slotHeight: number; slotStyle: React.CSSProperties;
}) => (
  <div className="decor-slot" aria-hidden="true" style={{ ...slotStyle, height: Math.max(height, slotHeight) }}>
    {height > 0 && (
      <div className="decor-item" style={{ width: height * def.aspect, height }}>
        <div className="decor-contact" style={{ left: `${def.base[0] * 100}%`, right: `${(1 - def.base[1]) * 100}%` }} />
        <img src={def.src} alt="" draggable={false} className={`decor-img ${SHELF_STYLE === 'ledge' || SHELF_STYLE === 'vitsoe' ? 'decor-lean' : ''}`} />
      </div>
    )}
  </div>
);

// Billy's compartments are deep and roomy, so books stand a size smaller in
// them, centered in their slot, with air on every side.
const BILLY_SCALE = 0.78;

// A book's place on the Vitsoe shelf. Every slot is as tall as a paperback at
// the slot's width, so all rows are the same height whatever the covers are.
// The book fits inside it by its own shape (like object-fit: contain) and stands
// on the shelf, centered: a wide cover fills the width and is shorter, a tall
// narrow one fills the height and is narrower. The button is the cover's own
// size, so the hover area and the rect the open animation starts from are the
// cover, not the empty space above it.
// In Billy each unit holds a pair, nudged a little toward each other: the
// pin-hole walls make an evenly centered pair read as too far apart.
const BILLY_NUDGE = 4; // % of the slot's grid cell

const ShelfSlot = ({ book, col, children }: { book: Book; col?: number; children: (coverWidth: string) => React.ReactNode }) => {
  const aspect = useBookAspectRatio(book);
  const fit = Math.min(1, aspect / BOOK_ASPECT);
  return (
    <div className="vitsoe-slot" style={BAY_SHELF ? { aspectRatio: BOOK_ASPECT, width: `${BILLY_SCALE * 100}%`, justifySelf: 'center', position: 'relative', left: col === undefined ? 0 : `${col % 2 ? -BILLY_NUDGE : BILLY_NUDGE}%` } : { aspectRatio: BOOK_ASPECT }}>
      {children(`${(fit * 100).toFixed(3)}%`)}
    </div>
  );
};

// The width of one slot in the books grid, and how many slots fit across.
const useSlotSize = (gridRef: React.RefObject<HTMLDivElement | null>) => {
  const [size, setSize] = useState({ w: 0, cols: 0 });
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const measure = () => {
      const tracks = getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean);
      const w = parseFloat(tracks[0]) || 0;
      setSize(prev => (Math.abs(prev.w - w) < 0.5 && prev.cols === tracks.length ? prev : { w, cols: tracks.length }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(grid);
    return () => ro.disconnect();
  }, [gridRef]);
  return size;
};

type Pose = { x: number; y: number; rot: number; scale: number };
const poseTransform = (p: Pose) =>
  `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) rotate(${p.rot}deg) scale(${p.scale})`;

// Forces the browser to register an element's starting position before we
// change it, so the transition always plays instead of jumping to the end.
const commitStyles = (el: Element | null) => { el?.getBoundingClientRect(); };

const HOVER_LIFT = 0.12;   // lift by 12% of the cover height
const HOVER_SCALE = 1.04;
const LANDING_PX = 4;      // a closing cover lands this far above its place, then settles

// Vitsoe pick-up: the book leans out from the bottom corner on the side it
// tilts (like a finger hooking the top edge), then lifts a moment later.
// Putting it back, it drops, lands a hair low and settles, then straightens.
const PICKUP = {
  on: 'rotate 380ms cubic-bezier(0.3, 0, 0.2, 1), translate 460ms cubic-bezier(0.22, 1, 0.36, 1) 70ms, scale 460ms cubic-bezier(0.22, 1, 0.36, 1) 70ms',
  off: 'translate 340ms cubic-bezier(0.55, 0, 0.35, 1.08), scale 320ms cubic-bezier(0.4, 0, 0.2, 1), rotate 300ms cubic-bezier(0.4, 0, 0.2, 1) 90ms',
};
const pivotFor = (book: Book) => (getTiltAngle(book) > 0 ? 'right bottom' : 'left bottom');

export default function App() {
  const dark = useDarkMode();
  const light = useMemo(() => lightVars(SHELF_STYLE, dark), [dark]);

  const [selectedBook, setSelectedBook] = useState<Book | null>(null);
  const [originRect, setOriginRect] = useState<DOMRect | null>(null);
  const [animState, setAnimState] = useState<'idle' | 'opening' | 'open' | 'closing'>('idle');
  const [restAngle, setRestAngle] = useState(0);
  const [showAdmin, setShowAdmin] = useState(false);
  const [closingFade, setClosingFade] = useState(false);
  // Minimal layout: the cover under the mouse or trackpad grows gently.
  const [grownId, setGrownId] = useState<string | null>(null);
  const [navBook, setNavBook] = useState<Book | null>(null);
  const [navPhase, setNavPhase] = useState<'exit' | 'enter' | null>(null);
  const [navDir, setNavDir] = useState<'next' | 'prev'>('next');
  // The words slide with the cover when you move to the next or previous book.
  const textRef = useRef<HTMLDivElement>(null);
  const [textNav, setTextNav] = useState<'next' | 'prev' | null>(null);
  const [exitReady, setExitReady] = useState(false);
  const [enterReady, setEnterReady] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const vp = useViewport();
  const isMobile = vp.w < 768;
  const targetScale = isMobile ? 1.45 : 1.65;
  const shelfRefs = useRef<Record<string, HTMLElement | null>>({});
  const shadowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const restShadowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const leanRefs = useRef<Record<string, HTMLDivElement | null>>({});
  // The open book's turn (pointer tilt, or the finger dragging it on a phone).
  const book3dRef = useRef<HTMLDivElement | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const tiltRef = useRef<Tilt>(NO_TILT);
  const navDragRef = useRef(0); // how far a swipe had dragged the cover when it let go
  const applyTilt = (t: Tilt, transition: string) => {
    tiltRef.current = t;
    const el = book3dRef.current;
    if (!el) return;
    el.style.transition = withLight(transition);
    el.style.transform = tiltCss(t);
    for (const [k, v] of Object.entries(turnSpot(t.ry, t.rx))) el.style.setProperty(k, v);
  };
  const bookElRef = useRef<HTMLDivElement | null>(null);
  const navElRef = useRef<HTMLDivElement | null>(null);
  const navTargetRef = useRef<Book | null>(null);
  const pendingNavRef = useRef<'prev' | 'next' | null>(null);
  const startPoseRef = useRef<Pose | null>(null);
  const titleTapRef = useRef({ count: 0, timer: null as ReturnType<typeof setTimeout> | null });
  const navExitRectRef = useRef<DOMRect | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const slot = useSlotSize(gridRef);
  const hoverTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  // Accessibility: the book buttons (to return focus on close), the close
  // button (to move focus into the book view), and the page behind the view.
  const bookButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const galleryRef = useRef<HTMLDivElement | null>(null);
  const returnFocusIdRef = useRef<string | null>(null);

  // Where a book sits on the shelf right now. The gallery is never scaled or
  // moved, so this is its true position.
  const getShelfRect = (id: string) =>
    (bookButtonRefs.current[id] ?? shelfRefs.current[id])?.getBoundingClientRect() ?? null;

  // Where the open book sits in the detail view, for a cover of height h.
  const centerFor = (h: number) => isMobile
    ? { x: vp.w * 0.5, y: Math.min((h * targetScale) / 2 + 80, vp.h * 0.38) }
    : { x: vp.w * 0.28, y: vp.h * 0.5 };

  const setHover = (id: string, on: boolean, book?: Book, instant = false) => {
    const el = shelfRefs.current[id];
    const shadow = shadowRefs.current[id];
    const rest = restShadowRefs.current[id];
    const lift = on && !!book;
    const tilt = book ? getTiltAngle(book) : 0;
    if (el) {
      el.style.transition = instant ? 'none' : `${lift ? PICKUP.on : PICKUP.off}, opacity 0.3s ease-out`;
      el.style.zIndex = lift ? '99' : '';
      el.style.translate = lift ? `0 -${HOVER_LIFT * 100}%` : '';
      el.style.rotate = lift ? `${tilt}deg` : '';
      el.style.scale = lift ? `${HOVER_SCALE}` : '';
    }
    // The lifted shadow stays on the wall: it follows only part of the way,
    // so it spreads and fades as the book comes toward you.
    if (shadow) {
      shadow.style.transition = instant ? 'none' : lift
        ? `${PICKUP.on}, opacity 380ms ease-out 60ms`
        : `${PICKUP.off}, opacity 260ms ease-in`;
      shadow.style.zIndex = lift ? '98' : '';
      shadow.style.translate = lift ? `0 -${HOVER_LIFT * 35}%` : '';
      shadow.style.rotate = lift ? `${tilt * 0.6}deg` : '';
      shadow.style.scale = lift ? '1.03' : '';
      shadow.style.opacity = lift ? '1' : '0';
    }
    // A leaning book straightens as it's picked up, and tips back as it's put down.
    const leanEl = leanRefs.current[id];
    if (leanEl) {
      const ease = `${LEAN_EASE}${lift ? '' : ' 60ms'}`;
      leanEl.style.transition = instant ? 'none' : `transform ${ease}, --turn-y ${ease}`;
      leanEl.style.transform = leanCss(!lift);
      leanEl.style.setProperty('--turn-y', lift ? `${PICKED_UP}` : '0');
    }
    // The resting shadow on the shelf and wall goes as the book leaves, and
    // comes back as it lands.
    if (rest) {
      rest.style.transition = instant ? 'none' : lift ? 'opacity 200ms ease-out' : 'opacity 220ms ease-out 200ms';
      rest.style.opacity = instant ? '' : lift ? '0' : '1';
    }
  };

  const handleSelect = (book: Book, e: React.MouseEvent) => {
    if (animState !== 'idle') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    // Start the flight from exactly where the cover is now, including the
    // hover lift and tilt, so it doesn't drop and straighten first.
    const lifted = !!shelfRefs.current[book.id]?.style.translate;
    if (lifted) {
      // Centre of the lifted cover: scale and turn about the bottom corner it
      // pivots on, then lift.
      const h = rect.height;
      const tilt = getTiltAngle(book);
      const rad = (tilt * Math.PI) / 180;
      const ox = tilt > 0 ? rect.right : rect.left;
      const vx = (cx - ox) * HOVER_SCALE, vy = (-h / 2) * HOVER_SCALE;
      startPoseRef.current = {
        x: ox + vx * Math.cos(rad) - vy * Math.sin(rad),
        y: rect.bottom + vx * Math.sin(rad) + vy * Math.cos(rad) - HOVER_LIFT * h,
        rot: tilt,
        scale: HOVER_SCALE,
      };
    } else {
      startPoseRef.current = { x: cx, y: cy, rot: 0, scale: 1 };
    }
    setHover(book.id, false, undefined, true); // the shelf copy is hidden while the book is open
    setOriginRect(rect);
    setSelectedBook(book);
    // Two in five opens rest at a slight angle, either way.
    setRestAngle(Math.random() < 0.4 ? (Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 5) : 0);
    setAnimState('opening');
  };

  const handleClose = useCallback(() => {
    // Ignore while opening, closing or sliding to another book.
    if (!selectedBook || animState !== 'open' || navPhase) return;
    // Make sure the shelf is exactly where it was when the book opened.
    const sc = scrollerRef.current;
    if (sc && pinnedScrollRef.current != null && sc.scrollTop !== pinnedScrollRef.current) sc.scrollTop = pinnedScrollRef.current;
    pinnedScrollRef.current = null;
    pendingNavRef.current = null;
    setHover(selectedBook.id, false, undefined, true);
    // Measure the shelf again, so the cover flies back to where the book is now.
    const rect = getShelfRect(selectedBook.id);
    if (rect) setOriginRect(rect);
    returnFocusIdRef.current = selectedBook.id;
    setAnimState('closing');
  }, [selectedBook, animState, navPhase]);

  const finishClose = useCallback(() => {
    // The cover arrives a few pixels above its place; the shelf copy takes over
    // there and settles down onto the shelf.
    const id = returnFocusIdRef.current;
    if (id) {
      shelfRefs.current[id]?.animate?.(
        [{ translate: `0 -${LANDING_PX}px` }, { translate: '0 1px', offset: 0.6 }, { translate: '0 0' }],
        { duration: 300, easing: 'cubic-bezier(0.3, 0, 0.3, 1)' });
      leanRefs.current[id]?.animate?.([{ transform: leanCss(false), '--turn-y': PICKED_UP }, { transform: leanCss(true), '--turn-y': 0 }],
        { duration: 420, delay: 120, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'backwards' });
      restShadowRefs.current[id]?.animate?.([{ transform: leanCss(false) }, { transform: leanCss(true) }],
        { duration: 420, delay: 120, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'backwards' });
    }
    // Swap the flying cover for the real one on the shelf in the same frame.
    setClosingFade(true);
    setSelectedBook(null);
    setOriginRect(null);
    setAnimState('idle');
    requestAnimationFrame(() => requestAnimationFrame(() => setClosingFade(false)));
  }, []);

  // While a book is open, make the page behind it unreachable (Tab, screen
  // readers). When it closes, put keyboard focus back on that book.
  useEffect(() => {
    const els = [headerRef.current, galleryRef.current];
    if (selectedBook) {
      els.forEach(el => el?.setAttribute('inert', ''));
      return;
    }
    els.forEach(el => el?.removeAttribute('inert'));
    const id = returnFocusIdRef.current;
    returnFocusIdRef.current = null;
    if (id) bookButtonRefs.current[id]?.focus({ preventScroll: true });
  }, [selectedBook]);

  // When the book view finishes opening, move keyboard focus into it.
  useEffect(() => {
    if (animState !== 'open') return;
    const btn = closeButtonRef.current;
    if (btn && !btn.closest('[role="dialog"]')?.contains(document.activeElement)) {
      btn.focus({ preventScroll: true });
    }
  }, [animState]);

  const navigateBooks = useCallback((direction: 'prev' | 'next') => {
    if (animState !== 'open' || !selectedBook) return;
    // A press during a slide is remembered and runs as soon as it finishes.
    if (navPhase) { pendingNavRef.current = direction; return; }
    const idx = BOOKS.findIndex(b => b.id === selectedBook.id);
    let nextBook: Book | null = null;
    if (direction === 'next' && idx < BOOKS.length - 1) nextBook = BOOKS[idx + 1];
    else if (direction === 'prev' && idx > 0) nextBook = BOOKS[idx - 1];
    if (!nextBook) return;

    navTargetRef.current = nextBook;
    navExitRectRef.current = getShelfRect(selectedBook.id) ?? originRect;
    const nextRect = getShelfRect(nextBook.id);
    if (nextRect) setOriginRect(nextRect);
    setNavBook(selectedBook);
    setNavDir(direction);
    setExitReady(false);
    setNavPhase('exit');
  }, [animState, selectedBook, navPhase, originRect]);

  // Opening: render the cover at its start, make sure the browser has drawn
  // that, then move it to the centre.
  useEffect(() => {
    if (animState !== 'opening') return;
    setTextNav(null);
    commitStyles(bookElRef.current);
    // The flight is drawn by flyOpen, so the open style jumps straight to the
    // end and only the animation moves it.
    flightRef.current = true;
    const frame = requestAnimationFrame(() => setAnimState('open'));
    return () => cancelAnimationFrame(frame);
  }, [animState]);

  // Closing: finish when the cover actually lands (see onTransitionEnd), with
  // a safety net in case the transition event never fires.
  useEffect(() => {
    if (animState !== 'closing') return;
    const t = setTimeout(finishClose, MOTION.closeMs + 200);
    return () => clearTimeout(t);
  }, [animState, finishClose]);

  // Prev/next: the old cover slides out while the new one slides in.
  useEffect(() => {
    if (navPhase === 'exit') {
      if (!exitReady) {
        // Wait for the sliding copy's cover to be decoded before it moves, so
        // it never shows as a blank card. The old cover stays underneath till then.
        let cancelled = false, f = 0;
        coverReady(navElRef.current).then(() => {
          if (cancelled) return;
          commitStyles(navElRef.current);
          f = requestAnimationFrame(() => setExitReady(true));
        });
        return () => { cancelled = true; cancelAnimationFrame(f); };
      }
      const t = setTimeout(() => {
        setSelectedBook(navTargetRef.current!);
        // Only the new book's words take the slide-in (changing the old
        // one's would replay it on the words leaving).
        setTextNav(navDir);
        setEnterReady(false);
        setNavPhase('enter');
      }, 90);
      return () => clearTimeout(t);
    }
    if (navPhase === 'enter') {
      if (!enterReady) {
        let cancelled = false, f = 0;
        coverReady(bookElRef.current).then(() => {
          if (cancelled) return;
          commitStyles(bookElRef.current);
          f = requestAnimationFrame(() => setEnterReady(true));
        });
        return () => { cancelled = true; cancelAnimationFrame(f); };
      }
      const t = setTimeout(() => {
        setNavPhase(null);
        setExitReady(false);
        setEnterReady(false);
      }, MOTION.navMs + 30);
      return () => clearTimeout(t);
    }
  }, [navPhase, exitReady, enterReady, navDir]);

  useEffect(() => {
    if (!navBook) return;
    const t = setTimeout(() => setNavBook(null), MOTION.navMs + 120);
    return () => clearTimeout(t);
  }, [navBook]);

  // Run a prev/next press that came in during the last slide.
  const navigateBooksRef = useRef(navigateBooks);
  navigateBooksRef.current = navigateBooks;
  useEffect(() => {
    if (navPhase || !pendingNavRef.current) return;
    const dir = pendingNavRef.current;
    pendingNavRef.current = null;
    navigateBooksRef.current(dir);
  }, [navPhase]);

  // Window resized or phone rotated with a book open: re-measure so the
  // cover, arrows and text move to the right places.
  useEffect(() => {
    if (animState !== 'open' || navPhase || !selectedBook) return;
    const rect = getShelfRect(selectedBook.id);
    if (rect) setOriginRect(rect);
  }, [vp.w, vp.h]);

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (EDITOR_AVAILABLE && (e.metaKey || e.ctrlKey) && e.shiftKey && (e.code === 'KeyU' || e.key === 'U' || e.key === 'u')) {
        e.preventDefault();
        setShowAdmin(v => !v);
        return;
      }
      // Leave keys alone while the admin tool is open or you're typing.
      if (showAdmin) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (e.key === 'Escape') handleClose();
      if (e.key === 'ArrowRight') navigateBooks('next');
      if (e.key === 'ArrowLeft') navigateBooks('prev');
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [handleClose, navigateBooks, showAdmin]);

  // Swipe gestures on the flying book
  const handleCloseRef = useRef(handleClose);
  handleCloseRef.current = handleClose;

  // While a book is open the shelf behind stays put. iOS can still scroll it
  // with a swipe (overflow: hidden doesn't stop touch scrolling there), so any
  // drift is undone at once; it's free to scroll again once the book flies back.
  const pinnedScrollRef = useRef<number | null>(null);
  useEffect(() => {
    const sc = scrollerRef.current;
    if (!sc || !selectedBook || animState === 'closing') return;
    if (pinnedScrollRef.current == null) pinnedScrollRef.current = sc.scrollTop;
    const pin = () => {
      if (pinnedScrollRef.current != null && sc.scrollTop !== pinnedScrollRef.current) sc.scrollTop = pinnedScrollRef.current;
    };
    sc.addEventListener('scroll', pin, { passive: true });
    return () => sc.removeEventListener('scroll', pin);
  }, [selectedBook, animState]);
  useEffect(() => { if (!selectedBook) pinnedScrollRef.current = null; }, [selectedBook]);

  // Turning the book by hand: drag it any way and it turns in 3D, sideways
  // round its spine and up or down to tip it (up to 70 degrees, never
  // upside down), showing its spine, back and page edges; let go and it springs
  // back to rest, or a quick sideways flick sends it round once. Shared by
  // touch and mouse.
  const draggingBookRef = useRef(false);
  const turnBook = (dx: number, dy: number) =>
    applyTilt({ dx: 0, ry: dx * 0.55, rx: Math.max(-70, Math.min(70, -dy * 0.45)) }, 'none');
  const releaseBook = (dx: number, v: number) => {
    draggingBookRef.current = false;
    // Once you've turned it, it settles square, not back at its resting tilt.
    setRestAngle(0);
    if (v > 0.7 && Math.abs(dx) > 30 && Math.abs(tiltRef.current.rx) < 25) {
      // A flick: carry on round to a full turn, then quietly reset.
      const full = dx > 0 ? 360 : -360;
      applyTilt({ dx: 0, ry: full, rx: 0 }, 'transform 700ms cubic-bezier(0.2, 0.7, 0.3, 1)');
      window.setTimeout(() => { if (Math.abs(tiltRef.current.ry) === 360) applyTilt(NO_TILT, 'none'); }, 720);
    } else {
      applyTilt(NO_TILT, 'transform 520ms cubic-bezier(0.34, 1.4, 0.64, 1)');
    }
  };

  // Phone: swiping the book turns it, and swiping down on it closes. Swiping
  // anywhere else on the page moves to the next or previous book, with the
  // cover following your finger; the text still scrolls up and down.
  useEffect(() => {
    const el = bookElRef.current;
    if (!el || animState !== 'open' || navPhase || !selectedBook) return;
    const idx = BOOKS.findIndex(b => b.id === selectedBook.id);
    let sx = 0, sy = 0, st = 0, dx = 0, dy = 0;
    let lock: 'x' | 'y' | null = null;
    let onBook = false, active = false;
    const onStart = (e: TouchEvent) => {
      const t = e.target as Node | null;
      // Leave buttons, links and the header to themselves.
      if (t instanceof Element && t.closest('button, a, header, input, textarea, select')) { active = false; return; }
      active = true;
      onBook = !!t && el.contains(t);
      sx = e.touches[0].clientX; sy = e.touches[0].clientY; st = performance.now();
      dx = dy = 0; lock = null;
      if (onBook) draggingBookRef.current = true;
    };
    const onMove = (e: TouchEvent) => {
      if (!active) return;
      dx = e.touches[0].clientX - sx; dy = e.touches[0].clientY - sy;
      if (!lock && Math.hypot(dx, dy) > 8) lock = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      // The book's gestures are ours; elsewhere only a sideways swipe is.
      if (e.cancelable && (onBook || lock === 'x')) e.preventDefault();
      if (onBook) { if (lock) turnBook(dx, dy); return; }
      if (lock !== 'x') return;
      // At the first or last book it only gives a little.
      const end = (dx > 0 && idx === 0) || (dx < 0 && idx === BOOKS.length - 1);
      const d = end ? dx * 0.25 : dx;
      applyTilt({ dx: d / targetScale, ry: Math.max(-10, Math.min(10, d * 0.035)), rx: 0 }, 'none');
      if (textRef.current) { textRef.current.style.transition = 'none'; textRef.current.style.transform = `translateX(${d}px)`; textRef.current.style.opacity = String(Math.max(0.2, 1 - Math.abs(d) / 400)); }
    };
    const onEnd = () => {
      if (!active) return;
      active = false;
      const v = Math.abs(dx) / Math.max(1, performance.now() - st);
      if (onBook) {
        // A quick flick straight down still closes it; anything else was a turn.
        const vy = dy / Math.max(1, performance.now() - st);
        if (lock === 'y' && dy > 80 && vy > 0.6 && Math.abs(dx) < 50) { draggingBookRef.current = false; handleCloseRef.current(); }
        else if (lock) releaseBook(dx, v);
        else draggingBookRef.current = false;
      } else if (lock === 'x') {
        const end = (dx > 0 && idx === 0) || (dx < 0 && idx === BOOKS.length - 1);
        if (!end && (Math.abs(dx) > 60 || (v > 0.45 && Math.abs(dx) > 20))) {
          navDragRef.current = dx;
          navigateBooksRef.current(dx > 0 ? 'prev' : 'next');
        } else {
          applyTilt(NO_TILT, 'transform 420ms cubic-bezier(0.34, 1.4, 0.64, 1)');
          const tx = textRef.current;
          if (tx) { tx.style.transition = 'transform 420ms cubic-bezier(0.34, 1.4, 0.64, 1), opacity 300ms ease-out'; tx.style.transform = ''; tx.style.opacity = ''; }
        }
      }
      lock = null;
    };
    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchend', onEnd, { passive: true });
    document.addEventListener('touchcancel', onEnd, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', onEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animState, navPhase, selectedBook, targetScale]);

  // Mouse or trackpad: press and drag the book to turn it.
  useEffect(() => {
    const el = bookElRef.current;
    if (!el || animState !== 'open' || navPhase) return;
    let sx = 0, sy = 0, st = 0, dx = 0, dy = 0, id = -1;
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || e.button !== 0) return;
      id = e.pointerId; sx = e.clientX; sy = e.clientY; st = performance.now(); dx = dy = 0;
      draggingBookRef.current = true;
      el.setPointerCapture(id);
      e.preventDefault();
    };
    const onMove = (e: PointerEvent) => { if (e.pointerId === id) { dx = e.clientX - sx; dy = e.clientY - sy; turnBook(dx, dy); } };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = -1;
      releaseBook(dx, Math.abs(dx) / Math.max(1, performance.now() - st));
    };
    // Nothing on the page gets selected while the book is being turned.
    const noSelect = (e: Event) => { if (id !== -1) e.preventDefault(); };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    document.addEventListener('selectstart', noSelect);
    return () => {
      document.removeEventListener('selectstart', noSelect);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animState, navPhase]);

  // Mouse or trackpad: the open book turns gently toward the pointer, showing
  // a sliver of its spine or page edges.
  useEffect(() => {
    if (animState !== 'open' || navPhase) return;
    const ease = 'transform 700ms cubic-bezier(0.22, 1, 0.36, 1)';
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || draggingBookRef.current) return;
      const r = bookElRef.current?.getBoundingClientRect();
      if (!r) return;
      // -1..1 from the book's centre to the window's edge on that side.
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const ox = e.clientX - cx, oy = e.clientY - cy;
      const nx = Math.max(-1, Math.min(1, ox / Math.max(1, ox > 0 ? vp.w - cx : cx)));
      const ny = Math.max(-1, Math.min(1, oy / Math.max(1, oy > 0 ? vp.h - cy : cy)));
      applyTilt({ dx: 0, ry: nx * 8, rx: -ny * 4 }, ease);
    };
    const onLeave = (e: PointerEvent) => { if (!e.relatedTarget && !draggingBookRef.current) applyTilt(NO_TILT, ease); };
    window.addEventListener('pointermove', onMove);
    document.addEventListener('pointerout', onLeave);
    return () => {
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerout', onLeave);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animState, navPhase, vp.w, vp.h]);

  // Flying open: the cover travels on a curve while it turns, both on one
  // timeline. From far away the curve swings out below the straight line, so
  // the book comes up into place; from close by it dips down first, then
  // rises. Easing is slow off the shelf and long into place.
  const flightRef = useRef(false);
  const flyOpen = (kind: 'spin' | 'rock' | 'drop' | 'turn') => {
    const fly = bookElRef.current, inner = book3dRef.current;
    if (!fly?.animate || !inner?.animate || !originRect) { flightRef.current = false; return; }
    const from: Pose = startPoseRef.current ?? { x: originRect.left + originRect.width / 2, y: originRect.top + originRect.height / 2, rot: 0, scale: 1 };
    const to: Pose = { ...centerFor(originRect.height), rot: 0, scale: targetScale };
    const ddx = to.x - from.x, ddy = to.y - from.y, d = Math.hypot(ddx, ddy) || 1;
    // Bend sideways from the straight line, on the side below it.
    let nx = -ddy / d, ny = ddx / d;
    if (ny < 0) { nx = -nx; ny = -ny; }
    const bend = d * 0.22;
    const dip = Math.max(0, Math.min(vp.h * 0.22, 180 - d * 0.45)); // close by: dip down first
    const cx = (from.x + to.x) / 2 + nx * bend, cy = (from.y + to.y) / 2 + ny * bend + dip;
    const dir = ddx >= 0 ? 1 : -1;
    const ms = kind === 'spin' ? 1050 : kind === 'turn' ? 760 : kind === 'drop' ? 1000 : 880;
    const easing = 'cubic-bezier(0.45, 0, 0.15, 1)';
    const N = 32;
    const path: Keyframe[] = [], turn: Keyframe[] = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N, u = 1 - t;
      const x = u * u * from.x + 2 * u * t * cx + t * t * to.x;
      const y = u * u * from.y + 2 * u * t * cy + t * t * to.y;
      path.push({ transform: poseTransform({ x, y, rot: from.rot * u, scale: from.scale + (to.scale - from.scale) * t }) });
      const arc = Math.sin(Math.PI * t);
      let ry = 0, rx = -7 * arc, sc = 1;
      if (kind === 'spin') { ry = dir * 360 * t; rx = -12 * arc; } // turns the way the book flies
      else if (kind === 'turn') ry = dir * 34 * arc;
      else if (kind === 'rock') ry = t < 0.82 ? dir * 42 * Math.sin(Math.PI * t / 0.82) : -dir * 5 * Math.sin(Math.PI * (t - 0.82) / 0.18);
      else { ry = dir * 14 * arc; rx = -10 * arc; sc = t < 0.8 ? 1 + 0.12 * Math.sin(Math.PI * t / 0.8) : 1 - 0.025 * Math.sin(Math.PI * (t - 0.8) / 0.2); }
      turn.push({ transform: `rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) scale(${sc.toFixed(4)})`, ...turnSpot(ry, rx) });
    }
    const a = fly.animate(path, { duration: ms, easing });
    // The shadow starts as the shelf's own (small, tight and faint) and grows
    // into the open book's as it flies, landing with it.
    const fsh = fly.querySelector<HTMLElement>('.open-book-shadow');
    if (fsh) (fsh as HTMLElement & { flight?: Animation }).flight = a;
    // The drop runs on its own clock rather than the flight's easing, which
    // would smooth it into a gentle swell: it rises toward you as it arrives,
    // then falls fast onto the surface and bounces once.
    if (kind === 'drop') inner.animate([
      { transform: 'rotateX(0deg) rotateY(0deg) scale(1)', ...turnSpot(0, 0), easing: 'cubic-bezier(0.3, 0, 0.4, 1)' },
      { transform: `rotateX(-9deg) rotateY(${dir * 6}deg) scale(1.24)`, ...turnSpot(dir * 6, -9), offset: 0.55, easing: 'cubic-bezier(0.6, 0, 1, 0.5)' },
      { transform: `rotateX(2deg) rotateY(${-dir}deg) scale(0.965)`, ...turnSpot(-dir, 2), offset: 0.74, easing: 'ease-out' },
      { transform: 'rotateX(-1deg) rotateY(0deg) scale(1.02)', ...turnSpot(0, -1), offset: 0.87, easing: 'ease-in-out' },
      { transform: 'rotateX(0deg) rotateY(0deg) scale(1)', ...turnSpot(0, 0) },
    ], { duration: ms });
    else inner.animate(turn, { duration: ms, easing });
    a.onfinish = a.oncancel = () => { flightRef.current = false; };
  };

  // Closing, the book turns a little on the way back, so you catch its spine
  // for a moment.
  const prevAnimRef = useRef(animState);
  const lastOpenRef = useRef<'spin' | 'rock' | 'drop' | 'turn' | ''>('');
  // A layout effect, so the flight starts before the open position is ever painted.
  useLayoutEffect(() => {
    const prev = prevAnimRef.current;
    prevAnimRef.current = animState;
    const el = book3dRef.current;
    if (!el?.animate) return;
    if (animState === 'open' && prev === 'opening') {
      // A few ways to arrive, picked at random (never a spin twice running):
      // a turn, a rock that overshoots and settles, a lift that rises past its
      // size and settles, or now and then a full spin. The book turns WHILE it
      // flies, along a curved path, so it spirals up into place: one timeline
      // drives both, and they finish together.
      const r = Math.random();
      const kind = r < 0.15 && lastOpenRef.current !== 'spin' ? 'spin' : r < 0.45 ? 'rock' : r < 0.7 ? 'drop' : 'turn';
      lastOpenRef.current = kind;
      flyOpen(kind);
    } else if (animState === 'closing') {
      applyTilt(NO_TILT, 'none');
      el.animate([{ transform: tiltCss(NO_TILT), ...turnSpot(0, 0) }, { transform: 'rotateY(7deg)', ...turnSpot(7, 0), offset: 0.5 }, { transform: tiltCss(NO_TILT), ...turnSpot(0, 0) }],
        { duration: MOTION.closeMs, easing: 'ease-in-out' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animState]);

  // Paging: the copy that slides out keeps the book's turn; the drag offset
  // moves to its position instead, in the same frame.
  useLayoutEffect(() => {
    if (navPhase === 'exit') applyTilt({ ...tiltRef.current, dx: 0 }, 'none');
    if (navPhase === 'enter') { tiltRef.current = NO_TILT; navDragRef.current = 0; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navPhase]);

  useEffect(() => {
    return () => {
      Object.values(hoverTimers.current).forEach(clearTimeout);
      hoverTimers.current = {};
    };
  }, []);

  const getFlyingBookStyle = (): React.CSSProperties => {
    if (!originRect || !selectedBook) return {};
    const shelf: Pose = {
      x: originRect.left + originRect.width / 2,
      y: originRect.top + originRect.height / 2,
      rot: 0,
      scale: 1,
    };
    let pose: Pose;
    if (animState === 'open') pose = { ...centerFor(originRect.height), rot: 0, scale: targetScale };
    else if (animState === 'opening') pose = startPoseRef.current ?? shelf;
    else pose = { ...shelf, y: shelf.y - LANDING_PX };
    return { width: originRect.width, height: originRect.height, transform: poseTransform(pose) };
  };

  const getExitInitStyle = (): React.CSSProperties => {
    const r = navExitRectRef.current;
    if (!r) return {};
    const c = centerFor(r.height);
    return { width: r.width, height: r.height, transform: poseTransform({ x: c.x + navDragRef.current, y: c.y, rot: 0, scale: targetScale }) };
  };

  const getExitStyle = (): React.CSSProperties => {
    const r = navExitRectRef.current;
    if (!navBook || !r) return {};
    const c = centerFor(r.height);
    const dist = vp.w * 0.9;
    return {
      width: r.width,
      height: r.height,
      transform: poseTransform({ x: c.x + (navDir === 'next' ? -dist : dist), y: c.y, rot: 0, scale: targetScale * 0.9 }),
    };
  };

  const getEnterInitStyle = (): React.CSSProperties => {
    if (!originRect) return {};
    const c = centerFor(originRect.height);
    const dist = vp.w * 0.9;
    return {
      width: originRect.width,
      height: originRect.height,
      transform: poseTransform({ x: c.x + (navDir === 'next' ? dist : -dist), y: c.y, rot: 0, scale: targetScale }),
      transition: 'none',
    };
  };

  const getNavArrowStyle = (dir: 'prev' | 'next'): React.CSSProperties => {
    if (!originRect) return {};
    const c = centerFor(originRect.height);
    const bookHalfW = (originRect.width * targetScale) / 2;
    const gap = 16;
    const btnW = 44;
    return {
      position: 'fixed',
      left: dir === 'prev' ? c.x - bookHalfW - gap - btnW : c.x + bookHalfW + gap,
      top: c.y,
      transform: 'translateY(-50%)',
      zIndex: 60,
      transition: `left ${MOTION.navMs}ms ${MOTION.move}, top ${MOTION.navMs}ms ${MOTION.move}`,
    };
  };

  const textMarginTop = isMobile && originRect && selectedBook && animState === 'open'
    ? (() => {
        const halfH = (originRect.height * targetScale) / 2;
        const bottom = centerFor(originRect.height).y + halfH;
        const panelTop = vp.h * 0.48;
        return Math.max(48, Math.round(bottom - panelTop + 24));
      })()
    : (isMobile ? 48 : 0);

  const flyerTransition = navPhase === 'enter'
    ? `transform ${MOTION.navMs}ms ${MOTION.move}, opacity 0.08s ease-out`
    : animState === 'open' && flightRef.current ? 'opacity 0.08s ease-out'
    : `transform ${animState === 'closing' ? MOTION.closeMs : MOTION.openMs}ms ${MOTION.move}, opacity 0.08s ease-out`;

  // Where each decoration goes. One wider than a slot takes two,
  // kept within one bay of the shelf so it never straddles the middle track.
  // Decorations only stand on the Vitsoe shelf.
  const decorEls: Record<string, React.ReactNode> = {};
  const colOf: Record<string, number> = {};
  if (USE_VITSOE_SHELF) {
    const cols = slot.cols || 1;
    let col = 0;
    for (const item of SHELF_ITEMS) {
      const def = isDecor(item) ? decorDefOf(item) : undefined;
      if (isDecor(item) && !def) continue;
      const bookW = slot.w * (BAY_SHELF ? BILLY_SCALE : 1);
      const height = def ? (bookW / BOOK_ASPECT) * def.height : 0;
      const span = def && slot.w > 0 && height * def.aspect > slot.w && cols >= 2 ? 2 : 1;
      const style: React.CSSProperties = {};
      if (span === 2) {
        if (col + 2 > cols) col = 0;
        if (cols === 4 && col === 1) { col = 2; style.gridColumn = '3 / span 2'; }
        else style.gridColumn = 'span 2';
      }
      colOf[item.id] = col;
      if (def && span === 1 && BAY_SHELF) { style.position = 'relative'; style.left = `${col % 2 ? -BILLY_NUDGE : BILLY_NUDGE}%`; }
      if (def) decorEls[item.id] = <DecorOnShelf key={item.id} def={def} height={height} slotHeight={bookW / BOOK_ASPECT} slotStyle={style} />;
      col = (col + span) % cols;
    }
  } else BOOKS.forEach((b, i) => { colOf[b.id] = i % (slot.cols || 1); });

  // Where the lamp catches a book on the shelf, and the open one: as it flies
  // up or back it goes from one to the other.
  const spotOf = (book: Book) => shelfSpot(book.title, colOf[book.id] ?? 0, slot.cols) as React.CSSProperties;
  const openSpot = (selectedBook && (animState === 'opening' || animState === 'closing')
    ? shelfSpot(selectedBook.title, colOf[selectedBook.id] ?? 0, slot.cols, LEANING ? PICKED_UP : 0)
    : heldSpot(animState === 'open' && navPhase !== 'exit' ? restAngle : 0)) as React.CSSProperties;

  return (
    <div
      ref={scrollerRef}
      className={`${dark ? 'dark ' : ''}${SHELF_STYLE === 'athenaeum' ? 'in-athenaeum ' : ''}h-screen w-screen bg-[#FDFDFD] dark:bg-[#121212] text-gray-900 dark:text-neutral-100 overflow-x-hidden ${selectedBook ? 'overflow-y-hidden' : 'overflow-y-auto'} font-sans relative selection:bg-gray-900 dark:selection:bg-neutral-100 selection:text-white dark:selection:text-neutral-900 flex flex-col`}
      style={{ scrollbarGutter: 'stable', ...light } as React.CSSProperties}
    >

      <style>{`
        .font-serif { font-family: 'DM Serif Text', serif; }
        .font-sans { font-family: 'Google Sans Flex Variable', sans-serif; }

        ${LIGHT_PROPERTIES}

        @media (max-width: 768px) {
          :root {
            --cw: 160px;
            --ch: 240px;
          }
        }


        /* ── Billy ─────────────────────────────────────────────────────── */
        .billy {
          position: absolute; pointer-events: none; z-index: 0;
          --front: #f8f7f3; --edge: #d9d6cf; --top-back: #e9e6df; --top-front: #f5f3ee; --back: #e7e4dd; --wall-in: #d8d4cb; --hole: rgba(60,55,45,0.45);
          background: var(--front);
          box-shadow: 0 0 0 1px rgba(0,0,0,0.07), 0 30px 40px -28px rgba(0,0,0,0.35), 0 2px 6px rgba(0,0,0,0.05);
          border-radius: 1px;
        }
        .billy-row { position: absolute; left: var(--side); right: var(--side); display: flex; gap: calc(var(--side) * 2); --side: 12px; }
        @media (max-width: 767px) { .billy { left: 8px !important; right: 8px !important; } .billy-row { --side: 9px; } .billy-bay-b { display: none; } }
        .billy-bay {
          flex: 1; position: relative;
          background:
            /* the shelf above casts a shadow down the back panel */
            linear-gradient(to bottom, rgba(0,0,0,0.20), rgba(0,0,0,0.07) 18px, rgba(0,0,0,0.02) 60px, rgba(0,0,0,0) 50%),
            linear-gradient(to top, rgba(0,0,0,0.05), rgba(0,0,0,0) 30px),
            var(--back);
          box-shadow: inset 0 1px 2px rgba(0,0,0,0.08);
        }
        /* The inner side walls, foreshortened to a sliver, with their pin holes */
        .billy-bay::before, .billy-bay::after {
          content: ''; position: absolute; top: 0; bottom: 0; width: 7px;
          background:
            radial-gradient(circle at 50% 50%, var(--hole) 0 1.3px, transparent 1.9px) 0 6px / 7px var(--hole-step) repeat-y,
            var(--wall-in);
        }
        .billy-bay::before { left: 0; box-shadow: 2px 0 4px rgba(0,0,0,0.06); background-color: var(--wall-in); }
        .billy-bay::after { right: 0; box-shadow: -2px 0 4px rgba(0,0,0,0.04); }
        .billy-shelf {
          position: absolute; left: 0; right: 0; height: calc(var(--surface) + var(--board)); z-index: 1;
          /* top surface (shaded toward the back panel), then the front edge */
          background: linear-gradient(to bottom, rgba(0,0,0,0.10) 0, var(--top-back) 1px, var(--top-front) var(--surface), #fdfcfa var(--surface), var(--front) calc(var(--surface) + 2px), var(--front) calc(100% - 2px), var(--edge) 100%);
          box-shadow: 0 1px 0 rgba(0,0,0,0.08), 0 8px 12px -6px rgba(0,0,0,0.22);
        }
        .billy-shelf:not(.billy-base) { left: 12px; right: 12px; }
        .billy-mid { display: none; }
        @media (max-width: 767px) { .billy-shelf:not(.billy-base) { left: 9px; right: 9px; } }
        /* Wide screens: two units, so the shelves stop at their own sides */
        @media (min-width: 768px) {
          .billy-mid { display: block; position: absolute; top: 0; left: calc(50% - 12px); width: 24px; z-index: 2; background: var(--front); }
          .billy::after { content: ''; position: absolute; top: 0; bottom: 0; left: 50%; width: 1px; background: rgba(0,0,0,0.10); z-index: 2; }
        }
        .billy-plinth {
          position: absolute; left: 10px; right: 10px;
          background: linear-gradient(to bottom, rgba(0,0,0,0.16), rgba(0,0,0,0.04) 8px, rgba(0,0,0,0) 40%), var(--front);
        }
        .billy-plinth::before, .billy-plinth::after { content: ''; position: absolute; top: 0; bottom: 0; width: 10px; background: var(--front); }
        .billy-plinth::before { left: -10px; } .billy-plinth::after { right: -10px; }
        @media (min-width: 768px) { .billy-plinth { background-image: linear-gradient(to right, transparent calc(50% - 10px), var(--front) calc(50% - 10px), var(--front) calc(50% + 10px), transparent calc(50% + 10px)), linear-gradient(to bottom, rgba(0,0,0,0.16), rgba(0,0,0,0.04) 8px, rgba(0,0,0,0) 40%); } }
        /* Dark mode: Billy in black-brown */
        .dark .billy { --front: #3a332e; --edge: #241f1b; --top-back: #2a2521; --top-front: #362f2a; --back: #1e1b18; --wall-in: #2b2622; --hole: rgba(0,0,0,0.75);
          box-shadow: 0 0 0 1px rgba(255,255,255,0.04), 0 30px 40px -28px rgba(0,0,0,0.8); }
        .dark .billy-shelf { background: linear-gradient(to bottom, rgba(0,0,0,0.4) 0, var(--top-back) 1px, var(--top-front) var(--surface), #4a423b var(--surface), var(--front) calc(var(--surface) + 2px), var(--front) calc(100% - 2px), var(--edge) 100%); }

        /* ── Athenaeum: Georgian library bookcase in dark walnut ─────────────────── */
        .lib {
          position: absolute; pointer-events: none; z-index: 0;
          --wood: #4a2c1a; --wood-hi: #6b4129; --wood-lo: #2e1a0f; --back: #2a170d; --gold: #c9a45c; --leather: #0f3d26;
          --grain-h: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='600' height='300'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.006 0.18' numOctaves='3' seed='4'/%3E%3CfeColorMatrix values='0 0 0 0 0.08 0 0 0 0 0.04 0 0 0 0 0.02 0 0 0 1.6 -0.55'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)'/%3E%3C/svg%3E"); --grain-v: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='600'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.18 0.006' numOctaves='3' seed='9'/%3E%3CfeColorMatrix values='0 0 0 0 0.08 0 0 0 0 0.04 0 0 0 0 0.02 0 0 0 1.6 -0.55'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)'/%3E%3C/svg%3E");
          --side: 22px;
          background: var(--grain-v), linear-gradient(to right, var(--wood-lo), var(--wood) 6px, var(--wood-hi) 50%, var(--wood) calc(100% - 6px), var(--wood-lo));
          box-shadow: 0 40px 50px -30px rgba(0,0,0,0.55), 0 2px 8px rgba(0,0,0,0.25);
        }
        /* Fluted pilasters down each side */
        .lib::before, .lib::after {
          content: ''; position: absolute; top: var(--board); bottom: 0; width: calc(var(--side) - 8px); z-index: 2;
          background: repeating-linear-gradient(to right, rgba(0,0,0,0.38) 0 1px, rgba(255,220,180,0.10) 1px 2px, transparent 2px 4px, rgba(0,0,0,0.22) 4px 5px);
          border-left: 1px solid rgba(255,220,180,0.12); border-right: 1px solid rgba(0,0,0,0.4);
        }
        .lib::before { left: 4px; } .lib::after { right: 4px; }
        .lib-cornice {
          position: absolute; left: -12px; right: -12px; top: calc(var(--cornice) * -1); height: var(--cornice); z-index: 3;
          background:
            /* crown: a projecting cap, a cove, a dentil course, then a bead */
            linear-gradient(to bottom, var(--wood-hi) 0, var(--wood) 14%, var(--wood-lo) 18%, transparent 18%),
            linear-gradient(to bottom, transparent 18%, #1f110a 18%, var(--wood-hi) 46%, transparent 46%),
            linear-gradient(to bottom, transparent 46%, rgba(0,0,0,0.35) 46%, transparent 48%, transparent 70%, rgba(0,0,0,0.5) 70%, transparent 72%),
            repeating-linear-gradient(to right, #1a0e07 0 2px, var(--wood-hi) 2px 4px, var(--wood) 4px 11px, #3a2214 11px 12px, #1a0e07 12px 17px) 0 50% / 100% 24% no-repeat,
            linear-gradient(to bottom, transparent 74%, var(--gold) 74%, #8a6a30 78%, transparent 78%),
            linear-gradient(to bottom, transparent 78%, var(--wood-hi) 80%, var(--wood-lo) 100%),
            var(--grain-h);
          background-color: var(--wood);
          box-shadow: 0 6px 10px -4px rgba(0,0,0,0.5);
          border-radius: 2px 2px 0 0;
        }
        .lib-row { position: absolute; left: var(--side); right: var(--side); display: flex; gap: calc(var(--side) * 2 + 4px); }
        @media (max-width: 767px) { .lib { left: 6px !important; right: 6px !important; --side: 16px; } .lib-bay-b { display: none; } .lib-cornice { left: -6px; right: -6px; } }
        .lib-bay {
          flex: 1; position: relative;
          background:
            linear-gradient(to bottom, rgba(0,0,0,0.55), rgba(0,0,0,0.25) 22px, rgba(0,0,0,0.08) 70px, rgba(0,0,0,0) 55%),
            linear-gradient(to top, rgba(0,0,0,0.25), rgba(0,0,0,0) 30px),
            /* tongue-and-groove boards on the back */
            repeating-linear-gradient(to right, transparent 0 78px, rgba(0,0,0,0.5) 78px 79px, rgba(255,210,170,0.06) 79px 80px),
            linear-gradient(rgba(42,23,13,0.62), rgba(42,23,13,0.62)),
            var(--grain-v),
            linear-gradient(to right, rgba(0,0,0,0.35), rgba(0,0,0,0) 14px, rgba(0,0,0,0) calc(100% - 14px), rgba(0,0,0,0.35)),
            var(--back);
          box-shadow: inset 0 1px 3px rgba(0,0,0,0.5);
        }
        .lib-shelf {
          position: absolute; left: var(--side); right: var(--side); height: calc(var(--surface) + var(--board)); z-index: 1;
          background:
            linear-gradient(to bottom, rgba(0,0,0,0.5) 0, transparent 2px, transparent var(--surface), rgba(255,215,170,0.22) var(--surface), transparent calc(var(--surface) + 2px), transparent calc(var(--surface) + 40%), rgba(255,215,170,0.12) calc(var(--surface) + 45%), rgba(0,0,0,0.35) calc(var(--surface) + 52%), transparent calc(var(--surface) + 58%), transparent calc(100% - 2px), rgba(0,0,0,0.5) 100%),
            var(--grain-h),
            linear-gradient(to bottom, #24140b 0, #3a2214 var(--surface), var(--wood-hi) var(--surface), var(--wood) 100%);
          box-shadow: 0 10px 14px -8px rgba(0,0,0,0.6);
        }
        /* The top board's edge, so the top row gets its leather too */
        .lib-top { position: absolute; top: 0; left: var(--side); right: var(--side); z-index: 1; }
        /* Leather dust edging: a scalloped strip tooled with a gold line */
        .lib-fringe {
          position: absolute; left: 0; right: 0; top: 100%; height: 10px;
          background: linear-gradient(to bottom, transparent 2px, var(--gold) 2px, var(--gold) 3px, transparent 3px), linear-gradient(to bottom, rgba(255,255,255,0.10), rgba(255,255,255,0) 60%), var(--leather);
          -webkit-mask: radial-gradient(circle at 7px 2px, #000 6.5px, transparent 7px) 0 0 / 14px 100% repeat-x, linear-gradient(#000, #000) 0 0 / 100% 3px no-repeat;
                  mask: radial-gradient(circle at 7px 2px, #000 6.5px, transparent 7px) 0 0 / 14px 100% repeat-x, linear-gradient(#000, #000) 0 0 / 100% 3px no-repeat;
          filter: drop-shadow(0 2px 2px rgba(0,0,0,0.5));
        }
        .lib-mid { display: none; }
        @media (min-width: 768px) {
          .lib-mid {
            display: block; position: absolute; top: var(--board); left: calc(50% - var(--side) - 2px); width: calc(var(--side) * 2 + 4px); z-index: 2;
            background:
              repeating-linear-gradient(to right, transparent 0 6px, rgba(0,0,0,0.38) 6px 7px, rgba(255,220,180,0.10) 7px 8px, transparent 8px 10px, rgba(0,0,0,0.22) 10px 11px) 50% 0 / 60% 100% no-repeat,
              linear-gradient(to right, rgba(0,0,0,0.45), transparent 3px, transparent calc(100% - 3px), rgba(0,0,0,0.45)),
              var(--grain-v), var(--wood);
          }
        }
        .lib-plinth {
          position: absolute; left: -6px; right: -6px; z-index: 3;
          background:
            /* ogee cap, a gold bead, a raised panel band, then the floor shadow */
            linear-gradient(to bottom, rgba(0,0,0,0.55) 0, var(--wood-hi) 10%, var(--wood-lo) 22%, var(--gold) 22%, #8a6a30 25%, var(--wood-lo) 25%, var(--wood) 32%, transparent 32%),
            linear-gradient(to bottom, transparent 40%, rgba(255,215,170,0.15) 40%, transparent 42%, transparent 84%, rgba(0,0,0,0.45) 84%, rgba(0,0,0,0.2) 90%, var(--wood-lo) 100%),
            var(--grain-h), var(--wood);
          box-shadow: 0 18px 20px -12px rgba(0,0,0,0.6);
          border-radius: 0 0 2px 2px;
        }
        .dark .lib { --wood: #3b2214; --wood-hi: #573420; --wood-lo: #22130a; --back: #1d0f08; }

        /* ── Vitsoe 606-style shelf system ───────────────────────────────── */

        /* Book hover effect — simulates picking a book off the shelf */
        .vitsoe-slot {
          display: flex;
          align-items: flex-end;
          justify-content: center;
          width: 100%;
        }
        .vitsoe-book-wrapper {
          position: relative;
        }
        .book-hover-vitsoe {
          will-change: translate, rotate, scale;
        }
        /* A tight contact shadow where the book meets the shelf, and a soft one on the wall behind */
        /* Lit from above: a contact line on the shelf, and a wall shadow that is
           gone at the top edge and pools toward the base */
        .vitsoe-rest-shadow {
          box-shadow: 0 1px 2px rgba(0,0,0,0.28);
        }
        .vitsoe-rest-shadow::before {
          content: '';
          position: absolute;
          left: 4px; right: -5px; top: 30%; bottom: -2px;
          border-radius: 2px;
          background: linear-gradient(to bottom, rgba(0,0,0,0), rgba(0,0,0,0.05) 35%, rgba(0,0,0,0.26));
          filter: blur(7px);
        }
        /* Lifted: wider, softer and fainter, because the book is now away from the wall */
        /* (a blurred dark card rather than a box-shadow, so it has no hard inner edge) */
        .vitsoe-lift-shadow {
          inset: 10% 6% -3% 6% !important;
          background: rgba(0,0,0,0.30);
          filter: blur(18px);
          will-change: translate, rotate, scale, opacity;
        }

        /* The open book is something you hold and turn, not text: no selection
           highlight, image drag, or callout while dragging it. */
        .open-book, .open-book * {
          -webkit-user-select: none; user-select: none; -webkit-touch-callout: none;
          -webkit-user-drag: none; -webkit-tap-highlight-color: transparent;
        }
        /* Decorations: bottom-aligned in their slot, standing on the shelf */
        .decor-slot { display: flex; justify-content: center; align-items: flex-end; min-width: 0; }
        .decor-item { position: relative; flex-shrink: 0; }
        .decor-img {
          position: absolute; inset: 0; width: 100%; height: 100%; display: block;
          -webkit-user-select: none; user-select: none; -webkit-touch-callout: none;
          /* A soft shadow on the wall behind, like the books' */
          filter: drop-shadow(5px 2px 8px rgba(0,0,0,0.16));
          pointer-events: none;
        }
        /* A tight, soft shadow where it touches the shelf */
        .decor-contact {
          position: absolute; bottom: -3px; height: 8px; border-radius: 50%; pointer-events: none;
          background: radial-gradient(ellipse at center, rgba(0,0,0,0.30) 0%, rgba(0,0,0,0.12) 45%, rgba(0,0,0,0) 72%);
        }
        /* No gloss or wear, but dimmed with the room like the books. */
        .in-athenaeum .decor-img { filter: brightness(0.92) drop-shadow(5px 2px 8px rgba(0,0,0,0.4)); }
        .dark .decor-img { filter: brightness(0.91) drop-shadow(5px 2px 8px rgba(0,0,0,0.4)); }
        /* Ledge and Vitsoe: the same strength, blur and reach as the books'
           shadow, following the decoration's own shape (no lean). */
        .decor-img.decor-lean { filter: drop-shadow(6px 2px 10px rgba(0,0,0,0.17)); }
        .dark .decor-img.decor-lean { filter: brightness(0.91) drop-shadow(6px 2px 10px rgba(0,0,0,0.23)); }
        .dark .decor-contact { background: radial-gradient(ellipse at center, rgba(0,0,0,0.6) 0%, rgba(0,0,0,0.25) 45%, rgba(0,0,0,0) 72%); }

        .book3d { will-change: transform; }
        /* Held open, the book's shadow is its own patch (see Book3D), not the cover's. */
        .flyer-cover { box-shadow: 0 20px 40px rgba(0,0,0,0); }
        .open-book-shadow { position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: none; }
        .open-book-shadow-fill { position: absolute; top: 0; bottom: 0; left: -4000px; width: 100%; border-radius: 2px; }
        /* The same shadows the books have standing on the shelf */
        .flyer-cover.on-shelf-vitsoe { box-shadow: 0 1px 1px rgba(0,0,0,0.18), 4px 2px 10px rgba(0,0,0,0.12); }
        .dark .flyer-cover.on-shelf-vitsoe { box-shadow: 0 1px 1px rgba(0,0,0,0.5), 4px 2px 10px rgba(0,0,0,0.35); }
        .flyer-cover.on-shelf-minimal { box-shadow: 0 4px 12px rgba(0,0,0,0.12); }

        /* Text in the book view eases in when you move to another book */
        @keyframes bookTextIn {
          from { opacity: 0; transform: translateY(6px); }
          to { opacity: 1; transform: none; }
        }
        /* Next / previous: the words come in from the side the swipe sent them. */
        @keyframes bookTextNext { from { transform: translateX(70%); opacity: 0; } }
        @keyframes bookTextPrev { from { transform: translateX(-70%); opacity: 0; } }
        .book-text-next { animation: bookTextNext 520ms cubic-bezier(0.22, 1, 0.36, 1) both; }
        .book-text-prev { animation: bookTextPrev 520ms cubic-bezier(0.22, 1, 0.36, 1) both; }
        /* Wear fades in with its cover (both start when the cover is ready). */
        @keyframes wearIn { from { opacity: 0; } }
        .wear-in { animation: wearIn 300ms ease-out both; pointer-events: none; }
        .book-text-in {
          animation: bookTextIn 240ms cubic-bezier(0.22, 1, 0.36, 1) both;
        }

        /* Arrows fade in once the cover has nearly arrived */
        @keyframes fadeIn { from { opacity: 0; } }
        .book-arrow-in {
          animation: fadeIn 220ms ease-out 260ms backwards;
        }

        /* ── Ledge (floating shelves): oak planks, walnut in dark mode ─────────────── */
        .ledge-wall { position: absolute; bottom: 0; pointer-events: none; z-index: 0; }
        /* The wall is painted edge to edge, not just behind the shelves. It's
           brightest at the left, by the lamp, and the page's own color fades into
           it at the top. */
        .ledge-wall::before, .shelf-wall::before {
          content: ''; position: absolute; top: 0; bottom: 0; left: 50%; width: 100vw;
          transform: translateX(-50%); z-index: -1; pointer-events: none;
          background: linear-gradient(#FDFDFD, rgba(253,253,253,0) 64px), ${WALL.light};
        }
        .dark .ledge-wall::before, .dark .shelf-wall::before { background: linear-gradient(#121212, rgba(18,18,18,0) 64px), ${WALL.dark}; }
        .plank { position: absolute; left: 0; right: 0; z-index: 2; --wood-top: #d2a777; --wood-face: #c08e5e; --wood-lo: #9c6c42; --wood-edge: rgba(255,244,226,0.75); }
        @media (max-width: 767px) { .plank { left: 10px; right: 10px; } }
        .dark .plank { --wood-top: #6a4730; --wood-face: #4f321f; --wood-lo: #2c190e; --wood-edge: rgba(255,214,170,0.25); }
        .plank-top {
          position: absolute; left: 0; right: 0; top: 0; height: var(--depth);
          clip-path: polygon(var(--depth) 0, calc(100% - var(--depth)) 0, 100% 100%, 0 100%);
          background:
            linear-gradient(to bottom, rgba(90,55,25,0.32), rgba(0,0,0,0.05) 55%, rgba(255,255,255,0)),
            url(/wood-grain.png) 0 0 / 512px auto,
            var(--wood-top);
          background-blend-mode: normal, soft-light, normal;
        }
        .dark .plank-top { background: linear-gradient(to bottom, rgba(0,0,0,0.5), rgba(0,0,0,0.08) 55%, rgba(0,0,0,0)), url(/wood-grain.png) 0 0 / 512px auto, var(--wood-top); }
        .plank-face {
          position: absolute; left: 0; right: 0; top: var(--depth); height: var(--thick);
          border-top: 1.5px solid var(--wood-edge);
          background:
            linear-gradient(to bottom, rgba(255,255,255,0.05), rgba(80,45,15,0.25)),
            url(/wood-grain.png) 37px 11px / 512px auto,
            var(--wood-face);
          box-shadow: 0 10px 18px -6px rgba(60,40,20,0.35), 0 26px 34px -14px rgba(60,40,20,0.2);
        }
        .dark .plank-face { background: linear-gradient(to bottom, rgba(255,255,255,0.03), rgba(0,0,0,0.35)), url(/wood-grain.png) 37px 11px / 512px auto, var(--wood-face); box-shadow: 0 10px 18px -6px rgba(0,0,0,0.65), 0 26px 34px -14px rgba(0,0,0,0.5); }

        /* Wall: plain, faintly warm plaster (painted above, with Ledge's) */
        .shelf-wall {
          position: absolute;
          bottom: 0;
          pointer-events: none;
          z-index: 0;
        }

        /* E-Track: a slim satin aluminium upright with a column of slots */
        /* The tracks are cut to length: each ends cleanly a little below the
           top of the wall, above the first row of books. */
        .shelf-track {
          position: absolute;
          top: 18px;
          bottom: 0;
          border-radius: 1.5px 1.5px 0 0;
          width: 10px;
          background: linear-gradient(to right, #c3c5c8 0, #dcdee0 1px, #e6e7e9 50%, #d6d8db calc(100% - 1px), #b9bbbe 100%);
          box-shadow: inset 0 1px 0 rgba(255,255,255,0.7), 2px 0 3px rgba(0,0,0,0.05), 1px -1px 2px rgba(0,0,0,0.06);
        }
        .shelf-track::before {
          content: '';
          position: absolute;
          top: 12px;
          bottom: 12px;
          left: 4px;
          width: 2px;
          border-radius: 1px;
          background: repeating-linear-gradient(to bottom, rgba(40,42,46,0.32) 0 7px, transparent 7px 16px);
        }
        .shelf-track-mid { left: calc(50% - 5px); display: none; }
        @media (min-width: 768px) { .shelf-track-mid { display: block; } }

        /* Shelf: thin powder-coated steel. A sliver of top surface, a
           crisp front lip, then a soft shadow on the wall underneath. */
        .shelf {
          position: absolute;
          left: 4px;
          right: 4px;
          z-index: 2;
          /* top surface (lit from above, a touch darker toward the wall),
             a bright folded edge, then the front face shading down */
          background: linear-gradient(to bottom,
            #e9e7e2 0, #f6f5f1 var(--surface),
            #fcfbf9 var(--surface), #ebe9e4 calc(var(--surface) + 2px), #e6e4de 55%, #dbd9d2 calc(100% - 2px), #c6c4bd 100%);
          box-shadow:
            0 1px 1px rgba(0,0,0,0.10),
            0 12px 16px -6px rgba(0,0,0,0.22),
            0 28px 36px -14px rgba(0,0,0,0.14);
        }
        /* Dark: a charcoal wall with graphite tracks and shelves, matching the share image's Dark shelf */
        .dark .shelf-track {
          background: linear-gradient(to right, #3e3f42 0, #6d6f73 1px, #7a7c80 50%, #66686c calc(100% - 1px), #3e3f42 100%);
          box-shadow: inset 0 1px 0 rgba(255,255,255,0.18), 2px 0 4px rgba(0,0,0,0.35), 1px -1px 3px rgba(0,0,0,0.3);
        }
        .dark .shelf-track::before {
          background: repeating-linear-gradient(to bottom, rgba(0,0,0,0.45) 0 7px, transparent 7px 16px);
        }
        .dark .shelf {
          background: linear-gradient(to bottom,
            #3c3d41 0, #4a4b4f var(--surface),
            #55575b var(--surface), #36373a calc(var(--surface) + 2px), #2e2f32 60%, #202124 100%);
          box-shadow:
            0 1px 1px rgba(0,0,0,0.4),
            0 12px 16px -6px rgba(0,0,0,0.55),
            0 28px 36px -14px rgba(0,0,0,0.45);
        }
        /* Ledge: the book leans back, its top on the wall and its base a little
           forward. A tight shadow where the top touches, then one that widens,
           softens and deepens toward the base as the gap opens. */
        .ledge-lean { box-shadow: 0 1px 2px rgba(0,0,0,0.32); }
        .ledge-lean::before { content: none; }
        .ledge-lean::after {
          content: '';
          position: absolute;
          left: 12px; right: -15px; top: 8px; bottom: -3px;
          --lean-ink: rgba(0,0,0,0.17);
          /* Body under the book, plus a wedge on the right whose edge runs in a
             straight line from the top corner out to about 14px at the base. */
          background:
            linear-gradient(var(--lean-ink), var(--lean-ink)) left / calc(100% - 13px) 100% no-repeat,
            linear-gradient(to bottom left, transparent 50%, var(--lean-ink) 50%) right / 13px 100% no-repeat;
          filter: blur(5px);
          z-index: -1;
        }
        .dark .ledge-lean::after { --lean-ink: rgba(0,0,0,0.23); }
        .dark .page-edge { filter: brightness(0.9); }
        .dark .vitsoe-rest-shadow {
          box-shadow: 0 1px 2px rgba(0,0,0,0.55);
        }
        .dark .vitsoe-rest-shadow::before {
          background: linear-gradient(to bottom, rgba(0,0,0,0), rgba(0,0,0,0.15) 35%, rgba(0,0,0,0.6));
        }
        .dark .vitsoe-lift-shadow {
          background: rgba(0,0,0,0.65);
        }

        /* Seam where the two bays' shelves meet at the middle track */
        @media (min-width: 768px) {
          .shelf::after {
            content: '';
            position: absolute;
            top: 0; bottom: 0;
            left: calc(50% - 4px);
            width: 1px;
            background: rgba(0,0,0,0.10);
          }
          .dark .shelf::after { background: rgba(0,0,0,0.5); }
        }
      `}</style>

      <header ref={headerRef} className={`w-full py-6 px-6 md:px-12 flex items-center justify-between transition-opacity duration-300 ${animState !== 'idle' && animState !== 'closing' ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>
        {SITE.url ? (
          <a href={SITE.url} className="font-semibold text-lg tracking-tight hover:text-gray-600 dark:hover:text-neutral-300 transition-colors">
            {SITE.name}
          </a>
        ) : (
          <span className="font-semibold text-lg tracking-tight">{SITE.name}</span>
        )}
        <nav className="hidden md:flex space-x-6 text-sm text-gray-600 dark:text-neutral-400">
          {SITE.nav.map(link => link.current
            ? <span key={link.label} className="text-gray-900 dark:text-neutral-100 font-medium">{link.label}</span>
            : <a key={link.label} href={link.href} className="hover:text-gray-900 dark:hover:text-white transition-colors">{link.label}</a>)}
        </nav>
        {SITE.nav.length > 0 && <button
          className="md:hidden p-2 text-gray-600 dark:text-neutral-400 hover:text-gray-900 dark:hover:text-white transition-colors"
          onClick={() => setMobileMenuOpen(v => !v)}
          aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
        >
          <svg viewBox="0 0 24 24" className="w-5 h-5 overflow-visible block" aria-hidden="true">
            {/* Lines move with CSS transforms (which can animate) to morph into an X */}
            <line
              x1={4} y1={9} x2={20} y2={9}
              stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"
              style={{
                transformBox: 'fill-box', transformOrigin: 'center',
                transform: mobileMenuOpen ? 'translateY(3px) rotate(45deg)' : 'none',
                transition: 'transform 0.3s cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            />
            <line
              x1={4} y1={15} x2={20} y2={15}
              stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"
              style={{
                transformBox: 'fill-box', transformOrigin: 'center',
                transform: mobileMenuOpen ? 'translateY(-3px) rotate(-45deg)' : 'none',
                transition: 'transform 0.3s cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            />
          </svg>
        </button>}
        {/* Full-screen menu: always mounted so it can fade in and out */}
        <div
          className={`fixed inset-0 z-[80] bg-[#FDFDFD] dark:bg-[#121212] flex flex-col md:hidden ${mobileMenuOpen ? 'opacity-100 visible' : 'opacity-0 invisible pointer-events-none'}`}
          style={{ transition: mobileMenuOpen ? 'opacity 200ms ease-out' : 'opacity 180ms ease-in, visibility 0s linear 180ms' }}
          aria-hidden={!mobileMenuOpen}
        >
            <div className="py-6 px-6 flex justify-end">
              <button
                className="p-2 text-gray-600 dark:text-neutral-400 hover:text-gray-900 dark:hover:text-white transition-colors"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex flex-col items-end px-6 pt-8 space-y-6 text-base text-gray-600 dark:text-neutral-400">
              {SITE.nav.map(link => link.current
                ? <span key={link.label} className="text-gray-900 dark:text-neutral-100 font-medium">{link.label}</span>
                : <a key={link.label} href={link.href} className="hover:text-gray-900 dark:hover:text-white transition-colors" onClick={() => setMobileMenuOpen(false)}>{link.label}</a>)}
            </nav>
        </div>
      </header>

      {/* The gallery only fades while a book is open. It is never scaled or
          moved, so measured book positions always match the real ones. */}
      <div ref={galleryRef} className={`flex-1 flex flex-col w-full max-w-6xl mx-auto px-6 md:px-12 md:pt-6 transition-opacity duration-300 ease-out
        ${animState !== 'idle' && animState !== 'closing' ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
      >
        <div className="mb-6 md:mb-6">
          <h1 className="text-4xl md:text-5xl font-serif text-gray-900 dark:text-neutral-100 mb-4 select-none"
            onClick={() => {
              if (!EDITOR_AVAILABLE) return;
              const t = titleTapRef.current;
              t.count++;
              if (t.timer) clearTimeout(t.timer);
              if (t.count >= 5) { t.count = 0; setShowAdmin(v => !v); }
              else t.timer = setTimeout(() => { t.count = 0; }, 2000);
            }}>
            {SITE.title}
          </h1>
          <div className="flex flex-col md:flex-row md:items-baseline md:justify-between gap-1 md:gap-8">
            <p className="text-lg text-gray-600 dark:text-neutral-400">{SITE.subtitle(BOOKS.length)}</p>
            {SITE.social.label && SITE.social.href && (
              <p className="site-social-link text-sm text-gray-600 dark:text-neutral-400 md:text-right md:shrink-0">
                {SITE.social.text && <>{SITE.social.text} </>}
                <a href={SITE.social.href} target="_blank" rel="me noopener"
                  className="text-gray-900 dark:text-neutral-100 underline decoration-gray-300 dark:decoration-neutral-600 underline-offset-4 hover:decoration-current transition-colors">
                  {SITE.social.label}
                </a>
              </p>
            )}
          </div>
        </div>

        {/* ── Vitsoe-style physical bookshelf ───────────────────────────── */}
        <div className="flex-1 flex flex-col w-full relative pt-4 md:pt-6 pb-10 md:pb-12">
          {/* Wall + shelf structure layer (purely decorative, pointer-events-none) */}
          {SHELF_STYLE === 'vitsoe' && <ShelfStructure gridRef={gridRef} animState={animState} />}
          {SHELF_STYLE === 'billy' && <BillyStructure gridRef={gridRef} animState={animState} />}
          {SHELF_STYLE === 'athenaeum' && <AthenaeumStructure gridRef={gridRef} animState={animState} />}
          {SHELF_STYLE === 'ledge' && <LedgeStructure gridRef={gridRef} animState={animState} />}

          {/* Books grid — untouched logic, added px/gap-y for shelf breathing room */}
          <div ref={gridRef} className={BAY_SHELF ? "grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-14 md:gap-x-12 md:gap-y-20 items-end px-6 md:px-0 pt-8 md:pt-12 w-full relative" : USE_VITSOE_SHELF ? "grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-14 md:gap-x-6 md:gap-y-20 items-end px-4 md:px-8 pt-8 md:pt-12 w-full relative" : "grid grid-cols-2 md:grid-cols-4 gap-4 md:gap-6 items-center w-full relative"} style={{ zIndex: 4, ...(SHELF_STYLE === 'athenaeum' ? { marginTop: 'clamp(44px, 6vw, 76px)' } : {}) }}>
            {SHELF_ITEMS.map((book) => {
              if (isDecor(book)) return decorEls[book.id] ?? null;
              const isHidden = selectedBook?.id === book.id && animState !== 'idle' && !closingFade;
              return USE_VITSOE_SHELF ? (
                <ShelfSlot key={book.id} book={book} col={colOf[book.id]}>{coverWidth => (
                <button
                  type="button"
                  ref={el => { bookButtonRefs.current[book.id] = el; }}
                  aria-label={`${book.title} by ${book.author}`}
                  style={{ width: coverWidth, ...spotOf(book), ...(LEANING ? { '--cw': coverWidth, translate: `0 calc(${coverWidth} * ${backsOffset(book.pages).toFixed(4)})` } : {}) } as React.CSSProperties}
                  className="vitsoe-book-wrapper block shrink-0 p-0 bg-transparent border-0 text-left cursor-pointer rounded-xs focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gray-900 dark:focus-visible:outline-neutral-100"
                  onClick={(e) => handleSelect(book, e)}
                  onPointerEnter={(e) => {
                    // Lift for a mouse or trackpad (or pen), not for a finger: on phones a tap would leave it stuck.
                    if (animState !== 'idle' || e.pointerType === 'touch') return;
                    const timer = hoverTimers.current[book.id];
                    if (timer) { clearTimeout(timer); delete hoverTimers.current[book.id]; }
                    setHover(book.id, true, book);
                  }}
                  onPointerLeave={() => {
                    const id = book.id;
                    hoverTimers.current[id] = setTimeout(() => {
                      setHover(id, false);
                      delete hoverTimers.current[id];
                    }, 150);
                  }}
                >
                  {/* Resting shadows (contact on the shelf, soft on the wall). They stay put. */}
                  <div
                    ref={el => { restShadowRefs.current[book.id] = el; }}
                    aria-hidden="true"
                    className={`vitsoe-rest-shadow ${LEANING ? 'ledge-lean' : ''} absolute inset-0 rounded-xs pointer-events-none ${isHidden ? 'opacity-0' : ''}`}
                    style={LEANING ? { transform: leanCss(true), transformOrigin: '50% 100%' } : undefined}
                  />
                  {/* Lifted shadow on the wall: always there, only its opacity changes (cheap to animate) */}
                  <div
                    ref={el => { shadowRefs.current[book.id] = el; }}
                    aria-hidden="true"
                    className="vitsoe-lift-shadow absolute inset-0 rounded-xs pointer-events-none"
                    style={{ opacity: 0, transformOrigin: pivotFor(book) }}
                  />
                  <div
                    ref={el => { shelfRefs.current[book.id] = el; }}
                    className={`relative rounded-xs pointer-events-none ${isHidden ? 'opacity-0' : 'opacity-100'} book-hover-vitsoe`}
                    style={{
                      transformOrigin: pivotFor(book),
                      containerType: 'inline-size',
                      transition: closingFade || isHidden ? 'opacity 0s' : `${PICKUP.off}, opacity 0.3s ease-out`,
                    } as React.CSSProperties}
                  >
                    {LEANING ? (
                      <div ref={el => { leanRefs.current[book.id] = el; }} className="relative"
                        style={{ transform: leanCss(true), transformOrigin: '50% 100%' }}>
                        <PageEdge pages={book.pages} lean />
                        <div className="relative overflow-hidden rounded-xs"><DynamicCover book={book} /></div>
                      </div>
                    ) : (
                      <>
                        <PageEdge pages={book.pages} lean={false} />
                        <div className="relative overflow-hidden rounded-xs"><DynamicCover book={book} /></div>
                      </>
                    )}
                  </div>
                </button>
                )}</ShelfSlot>
              ) : (
                <button
                  type="button"
                  key={book.id}
                  ref={el => { shelfRefs.current[book.id] = el; bookButtonRefs.current[book.id] = el; }}
                  aria-label={`${book.title} by ${book.author}`}
                  onClick={(e) => handleSelect(book, e)}
                  className={`block w-full p-0 bg-transparent border-0 text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gray-900 dark:focus-visible:outline-neutral-100 relative overflow-hidden rounded-xs cursor-pointer ${isHidden ? 'opacity-0' : 'opacity-100'} origin-bottom ${grownId === book.id && animState === 'idle' ? 'scale-[1.03] drop-shadow-[0_10px_24px_rgba(0,0,0,0.22)]' : 'drop-shadow-[0_4px_12px_rgba(0,0,0,0.12)]'}`}
                  // Pointer events rather than CSS :hover, so it also works with an iPad trackpad.
                  onPointerEnter={(e) => { if (e.pointerType !== 'touch') setGrownId(book.id); }}
                  onPointerLeave={() => setGrownId(id => (id === book.id ? null : id))}
                  style={{ ...spotOf(book), transition: closingFade ? 'opacity 0s' : `scale ${MOTION.hoverMs}ms ${MOTION.hover}, filter ${MOTION.hoverMs}ms ${MOTION.hover}, opacity 0.3s ease-out` } as React.CSSProperties}
                >
                  <DynamicCover book={book} />
                </button>
              );
            })}
          </div>
        </div>

        {/* Billy and Athenaeum cabinets stand a little below the books' area, so the line clears them. */}
        <footer className="relative pb-8 md:pb-10 text-sm text-gray-500 dark:text-neutral-500"
          style={SHELF_STYLE === 'billy' ? { marginTop: 'clamp(42px, 6vw, 80px)' } : SHELF_STYLE === 'athenaeum' ? { marginTop: 'clamp(46px, 7vw, 92px)' } : undefined}>
          Made with{' '}
          <a href="https://github.com/blee-apps/shelfexpression" target="_blank" rel="noreferrer"
            className="text-gray-700 dark:text-neutral-300 underline underline-offset-4 decoration-gray-300 dark:decoration-neutral-600 hover:text-gray-900 dark:hover:text-neutral-100 hover:decoration-current transition-colors">
            Shelf Expression
          </a>
        </footer>
      </div>

      {selectedBook && (
        <div
          className="fixed inset-0 pointer-events-none z-50"
          role="dialog"
          aria-modal="true"
          aria-labelledby="book-dialog-title"
        >
          {/* White backdrop: starts transparent and fades in, so the gallery is
              seen fading away behind it; fades out a little faster on close. */}
          <div
            className={`absolute inset-0 bg-[#FDFDFD] dark:bg-[#121212] ${animState === 'open' ? 'opacity-100' : 'opacity-0'}`}
            style={{ transition: animState === 'open' ? 'opacity 380ms ease-out' : 'opacity 340ms ease-in' }}
          />

          {navBook && (
            <div
              ref={navElRef}
              className="fixed top-0 left-0 z-[70] pointer-events-none"
              style={{
                perspective: '1600px',
                ...heldSpot(),
                ...(exitReady ? getExitStyle() : getExitInitStyle()),
                opacity: exitReady ? 0 : 1,
                transition: `transform ${MOTION.navMs}ms ${MOTION.exit}, opacity ${MOTION.navMs}ms ${MOTION.exit}`,
              } as React.CSSProperties}
            >
              <Book3D book={navBook} width={navExitRectRef.current?.width ?? 0} tilt={{ ...tiltRef.current, dx: 0 }} />
            </div>
          )}

          {(navPhase !== 'exit' || !exitReady) && (
            <div
              ref={bookElRef}
              className="open-book fixed top-0 left-0 z-50 pointer-events-auto"
              style={{
                perspective: '1600px',
                touchAction: 'none',
                cursor: animState === 'open' ? 'grab' : undefined,
                ...openSpot,
                // While the sliding copy gets ready, hold the old cover exactly where
                // it is (originRect already points at the next book, so the normal
                // style would start resizing it in place).
                ...(navPhase === 'exit' ? { ...getExitInitStyle(), transition: 'none' }
                  : navPhase === 'enter' && !enterReady ? getEnterInitStyle() : getFlyingBookStyle()),
                opacity: closingFade ? 0 : 1,
                ...(navPhase === 'exit' || (navPhase === 'enter' && !enterReady) ? {} : { transition: `${flyerTransition}, ${['--spot-x', '--spot-y', '--under'].map(p => `${p} ${animState === 'closing' ? MOTION.closeMs : MOTION.openMs}ms ${MOTION.move}`).join(', ')}` }),
              } as React.CSSProperties}
              onTransitionEnd={(e) => {
                // Close is finished when the cover has actually landed on the shelf.
                if (animState === 'closing' && e.target === e.currentTarget && e.propertyName === 'transform') finishClose();
              }}
            >
              <Book3D book={selectedBook} width={(navPhase === 'exit' ? navExitRectRef.current : originRect)?.width ?? 0}
                rest={animState === 'open' && navPhase !== 'exit' ? restAngle : 0}
                innerRef={book3dRef} tilt={tiltRef.current} noShadow={navPhase === 'exit'}
                onShelf={animState === 'opening' || animState === 'closing'}
                shadowMs={animState === 'closing' ? MOTION.closeMs : animState === 'open' && !navPhase ? MOTION.openMs : 0} />
            </div>
          )}

          <div
            className={`absolute right-0 bottom-0 w-full md:w-[55%] h-[52%] md:h-full flex flex-col justify-start md:justify-center p-8 md:p-16 z-40 bg-gradient-to-t from-[#FDFDFD] dark:from-[#121212] via-[#FDFDFD] dark:via-[#121212] to-transparent md:to-[#FDFDFD]/90 dark:md:to-[#121212]/90 md:bg-[#FDFDFD] dark:md:bg-[#121212] pointer-events-auto overflow-y-auto overscroll-contain
              ${animState === 'open' ? 'opacity-100 translate-x-0 md:translate-y-0 translate-y-0' : 'opacity-0 translate-y-12 md:translate-y-0 md:translate-x-8'}`}
            style={{
              top: isMobile ? 'auto' : '0',
              // Enter with a short delay; leave quickly with none, so it never pops out half-faded.
              transition: animState === 'open'
                ? `opacity 450ms ${MOTION.move} 120ms, translate 450ms ${MOTION.move} 120ms, transform 450ms ${MOTION.move} 120ms`
                : `opacity 200ms ${MOTION.exit}, translate 200ms ${MOTION.exit}, transform 200ms ${MOTION.exit}`,
            }}
          >
            <div key={selectedBook.id} ref={textRef} className={`max-w-md w-full mx-auto md:mx-0 ${!textNav ? 'book-text-in' : navPhase === 'enter' && !enterReady ? '' : `book-text-${textNav}`}`}
              style={{ marginTop: textMarginTop, ...(navPhase === 'enter' && !enterReady ? { opacity: 0 } : {}), ...(navPhase === 'exit' ? {
                transform: `translateX(${navDir === 'next' ? -70 : 70}%)`, opacity: 0,
                transition: `transform ${MOTION.navMs * 0.6}ms cubic-bezier(0.4, 0, 1, 1), opacity ${MOTION.navMs * 0.5}ms linear` } : {}) }}>
              <h2 id="book-dialog-title" className="font-serif text-3xl md:text-5xl text-gray-900 dark:text-neutral-100 mb-2 leading-tight drop-shadow-xs">
                {selectedBook.title}
              </h2>

              <div className="font-sans text-gray-500 dark:text-neutral-400 font-medium tracking-wide uppercase text-xs md:text-sm mb-6 flex items-center space-x-2">
                <span>{selectedBook.author}</span>
                <span className="w-1 h-1 bg-gray-400 rounded-full" />
                <span>{selectedBook.year}</span>
              </div>

              {/* Your rating, when you've given one. */}
              {normRating(selectedBook.rating) && (
                <div className="-mt-3 mb-6 text-gray-900 dark:text-neutral-100">
                  <Stars rating={normRating(selectedBook.rating)!} size={18} empty="rgba(128,128,128,0.28)" />
                </div>
              )}

              <div className="w-8 h-[2px] bg-gray-900 dark:bg-neutral-100 mb-6" />

              <p className="font-sans text-gray-700 dark:text-neutral-300 leading-relaxed text-base md:text-lg mb-8">
                {styledRuns(selectedBook.synopsis).map((r, i) => r.bold ? <strong key={i} className="font-semibold">{r.text}</strong> : r.italic ? <em key={i}>{r.text}</em> : r.text)}
              </p>

              {/* Your own notes on the book, under a thin rule. */}
              {selectedBook.notes?.trim() && (
                <>
                  <hr className="-mt-3 mb-5 border-0 border-t border-gray-200 dark:border-neutral-700" />
                  {/* Set in italics to tell them from the synopsis; an *italic* word
                      (a title, say) turns upright inside them, as in print. */}
                  <p className="font-sans italic text-gray-700 dark:text-neutral-300 leading-relaxed text-base md:text-lg mb-8">
                    {styledRuns(selectedBook.notes).map((r, i) => r.bold ? <strong key={i} className="font-semibold">{r.text}</strong> : r.italic ? <em key={i} className="not-italic">{r.text}</em> : r.text)}
                  </p>
                </>
              )}

              <a
                href={`https://www.goodreads.com/book/show/${selectedBook.gr}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center space-x-2 text-sm font-semibold text-gray-900 dark:text-neutral-100 border-b border-gray-900 dark:border-neutral-100 pb-1 hover:text-gray-500 dark:hover:text-neutral-400 hover:border-gray-500 dark:hover:border-neutral-400 transition-colors"
              >
                <span>View on Goodreads</span>
                <ExternalLink className="w-4 h-4" />
              </a>
              {linksOf(selectedBook).map((link, i) => (
                <a
                  key={i}
                  href={link.url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-5 w-fit flex items-center space-x-2 text-sm font-semibold text-gray-900 dark:text-neutral-100 border-b border-gray-900 dark:border-neutral-100 pb-1 hover:text-gray-500 dark:hover:text-neutral-400 hover:border-gray-500 dark:hover:border-neutral-400 transition-colors"
                >
                  <span>{link.label || 'Read more'}</span>
                  <ExternalLink className="w-4 h-4" />
                </a>
              ))}
            </div>
          </div>

          <div className={`absolute top-6 right-6 md:top-10 md:right-10 z-[60] transition-opacity duration-300 pointer-events-auto ${animState === 'open' ? 'opacity-100' : 'opacity-0'}`}>
            <button
              ref={closeButtonRef}
              type="button"
              onClick={handleClose}
              aria-label="Close"
              className="p-3 rounded-full hover:bg-gray-100 dark:hover:bg-neutral-700 transition-colors text-gray-800 dark:text-neutral-200 bg-white/80 dark:bg-neutral-800/80 backdrop-blur-xs shadow-xs"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          {/* Nav arrows flanking the book cover */}
          {originRect && selectedBook && animState === 'open' && (
            <>
              <button
                type="button"
                aria-label="Previous book"
                onClick={() => navigateBooks('prev')}
                disabled={BOOKS.findIndex(b => b.id === selectedBook.id) === 0}
                style={getNavArrowStyle('prev')}
                className="book-arrow-in fixed z-[60] p-3 rounded-full pointer-events-auto disabled:opacity-30 text-gray-800 dark:text-neutral-200 bg-white/80 dark:bg-neutral-800/80 backdrop-blur-xs hover:bg-gray-100 dark:hover:bg-neutral-700 shadow-xs"
              >
                <ChevronLeft className="w-5 h-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Next book"
                onClick={() => navigateBooks('next')}
                disabled={BOOKS.findIndex(b => b.id === selectedBook.id) === BOOKS.length - 1}
                style={getNavArrowStyle('next')}
                className="book-arrow-in fixed z-[60] p-3 rounded-full pointer-events-auto disabled:opacity-30 text-gray-800 dark:text-neutral-200 bg-white/80 dark:bg-neutral-800/80 backdrop-blur-xs hover:bg-gray-100 dark:hover:bg-neutral-700 shadow-xs"
              >
                <ChevronRight className="w-5 h-5" aria-hidden="true" />
              </button>
            </>
          )}

        </div>
      )}
      <Suspense fallback={<div className="fixed inset-0 bg-black/50 z-[9999] flex items-center justify-center text-white text-xl">Loading admin…</div>}>
        {showAdmin && <AdminGate books={MANUAL_ITEMS} onClose={() => setShowAdmin(false)} />}
      </Suspense>
    </div>
  );
}
