import { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { X, Search, Copy, GripVertical, Upload, RotateCw, ChevronLeft, ChevronRight, Sparkles, Plus, Share2, ClipboardPaste, Globe, PenLine, Flower2, AlertTriangle, ImagePlus, Minus, ArrowUpCircle, ChevronDown, BookDown, ExternalLink } from 'lucide-react';
import { coverCache, fetchingSet, aspectRatioCache } from '../digital_bookshelf';
import { WEAR_OPTIONS, isWear, type Wear } from './wear';
import { StarPicker } from './Stars';
import { Book, normRating, normLinkUrl, rawLinksOf, linksOf, linkFields, MAX_LINKS, type BookLink, SHELF_STYLE, ShelfStyle, SHELF_OPTIONS, NAMED_SHELVES, COLOR_MODE, WEAR, ColorMode, SHARE_FOOTER, SORT_ORDER, SortOrder, isSortOrder, isDecor, decorBook, decorFromRaw, decorEntry } from './books';
import { DECOR_CATALOGUE, decorById, decorDefOf, customDecor, CUSTOM_DECOR, CUSTOM_HEIGHT, CUSTOM_LABEL, BOOK_ASPECT, DecorDef, PHOTO_FRAME, customMaxHeight } from './decor';
import { prepareDecorImage, loadPhoto, loadFrame, drawFramed, framedDecor, FramePlace } from './decorUpload';
import { panFill } from './photoFill';
import ShareStudio, { clearShareExtras } from './share/ShareStudio';
import { forgetQuotes } from './share/quotes';
import StaticSitePanel from './StaticSitePanel';
import SiteDetailsPanel from './SiteDetailsPanel';
import UpdatePanel from './UpdatePanel';
import GoodreadsImport from './GoodreadsImport';
import { Release, CURRENT_VERSION, UPSTREAM, checkForUpdates } from './updater';
import { SITE, SHELF_CONTENT as shelfContent, COVER_MANIFEST as coverManifest, IS_STATIC_SITE } from './shelfData';
import { getToken } from './github';
import { pendingCovers, coverSrc, addPendingCover, fetchCover, resizeCover, describeChanges, publish, PublishError, PublishResult,
  markCoversPublished, canonicalShelf, fetchLatestShelf, fetchPublishedCover, deployStatus, testPreviewStatus, TestPreview, Deploy, Draft, loadDraft, saveDraft, clearDraft, restoreDraftCovers } from './publish';
import { searchBooks, measureImage, BookResult, CoverCandidate } from './bookSearch';
import { AI_PROMPT, SHORTCUT_URL } from './aiPrompt';

interface Props {
  onClose: () => void;
  books: Book[];
  // On the live site: removes the saved GitHub key from this device.
  onForgetKey?: () => void;
  // Guest mode: try the editor and share studio without a key. Nothing is
  // published or kept as a draft.
  guest?: boolean;
}

export const SLOT_COUNT = 48;

// Imported books get a "New" badge in the editor until you open them, so you
// remember to look over their blurbs. Kept on this device only; a badge you
// never act on fades out after a few editor sessions.
const REVIEW_KEY = 'bookshelf.toReview';
const REVIEW_SESSIONS = 3;
const readReview = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(REVIEW_KEY) || '{}'); } catch { return {}; } };
const writeReview = (r: Record<string, number>) => { try { Object.keys(r).length ? localStorage.setItem(REVIEW_KEY, JSON.stringify(r)) : localStorage.removeItem(REVIEW_KEY); } catch {} };
// editingIndex value for a brand-new book, which goes in at the top.
const NEW_BOOK = -2;

// Your own decoration while you set it up (see CustomDecorSheet).
type CustomDraft = {
  at: number; label: string; height: number; aspect: number; base: [number, number];
  preview: string; transparent: boolean;
  src?: string; blob?: Blob; ext?: 'png' | 'webp';
  frame?: boolean;
  // A photo frame with a newly picked photo: the photo and how it sits.
  // (Once saved only the framed image is kept, so reopening one shows that.)
  photo?: HTMLImageElement; place?: FramePlace;
};

const FRAME_START: FramePlace = { x: 0.5, y: 0.5, zoom: 100, blur: 0 };

const blobToBase64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});
// Keeps books together at the start, with the empty slots after them.
const compact = (list: (Book | null)[]) => {
  const filled = list.filter((b): b is Book => b !== null).slice(0, SLOT_COUNT);
  return [...filled, ...new Array(SLOT_COUNT - filled.length).fill(null)] as (Book | null)[];
};

type CoverOption = { url: string; label: string; preview?: string; isCurrent?: boolean; w?: number; h?: number };

// Covers shorter than this look soft on the shelf.
const LOW_RES_HEIGHT = 800;

// Accepts a Goodreads link or a bare ID and returns just the ID.
const goodreadsIdFrom = (text: string) => {
  const m = text.match(/goodreads\.com\/book\/show\/(\d+)/) || text.trim().match(/^(\d+)(?:[-.].*)?$/);
  return m ? m[1] : text.trim();
};

// Turns a value into a safe string literal for old books.ts code (escapes quotes,
// backslashes and line breaks), so generated code always compiles.
const lit = (s: string) => JSON.stringify(s);

// Reads a quoted string literal ('...' or "...") starting at `start`,
// understanding escapes like \' \" \n. Returns the text and where it ends.
const readStringLiteral = (src: string, start: number): { value: string; end: number } => {
  const quote = src[start];
  let out = '';
  let i = start + 1;
  while (i < src.length && src[i] !== quote) {
    const ch = src[i];
    if (ch === '\\' && i + 1 < src.length) {
      const n = src[i + 1];
      if (n === 'n') out += '\n';
      else if (n === 't') out += '\t';
      else if (n === 'r') out += '\r';
      else if (n === 'u' && /^[0-9a-fA-F]{4}$/.test(src.slice(i + 2, i + 6))) {
        out += String.fromCharCode(parseInt(src.slice(i + 2, i + 6), 16));
        i += 4;
      } else out += n;
      i += 2;
    } else {
      out += ch;
      i++;
    }
  }
  return { value: out, end: i };
};
const gbKey = import.meta.env.VITE_GOOGLE_BOOKS_API_KEY || '';
const gbUrl = (path: string) => path + (gbKey ? `&key=${gbKey}` : '');
// The OpenRouter key is only read when running locally (`npm run dev`).
// In a production build, `import.meta.env.DEV` is false, so the key is never
// copied into the public JavaScript files and Summarize is hidden.
const orKey: string = import.meta.env.DEV ? (import.meta.env.VITE_OPENROUTER_API_KEY || '') : '';
const OR_STORAGE_KEY = 'orModel';
const SEARCH_HINT = 'Type a title and author, then press Enter. Searches Apple Books, Google Books and OpenLibrary.';

