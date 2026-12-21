// "Add just for sharing": a sheet inside Share Studio for books and
// decorations that aren't on your shelf. Whatever you add here lives only in
// the studio for this visit. It's never saved, published or exported.
// The same sheet edits a book already in the studio: pass `editBook` and it
// opens prefilled. An edit changes the share image only, never your shelf.
import { useEffect, useRef, useState } from 'react';
import { X, Search, Upload, ChevronLeft, ChevronRight, ChevronDown, Copy, ClipboardPaste, ExternalLink, Trash2, Sparkles } from 'lucide-react';
import { searchBooks, BookResult, CoverCandidate } from '../bookSearch';
import { fetchCover, resizeCover } from '../publish';
import { prepareDecorImage } from '../decorUpload';
import { DECOR_CATALOGUE, CUSTOM_DECOR, CUSTOM_HEIGHT, BOOK_ASPECT } from '../decor';
import { decorBook, normRating, type Book } from '../books';
import { StarPicker } from '../Stars';
import { AI_PROMPT, SHORTCUT_URL } from '../aiPrompt';

// Temporary items are told apart by their id.
export const TEMP_PREFIX = 'share-temp-';
export const isTemp = (b: { id: string } | null | undefined) => !!b?.id.startsWith(TEMP_PREFIX);
let tempCount = 0;
const tempId = () => `${TEMP_PREFIX}${Date.now().toString(36)}-${++tempCount}`;

// The search form is a book cover: one random dark cloth colour per open,
// all dark enough for the cream type. The cover is only the entry point —
// once a search is submitted it is replaced by the plain form + results.
const COVER_COLORS = [
  { name: 'ink', top: '#221f1c', bottom: '#171512' },
  { name: 'forest', top: '#22402f', bottom: '#152a1e' },
  { name: 'oxblood', top: '#4d2126', bottom: '#371418' },
  { name: 'navy', top: '#22324e', bottom: '#162138' },
  { name: 'teal', top: '#17393f', bottom: '#0f2a2f' },
  { name: 'plum', top: '#3a2540', bottom: '#291a2e' },
];

interface Props {
  gbKey: string;
  // Present when an AI key is set up (running locally): shortens a synopsis.
  summarize?: (text: string) => Promise<string>;
  // The picture the studio already shows for the book being edited.
  currentCover?: string;
  onAdd: (item: Book) => void;
  onSave?: (item: Book) => void;
  onDelete?: (id: string) => void;
  editBook?: Book;
  onClose: () => void;
  toast: (msg: string) => void;
}

const isbnCovers = (isbn?: string): CoverCandidate[] => isbn ? [
  { url: `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg`, label: 'OpenLibrary' },
] : [];

