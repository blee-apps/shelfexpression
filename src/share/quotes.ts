// Quotes picked for feature slides, one per book (by id). Kept on this
// device between visits until you clear one or the book leaves your shelf.
// Never published.
const KEY = 'bookshelf.shareQuotes';

export const loadQuotes = (): Record<string, string> => {
  try {
    const q = JSON.parse(localStorage.getItem(KEY) || '{}');
    return q && typeof q === 'object' ? q : {};
  } catch { return {}; }
};

const store = (q: Record<string, string>) => {
  try { localStorage.setItem(KEY, JSON.stringify(q)); } catch {}
};

export const saveQuotes = (q: Record<string, string>) => {
  const kept: Record<string, string> = {};
  for (const [id, text] of Object.entries(q)) if (text.trim()) kept[id] = text;
  store(kept);
};

export const forgetQuotes = (ids: string[]) => {
  if (!ids.length) return;
  const q = loadQuotes();
  let changed = false;
  ids.forEach(id => { if (id in q) { delete q[id]; changed = true; } });
  if (changed) store(q);
};

// Tidies text read from a photo of a page: words split across lines are
// joined, line breaks become spaces, and straight quotes turn curly.
export const tidyText = (s: string) => s
  .replace(/(\w)[-\u00ad\u2010]\s*\n\s*(\w)/g, '$1$2')
  .replace(/\s*\n\s*/g, ' ')
  .replace(/\s{2,}/g, ' ')
  .replace(/(^|[\s(\[\u2014])"/g, '$1\u201c').replace(/"/g, '\u201d')
  .replace(/(^|[\s(\[\u2014])'/g, '$1\u2018').replace(/'/g, '\u2019')
  .replace(/\.\.\./g, '\u2026')
  .trim();

// Splits text into sentences.
export const sentences = (s: string): string[] => {
  const Seg = (Intl as any).Segmenter;
  if (Seg) {
    const out = [...new Seg('en', { granularity: 'sentence' }).segment(s)].map((x: any) => String(x.segment).trim()).filter(Boolean);
    if (out.length) return out;
  }
  return s.split(/(?<=[.!?\u2026][\u201d\u2019"')]?)\s+/).map(x => x.trim()).filter(Boolean);
};