export default function UpdateTool({ onClose, books, onForgetKey, guest = false }: Props) {
  const [slots, setSlots] = useState<(Book | null)[]>(() => {
    const arr: (Book | null)[] = new Array(SLOT_COUNT).fill(null);
    books.forEach((b, i) => {
      if (i < SLOT_COUNT) arr[i] = { ...b };
    });
    return arr;
  });
  const [editingIndex, setEditingIndex] = useState(-1);
  const [generatedCode, setGeneratedCode] = useState('');
  const [toast, setToast] = useState('');
  const [shelfStyle, setShelfStyle] = useState<ShelfStyle>(SHELF_STYLE);
  const useVitsoeShelf = shelfStyle !== 'minimal';
  const [colorMode, setColorMode] = useState<ColorMode>(COLOR_MODE);
  const [wear, setWear] = useState<Wear>(WEAR);
  // How visitors see the books ordered. This list always stays in your own order.
  const [sortOrder, setSortOrder] = useState<SortOrder>(SORT_ORDER);

  // Publishing (live site only). `baseJson` is the books.json this editor
  // started from, so Publish can tell if GitHub changed in the meantime.
  const [baseJson, setBaseJson] = useState(() => JSON.stringify(shelfContent, null, 2) + '\n');
  const [publishToTest, setPublishToTest] = useState(() => localStorage.getItem('bookshelf.publishTarget') !== 'live');
  const [publishing, setPublishing] = useState(false);
  const [publishStatus, setPublishStatus] = useState<{ text: string; error?: boolean; result?: PublishResult } | null>(null);
  const [deploy, setDeploy] = useState<Deploy | null>(null);
  // The current test preview (maybe from an earlier session), shown when the
  // target is Test preview so you can compare without publishing again.
  const [testPreview, setTestPreview] = useState<TestPreview | null>(null);
  useEffect(() => {
    if (import.meta.env.DEV || guest || !publishToTest) return;
    const token = getToken();
    if (!token) return;
    let gone = false;
    testPreviewStatus(token).then(t => { if (!gone) setTestPreview(t); }).catch(() => {});
    return () => { gone = true; };
  }, [publishToTest, guest, deploy?.state]);
  const [startupDone, setStartupDone] = useState(import.meta.env.DEV);
  const [draftOffer, setDraftOffer] = useState<Draft | null>(null);

  // Edit form fields
  const [editTitle, setEditTitle] = useState('');
  const [editAuthor, setEditAuthor] = useState('');
  const [editYear, setEditYear] = useState('');
  const [editPages, setEditPages] = useState('');
  const [editIsbn, setEditIsbn] = useState('');
  const [editGr, setEditGr] = useState('');
  // Extra links: one row to start, up to three with the + button.
  const [editLinks, setEditLinks] = useState<BookLink[]>([{ label: '', url: '' }]);
  const setLink = (i: number, k: Partial<BookLink>) => setEditLinks(ls => ls.map((l, j) => j === i ? { ...l, ...k } : l));
  const [editBlurb, setEditBlurb] = useState(true);
  const [editSynopsis, setEditSynopsis] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editRating, setEditRating] = useState<number | undefined>(undefined);
  const [synopsisOptions, setSynopsisOptions] = useState<string[]>([]);
  const [synopsisIndex, setSynopsisIndex] = useState(0);
  const [summarizing, setSummarizing] = useState(false);
  // `preview` is what the picker shows; `url` is what gets saved as coverUrl.
  // The book's existing cover is always offered first, labeled "Current".
  const [coverOptions, setCoverOptions] = useState<CoverOption[]>([]);
  const coverRequestId = useRef(0);
  const [coversLoading, setCoversLoading] = useState(false);
  const [coverIndex, setCoverIndex] = useState(0);
  const [coverLocked, setCoverLocked] = useState(false);
  const [shareMode, setShareMode] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [selectedForShare, setSelectedForShare] = useState<Set<number>>(new Set());
  const [studioOpen, setStudioOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [addMenu, setAddMenu] = useState(false);
  // Count this editor session against each badge, once.
  const [toReview, setToReview] = useState<Record<string, number>>(() => {
    const r = readReview();
    for (const k of Object.keys(r)) if (--r[k] <= 0) delete r[k];
    writeReview(r);
    return r;
  });
  const clearReview = (id?: string) => {
    if (!id || !(id in toReview)) return;
    setToReview(prev => { const n = { ...prev }; delete n[id]; writeReview(n); return n; });
  };
  const [staticOpen, setStaticOpen] = useState(false);
  // New versions of Shelf Expression, checked at most once an hour.
  const [updates, setUpdates] = useState<Release[] | null>(null);
  const [updateOpen, setUpdateOpen] = useState(false);
  const isUpstream = SITE.github.repo.toLowerCase() === UPSTREAM;
  useEffect(() => {
    if (isUpstream) return;
    const KEY = 'bookshelf.updateCheck';
    try {
      const cached = JSON.parse(sessionStorage.getItem(KEY) || 'null');
      if (cached && cached.v === CURRENT_VERSION && Date.now() - cached.at < 3600_000) { setUpdates(cached.list); return; }
    } catch {}
    checkForUpdates(getToken() || undefined).then(list => {
      setUpdates(list);
      try { sessionStorage.setItem(KEY, JSON.stringify({ v: CURRENT_VERSION, at: Date.now(), list })); } catch {}
    }).catch(() => {});
  }, []);
  const [siteOpen, setSiteOpen] = useState(false);
  // Decoration picker: adding a new one (NEW_BOOK) or changing the one in a slot.
  const [decorPickFor, setDecorPickFor] = useState(-1);
  // Your own decoration being added (at NEW_BOOK) or changed (at a slot).
  // `blob` is a newly picked image; without one it keeps `src`.
  const [customDraft, setCustomDraft] = useState<CustomDraft | null>(null);
  const [decorBusy, setDecorBusy] = useState(false);
  const decorFileRef = useRef<HTMLInputElement>(null);
  const frameFileRef = useRef<HTMLInputElement>(null);
  // Footer line on share images. Starts as the site address, then remembers
  // what you type (on this device right away, and in books.json on publish).
  const [shareFooter, setShareFooter] = useState<string | undefined>(() => {
    if (SHARE_FOOTER !== undefined) return SHARE_FOOTER;
    try { return localStorage.getItem('bookshelf.shareFooter') ?? undefined; } catch { return undefined; }
  });
  const footerText = shareFooter ?? (SITE.url || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
  const changeFooter = (text: string) => {
    setShareFooter(text);
    try { localStorage.setItem('bookshelf.shareFooter', text); } catch {}
  };
  // Picks up settings saved alongside the books.
  const applyMeta = (data: any) => {
    if (data && !Array.isArray(data)) {
      if (NAMED_SHELVES.includes(data.shelf)) setShelfStyle(data.shelf);
      else if (typeof data.useVitsoeShelf === 'boolean') setShelfStyle(data.useVitsoeShelf ? 'vitsoe' : 'minimal');
      setColorMode(data.colorMode === 'dark' || data.colorMode === 'auto' ? data.colorMode : 'light');
      setWear(isWear(data.wear) ? data.wear : 'off');
      setSortOrder(isSortOrder(data.sort) ? data.sort : 'manual');
      if (typeof data.share?.footer === 'string') setShareFooter(data.share.footer);
    }
  };

  // OpenRouter model state
  const [models, setModels] = useState<{ id: string; name: string; free: boolean }[]>([]);
  const [selectedModel, setSelectedModel] = useState(() => localStorage.getItem(OR_STORAGE_KEY) || '');

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchAuthorQuery, setSearchAuthorQuery] = useState('');
  const [searchResults, setSearchResults] = useState<BookResult[]>([]);
  const [searchStatus, setSearchStatus] = useState(SEARCH_HINT);
  const [searching, setSearching] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  // Goodreads match state
  const [grStatus, setGrStatus] = useState<{ text: string; warn?: boolean } | null>(null);
  const grRequestId = useRef(0);
  const [saving, setSaving] = useState(false);

  // Paste / load state
  const [pasteText, setPasteText] = useState('');

  // Drag state

  // File input ref
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Toast timer
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2200);
  }, []);

  const filledCount = slots.filter(b => b !== null).length;
  // Books only, without decorations (for the {count} in the subtitle).
  const bookCount = slots.filter(b => b !== null && !isDecor(b)).length;
  const hasDecor = slots.some(b => isDecor(b));

  // --- PARSER ---
  const parseRAWBOOKS = (text: string): Book[] => {
    // Find `RAW_BOOKS = [` and walk to its matching `]`, skipping over quoted
    // text so brackets, braces or quotes inside a synopsis can't confuse it.
    const head = text.match(/RAW_BOOKS[^=]*=\s*\[/);
    if (!head || head.index === undefined) throw new Error('Could not find RAW_BOOKS array in the text.');
    const entries: { fields: Record<string, string>; raw: string }[] = [];
    let i = head.index + head[0].length;
    let depth = 0;
    let current: { fields: Record<string, string>; raw: string } | null = null;
    let key = '';
    let entryStart = -1;
    let closed = false;
    while (i < text.length) {
      const ch = text[i];
      if (ch === '"' || ch === "'" || ch === '`') {
        const { value, end } = readStringLiteral(text, i);
        if (current && depth === 1 && key) { current.fields[key] = value; key = ''; }
        i = end + 1;
        continue;
      }
      if (ch === '{') {
        depth++;
        if (depth === 1) { current = { fields: {}, raw: '' }; entryStart = i; }
      } else if (ch === '}') {
        if (depth === 1 && current) { current.raw = text.slice(entryStart, i + 1); entries.push(current); current = null; }
        depth--;
      } else if (ch === ']' && depth === 0) {
        closed = true;
        break;
      } else if (current && depth === 1 && /[A-Za-z_]/.test(ch)) {
        const m = text.slice(i).match(/^([A-Za-z_]\w*)\s*:\s*/);
        if (m) {
          key = m[1];
          const after = text.slice(i + m[0].length);
          const val = after.match(/^(-?\d+(?:\.\d+)?|true|false)/);
          if (val) { current.fields[key] = val[1]; key = ''; i += m[0].length + val[1].length; continue; }
          i += m[0].length;
          continue;
        }
      }
      i++;
    }
    if (!closed || depth !== 0) throw new Error('Unbalanced brackets in RAW_BOOKS.');

    return entries.map(({ fields }) => ({
      id: fields.id || '',
      isbn: fields.isbn || '',
      title: fields.title || '',
      author: fields.author || '',
      year: parseInt(fields.year || '0', 10) || 0,
      synopsis: fields.synopsis || '',
      gr: fields.gr || '',
      mult: 1.0,
      coverUrl: fields.coverUrl || undefined,
      coverLocked: fields.coverLocked === 'true' || undefined,
    }));
  };

  const fillSlots = (parsed: Book[], quiet = false) => {
    const arr: (Book | null)[] = new Array(SLOT_COUNT).fill(null);
    // Fresh ids, so covers cached for the books shown before aren't reused.
    const stamp = Date.now().toString(36);
    parsed.forEach((book, i) => {
      if (i < SLOT_COUNT) arr[i] = { ...book, id: `${stamp}-${i + 1}` };
    });
    setSlots(arr);
    if (!quiet) showToast(`Loaded ${parsed.length} book${parsed.length !== 1 ? 's' : ''}.`);
  };

  const loadFromPaste = (text: string, quiet = false) => {
    try {
      // content/books.json (current format)
      const trimmed = text.trim();
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        const data = JSON.parse(trimmed);
        const list = Array.isArray(data) ? data : data.books;
        if (!Array.isArray(list)) throw new Error('No "books" list found in the JSON.');
        fillSlots(list.map((b: any) => b?.type === 'decor' ? decorFromRaw(b) : ({
          id: String(b.id ?? ''), isbn: String(b.isbn ?? ''), title: String(b.title ?? ''), author: String(b.author ?? ''),
          year: Number(b.year) || 0, synopsis: String(b.synopsis ?? ''), gr: String(b.gr ?? ''), mult: 1.0,
          coverUrl: b.coverUrl || undefined, coverLocked: b.coverLocked === true || undefined,
          rating: normRating(b.rating),
          pages: Number(b.pages) > 0 ? Math.round(Number(b.pages)) : undefined,
          ...linkFields(rawLinksOf(b)),
          notes: typeof b.notes === 'string' && b.notes.trim() ? b.notes.trim() : undefined,
          blurb: b.blurb === false ? false : undefined,
        })), quiet);
        applyMeta(data);
        return;
      }
      // Older books.ts code (RAW_BOOKS array)
      const parsed = parseRAWBOOKS(text);
      fillSlots(parsed);
      const vitsoeMatch = text.match(/USE_VITSOE_SHELF\s*=\s*(true|false)/);
      if (vitsoeMatch) {
        setShelfStyle(vitsoeMatch[1] === 'true' ? 'vitsoe' : 'minimal');
      }
    } catch (err: any) {
      showToast('Error: ' + err.message);
    }
  };

  const loadFromFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result;
      if (typeof text === 'string') loadFromPaste(text);
    };
    reader.readAsText(file);
  };

  const reloadFromApp = () => {
    const arr: (Book | null)[] = new Array(SLOT_COUNT).fill(null);
    books.forEach((b, i) => {
      if (i < SLOT_COUNT) arr[i] = { ...b };
    });
    setSlots(arr);
    showToast('Reloaded from app data.');
  };

  const handleLoadClick = () => {
    const text = pasteText.trim();
    if (text) loadFromPaste(text);
    else if (fileInputRef.current?.files?.length) loadFromFile(fileInputRef.current.files[0]);
    else showToast('Upload or paste content/books.json.');
  };

  const confirmRemove = (title: string) =>
    confirm(`Remove \u201c${title}\u201d from the shelf?`);

  const removeBook = (index: number) => {
    // Its Share Studio quote goes with it.
    const gone = slots[index];
    if (gone) forgetQuotes([gone.id]);
    setSlots(prev => compact(prev.map((b, i) => i === index ? null : b)));
    showToast(`Removed slot #${index + 1}.`);
  };

  // Adds a decoration at the top (like a new book), or swaps the one in a slot.
  const pickDecor = (decor: string) => {
    const label = decorById(decor)?.label ?? 'Decoration';
    if (decorPickFor === NEW_BOOK) {
      if (filledCount >= SLOT_COUNT) { showToast(`The shelf is full (${SLOT_COUNT} slots). Remove something first.`); return; }
      setSlots(prev => compact([decorBook(`decor-${Date.now().toString(36)}`, decor), ...prev]));
      showToast(`Added the ${label.toLowerCase()} at the top. Drag it where you want it.`);
    } else if (decorPickFor >= 0) {
      const at = decorPickFor;
      setSlots(prev => prev.map((b, i) => i === at && b ? decorBook(b.id, decor) : b));
      showToast(`Changed slot #${at + 1} to the ${label.toLowerCase()}.`);
    }
    setDecorPickFor(-1);
  };

  // Your own decoration: tidies up the picked image and opens the sheet to
  // set its size, or swaps the image in the sheet that's already open.
  const pickDecorFile = async (file: File) => {
    setDecorBusy(true);
    try {
      const img = await prepareDecorImage(file);
      const at = customDraft ? customDraft.at : decorPickFor;
      setCustomDraft(prev => prev
        ? { ...prev, src: undefined, blob: img.blob, ext: img.ext, preview: img.preview, aspect: img.aspect, base: img.base, transparent: img.transparent }
        : { at, label: CUSTOM_LABEL, height: CUSTOM_HEIGHT.default, blob: img.blob, ext: img.ext, preview: img.preview, aspect: img.aspect, base: img.base, transparent: img.transparent });
      setDecorPickFor(-1);
    } catch (err: any) {
      showToast(`Couldn\u2019t use that image: ${err.message}.`);
    }
    setDecorBusy(false);
  };

  // The photo frame: puts the picked photo in the frame and opens the sheet,
  // or swaps the photo in the sheet that's already open.
  const pickFramePhoto = async (file: File) => {
    setDecorBusy(true);
    try {
      const photo = await loadPhoto(file);
      if (!photo.naturalWidth || !photo.naturalHeight) throw new Error('That image is empty');
      const at = customDraft ? customDraft.at : decorPickFor;
      // A new photo starts centered; blur carries over.
      setCustomDraft(prev => prev
        ? { ...prev, src: undefined, blob: undefined, photo, place: { ...FRAME_START, blur: prev.place?.blur ?? 0 }, aspect: 1, base: [0, 1], transparent: true, frame: true }
        : { at, label: PHOTO_FRAME.label, height: PHOTO_FRAME.height, preview: '', photo, place: FRAME_START, aspect: 1, base: [0, 1], transparent: true, frame: true });
      setDecorPickFor(-1);
    } catch (err: any) {
      showToast(`Couldn\u2019t use that photo: ${err.message}.`);
    }
    setDecorBusy(false);
  };

  // Tapping your own decoration in the list: change its size, label or image.
  const openCustomDecor = (i: number) => {
    const c = customDecor(slots[i]);
    if (!c) { setDecorPickFor(i); return; }
    setCustomDraft({ at: i, label: c.label, height: c.height, src: c.src, preview: coverSrc(c.src), aspect: c.aspect, base: c.base, transparent: true, frame: !!c.frame });
  };

  const saveCustomDecor = async () => {
    let d = customDraft;
    if (!d) return;
    if (d.at === NEW_BOOK && filledCount >= SLOT_COUNT) { showToast(`The shelf is full (${SLOT_COUNT} slots). Remove something first.`); return; }
    // A photo frame: the photo is framed now, at full size, as it's set.
    if (d.photo && d.place) {
      setDecorBusy(true);
      try {
        const frame = await loadFrame(PHOTO_FRAME.src);
        const img = await framedDecor(drawFramed(d.photo, frame, PHOTO_FRAME.window, d.place, 800));
        d = { ...d, blob: img.blob, ext: img.ext };
      } catch (err: any) {
        setDecorBusy(false);
        showToast(`Couldn\u2019t frame that photo: ${err.message}.`);
        return;
      }
      setDecorBusy(false);
    }
    const src = d.blob ? addPendingCover(d.frame ? 'frame' : 'decor', d.blob, d.ext) : d.src;
    const custom = customDecor({ decor: CUSTOM_DECOR, src, label: d.label, height: d.height, aspect: d.aspect, base: d.base, frame: d.frame || undefined });
    if (!custom) { showToast('Couldn\u2019t use that image.'); return; }
    if (d.at === NEW_BOOK) {
      setSlots(prev => compact([decorBook(`decor-${Date.now().toString(36)}`, CUSTOM_DECOR, custom), ...prev]));
      showToast(`Added \u201c${custom.label}\u201d at the top. Drag it where you want it.`);
    } else {
      const at = d.at;
      setSlots(prev => prev.map((b, i) => i === at && b ? decorBook(b.id, CUSTOM_DECOR, custom) : b));
      showToast(`Updated \u201c${custom.label}\u201d.`);
    }
    setCustomDraft(null);
  };

  const moveBook = (from: number, to: number) => {
    if (from === to) return;
    setSlots(prev => {
      const next = [...prev];
      const book = next[from];
      if (!book) return prev;
      next.splice(from, 1);
      next.splice(to, 0, book);
      return next;
    });
    showToast(`Moved book #${from + 1} to #${to + 1}.`);
  };

  // --- SHARE IMAGE RENDERER ---
  const loadImg = (url: string): Promise<HTMLImageElement> =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = url;
    });

  // The best available image of a book's cover, for the share studio.
  const loadCover = async (book: Book): Promise<HTMLImageElement | null> => {
    if (isDecor(book)) {
      const def = decorDefOf(book);
      if (!def) return null;
      try { return await loadImg(coverSrc(def.src)); } catch { return null; }
    }
    const cached = coverCache.get(book.id);
    if (cached) { try { return await loadImg(cached); } catch {} }
    if (book.coverUrl) { try { return await loadImg(coverSrc(book.coverUrl)); } catch {} }
    const m = coverManifest[book.isbn || book.id] as { path: string | null } | undefined;
    if (m?.path) { try { return await loadImg(m.path); } catch {} }
    return null;
  };

  const toggleShareSelection = (i: number) => {
    setSelectedForShare(prev => {
      const next = new Set(prev);
      if (next.has(i)) { next.delete(i); }
      else if (next.size >= 12) { return prev; }
      else { next.add(i); }
      return next;
    });
  };

  // Covers anyone can find from an ISBN alone.
  const isbnCovers = (isbn?: string): CoverCandidate[] => isbn ? [
    { url: `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg`, label: 'OpenLibrary (ISBN)' },
    { url: `https://covers.goodreads.com/bisbn/${isbn}-L.jpg`, label: 'Goodreads' },
  ] : [];

  // Fills the cover picker: measures every candidate, keeps the sharpest one
  // per source, and sorts sharpest first. `current` (the book's existing cover)
  // always stays first. `selectNew` picks the sharpest new cover instead of
  // keeping the current one (used after choosing a search result).
  const populateCoverOptions = async (
    candidates: CoverCandidate[],
    current?: CoverOption | null,
    selectNew = false,
  ) => {
    const requestId = ++coverRequestId.current;
    setCoversLoading(true);
    const measured = await Promise.all(candidates.map(async c => ({ ...c, size: await measureImage(c.url) })));
    // Ignore results from an older lookup (e.g. you opened another book meanwhile).
    if (requestId !== coverRequestId.current) return;
    const bestPerSource = new Map<string, CoverOption>();
    for (const c of measured) {
      // Missing covers come back as tiny placeholder images.
      if (!c.size || c.size.h < 100 || (current && c.url === current.url)) continue;
      const prev = bestPerSource.get(c.label);
      if (!prev || c.size.w * c.size.h > (prev.w || 0) * (prev.h || 0)) {
        bestPerSource.set(c.label, { url: c.url, label: c.label, w: c.size.w, h: c.size.h });
      }
    }
    // The same image often comes back twice from one source (e.g. OpenLibrary by
    // cover ID and by ISBN); keep just one.
    const found = [...bestPerSource.values()]
      .sort((a, b) => (b.w! * b.h!) - (a.w! * a.h!))
      .filter((c, i, all) => !all.slice(0, i).some(o => o.w === c.w && o.h === c.h && o.label.split(' ')[0] === c.label.split(' ')[0]));
    setCoversLoading(false);
    setCoverOptions(current ? [current, ...found] : found);
    setCoverIndex(current && selectNew && found.length > 0 ? 1 : 0);
  };

  // The cover a slot already has, as a picker option.
  const currentCoverOption = (book: Book | null): CoverOption | null => {
    if (!book) return null;
    if (book.coverUrl) return { url: book.coverUrl, preview: pendingCovers.has(book.coverUrl) ? coverSrc(book.coverUrl) : undefined, label: 'Current', isCurrent: true };
    // No override: the site uses the build-time cover. Keep it that way unless changed.
    const local = coverManifest[book.isbn || book.id] as { path: string | null } | undefined;
    const preview = coverCache.get(book.id) || local?.path || undefined;
    return { url: '', preview, label: 'Current (automatic)', isCurrent: true };
  };

  // Page counts for books that have none (added before v4): asks Open
  // Library by ISBN, then by title and author (the median of its editions).
  // Only fills the editor; nothing goes live until you Publish.
  const missingPages = slots.filter(b => b && !isDecor(b) && !(b.pages && b.pages > 0)).length;
  const [filling, setFilling] = useState(false);
  // Books Fill page counts couldn't find, flagged with a ! on their cards
  // until they get a page count.
  const [pagesMissed, setPagesMissed] = useState<Set<string>>(new Set());
  const pagesFor = async (b: Book): Promise<number | undefined> => {
    const ask = async (q: Record<string, string>) => {
      const res = await fetch(`https://openlibrary.org/search.json?${new URLSearchParams({ ...q, limit: '3', fields: 'number_of_pages_median' })}`);
      if (!res.ok) return undefined;
      const d = await res.json();
      return (d.docs || []).map((x: any) => x.number_of_pages_median).find((n: any) => n > 0) as number | undefined;
    };
    try {
      return (b.isbn ? await ask({ isbn: b.isbn }) : undefined) ?? await ask({ title: b.title, author: b.author });
    } catch { return undefined; }
  };
  const fillPages = async () => {
    setFilling(true);
    showToast(`Looking up ${missingPages} page count${missingPages === 1 ? '' : 's'}…`);
    const found = new Map<string, number>();
    for (const b of slots) {
      if (!b || isDecor(b) || (b.pages && b.pages > 0)) continue;
      const n = await pagesFor(b);
      if (n) found.set(b.id, n);
    }
    setSlots(prev => prev.map(b => (b && found.has(b.id) ? { ...b, pages: found.get(b.id) } : b)));
    setPagesMissed(new Set(slots.filter(b => b && !isDecor(b) && !(b.pages && b.pages > 0) && !found.has(b.id)).map(b => b!.id)));
    setFilling(false);
    const missed = missingPages - found.size;
    showToast(`Filled ${found.size} page count${found.size === 1 ? '' : 's'}${missed ? `; ${missed} not found, marked with !` : ''}. Check them, then Publish.`);
  };

  const openEdit = (index: number) => {
    setEditingIndex(index);
    const book = slots[index];
    clearReview(book?.id);
    setEditTitle(book?.title || '');
    setEditAuthor(book?.author || '');
    setEditYear(String(book?.year || ''));
    setEditPages(book?.pages ? String(book.pages) : '');
    setEditIsbn(book?.isbn || '');
    setEditGr(book?.gr || '');
    { const ls = book ? linksOf(book) : []; setEditLinks(ls.length ? ls : [{ label: '', url: '' }]); }
    setEditBlurb(book?.blurb !== false);
    setEditSynopsis(book?.synopsis || '');
    setEditNotes(book?.notes || '');
    setEditRating(normRating(book?.rating));
    setSynopsisOptions([]);
    setSynopsisIndex(0);
    setSearchQuery(book?.title || '');
    setSearchAuthorQuery(book?.author || '');
    setSearchStatus(SEARCH_HINT);
    setSearchResults([]);
    grRequestId.current++;
    setGrStatus(null);
    setCoverLocked(book?.coverLocked || false);
    // Show the current cover right away (and drop the previous book's options).
    const current = currentCoverOption(book);
    setCoverOptions(current ? [current] : []);
    setCoverIndex(0);
    populateCoverOptions(isbnCovers(book?.isbn), current);
  };

  const saveEdit = async (): Promise<boolean> => {
    const title = editTitle.trim();
    const author = editAuthor.trim();
    if (!title) { showToast('Title is required.'); return false; }
    if (!author) { showToast('Author is required.'); return false; }

    // A cover picked from the web gets saved into the project (when running
    // locally), so the site serves its own copy and the build keeps it.
    const picked = coverOptions[coverIndex];
    let coverUrl = picked ? picked.url : slots[editingIndex]?.coverUrl || '';
    let locked = coverLocked;
    const isNew = editingIndex === NEW_BOOK;
    if (isNew && filledCount >= SLOT_COUNT) { showToast(`The shelf is full (${SLOT_COUNT} books). Remove one first.`); return false; }
    const coverKey = editIsbn.trim() || (isNew ? 'new' : String(editingIndex + 1));
    // On the live site, the picked cover is downloaded and resized now, and
    // uploaded to GitHub when you publish.
    if (!import.meta.env.DEV && picked && !picked.isCurrent && /^https:\/\//.test(picked.url)) {
      setSaving(true);
      try {
        coverUrl = addPendingCover(coverKey, await fetchCover(picked.url));
      } catch (err: any) {
        setSaving(false);
        showToast(`Couldn't get that cover (${err.message}). Pick another or upload one.`);
        return false;
      }
      setSaving(false);
    }
    if (import.meta.env.DEV && picked && !picked.isCurrent && /^https:\/\//.test(picked.url)) {
      setSaving(true);
      const key = coverKey;
      try {
        const res = await fetch(`/api/save-cover?key=${encodeURIComponent(key)}&src=${encodeURIComponent(picked.url)}`, { method: 'POST' });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
        coverUrl = data.path;
        locked = true;
        setCoverLocked(true);
      } catch (err: any) {
        showToast(`Couldn't save the cover file (${err.message}). Using the web link instead.`);
      }
      setSaving(false);
    }

    // Keep the book's id when editing (ids follow a book when it's moved), so
    // its cached cover isn't mixed up with another book's.
    const bookId = slots[editingIndex]?.id || `new-${Date.now()}`;
    setSlots(prev => {
      const next = [...prev];
      const saved: Book = {
        id: bookId,
        isbn: editIsbn.trim(),
        title,
        author,
        year: parseInt(editYear, 10) || 0,
        synopsis: editSynopsis.trim(),
        notes: editNotes.trim() || undefined,
        gr: (editGr || '').trim(),
        mult: 1.0,
        // Keep the existing cover unless a different one was picked.
        coverUrl: coverUrl || '',
        coverLocked: locked || undefined,
        rating: editRating,
        pages: parseInt(editPages, 10) > 0 ? parseInt(editPages, 10) : undefined,
        ...linkFields(editLinks),
        blurb: editBlurb ? undefined : false,
      };
      // A new book goes in at the top and pushes the rest down.
      if (isNew) return compact([saved, ...prev]);
      next[editingIndex] = saved;
      return next;
    });
    coverCache.delete(bookId);
    aspectRatioCache.delete(bookId);
    showToast(isNew ? `Added \u201c${title}\u201d at the top.` : `Saved \u201c${title}\u201d.`);
    return true;
  };

  const clearSlot = () => {
    if (editingIndex === NEW_BOOK) return;
    setSlots(prev => compact(prev.map((b, i) => i === editingIndex ? null : b)));
    showToast(`Removed book #${editingIndex + 1}.`);
  };

  // --- SEARCH ---
  const doSearch = async () => {
    const title = searchQuery.trim();
    const author = searchAuthorQuery.trim();
    if (!title && !author) { showToast('Enter at least a title or author.'); return; }

    setSearching(true);
    setSearchStatus('Searching Apple Books, Google Books and OpenLibrary…');
    setSearchResults([]);

    if (abortRef.current) abortRef.current.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    try {
      const { results, failed } = await searchBooks(title, author, gbKey, ac.signal);
      const note = failed.length ? ` (${failed.join(' and ')} didn't respond.)` : '';
      setSearchStatus(results.length
        ? `${results.length} book${results.length !== 1 ? 's' : ''} found. Pick the right one.${note}`
        : `No results. Try fewer words or check the spelling.${note}`);
      setSearchResults(results);
    } catch (err: any) {
      if (err.name === 'AbortError') return;
      setSearchStatus('Search failed. Check your connection.');
    }
    setSearching(false);
  };

  // --- SYNOPSIS HELPERS ---
  const olWorkSynopsis = async (key: string): Promise<string> => {
    try {
      const r = await fetch(`https://openlibrary.org${key}.json`);
      const detail = await r.json();
      const desc = detail.description;
      if (typeof desc === 'string') return desc;
      if (desc?.value) return desc.value;
      return '';
    } catch { return ''; }
  };

  // Shortens any synopsis (for books added just for sharing).
  const shortenText = async (text: string): Promise<string> => {
    const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${orKey}` },
      body: JSON.stringify({
        model: selectedModel,
        messages: [{ role: 'user', content: `${AI_PROMPT}\n\n${text}` }],
      }),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const out = (await r.json())?.choices?.[0]?.message?.content;
    if (!out) throw new Error('empty');
    return String(out).trim();
  };

  // "Summarize with an AI tool": the prompt and synopsis to copy into any AI
  // app. After copying, the panel closes and Paste pulses, showing where the
  // shortened synopsis goes.
  const [aiOpen, setAiOpen] = useState(false);
  const [pastePulse, setPastePulse] = useState(false);
  const aiTimer = useRef<number | null>(null);
  useEffect(() => () => { if (aiTimer.current) window.clearTimeout(aiTimer.current); }, []);
  const copyAiPrompt = async () => {
    const text = editSynopsis.trim() ? `${AI_PROMPT}\n\n${editSynopsis.trim()}` : AI_PROMPT;
    try {
      await navigator.clipboard.writeText(text);
      showToast(editSynopsis.trim() ? 'Prompt and synopsis copied.' : 'Prompt copied.');
      if (aiTimer.current) window.clearTimeout(aiTimer.current);
      aiTimer.current = window.setTimeout(() => { aiTimer.current = null; setAiOpen(false); setPastePulse(true); }, 1000);
    } catch { showToast('Couldn\u2019t copy. Select the text and copy it instead.'); }
  };

  const summarizeSynopsis = async () => {
    if (!editSynopsis || !orKey || !selectedModel) return;
    setSummarizing(true);
    try {
      const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${orKey}` },
        body: JSON.stringify({
          model: selectedModel,
          messages: [{ role: 'user', content: `${AI_PROMPT}\n\n${editSynopsis}` }],
        }),
      });
      if (!r.ok) {
        showToast(`Summarize failed (${r.status}${r.status === 429 ? ' — rate limited. Try a different model or wait.' : ''})`);
      } else {
        const data = await r.json();
        const text = data?.choices?.[0]?.message?.content;
        if (text) {
          setEditSynopsis(text);
          setSynopsisOptions([]);
          setSynopsisIndex(0);
        } else {
          showToast('Summarize returned empty response.');
        }
      }
    } catch {
      showToast('Summarize failed — network error.');
    }
    setSummarizing(false);
  };

  // Finds the book's Goodreads page through /api/goodreads (a Vercel function
  // on the live site, the dev server locally), since Goodreads blocks direct
  // requests from the browser.
  const findGoodreads = async (r: BookResult) => {
    const requestId = ++grRequestId.current;
    setGrStatus({ text: 'Finding it on Goodreads…' });
    try {
      const params = new URLSearchParams({ isbn: r.isbns.slice(0, 6).join(','), title: r.title, author: r.author });
      const res = await fetch(`/api/goodreads?${params}`);
      if (requestId !== grRequestId.current) return;
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (!data?.id) throw new Error();
      setEditGr(String(data.id));
      setGrStatus(data.via === 'isbn'
        ? { text: 'Matched on Goodreads by ISBN.' }
        : { text: 'Best guess from a Goodreads search. Open it to check.', warn: true });
    } catch {
      if (requestId !== grRequestId.current) return;
      if (r.grId) { setEditGr(r.grId); setGrStatus({ text: 'Linked from OpenLibrary. Worth a quick check.' }); }
      else setGrStatus({ text: "Couldn't find it on Goodreads. Paste the link instead.", warn: true });
    }
  };

  const selectResult = async (r: BookResult) => {
    setEditTitle(r.title);
    setEditAuthor(r.author);
    setEditYear(r.year ? String(r.year) : '');
    setEditPages(r.pages ? String(r.pages) : '');
    const isbn = r.isbns[0] || '';
    setEditIsbn(isbn);
    setEditGr('');
    setSearchStatus(`Filled in from ${r.sources.join(', ')}. Check the details, then Save.`);

    findGoodreads(r);
    populateCoverOptions([...r.covers, ...isbnCovers(isbn)], currentCoverOption(slots[editingIndex] ?? null), true);

    // Synopses: what the search returned, plus OpenLibrary's if it has one.
    let options = [...r.synopses];
    setSynopsisOptions(options);
    setSynopsisIndex(0);
    setEditSynopsis(options[0] || '');
    if (r.olKey) {
      const extra = await olWorkSynopsis(r.olKey);
      if (extra && !options.includes(extra)) {
        options = [...options, extra];
        setSynopsisOptions(options);
        if (options.length === 1) setEditSynopsis(extra);
      }
    }
  };

  // --- CODE GENERATION ---
  // The shelf as content/books.json text.
  const buildJson = () => {
    const filled = slots.filter((b): b is Book => b !== null);
    const books = filled.map((book, i) => {
      if (isDecor(book)) return decorEntry(String(i + 1), book);
      const entry: Record<string, unknown> = {
        id: String(i + 1), isbn: book.isbn || '', title: book.title || '', author: book.author || '',
        year: Number(book.year) || 0, synopsis: book.synopsis || '', gr: book.gr || '',
      };
      if (book.coverUrl) entry.coverUrl = book.coverUrl;
      const rating = normRating(book.rating);
      if (rating) entry.rating = rating;
      if (book.pages && book.pages > 0) entry.pages = Math.round(book.pages);
      linksOf(book).forEach((link, k) => {
        const n = k ? String(k + 1) : '';
        if (link.label) entry[`linkLabel${n}`] = link.label;
        entry[`linkUrl${n}`] = link.url;
      });
      if (book.notes?.trim()) entry.notes = book.notes.trim();
      if (book.blurb === false) entry.blurb = false;
      return entry;
    });
    // useVitsoeShelf stays for older builds; Billy is a Vitsoe-style layout.
    const data: Record<string, unknown> = { useVitsoeShelf, ...(NAMED_SHELVES.includes(shelfStyle) ? { shelf: shelfStyle } : {}), colorMode, books };
    if (wear !== 'off') data.wear = wear;
    if (sortOrder !== 'manual') data.sort = sortOrder;
    if (shareFooter !== undefined) data.share = { footer: shareFooter };
    return JSON.stringify(data, null, 2) + '\n';
  };

  const generateCode = () => {
    if (filledCount === 0) {
      showToast('No books to encode.');
      return;
    }
    setGeneratedCode(buildJson());
    showToast(`Code generated (${filledCount} books).`);
  };

  // --- PUBLISH ---
  const currentJson = buildJson();
  const sameJson = (a: string, b: string) => canonicalShelf(a) === canonicalShelf(b);
  const hasChanges = !sameJson(currentJson, baseJson);

  // --- SAVE (on your computer) ---
  // Writes the shelf into content/books.json, without reloading the page.
  const [savingShelf, setSavingShelf] = useState(false);
  const saveLocal = async () => {
    setSavingShelf(true);
    try {
      // New images the shelf uses that are only in the editor so far (your
      // own decorations) are saved into content/covers too.
      const images = await Promise.all([...pendingCovers.entries()]
        .filter(([path]) => currentJson.includes(`"${path}"`))
        .map(async ([path, { blob }]) => ({ path, data: await blobToBase64(blob) })));
      const r = await fetch('/api/save-shelf', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: JSON.parse(currentJson), images }) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data.ok) throw new Error(data.error || `HTTP ${r.status}`);
      setBaseJson(currentJson);
      showToast('Saved to content/books.json.');
    } catch (err: any) {
      showToast(`Couldn\u2019t save (${err.message}).`);
    }
    setSavingShelf(false);
  };

  const validate = (): string | null => {
    const filled = slots.filter((b): b is Book => b !== null && !isDecor(b));
    if (!filled.length) return 'The shelf has no books.';
    const missing = filled.find(b => !b.title.trim() || !b.author.trim());
    if (missing) return `A book is missing its ${missing.title.trim() ? 'author' : 'title'}.`;
    const web = filled.find(b => b.coverUrl && /^https?:/.test(b.coverUrl));
    if (web) return `\u201c${web.title}\u201d still uses a cover from another website. Edit it and save the cover again.`;
    return null;
  };

  const doPublish = async () => {
    const problem = validate();
    if (problem) { setPublishStatus({ text: problem, error: true }); return; }
    const token = getToken();
    if (!token) { setPublishStatus({ text: 'No GitHub key on this device. Close the editor and open it again to add one.', error: true }); return; }
    const json = currentJson;
    const { summary, details } = describeChanges(JSON.parse(baseJson), JSON.parse(json));
    const message = `${summary}\n\n${details.map(d => `- ${d}`).join('\n')}\n\nPublished from the bookshelf editor.`;
    setPublishing(true);
    setDeploy(null);
    try {
      const result = await publish({ token, json, baseJson, message, toTest: publishToTest, onStep: text => setPublishStatus({ text }) });
      if (!publishToTest) { setBaseJson(json); markCoversPublished(); clearDraft(); }
      pollDeploy(result.commit, result.branch === SITE.github.branch);
      setPublishStatus({
        text: publishToTest
          ? `Published to the test branch (${result.branch}).`
          : 'Published to the live site.',
        result,
      });
    } catch (err: any) {
      setPublishStatus({ text: err instanceof PublishError ? err.message : `Publish failed: ${err.message}`, error: true });
    }
    setPublishing(false);
  };

  const copyCode = async () => {
    if (!generatedCode) { showToast('Generate code first.'); return; }
    try {
      await navigator.clipboard.writeText(generatedCode);
      showToast('Copied to clipboard.');
    } catch {
      showToast('Copy failed. Select and copy manually.');
    }
  };

  // Opening on the live site: load the newest shelf from GitHub (the site can
  // be a few minutes behind after a publish), then offer any unpublished draft.
  useEffect(() => {
    if (import.meta.env.DEV) return;
    if (guest) { setStartupDone(true); return; }
    (async () => {
      const token = getToken();
      const latest = token ? await fetchLatestShelf(token) : null;
      if (latest && !sameJson(latest, baseJson)) {
        try {
          const shown = new Set(Object.values(coverManifest).map(m => (m as { path: string | null }).path));
          const missing = (JSON.parse(latest).books as { coverUrl?: string; type?: string; src?: string }[])
            .map(b => b.coverUrl || (b.type === 'decor' && customDecor(b)?.src) || '')
            .filter(u => /^\/covers\/[^/]+$/.test(u) && !shown.has(u) && !pendingCovers.has(u));
          await Promise.all(missing.map(u => fetchPublishedCover(token, u)));
          loadFromPaste(latest, true);
          applyMeta(JSON.parse(latest));
          setBaseJson(latest);
          setPublishStatus({ text: 'Loaded the newest shelf from GitHub. The live site is still catching up.' });
        } catch {}
      }
      const draft = loadDraft();
      if (draft && !sameJson(draft.json, latest || baseJson)) setDraftOffer(draft);
      else if (draft) clearDraft();
      setStartupDone(true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep unpublished changes on this device as you work.
  useEffect(() => {
    if (import.meta.env.DEV || guest || !startupDone || draftOffer) return;
    if (hasChanges) saveDraft({ json: currentJson, baseJson, savedAt: Date.now() });
    else clearDraft();
  }, [currentJson, baseJson, startupDone, draftOffer, hasChanges]);

  const restoreDraft = async () => {
    if (!draftOffer) return;
    await restoreDraftCovers();
    loadFromPaste(draftOffer.json, true);
    try { applyMeta(JSON.parse(draftOffer.json)); } catch {}
    setPublishStatus(sameJson(draftOffer.baseJson, baseJson)
      ? { text: 'Restored your unpublished changes.' }
      : { text: 'Restored your unpublished changes. The shelf was changed elsewhere since then, and publishing will replace those changes.', error: true });
    setDraftOffer(null);
  };

  const discardDraft = () => { clearDraft(); setDraftOffer(null); };

  // After publishing, follow the build for that commit.
  const pollDeploy = (sha: string, live: boolean) => {
    const token = getToken();
    const started = Date.now();
    setDeploy({ state: 'waiting' });
    const tick = async () => {
      let d: Deploy = { state: 'waiting' };
      try { d = await deployStatus(token, sha, live); } catch {}
      setDeploy(d);
      const done = d.state === 'ready' || d.state === 'failed' || (d.state === 'no-access' && !live);
      if (!done && Date.now() - started < 8 * 60 * 1000) setTimeout(tick, 6000);
    };
    setTimeout(tick, 4000);
  };

  // --- DRAG TO REORDER ---
  // Works with a mouse, trackpad or finger. With a mouse, drag the whole card.
  // On a touch screen, drag by the #number handle, so the page still scrolls.
  const gridRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [dragFrom, setDragFrom] = useState(-1);
  const [dragOver, setDragOver] = useState(-1);
  const drag = useRef<{
    from: number; pointerId: number; x0: number; y0: number; x: number; y: number;
    scroll0: number; started: boolean; el: HTMLElement; over: number; raf: number;
  } | null>(null);
  const justDragged = useRef(false);

  const placeDragged = () => {
    const d = drag.current;
    if (!d || !d.started) return;
    const scrolled = (scrollRef.current?.scrollTop || 0) - d.scroll0;
    d.el.style.transform = `translate(${d.x - d.x0}px, ${d.y - d.y0 + scrolled}px) scale(1.03)`;
    // Which slot is under the pointer?
    let over = -1;
    Array.from(gridRef.current?.children || []).forEach((child, i) => {
      if (i === d.from) return;
      const r = child.getBoundingClientRect();
      if (d.x >= r.left && d.x <= r.right && d.y >= r.top && d.y <= r.bottom) over = i;
    });
    if (over !== d.over) { d.over = over; setDragOver(over); }
  };

  // Scrolls the editor while a book is held near its top or bottom edge.
  const autoScroll = () => {
    const d = drag.current;
    const box = scrollRef.current;
    if (!d || !box) return;
    const r = box.getBoundingClientRect();
    const edge = 70;
    const speed = d.y < r.top + edge ? -Math.ceil((r.top + edge - d.y) / 5) : d.y > r.bottom - edge ? Math.ceil((d.y - (r.bottom - edge)) / 5) : 0;
    if (speed) { box.scrollTop += speed; placeDragged(); }
    d.raf = requestAnimationFrame(autoScroll);
  };

  const startDrag = () => {
    const d = drag.current!;
    d.started = true;
    setDragFrom(d.from);
    d.raf = requestAnimationFrame(autoScroll);
  };

  const onSlotPointerDown = (i: number) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (shareMode || !slots[i] || e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('button, input, a, select, textarea')) return;
    const onHandle = !!target.closest('.admin-grip');
    if (e.pointerType !== 'mouse' && !onHandle) return;
    if (e.pointerType === 'mouse') e.preventDefault(); // no text selection while dragging
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      from: i, pointerId: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY,
      scroll0: scrollRef.current?.scrollTop || 0, started: false, el: e.currentTarget, over: -1, raf: 0,
    };
    // A finger on the handle starts dragging at once.
    if (onHandle && e.pointerType !== 'mouse') startDrag();
  };

  const onSlotPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    d.x = e.clientX;
    d.y = e.clientY;
    if (!d.started && Math.hypot(d.x - d.x0, d.y - d.y0) > 6) startDrag();
    placeDragged();
  };

  const onSlotPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    cancelAnimationFrame(d.raf);
    drag.current = null;
    if (!d.started) return;
    d.el.style.transform = '';
    setDragFrom(-1);
    setDragOver(-1);
    justDragged.current = true; // so letting go doesn't also count as a click
    setTimeout(() => { justDragged.current = false; }, 0);
    if (e.type === 'pointerup' && d.over >= 0 && d.over !== d.from) moveBook(d.from, d.over);
  };

  useEffect(() => {
    if (!orKey) { setModels([]); return; }
    const controller = new AbortController();
    fetch('https://openrouter.ai/api/v1/models', { signal: controller.signal, headers: { 'Authorization': `Bearer ${orKey}` } })
      .then(r => r.json())
      .then(data => {
        const list: { id: string; name: string; free: boolean }[] = (data?.data || [])
          .filter((m: any) => m.id.endsWith(':free') || (m.pricing?.prompt === 0 && m.pricing?.completion === 0))
          .map((m: any) => ({ id: m.id, name: m.name || m.id, free: true }))
          .concat(
            (data?.data || [])
              .filter((m: any) => !m.id.endsWith(':free') && (m.pricing?.prompt !== 0 || m.pricing?.completion !== 0))
              .map((m: any) => ({ id: m.id, name: m.name || m.id, free: false }))
          );
        setModels(list);
        const saved = localStorage.getItem(OR_STORAGE_KEY);
        if (saved && list.some(m => m.id === saved)) {
          setSelectedModel(saved);
        } else {
          const firstFree = list.find(m => m.free);
          setSelectedModel(firstFree?.id || list[0]?.id || '');
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [orKey]);

  useEffect(() => {
    if (selectedModel) localStorage.setItem(OR_STORAGE_KEY, selectedModel);
  }, [selectedModel]);

  return (
    <div className="ui-scope" style={{
      position: 'fixed', inset: 0, zIndex: 9999,
      background: 'var(--ui-page)', color: 'var(--ui-text)',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", "Scoutie Sans Variable", sans-serif',
      display: 'flex', flexDirection: 'column', overflow: 'hidden',
    }}>
      {/* HEADER (Share Studio replaces it with its own) */}
      {!shareMode && <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        flexWrap: 'wrap', gap: 8,
        padding: '12px 20px', borderBottom: '1px solid var(--ui-line)', flexShrink: 0,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, whiteSpace: 'nowrap' }}>
          <span style={{ fontSize: '0.65rem', fontWeight: 600, color: 'var(--ui-faint)', background: 'var(--ui-fill)', padding: '2px 8px', borderRadius: 4, letterSpacing: '0.05em' }}>
            ADMIN
          </span>
          <h1 style={{ fontSize: '1.1rem', fontWeight: 600 }}>Bookshelf Editor</h1>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', whiteSpace: 'nowrap', marginLeft: 'auto' }}>
          {import.meta.env.DEV && (
            <button onClick={saveLocal} disabled={savingShelf || !hasChanges} className="admin-save"
              title={hasChanges ? 'Save your books, look and share footer into content/books.json' : 'Everything is saved'}
              style={{ ...btnStyle({ small: true }), ...(!hasChanges ? { opacity: 0.45, cursor: 'default' } : {}) }}>
              {savingShelf ? 'Saving\u2026' : hasChanges ? 'Save' : 'Saved'}
            </button>
          )}
          <button onClick={reloadFromApp} style={btnStyle({ secondary: true, small: true })}>Reload from App</button>
          {onForgetKey && (
            <button onClick={() => { if (confirm('Remove your GitHub key from this device? You\u2019ll need to paste it again to edit.')) onForgetKey(); }}
              style={btnStyle({ secondary: true, small: true })}>Forget key</button>
          )}
          <button onClick={onClose} style={btnStyle({ small: true })}><X size={14} /></button>
        </div>
      </div>}

      {/* GUEST MODE */}
      {guest && !shareMode && (
        <div style={{ padding: '10px 20px', borderBottom: '1px solid var(--ui-line)', flexShrink: 0, background: 'var(--ui-fill2)', fontSize: '0.8rem', color: 'var(--ui-text2)', lineHeight: 1.45 }}>
          {IS_STATIC_SITE
            ? <><b style={{ color: 'var(--ui-text)' }}>Static site.</b> Edit your books, then use Export site to download the updated site and upload it again.</>
            : <><b style={{ color: 'var(--ui-text)' }}>Guest mode.</b> Look around, make share images, or create a static site. Nothing is published.</>}
        </div>
      )}

      {/* PUBLISH (live site only) */}
      {!import.meta.env.DEV && !guest && !shareMode && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
          padding: '8px 20px', borderBottom: '1px solid var(--ui-line)', flexShrink: 0, background: 'var(--ui-fill2)',
        }}>
          <select value={publishToTest ? 'test' : 'live'} disabled={publishing}
            onChange={e => { const t = e.target.value === 'test'; setPublishToTest(t); localStorage.setItem('bookshelf.publishTarget', t ? 'test' : 'live'); }}
            style={{ fontSize: '16px', padding: '4px 6px', borderRadius: 5, border: '1px solid var(--ui-border)', background: 'var(--ui-surface)', color: 'var(--ui-text)', maxWidth: '100%' }}>
            <option value="test">Test preview ({SITE.github.testBranch})</option>
            <option value="live">Live site ({SITE.github.branch})</option>
          </select>
          <button onClick={doPublish} disabled={publishing || !hasChanges}
            style={{ ...btnStyle({ small: true }), ...(publishing || !hasChanges ? { opacity: 0.45, cursor: publishing ? 'wait' : 'default' } : {}) }}>
            {publishing ? 'Publishing…' : 'Publish'}
          </button>
          <span style={{ fontSize: '0.75rem', color: publishStatus?.error ? 'var(--ui-danger)' : 'var(--ui-muted)', flex: '1 1 200px', lineHeight: 1.4 }}>
            {publishStatus
              ? <>{publishStatus.text}{publishStatus.result && <> <a href={publishStatus.result.url} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>View commit</a></>}</>
              : hasChanges ? 'Unpublished changes, saved on this device.' : 'No changes to publish.'}
            {publishToTest && !publishStatus?.result && testPreview?.state === 'ready' && testPreview.url && (
              <span style={{ display: 'block' }}>
                Current test preview{testPreview.date && <>, published {new Date(testPreview.date).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</>}. <a href={testPreview.url} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>Open it</a>
              </span>
            )}
            {deploy && publishStatus?.result && (
              <span style={{ display: 'block', color: deploy.state === 'failed' ? 'var(--ui-danger)' : deploy.state === 'ready' ? 'var(--ui-ok)' : 'var(--ui-muted)' }}>
                {(deploy.state === 'waiting' || (deploy.state === 'no-access' && publishStatus.result.branch === SITE.github.branch)) && <><span className="admin-spinner" style={{ width: 9, height: 9, marginRight: 5, verticalAlign: -1 }} />Waiting for the build…</>}
                {deploy.state === 'building' && <><span className="admin-spinner" style={{ width: 9, height: 9, marginRight: 5, verticalAlign: -1 }} />Building…</>}
                {deploy.state === 'ready' && (publishStatus.result.branch === SITE.github.branch
                  ? <>Live now. <a href={window.location.origin} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>Open the site</a></>
                  : <>Preview ready. {deploy.url && <a href={deploy.url} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>Open the preview</a>}</>)}
                {deploy.state === 'failed' && <>The build failed. {deploy.url && <a href={deploy.url} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>See why</a>}</>}
                {deploy.state === 'no-access' && publishStatus.result.branch !== SITE.github.branch && <>To see build progress here, give your key Deployments: Read-only.</>}
              </span>
            )}
          </span>
        </div>
      )}

      {/* UNPUBLISHED DRAFT */}
      {draftOffer && !shareMode && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
          padding: '10px 20px', borderBottom: '1px solid var(--ui-warn-line)', flexShrink: 0, background: 'var(--ui-warn-bg)',
        }}>
          <span style={{ fontSize: '0.8rem', flex: '1 1 200px', lineHeight: 1.4 }}>
            You have unpublished changes from {new Date(draftOffer.savedAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.
          </span>
          <button onClick={restoreDraft} style={btnStyle({ small: true })}>Restore</button>
          <button onClick={() => { if (confirm('Throw away these unpublished changes?')) discardDraft(); }} style={btnStyle({ secondary: true, small: true })}>Discard</button>
        </div>
      )}

      {/* SHARE STUDIO: takes over the screen with one toolbar */}
      {shareMode && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 10,
          padding: '10px 16px', paddingTop: 'max(10px, env(safe-area-inset-top))', borderBottom: '1px solid var(--ui-line)', flexShrink: 0,
        }}>
          <button onClick={() => { setShareMode(false); setSelectedForShare(new Set()); clearShareExtras(); }} style={btnStyle({ secondary: true, small: true })} aria-label="Close Share Studio"><X size={14} /></button>
          <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, lineHeight: 1.2 }}>
            <h1 style={{ fontSize: '1.05rem', fontWeight: 600, whiteSpace: 'nowrap' }}>Share Studio</h1>
            <span style={{ fontSize: '0.75rem', color: 'var(--ui-muted)', whiteSpace: 'nowrap' }}>
              {selectedForShare.size ? `${selectedForShare.size} of 12 picked` : 'Pick books, or add others next'}
            </span>
          </div>
          {(() => {
            const maxSel = Math.min(12, slots.filter(s => s !== null).length);
            const allSelected = maxSel > 0 && selectedForShare.size >= maxSel;
            return (
              <button onClick={() => {
                if (allSelected) setSelectedForShare(new Set());
                else setSelectedForShare(new Set(slots.map((_, i) => slots[i] ? i : -1).filter(i => i >= 0).slice(0, 12)));
              }} style={btnStyle({ secondary: true, small: true })}>
                {allSelected ? 'Clear' : 'Select all'}
              </button>
            );
          })()}
          <div style={{ flex: 1 }} />
          <button onClick={() => setStudioOpen(true)} style={btnStyle({ small: true })}
            title={selectedForShare.size === 0 ? 'Go on with no books picked, and add some just for sharing' : undefined}>
            Next
          </button>
        </div>
      )}

      <div ref={scrollRef} style={{ flex: 1, overflow: 'auto', padding: 16 }}>
        {/* SITE DETAILS, HOST IT YOURSELF, SHARE: side by side when there's room, stacked on a phone */}
        {!shareMode && (
          <div className="admin-cards" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: 12, marginBottom: 16 }}>
            {!isUpstream && updates && updates.length > 0 && (
              <div className="admin-update-card" style={{ ...cardStyle, background: 'var(--ui-ok-bg)' }}>
                <ArrowUpCircle size={18} style={{ color: 'var(--ui-ok)', flexShrink: 0 }} />
                <div style={{ flex: '1 1 0', minWidth: 0 }}>
                  <div style={{ fontSize: '0.88rem', fontWeight: 600 }}>Version {updates[0].version}</div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--ui-muted)', lineHeight: 1.4 }}>
                    New: {updates[0].name}. You have {CURRENT_VERSION}.
                  </div>
                </div>
                <button onClick={() => setUpdateOpen(true)} style={{ ...btnStyle({ small: true }), whiteSpace: 'nowrap', flexShrink: 0 }}>See what{'\u2019'}s new</button>
              </div>
            )}
            <div className="admin-site-card" style={{ ...cardStyle, background: 'var(--ui-fill2)' }}>
              <PenLine size={18} style={{ color: 'var(--ui-text2)', flexShrink: 0 }} />
              <div style={{ flex: '1 1 0', minWidth: 0 }}>
                <div style={{ fontSize: '0.88rem', fontWeight: 600 }}>Site details</div>
                <div style={{ fontSize: '0.75rem', color: 'var(--ui-muted)', lineHeight: 1.4 }}>Your site name, heading and menu.</div>
              </div>
              <button onClick={() => setSiteOpen(true)} style={{ ...btnStyle({ small: true }), whiteSpace: 'nowrap', flexShrink: 0 }}>Edit</button>
            </div>
            <div className="admin-static-card" style={{ ...cardStyle, background: 'var(--ui-fill2)' }}>
              <Globe size={18} style={{ color: 'var(--ui-text2)', flexShrink: 0 }} />
              <div style={{ flex: '1 1 0', minWidth: 0 }}>
                <div style={{ fontSize: '0.88rem', fontWeight: 600 }}>Host it yourself</div>
                <div style={{ fontSize: '0.75rem', color: 'var(--ui-muted)', lineHeight: 1.4 }}>Download your shelf as a website for any web host. No GitHub needed.</div>
              </div>
              <button onClick={() => setStaticOpen(true)} style={{ ...btnStyle({ small: true }), whiteSpace: 'nowrap', flexShrink: 0 }}>Export site</button>
            </div>
            <div style={{ ...cardStyle, background: 'linear-gradient(135deg, var(--ui-fill2), var(--ui-fill))' }}>
              <Share2 size={18} style={{ color: 'var(--ui-text2)', flexShrink: 0 }} />
              <div style={{ flex: '1 1 0', minWidth: 0 }}>
                <div style={{ fontSize: '0.88rem', fontWeight: 600 }}>Share your favorites</div>
                <div style={{ fontSize: '0.75rem', color: 'var(--ui-muted)', lineHeight: 1.4 }}>Pick up to 12 books and make an image for Instagram Stories or posts.</div>
              </div>
              <button onClick={() => { setShareMode(true); setSelectedForShare(new Set()); }} style={{ ...btnStyle({ small: true }), whiteSpace: 'nowrap', flexShrink: 0 }}>Create image</button>
            </div>
          </div>
        )}

        {/* ADD BOOK */}
        {!shareMode && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <div style={{ position: 'relative', display: 'inline-flex' }}>
              <button onClick={() => openEdit(NEW_BOOK)} disabled={filledCount >= SLOT_COUNT}
                title={filledCount >= SLOT_COUNT ? `The shelf is full (${SLOT_COUNT} books). Remove one first.` : 'Add a book at the top'}
                style={{ ...btnStyle({ small: false }), borderTopRightRadius: 0, borderBottomRightRadius: 0, ...(filledCount >= SLOT_COUNT ? { opacity: 0.45, cursor: 'default' } : {}) }}>
                <Plus size={15} /> Add book
              </button>
              <button onClick={() => setAddMenu(v => !v)} disabled={filledCount >= SLOT_COUNT} aria-label="More ways to add books" aria-expanded={addMenu}
                style={{ ...btnStyle({ small: false }), padding: '7px 8px', borderTopLeftRadius: 0, borderBottomLeftRadius: 0, borderLeft: '1px solid rgba(255,255,255,0.25)', ...(filledCount >= SLOT_COUNT ? { opacity: 0.45, cursor: 'default' } : {}) }}>
                <ChevronDown size={15} />
              </button>
              {addMenu && <>
                <div onClick={() => setAddMenu(false)} style={{ position: 'fixed', inset: 0, zIndex: 20 }} />
                <div role="menu" style={{ position: 'absolute', top: 'calc(100% + 6px)', left: 0, zIndex: 21, background: 'var(--ui-surface)', border: '1px solid var(--ui-border)', borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,0.12)', padding: 4, minWidth: 210 }}>
                  <button role="menuitem" onClick={() => { setAddMenu(false); setImportOpen(true); }}
                    style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '9px 10px', border: 'none', borderRadius: 5, background: 'transparent', fontSize: '0.85rem', cursor: 'pointer', textAlign: 'left', color: 'var(--ui-text)' }}>
                    <BookDown size={15} /> Import from Goodreads…
                  </button>
                  {missingPages > 0 && (
                    <button role="menuitem" onClick={() => { setAddMenu(false); fillPages(); }} disabled={filling}
                      style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '9px 10px', border: 'none', borderRadius: 5, background: 'transparent', fontSize: '0.85rem', cursor: 'pointer', textAlign: 'left', color: 'var(--ui-text)' }}>
                      <BookDown size={15} /> Fill page counts ({missingPages})
                    </button>
                  )}
                </div>
              </>}
            </div>
            <button onClick={() => setDecorPickFor(NEW_BOOK)} disabled={filledCount >= SLOT_COUNT} className="admin-add-decor"
              title={filledCount >= SLOT_COUNT ? `The shelf is full (${SLOT_COUNT} slots). Remove one first.` : 'Add a cactus, a camera or another little thing to the shelf'}
              style={{ ...btnStyle({ secondary: true }), ...(filledCount >= SLOT_COUNT ? { opacity: 0.45, cursor: 'default' } : {}) }}>
              <Flower2 size={15} /> Add decoration
            </button>
            {filledCount >= SLOT_COUNT && (
              <span style={{ fontSize: '0.75rem', color: 'var(--ui-muted)' }}>The shelf is full. Remove something to add another.</span>
            )}
          </div>
        )}
        {!shareMode && hasDecor && !useVitsoeShelf && <MinimalDecorWarning />}

        {(import.meta.env.DEV || showAdvanced) && !shareMode && <>
        {/* LOAD SECTION */}
        <div style={{
          background: 'var(--ui-fill2)', border: '1px solid var(--ui-line)', borderRadius: 8,
          padding: 20, marginBottom: 20,
          display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-start',
        }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            <label style={{ ...labelStyle, marginTop: 0 }}>
              Upload <code>content/books.json</code>
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.ts,.txt"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) loadFromFile(file);
              }}
              style={{ fontSize: '0.85rem', width: '100%' }}
            />
          </div>
          <div style={{ alignSelf: 'flex-end', paddingBottom: 2 }}>
            <span style={{ color: 'var(--ui-faint)', fontSize: '0.8rem' }}>or</span>
          </div>
          <div style={{ flex: 2, minWidth: 250 }}>
            <label style={{ ...labelStyle, marginTop: 0 }}>
              Or paste its contents here
            </label>
            <textarea
              value={pasteText}
              onChange={e => setPasteText(e.target.value)}
              placeholder="Paste everything from content/books.json"
              style={{
                width: '100%', height: 80, fontFamily: '"SF Mono", "Menlo", "Consolas", monospace',
                fontSize: '0.75rem', padding: 8, border: '1px solid var(--ui-border)', borderRadius: 4,
                resize: 'vertical',
              }}
            />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignSelf: 'flex-end' }}>
            <button onClick={handleLoadClick} style={btnStyle({ small: false })}><Upload size={14} /> Load</button>
            <button onClick={() => fileInputRef.current?.click()} style={btnStyle({ secondary: true, small: true })}><RotateCw size={12} /> Refresh</button>
          </div>
        </div>

        </>}

        {/* GRID */}
        <div ref={gridRef} style={{
          display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))',
          gap: 10, marginBottom: 20,
        }}>
          {slots.map((book, i) => book && (
            <div key={i}
              className={`admin-slot${dragFrom === i ? ' dragging' : ''}${dragOver === i ? ' drag-over' : ''}`}
              onPointerDown={onSlotPointerDown(i)}
              onPointerMove={onSlotPointerMove}
              onPointerUp={onSlotPointerUp}
              onPointerCancel={onSlotPointerUp}
              onDragStart={e => e.preventDefault()}
              onClickCapture={e => { if (justDragged.current) { e.stopPropagation(); e.preventDefault(); } }}
              style={{
                background: book ? 'var(--ui-surface)' : 'var(--ui-fill2)',
                border: selectedForShare.has(i) ? '2px solid var(--ui-ink)' : book ? '1px solid var(--ui-line)' : '1px dashed var(--ui-border)',
                borderRadius: 8, padding: 10, position: 'relative',
                display: 'flex', flexDirection: 'column', gap: 5,
                cursor: book ? (shareMode ? 'pointer' : 'grab') : 'pointer',
                minHeight: book ? 'auto' : 130,
                alignItems: book ? 'stretch' : 'center',
                justifyContent: book ? undefined : 'center',
                color: book ? undefined : 'var(--ui-faint)',
                fontSize: book ? undefined : '0.85rem',
                transition: 'box-shadow 0.15s',
              }}
              onClick={() => {
                if (shareMode && book) { toggleShareSelection(i); return; }
                // Tapping a decoration lets you swap it for another one, or
                // change the size, label or image of your own.
                if (isDecor(book)) { if (book.decor === CUSTOM_DECOR) openCustomDecor(i); else setDecorPickFor(i); return; }
                // Tapping a book opens it for editing.
                openEdit(i);
              }}
            >
              {book ? (
                <>
                  {!shareMode && book.id in toReview && (
                    <div title="Just imported: open it to look over the blurb" style={{
                      position: 'absolute', top: 4, right: 4, zIndex: 2, fontSize: '0.62rem', fontWeight: 600,
                      color: '#fff', background: '#d97706', padding: '3px 7px', borderRadius: 999, pointerEvents: 'none',
                    }}>New</div>
                  )}
                  {!shareMode && pagesMissed.has(book.id) && !isDecor(book) && !(book.pages && book.pages > 0) && (
                    <div title="No page count found: open it to add one" aria-label="No page count" style={{
                      position: 'absolute', top: 4, right: book.id in toReview ? 46 : 4, zIndex: 2, width: 20, height: 20, borderRadius: 10,
                      display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.72rem', fontWeight: 700,
                      color: '#fff', background: '#d97706', pointerEvents: 'none',
                    }}>!</div>
                  )}
                  {shareMode ? (
                    <div aria-label={selectedForShare.has(i) ? 'Picked' : 'Not picked'} style={{
                      position: 'absolute', top: 6, left: 6, zIndex: 2, width: 26, height: 26, borderRadius: 13,
                      display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700,
                      background: selectedForShare.has(i) ? 'var(--ui-ink)' : 'rgba(255,255,255,0.9)', color: 'var(--ui-on-ink)',
                      border: selectedForShare.has(i) ? 'none' : '1.5px solid var(--ui-border)', boxShadow: '0 1px 3px rgba(0,0,0,0.15)',
                    }}>
                      {selectedForShare.has(i) ? [...selectedForShare].indexOf(i) + 1 : ''}
                    </div>
                  ) : (
                    <div className="admin-grip" title="Drag to move" onClick={e => e.stopPropagation()}
                      style={{ position: 'absolute', top: 4, left: 4, zIndex: 2, fontSize: '0.65rem', fontWeight: 600, color: 'var(--ui-muted)', background: 'rgba(245,245,245,0.92)', padding: '5px 8px 5px 5px', borderRadius: 5, touchAction: 'none', cursor: 'grab', userSelect: 'none' }}>
                      <GripVertical size={12} style={{ verticalAlign: 'middle', marginRight: 2 }} />#{i + 1}
                    </div>
                  )}
                  {isDecor(book) ? (
                    <>
                      <DecorThumb def={decorDefOf(book)} />
                      <div style={{ fontSize: '0.82rem', fontWeight: 600, lineHeight: 1.3, overflowWrap: 'break-word' }}>{decorDefOf(book)?.label ?? 'Unknown decoration'}</div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--ui-muted)' }}>{book.decor === CUSTOM_DECOR ? (customDecor(book)?.frame ? 'Your photo' : 'Your decoration') : 'Decoration'}</div>
                      {!shareMode && (
                        <div style={{ display: 'flex', gap: 5, marginTop: 'auto', paddingTop: 4 }}>
                          <button onClick={(e) => { e.stopPropagation(); const label = decorDefOf(book)?.label ?? 'decoration'; if (confirmRemove(book.decor === CUSTOM_DECOR ? label : label.toLowerCase())) removeBook(i); }} style={{ ...btnStyle({ secondary: true, small: true }), color: 'var(--ui-danger)' }}>Remove</button>
                        </div>
                      )}
                    </>
                  ) : (<>
                  <div style={{
                    width: '100%', aspectRatio: aspectRatioCache.get(book.id) || 2/3, background: 'var(--ui-fill)', borderRadius: 4,
                    overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}>
                    <BookCover book={book} />
                  </div>
                  <div style={{ fontSize: '0.82rem', fontWeight: 600, lineHeight: 1.3, overflowWrap: 'break-word' }}>
                    {book.title}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--ui-muted)' }}>{book.author}</div>
                  <div style={{ fontSize: '0.68rem', color: 'var(--ui-faint)' }}>{book.year || ''}</div>
                  {!shareMode && (
                    <div style={{ display: 'flex', gap: 5, marginTop: 'auto', paddingTop: 4 }}>
                      <button onClick={(e) => { e.stopPropagation(); setShareMode(true); setSelectedForShare(new Set([i])); }}
                        title="Make a share image, starting with this book"
                        style={btnStyle({ secondary: true, small: true })}><Share2 size={12} /> Share</button>
                      <button onClick={(e) => { e.stopPropagation(); if (confirmRemove(book.title)) removeBook(i); }} style={{ ...btnStyle({ secondary: true, small: true }), color: 'var(--ui-danger)' }}>Remove</button>
                    </div>
                  )}
                  </>)}
                </>
              ) : (
                <span onClick={() => openEdit(i)} style={{ cursor: 'pointer' }}>+ Empty slot #{i + 1}</span>
              )}
            </div>
          ))}
        </div>

        {/* Editing extras, hidden while picking books to share */}
        {!shareMode && <>
        <div style={{ fontSize: '0.8rem', color: 'var(--ui-muted)', textAlign: 'center', margin: '-6px 0 20px' }}>
          {filledCount}/{SLOT_COUNT} slots used
        </div>

        {/* LOOK: shelf style and light/dark, published with the books */}
        <div className="admin-look" style={{ display: 'flex', flexWrap: 'wrap', gap: '12px 24px', alignItems: 'center', justifyContent: 'center', margin: '0 0 22px' }}>
          <LookSelect label="Shelf" value={shelfStyle} onChange={v => setShelfStyle(v as ShelfStyle)} items={SHELF_OPTIONS} />
          <LookSwitch label="Mode" value={colorMode} onChange={v => setColorMode(v as ColorMode)}
            items={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'auto', label: 'Auto' }]}
            title="Auto follows each visitor's device setting" />
          <LookSwitch label="Wear" value={wear} onChange={v => setWear(v as Wear)} items={WEAR_OPTIONS}
            title="Makes the covers look read and handled" />
          <LookSwitch label="Sort" value={sortOrder.startsWith('year') ? 'year' : sortOrder}
            onChange={v => setSortOrder(v === 'year' ? (sortOrder.startsWith('year') ? sortOrder : 'year-desc') : v as SortOrder)}
            items={SORT_OPTIONS} title="How visitors see your books ordered. Decorations stay where you put them." />
          {sortOrder.startsWith('year') && (
            <LookSwitch label="Year" value={sortOrder} onChange={v => setSortOrder(v as SortOrder)}
              items={[{ value: 'year-desc', label: 'Newest first' }, { value: 'year-asc', label: 'Oldest first' }]} />
          )}
        </div>
        {sortOrder !== 'manual' && (
          <div style={{ fontSize: '0.78rem', color: 'var(--ui-muted)', textAlign: 'center', margin: '-10px auto 22px', maxWidth: 580 }}>
            {SORT_NOTES[sortOrder]} Your own order is kept for Manual.
          </div>
        )}
        {hasDecor && !useVitsoeShelf && <div style={{ margin: '-10px auto 22px', maxWidth: 520 }}><MinimalDecorWarning /></div>}

        {!shareMode && (
          <div className="admin-version" style={{ fontSize: '0.72rem', color: 'var(--ui-faint)', margin: '0 0 10px' }}>
            <a href={`https://github.com/${UPSTREAM}/releases/tag/v${CURRENT_VERSION}`} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>Shelf Expression {CURRENT_VERSION}</a>{updates && !updates.length ? ', up to date' : ''}
          </div>
        )}
        {!import.meta.env.DEV && (
          <button onClick={() => setShowAdvanced(v => !v)} style={{ ...btnStyle({ secondary: true, small: true }), marginBottom: 12 }}>
            {showAdvanced ? 'Hide advanced' : 'Advanced: load or copy books.json'}
          </button>
        )}

        {/* CODE OUTPUT */}
        {(import.meta.env.DEV || showAdvanced) && <div style={{ background: 'var(--ui-fill2)', border: '1px solid var(--ui-line)', borderRadius: 8, padding: 16 }}>
          <div style={{ display: 'flex', gap: 8, marginBottom: 8, alignItems: 'center' }}>
            <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--ui-text2)' }}>Generated Code</span>
            <button onClick={generateCode} style={{ ...btnStyle({ small: true }), marginLeft: 'auto' }}>&#9889; Generate</button>
            <button onClick={copyCode} style={btnStyle({ secondary: true, small: true })}><Copy size={12} /> Copy</button>
            <span style={{ fontSize: '0.72rem', color: 'var(--ui-faint)' }}>
              {generatedCode ? `${filledCount} books encoded` : ''}
            </span>
          </div>
          <textarea readOnly value={generatedCode} placeholder="Click 'Generate' to build your books.json"
            style={{
              width: '100%', minHeight: 200, fontFamily: '"SF Mono", "Menlo", "Consolas", monospace',
              fontSize: '0.7rem', lineHeight: 1.6, padding: 10, border: '1px solid var(--ui-border)',
              borderRadius: 5, resize: 'vertical', whiteSpace: 'pre', background: 'var(--ui-surface)',
            }}
          />
          <div style={{ fontSize: '0.72rem', color: 'var(--ui-faint)', marginTop: 8 }}>
            Copy this and paste it into <strong>content/books.json</strong>, replacing everything in the file.
            The app will reload with your updated selection.
          </div>
        </div>}
        </>}
      </div>

      <style>{`
        .admin-spinner { display: inline-block; width: 12px; height: 12px; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: admin-spin 0.7s linear infinite; }
        @keyframes admin-spin { to { transform: rotate(360deg); } }
        .admin-result { transition: border-color 0.15s, box-shadow 0.15s; }
        /* Phones: full-screen edit window, no zoom-on-focus, swipeable rows. */
        @media (max-width: 600px) {
          .admin-modal-wrap { padding: 0 !important; align-items: stretch !important; }
          .admin-modal { max-width: none !important; max-height: none !important; height: 100%; border-radius: 0 !important; padding-top: env(safe-area-inset-top); padding-bottom: env(safe-area-inset-bottom); }
          .admin-modal input, .admin-modal textarea, .admin-modal select { font-size: 16px !important; }
          .admin-modal button { min-height: 34px; }
          .admin-results { grid-template-columns: none !important; grid-auto-flow: column; grid-auto-columns: 112px; overflow-x: auto !important; overflow-y: hidden !important; max-height: none !important; scroll-snap-type: x proximity; -webkit-overflow-scrolling: touch; }
          .admin-results > * { scroll-snap-align: start; }
          .admin-cover-opts { flex-wrap: nowrap !important; overflow-x: auto; padding: 3px 3px 4px; }
          .admin-cover-opts > * { flex-shrink: 0; }
          .admin-cover-big { width: 92px !important; }
          .admin-syn { flex-wrap: wrap; justify-content: space-between; }
          .admin-syn textarea { order: -1; flex: 1 1 100% !important; min-height: 160px; }
        }
        .admin-slot { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
        .admin-slot.dragging { z-index: 10; box-shadow: 0 12px 32px rgba(0,0,0,0.18) !important; cursor: grabbing !important; transition: none !important; }
        .admin-slot.drag-over { outline: 2px solid var(--ui-ink); outline-offset: 2px; }
        .admin-result:hover, .admin-result:focus-visible { border-color: var(--ui-border) !important; box-shadow: 0 2px 8px rgba(0,0,0,0.06); }
      `}</style>

      {/* GOODREADS IMPORT */}
      {importOpen && (
        <GoodreadsImport
          existing={slots.filter((b): b is Book => b !== null)}
          freeSlots={SLOT_COUNT - filledCount}
          slotCount={SLOT_COUNT}
          gbKey={gbKey}
          onClose={() => setImportOpen(false)}
          onAdd={books => {
            // Imported books fill the free slots after the ones already there.
            setSlots(prev => compact([...prev.filter((b): b is Book => b !== null), ...books]));
            setToReview(prev => {
              const n = { ...prev };
              for (const b of books) n[b.id] = REVIEW_SESSIONS;
              writeReview(n);
              return n;
            });
            setImportOpen(false);
            showToast(`Added ${books.length} ${books.length === 1 ? 'book' : 'books'} from Goodreads. Tap each one marked New to look over its blurb.`);
          }}
        />
      )}

      {/* SHARE STUDIO */}
      {studioOpen && (
        <ShareStudio
          books={[...selectedForShare].map(i => slots[i]).filter((b): b is Book => b !== null && (!isDecor(b) || !!decorDefOf(b)))}
          loadCover={loadCover}
          footer={footerText}
          onFooterChange={changeFooter}
          toast={showToast}
          gbKey={gbKey}
          summarize={orKey && selectedModel ? shortenText : undefined}
          onClose={order => {
            // Keep the order and picks from the studio.
            setSelectedForShare(new Set(order.map(b => slots.findIndex(s => s?.id === b.id)).filter(i => i >= 0)));
            setStudioOpen(false);
          }}
        />
      )}

      {siteOpen && (
        <SiteDetailsPanel bookCount={bookCount} onClose={() => setSiteOpen(false)} toTest={publishToTest}
          target={import.meta.env.DEV ? 'local' : guest || IS_STATIC_SITE ? 'device' : 'github'} />
      )}

      {updateOpen && updates && (
        <UpdatePanel releases={updates} guest={guest} hasUnpublished={hasChanges} onClose={() => setUpdateOpen(false)} />
      )}
      {staticOpen && (
        <StaticSitePanel bookCount={bookCount} onClose={() => setStaticOpen(false)}
          getContent={() => JSON.parse(buildJson())} />
      )}

      {/* DECORATION PICKER */}
      {decorPickFor !== -1 && (
        <div className="admin-modal-wrap admin-decor-wrap" style={{
          position: 'fixed', inset: 0, zIndex: 10000,
          background: 'rgba(0,0,0,0.35)', display: 'flex',
          alignItems: 'center', justifyContent: 'center', padding: 20,
        }} onClick={() => setDecorPickFor(-1)}>
          <div className="admin-modal admin-decor-picker" role="dialog" aria-label="Choose a decoration" style={{
            background: 'var(--ui-surface)', borderRadius: 12, width: '100%', maxWidth: 560,
            maxHeight: '90vh', overflow: 'hidden', display: 'flex', flexDirection: 'column',
            boxShadow: '0 20px 60px rgba(0,0,0,0.15)',
          }} onClick={e => e.stopPropagation()}>
            <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--ui-line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontWeight: 600, fontSize: '0.95rem' }}>{decorPickFor === NEW_BOOK ? 'Add a decoration' : `Change decoration #${decorPickFor + 1}`}</span>
              <button onClick={() => setDecorPickFor(-1)} aria-label="Close" style={btnStyle({ secondary: true, small: true })}><X size={14} /></button>
            </div>
            <div style={{ padding: '14px 18px 18px', overflow: 'auto' }}>
              <div style={{ fontSize: '0.75rem', color: 'var(--ui-muted)', marginBottom: 12, lineHeight: 1.45 }}>
                It stands in a slot like a book, at its real size next to a paperback. {decorPickFor === NEW_BOOK ? 'It goes in at the top; drag it where you want it.' : ''}
              </div>
              {!useVitsoeShelf && <div style={{ marginBottom: 12 }}><MinimalDecorWarning /></div>}
              <div className="admin-decor-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))', gap: 10 }}>
                {DECOR_CATALOGUE.map(d => {
                  const current = decorPickFor >= 0 && decorById(slots[decorPickFor]?.decor)?.id === d.id;
                  return (
                    <button key={d.id} onClick={() => pickDecor(d.id)} className="admin-result"
                      style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 6, padding: 8, minHeight: 0,
                        background: 'var(--ui-surface)', border: current ? '2px solid var(--ui-ink)' : '1px solid var(--ui-line)', borderRadius: 8, cursor: 'pointer', font: 'inherit', color: 'var(--ui-text)' }}>
                      <DecorThumb def={d} />
                      <span style={{ fontSize: '0.78rem', fontWeight: 600, textAlign: 'center' }}>{d.label}</span>
                    </button>
                  );
                })}
                {/* The photo frame: your own photo in a black frame */}
                <button onClick={() => frameFileRef.current?.click()} disabled={decorBusy} className="admin-result admin-decor-frame"
                  style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 6, padding: 8, minHeight: 0,
                    background: 'var(--ui-surface)', border: '1px solid var(--ui-line)', borderRadius: 8, cursor: decorBusy ? 'progress' : 'pointer', font: 'inherit', color: 'var(--ui-text)' }}>
                  <div style={{ width: '100%', aspectRatio: 2 / 3, borderRadius: 4, background: 'var(--ui-fill2)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', position: 'relative', paddingBottom: '8%' }}>
                    <div style={{ width: '78%', aspectRatio: 1, position: 'relative' }}>
                      <div style={{ position: 'absolute', inset: '17%', background: 'var(--ui-ph)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--ui-muted)' }}>
                        {decorBusy ? <span className="admin-spinner" /> : <ImagePlus size={16} strokeWidth={1.6} />}
                      </div>
                      <img src={PHOTO_FRAME.src} alt="" draggable={false} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
                    </div>
                  </div>
                  <span style={{ fontSize: '0.78rem', fontWeight: 600, textAlign: 'center' }}>Photo frame</span>
                </button>
                {/* Your own: a transparent PNG or WebP */}
                <button onClick={() => decorFileRef.current?.click()} disabled={decorBusy} className="admin-result admin-decor-upload"
                  style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 6, padding: 8, minHeight: 0,
                    background: 'var(--ui-surface)', border: '1px dashed var(--ui-border)', borderRadius: 8, cursor: decorBusy ? 'progress' : 'pointer', font: 'inherit', color: 'var(--ui-text)' }}>
                  <div style={{ width: '100%', aspectRatio: 2 / 3, borderRadius: 4, background: 'var(--ui-fill2)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, color: 'var(--ui-muted)' }}>
                    {decorBusy ? <span className="admin-spinner" /> : <ImagePlus size={22} strokeWidth={1.6} />}
                    <span style={{ fontSize: '0.66rem', lineHeight: 1.3, textAlign: 'center', padding: '0 6px' }}>Transparent PNG</span>
                  </div>
                  <span style={{ fontSize: '0.78rem', fontWeight: 600, textAlign: 'center' }}>Upload your own</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <input ref={decorFileRef} type="file" accept="image/png,image/webp" style={{ display: 'none' }}
        onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) pickDecorFile(f); }} />
      <input ref={frameFileRef} type="file" accept="image/*" style={{ display: 'none' }}
        onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) pickFramePhoto(f); }} />

      {/* YOUR OWN DECORATION */}
      {customDraft && (
        <CustomDecorSheet draft={customDraft} busy={decorBusy}
          onChange={patch => setCustomDraft(prev => prev && { ...prev, ...patch })}
          onReplace={() => (customDraft.frame ? frameFileRef : decorFileRef).current?.click()}
          onBuiltIn={customDraft.at >= 0 ? () => { const at = customDraft.at; setCustomDraft(null); setDecorPickFor(at); } : undefined}
          onSave={saveCustomDecor}
          onClose={() => setCustomDraft(null)} />
      )}

      {/* EDIT MODAL */}
      {editingIndex !== -1 && (
        <div className="admin-modal-wrap" style={{
          position: 'fixed', inset: 0, zIndex: 10000,
          background: 'rgba(0,0,0,0.35)', display: 'flex',
          alignItems: 'center', justifyContent: 'center', padding: 20,
        }} onClick={() => setEditingIndex(-1)}>
          <div className="admin-modal" style={{
            background: 'var(--ui-surface)', borderRadius: 12, width: '100%', maxWidth: 660,
            maxHeight: '90vh', overflow: 'hidden', display: 'flex', flexDirection: 'column',
            boxShadow: '0 20px 60px rgba(0,0,0,0.15)',
          }} onClick={e => e.stopPropagation()}>
            <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--ui-line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontWeight: 600, fontSize: '0.95rem' }}>{editingIndex === NEW_BOOK ? 'Add a book' : `Edit book #${editingIndex + 1}`}</span>
              <button onClick={() => setEditingIndex(-1)} style={btnStyle({ secondary: true, small: true })}><X size={14} /></button>
            </div>

            <div style={{ padding: '14px 18px', overflow: 'auto', flex: 1 }}>
              {/* Search */}
              <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                <input value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Title" style={inputStyle}
                  onKeyDown={e => e.key === 'Enter' && doSearch()} />
                <input value={searchAuthorQuery} onChange={e => setSearchAuthorQuery(e.target.value)}
                  placeholder="Author" style={{ ...inputStyle, maxWidth: 160 }}
                  onKeyDown={e => e.key === 'Enter' && doSearch()} />
                <button onClick={doSearch} style={btnStyle({ small: true })} disabled={searching}>
                  {searching ? <span className="admin-spinner" /> : <Search size={14} />}
                </button>
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--ui-muted)', marginBottom: 6 }}>{searchStatus}</div>

              {searchResults.length > 0 && (
                <div className="admin-results" style={{
                  display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(118px, 1fr))', gap: 8,
                  maxHeight: 300, overflow: 'auto', padding: 2, marginBottom: 14,
                }}>
                  {searchResults.map(r => (
                    <button key={r.key} type="button" onClick={() => selectResult(r)} className="admin-result"
                      style={{
                        display: 'flex', flexDirection: 'column', gap: 4, padding: 6, textAlign: 'left',
                        border: '1px solid var(--ui-line)', borderRadius: 8, background: 'var(--ui-surface)', cursor: 'pointer',
                        font: 'inherit', color: 'inherit',
                      }}>
                      <div style={{ width: '100%', aspectRatio: '2 / 3', borderRadius: 4, background: 'var(--ui-fill)', overflow: 'hidden' }}>
                        {r.thumb && (
                          <img src={r.thumb} alt="" loading="lazy"
                            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                            onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }} />
                        )}
                      </div>
                      <div style={{ fontWeight: 600, fontSize: '0.74rem', lineHeight: 1.25 }}>{r.title}</div>
                      <div style={{ fontSize: '0.68rem', color: 'var(--ui-muted)', lineHeight: 1.25 }}>{r.author || 'Unknown author'}</div>
                      <div style={{ fontSize: '0.62rem', color: 'var(--ui-faint)', lineHeight: 1.3 }}>
                        {[r.year, r.publisher].filter(Boolean).join(' · ') || '\u00a0'}
                        <br />{r.sources.join(' · ')}
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {/* Form */}
              <label style={labelStyle}>Title</label>
              <input value={editTitle} onChange={e => setEditTitle(e.target.value)} style={inputStyle} />

              <div style={{ display: 'flex', gap: 8 }}>
                <div style={{ flex: 1 }}>
                  <label style={labelStyle}>Author</label>
                  <input value={editAuthor} onChange={e => setEditAuthor(e.target.value)} style={inputStyle} />
                </div>
                <div style={{ maxWidth: 90 }}>
                  <label style={labelStyle}>Year</label>
                  <input value={editYear} onChange={e => setEditYear(e.target.value)} style={inputStyle} />
                </div>
                <div style={{ maxWidth: 90 }}>
                  <label style={labelStyle}>Pages</label>
                  <input value={editPages} onChange={e => setEditPages(e.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" style={inputStyle} />
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <div style={{ flex: 1 }}>
                  <label style={labelStyle}>ISBN</label>
                  <input value={editIsbn} onChange={e => setEditIsbn(e.target.value)} style={inputStyle} placeholder="Names the cover file" />
                </div>
                <div style={{ flex: 1 }}>
                  <label style={labelStyle}>
                    Goodreads <span style={{ fontWeight: 400, color: 'var(--ui-faint)' }}>(link or ID)</span>
                  </label>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <input value={editGr} onChange={e => { setEditGr(goodreadsIdFrom(e.target.value)); setGrStatus(null); }}
                      style={inputStyle} placeholder="Paste a Goodreads link" />
                    {/^\d+$/.test(editGr) && (
                      <a href={`https://www.goodreads.com/book/show/${editGr}`} target="_blank" rel="noreferrer"
                        style={{ ...btnStyle({ secondary: true, small: true }), textDecoration: 'none', whiteSpace: 'nowrap' }}>
                        Open ↗
                      </a>
                    )}
                  </div>
                </div>
              </div>
              {grStatus && (
                <div style={{ fontSize: '0.7rem', color: grStatus.warn ? 'var(--ui-warn)' : 'var(--ui-muted)', marginTop: 4, textAlign: 'right' }}>
                  {grStatus.text}
                  {grStatus.warn && !editGr && (editTitle || editAuthor) && (
                    <> <a href={`https://www.goodreads.com/search?q=${encodeURIComponent(`${editTitle} ${editAuthor}`.trim())}`}
                      target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>Search Goodreads ↗</a></>
                  )}
                </div>
              )}

              <div style={{ display: 'flex', gap: 8 }}>
                <label style={{ ...labelStyle, flex: 1 }}>Link title</label>
                <label style={{ ...labelStyle, flex: 1 }}>Link URL</label>
                <div style={{ width: 36, flexShrink: 0 }} />
              </div>
              {editLinks.map((link, i) => (
                <div key={i} style={{ marginTop: i ? 6 : 0 }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'stretch' }}>
                    <input value={link.label} onChange={e => setLink(i, { label: e.target.value })} style={{ ...inputStyle, flex: 1, minWidth: 0 }} placeholder="Read more" aria-label={`Link ${i + 1} title`} />
                    <input value={link.url} onChange={e => setLink(i, { url: e.target.value })} onBlur={() => { const u = normLinkUrl(link.url); if (u) setLink(i, { url: u }); }}
                      inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} style={{ ...inputStyle, flex: 1, minWidth: 0 }} placeholder="https://" aria-label={`Link ${i + 1} URL`} />
                    {i === 0 ? (
                      <button type="button" onClick={() => setEditLinks(ls => ls.length < MAX_LINKS ? [...ls, { label: '', url: '' }] : ls)}
                        disabled={editLinks.length >= MAX_LINKS} aria-label="Add another link" title="Add another link"
                        style={{ ...linkBtn, opacity: editLinks.length >= MAX_LINKS ? 0.35 : 1, cursor: editLinks.length >= MAX_LINKS ? 'default' : 'pointer' }}><Plus size={15} /></button>
                    ) : (
                      <button type="button" onClick={() => setEditLinks(ls => ls.filter((_, j) => j !== i))}
                        aria-label={`Remove link ${i + 1}`} title="Remove this link" style={linkBtn}><Minus size={15} /></button>
                    )}
                  </div>
                  {link.url.trim() && !normLinkUrl(link.url) && (
                    <div style={{ fontSize: '0.7rem', color: 'var(--ui-warn)', marginTop: 4, textAlign: 'right' }}>That doesn’t look like a web address.</div>
                  )}
                </div>
              ))}

              <label style={labelStyle}>
                Cover {coversLoading && <span style={{ fontWeight: 400, color: 'var(--ui-faint)' }}>· finding the sharpest versions…</span>}
              </label>
              {coverOptions.length > 0 ? (
                <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
                  <img className="admin-cover-big" src={coverOptions[coverIndex]?.preview || coverOptions[coverIndex]?.url || ''} alt="Selected cover"
                    style={{ width: 110, height: 'auto', borderRadius: 4, background: 'var(--ui-fill)', border: '1px solid var(--ui-line)', flexShrink: 0 }}
                    onError={e => { (e.target as HTMLImageElement).style.opacity = '0.3'; }} />
                  <div className="admin-cover-opts" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, flex: 1 }}>
                    {coverOptions.map((c, idx) => {
                      const low = c.h !== undefined && c.h < LOW_RES_HEIGHT;
                      const selected = idx === coverIndex;
                      return (
                        <button key={c.url + idx} type="button" onClick={() => setCoverIndex(idx)}
                          title={c.label}
                          style={{
                            width: 64, padding: 0, border: 'none', background: 'none', cursor: 'pointer',
                            font: 'inherit', textAlign: 'center',
                          }}>
                          <img src={c.preview || c.url} alt=""
                            style={{
                              width: 64, height: 96, objectFit: 'cover', borderRadius: 4, display: 'block',
                              background: 'var(--ui-fill)',
                              outline: selected ? '2px solid var(--ui-ink)' : '1px solid var(--ui-border)',
                              outlineOffset: selected ? 2 : 0,
                              opacity: low && !selected ? 0.6 : 1,
                            }} />
                          <div style={{ fontSize: '0.6rem', color: 'var(--ui-muted)', marginTop: 4, lineHeight: 1.25 }}>
                            {c.isCurrent ? 'Current' : c.label}
                          </div>
                          {c.h !== undefined && (
                            <div style={{ fontSize: '0.58rem', color: low ? 'var(--ui-warn)' : 'var(--ui-faint)', lineHeight: 1.25 }}>
                              {low ? 'Low-res · ' : ''}{c.w}×{c.h}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div style={{ fontSize: '0.75rem', color: 'var(--ui-faint)', padding: '8px 0' }}>
                  {coversLoading ? 'Looking for covers…' : 'No covers yet. Search and pick a book to see cover options.'}
                </div>
              )}

              <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6 }}>
                {(
                  <>
                    <input
                      type="file" accept="image/*"
                      id="cover-file-input" style={{ display: 'none' }}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const isbn = editIsbn.trim() || (editingIndex === NEW_BOOK ? 'new' : String(editingIndex + 1));
                        // Live site: resize it now; it's uploaded when you publish.
                        if (!import.meta.env.DEV) {
                          try {
                            const path = addPendingCover(isbn, await resizeCover(file));
                            coverRequestId.current++;
                            setCoversLoading(false);
                            setCoverOptions([{ url: path, preview: coverSrc(path), label: 'Custom (uploaded)' }]);
                            setCoverIndex(0);
                            showToast('Cover added. It\u2019s uploaded when you publish.');
                          } catch (err: any) {
                            showToast(`Couldn't use that image: ${err.message}`);
                          }
                          (e.target as HTMLInputElement).value = '';
                          return;
                        }
                        try {
                          const res = await fetch(`/api/upload-cover?key=${encodeURIComponent(isbn)}`, {
                            method: 'POST',
                            body: file,
                          });
                          if (!res.ok) throw new Error(await res.text());
                          const safeKey = isbn.replace(/[^a-zA-Z0-9_-]/g, '');
                          coverRequestId.current++; // ignore any cover lookup still running
                          setCoversLoading(false);
                          setCoverOptions([{ url: `/covers/${safeKey}.jpg`, label: 'Custom (uploaded)' }]);
                          setCoverIndex(0);
                          setCoverLocked(true);
                          showToast('Cover uploaded. Rebuild will preserve this file.');
                        } catch (err: any) {
                          showToast(`Upload failed: ${err.message}`);
                        }
                        (e.target as HTMLInputElement).value = '';
                      }}
                    />
                    <button onClick={() => document.getElementById('cover-file-input')?.click()}
                      style={{ ...btnStyle({ secondary: true, small: true }), fontSize: '0.7rem' }}>
                      <Upload size={12} /> Choose custom cover…
                    </button>
                  </>
                )}
              </div>

              <label style={labelStyle}>Your rating <span style={{ fontWeight: 400, color: 'var(--ui-faint)' }}>(optional)</span></label>
              <StarPicker value={editRating} onChange={setEditRating} size={24} />

              <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' }}>
                <label style={labelStyle}>Synopsis</label>
                <div style={{ display: 'flex', gap: 5 }}>
                {editSynopsis && (
                  <button onClick={async () => {
                    try { await navigator.clipboard.writeText(editSynopsis); showToast('Copied. Shorten it in your Shortcut, then paste it back here.'); }
                    catch { showToast('Couldn\u2019t copy. Select the text and copy it instead.'); }
                  }} title="Copy the synopsis, to shorten it with your own Shortcut or AI app"
                    style={{ ...btnStyle({ secondary: true, small: true }), marginBottom: 3, fontSize: '0.7rem' }}>
                    <Copy size={12} /> Copy
                  </button>
                )}
                {/* iOS shows a small Paste bubble to tap the first time, to allow it. */}
                <button className={pastePulse ? 'paste-pulse' : undefined} onAnimationEnd={() => setPastePulse(false)} onClick={async () => {
                  setPastePulse(false);
                  try {
                    const text = (await navigator.clipboard.readText()).trim();
                    if (!text) { showToast('The clipboard is empty.'); return; }
                    setEditSynopsis(text);
                    showToast('Pasted the synopsis.');
                  } catch { showToast('Couldn\u2019t read the clipboard. Tap in the box and paste instead.'); }
                }} title="Replace the synopsis with what's on the clipboard"
                  style={{ ...btnStyle({ secondary: true, small: true }), marginBottom: 3, fontSize: '0.7rem' }}>
                  <ClipboardPaste size={12} /> Paste
                </button>
                </div>
              </div>
              <div className="admin-syn" style={{ display: 'flex', gap: 4, alignItems: 'flex-start' }}>
                {synopsisOptions.length > 1 && (
                  <button onClick={() => {
                    const idx = synopsisIndex > 0 ? synopsisIndex - 1 : synopsisOptions.length - 1;
                    setSynopsisIndex(idx);
                    setEditSynopsis(synopsisOptions[idx]);
                  }} style={{ ...btnStyle({ secondary: true, small: true }), marginTop: 0, flexShrink: 0 }}>
                    <ChevronLeft size={14} />
                  </button>
                )}
                <textarea value={editSynopsis} onChange={e => setEditSynopsis(e.target.value)} rows={3}
                  style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit', flex: 1 }} />
                {synopsisOptions.length > 1 && (
                  <button onClick={() => {
                    const idx = synopsisIndex < synopsisOptions.length - 1 ? synopsisIndex + 1 : 0;
                    setSynopsisIndex(idx);
                    setEditSynopsis(synopsisOptions[idx]);
                  }} style={{ ...btnStyle({ secondary: true, small: true }), marginTop: 0, flexShrink: 0 }}>
                    <ChevronRight size={14} />
                  </button>
                )}
              </div>
              {synopsisOptions.length > 1 && (
                <div style={{ fontSize: '0.7rem', color: 'var(--ui-faint)', marginTop: 3, textAlign: 'center' }}>
                  {synopsisIndex + 1} / {synopsisOptions.length}
                </div>
              )}
              <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 8, fontSize: '0.8rem', color: 'var(--ui-text)', cursor: 'pointer', minHeight: 34 }}>
                Show on the back of the book
                <span onClick={e => { e.preventDefault(); setEditBlurb(v => !v); }} role="switch" aria-checked={editBlurb}
                  style={{ width: 44, height: 26, borderRadius: 13, background: editBlurb ? 'var(--ui-toggle-on)' : 'var(--ui-toggle-off)', position: 'relative', transition: 'background 0.2s', flexShrink: 0 }}>
                  <span style={{ position: 'absolute', top: 3, left: editBlurb ? 21 : 3, width: 20, height: 20, borderRadius: 10, background: editBlurb ? 'var(--ui-knob-on)' : 'var(--ui-knob-off)', transition: 'left 0.2s', boxShadow: '0 1px 2px rgba(0,0,0,0.2)' }} />
                </span>
              </label>
              <div style={{ border: '1px solid var(--ui-line)', borderRadius: 8, marginTop: 6, overflow: 'hidden' }}>
                <button onClick={() => { if (aiTimer.current) { window.clearTimeout(aiTimer.current); aiTimer.current = null; } setPastePulse(false); setAiOpen(o => !o); }}
                  aria-expanded={aiOpen}
                  style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', padding: '7px 10px', minHeight: 34, border: 'none', background: 'var(--ui-fill2)', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.75rem', fontWeight: 600, color: 'var(--ui-text)', textAlign: 'left' }}>
                  <ChevronDown size={14} style={{ flexShrink: 0, color: 'var(--ui-muted)', transform: aiOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
                  Summarize with an AI tool
                </button>
                {aiOpen && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '0 10px 10px' }}>
                    <div style={{ fontSize: '0.72rem', color: 'var(--ui-text2)', lineHeight: 1.45 }}>Copy this prompt with the synopsis into an AI app, then paste the short version back.</div>
                    <textarea readOnly value={editSynopsis.trim() ? `${AI_PROMPT}\n\n${editSynopsis.trim()}` : AI_PROMPT} rows={4} aria-label="AI prompt and synopsis"
                      style={{ ...inputStyle, resize: 'none', fontFamily: 'inherit', color: 'var(--ui-text2)', background: 'var(--ui-fill2)' }} />
                    <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                      <button onClick={() => window.open(SHORTCUT_URL, '_blank', 'noopener,noreferrer')} style={{ ...btnStyle({ secondary: true, small: true }), fontSize: '0.7rem' }}>
                        <ExternalLink size={12} /> Apple Intelligence Shortcut
                      </button>
                      <button onClick={copyAiPrompt} style={{ ...btnStyle({ secondary: true, small: true }), fontSize: '0.7rem' }}><Copy size={12} /> Copy</button>
                    </div>
                    {/* Running locally with an AI key: summarize right here. */}
                    {orKey && editSynopsis && models.length > 0 && (
                <div style={{ display: 'flex', gap: 4, marginTop: 4, width: '100%' }}>
                  <select value={selectedModel} onChange={e => setSelectedModel(e.target.value)}
                    style={{
                      flex: 1, fontSize: '0.7rem', padding: '2px 4px',
                      borderRadius: 4, border: '1px solid var(--ui-border)', background: 'var(--ui-surface)',
                      color: 'var(--ui-text)',
                    }}>
                    {models.map(m => (
                      <option key={m.id} value={m.id}>{m.name}{m.free ? ' (free)' : ''}</option>
                    ))}
                  </select>
                  <button onClick={summarizeSynopsis} disabled={summarizing}
                    style={{ ...btnStyle({ secondary: true, small: true }), whiteSpace: 'nowrap' }}>
                    <Sparkles size={12} /> {summarizing ? '…' : 'Summarize'}
                  </button>
                </div>
              )}
                  </div>
                )}
              </div>

              <label style={labelStyle}>Your notes <span style={{ fontWeight: 400, color: 'var(--ui-faint)' }}>(*italics*, **bold**)</span></label>
              <textarea value={editNotes} onChange={e => setEditNotes(e.target.value)} rows={3} aria-label="Your notes"
                style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit' }} />
            </div>

            <div className="sheet-footer" style={{ padding: '10px 18px', borderTop: '1px solid var(--ui-line)', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              {editingIndex !== NEW_BOOK && (
                <button onClick={() => { if (confirmRemove(slots[editingIndex]?.title || 'this book')) { clearSlot(); setEditingIndex(-1); } }} style={{ ...btnStyle({ secondary: true, small: true }), color: 'var(--ui-danger)' }}>Remove</button>
              )}
              <button onClick={async () => { if (await saveEdit()) setEditingIndex(-1); }} disabled={coversLoading || saving}
                title={coversLoading ? 'Loading cover options…' : undefined}
                style={{ ...btnStyle({ small: true }), ...(coversLoading || saving ? { opacity: 0.5, cursor: 'wait' } : {}) }}>
                {saving ? 'Saving cover…' : coversLoading ? 'Loading covers…' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TOAST */}
      {toast && (
        <div style={{
          position: 'fixed', bottom: 24, right: 24, background: 'var(--ui-ink)', color: 'var(--ui-on-ink)',
          padding: '10px 18px', borderRadius: 8, fontSize: '0.82rem', zIndex: 20000,
          boxShadow: '0 4px 20px rgba(0,0,0,0.2)',
        }}>
          {toast}
        </div>
      )}
    </div>
  );
}

