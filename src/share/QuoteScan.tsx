// Reads a quote from a photo or screenshot of a page, on this device: crop
// to the passage, read the words, then tap the sentences you want.
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { tidyText, sentences } from './quotes';

type Crop = { x: number; y: number; w: number; h: number };  // 0 to 1, of the photo
// Starts small in the middle of the page, so you widen it onto the passage:
// anything around the text (the next page, a table, fingers) throws off the reading.
type Stage = 'crop' | 'reading' | 'pick';

interface Props {
  file: File;
  onUse: (text: string) => void;
  onClose: () => void;
  toast: (msg: string) => void;
}

export default function QuoteScan({ file, onUse, onClose, toast }: Props) {
  const [url] = useState(() => URL.createObjectURL(file));
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const imgRef = useRef<HTMLImageElement>(null);
  const [stage, setStage] = useState<Stage>('crop');
  const [crop, setCrop] = useState<Crop>({ x: 0.3, y: 0.38, w: 0.4, h: 0.24 });
  const [progress, setProgress] = useState(0);
  const [parts, setParts] = useState<string[]>([]);
  const [sel, setSel] = useState<[number, number] | null>(null);
  const cancelled = useRef(false);
  useEffect(() => () => { cancelled.current = true; }, []);

  // Dragging a corner resizes the crop; dragging inside moves it.
  const drag = useRef<{ id: number; mode: string; x: number; y: number; c: Crop } | null>(null);
  const MIN = 0.08;
  const down = (mode: string) => (e: React.PointerEvent) => {
    e.stopPropagation();
    drag.current = { id: e.pointerId, mode, x: e.clientX, y: e.clientY, c: crop };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current, img = imgRef.current;
    if (!d || d.id !== e.pointerId || !img) return;
    const r = img.getBoundingClientRect();
    const dx = (e.clientX - d.x) / r.width, dy = (e.clientY - d.y) / r.height;
    let { x, y, w, h } = d.c;
    const cl = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
    if (d.mode === 'move') { x = cl(x + dx, 0, 1 - w); y = cl(y + dy, 0, 1 - h); }
    else {
      if (d.mode.includes('l')) { const nx = cl(x + dx, 0, x + w - MIN); w += x - nx; x = nx; }
      if (d.mode.includes('r')) w = cl(w + dx, MIN, 1 - x);
      if (d.mode.includes('t')) { const ny = cl(y + dy, 0, y + h - MIN); h += y - ny; y = ny; }
      if (d.mode.includes('b')) h = cl(h + dy, MIN, 1 - y);
    }
    setCrop({ x, y, w, h });
  };
  const up = () => { drag.current = null; };

  // The cropped passage, enlarged when small and turned gray, then read.
  const read = async () => {
    const img = imgRef.current;
    if (!img) return;
    setStage('reading');
    setProgress(0);
    try {
      const sw = img.naturalWidth * crop.w, sh = img.naturalHeight * crop.h;
      const k = Math.min(3, Math.max(1, 1600 / sw), 3000 / Math.max(sw, sh));
      const c = document.createElement('canvas');
      c.width = Math.round(sw * k); c.height = Math.round(sh * k);
      const ctx = c.getContext('2d')!;
      ctx.filter = 'grayscale(1) contrast(1.15)';
      ctx.drawImage(img, img.naturalWidth * crop.x, img.naturalHeight * crop.y, sw, sh, 0, 0, c.width, c.height);
      const { createWorker } = await import('tesseract.js');
      const worker = await createWorker('eng', 1, {
        logger: (m: { status: string; progress: number }) => { if (m.status === 'recognizing text') setProgress(m.progress); },
      });
      const { data } = await worker.recognize(c);
      await worker.terminate();
      c.width = c.height = 0;
      if (cancelled.current) return;
      const found = sentences(tidyText(data.text || ''));
      if (!found.length) { toast('No words found. Try cropping closer to the text.'); setStage('crop'); return; }
      setParts(found);
      setSel(null);
      setStage('pick');
    } catch (e: any) {
      if (cancelled.current) return;
      toast(`Couldn\u2019t read the page (${e?.message || 'unknown error'}).`);
      setStage('crop');
    }
  };

  // Tap one sentence, then another to take everything between them.
  const tap = (i: number) => setSel(s => !s || s[0] !== s[1] ? [i, i] : s[0] === i ? null : [Math.min(s[0], i), Math.max(s[0], i)]);
  const chosen = sel ? parts.slice(sel[0], sel[1] + 1).join(' ') : '';

  const handle = (mode: string, style: React.CSSProperties) => (
    <div onPointerDown={down(mode)} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      style={{ position: 'absolute', width: 34, height: 34, margin: -17, touchAction: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', ...style }}>
      <div style={{ width: 16, height: 16, borderRadius: 8, background: 'var(--ui-surface)', boxShadow: '0 1px 4px rgba(0,0,0,0.5)' }} />
    </div>
  );

  return (
    <div className="share-scan" style={{ position: 'fixed', inset: 0, zIndex: 10003, background: 'var(--ui-bg)', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', paddingTop: 'max(10px, env(safe-area-inset-top))', background: 'var(--ui-surface)', borderBottom: '1px solid var(--ui-border)' }}>
        <button onClick={stage === 'pick' ? () => setStage('crop') : onClose} style={btn(true)} aria-label={stage === 'pick' ? 'Back to cropping' : 'Cancel'}><ChevronLeft size={16} /></button>
        <span style={{ fontWeight: 600, fontSize: '0.95rem' }}>{stage === 'pick' ? 'Pick sentences' : 'Crop to the passage'}</span>
        <div style={{ flex: 1 }} />
        {stage === 'pick'
          ? <button onClick={() => onUse(chosen)} disabled={!chosen} style={{ ...btn(false), ...(!chosen ? { opacity: 0.4 } : {}) }}>Use</button>
          : <button onClick={read} disabled={stage === 'reading'} style={{ ...btn(false), ...(stage === 'reading' ? { opacity: 0.6 } : {}) }}>
              {stage === 'reading' ? `Reading ${Math.round(progress * 100)}%` : 'Read text'}
            </button>}
      </div>

      {stage !== 'pick' ? (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, paddingBottom: 'max(24px, env(safe-area-inset-bottom))' }}>
          <div style={{ position: 'relative', lineHeight: 0, maxWidth: '100%', maxHeight: '100%', overflow: 'hidden', borderRadius: 4 }}>
            <img ref={imgRef} src={url} alt="Page" draggable={false}
              onError={() => { toast('That photo couldn\u2019t be opened.'); onClose(); }}
              style={{ display: 'block', maxWidth: '100%', maxHeight: 'calc(100dvh - 140px)', userSelect: 'none', borderRadius: 4 }} />
            <div style={{ position: 'absolute', inset: 0, pointerEvents: stage === 'reading' ? 'none' : 'auto' }}>
              <div onPointerDown={down('move')} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
                style={{ position: 'absolute', left: `${crop.x * 100}%`, top: `${crop.y * 100}%`, width: `${crop.w * 100}%`, height: `${crop.h * 100}%`,
                  boxShadow: '0 0 0 9999px rgba(0,0,0,0.5)', outline: '2px solid #fff', touchAction: 'none', cursor: 'move' }}>
                {handle('tl', { left: 0, top: 0 })}
                {handle('tr', { left: '100%', top: 0 })}
                {handle('bl', { left: 0, top: '100%' })}
                {handle('br', { left: '100%', top: '100%' })}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div style={{ flex: 1, overflowY: 'auto', padding: 16, paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>
          <div style={{ maxWidth: 640, margin: '0 auto', background: 'var(--ui-surface)', borderRadius: 12, padding: '18px 20px' }}>
            <div style={{ fontSize: 12, color: 'var(--ui-muted)', marginBottom: 12 }}>Tap the first and last sentence.</div>
            <p style={{ margin: 0, fontFamily: '"DM Serif Text", Georgia, serif', fontSize: 19, lineHeight: 1.7, color: 'var(--ui-text)' }}>
              {parts.map((t, i) => {
                const on = !!sel && i >= sel[0] && i <= sel[1];
                return (
                  <span key={i} onClick={() => tap(i)} style={{ cursor: 'pointer', borderRadius: 4, padding: '2px 1px', WebkitBoxDecorationBreak: 'clone', boxDecorationBreak: 'clone',
                    background: on ? 'var(--ui-ink)' : 'transparent', color: on ? 'var(--ui-on-ink)' : 'var(--ui-text)' }}>{t}{' '}</span>
                );
              })}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

const btn = (secondary: boolean): React.CSSProperties => ({
  display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', minHeight: 34, borderRadius: 8,
  border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 600, fontFamily: 'inherit',
  background: secondary ? 'var(--ui-fill)' : 'var(--ui-ink)', color: secondary ? 'var(--ui-text)' : 'var(--ui-on-ink)',
});
