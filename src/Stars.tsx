// Star ratings: a row of five stars filled to a rating in half stars.
// <Stars> shows one; <StarPicker> sets one in the edit forms.
import { useId, useRef, useState } from 'react';
import { ratingLabel } from './books';

// A five-point star in a 24 × 24 box.
const STAR = 'M12 1.8l3.1 6.6 7.2.9-5.3 5 1.4 7.1L12 17.9l-6.4 3.5 1.4-7.1-5.3-5 7.2-.9z';

function Star({ fill, size, color, empty }: { fill: number; size: number; color: string; empty: string }) {
  // fill: 0, 0.5 or 1. The half is the filled star clipped to its left half.
  const id = useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ display: 'block', flexShrink: 0 }}>
      {fill > 0 && fill < 1 && <defs><clipPath id={`half${id}`}><rect x="0" y="0" width="12" height="24" /></clipPath></defs>}
      <path d={STAR} fill={empty} />
      {fill > 0 && <path d={STAR} fill={color} clipPath={fill < 1 ? `url(#half${id})` : undefined} />}
    </svg>
  );
}

export function Stars({ rating, size = 16, color = 'currentColor', empty = 'rgba(128,128,128,0.25)', className }: { rating: number; size?: number; color?: string; empty?: string; className?: string }) {
  return (
    <span role="img" aria-label={ratingLabel(rating)} title={ratingLabel(rating)} className={className}
      style={{ display: 'inline-flex', gap: Math.round(size * 0.12), alignItems: 'center' }}>
      {[1, 2, 3, 4, 5].map(i => <Star key={i} fill={rating >= i ? 1 : rating >= i - 0.5 ? 0.5 : 0} size={size} color={color} empty={empty} />)}
    </span>
  );
}

// Tap a star's left half for a half star, its right half for a whole one,
// or drag across the stars to fill them. Tapping the rating you already have
// clears it, and so does dragging off the left end. Arrow keys work too.
export function StarPicker({ value, onChange, size = 28 }: { value?: number; onChange: (r: number | undefined) => void; size?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const row = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; moved: boolean; id: number } | null>(null);
  // The rating under a point: which star, and which half of it.
  const at = (clientX: number) => {
    const stars = row.current ? Array.from(row.current.children) as HTMLElement[] : [];
    if (!stars.length) return 0;
    const first = stars[0].getBoundingClientRect();
    if (clientX < first.left + first.width * 0.15) return 0;
    for (let i = 0; i < stars.length; i++) {
      const r = stars[i].getBoundingClientRect();
      if (clientX < r.right || i === stars.length - 1) return clientX - r.left < r.width / 2 ? i + 0.5 : i + 1;
    }
    return 5;
  };
  const shown = hover ?? value ?? 0;
  const end = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    const r = at(e.clientX);
    setHover(null);
    if (d.moved) onChange(r || undefined);
    else if (r) onChange(r === value ? undefined : r);
  };
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
      <div ref={row} role="slider" tabIndex={0} aria-label="Your rating" aria-valuemin={0} aria-valuemax={5} aria-valuenow={value ?? 0}
        aria-valuetext={value ? ratingLabel(value) : 'No rating'}
        onKeyDown={e => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); onChange(Math.min(5, (value ?? 0) + 0.5)); }
          if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); const n = (value ?? 0) - 0.5; onChange(n >= 0.5 ? n : undefined); }
        }}
        onPointerDown={e => {
          if (e.button !== 0) return;
          drag.current = { x: e.clientX, moved: false, id: e.pointerId };
          e.currentTarget.setPointerCapture(e.pointerId);
          setHover(at(e.clientX));
        }}
        onPointerMove={e => {
          const d = drag.current;
          if (d && d.id === e.pointerId) {
            if (Math.abs(e.clientX - d.x) > 4) d.moved = true;
            setHover(at(e.clientX));
          } else if (!d && e.pointerType === 'mouse') setHover(at(e.clientX) || null);
        }}
        onPointerUp={end}
        onPointerCancel={() => { drag.current = null; setHover(null); }}
        onPointerLeave={() => { if (!drag.current) setHover(null); }}
        // Sideways drags fill the stars; up and down still scroll the sheet.
        style={{ display: 'inline-flex', gap: 2, outline: 'none', touchAction: 'pan-y', cursor: 'pointer', userSelect: 'none', WebkitUserSelect: 'none' }}>
        {[1, 2, 3, 4, 5].map(i => (
          <span key={i} style={{ padding: 3, lineHeight: 0 }}>
            <Star fill={shown >= i ? 1 : shown >= i - 0.5 ? 0.5 : 0} size={size} color="#1a1a1a" empty="#dcdcdc" />
          </span>
        ))}
      </div>
      <span style={{ fontSize: 12, color: '#888', fontVariantNumeric: 'tabular-nums', minWidth: 60 }}>
        {shown ? ratingLabel(shown) : 'No rating'}
      </span>
      {value !== undefined && hover === null && (
        <button type="button" onClick={() => onChange(undefined)}
          style={{ border: 'none', background: 'none', padding: '4px 2px', fontSize: 12, color: '#888', textDecoration: 'underline', cursor: 'pointer', fontFamily: 'inherit', minHeight: 0 }}>
          Clear
        </button>
      )}
    </div>
  );
}