// --- SUB-COMPONENT ---
// A decoration in the editor: shown at its real size against a paperback-shaped
// box, standing on the bottom edge, so you can see how big it will look.
function DecorThumb({ def }: { def?: DecorDef }) {
  return (
    <div style={{
      width: '100%', aspectRatio: 2 / 3, background: 'linear-gradient(var(--ui-fill2), var(--ui-fill))', borderRadius: 4,
      display: 'flex', alignItems: 'flex-end', justifyContent: 'center', overflow: 'hidden', position: 'relative',
    }}>
      {def ? (
        <img src={coverSrc(def.src)} alt="" draggable={false} style={{ height: `${def.height * 100}%`, maxWidth: '100%', objectFit: 'contain', objectPosition: 'bottom', display: 'block', pointerEvents: 'none' }} />
      ) : (
        <span style={{ alignSelf: 'center', fontSize: '0.7rem', color: 'var(--ui-faint)' }}>Not available</span>
      )}
      <div aria-hidden style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, background: 'rgba(0,0,0,0.06)' }} />
    </div>
  );
}

// Your own decoration: its size next to a paperback, its label, and its image.
// The preview stands both on a shelf at the size they'll be on the site.
function CustomDecorSheet({ draft, busy, onChange, onReplace, onBuiltIn, onSave, onClose }: {
  draft: CustomDraft; busy: boolean;
  onChange: (patch: Partial<CustomDraft>) => void;
  onReplace: () => void; onBuiltIn?: () => void; onSave: () => void; onClose: () => void;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageW, setStageW] = useState(480);
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => setStageW(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // A photo frame with a newly picked photo: drawn live as you move it.
  const framing = !!(draft.frame && draft.photo && draft.place);
  const smallRef = useRef<HTMLCanvasElement>(null);
  const bigRef = useRef<HTMLCanvasElement>(null);
  const [frameImg, setFrameImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => { if (draft.frame && !frameImg) loadFrame(PHOTO_FRAME.src).then(setFrameImg, () => {}); }, [draft.frame, frameImg]);
  useEffect(() => {
    if (!framing || !frameImg || !draft.photo || !draft.place) return;
    const framed = drawFramed(draft.photo, frameImg, PHOTO_FRAME.window, draft.place, FRAME_EDIT_PX);
    for (const c of [bigRef.current, smallRef.current]) {
      if (!c) continue;
      const ctx = c.getContext('2d')!;
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(framed, 0, 0, c.width, c.height);
    }
  }, [framing, frameImg, draft.photo, draft.place]);
  const setPlace = (patch: Partial<FramePlace>) => draft.place && onChange({ place: { ...draft.place, ...patch } });
  // Dragging moves the photo; a double tap centers it again (as in the Share Studio).
  const drag = useRef<{ x: number; y: number; id: number } | null>(null);
  const lastTap = useRef(0);
  const onPhotoDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const now = Date.now();
    if (now - lastTap.current < 320) { lastTap.current = 0; setPlace({ x: 0.5, y: 0.5 }); return; }
    lastTap.current = now;
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPhotoMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || !draft.photo || !draft.place) return;
    // From screen pixels to pixels of the opening in the mat.
    const [l, , r] = PHOTO_FRAME.window;
    const side = (r - l) * FRAME_EDIT_PX;
    const k = FRAME_EDIT_PX / e.currentTarget.getBoundingClientRect().width;
    const p = panFill(draft.photo, side, side, draft.place, (e.clientX - d.x) * k, (e.clientY - d.y) * k);
    d.x = e.clientX; d.y = e.clientY;
    setPlace(p);
  };
  const onPhotoUp = () => { drag.current = null; };
  // At most two books wide (a photo frame, one), so it always fits the shelf.
  const max = customMaxHeight(draft.aspect, draft.frame);
  const min = Math.min(CUSTOM_HEIGHT.min, max);
  const height = Math.min(max, Math.max(min, draft.height));
  const setHeight = (h: number) => onChange({ height: Math.round(Math.min(max, Math.max(min, h)) * 100) / 100 });
  // Book and decoration at the same scale, shrunk together if they don't fit.
  const gap = 20, pad = 24;
  const fullH = 170;
  const bookW = fullH * BOOK_ASPECT;
  const decorW = fullH * height * draft.aspect;
  const scale = Math.min(1, (stageW - pad * 2) / (bookW + gap + decorW));
  const bookH = fullH * scale;
  const wide = height * draft.aspect > BOOK_ASPECT;
  const isNew = draft.at === NEW_BOOK;
  const pct = Math.round(height * 100);
  const stepBtn: React.CSSProperties = { ...btnStyle({ secondary: true, small: true }), minHeight: 34, width: 34, justifyContent: 'center', padding: 0, flexShrink: 0 };
  return (
    <div className="admin-modal-wrap" style={{
      position: 'fixed', inset: 0, zIndex: 10001, background: 'rgba(0,0,0,0.35)', display: 'flex',
      alignItems: 'center', justifyContent: 'center', padding: 20,
    }} onClick={onClose}>
      <div className="admin-modal admin-custom-decor" role="dialog" aria-label="Your decoration" style={{
        background: 'var(--ui-surface)', borderRadius: 12, width: '100%', maxWidth: 560, maxHeight: '90vh',
        overflow: 'hidden', display: 'flex', flexDirection: 'column', boxShadow: '0 20px 60px rgba(0,0,0,0.15)',
      }} onClick={e => e.stopPropagation()}>
        <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--ui-line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontWeight: 600, fontSize: '0.95rem' }}>{draft.frame ? (isNew ? 'Photo frame' : `Photo frame #${draft.at + 1}`) : isNew ? 'Your own decoration' : `Decoration #${draft.at + 1}`}</span>
          <button onClick={onClose} aria-label="Close" style={btnStyle({ secondary: true, small: true })}><X size={14} /></button>
        </div>
        <div style={{ padding: '14px 18px 18px', overflow: 'auto' }}>
          {/* Preview: a paperback and the decoration on a shelf */}
          <div ref={stageRef} className="admin-decor-stage" style={{
            position: 'relative', height: fullH + 44, borderRadius: 8, overflow: 'hidden',
            background: 'linear-gradient(#f7f6f3, #efede8)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: gap * scale,
            paddingBottom: 14,
          }}>
            <div aria-label="A paperback, for scale" style={{
              width: bookW * scale, height: bookH, borderRadius: 2, flexShrink: 0, position: 'relative',
              background: 'linear-gradient(90deg, #d9d6cf 0%, #e4e1da 8%, #e4e1da 100%)', boxShadow: '0 1px 1px rgba(0,0,0,0.12), 3px -2px 8px rgba(0,0,0,0.06)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <span style={{ fontSize: Math.max(9, 11 * scale), color: '#9a968e', letterSpacing: '0.04em', textTransform: 'uppercase', transform: 'rotate(-90deg)', whiteSpace: 'nowrap' }}>Paperback</span>
            </div>
            <div style={{ width: decorW * scale, height: bookH * height, position: 'relative', flexShrink: 0 }}>
              <div aria-hidden style={{
                position: 'absolute', bottom: -3, height: 8, borderRadius: '50%', left: `${draft.base[0] * 100}%`, right: `${(1 - draft.base[1]) * 100}%`,
                background: 'radial-gradient(ellipse at center, rgba(0,0,0,0.30) 0%, rgba(0,0,0,0.12) 45%, rgba(0,0,0,0) 72%)',
              }} />
              {framing
                ? <canvas ref={smallRef} width={240} height={240} aria-label={draft.label} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block', pointerEvents: 'none', filter: 'drop-shadow(3px -2px 8px rgba(0,0,0,0.10))' }} />
                : <img src={draft.preview} alt={draft.label} draggable={false} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block', pointerEvents: 'none', filter: 'drop-shadow(3px -2px 8px rgba(0,0,0,0.10))' }} />}
            </div>
            <div aria-hidden style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 14, background: 'linear-gradient(#e2dfd8, #d8d4cc)', borderTop: '1px solid #cfcac1' }} />
          </div>

          {framing && draft.place && (
            <div className="admin-frame-photo" style={{ marginTop: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'center' }}>
                <canvas ref={bigRef} width={FRAME_EDIT_PX} height={FRAME_EDIT_PX} aria-label="Your photo in the frame. Drag to position it; double-tap to center."
                  onPointerDown={onPhotoDown} onPointerMove={onPhotoMove} onPointerUp={onPhotoUp} onPointerCancel={onPhotoUp}
                  style={{ width: 'min(240px, 70vw)', aspectRatio: 1, display: 'block', cursor: 'grab', touchAction: 'none', borderRadius: 2, boxShadow: '0 2px 10px rgba(0,0,0,0.12)' }} />
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--ui-muted)', marginTop: 8, textAlign: 'center', lineHeight: 1.4 }}>Drag the photo to position it; double-tap to center.</div>
              <PhotoSlider id="frame-zoom" label="Zoom" value={draft.place.zoom} min={100} max={300} onChange={v => setPlace({ zoom: v })} />
              <PhotoSlider id="frame-blur" label="Blur" value={draft.place.blur} min={0} max={100} onChange={v => setPlace({ blur: v })} />
              <div style={{ fontSize: '0.72rem', color: 'var(--ui-muted)', marginTop: 4, lineHeight: 1.4 }}>Blur keeps the mood of a photo without showing who or what is in it. Only the framed, blurred version is saved.</div>
            </div>
          )}

          {!draft.transparent && (
            <div role="note" style={{ marginTop: 12, padding: '8px 12px', borderRadius: 8, background: 'var(--ui-fill2)', fontSize: '0.76rem', lineHeight: 1.45, color: 'var(--ui-text2)' }}>
              This image has no transparent background, so it will stand on the shelf as a rectangle. It works best as a PNG with the background removed.
            </div>
          )}

          <label style={labelStyle} htmlFor="custom-decor-size">Height next to a paperback</label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button type="button" onClick={() => setHeight(height - 0.05)} disabled={height <= min} aria-label="Smaller" style={{ ...stepBtn, opacity: height <= min ? 0.4 : 1 }}><Minus size={14} /></button>
            <input id="custom-decor-size" type="range" min={min} max={max} step={0.01} value={height}
              onChange={e => setHeight(Number(e.target.value))}
              style={{ flex: 1, minWidth: 0, minHeight: 34, accentColor: 'var(--ui-text)', touchAction: 'none', cursor: 'pointer' }} />
            <button type="button" onClick={() => setHeight(height + 0.05)} disabled={height >= max} aria-label="Bigger" style={{ ...stepBtn, opacity: height >= max ? 0.4 : 1 }}><Plus size={14} /></button>
            <span style={{ fontSize: '0.8rem', fontVariantNumeric: 'tabular-nums', width: 42, textAlign: 'right', flexShrink: 0 }}>{pct}%</span>
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--ui-muted)', marginTop: 4, lineHeight: 1.4 }}>
            {pct >= 100 ? 'As tall as a paperback.' : `${pct}% as tall as a paperback.`}{wide ? ' It\u2019s wider than a book, so it takes two slots on the shelf.' : ''}{height >= max && max < CUSTOM_HEIGHT.max ? (draft.frame ? ' As wide as a book: the biggest that fits one slot.' : ' As wide as two books: the biggest that fits the shelf.') : ''}
          </div>

          <label style={labelStyle} htmlFor="custom-decor-label">Name</label>
          <input id="custom-decor-label" value={draft.label} maxLength={40} placeholder={CUSTOM_LABEL}
            onChange={e => onChange({ label: e.target.value })} style={inputStyle} />

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 18 }}>
            <button type="button" onClick={onReplace} disabled={busy} style={btnStyle({ secondary: true, small: true })}>
              {busy ? <span className="admin-spinner" /> : <ImagePlus size={13} />} {draft.frame ? 'Choose another photo\u2026' : 'Choose another image\u2026'}
            </button>
            {onBuiltIn && <button type="button" onClick={onBuiltIn} style={btnStyle({ secondary: true, small: true })}>Use a built-in one</button>}
            <div style={{ display: 'flex', gap: 8, marginLeft: 'auto' }}>
              <button type="button" onClick={onClose} style={btnStyle({ secondary: true })}>Cancel</button>
              <button type="button" onClick={onSave} disabled={busy} style={btnStyle()}>{isNew ? 'Add to shelf' : 'Done'}</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const FRAME_EDIT_PX = 480;

