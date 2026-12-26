// Full-screen share studio: a live preview of the share image, with options
// for size, layout, background and text, and a button to share or save it.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NEON_SETUPS, WINDOW_SCENES } from './stillLifeLights';
import { X, Share2, Download, GripVertical, ChevronLeft, ChevronRight, Plus, Camera, Shuffle, Sun, Cloud, Grid2x2, Palette, Image as ImageIcon } from 'lucide-react';
import { zipSync } from 'fflate';
import { isDecor, normRating, WEAR, shelfLabel, backTextOf, type Book } from '../books';
import { wornCover, isWear, WEAR_OPTIONS, type Wear } from '../wear';
import { decorDefOf } from '../decor';
import { renderFeatureBase, featureRects, renderStackBase, drawStackAt, stackView, type StackSpot } from './render';
import { drawBook3D, TWIRL, bookArea } from './book3d';
import { FONTS, FONT_CHOICES, SANS, isFont, loadChosen, missingFonts, type FontChoice } from './fonts';
import { renderShare, morphShare, coverColor, setSharePhoto, hasSharePhoto, panPhoto, SIZES, DEFAULT_OPTIONS, ShareOptions, ShareBook, ShareLayout, ShareBg, ShareSize } from './render';
import AddForShare, { isTemp } from './AddForShare';
import QuoteScan from './QuoteScan';
import { loadQuotes, saveQuotes, forgetQuotes } from './quotes';
import { STACK_MAX, STACK_VIEW, FAN_MAX, type FeaturedText, type QuoteStyle, type StackPose, type FanPose } from './render';

const MAX_ITEMS = 12;

// Books and decorations added just for sharing. They last while the page is
// open (so going back to pick more books keeps them), and are never saved.
let sessionExtras: Book[] = [];
// Edits to shelf books, made for the share image only (by id). Your shelf
// never sees them; they last as long as the extras do.
const sessionEdits = new Map<string, Book>();
// Leaving Share Studio altogether lets them go.
// Quotes for books added just for sharing go with them.
export const clearShareExtras = () => { forgetQuotes(sessionExtras.map(b => b.id)); sessionExtras = []; sessionEdits.clear(); };

