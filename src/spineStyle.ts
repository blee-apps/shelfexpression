// Spines are set in one of three styles, picked by the book itself (so a
// book always looks the same, on the site and in Share Studio), so a row of
// spines doesn't look stamped out:
// 'sans', the title and author run together in the middle; 'serif', the
// title in the serif from the top and the author in small capitals at the
// foot, as many publishers do; 'rules', the title in spaced capitals from
// the top, and a thin rule before the author at the foot.
export type SpineStyle = 'sans' | 'serif' | 'rules';
export function spineStyle(title: string, author: string): SpineStyle {
  let h = 2166136261;
  for (const c of title + '|' + author) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (['sans', 'serif', 'rules'] as const)[(h >>> 0) % 3];
}