function PhotoSlider({ id, label, value, min, max, onChange }: { id: string; label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 10 }}>
      <label htmlFor={id} style={{ width: 52, flexShrink: 0, fontSize: '0.82rem' }}>{label}</label>
      <input id={id} type="range" min={min} max={max} value={value} onChange={e => onChange(Number(e.target.value))}
        style={{ flex: 1, minWidth: 0, minHeight: 34, accentColor: 'var(--ui-text)', touchAction: 'none', cursor: 'pointer' }} />
    </div>
  );
}

// Decorations only stand on the Vitsoe shelf.
function MinimalDecorWarning() {
  return (
    <div role="note" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '9px 12px', marginBottom: 12, borderRadius: 8, background: 'var(--ui-warn-bg)', border: '1px solid var(--ui-warn-line)', fontSize: '0.78rem', lineHeight: 1.45, color: '#5c4a1a' }}>
      <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
      <span>Decorations only show on the Vitsoe and Billy shelves. With the Minimal shelf they stay in your list but won&rsquo;t appear on the site.</span>
    </div>
  );
}

function BookCover({ book }: { book: Book }) {
  const [state, setState] = useState<'loading' | 'loaded' | 'error'>('loading');
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setState('loading');
    setSrc(null);

    const cached = coverCache.get(book.id);
    if (cached) {
      setSrc(cached);
      setState('loaded');
      return;
    }

    if (fetchingSet.has(book.id)) {
      const check = setInterval(() => {
        if (coverCache.has(book.id)) {
          setSrc(coverCache.get(book.id)!);
          setState('loaded');
          clearInterval(check);
        }
      }, 200);
      setTimeout(() => clearInterval(check), 10000);
      return () => clearInterval(check);
    }

    const tryCovers = async () => {
      // If a coverUrl override is set, use it directly
      if (book.coverUrl) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        try {
          await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = reject;
            img.src = coverSrc(book.coverUrl);
          });
          if (img.naturalHeight >= 300) {
            const c = document.createElement('canvas');
            c.width = img.naturalWidth;
            c.height = img.naturalHeight;
            c.getContext('2d')!.drawImage(img, 0, 0);
            const blob = await new Promise<Blob | null>(resolve => c.toBlob(resolve, 'image/jpeg', 0.9));
            const objectUrl = blob ? URL.createObjectURL(blob) : img.src;
            setSrc(objectUrl);
            setState('loaded');
            coverCache.set(book.id, objectUrl);
            aspectRatioCache.set(book.id, img.naturalWidth / img.naturalHeight);
            return;
          }
        } catch {}
      }

      const candidates: string[] = [];

      // Check local cover manifest first
      const local = coverManifest[book.isbn || book.id];
      if (local) {
        const p = (local as { path: string | null }).path;
        if (p) candidates.push(p);
      }

      // OpenLibrary search by title+author
      try {
        const res = await fetch(`https://openlibrary.org/search.json?title=${encodeURIComponent(book.title)}&author=${encodeURIComponent(book.author)}`);
        const data = await res.json();
        const coverI = data.docs?.[0]?.cover_i;
        if (coverI) candidates.push(`https://covers.openlibrary.org/b/id/${coverI}-L.jpg`);
      } catch {}

      // OpenLibrary ISBN direct
      if (book.isbn) {
        candidates.push(`https://covers.openlibrary.org/b/isbn/${book.isbn}-L.jpg`);
      }

      // Goodreads (via ISBN)
      if (book.isbn) {
        candidates.push(`https://covers.goodreads.com/bisbn/${book.isbn}-L.jpg`);
      }

      let loadedImg: HTMLImageElement | null = null;
      let fallback: HTMLImageElement | null = null;

      for (const url of candidates) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        try {
          await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = reject;
            img.src = url;
          });
        } catch { continue; }

        if (img.naturalHeight >= 300) {
          loadedImg = img;
          break;
        }

        if (!fallback) fallback = img;
      }

      if (!loadedImg && fallback) loadedImg = fallback;

      if (!loadedImg) {
        if (!cancelled) setState('error');
        return;
      }

      if (!cancelled) {
        const c = document.createElement('canvas');
        c.width = loadedImg.naturalWidth;
        c.height = loadedImg.naturalHeight;
        c.getContext('2d')!.drawImage(loadedImg, 0, 0);
        const blob = await new Promise<Blob | null>(resolve => c.toBlob(resolve, 'image/jpeg', 0.9));
        const objectUrl = blob ? URL.createObjectURL(blob) : loadedImg.src;
        setSrc(objectUrl);
        setState('loaded');
        coverCache.set(book.id, objectUrl);
        aspectRatioCache.set(book.id, loadedImg.naturalWidth / loadedImg.naturalHeight);
      }
    };

    tryCovers();
    return () => { cancelled = true; };
  }, [book.id, book.title, book.author, book.isbn, book.coverUrl]);

  return (
    <>
      {state === 'loading' && <div className="admin-spinner" />}
      {src && (
        <img
          src={src}
          alt={`Cover of ${book.title}`}
          style={{
            width: '100%', height: '100%', objectFit: 'contain',
            display: state === 'loaded' ? 'block' : 'none',
          }}
        />
      )}
      {state === 'error' && <span style={{ color: 'var(--ui-faint)', fontSize: '0.65rem', textAlign: 'center' }}>No cover</span>}
    </>
  );
}