// Carousel: after the main image, one feature slide for each book.
// Every feature slide shares one background: each book's own cover color,
// Paper, White, Dark, or a color you pick.
type FeatureBg = 'cover' | 'paper' | 'white' | 'dark' | 'custom' | 'photo';
type Carousel = { on: boolean; bg: FeatureBg; custom: string; synopsis?: boolean };
const CAROUSEL_KEY = 'bookshelf.shareCarousel';
const loadCarousel = (): Carousel => {
  const d: Carousel = { on: false, bg: 'cover', custom: '#3d4a5c' };
  try {
    const c = { ...d, ...JSON.parse(localStorage.getItem(CAROUSEL_KEY) || '{}') };
    if (!['cover', 'paper', 'white', 'dark', 'custom'].includes(c.bg)) c.bg = 'cover';
    if (!/^#[0-9a-f]{6}$/i.test(c.custom)) c.custom = d.custom;
    return c;
  } catch { return d; }
};

const loadDirect = (url?: string): Promise<HTMLImageElement | null> => new Promise(resolve => {
  if (!url) return resolve(null);
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => resolve(null);
  img.src = url;
});

// A decoration's height next to a paperback (one of yours added just for
// sharing carries it itself).
const decorHeight = (b: Book) => isDecor(b) ? decorDefOf(b)?.height ?? b.height ?? 0.5 : undefined;

const OPTIONS_KEY = 'bookshelf.shareOptions';

const loadOptions = (): ShareOptions => {
  // Wear starts as the shelf's own setting until you pick one here.
  const base = { ...DEFAULT_OPTIONS, wear: WEAR };
  try {
    const o = { ...base, ...JSON.parse(localStorage.getItem(OPTIONS_KEY) || '{}'), heading: '' };
    // New took over from Off, so a saved Off opens as New, whatever the shelf has.
    if ((o.wear as string) === 'off') o.wear = 'new';
    if (!isWear(o.wear)) o.wear = WEAR;
    // Featured Text took over from the two Show synopsis switches (the
    // feature's and the carousel's).
    const saved = JSON.parse(localStorage.getItem(OPTIONS_KEY) || '{}');
    if (!('featured' in saved) && 'synopsis' in saved) {
      const syn = saved.layout === 'feature' ? saved.synopsis : loadCarousel().synopsis ?? true;
      o.featured = syn ? 'synopsis' : 'off';
    }
    if (!['off', 'synopsis', 'quote'].includes(o.featured)) o.featured = 'off';
    delete (o as any).synopsis;
    if (!['off', 'titles', 'ratings'].includes(o.shelfCard)) o.shelfCard = 'off';
    if (!['mark', 'dropcap', 'pull'].includes(o.quoteStyle)) o.quoteStyle = 'mark';
    // Google Sans took over from Scoutie, saved as 'sans'.
    for (const k of ['headingFont', 'synopsisFont', 'quoteFont', 'stackTitleFont', 'stackAuthorFont'] as const) if ((o[k] as string) === 'sans') o[k] = 'google';
    for (const k of ['headingFont', 'synopsisFont', 'quoteFont', 'stackTitleFont', 'stackAuthorFont'] as const) if (!isFont(o[k])) o[k] = DEFAULT_OPTIONS[k];
    if (typeof o.stretchOn !== 'boolean') o.stretchOn = false;
    if (typeof o.featureTitles !== 'boolean') o.featureTitles = true;
    if (o.stackPose !== 'pile' && o.stackPose !== 'held') o.stackPose = 'held';
    if (o.fanPose !== 'hand' && o.fanPose !== 'center') o.fanPose = 'hand';
    if (typeof o.stackTitles !== 'boolean') o.stackTitles = true;
    if (!Number.isInteger(o.stillLifeMix) || o.stillLifeMix < 0) o.stillLifeMix = 0;
    if (!STILL_LIFE_LIGHTS.some(l => l.value === o.stillLifeLight)) o.stillLifeLight = 'lamp';
    if (!Number.isInteger(o.stillLifeScene) || o.stillLifeScene < 0 || o.stillLifeScene >= WINDOW_SCENES) o.stillLifeScene = 0;
    if (!Number.isInteger(o.stillLifeNeon) || o.stillLifeNeon < 0 || o.stillLifeNeon >= NEON_SETUPS) o.stillLifeNeon = 0;
    if (typeof o.largeText !== 'boolean') o.largeText = false;
    delete o.stackTurn; delete o.stackTilt; delete o.stackZoom;
    // Your photo isn't kept between visits.
    if (o.bg === 'photo' && !hasSharePhoto()) o.bg = 'paper';
    return o;
  }
  catch { return base; }
};

interface Props {
  books: Book[];
  loadCover: (b: Book) => Promise<HTMLImageElement | null>;
  footer: string;
  onFooterChange: (text: string) => void;
  onClose: (order: Book[]) => void;
  toast: (msg: string) => void;
  gbKey: string;
  summarize?: (text: string) => Promise<string>;
}

export default function ShareStudio({ books, loadCover, footer, onFooterChange, onClose, toast, gbKey, summarize }: Props) {
  const [order, setOrder] = useState<Book[]>(() => [...books.map(b => sessionEdits.get(b.id) ?? b), ...sessionExtras].slice(0, MAX_ITEMS));
  const [editing, setEditing] = useState<Book | null>(null);
  const [adding, setAdding] = useState(false);
  const [carousel, setCarouselState] = useState<Carousel>(loadCarousel);
  const setCarousel = (patch: Partial<Carousel>) => setCarouselState(prev => {
    const next = { ...prev, ...patch };
    try { localStorage.setItem(CAROUSEL_KEY, JSON.stringify(next)); } catch {}
    return next;
  });
  const [slide, setSlide] = useState(0);
  // How each book is turned on its feature slide, by book id (facing you when absent).
  const [poses, setPoses] = useState<Map<string, { turn: number; tilt: number }>>(() => new Map());
  const [exporting, setExporting] = useState(false);
  // Feature video: the book twirls. Made on this device; ready to share once made.
  const [video, setVideo] = useState(false);
  const [videoFiles, setVideoFiles] = useState<File[] | null>(null);
  const [videoProgress, setVideoProgress] = useState<number | null>(null);
  const making = videoProgress !== null;
  // Making a carousel's videos: which one of how many.
  const [videoStep, setVideoStep] = useState<[number, number] | null>(null);
  const [outputs, setOutputs] = useState<{ file: File; url: string }[] | null>(null);
  const [opts, setOpts] = useState<ShareOptions>(loadOptions);
  const optsRef = useRef(opts);
  useEffect(() => { optsRef.current = opts; }, [opts]);
  // The covers at each Wear setting used so far.
  const [worn, setWorn] = useState<Map<string, HTMLImageElement>>(() => new Map());
  // Quotes by book id, kept on this device until cleared.
  const [quotes, setQuotes] = useState<Record<string, string>>(loadQuotes);
  const setQuote = (id: string, text: string) => setQuotes(prev => {
    const next = { ...prev, [id]: text };
    if (!text) delete next[id];
    saveQuotes(next);
    return next;
  });
  // A photo of a page, being cropped and read for a quote.
  const [scan, setScan] = useState<{ file: File; book: string } | null>(null);
  const [imgs, setImgs] = useState<Map<string, HTMLImageElement | null>>(new Map());
  const [busy, setBusy] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const blobRef = useRef<Blob | null>(null);
  const [fontsReady, setFontsReady] = useState(false);
  // Which book the Cover background takes its color from (the first, unless picked).
  const [tintId, setTintId] = useState<string | null>(null);

  // Your own photo for the Grid background, read on this device only.
  const pickPhoto = (file?: File, forFeatures = false) => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setSharePhoto(img);
      setMany({ photoKey: Date.now(), ...(forFeatures ? {} : { bg: 'photo' as ShareBg }), photoX: 0.5, photoY: 0.5, photoZoom: 100 });
      if (forFeatures) setCarousel({ bg: 'photo' });
    };
    img.onerror = () => { URL.revokeObjectURL(url); toast("That photo couldn't be opened."); };
    img.src = url;
  };

  const setMany = (patch: Partial<ShareOptions>) =>
    setOpts(prev => {
      const next = { ...prev, ...patch };
      const { heading: _h, footer: _f, stackTurn: _st, stackTilt: _sl, stackZoom: _sz, ...keep } = next;
      try { localStorage.setItem(OPTIONS_KEY, JSON.stringify(keep)); } catch {}
      return next;
    });

  // Dragging the preview moves your photo; a double tap centers it again.
  const drag = useRef<{ x: number; y: number; id: number } | null>(null);
  const lastTap = useRef(0);
  const onPhotoDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    // Our own double tap, since phones don't reliably send double clicks.
    const now = Date.now();
    if (now - lastTap.current < 320) { lastTap.current = 0; setMany({ photoX: 0.5, photoY: 0.5 }); return; }
    lastTap.current = now;
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPhotoMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const k = e.currentTarget.width / e.currentTarget.getBoundingClientRect().width;
    const dx = (e.clientX - d.x) * k, dy = (e.clientY - d.y) * k;
    d.x = e.clientX; d.y = e.clientY;
    setOpts(prev => ({ ...prev, ...panPhoto(prev, dx, dy) }));
  };
  const onPhotoUp = () => { if (drag.current) { drag.current = null; setMany({}); } };

  const set = <K extends keyof ShareOptions>(k: K, v: ShareOptions[K]) =>
    setOpts(prev => {
      const next = { ...prev, [k]: v };
      const { heading: _h, footer: _f, stackTurn: _st, stackTilt: _sl, stackZoom: _sz, ...keep } = next;
      try { localStorage.setItem(OPTIONS_KEY, JSON.stringify(keep)); } catch {}
      return next;
    });

  // The image's fonts: Google Sans always, DM Serif, and any chosen, loaded for
  // the letters on the image as they're picked or typed. Saving waits for them.
  const [fontTick, setFontTick] = useState(0);
  const [fontsSettled, setFontsSettled] = useState('');
  const fontText = [opts.heading, footer, ...order.flatMap(b => [b.title, b.author, b.synopsis ?? '', quotes[b.id] ?? ''])].join(' ');
  const fontKey = [opts.headingFont, opts.stretchOn, opts.synopsisFont, opts.quoteFont, opts.stackTitleFont, opts.stackAuthorFont, fontText].join('|');
  const fontsPending = fontsSettled !== fontKey && missingFonts(opts, fontText);
  useEffect(() => {
    Promise.race([
      Promise.all([document.fonts.load('72px "DM Serif Text"'), document.fonts.load('italic 72px "DM Serif Text"'), loadChosen(opts, fontText)]),
      new Promise(r => setTimeout(r, 2500)),
    ]).finally(() => setFontsReady(true));
  }, []);
  useEffect(() => {
    if (!fontsReady) return;
    loadChosen(opts, fontText).then(fetched => {
      if (fetched) { lastDrawn.current = null; setFontTick(n => n + 1); }
      // Done waiting even if a font failed to load, so you can still save.
      setFontsSettled(fontKey);
    });
  }, [fontsReady, fontKey]);

  // Cover images, loaded as items join the set.
  const requested = useRef(new Set<string>());
  useEffect(() => {
    const missing = order.filter(b => !requested.current.has(b.id));
    if (!missing.length) { setBusy(false); return; }
    missing.forEach(b => requested.current.add(b.id));
    (async () => {
      const entries = await Promise.all(missing.map(async b => [b.id,
        // Built-in decorations load like any other; your own temporary things
        // come from the picture you just picked.
        // So does a cover you picked while editing a shelf book.
        await ((isTemp(b) && (isDecor(b) ? b.decor === 'custom' : true)) || b.coverUrl?.startsWith('blob:') ? loadDirect(isDecor(b) ? b.src : b.coverUrl) : loadCover(b)).catch(() => null)] as const));
      // Dressed for the current Wear before they first show, so the bare
      // covers never flash up.
      const wear = optsRef.current.wear;
      const done = await Promise.all(missing.map(async (b, i) => { const img = entries[i][1]; return img && !isDecor(b) ? [`${b.id}|${wear}`, await wornCover(img, b.title, b.author, wear)] as const : null; }));
      setWorn(prev => { const next = new Map(prev); done.forEach(e => e && next.set(e[0], e[1])); return next; });
      setImgs(prev => { const next = new Map(prev); entries.forEach(([id, img]) => next.set(id, img)); return next; });
      setBusy(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order]);

  // Covers for a newly picked Wear setting.
  useEffect(() => {
    let cancelled = false;
    const todo = order.filter(b => !isDecor(b) && imgs.get(b.id) && !worn.has(`${b.id}|${opts.wear}`));
    if (!todo.length) return;
    Promise.all(todo.map(async b => [`${b.id}|${opts.wear}`, await wornCover(imgs.get(b.id)!, b.title, b.author, opts.wear)] as const)).then(entries => {
      if (cancelled) return;
      setWorn(prev => { const next = new Map(prev); entries.forEach(([k, v]) => next.set(k, v)); return next; });
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, imgs, opts.wear]);
  const coverOf = (b: Book) => (!isDecor(b) && worn.get(`${b.id}|${opts.wear}`)) || imgs.get(b.id) || null;

  const shareBooks: ShareBook[] = order.map(b => ({
    title: b.title, author: b.author, year: b.year, synopsis: b.synopsis, blurb: b.blurb, rating: normRating(b.rating), pages: b.pages, img: coverOf(b),
    decor: decorHeight(b), pose: poses.get(b.id), quote: quotes[b.id],
  }));
  // The ratings switch only shows when some book has a rating.
  const anyRated = order.some(b => !isDecor(b) && normRating(b.rating));
  // Carousel slides: the main image, then a feature for each book in it.
  const features = order.filter(b => !isDecor(b));
  const single = order.length === 1;
  // One book in a grid is a feature. Feature with several books is a set of
  // features, one slide per book (decorations left out); with only
  // decorations it falls back to a grid.
  // A stack takes up to five books; with more it shows as a Vitsoe shelf
  // until some come out (the option stays in the list, grayed out).
  const stackOK = features.length > 0 && features.length <= STACK_MAX;
  const fanOK = features.length > 0 && features.length <= FAN_MAX;
  const layout: ShareLayout = single && opts.layout === 'grid' ? 'feature' : !single && opts.layout === 'feature' && !features.length ? 'grid'
    : (opts.layout === 'stack' && !stackOK) || (opts.layout === 'fan' && !fanOK) || (opts.layout === 'stillLife' && !features.length) ? (features.length ? 'shelf' : 'grid') : opts.layout;
  const featureSet = layout === 'feature' && !single;
  // A stack and a fan are drawn alike: one 3D scene that turns as a whole.
  const stacky = layout === 'stack' || layout === 'fan';
  const scenePose: StackPose = layout === 'fan' ? opts.fanPose : opts.stackPose;
  // The shelf style picked last, so the Shelf tab comes back to it.
  const lastShelf = useRef<ShareLayout>(SHELF_LAYOUTS.includes(opts.layout) ? opts.layout : 'shelf');
  // Your own photo can sit behind a grid or a feature (every feature slide
  // shares it), and behind a carousel's feature slides.
  const photoOK = layout === 'grid' || layout === 'feature';
  const carouselOn = featureSet || (carousel.on && order.length > 1 && features.length > 0);
  const featurePhoto = carouselOn && !featureSet && carousel.bg === 'photo';
  const slideCount = featureSet ? features.length : carouselOn ? 1 + features.length : 1;
  const current = Math.min(slide, slideCount - 1);
  const photoOn = hasSharePhoto() && (photoOK && opts.bg === 'photo' && (current === 0 || featureSet) || featurePhoto && current > 0);
  // Video: a single feature with a cover.
  // Animation: a single feature, or a carousel, where each feature slide
  // becomes its own video (the main image of a carousel stays a still).
  const videoOK = carouselOn ? features.some(b => !!coverOf(b))
    : layout === 'feature' && single && !!order[0] && !isDecor(order[0]) && !!coverOf(order[0]);
  const videoOn = video && videoOK;

  // Swiping the preview moves between slides, like the arrows below it. Not
  // while your own photo is the background, where dragging moves the photo.
  // touchAction 'pan-y' lets a mostly vertical drag scroll the page; a
  // sideways drag past 50px changes slide on release. No pointer capture,
  // which would stop the page scrolling.
  const swipeOn = slideCount > 1 && !photoOn;
  const swipe = useRef<{ x: number; y: number; id: number } | null>(null);
  const onSwipeDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    swipe.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  const onSwipeUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const sw = swipe.current;
    swipe.current = null;
    if (!sw || sw.id !== e.pointerId) return;
    const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
    if (Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(dy)) {
      setSlide(prev => dx < 0 ? (prev + 1) % slideCount : (prev - 1 + slideCount) % slideCount);
    }
  };
  const onSwipeCancel = () => { swipe.current = null; };

  // On a feature slide, dragging the book turns it: sideways turns it left or
  // right, up and down tips it, never so far that only the spine or the back
  // shows. A double tap faces it forward again. Not while the twirl plays.
  const poseBook = videoOn ? undefined
    : featureSet ? features[current]
    : carouselOn ? (current > 0 ? features[current - 1] : stacky ? features[0] : undefined)
    : layout === 'feature' && single && !isDecor(order[0]) ? order[0]
    : stacky ? features[0] : undefined;
  // The stack turns as one, further than a single book may.
  const stackPosing = stacky && current === 0 && !!poseBook;
  const pinch = useRef<{ a: { id: number; x: number; y: number }; b: { id: number; x: number; y: number }; d0: number; z0: number; zoom: number; raf: number } | null>(null);
  const stackDrag = useRef<{ x: number; y: number; id: number; turn: number; tilt: number; raf: number; spot: StackSpot | null; last: { x: number; y: number; w: number; h: number } | null } | null>(null);
  // The book whose quote the Featured Text box edits: the one on the slide
  // in view (none on a carousel's first image).
  const quoteBook = featureSet ? features[current]
    : carouselOn ? (current > 0 ? features[current - 1] : undefined)
    : layout === 'feature' && single && order[0] && !isDecor(order[0]) ? order[0] : undefined;
  const POSE_TURN = 50, POSE_TILT = 35, POSE_PER_PX = 0.45;
  // While dragging, the slide is drawn once without its book and each frame
  // only redraws the book over it (as the twirl does); the pose is saved
  // when you let go.
  type PoseDrag = { x: number; y: number; id: number; book: string; turn: number; tilt: number; raf: number;
    base: HTMLCanvasElement | null; spot: { x: number; y: number; w: number; h: number; shadow: number } | null; sb: ShareBook | null; wear: Wear };
  const poseDrag = useRef<PoseDrag | null>(null);
  const poseTap = useRef(0);
  // One canvas for the slide drawn without its book, shared by the drag and
  // the twirl (never at once), rather than a new full-size one each time:
  // Safari frees canvas memory slowly, and too much closes the page.
  const baseRef = useRef<HTMLCanvasElement | null>(null);
  const baseCanvas = () => (baseRef.current ??= document.createElement('canvas'));
  useEffect(() => () => { if (baseRef.current) baseRef.current.width = baseRef.current.height = 0; }, []);
  const onBook = (canvas: HTMLCanvasElement, clientX: number, clientY: number) => {
    const r = featureRects.get(canvas);
    if (!poseBook || !r) return false;
    const box = canvas.getBoundingClientRect();
    const k = canvas.width / box.width;
    const x = (clientX - box.left) * k, y = (clientY - box.top) * k;
    const pad = r.w * 0.08;
    return x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad;
  };
  const onPoseDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!poseBook) return false;
    // A second finger while turning the stack: pinch it bigger or smaller.
    const sd0 = stackDrag.current;
    if (stackPosing && sd0 && sd0.id !== e.pointerId && !pinch.current) {
      const d0 = Math.hypot(e.clientX - sd0.x, e.clientY - sd0.y);
      if (d0 > 10) {
        pinch.current = { a: { id: sd0.id, x: sd0.x, y: sd0.y }, b: { id: e.pointerId, x: e.clientX, y: e.clientY }, d0, z0: opts.stackZoom ?? 1, zoom: opts.stackZoom ?? 1, raf: 0 };
        poseTap.current = 0;
        e.currentTarget.setPointerCapture(e.pointerId);
        return true;
      }
    }
    if (!onBook(e.currentTarget, e.clientX, e.clientY)) return false;
    const now = Date.now();
    if (stackPosing) {
      if (now - poseTap.current < 320) { poseTap.current = 0; setOpts(prev => ({ ...prev, stackTurn: 0, stackTilt: 0, stackZoom: 1 })); return true; }
      poseTap.current = now;
      // The slide is drawn once without the stack; each frame only redraws
      // the stack over it.
      const base = baseCanvas();
      const spot = renderStackBase(base, shareBooks, { ...opts, layout, footer }, opts.bg === 'cover' ? coverColor(tintImg) : null);
      stackDrag.current = { x: e.clientX, y: e.clientY, id: e.pointerId, turn: opts.stackTurn ?? 0, tilt: opts.stackTilt ?? 0, raf: 0, spot, last: null };
      e.currentTarget.setPointerCapture(e.pointerId);
      return true;
    }
    if (now - poseTap.current < 320) {
      poseTap.current = 0;
      const id = poseBook.id;
      setPoses(prev => { const next = new Map(prev); next.delete(id); return next; });
      return true;
    }
    poseTap.current = now;
    const p0 = poses.get(poseBook.id) ?? { turn: 0, tilt: 0 };
    const sl = featureSet || current > 0 ? slideAt(current) : { books: shareBooks, opts: { ...opts, layout, footer }, tint: opts.bg === 'cover' ? coverColor(tintImg) : null };
    const sb = sl.books.find(b => b.img && !b.decor) ?? null;
    const base = baseCanvas();
    const spot = sb ? renderFeatureBase(base, sb, sl.opts, sl.tint) : null;
    poseDrag.current = { x: e.clientX, y: e.clientY, id: e.pointerId, book: poseBook.id, turn: p0.turn, tilt: p0.tilt, raf: 0,
      base: spot ? base : null, spot, sb, wear: sl.opts.wear };
    e.currentTarget.setPointerCapture(e.pointerId);
    return true;
  };
  const onPoseMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pn = pinch.current;
    if (pn) {
      const f = pn.a.id === e.pointerId ? pn.a : pn.b.id === e.pointerId ? pn.b : null;
      if (!f) return;
      f.x = e.clientX; f.y = e.clientY;
      pn.zoom = Math.max(0.4, Math.min(2.5, pn.z0 * Math.hypot(pn.a.x - pn.b.x, pn.a.y - pn.b.y) / pn.d0));
      if (pn.raf) return;
      pn.raf = requestAnimationFrame(() => {
        pn.raf = 0;
        const c = canvasRef.current, sd = stackDrag.current;
        if (!c || pinch.current !== pn) return;
        renderShare(c, shareBooks, { ...opts, layout, footer, stackTurn: sd?.turn ?? opts.stackTurn, stackTilt: sd?.tilt ?? opts.stackTilt, stackZoom: pn.zoom }, opts.bg === 'cover' ? coverColor(tintImg) : null);
      });
      return;
    }
    const sd = stackDrag.current;
    if (sd && sd.id === e.pointerId) {
      const dx = e.clientX - sd.x, dy = e.clientY - sd.y;
      sd.x = e.clientX; sd.y = e.clientY;
      if (Math.abs(dx) + Math.abs(dy) > 2) poseTap.current = 0;
      const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
      // Kept within how far the stack may turn from where it starts.
      const v = STACK_VIEW[scenePose];
      sd.turn = clamp(v.turn + sd.turn - dx * POSE_PER_PX, scenePose === 'held' ? 90 : STACK_VIEW.turn) - v.turn;
      sd.tilt = clamp(v.tilt + sd.tilt + dy * POSE_PER_PX, STACK_VIEW.tilt) - v.tilt;
      if (sd.raf) return;
      sd.raf = requestAnimationFrame(() => {
        sd.raf = 0;
        const c = canvasRef.current;
        if (!c || stackDrag.current !== sd) return;
        const base = baseRef.current;
        if (!sd.spot || !base || base.width !== c.width || base.height !== c.height) {
          renderShare(c, shareBooks, { ...opts, layout, footer, stackTurn: sd.turn, stackTilt: sd.tilt }, opts.bg === 'cover' ? coverColor(tintImg) : null);
          return;
        }
        const ctx = c.getContext('2d')!;
        // Puts back the slide where the stack was last frame, then draws it anew.
        const r = sd.last ?? { x: 0, y: 0, w: c.width, h: c.height };
        const x0 = Math.max(0, Math.floor(r.x)), y0 = Math.max(0, Math.floor(r.y));
        const x1 = Math.min(c.width, Math.ceil(r.x + r.w)), y1 = Math.min(c.height, Math.ceil(r.y + r.h));
        if (x1 > x0 && y1 > y0) ctx.drawImage(base, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
        sd.last = drawStackAt(ctx, sd.spot, stackView(sd.spot.pose, sd.turn, sd.tilt));
      });
      return;
    }
    const d = poseDrag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    d.x = e.clientX; d.y = e.clientY;
    if (Math.abs(dx) + Math.abs(dy) > 2) poseTap.current = 0;
    const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
    d.turn = clamp(d.turn - dx * POSE_PER_PX, POSE_TURN);
    d.tilt = clamp(d.tilt + dy * POSE_PER_PX, POSE_TILT);
    if (!d.base || !d.spot || !d.sb?.img) return;
    if (d.raf) return;
    d.raf = requestAnimationFrame(() => {
      d.raf = 0;
      const c = canvasRef.current;
      if (!c || poseDrag.current !== d || !d.base || !d.spot || !d.sb?.img) return;
      const ctx = c.getContext('2d')!;
      const a = bookArea(d.spot, d.base.width, d.base.height);
      ctx.drawImage(d.base, a.x, a.y, a.w, a.h, a.x, a.y, a.w, a.h);
      const b = d.sb;
      drawBook3D(ctx, b.img!, d.spot.x, d.spot.y, d.spot.w, d.spot.h, d.turn,
        { tilt: d.tilt, pages: b.pages, title: b.title, author: b.author, synopsis: backTextOf(b), shadow: d.spot.shadow, wear: d.wear });
    });
  };
  const onPoseUp = () => {
    const sd = stackDrag.current, pn = pinch.current;
    if (sd || pn) {
      // Lifting either finger ends the pinch and the turn together.
      stackDrag.current = null; pinch.current = null;
      if (sd?.raf) cancelAnimationFrame(sd.raf);
      if (pn?.raf) cancelAnimationFrame(pn.raf);
      setOpts(prev => ({ ...prev, ...(sd ? { stackTurn: sd.turn, stackTilt: sd.tilt } : {}), ...(pn ? { stackZoom: pn.zoom } : {}) }));
      return;
    }
    const d = poseDrag.current;
    poseDrag.current = null;
    if (!d) return;
    if (d.raf) cancelAnimationFrame(d.raf);
    const p0 = poses.get(d.book);
    if ((p0?.turn ?? 0) === d.turn && (p0?.tilt ?? 0) === d.tilt) return;
    setPoses(prev => { const next = new Map(prev); next.set(d.book, { turn: d.turn, tilt: d.tilt }); return next; });
  };
  // Phones: a touch that starts on the book mustn't scroll the page.
  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !poseBook) return;
    const stop = (e: TouchEvent) => { const t = e.touches[0]; if (t && onBook(c, t.clientX, t.clientY)) e.preventDefault(); };
    c.addEventListener('touchstart', stop, { passive: false });
    return () => c.removeEventListener('touchstart', stop);
  });
  // With your photo behind, dragging the book turns it and dragging anywhere
  // else moves the photo.
  const onCanvasDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (onPoseDown(e)) return;
    if (photoOn) return onPhotoDown(e);
    if (swipeOn) onSwipeDown(e);
  };
  const onCanvasMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (drag.current) return onPhotoMove(e);
    onPoseMove(e);
  };
  const onCanvasUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (drag.current) return onPhotoUp();
    if (poseDrag.current || stackDrag.current || pinch.current) return onPoseUp();
    if (swipeOn) onSwipeUp(e);
  };
  const onCanvasCancel = () => { if (drag.current) return onPhotoUp(); onPoseUp(); onSwipeCancel(); };

  const stackFonts = (
    <>
      <FontTiles label="Title" value={opts.stackTitleFont} onChange={v => set('stackTitleFont', v)} heading caption />
      <FontTiles label="Author" value={opts.stackAuthorFont} onChange={v => set('stackAuthorFont', v)} caption />
    </>
  );

  // Zoom, blur and brightness for your photo, wherever it's the background.
  const photoControls = (
    <div style={{ marginTop: 12 }}>
      <Slider label="Zoom" value={opts.photoZoom} min={100} max={300} onChange={v => set('photoZoom', v)} />
      <Slider label="Blur" value={opts.photoBlur} min={0} max={100} onChange={v => set('photoBlur', v)} />
      <Slider label="Brightness" value={opts.photoLight} min={-100} max={100} onChange={v => set('photoLight', v)} />
      <div style={{ fontSize: 12, color: 'var(--ui-muted)', marginTop: 6, lineHeight: 1.4 }}>Drag the preview to position it; double-tap to center. Tap Photo again to pick another. Your photo stays on this device.</div>
    </div>
  );

  const tintIndex = Math.max(0, order.findIndex(b => b.id === tintId));
  const tintBook = order[tintIndex];
  const tintImg = tintBook ? imgs.get(tintBook.id) ?? null : null;
  const stepTint = (d: number) => {
    if (!order.length) return;
    setTintId(order[(tintIndex + d + order.length) % order.length].id);
  };

  // Redraw whenever anything changes. A change of layout, order, alignment or
  // titles glides the covers to their new places; anything else redraws at once.
  const lastDrawn = useRef<{ books: ShareBook[]; opts: ShareOptions; tint: string } | null>(null);
  const stopMorph = useRef<(() => void) | null>(null);
  // A layout effect, so a size change never paints an empty canvas first.
  // Stops the twirl straight away, before a still is drawn over it.
  const stopTwirl = useRef<(() => void) | null>(null);
  const lastVideo = useRef(false);
  useLayoutEffect(() => {
    if (busy || !fontsReady || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const stopT = () => { stopTwirl.current?.(); stopTwirl.current = null; };
    // Turning Animation off (or on) always redraws the still.
    if (lastVideo.current !== videoOn) { lastVideo.current = videoOn; lastDrawn.current = null; }
    const tint = opts.bg === 'cover' ? coverColor(tintImg) : null;
    const next = { ...opts, layout, footer };
    if (featureSet || current > 0) {
      // A feature slide: drawn straight away (no glide).
      stopMorph.current?.();
      stopMorph.current = null;
      lastDrawn.current = null;
      stopT();
      const s = slideAt(current);
      canvas.style.aspectRatio = `${SIZES[next.size].w} / ${SIZES[next.size].h}`;
      renderShare(canvas, s.books, s.opts, s.tint);
      blobRef.current = null;
      return;
    }
    const prev = lastDrawn.current;
    const same = (a: ShareBook[], b: ShareBook[]) => a.length === b.length && a.every((x, i) => x.img === b[i].img && x.title === b[i].title && x.author === b[i].author && x.year === b[i].year && x.synopsis === b[i].synopsis && x.blurb === b[i].blurb && x.rating === b[i].rating && x.pages === b[i].pages && x.quote === b[i].quote);
    // Nothing that shows has changed (a re-render): leave the canvas, and any
    // glide in progress, alone.
    const posed = (a: ShareBook[], b: ShareBook[]) => a.length === b.length && a.every((x, i) => (x.pose?.turn ?? 0) === (b[i].pose?.turn ?? 0) && (x.pose?.tilt ?? 0) === (b[i].pose?.tilt ?? 0));
    if (prev && JSON.stringify(prev.opts) === JSON.stringify(next) && prev.tint === String(tint) && same(prev.books, shareBooks) && posed(prev.books, shareBooks)) return;
    lastDrawn.current = { books: shareBooks, opts: next, tint: String(tint) };
    stopT();
    stopMorph.current?.();
    stopMorph.current = null;
    const saveBlob = () => { blobRef.current = null; canvas.toBlob(b => { blobRef.current = b; }, 'image/jpeg', 0.92); };
    const moved = prev && prev.opts.bg === next.bg && (
      prev.opts.size !== next.size || prev.opts.layout !== next.layout || prev.opts.align !== next.align || prev.opts.titles !== next.titles || prev.opts.shelfCard !== next.shelfCard || prev.opts.ratings !== next.ratings
      || !same(prev.books, shareBooks));
    // While the twirl plays, it takes over the canvas, so no glide.
    if (!moved || videoOn || is3D(prev?.opts.layout) || is3D(next.layout) || (prev && !posed(prev.books, shareBooks)) || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      canvas.style.aspectRatio = `${SIZES[next.size].w} / ${SIZES[next.size].h}`;
      renderShare(canvas, shareBooks, next, tint);
      saveBlob();
      return;
    }
    blobRef.current = null;
    stopMorph.current = morphShare(canvas, prev!.books, prev!.opts, shareBooks, next, tint, 480, () => { stopMorph.current = null; saveBlob(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, fontsReady, fontTick, order, opts, footer, imgs, worn, tintImg, current, carouselOn, carousel, poses, videoOn, quotes]);
  useEffect(() => () => stopMorph.current?.(), []);

  // A made video goes stale when anything on the slide changes.
  useEffect(() => { setVideoFiles(null); }, [fontTick, videoOn, order, opts, footer, imgs, worn, tintImg, poses, carousel, quotes]);
  // The preview plays the twirl while Video is on: the slide is drawn once
  // without its book, then each frame draws only the turning book over it.
  useEffect(() => {
    // Paused while videos are made: the preview and the export share the
    // graphics card, and with different books on each they kept swapping
    // their pictures in and out of its memory, every frame.
    if (!videoOn || making || busy || !fontsReady || !canvasRef.current) return;
    const canvas = canvasRef.current;
    // The slide on screen; only a feature slide twirls.
    const sl = carouselOn ? slideAt(current) : { books: shareBooks, opts: { ...opts, layout, footer }, tint: opts.bg === 'cover' ? coverColor(tintImg) : null };
    if (sl.opts.layout !== 'feature' || sl.books.length !== 1) return;
    const book = sl.books[0];
    if (!book.img || book.decor) return;
    const tint = sl.tint, wear = sl.opts.wear;
    const base = baseCanvas();
    const spot = renderFeatureBase(base, book, sl.opts, tint);
    if (!spot) return;
    stopMorph.current?.(); stopMorph.current = null;
    // A glide stopped part way leaves the canvas at an in-between size; the
    // twirl is drawn at the slide's own.
    if (canvas.width !== base.width || canvas.height !== base.height) { canvas.width = base.width; canvas.height = base.height; }
    canvas.style.aspectRatio = `${base.width} / ${base.height}`;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(base, 0, 0);
    const area = bookArea(spot, base.width, base.height);
    const t0 = performance.now();
    let raf = 0, last = -1;
    const tick = (now: number) => {
      const t = ((now - t0) / 1000) % TWIRL.seconds;
      const f = Math.floor(t * 30);
      if (f !== last) {
        last = f;
        ctx.drawImage(base, area.x, area.y, area.w, area.h, area.x, area.y, area.w, area.h);
        drawBook3D(ctx, book.img!, spot.x, spot.y, spot.w, spot.h, (book.pose?.turn ?? 0) + TWIRL.angle(t), { tilt: book.pose?.tilt ?? 0, pages: book.pages, title: book.title, author: book.author, synopsis: backTextOf(book), shadow: spot.shadow, wear });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    // The still is drawn by the redraw above (on a slide change, or Animation
    // turned off), which stops this first. Drawing it here, after that, put
    // this slide's book over whichever slide came next.
    const stop = () => cancelAnimationFrame(raf);
    stopTwirl.current = stop;
    return () => { stop(); if (stopTwirl.current === stop) stopTwirl.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoOn, making, busy, fontsReady, fontTick, order, opts, footer, imgs, worn, tintImg, poses, current, carouselOn, carousel, quotes]);

  // Makes the MP4 on this device. Sharing needs a fresh tap (the share sheet
  // won't open long after one), so the button then becomes Share video.
  // Tapping the button again while it's making stops it.
  const videoAbort = useRef<AbortController | null>(null);
  useEffect(() => () => videoAbort.current?.abort(), []);
  const makeVideo = async () => {
    if (videoProgress !== null) { videoAbort.current?.abort(); return; }
    if (!videoOn) return;
    const ac = new AbortController();
    videoAbort.current = ac;
    setVideoProgress(0);
    try {
      const v = await import('./video');
      const o = { ...opts, layout, footer };
      if (!(await v.canMakeVideo(o))) { toast('This browser can\u2019t make videos. Try Safari or Chrome.'); return; }
      if (!carouselOn) {
        const tint = opts.bg === 'cover' ? coverColor(tintImg) : null;
        const blob = await v.makeFeatureVideo(shareBooks[0], o, tint, f => setVideoProgress(f), 'avc', ac.signal);
        setVideoFiles([new File([blob], `bookshelf-${opts.size}.mp4`, { type: 'video/mp4' })]);
        return;
      }
      // A carousel: one video per feature slide, made one after another so a
      // phone never holds more than one in the making; other slides as images.
      const moving = (i: number) => { const sl = slideAt(i); return sl.opts.layout === 'feature' && sl.books.length === 1 && !!sl.books[0].img && !sl.books[0].decor; };
      const n = Array.from({ length: slideCount }, (_, i) => moving(i)).filter(Boolean).length;
      const files: File[] = [];
      let done = 0;
      for (let i = 0; i < slideCount; i++) {
        if (ac.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
        const name = `bookshelf-${opts.size}-${i + 1}`;
        if (moving(i)) {
          const sl = slideAt(i);
          setVideoStep([done + 1, n]);
          const blob = await v.makeFeatureVideo(sl.books[0], sl.opts, sl.tint, f => setVideoProgress((done + f) / n), 'avc', ac.signal);
          files.push(new File([blob], `${name}.mp4`, { type: 'video/mp4' }));
          done++;
        } else {
          const blob = await slideBlob(i);
          if (blob) files.push(new File([blob], `${name}.jpg`, { type: 'image/jpeg' }));
        }
      }
      setVideoFiles(files);
    } catch (e: any) {
      if (e?.name !== 'AbortError') toast(`Couldn\u2019t make the video (${e?.message || 'unknown error'}).`);
    } finally {
      if (videoAbort.current === ac) videoAbort.current = null;
      setVideoProgress(null); setVideoStep(null);
    }
  };
  // One video goes straight to the share sheet (or downloads). A carousel's
  // files share together on a phone; elsewhere they open in the files screen.
  const shareVideo = async () => {
    if (!videoFiles?.length) return;
    if (videoFiles.length > 1 && !canShareFiles) { setOutputs(videoFiles.map(file => ({ file, url: URL.createObjectURL(file) }))); return; }
    if (navigator.canShare?.({ files: videoFiles })) {
      try { await navigator.share({ files: videoFiles }); return; }
      catch (e: any) { if (e?.name === 'AbortError') return; }
    }
    if (videoFiles.length > 1) { setOutputs(videoFiles.map(file => ({ file, url: URL.createObjectURL(file) }))); return; }
    downloadFile(videoFiles[0], videoFiles[0].name);
  };

  // What slide i shows: 0 is the main image, then one feature per book.
  function slideAt(i: number): { books: ShareBook[]; opts: ShareOptions; tint: [number, number, number] | null } {
    const main = { ...opts, layout, footer };
    if (featureSet) {
      // Every slide is a feature with the main options. The heading goes on
      // the first; Cover takes each book's own color.
      const sb = shareBooks[order.indexOf(features[i])];
      return {
        books: [sb],
        opts: { ...main, layout: 'feature', heading: i === 0 ? opts.heading : '' },
        tint: opts.bg === 'cover' ? coverColor(sb.img) : null,
      };
    }
    const mainTint = opts.bg === 'cover' ? coverColor(tintImg) : null;
    if (i === 0) return { books: shareBooks, opts: main, tint: mainTint };
    const b = features[i - 1];
    const sb = shareBooks[order.indexOf(b)];
    // A picked color is drawn like a cover color: the text turns light or
    // dark to suit it.
    const fb = carousel.bg;
    const tint = fb === 'cover' ? coverColor(sb.img) : null;
    return {
      books: [sb],
      opts: { ...main, layout: 'feature', heading: '', bg: fb, custom: carousel.custom },
      tint,
    };
  }

  const slideBlob = (i: number) => new Promise<Blob | null>(resolve => {
    const c = document.createElement('canvas');
    const s = slideAt(i);
    renderShare(c, s.books, s.opts, s.tint);
    c.toBlob(b => { c.width = c.height = 0; resolve(b); }, 'image/jpeg', 0.92);
  });

  // Every slide, in order, as files.
  const allFiles = async (): Promise<File[]> => {
    const files: File[] = [];
    for (let i = 0; i < slideCount; i++) {
      const blob = await slideBlob(i);
      if (blob) files.push(new File([blob], `bookshelf-${opts.size}-${i + 1}.jpg`, { type: 'image/jpeg' }));
    }
    return files;
  };

  const downloadFile = (blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const getBlob = async () => blobRef.current
    || await new Promise<Blob | null>(r => canvasRef.current ? canvasRef.current.toBlob(r, 'image/jpeg', 0.92) : r(null));

  const fileName = () => `bookshelf-${opts.size}.jpg`;

  // A carousel opens a sheet with every image and a Save button for each.
  const openOutputs = async () => {
    setExporting(true);
    const files = await allFiles();
    setExporting(false);
    setOutputs(files.map(file => ({ file, url: URL.createObjectURL(file) })));
  };
  const closeOutputs = () => {
    outputs?.forEach(o => URL.revokeObjectURL(o.url));
    setOutputs(null);
  };
  // One image: the share sheet where there is one (Save Image on an
  // iPhone), otherwise a download.
  const saveOne = async (file: File) => {
    if (canShareFiles) {
      try { await navigator.share({ files: [file] }); return; }
      catch (e: any) { if (e?.name === 'AbortError') return; }
    }
    downloadFile(file, file.name);
  };
  // Several images: share them all from the title bar, without opening the
  // images screen. Makes the files first, like openOutputs does.
  const shareAllImages = async () => {
    setExporting(true);
    const files = await allFiles();
    setExporting(false);
    if (!files.length) return;
    try { await navigator.share({ files }); }
    catch (e: any) { if (e?.name !== 'AbortError') toast('Couldn\u2019t open sharing. Save them from the images screen instead.'); }
  };
  // All of them at once as one zip, in slide order.
  const zipAll = () => {
    if (!outputs) return;
    Promise.all(outputs.map(async o => [o.file.name, new Uint8Array(await o.file.arrayBuffer())] as const)).then(list => {
      downloadFile(new Blob([zipSync(Object.fromEntries(list), { level: 0 })], { type: 'application/zip' }), `bookshelf-carousel-${opts.size}.zip`);
    });
  };

  const download = async () => {
    const blob = await getBlob();
    if (!blob) return;
    downloadFile(blob, fileName());
  };

  const canShareFiles = typeof navigator !== 'undefined' && !!navigator.canShare
    && navigator.canShare({ files: [new File([new Blob()], 'x.jpg', { type: 'image/jpeg' })] });

  const share = async () => {
    const blob = await getBlob();
    if (!blob) return;
    const files = [new File([blob], fileName(), { type: 'image/jpeg' })];
    try { await navigator.share({ files }); }
    catch (e: any) { if (e?.name !== 'AbortError') { toast('Couldn\u2019t open sharing, so the image was downloaded.'); download(); } }
  };

  // Drag to reorder in the book strip; a tap (pressed and released without
  // moving) opens a book to edit it for this image instead.
  const dragIdx = useRef<number | null>(null);
  const stripStart = useRef<{ x: number; y: number } | null>(null);
  const stripDragged = useRef(false);
  const onStripDown = (i: number) => (e: React.PointerEvent) => {
    dragIdx.current = i;
    stripStart.current = { x: e.clientX, y: e.clientY };
    stripDragged.current = false;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onStripMove = (e: React.PointerEvent) => {
    if (dragIdx.current === null) return;
    const st = stripStart.current;
    if (st && Math.hypot(e.clientX - st.x, e.clientY - st.y) > 8) stripDragged.current = true;
    if (!stripDragged.current) return;
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-strip]') as HTMLElement | null;
    const to = el ? Number(el.dataset.strip) : -1;
    const from = dragIdx.current;
    if (to < 0 || to === from) return;
    setOrder(prev => { const next = [...prev]; const [m] = next.splice(from, 1); next.splice(to, 0, m); return next; });
    dragIdx.current = to;
  };
  const onStripCancel = () => {
    dragIdx.current = null;
    stripStart.current = null;
    stripDragged.current = false;
  };
  const onStripUp = (i: number) => () => {
    const wasDrag = stripDragged.current;
    onStripCancel();
    const b = order[i];
    if (!wasDrag && b && !isDecor(b)) setEditing(b);
  };
  const removeBook = (id: string) => {
    const gone = order.find(b => b.id === id);
    if (gone?.coverUrl?.startsWith('blob:')) URL.revokeObjectURL(gone.coverUrl);
    sessionEdits.delete(id);
    // A book added just for sharing is gone for good, and its quote with it.
    if (isTemp(gone)) { forgetQuotes([id]); setQuotes(loadQuotes()); }
    setOrder(prev => prev.filter(b => b.id !== id));
  };
  // An edit changes the book in place (same id, same spot) for this image
  // only. Shelf books keep their edit for the visit; your shelf never sees it.
  const saveEdit = (saved: Book) => {
    const old = order.find(b => b.id === saved.id);
    if (old && old.coverUrl !== saved.coverUrl) {
      // The cover changed: drop the old picture so the new one loads.
      requested.current.delete(saved.id);
      setImgs(prev => { const next = new Map(prev); next.delete(saved.id); return next; });
      setWorn(prev => { const next = new Map(prev); [...next.keys()].filter(k => k.startsWith(`${saved.id}|`)).forEach(k => next.delete(k)); return next; });
      if (old.coverUrl?.startsWith('blob:')) URL.revokeObjectURL(old.coverUrl);
    }
    if (!isTemp(saved)) sessionEdits.set(saved.id, saved);
    setOrder(prev => prev.map(b => b.id === saved.id ? saved : b));
    setEditing(null);
  };
  const addItem = (b: Book) => setOrder(prev => prev.length < MAX_ITEMS ? [...prev, b] : prev);
  const close = () => {
    sessionExtras = order.filter(isTemp);
    onClose(order.filter(b => !isTemp(b)));
  };

  const size = SIZES[opts.size];

  return (
    <div className="share-studio" style={{
      position: 'fixed', inset: 0, zIndex: 10001, background: 'var(--ui-bg)', display: 'flex', flexDirection: 'column',
      fontFamily: SANS, color: 'var(--ui-text)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', paddingTop: 'max(10px, env(safe-area-inset-top))', background: 'var(--ui-surface)', borderBottom: '1px solid var(--ui-border)' }}>
        <button onClick={close} style={btn(true)} aria-label="Back to picking books"><ChevronLeft size={16} /></button>
        <span style={{ fontWeight: 600, fontSize: '0.95rem' }}>Share Studio</span>
        <span style={{ fontSize: '0.75rem', color: 'var(--ui-muted)' }}>{order.length} {order.length === 1 ? 'book' : 'books'}</span>
        <div style={{ flex: 1 }} />
        {canShareFiles && !carouselOn && !videoOn && <button onClick={download} style={btn(true)} title="Download"><Download size={15} /></button>}
        {videoOn && (
          <button onClick={videoFiles ? shareVideo : makeVideo} style={{ ...btn(false), ...(busy || fontsPending || videoProgress !== null ? { opacity: 0.6 } : {}) }} disabled={busy || fontsPending}>
            {videoProgress !== null ? (videoStep && videoStep[1] > 1 ? `Making video ${videoStep[0]} of ${videoStep[1]}` : `Making video ${Math.round(videoProgress * 100)}%`)
              : videoFiles ? (canShareFiles ? <><Share2 size={14} /> {carouselOn ? `Share ${videoFiles.length} slides` : 'Share video'}</> : <><Download size={14} /> {carouselOn ? `Save ${videoFiles.length} slides` : 'Save video'}</>)
              : carouselOn ? 'Make videos' : 'Make video'}
          </button>
        )}
        {canShareFiles && carouselOn && !videoOn && <button onClick={openOutputs} style={{ ...btn(true), ...(busy || exporting || fontsPending || !order.length ? { opacity: 0.5 } : {}) }} disabled={busy || exporting || fontsPending || !order.length} title="Save" aria-label="Save images"><Download size={15} /></button>}
        {canShareFiles && carouselOn && videoOn && videoFiles && <button onClick={() => setOutputs(videoFiles.map(file => ({ file, url: URL.createObjectURL(file) })))} style={btn(true)} title="Save" aria-label="Save slides"><Download size={15} /></button>}
        {!videoOn && <button onClick={carouselOn ? (canShareFiles ? shareAllImages : openOutputs) : canShareFiles ? share : download} style={{ ...btn(false), ...(busy || exporting || fontsPending || !order.length ? { opacity: 0.5 } : {}) }} disabled={busy || exporting || fontsPending || !order.length}>
          {carouselOn
            ? (canShareFiles ? <><Share2 size={14} /> Share {slideCount} images</> : <><Download size={14} /> Save {slideCount} images</>)
            : canShareFiles ? <><Share2 size={14} /> Share</> : <><Download size={14} /> Download</>}
        </button>}
      </div>

      <div className="share-body" style={{ flex: 1, overflow: 'auto', display: 'flex', flexWrap: 'wrap', gap: 20, padding: 16, justifyContent: 'center', alignItems: 'flex-start' }}>
        <div className="share-preview" style={{ flex: '1 1 360px', display: 'flex', justifyContent: 'center', alignItems: 'center', alignSelf: 'flex-start', height: '100%', minHeight: 0, position: 'sticky', top: 0 }}>
          {/* Full width, centering the canvas itself: Safari can keep a
              shrink-to-fit wrapper at an old width when the image's shape
              changes, which left the preview stuck to the left. */}
          <div style={{ position: 'relative', lineHeight: 0, width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <canvas ref={canvasRef} width={size.w} height={size.h}
              onPointerDown={onCanvasDown} onPointerMove={onCanvasMove} onPointerUp={onCanvasUp} onPointerCancel={onCanvasCancel}
              style={{ display: 'block', maxWidth: '100%', maxHeight: 'min(74vh, 900px)', width: 'auto', height: 'auto', aspectRatio: `${size.w} / ${size.h}`, borderRadius: 6, boxShadow: '0 8px 30px rgba(0,0,0,0.12)', background: 'var(--ui-surface)',
                ...(photoOn ? { cursor: drag.current ? 'grabbing' : 'grab', touchAction: 'none' } : swipeOn || poseBook ? { cursor: 'grab', touchAction: 'pan-y' } : {}) }} />
            {busy && <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, color: 'var(--ui-muted)', lineHeight: 1.4 }}>Loading covers…</div>}
            {!busy && !order.length && <button onClick={() => setAdding(true)} aria-label="Add a book" style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', lineHeight: 0 }}>
              <span style={{ fontSize: 13, color: 'var(--ui-muted)', lineHeight: 1.4 }}>Add a book to begin</span>
              <Plus size={20} style={{ color: 'var(--ui-muted)' }} />
            </button>}
            {slideCount > 1 && (
              <div className="share-slides" style={{ alignSelf: 'stretch', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 10, lineHeight: 1 }}>
                <button onClick={() => setSlide((current - 1 + slideCount) % slideCount)} style={navBtn} aria-label="Previous slide"><ChevronLeft size={16} /></button>
                {Array.from({ length: slideCount }, (_, i) => (
                  <button key={i} onClick={() => setSlide(i)} aria-label={`Slide ${i + 1}`} style={{ width: 22, height: 32, border: 'none', background: 'none', padding: 0, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <span style={{ width: 7, height: 7, borderRadius: 4, background: i === current ? 'var(--ui-ink)' : 'var(--ui-dot)' }} />
                  </button>
                ))}
                <button onClick={() => setSlide((current + 1) % slideCount)} style={navBtn} aria-label="Next slide"><ChevronRight size={16} /></button>
              </div>
            )}
          </div>
        </div>

        <div className="share-controls" style={{ flex: '1 1 300px', maxWidth: 420, display: 'flex', flexDirection: 'column', gap: 16, paddingBottom: 'env(safe-area-inset-bottom)' }}>
          <Section label="Books" hint={!order.length ? undefined : order.length > 1 ? 'Tap to edit \u00b7 Drag to reorder' : 'Tap to edit'}>
            {/* The books catch every touch for reordering, so the strip keeps a
                band above and below them where a swipe scrolls it instead. */}
            <div style={{ display: 'flex', gap: 8, overflowX: 'auto', padding: '18px 8px 18px 2px', margin: '-4px 0 -6px' }}>
              {order.map((b, i) => (
                <div key={b.id} data-strip={i}
                  onPointerDown={onStripDown(i)} onPointerMove={onStripMove} onPointerUp={onStripUp(i)} onPointerCancel={onStripCancel}
                  style={{ position: 'relative', flexShrink: 0, width: 54, touchAction: 'none', cursor: order.length > 1 ? 'grab' : 'default', userSelect: 'none',
                    ...(isTemp(b) ? { outline: '1.5px dashed var(--ui-muted)', outlineOffset: 3, borderRadius: 3 } : {}) }}>
                  {isDecor(b) ? (
                    // A decoration at its size next to a paperback, standing on the bottom.
                    <div style={{ width: 54, height: 80, borderRadius: 3, overflow: 'hidden', background: 'var(--ui-fill2)', boxShadow: 'inset 0 0 0 1px rgba(0,0,0,0.06)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
                      {imgs.get(b.id) && <img src={imgs.get(b.id)!.src} alt="" draggable={false} style={{ height: `${(decorHeight(b) ?? 0.5) * 100}%`, maxWidth: '100%', objectFit: 'contain', objectPosition: 'bottom', display: 'block', pointerEvents: 'none' }} />}
                    </div>
                  ) : (
                    <div style={{ width: 54, height: 80, borderRadius: 3, overflow: 'hidden', background: 'var(--ui-ph)', boxShadow: '0 1px 3px rgba(0,0,0,0.15)' }}>
                      {imgs.get(b.id) && <img src={imgs.get(b.id)!.src} alt="" draggable={false} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', pointerEvents: 'none' }} />}
                    </div>
                  )}
                  {/* Books are removed from their edit sheet (tapping a cover opens
                      it, and a corner X was too easy to hit by accident).
                      Decorations have nothing to edit, so they keep the X. */}
                  {isDecor(b) && (
                    <button onPointerDown={e => e.stopPropagation()} onClick={() => removeBook(b.id)} aria-label={`Remove ${b.title}`}
                      style={{ position: 'absolute', top: -6, right: -6, width: 22, height: 22, borderRadius: 11, border: 'none', background: 'var(--ui-ink)', color: 'var(--ui-on-ink)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, cursor: 'pointer' }}>
                      <X size={12} />
                    </button>
                  )}
                  {order.length > 1 && <GripVertical size={12} style={{ position: 'absolute', bottom: 3, left: 3, color: '#fff', filter: 'drop-shadow(0 0 2px rgba(0,0,0,0.8))' }} />}
                </div>
              ))}
              {order.length < MAX_ITEMS && (
                <button onClick={() => setAdding(true)} aria-label="Add just for sharing" title="Add just for sharing"
                  style={{ flexShrink: 0, width: 54, height: 80, borderRadius: 3, border: '1.5px dashed var(--ui-border)', background: 'var(--ui-fill2)', color: 'var(--ui-muted)', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4, fontFamily: 'inherit', fontSize: 10, fontWeight: 600, padding: 0 }}>
                  <Plus size={18} />Add
                </button>
              )}
            </div>
          </Section>

          <Section label="Size">
            <Segmented value={opts.size} onChange={v => set('size', v as ShareSize)}
              items={(Object.keys(SIZES) as ShareSize[]).map(k => ({ value: k, label: SIZES[k].label, sub: SIZES[k].hint }))} />
            <Toggle label="Large text" checked={!!opts.largeText} onChange={v => set('largeText', v)} />
          </Section>

          <Section label="Layout">
            <Segmented value={SHELF_LAYOUTS.includes(layout) ? 'shelves' : layout}
              onChange={v => { set('layout', (v === 'shelves' ? lastShelf.current : v) as ShareLayout); setSlide(0); }}
              items={[
                { value: 'grid', label: 'Grid', disabled: single },
                { value: 'shelves', label: 'Shelf' },
                { value: 'feature', label: 'Feature', disabled: !features.length },
              ]} />
            {SHELF_LAYOUTS.includes(layout) && (
              <Select value={layout} onChange={v => { lastShelf.current = v as ShareLayout; set('layout', v as ShareLayout); setSlide(0); }}
                items={SHELF_LAYOUTS.map(l => l === 'stack'
                  ? { value: l, label: stackOK ? 'Stack' : `Stack (max ${STACK_MAX})`, disabled: !stackOK }
                  : l === 'fan' ? { value: l, label: fanOK ? 'Fan' : `Fan (max ${FAN_MAX})`, disabled: !fanOK }
                  : l === 'stillLife' ? { value: l, label: 'Still Life', disabled: !features.length }
                  : { value: l, label: shelfLabel(l === 'shelf' ? 'vitsoe' : l) })} />
            )}
            {(layout === 'shelf' || layout === 'billy' || layout === 'athenaeum' || layout === 'ledge') && (
              <>
                {/* One card under each book has room for one or the other. */}
                <Toggle label="Show titles and authors" checked={opts.shelfCard === 'titles'} onChange={v => set('shelfCard', v ? 'titles' : 'off')} />
                {anyRated && <Toggle label="Show ratings" checked={opts.shelfCard === 'ratings'} onChange={v => set('shelfCard', v ? 'ratings' : 'off')} />}
              </>
            )}
            {layout === 'grid' && (
              <>
                <Toggle label="Show titles and authors" checked={opts.titles} onChange={v => set('titles', v)} />
                {anyRated && <Toggle label="Show ratings" checked={opts.ratings} onChange={v => set('ratings', v)} />}
              </>
            )}
            {layout === 'stack' && (
              <div style={{ marginTop: 8 }}>
                <Segmented value={opts.stackPose} onChange={v => setMany({ stackPose: v as StackPose, stackTurn: 0, stackTilt: 0, stackZoom: 1 })}
                  items={[{ value: 'held', label: 'Held' }, { value: 'pile', label: 'Pile' }]} />
                <Toggle label="List titles and authors" checked={opts.stackTitles} onChange={v => set('stackTitles', v)} />
                {opts.stackTitles && stackFonts}
              </div>
            )}
            {layout === 'stillLife' && (
              <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <button onClick={() => set('stillLifeMix', opts.stillLifeMix + 1)} style={btn(true)}><Shuffle size={14} /> Shuffle</button>
                <div role="group" aria-label="Light" style={{ display: 'flex', background: 'var(--ui-fill)', borderRadius: 9, padding: '3px 3px 7px', gap: 3 }}>
                  {STILL_LIFE_LIGHTS.map(({ value, label, Icon }) => {
                    const on = opts.stillLifeLight === value;
                    // Window and neon change on a second press, so a card's edge shows
                    // under them, selected or not.
                    const stacked = value === 'window' || value === 'neon';
                    const edge = stacked ? `0 4px 0 -3px var(--ui-fill), 0 7px 0 -3px var(${on ? '--ui-faint' : '--ui-dot'})` : '';
                    return <button key={value} onClick={() => {
                      // Pressing the window again looks out of another one; neon, other colors.
                      if (value === 'window' && opts.stillLifeLight === 'window') set('stillLifeScene', (opts.stillLifeScene + 1) % WINDOW_SCENES);
                      else if (value === 'neon' && opts.stillLifeLight === 'neon') set('stillLifeNeon', (opts.stillLifeNeon + 1) % NEON_SETUPS);
                      else set('stillLifeLight', value);
                    }} aria-label={label} title={label} aria-pressed={on} style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'center', width: 44, height: 30, border: 'none', borderRadius: 7, padding: 0, cursor: 'pointer',
                      color: 'var(--ui-text)', background: on ? 'var(--ui-seg-on)' : stacked ? 'var(--ui-seg-idle)' : 'transparent',
                      boxShadow: [edge, on ? '0 1px 3px rgba(0,0,0,0.12)' : ''].filter(Boolean).join(', ') || 'none',
                    }}><Icon size={16} /></button>;
                  })}
                </div>
              </div>
            )}
            {layout === 'fan' && (
              <div style={{ marginTop: 8 }}>
                <Segmented value={opts.fanPose} onChange={v => setMany({ fanPose: v as FanPose, stackTurn: 0, stackTilt: 0, stackZoom: 1 })}
                  items={[{ value: 'hand', label: 'Hand' }, { value: 'center', label: 'Center' }]} />
                <Toggle label="List titles and authors" checked={opts.stackTitles} onChange={v => set('stackTitles', v)} />
                {opts.stackTitles && stackFonts}
              </div>
            )}
            {(single || featureSet) && (
              <div style={{ fontSize: 12, color: 'var(--ui-muted)', marginTop: 6, lineHeight: 1.4 }}>
                {single ? 'Feature shows one book with its details.'
                  : `Each book gets its own slide, ${slideCount} in all.${features.length < order.length ? ' Decorations are left out.' : ''}`}
              </div>
            )}
          </Section>

          <Section label="Wear">
            <Segmented value={opts.wear} onChange={v => set('wear', v as Wear)} items={WEAR_OPTIONS} />
          </Section>

          <Section label="Heading" hint={featureSet ? 'Optional, on the first image' : 'Optional'}>
            <input value={opts.heading} onChange={e => setOpts(o => ({ ...o, heading: e.target.value }))}
              placeholder="e.g. My favorite books of 2026" style={input} />
            <FontTiles label="Heading font" value={opts.headingFont} onChange={v => set('headingFont', v)} heading />
            {opts.headingFont === 'google' && <Toggle label="Stretch" checked={opts.stretchOn} onChange={v => set('stretchOn', v)} />}
          </Section>

          {layout === 'feature' && (
            <Section label="Feature">
              <Segmented value={opts.align} onChange={v => set('align', v as 'left' | 'center')}
                items={[{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centered' }]} />
              {anyRated && <Toggle label="Show ratings" checked={opts.ratings} onChange={v => set('ratings', v)} />}
              {opts.bg !== 'photo' && <Toggle label="Background pattern" checked={opts.pattern} onChange={v => set('pattern', v)} />}
              {videoOK && <Toggle label="Animation" checked={video} onChange={setVideo} />}
            </Section>
          )}

          <Section label="Background" hint={featureSet ? 'Every image' : carouselOn ? 'First image' : undefined}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', flexWrap: 'wrap' }}>
              {([['paper', '#f3eee6', 'Paper'], ['white', '#ffffff', 'White'], ['dark', '#151515', 'Dark'], ['cover', 'conic-gradient(#d9a441, #b5523b, #3f6e8c, #6b8f5a, #d9a441)', featureSet ? 'Each cover' : 'Cover']] as [ShareBg, string, string][]).map(([v, color, label]) => (
                <button key={v} onClick={() => set('bg', v)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', font: 'inherit', textAlign: 'center' }}>
                  <div style={{ width: 44, height: 44, borderRadius: 22, background: color, border: '1px solid var(--ui-border)', outline: opts.bg === v ? '2px solid var(--ui-ink)' : 'none', outlineOffset: 2 }} />
                  <div style={{ fontSize: 11, color: opts.bg === v ? 'var(--ui-text)' : 'var(--ui-muted)', marginTop: 5 }}>{label}</div>
                </button>
              ))}
              {/* Your own color: tapping the swatch opens the color picker. */}
              <label style={{ cursor: 'pointer', textAlign: 'center', position: 'relative' }} onClick={() => set('bg', 'custom')}>
                <div style={{ width: 44, height: 44, borderRadius: 22, background: opts.custom, border: '1px solid var(--ui-border)', outline: opts.bg === 'custom' ? '2px solid var(--ui-ink)' : 'none', outlineOffset: 2 }} />
                <div style={{ fontSize: 11, color: opts.bg === 'custom' ? 'var(--ui-text)' : 'var(--ui-muted)', marginTop: 5 }}>Custom</div>
                <input type="color" value={opts.custom} aria-label="Custom background color"
                  onChange={e => { set('custom', e.target.value); set('bg', 'custom'); }}
                  style={{ position: 'absolute', top: 0, left: 0, width: 44, height: 44, opacity: 0, cursor: 'pointer', border: 'none', padding: 0 }} />
              </label>
              {photoOK && <PhotoSwatch on={opts.bg === 'photo'} size={44} onPick={() => set('bg', 'photo')} onFile={f => pickPhoto(f)} />}
              {opts.bg === 'cover' && order.length > 1 && !featureSet && (
                // Pages through the chosen books to pick which cover sets the color.
                <div className="share-tint-picker" style={{ display: 'flex', alignItems: 'center', height: 44, marginLeft: 4 }}>
                  <TintArrow dir={-1} onClick={() => stepTint(-1)} />
                  <div title={tintBook?.title} style={{ width: 30, height: 44, borderRadius: 3, overflow: 'hidden', background: 'var(--ui-ph)', boxShadow: '0 1px 3px rgba(0,0,0,0.25)' }}>
                    {tintImg && <img src={tintImg.src} alt={tintBook ? `Color from ${tintBook.title}` : ''} draggable={false} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
                  </div>
                  <TintArrow dir={1} onClick={() => stepTint(1)} />
                </div>
              )}
            </div>
            {photoOK && opts.bg === 'photo' && photoControls}
          </Section>

          {order.length > 1 && features.length > 0 && !featureSet && (
            <Section label="Carousel" hint={carouselOn ? `${slideCount} images` : undefined}>
              <Toggle label="Add a slide for each book" checked={carousel.on} onChange={v => { setCarousel({ on: v }); setSlide(0); }} />
              {carouselOn && (
                <>
                  <div style={{ fontSize: 12, color: 'var(--ui-muted)', margin: '8px 0 10px', lineHeight: 1.4 }}>
                    After this image, each book gets its own feature. Decorations stay in the first one.
                  </div>
                  <Segmented value={opts.align} onChange={v => set('align', v as 'left' | 'center')}
                    items={[{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centered' }]} />
                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--ui-text2)', margin: '14px 0 8px' }}>Feature background</div>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    {([['cover', 'conic-gradient(#d9a441, #b5523b, #3f6e8c, #6b8f5a, #d9a441)', 'Each cover'], ['paper', '#f3eee6', 'Paper'], ['white', '#ffffff', 'White'], ['dark', '#151515', 'Dark']] as [FeatureBg, string, string][]).map(([v, color, label]) => (
                      <button key={v} onClick={() => setCarousel({ bg: v })} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', font: 'inherit', textAlign: 'center' }}>
                        <div style={{ width: 40, height: 40, borderRadius: 20, background: color, border: '1px solid var(--ui-border)', outline: carousel.bg === v ? '2px solid var(--ui-ink)' : 'none', outlineOffset: 2 }} />
                        <div style={{ fontSize: 11, color: carousel.bg === v ? 'var(--ui-text)' : 'var(--ui-muted)', marginTop: 5 }}>{label}</div>
                      </button>
                    ))}
                    {/* Your own color: tapping the swatch opens the color picker. */}
                    <label style={{ cursor: 'pointer', textAlign: 'center', position: 'relative' }} onClick={() => setCarousel({ bg: 'custom' })}>
                      <div style={{ width: 40, height: 40, borderRadius: 20, background: carousel.custom, border: '1px solid var(--ui-border)', outline: carousel.bg === 'custom' ? '2px solid var(--ui-ink)' : 'none', outlineOffset: 2 }} />
                      <div style={{ fontSize: 11, color: carousel.bg === 'custom' ? 'var(--ui-text)' : 'var(--ui-muted)', marginTop: 5 }}>Custom</div>
                      <input type="color" value={carousel.custom} aria-label="Custom feature background color"
                        onChange={e => setCarousel({ bg: 'custom', custom: e.target.value })}
                        style={{ position: 'absolute', top: 0, left: 0, width: 40, height: 40, opacity: 0, cursor: 'pointer', border: 'none', padding: 0 }} />
                    </label>
                    <PhotoSwatch on={carousel.bg === 'photo'} size={40} onPick={() => setCarousel({ bg: 'photo' })} onFile={f => pickPhoto(f, true)} />
                  </div>
                  {carousel.bg === 'photo' && hasSharePhoto() && photoControls}
                  {anyRated && <Toggle label="Show ratings" checked={opts.ratings} onChange={v => set('ratings', v)} />}
                  {carousel.bg !== 'photo' && <Toggle label="Background pattern" checked={opts.pattern} onChange={v => set('pattern', v)} />}
                  {videoOK && <Toggle label="Animation" checked={video} onChange={setVideo} />}
                </>
              )}
            </Section>
          )}

          {(layout === 'feature' || carouselOn) && (
            <Section label="Featured Text">
              <Segmented value={opts.featured}
                onChange={v => { set('featured', v as FeaturedText); if (v === 'quote' && carouselOn && !featureSet && current === 0) setSlide(1); }}
                items={[{ value: 'off', label: 'Off' }, { value: 'synopsis', label: 'Synopsis' }, { value: 'quote', label: 'Quote' }]} />
              {opts.featured === 'synopsis' && <FontTiles label="Synopsis font" value={opts.synopsisFont} onChange={v => set('synopsisFont', v)} />}
              {opts.featured === 'quote' && (
                <>
                  <FontTiles label="Quote font" value={opts.quoteFont} onChange={v => set('quoteFont', v)} />
                  <div style={{ marginTop: 10 }}>
                    <Segmented value={opts.quoteStyle} onChange={v => set('quoteStyle', v as QuoteStyle)}
                      items={[{ value: 'mark', label: 'Quote mark' }, { value: 'dropcap', label: 'Drop cap' }, { value: 'pull', label: 'Pull quote' }]} />
                  </div>
                  {quoteBook ? (
                    <>
                      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, margin: '14px 0 6px' }}>
                        <span style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{quoteBook.title}</span>
                        {slideCount > 1 && <span style={{ fontSize: 12, color: 'var(--ui-faint)', flexShrink: 0 }}>{featureSet ? current + 1 : current} of {features.length}</span>}
                      </div>
                      <textarea key={quoteBook.id} value={quotes[quoteBook.id] ?? ''} onChange={e => setQuote(quoteBook.id, e.target.value)}
                        rows={4} placeholder="A line or two from the book" style={{ ...input, resize: 'vertical', lineHeight: 1.45 }} />
                      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                        <label style={{ ...btn(true), position: 'relative' }}>
                          <Camera size={14} /> Camera
                          <input type="file" accept="image/*" capture="environment" aria-label="Take a photo of the page"
                            onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setScan({ file: f, book: quoteBook.id }); }}
                            style={{ position: 'absolute', inset: 0, opacity: 0, width: '100%', cursor: 'pointer' }} />
                        </label>
                        <label style={{ ...btn(true), position: 'relative' }}>
                          <ImageIcon size={14} /> Photo
                          <input type="file" accept="image/*" aria-label="Pick a photo or screenshot of the page"
                            onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setScan({ file: f, book: quoteBook.id }); }}
                            style={{ position: 'absolute', inset: 0, opacity: 0, width: '100%', cursor: 'pointer' }} />
                        </label>
                        <div style={{ flex: 1 }} />
                        {quotes[quoteBook.id] && <button onClick={() => setQuote(quoteBook.id, '')} style={btn(true)}>Clear</button>}
                      </div>
                    </>
                  ) : (
                    <div style={{ fontSize: 12, color: 'var(--ui-muted)', marginTop: 10, lineHeight: 1.4 }}>Swipe to a book to add its quote.</div>
                  )}
                </>
              )}
              <Toggle label="Show title and author" checked={opts.featureTitles} onChange={v => set('featureTitles', v)} />
            </Section>
          )}

          <Section label="Footer">
            <Toggle label="Show footer" checked={opts.footerOn} onChange={v => set('footerOn', v)} />
            {opts.footerOn && (
              <>
                <input value={footer} onChange={e => onFooterChange(e.target.value)} placeholder="Your site or @handle" style={{ ...input, marginTop: 8 }} />
                <div style={{ fontSize: 12, color: 'var(--ui-muted)', marginTop: 6, lineHeight: 1.4 }}>Remembered for next time, and saved with your books when you publish.</div>
              </>
            )}
          </Section>
        </div>
      </div>

      {outputs && (
        <div className="share-outputs" style={{ position: 'fixed', inset: 0, zIndex: 10002, background: 'var(--ui-bg)', display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', paddingTop: 'max(10px, env(safe-area-inset-top))', background: 'var(--ui-surface)', borderBottom: '1px solid var(--ui-border)' }}>
            <button onClick={closeOutputs} style={btn(true)} aria-label="Back to editing"><ChevronLeft size={16} /></button>
            <span style={{ fontWeight: 600, fontSize: '0.95rem' }}>{outputs.length} {outputs.some(o => o.file.type.startsWith('video/')) ? 'slides' : 'images'}</span>
            <div style={{ flex: 1 }} />
            <button onClick={zipAll} style={btn(false)}><Download size={14} /> Download as .zip</button>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: 16, paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>
            <div style={{ fontSize: 13, color: 'var(--ui-muted)', textAlign: 'center', marginBottom: 14, lineHeight: 1.4 }}>
              In carousel order. {canShareFiles ? `Save opens the share sheet, where you can tap ${outputs.some(o => o.file.type.startsWith('video/')) ? 'Save' : 'Save Image'}.` : 'Save downloads it.'} Or get them all as one zip.
            </div>
            <div className="share-outputs-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 16, maxWidth: 1100, margin: '0 auto' }}>
              {outputs.map((o, i) => (
                <div key={o.url} style={{ background: 'var(--ui-surface)', borderRadius: 12, padding: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {o.file.type.startsWith('video/')
                    ? <video src={o.url} muted playsInline loop autoPlay style={{ width: '100%', height: 'auto', display: 'block', borderRadius: 6, boxShadow: '0 2px 10px rgba(0,0,0,0.08)' }} />
                    : <img src={o.url} alt={`Image ${i + 1}`} style={{ width: '100%', height: 'auto', display: 'block', borderRadius: 6, boxShadow: '0 2px 10px rgba(0,0,0,0.08)' }} />}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: 13, color: 'var(--ui-muted)' }}>{i + 1} of {outputs.length}</span>
                    <button onClick={() => saveOne(o.file)} style={btn(false)}><Download size={14} /> Save</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {scan && <QuoteScan file={scan.file} toast={toast}
        onUse={text => { setQuote(scan.book, text); setScan(null); }} onClose={() => setScan(null)} />}
      {adding && <AddForShare gbKey={gbKey} summarize={summarize} onAdd={addItem} onClose={() => setAdding(false)} toast={toast} />}
      {editing && <AddForShare gbKey={gbKey} summarize={summarize} editBook={editing} currentCover={imgs.get(editing.id)?.src} onAdd={addItem} onSave={saveEdit} onDelete={removeBook} onClose={() => setEditing(null)} toast={toast} />}

      <style>{`
        @media (max-width: 700px) {
          /* Preview stays put at the top; the options scroll underneath it. */
          .share-body { flex-direction: column; flex-wrap: nowrap !important; align-items: stretch !important; padding: 0 !important; gap: 0 !important; overflow: hidden !important; }
          .share-preview { position: static !important; flex: none !important; height: auto !important; align-self: stretch !important; padding: 12px; }
          .share-preview canvas { max-height: 42vh !important; }
          .share-controls { max-width: none !important; flex: 1 1 auto !important; min-height: 0; overflow-y: auto; padding: 12px 12px max(16px, env(safe-area-inset-bottom)) !important; gap: 12px !important; }
          .share-studio input, .share-studio select, .share-studio textarea, .share-add input, .share-add textarea:not(.cover-title-input):not(.cover-author-input) { font-size: 16px !important; }
          .share-slides { margin-top: 6px !important; }
          .share-outputs-grid { grid-template-columns: repeat(2, 1fr) !important; gap: 10px !important; }
        }
      `}</style>
    </div>
  );
}

const input: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', padding: '9px 11px', border: '1px solid var(--ui-border)', borderRadius: 8,
  fontSize: 14, fontFamily: 'inherit', background: 'var(--ui-surface)',
};

const navBtn: React.CSSProperties = {
  width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', border: 'none', background: 'none',
  borderRadius: 8, cursor: 'pointer', padding: 0, color: 'var(--ui-text2)',
};

const btn = (secondary: boolean): React.CSSProperties => ({
  display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', minHeight: 34, borderRadius: 8,
  border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 600, fontFamily: 'inherit',
  background: secondary ? 'var(--ui-fill)' : 'var(--ui-ink)', color: secondary ? 'var(--ui-text)' : 'var(--ui-on-ink)',
});

function Section({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div style={{ background: 'var(--ui-surface)', borderRadius: 12, padding: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--ui-text2)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{label}</span>
        {hint && <span style={{ fontSize: 12, color: 'var(--ui-faint)' }}>{hint}</span>}
      </div>
      {children}
    </div>
  );
}

function TintArrow({ dir, onClick }: { dir: 1 | -1; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={dir < 0 ? 'Previous cover' : 'Next cover'}
      style={{ width: 32, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--ui-text2)' }}>
      <svg width="9" height="14" viewBox="0 0 9 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={dir < 0 ? 'M7 1 1 7l6 6' : 'M2 1l6 6-6 6'} />
      </svg>
    </button>
  );
}

// Still Life's lights, in button order.
const STILL_LIFE_LIGHTS = [
  { value: 'lamp', label: 'Low sun', Icon: Sun },
  { value: 'soft', label: 'Soft light', Icon: Cloud },
  { value: 'window', label: 'Window light', Icon: Grid2x2 },
  { value: 'neon', label: 'Neon light', Icon: Palette },
] as const;
// Share layouts that are shelves, in picker order. 'shelf' is Vitsoe.
const SHELF_LAYOUTS: ShareLayout[] = ['shelf', 'billy', 'athenaeum', 'ledge', 'stack', 'fan', 'stillLife'];
// Drawn as one 3D scene, so covers don't glide to and from them.
const is3D = (l?: ShareLayout) => l === 'stack' || l === 'fan' || l === 'stillLife';

// A dropdown under the Shelf tab. A native select under the styling, so
// phones show their own menu.
function Select({ value, onChange, items }: { value: string; onChange: (v: string) => void; items: { value: string; label: string; disabled?: boolean }[] }) {
  return (
    <div style={{ position: 'relative', marginTop: 8 }}>
      <select value={value} onChange={e => onChange(e.target.value)} aria-label="Shelf"
        style={{ appearance: 'none', WebkitAppearance: 'none', width: '100%', border: 'none', borderRadius: 9, background: 'var(--ui-fill)', color: 'var(--ui-text)', fontFamily: 'inherit', fontSize: 14, fontWeight: 600, padding: '9px 34px 9px 12px', minHeight: 40, cursor: 'pointer' }}>
        {items.map(it => <option key={it.value} value={it.value} disabled={it.disabled}>{it.label}</option>)}
      </select>
      <svg aria-hidden="true" width="12" height="7" viewBox="0 0 12 7" style={{ position: 'absolute', right: 14, top: '50%', marginTop: -3.5, pointerEvents: 'none' }}><path d="M1 1l5 5 5-5" fill="none" stroke="currentColor" style={{ color: 'var(--ui-muted)' }} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </div>
  );
}

function Segmented({ value, onChange, items }: { value: string; onChange: (v: string) => void; items: { value: string; label: string; sub?: string; disabled?: boolean }[] }) {
  return (
    <div style={{ display: 'flex', background: 'var(--ui-fill)', borderRadius: 9, padding: 3, gap: 3 }}>
      {items.map(it => (
        <button key={it.value} disabled={it.disabled} onClick={() => onChange(it.value)} style={{
          flex: 1, border: 'none', borderRadius: 7, padding: '7px 4px', minHeight: 36, cursor: it.disabled ? 'default' : 'pointer',
          fontFamily: 'inherit', fontSize: 13, fontWeight: 600, lineHeight: 1.2,
          background: value === it.value ? 'var(--ui-seg-on)' : 'transparent', color: it.disabled ? 'var(--ui-faint)' : 'var(--ui-text)',
          boxShadow: value === it.value ? '0 1px 3px rgba(0,0,0,0.12)' : 'none',
        }}>
          {it.label}{it.sub && <span style={{ display: 'block', fontSize: 10, fontWeight: 500, color: 'var(--ui-muted)' }}>{it.sub}</span>}
        </button>
      ))}
    </div>
  );
}

function Slider({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 14, minHeight: 36 }}>
      <span style={{ width: 82, flexShrink: 0 }}>{label}</span>
      <input type="range" min={min} max={max} value={value} onChange={e => onChange(Number(e.target.value))}
        style={{ flex: 1, minHeight: 28, accentColor: 'var(--ui-text)' }} />
    </label>
  );
}

// Your own photo as a background swatch: tapping opens the photo picker, or
// picks the photo you already chose.
function PhotoSwatch({ on, size, onPick, onFile }: { on: boolean; size: number; onPick: () => void; onFile: (f?: File) => void }) {
  const have = hasSharePhoto();
  return (
    <label style={{ cursor: 'pointer', textAlign: 'center', position: 'relative' }}
      onClick={e => { if (have && !on) { e.preventDefault(); onPick(); } }}>
      <div style={{ width: size, height: size, borderRadius: size / 2, border: '1px solid var(--ui-border)', outline: on ? '2px solid var(--ui-ink)' : 'none', outlineOffset: 2,
        background: 'var(--ui-fill)', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" style={{ color: 'var(--ui-muted)' }} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5" /><circle cx="9" cy="10" r="1.8" /><path d="m4 18 5-5 4 4 3-3 4 4" /></svg>
      </div>
      <div style={{ fontSize: 11, color: on ? 'var(--ui-text)' : 'var(--ui-muted)', marginTop: 5 }}>Photo</div>
      <input type="file" accept="image/*" aria-label="Background photo"
        onChange={e => { onFile(e.target.files?.[0]); e.target.value = ''; }}
        style={{ position: 'absolute', top: 0, left: 0, width: size, height: size, opacity: 0, cursor: 'pointer', border: 'none', padding: 0, display: have && !on ? 'none' : 'block' }} />
    </label>
  );
}

// The four fonts, each shown in itself. heading: at its heading weight.
function FontTiles({ label, value, onChange, heading, caption }: { label: string; value: FontChoice; onChange: (v: FontChoice) => void; heading?: boolean; caption?: boolean }) {
  return (
    <div role="group" aria-label={label} style={{ marginTop: 10 }}>
      {caption && <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--ui-text2)', margin: '4px 0 6px' }}>{label}</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
        {FONT_CHOICES.map(f => (
          <button key={f} onClick={() => onChange(f)} aria-label={FONTS[f].label} aria-pressed={value === f} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', font: 'inherit', textAlign: 'center', minWidth: 0 }}>
            <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 52, borderRadius: 10, background: 'var(--ui-fill)', color: 'var(--ui-text)',
              outline: value === f ? '2px solid var(--ui-text)' : 'none', outlineOffset: 2, fontFamily: FONTS[f].family, fontWeight: heading ? FONTS[f].head.weight : 400, fontSize: 24 }}>Ag</span>
            <span style={{ display: 'block', fontSize: 11, marginTop: 6, whiteSpace: 'nowrap', color: value === f ? 'var(--ui-text)' : 'var(--ui-muted)' }}>{FONTS[f].label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 10, fontSize: 14, cursor: 'pointer' }}>
      {label}
      <span onClick={e => { e.preventDefault(); onChange(!checked); }} role="switch" aria-checked={checked}
        style={{ width: 44, height: 26, borderRadius: 13, background: checked ? 'var(--ui-toggle-on)' : 'var(--ui-toggle-off)', position: 'relative', transition: 'background 0.2s', flexShrink: 0 }}>
        <span style={{ position: 'absolute', top: 3, left: checked ? 21 : 3, width: 20, height: 20, borderRadius: 10, background: checked ? 'var(--ui-knob-on)' : 'var(--ui-knob-off)', transition: 'left 0.2s', boxShadow: '0 1px 2px rgba(0,0,0,0.2)' }} />
      </span>
    </label>
  );
}
