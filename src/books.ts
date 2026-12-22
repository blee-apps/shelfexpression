import { Wear, isWear } from './wear';
// Your books live in content/books.json. This file just reads them in
// (or the copy inside index.html on a site made with Create Static Site).
import { SHELF_CONTENT as content } from './shelfData';
import { decorById, customDecor, CustomDecor, CUSTOM_DECOR } from './decor';

export interface Book {
  id: string; isbn: string; title: string; author: string;
  year: number; synopsis: string; gr: string; mult: number;
  coverUrl?: string;
  coverLocked?: boolean;
  // Your star rating, 0.5 to 5 in half stars. Optional and purely for show.
  rating?: number;
  // Page count, for the book's thickness. Optional; books without one get a
  // typical paperback's depth.
  pages?: number;
  // Up to three extra links shown under the Goodreads link, such as blog
  // posts about the book. Optional; each label is its link's text.
  linkLabel?: string;
  linkUrl?: string;
  linkLabel2?: string;
  linkUrl2?: string;
  linkLabel3?: string;
  linkUrl3?: string;
  // Your own thoughts on the book, shown on its page under the synopsis.
  // Optional; may use *italics* and **bold**.
  notes?: string;
  // false hides the synopsis on the back of the open book (say, when the
  // synopsis is your own review). Missing means shown.
  blurb?: boolean;
  // A decoration (a cactus, a camera…) standing in a slot instead of a book.
  // In books.json it's just { "id", "type": "decor", "decor": "cactus" }.
  // One you uploaded yourself has "decor": "custom" and also carries its
  // label, image (src), height, aspect and base (see src/decor.ts).
  type?: 'decor';
  decor?: string;
  label?: string;
  src?: string;
  height?: number;
  aspect?: number;
  base?: [number, number];
}

export type RawBook = Omit<Book, 'mult'>;