// --- STYLE HELPERS ---
// A small segmented switch for the shelf's look.
const SORT_OPTIONS = [
  { value: 'manual', label: 'Manual' }, { value: 'year', label: 'Year' }, { value: 'title', label: 'Title' },
  { value: 'author', label: 'Author' }, { value: 'random', label: 'Random' },
];

const SORT_NOTES: Record<SortOrder, string> = {
  'manual': '',
  'year-desc': 'Visitors see the newest books first.',
  'year-asc': 'Visitors see the oldest books first.',
  'title': 'Visitors see books A to Z by title, ignoring \u201cThe\u201d and \u201cA\u201d.',
  'author': 'Visitors see books A to Z by author\u2019s surname.',
  'random': 'Visitors see the books in a new order every visit.',
};

// A dropdown for a setting with more options than fit in a switch. It's a
// native select under the styling, so phones show their own menu.
function LookSelect({ label, value, onChange, items }: { label: string; value: string; onChange: (v: string) => void; items: { value: string; label: string }[] }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <span style={{ fontSize: '0.78rem', color: 'var(--ui-muted)' }}>{label}</span>
      <span style={{ position: 'relative', display: 'inline-flex' }}>
        <select value={value} onChange={e => onChange(e.target.value)}
          style={{ appearance: 'none', WebkitAppearance: 'none', border: 'none', borderRadius: 7, background: 'var(--ui-fill)', color: 'var(--ui-text)', font: 'inherit', fontSize: '0.8rem', fontWeight: 600, padding: '7px 30px 7px 12px', minHeight: 0, cursor: 'pointer' }}>
          {items.map(it => <option key={it.value} value={it.value}>{it.label}</option>)}
        </select>
        <svg aria-hidden="true" width="10" height="6" viewBox="0 0 10 6" style={{ position: 'absolute', right: 12, top: '50%', marginTop: -3, pointerEvents: 'none' }}><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" style={{ color: 'var(--ui-muted)' }} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </span>
    </label>
  );
}