export default function AddForShare({ gbKey, summarize, currentCover, onAdd, onSave, onDelete, editBook, onClose, toast }: Props) {
  const isEdit = !!editBook;
  const [tab, setTab] = useState<'book' | 'decor'>('book');
  // Book search (in edit mode, prefilled with the book being edited, so a
  // different cover can be searched for).
  const [title, setTitle] = useState(editBook?.title ?? '');
  const [author, setAuthor] = useState(editBook?.author ?? '');
  const [searching, setSearching] = useState(false);
  const [status, setStatus] = useState('');
  const [results, setResults] = useState<BookResult[]>([]);
  // The cover is only the entry point: once a search is submitted it is
  // replaced by the plain form + results, exactly as before.
  const [searched, setSearched] = useState(false);
  // One random dark cloth colour per open — the sheet remounts each time.
  const [coverColor] = useState(() => COVER_COLORS[Math.floor(Math.random() * COVER_COLORS.length)]);
  const titleRef = useRef<HTMLTextAreaElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // The picked book, being checked before it's added (or saved, in edit mode).
  // In edit mode it starts as the book itself, with its current cover first.
  const [picked, setPicked] = useState<BookResult | null>(() => editBook ? {
    key: editBook.id, title: editBook.title, author: editBook.author,
    year: editBook.year || undefined, isbns: editBook.isbn ? [editBook.isbn] : [], covers: [], synopses: [], sources: [],
  } : null);
  const current = currentCover || editBook?.coverUrl;
  const [covers, setCovers] = useState<CoverCandidate[]>(() =>
    current ? [{ url: current, label: 'Current cover' }] : []);
  const [coverAt, setCoverAt] = useState(0);
  const [uploaded, setUploaded] = useState<string | null>(null);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [synopsis, setSynopsis] = useState(editBook?.synopsis ?? '');
  const [year, setYear] = useState(editBook?.year ? String(editBook.year) : '');
  const [pages, setPages] = useState(editBook?.pages ? String(editBook.pages) : '');
  const [adding, setAdding] = useState(false);
  const [rating, setRating] = useState<number | undefined>(() => normRating(editBook?.rating));
  const [shortening, setShortening] = useState(false);
  // Your own decoration
  const [custom, setCustom] = useState<{ preview: string; aspect: number; base: [number, number]; height: number } | null>(null);
  const decorFile = useRef<HTMLInputElement>(null);
  // Only one of the Synopsis and AI-summary panels is open at a time, so
  // the modal stays short enough for a phone when the AI panel is open.
  const [openPanel, setOpenPanel] = useState<'synopsis' | 'hint' | null>('synopsis');
  // After copying the AI prompt, the modal switches back to the Synopsis
  // panel and pulses the Paste button, so the summarized result has an
  // obvious home. The timer lets the copy toast land first; a manual
  // panel toggle cancels the pending switch.
  const [pastePulse, setPastePulse] = useState(false);
  const copyTimer = useRef<number | null>(null);
  useEffect(() => () => { if (copyTimer.current) window.clearTimeout(copyTimer.current); }, []);
  const cancelCopySwitch = () => {
    if (copyTimer.current) { window.clearTimeout(copyTimer.current); copyTimer.current = null; }
  };
  const coverFile = useRef<HTMLInputElement>(null);

  // Delete (edit mode only): two-tap confirm, like Clear All — the first
  // tap arms it, a second tap within 4 seconds deletes the book. The
  // modal closes with it, since the book no longer exists.
  const [deleteArmed, setDeleteArmed] = useState(false);
  const deleteTimer = useRef<number | null>(null);
  useEffect(() => () => { if (deleteTimer.current) window.clearTimeout(deleteTimer.current); }, []);
  const disarmDelete = () => {
    if (deleteTimer.current) { window.clearTimeout(deleteTimer.current); deleteTimer.current = null; }
    setDeleteArmed(false);
  };
  const armDelete = () => {
    setDeleteArmed(true);
    if (deleteTimer.current) window.clearTimeout(deleteTimer.current);
    deleteTimer.current = window.setTimeout(() => setDeleteArmed(false), 4000);
  };
  const deleteBook = () => {
    if (!editBook) return;
    disarmDelete();
    onDelete?.(editBook.id);
    onClose();
  };

  // The cover's title shrinks as it gets longer, so a long title still
  // reads like a set title instead of crowding the cover: the largest
  // size (26 down to 18) that fits on two lines wins, and three lines is
  // the safety net. Measured against the live field, so it adapts to the
  // cover's actual width on any screen.
  const TITLE_SIZES = [26, 24, 22, 20, 18];
  const [titleSize, setTitleSize] = useState(26);
  const authorRef = useRef<HTMLTextAreaElement | null>(null);
  const fitTitle = () => {
    const el = titleRef.current;
    if (!el || picked || searched) return;
    let size = 18;
    for (const s of TITLE_SIZES) {
      el.style.fontSize = s + 'px';
      // Collapse the box while measuring: with rows=3, height 'auto'
      // leaves it 3 rows tall and scrollHeight always reads as 3 lines,
      // so no size ever passes the two-line test.
      el.style.height = '0px';
      if (el.scrollHeight <= 2 * s * 1.28 + 1) { size = s; break; }
      size = s;
    }
    el.style.height = Math.min(el.scrollHeight, 3 * size * 1.28) + 'px';
    setTitleSize(prev => (prev === size ? prev : size));
  };
  // When a cover field is focused, make sure the Search button is in
  // view: with the keyboard up the sheet can be taller than the visible
  // area, and it otherwise starts scrolled to the top (the header),
  // leaving the button below the fold. Delayed so iOS Safari's own
  // focus scroll and the keyboard animation have settled; 'nearest'
  // means it does nothing when the button is already visible.
  const searchBtnRef = useRef<HTMLButtonElement | null>(null);
  const revealSearch = () => {
    window.setTimeout(() => searchBtnRef.current?.scrollIntoView({ block: 'nearest' }), 400);
  };
  // The author wraps to a second line instead of running off the cover.
  // It is set at 16px so iOS Safari doesn't auto-zoom on focus, then
  // scaled to 11px visually — WebKit checks the computed size, not the
  // rendered one. So the grow cap uses 16px metrics (2 lines = 48px).
  const autogrowAuthor = (el: HTMLTextAreaElement) => {
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 2 * 16 * 1.5) + 'px';
  };
  useEffect(() => {
    fitTitle();
    if (authorRef.current && !picked && !searched) autogrowAuthor(authorRef.current);
  }, [title, author, picked, searched]);
  useEffect(() => {
    window.addEventListener('resize', fitTitle);
    return () => window.removeEventListener('resize', fitTitle);
  }, [picked, searched]);

  const search = async () => {
    if (!title.trim() && !author.trim()) { toast('Enter a title or an author.'); return; }
    setSearched(true);
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setSearching(true); setResults([]); setStatus('Searching\u2026');
    try {
      const { results } = await searchBooks(title.trim(), author.trim(), gbKey, ac.signal);
      setResults(results);
      setStatus(results.length ? '' : 'No results. Try fewer words.');
    } catch (e: any) {
      if (e?.name === 'AbortError') return;
      setStatus('Search failed. Check your connection.');
    }
    setSearching(false);
  };

  const pick = (r: BookResult) => {
    setPicked(r);
    const list = [...r.covers, ...isbnCovers(r.isbns[0])];
    if (isEdit) {
      // Editing: the new covers join the current one, which stays first and
      // selected. The synopsis being edited is left alone.
      setCovers(prev => {
        const seen = new Set(prev.map(c => c.url));
        return [...prev, ...list.filter(c => !seen.has(c.url))];
      });
      setUploaded(null);
      setUploadedFile(null);
      // A year you already have is kept; a missing one is filled in.
      if (!year && r.year) setYear(String(r.year));
      if (!pages && r.pages) setPages(String(r.pages));
    } else {
      setCovers(list);
      setCoverAt(0);
      setUploaded(null);
      setUploadedFile(null);
      setSynopsis(r.synopses[0] || '');
      setYear(r.year ? String(r.year) : '');
      setPages(r.pages ? String(r.pages) : '');
    }
  };

  // Copy and Paste make it easy to shorten a synopsis in another app,
  // like ChatGPT or Claude, and bring the result back.
  const copySynopsis = async () => {
    try { await navigator.clipboard.writeText(synopsis.trim()); toast('Synopsis copied.'); }
    catch { toast('Couldn\u2019t copy. Select the text and copy it instead.'); }
  };
  const pasteSynopsis = async () => {
    setPastePulse(false);
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (text) setSynopsis(text); else toast('Nothing to paste. Copy some text first.');
    } catch { toast('Couldn\u2019t paste. Tap in the box and paste there instead.'); }
  };
  const shorten = async () => {
    if (!summarize || !synopsis.trim()) return;
    setShortening(true);
    try { setSynopsis(await summarize(synopsis)); setOpenPanel('synopsis'); }
    catch { toast('Couldn\u2019t shorten it just now.'); }
    setShortening(false);
  };
  // The prompt plus the current synopsis, so one copy has everything an
  // external AI tool needs. Empty synopsis: just the prompt.
  const promptText = synopsis.trim() ? `${AI_PROMPT}\n\n${synopsis.trim()}` : AI_PROMPT;
  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(promptText);
      toast(synopsis.trim() ? 'Prompt and synopsis copied.' : 'Prompt copied.');
      // Guide the user to where the result goes: after a beat (so the
      // toast lands), collapse the AI panel, reveal Synopsis, and pulse
      // its Paste button. A manual panel toggle cancels this.
      cancelCopySwitch();
      copyTimer.current = window.setTimeout(() => {
        copyTimer.current = null;
        setOpenPanel('synopsis');
        setPastePulse(true);
      }, 1000);
    } catch { toast('Couldn’t copy. Select the text and copy it instead.'); }
  };

  // Downloads the chosen cover (through the cover helper, so it can be
  // drawn on the share image), trying the others if it doesn't come. The
  // cover is resized and kept as a data URL too, so it survives a reload.
  // Editing with the current cover selected reuses it as-is, no download.
  const addBook = async () => {
    if (!picked) return;
    setAdding(true);
    const keepCurrent = isEdit && !uploadedFile && covers[coverAt]?.label === 'Current cover';
    let src: string | undefined;
    try {
      if (uploadedFile) {
        try { src = URL.createObjectURL(await resizeCover(uploadedFile)); } catch {}
      } else if (!keepCurrent) {
        const order = [...covers.slice(coverAt), ...covers.slice(0, coverAt)].filter(c => c.label !== 'Current cover');
        for (const c of order) {
          try { src = URL.createObjectURL(await fetchCover(c.url)); break; } catch {}
        }
      }
    } finally {
      setAdding(false);
    }
    if (isEdit && editBook) {
      // Text edits always save. A new cover replaces the old one only when it
      // came; otherwise the book keeps the cover it had.
      if (!src && !keepCurrent && (uploadedFile || covers.length > 1)) toast('Couldn\u2019t get that cover, so the old one stays.');
      onSave?.({
        ...editBook, title: picked.title, author: picked.author,
        year: Number(year) || 0, pages: Number(pages) || undefined, synopsis: synopsis.trim(), rating,
        ...(src ? { coverUrl: src } : {}),
      });
      onClose();
      return;
    }
    if (!src) { toast('Couldn\u2019t get a cover for it. Upload one instead.'); return; }
    onAdd({
      id: tempId(), isbn: picked.isbns[0] || '', title: picked.title, author: picked.author,
      year: Number(year) || 0, pages: Number(pages) || undefined, synopsis: synopsis.trim(), gr: '', mult: 1, coverUrl: src, rating,
    });
    onClose();
  };

  const uploadCover = (file: File | undefined) => {
    if (!file) return;
    if (!/^image\//.test(file.type)) { toast('That isn\u2019t an image.'); return; }
    setUploadedFile(file);
    setUploaded(URL.createObjectURL(file));
  };

  const addDecor = (id: string) => {
    onAdd(decorBook(tempId(), id));
    onClose();
  };

  const uploadDecor = async (file: File | undefined) => {
    if (!file) return;
    try {
      const d = await prepareDecorImage(file);
      setCustom({ preview: d.preview, aspect: d.aspect, base: d.base, height: CUSTOM_HEIGHT.default });
    } catch (e: any) { toast(`Couldn\u2019t use that image: ${e.message}.`); }
  };

  const addCustom = () => {
    if (!custom) return;
    const b = decorBook(tempId(), CUSTOM_DECOR);
    onAdd({ ...b, title: 'My decoration', label: 'My decoration', src: custom.preview, height: custom.height, aspect: custom.aspect, base: custom.base });
    onClose();
  };

  const coverShown = uploaded || covers[coverAt]?.url;

  return (
    <div className="ui-scope" onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 10002, background: 'rgba(0,0,0,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      {/* 94vh, not 88vh: with the keyboard up the cover form needs 444px
          of body height and 88vh only gave 425px at a 550px viewport, so
          the Search button's bottom was cut off. 94vh also covers taller
          keyboards (down to ~534px viewport). Only binds when the sheet
          is height-constrained; keyboard-down it changes nothing. */}
      <div className="share-add" onClick={e => e.stopPropagation()} style={{
        background: 'var(--ui-surface)', borderRadius: 14, width: '100%', maxWidth: 460, maxHeight: '94vh', display: 'flex', flexDirection: 'column', overflow: 'hidden',
        boxShadow: '0 20px 60px rgba(0,0,0,0.25)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 14px', borderBottom: '1px solid var(--ui-line)' }}>
          {(picked || custom || searched) && (
            <button onClick={() => { if (picked || custom) { setPicked(null); setCustom(null); } else setSearched(false); }} style={iconBtn} aria-label="Back"><ChevronLeft size={16} /></button>
          )}
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 600, fontSize: 15 }}>{isEdit ? 'Edit for this image' : 'Add just for sharing'}</div>
          </div>
          <button onClick={onClose} style={iconBtn} aria-label="Close"><X size={16} /></button>
        </div>

        {!isEdit && !picked && !custom && (
          <div style={{ display: 'flex', background: 'var(--ui-fill)', borderRadius: 9, padding: 3, gap: 3, margin: '12px 14px 0' }}>
            {(['book', 'decor'] as const).map(t => (
              <button key={t} onClick={() => setTab(t)} style={{
                flex: 1, border: 'none', borderRadius: 7, padding: '7px 4px', minHeight: 34, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 600,
                background: tab === t ? 'var(--ui-seg-on)' : 'transparent', color: 'var(--ui-text)', boxShadow: tab === t ? '0 1px 3px rgba(0,0,0,0.12)' : 'none',
              }}>{t === 'book' ? 'Book' : 'Decoration'}</button>
            ))}
          </div>
        )}

        <div style={{ overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {/* Search for a book: a book cover first, then the plain form
              + results once a search has been submitted. */}
          {tab === 'book' && !picked && !searched && (
            <form onSubmit={e => { e.preventDefault(); search(); }} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
              <div className="cover-form" style={{
                position: 'relative', aspectRatio: '2 / 3', borderRadius: 3,
                background: `linear-gradient(180deg, ${coverColor.top} 0%, ${coverColor.bottom} 100%)`,
                boxShadow: '0 10px 34px rgba(0,0,0,0.35)',
                display: 'flex', flexDirection: 'column', alignItems: 'center',
              }}>
                <div style={{ position: 'absolute', inset: 10, border: '1px solid rgba(201,168,106,0.9)', borderRadius: 2, pointerEvents: 'none' }} />
                <div style={{ position: 'absolute', inset: 14, border: '1px solid rgba(201,168,106,0.45)', borderRadius: 1, pointerEvents: 'none' }} />
                <div style={{ position: 'absolute', top: 7, left: 7, width: 7, height: 7, background: '#c9a86a', transform: 'rotate(45deg)' }} />
                <div style={{ position: 'absolute', top: 7, right: 7, width: 7, height: 7, background: '#c9a86a', transform: 'rotate(45deg)' }} />
                <div style={{ position: 'absolute', bottom: 7, left: 7, width: 7, height: 7, background: '#c9a86a', transform: 'rotate(45deg)' }} />
                <div style={{ position: 'absolute', bottom: 7, right: 7, width: 7, height: 7, background: '#c9a86a', transform: 'rotate(45deg)' }} />
                <div style={{ flex: 1, width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '30px 32px 0' }}>
                  <textarea
                    ref={titleRef}
                    value={title}
                    onChange={e => setTitle(e.target.value)}
                    onFocus={revealSearch}
                    onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); search(); } }}
                    rows={3}
                    placeholder="Title"
                    aria-label="Title"
                    autoFocus
                    className="cover-title-input"
                    style={{ width: '100%', background: 'transparent', border: 'none', outline: 'none', resize: 'none', overflow: 'hidden', textAlign: 'center', fontFamily: "'DM Serif Text', Georgia, serif", fontSize: titleSize, lineHeight: 1.28, color: '#f3eee6' }}
                  />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                  <span style={{ width: 34, height: 1, background: 'rgba(201,168,106,0.7)' }} />
                  <span style={{ width: 5, height: 5, background: '#c9a86a', transform: 'rotate(45deg)' }} />
                  <span style={{ width: 34, height: 1, background: 'rgba(201,168,106,0.7)' }} />
                </div>
                <div style={{ width: '100%', padding: '0 0 24px' }}>
                  <textarea
                    ref={authorRef}
                    value={author}
                    onChange={e => { setAuthor(e.target.value); autogrowAuthor(e.currentTarget); }}
                    onFocus={revealSearch}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); search(); } }}
                    rows={1}
                    placeholder="Author (optional)"
                    aria-label="Author"
                    autoComplete="off"
                    className="cover-author-input"
                    style={{ width: '100%', background: 'transparent', border: 'none', outline: 'none', resize: 'none', overflow: 'hidden', textAlign: 'center', fontFamily: 'inherit', fontSize: 16, lineHeight: 1.5, letterSpacing: '0.22em', textTransform: 'uppercase', color: 'rgba(243,238,230,0.88)', transform: 'scale(0.6875)', transformOrigin: 'center' }}
                  />
                </div>
              </div>
              <button ref={searchBtnRef} type="submit" disabled={searching} style={{ ...primary, width: '100%', justifyContent: 'center', minHeight: 44 }}><Search size={14} /> Search</button>
            </form>
          )}
          {tab === 'book' && !picked && searched && (
            <>
              <form onSubmit={e => { e.preventDefault(); search(); }} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Title" style={input} autoFocus />
                <div style={{ display: 'flex', gap: 8 }}>
                  <input value={author} onChange={e => setAuthor(e.target.value)} placeholder="Author (optional)" style={{ ...input, flex: 1 }} />
                  <button type="submit" disabled={searching} style={primary}><Search size={14} /> Search</button>
                </div>
              </form>
              {status && <div style={{ fontSize: 13, color: 'var(--ui-muted)' }}>{status}</div>}
              {results.map(r => (
                <button key={r.key} onClick={() => pick(r)} style={{
                  display: 'flex', gap: 10, alignItems: 'center', textAlign: 'left', padding: 8, border: '1px solid var(--ui-line)', borderRadius: 10,
                  background: 'var(--ui-surface)', cursor: 'pointer', fontFamily: 'inherit',
                }}>
                  <div style={{ width: 38, height: 56, borderRadius: 3, overflow: 'hidden', background: 'var(--ui-fill)', flexShrink: 0 }}>
                    {(r.thumb || r.covers[0]) && <CoverThumb key={r.thumb || r.covers[0].url} src={r.thumb || r.covers[0].url} />}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--ui-text)' }}>{r.title}</div>
                    <div style={{ fontSize: 12, color: 'var(--ui-muted)' }}>{r.author}{r.year ? ` \u00b7 ${r.year}` : ''}</div>
                  </div>
                </button>
              ))}
            </>
          )}

          {/* Check the picked book */}
          {tab === 'book' && picked && (
            <>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center' }}>
                  {!uploaded && covers.length > 1 && <button onClick={() => setCoverAt((coverAt - 1 + covers.length) % covers.length)} style={iconBtn} aria-label="Previous cover"><ChevronLeft size={16} /></button>}
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                    <div style={{ width: 84, height: 126, borderRadius: 4, overflow: 'hidden', background: 'var(--ui-fill)', boxShadow: '0 2px 8px rgba(0,0,0,0.15)' }}>
                      {coverShown && <CoverThumb key={coverShown} src={coverShown} />}
                    </div>
                    <span className="cover-count" style={{ fontSize: 11, color: 'var(--ui-muted)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                      {uploaded ? 'Your upload' : covers.length ? (covers[coverAt]?.label === 'Current cover' ? 'Current cover' : `${coverAt + 1} of ${covers.length}`) : 'No covers'}
                    </span>
                  </div>
                  {!uploaded && covers.length > 1 && <button onClick={() => setCoverAt((coverAt + 1) % covers.length)} style={iconBtn} aria-label="Next cover"><ChevronRight size={16} /></button>}
                </div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 600, fontSize: 15 }}>{picked.title}</div>
                  <div style={{ fontSize: 13, color: 'var(--ui-muted)', marginTop: 2 }}>{picked.author}</div>
                  <input value={year} onChange={e => setYear(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))} placeholder="Year" inputMode="numeric" style={{ ...input, width: 90, marginTop: 8 }} />
                  <input value={pages} onChange={e => setPages(e.target.value.replace(/[^0-9]/g, '').slice(0, 5))} placeholder="Pages" inputMode="numeric" aria-label="Pages" style={{ ...input, width: 90, marginTop: 8, marginLeft: 8 }} />
                  <button onClick={() => coverFile.current?.click()} style={{ ...secondary, marginTop: 8 }}><Upload size={13} /> Upload a cover</button>
                  <input ref={coverFile} type="file" accept="image/*" hidden onChange={e => { uploadCover(e.target.files?.[0]); e.target.value = ''; }} />
                </div>
              </div>
              <div>
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--ui-muted)', marginBottom: 4 }}>Your rating <span style={{ fontWeight: 400, color: 'var(--ui-faint)' }}>(optional)</span></div>
                <StarPicker value={rating} onChange={setRating} size={26} />
              </div>
              {/* Synopsis: an accordion, sharing the one-open-at-a-time rule
                  with the AI panel below so the modal stays short on phones. */}
              <div style={{ border: '1px solid var(--ui-line)', borderRadius: 10, overflow: 'hidden' }}>
                <button
                  onClick={() => { cancelCopySwitch(); setPastePulse(false); setOpenPanel(openPanel === 'synopsis' ? null : 'synopsis'); }}
                  aria-expanded={openPanel === 'synopsis'}
                  style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', padding: '9px 11px', border: 'none', background: 'var(--ui-fill2)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 600, color: 'var(--ui-text)', textAlign: 'left' }}
                >
                  <ChevronDown size={15} style={{ flexShrink: 0, color: 'var(--ui-muted)', transform: openPanel === 'synopsis' ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
                  Synopsis
                </button>
                {openPanel === 'synopsis' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '0 11px 11px' }}>
                    <textarea value={synopsis} onChange={e => setSynopsis(e.target.value)} rows={6} placeholder="Shown on its feature slide" style={{ ...input, resize: 'vertical', lineHeight: 1.45 }} />
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                      <button onClick={copySynopsis} disabled={!synopsis.trim()} style={secondary} title="Copy the synopsis, to shorten it with an AI tool in another app"><Copy size={13} /> Copy</button>
                      <button onClick={pasteSynopsis} className={pastePulse ? 'paste-pulse' : undefined} onAnimationEnd={() => setPastePulse(false)} style={secondary} title="Replace the synopsis with what you copied"><ClipboardPaste size={13} /> Paste</button>
                    </div>
                  </div>
                )}
              </div>
              {/* AI summary hint: collapsed by default. The prompt is text to
                  copy into an external AI tool — the app has no AI summary. */}
              <div style={{ border: '1px solid var(--ui-line)', borderRadius: 10, overflow: 'hidden' }}>
                <button
                  onClick={() => { cancelCopySwitch(); setPastePulse(false); setOpenPanel(openPanel === 'hint' ? null : 'hint'); }}
                  aria-expanded={openPanel === 'hint'}
                  style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', padding: '9px 11px', border: 'none', background: 'var(--ui-fill2)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 600, color: 'var(--ui-text)', textAlign: 'left' }}
                >
                  <ChevronDown size={15} style={{ flexShrink: 0, color: 'var(--ui-muted)', transform: openPanel === 'hint' ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
                  Summarize with an AI tool
                </button>
                {openPanel === 'hint' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '0 11px 11px' }}>
                    <div style={{ fontSize: 13, color: 'var(--ui-text2)', lineHeight: 1.45 }}>
                      You may want to use an AI tool with this prompt to summarize the retrieved synopsis.
                    </div>
                    <textarea readOnly value={promptText} rows={6} aria-label="AI summary prompt and synopsis" style={{ ...input, resize: 'none', lineHeight: 1.45, color: 'var(--ui-text2)', background: 'var(--ui-fill2)' }} />
                    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                      {summarize && <button onClick={shorten} disabled={shortening || !synopsis.trim()} style={{ ...secondary, marginRight: 6 }}><Sparkles size={13} /> {shortening ? 'Shortening\u2026' : 'Shorten here'}</button>}
                      <button onClick={copyPrompt} style={secondary} title="Copy the prompt"><Copy size={13} /> Copy</button>
                    </div>
                    <button
                      onClick={() => window.open(SHORTCUT_URL, '_blank', 'noopener,noreferrer')}
                      style={{ ...secondary, justifyContent: 'center', width: '100%' }}
                      title="Open the Shortcut in a new tab"
                    >
                      <ExternalLink size={13} /> Use Apple Intelligence with a Shortcut
                    </button>
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'stretch' }}>
                {isEdit && (
                  <button onClick={deleteArmed ? deleteBook : armDelete} disabled={adding} style={deleteArmed ? deleteBtnArmed : deleteBtn} aria-label="Delete this book">
                    <Trash2 size={14} /> {deleteArmed ? 'Tap again to delete' : 'Delete'}
                  </button>
                )}
                <button onClick={addBook} disabled={adding} style={{ ...primary, justifyContent: 'center', minHeight: 42, flex: 1 }}>
                  {adding ? 'Getting the cover\u2026' : isEdit ? 'Save changes' : 'Add to this set'}
                </button>
              </div>
            </>
          )}

          {/* Decorations */}
          {tab === 'decor' && !custom && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                {DECOR_CATALOGUE.map(d => (
                  <button key={d.id} onClick={() => addDecor(d.id)} style={{ border: '1px solid var(--ui-line)', borderRadius: 10, background: 'var(--ui-fill2)', padding: 8, cursor: 'pointer', fontFamily: 'inherit' }}>
                    <div style={{ height: 70, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
                      <img src={d.src} alt="" style={{ maxHeight: `${Math.max(30, d.height * 100)}%`, maxWidth: '100%', objectFit: 'contain' }} />
                    </div>
                    <div style={{ fontSize: 12, marginTop: 6, color: 'var(--ui-text)' }}>{d.label}</div>
                  </button>
                ))}
              </div>
              <button onClick={() => decorFile.current?.click()} style={{ ...secondary, justifyContent: 'center', minHeight: 40 }}><Upload size={13} /> Upload your own (transparent PNG)</button>
              <input ref={decorFile} type="file" accept="image/png,image/webp" hidden onChange={e => { uploadDecor(e.target.files?.[0]); e.target.value = ''; }} />
            </>
          )}

          {tab === 'decor' && custom && (
            <>
              {/* Its size next to a paperback. */}
              <div style={{ height: 180, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: 14, background: 'var(--ui-fill2)', borderRadius: 10, padding: '12px 12px 0' }}>
                <div style={{ height: 160, width: 160 * BOOK_ASPECT, borderRadius: 3, background: 'var(--ui-ph)', boxShadow: 'inset 0 0 0 1px rgba(0,0,0,0.06)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, color: 'var(--ui-muted)' }}>Paperback</div>
                <img src={custom.preview} alt="" style={{ height: 160 * custom.height, width: 'auto', display: 'block' }} />
              </div>
              <label style={{ fontSize: 13 }}>Size
                <input type="range" min={CUSTOM_HEIGHT.min} max={CUSTOM_HEIGHT.max} step={0.01} value={custom.height}
                  onChange={e => setCustom({ ...custom, height: Number(e.target.value) })} style={{ width: '100%', minHeight: 32 }} />
              </label>
              <button onClick={addCustom} style={{ ...primary, justifyContent: 'center', minHeight: 42 }}>Add to this set</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const input: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', padding: '9px 11px', border: '1px solid var(--ui-border)', borderRadius: 8,
  fontSize: 14, fontFamily: 'inherit', background: 'var(--ui-surface)',
};
const primary: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 12px', minHeight: 38, borderRadius: 8, border: 'none',
  cursor: 'pointer', fontSize: 13, fontWeight: 600, fontFamily: 'inherit', background: 'var(--ui-ink)', color: 'var(--ui-on-ink)',
};
const secondary: React.CSSProperties = { ...primary, background: 'var(--ui-fill)', color: 'var(--ui-text)', minHeight: 32, padding: '6px 10px' };
// Delete, edit mode only: pale red at rest, solid red once armed.
const deleteBtn: React.CSSProperties = {
  ...primary, background: 'var(--ui-danger-bg)', color: 'var(--ui-danger)', minHeight: 42, padding: '8px 14px', whiteSpace: 'nowrap',
};
const deleteBtnArmed: React.CSSProperties = { ...deleteBtn, background: '#c8102e', color: '#fff' };
const iconBtn: React.CSSProperties = {
  width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', border: 'none', background: 'var(--ui-fill)',
  borderRadius: 8, cursor: 'pointer', padding: 0, color: 'var(--ui-text)', flexShrink: 0,
};

// A cover thumbnail that shows a spinner on a blank background until its
// image arrives. Keyed by src, so flipping to another cover clears the last
// one at once instead of leaving it up while the next one loads. A cover
// that fails to load stays blank.
function CoverThumb({ src }: { src: string }) {
  const [state, setState] = useState<'loading' | 'done' | 'failed'>('loading');
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      {state === 'loading' && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <span className="cover-thumb-spinner" />
        </div>
      )}
      {state !== 'failed' && <img src={src} alt="" onLoad={() => setState('done')} onError={() => setState('failed')}
        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', opacity: state === 'done' ? 1 : 0 }} />}
      <style>{`.cover-thumb-spinner { width: 14px; height: 14px; border: 2px solid var(--ui-faint); border-right-color: transparent; border-radius: 50%; animation: cover-thumb-spin 0.7s linear infinite; }
@keyframes cover-thumb-spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}