// A link's address made safe to show: adds https:// when it's missing and
// only allows web links. Empty when there's nothing usable.
export const normLinkUrl = (url?: string): string => {
  const t = (url ?? '').trim();
  if (!t) return '';
  const u = /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t.replace(/^\/+/, '')}`;
  return /^https?:\/\/[^\s]+\.[^\s]+/i.test(u) ? u : '';
};
// A synopsis may use *italics* and **bold**, and nothing else. The book's
// page shows them; the back of the book and share images get plain text.
// An asterisk with a space beside it (a footnote, a rating) stays as it is.
const STYLED = /\*\*(?=\S)([^*]+?)(?<=\S)\*\*|\*(?=\S)([^*]+?)(?<=\S)\*/g;
export type TextRun = { text: string; bold?: boolean; italic?: boolean };
export const styledRuns = (s?: string): TextRun[] => {
  const t = s ?? '', out: TextRun[] = [];
  let at = 0;
  for (const m of t.matchAll(STYLED)) {
    if (m.index! > at) out.push({ text: t.slice(at, m.index) });
    out.push(m[1] !== undefined ? { text: m[1], bold: true } : { text: m[2], italic: true });
    at = m.index! + m[0].length;
  }
  if (at < t.length) out.push({ text: t.slice(at) });
  return out;
};
export const plainText = (s?: string) => styledRuns(s).map(r => r.text).join('');
// The text for the back of the book: the synopsis, unless it's switched off.
export const backTextOf = (b: { synopsis?: string; blurb?: boolean }) => (b.blurb === false ? '' : plainText(b.synopsis));
export const linkLabelOf = (b: { linkLabel?: string }) => (b.linkLabel ?? '').trim() || 'Read more';

// A book's extra links, as books.json keeps them: linkLabel/linkUrl, then
// linkLabel2/linkUrl2 and linkLabel3/linkUrl3.
export const MAX_LINKS = 3;
export const LINK_KEYS = [['linkLabel', 'linkUrl'], ['linkLabel2', 'linkUrl2'], ['linkLabel3', 'linkUrl3']] as const;
export type BookLink = { label: string; url: string };
type LinkFields = { linkLabel?: string; linkUrl?: string; linkLabel2?: string; linkUrl2?: string; linkLabel3?: string; linkUrl3?: string };
// The links as typed, in order, blank ones included.
export const rawLinksOf = (b: Record<string, unknown> | null | undefined): BookLink[] =>
  LINK_KEYS.map(([l, u]) => ({ label: typeof b?.[l] === 'string' ? (b[l] as string) : '', url: typeof b?.[u] === 'string' ? (b[u] as string) : '' }));
// The usable links, in order, each with its address made safe.
export const linksOf = (b: LinkFields | null | undefined): BookLink[] =>
  rawLinksOf(b as Record<string, unknown>).map(k => ({ label: k.label.trim(), url: normLinkUrl(k.url) })).filter(k => k.url);
// Back into a book's fields: usable links packed into the first slots,
// every other slot cleared.
export const linkFields = (links: BookLink[]): LinkFields => {
  const ok = links.map(k => ({ label: k.label.trim(), url: normLinkUrl(k.url) })).filter(k => k.url).slice(0, MAX_LINKS);
  const out: Record<string, string | undefined> = {};
  LINK_KEYS.forEach(([l, u], i) => { out[l] = ok[i]?.url ? ok[i].label || undefined : undefined; out[u] = ok[i]?.url || undefined; });
  return out as LinkFields;
};

// A rating as half stars from 0.5 to 5, or undefined for none. Anything in
// between (a Goodreads quarter star, say) rounds to the nearest half.
export const normRating = (v: unknown): number | undefined => {
  const n = Math.round(Number(v) * 2) / 2;
  return Number.isFinite(n) && n >= 0.5 ? Math.min(5, n) : undefined;
};
// "4.5 stars", for screen readers and tooltips.
export const ratingLabel = (r: number) => `${r} ${r === 1 ? 'star' : 'stars'}`;

export const isDecor = (b: { type?: string } | null | undefined): boolean => b?.type === 'decor';

// A decoration as a shelf item, named after its catalogue entry (or, for
// your own, after the label you gave it).
export const decorBook = (id: string, decor: string, custom?: CustomDecor): Book => ({
  id, isbn: '', title: custom?.label ?? decorById(decor)?.label ?? 'Decoration', author: '', year: 0, synopsis: '', gr: '', mult: 1,
  type: 'decor', decor, ...(decor === CUSTOM_DECOR && custom ? custom : {}),
});

// A decoration from books.json (or a draft) as a shelf item.
export const decorFromRaw = (raw: any): Book =>
  decorBook(String(raw?.id ?? ''), String(raw?.decor ?? ''), customDecor(raw));

// A decoration as it's written in books.json.
export const decorEntry = (id: string, b: Book): Record<string, unknown> => {
  const c = b.decor === CUSTOM_DECOR ? customDecor(b) : undefined;
  return c ? { id, type: 'decor', decor: CUSTOM_DECOR, ...c } : { id, type: 'decor', decor: b.decor || '' };
};

const toItem = (raw: any): RawBook => {
  if (raw?.type !== 'decor') {
    const { rating, ...rest } = raw;
    const r = normRating(rating);
    return r ? { ...rest, rating: r } : rest;
  }
  const { mult: _m, ...item } = decorFromRaw(raw);
  return item;
};

// Everything on the shelf, in order: books and decorations.
export const RAW_ITEMS: RawBook[] = (content.books as any[]).map(toItem);

// Just the books.
export const RAW_BOOKS: RawBook[] = RAW_ITEMS.filter(b => !isDecor(b));

// Billy (IKEA's classic bookcase) shares the Vitsoe layout: books stand on
// shelves, only the furniture around them changes.
export type ShelfStyle = 'minimal' | 'vitsoe' | 'billy' | 'athenaeum' | 'ledge';
const shelfSetting = (content as { shelf?: string }).shelf;
export const SHELF_STYLE: ShelfStyle = shelfSetting === 'billy' ? 'billy' : shelfSetting === 'athenaeum' ? 'athenaeum' : shelfSetting === 'ledge' ? 'ledge' : content.useVitsoeShelf ? 'vitsoe' : 'minimal';
export const USE_VITSOE_SHELF: boolean = SHELF_STYLE !== 'minimal';
// Billy and Athenaeum are bookcases with bays: books stand in pairs, a size smaller.
// Shelf styles in picker order, with the names people see. Styles past
// Vitsoe are saved by name in books.json's `shelf` key.
export const SHELF_OPTIONS: { value: ShelfStyle; label: string }[] = [
  { value: 'minimal', label: 'Minimal' },
  { value: 'vitsoe', label: 'Vitsoe' },
  { value: 'billy', label: 'Billy' },
  { value: 'athenaeum', label: 'Athenaeum' },
  { value: 'ledge', label: 'Ledge' },
];
export const NAMED_SHELVES: string[] = ['billy', 'athenaeum', 'ledge'];
export const shelfLabel = (s: string) => SHELF_OPTIONS.find(o => o.value === s)?.label ?? 'Vitsoe';
export const BAY_SHELF: boolean = SHELF_STYLE === 'billy' || SHELF_STYLE === 'athenaeum';

// Covers: new, light, or heavy (Well-loved). New took over from Off, so a
// saved off, or no setting at all, is new.
const wearSetting = (content as { wear?: string }).wear;
export const WEAR: Wear = isWear(wearSetting) ? wearSetting : 'new';

// Light, dark, or auto (follows each visitor's device setting).
export type ColorMode = 'light' | 'dark' | 'auto';
const mode = (content as { colorMode?: string }).colorMode;
export const COLOR_MODE: ColorMode = mode === 'dark' || mode === 'auto' ? mode : 'light';

// Footer line for share images, once you've set one in the editor.
export const SHARE_FOOTER: string | undefined = (content as { share?: { footer?: string } }).share?.footer;

// How the books are ordered on the shelf. books.json always keeps your own
// order (Manual); the others only change what visitors see. Decorations stay
// in the slots you put them in and the books are sorted around them.
export type SortOrder = 'manual' | 'year-asc' | 'year-desc' | 'title' | 'author' | 'random';
export const SORT_ORDERS: SortOrder[] = ['manual', 'year-asc', 'year-desc', 'title', 'author', 'random'];
export const isSortOrder = (v: unknown): v is SortOrder => SORT_ORDERS.includes(v as SortOrder);
const sortSetting = (content as { sort?: string }).sort;
export const SORT_ORDER: SortOrder = isSortOrder(sortSetting) ? sortSetting : 'manual';

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

// "The Left Hand of Darkness" files under L.
const titleKey = (t: string) => (t || '').trim().replace(/^(the|a|an)\s+/i, '');

// Surname first, the way bookshops shelve: "Ursula K. Le Guin" files under
// Le Guin, "Emily St. John Mandel" under Mandel. Jr. and III are skipped.
const PARTICLES = new Set(['de', 'del', 'della', 'der', 'den', 'di', 'da', 'das', 'dos', 'du', 'la', 'le', 'van', 'von', 'ter', 'ten', 'al', 'el', 'bin', 'ibn', 'mac', 'st.', 'saint']);
const SUFFIXES = /^(jr\.?|sr\.?|ii|iii|iv)$/i;
export const authorKey = (author: string) => {
  // Several authors: sort by the first.
  const first = (author || '').split(/\s*(?:,|&|\band\b)\s*/)[0].trim();
  const words = first.split(/\s+/).filter(Boolean);
  while (words.length > 1 && SUFFIXES.test(words[words.length - 1])) words.pop();
  if (words.length < 2) return first;
  let i = words.length - 1;
  // "St. John" is a middle name in "Emily St. John Mandel", so only take a
  // particle when it sits right before the last word.
  const p = words[i - 1];
  if (i - 1 >= 1 && PARTICLES.has(p.toLowerCase()) && p.toLowerCase() !== 'st.') {
    // A capitalized particle is part of the surname (Le Guin under L); a
    // lowercase one is skipped, like bookshops do (de Beauvoir under B).
    if (p[0] === p[0].toUpperCase()) i -= 1;
    else return [...words.slice(i), ...words.slice(0, i)].join(' ');
  }
  return [...words.slice(i), ...words.slice(0, i)].join(' ');
};

const shuffle = <T,>(list: T[]) => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

const byTitle = (a: RawBook, b: RawBook) => collator.compare(titleKey(a.title), titleKey(b.title));

export const sortBooks = <T extends RawBook>(books: T[], order: SortOrder): T[] => {
  switch (order) {
    case 'title': return [...books].sort(byTitle);
    case 'author': return [...books].sort((a, b) => collator.compare(authorKey(a.author), authorKey(b.author)) || byTitle(a, b));
    case 'year-asc':
    case 'year-desc': {
      const dir = order === 'year-asc' ? 1 : -1;
      // Books with no year go last either way.
      return [...books].sort((a, b) => (!a.year !== !b.year ? (a.year ? -1 : 1) : (a.year - b.year) * dir) || byTitle(a, b));
    }
    case 'random': return shuffle(books);
    default: return books;
  }
};

// The shelf in the given order, with decorations kept in their slots.
export const arrangeItems = <T extends RawBook>(items: T[], order: SortOrder): T[] => {
  if (order === 'manual') return items;
  const sorted = sortBooks(items.filter(b => !isDecor(b)), order);
  let next = 0;
  return items.map(item => (isDecor(item) ? item : sorted[next++]));
};

// Your own order, for the editor.
export const MANUAL_ITEMS: Book[] = RAW_ITEMS.map(book => ({
  ...book,
  mult: (() => {
    let hash = 0;
    for (let i = 0; i < book.title.length; i++) hash = book.title.charCodeAt(i) + ((hash << 5) - hash);
    return 1.0 + (Math.abs(hash) % 50) / 100;
  })(),
}));

// What visitors see, sorted (and shuffled once per visit for Random).
export const SHELF_ITEMS: Book[] = arrangeItems(MANUAL_ITEMS, SORT_ORDER);

export const BOOKS: Book[] = SHELF_ITEMS.filter(b => !isDecor(b));