function LookSwitch({ label, value, onChange, items, title }: { label: string; value: string; onChange: (v: string) => void; items: { value: string; label: string }[]; title?: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }} title={title}>
      <span style={{ fontSize: '0.78rem', color: 'var(--ui-muted)' }}>{label}</span>
      <div role="radiogroup" aria-label={label} style={{ display: 'flex', background: 'var(--ui-fill)', borderRadius: 7, padding: 2 }}>
        {items.map(it => (
          <button key={it.value} type="button" role="radio" aria-checked={value === it.value} onClick={() => onChange(it.value)}
            style={{
              border: 'none', borderRadius: 5, padding: '5px 12px', font: 'inherit', fontSize: '0.8rem', cursor: 'pointer',
              background: value === it.value ? 'var(--ui-seg-on)' : 'transparent', color: value === it.value ? 'var(--ui-text)' : 'var(--ui-muted)',
              fontWeight: value === it.value ? 600 : 400, boxShadow: value === it.value ? '0 1px 2px rgba(0,0,0,0.12)' : 'none',
            }}>
            {it.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const btnStyle = ({ secondary, small }: { secondary?: boolean; small?: boolean } = {}): React.CSSProperties => ({
  display: 'inline-flex', alignItems: 'center', gap: 4,
  padding: small ? '4px 10px' : '7px 14px',
  border: 'none', borderRadius: 5,
  fontSize: small ? '0.72rem' : '0.82rem',
  fontWeight: 500, cursor: 'pointer',
  background: secondary ? 'var(--ui-fill)' : 'var(--ui-ink)',
  color: secondary ? 'var(--ui-text)' : 'var(--ui-on-ink)',
  transition: 'background 0.15s',
  textDecoration: 'none',
});

const cardStyle: React.CSSProperties = {
  // Icon, text and button stay in one row; the text wraps, the button stays on the right.
  display: 'flex', alignItems: 'center', gap: 12,
  border: '1px solid var(--ui-line)', borderRadius: 10, padding: '12px 14px', minWidth: 0,
};

// The + and \u2212 buttons beside the link fields, as tall as the fields.
const linkBtn: React.CSSProperties = {
  width: 36, minHeight: 0, padding: 0, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
  border: '1px solid var(--ui-border)', borderRadius: 4, background: 'var(--ui-surface)', color: 'var(--ui-text)', cursor: 'pointer', font: 'inherit',
};

const inputStyle: React.CSSProperties = {
  width: '100%', padding: '7px 9px', border: '1px solid var(--ui-border)',
  borderRadius: 4, fontSize: '0.82rem', fontFamily: 'inherit',
  boxSizing: 'border-box',
};

const labelStyle: React.CSSProperties = {
  display: 'block', fontSize: '0.75rem', fontWeight: 500,
  color: 'var(--ui-text2)', marginBottom: 3, marginTop: 9,
};
