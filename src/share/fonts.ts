import type { ShareOptions } from './render';
import { loadStretch, stretchLoaded } from './stretch';

// The fonts you can choose for headings, titles, synopses and quotes. Captions,
// shelf cards, the footer and the app itself are always Google Sans.

type Choices = Pick<ShareOptions, 'headingFont' | 'stretchOn' | 'synopsisFont' | 'quoteFont' | 'stackTitleFont' | 'stackAuthorFont'>;
export type FontChoice = 'serif' | 'newsreader' | 'google' | 'barlow';

export const SANS = '"Google Sans Flex Variable", "Helvetica Neue", Arial, sans-serif';

// head: how it's set as a heading or title. body: its size against the others
// as running text.
export const FONTS: Record<FontChoice, { label: string; family: string; head: { weight: number; scale: number }; body: number }> = {
  serif: { label: 'DM Serif', family: '"DM Serif Text", Georgia, serif', head: { weight: 400, scale: 1 }, body: 1 },
  newsreader: { label: 'Newsreader', family: '"Newsreader Variable", Georgia, serif', head: { weight: 500, scale: 1 }, body: 1.04 },
  google: { label: 'Google Sans', family: SANS, head: { weight: 600, scale: 0.9 }, body: 1 },
  barlow: { label: 'Barlow', family: '"Barlow Condensed", "Arial Narrow", sans-serif', head: { weight: 700, scale: 1.2 }, body: 1.16 },
};
export const FONT_CHOICES = Object.keys(FONTS) as FontChoice[];
export const isFont = (v: unknown): v is FontChoice => FONT_CHOICES.includes(v as FontChoice);

// The faces the image needs that aren't in yet, for the letters in `text`.
function wanted(o: Choices, text: string) {
  const sample = text + text.toUpperCase();
  const face = (f: FontChoice, weight = 400, style = '') => `${style} ${weight} 40px ${FONTS[f].family}`.trim();
  const faces = [...new Set([
    // Captions, shelf cards and the footer.
    ...[400, 500, 600, 650].map(w => face('google', w)),
    face(o.headingFont, FONTS[o.headingFont].head.weight), face(o.synopsisFont), face(o.quoteFont), face(o.quoteFont, 400, 'italic'),
    face(o.stackTitleFont, FONTS[o.stackTitleFont].head.weight), face(o.stackAuthorFont),
  ])].filter(f => !document.fonts.check(f, sample));
  return { sample, faces, outlines: o.headingFont === 'google' && o.stretchOn && !stretchLoaded() };
}
export const missingFonts = (o: Choices, text: string) => { const w = wanted(o, text); return w.outlines || w.faces.length > 0; };

// Loads them. True if anything had to be fetched, so the image wants drawing
// again.
export async function loadChosen(o: Choices, text: string) {
  const { sample, faces, outlines } = wanted(o, text);
  await Promise.all([...faces.map(f => document.fonts.load(f, sample)), outlines ? loadStretch() : null].map(p => p?.catch(() => null)));
  return faces.length > 0 || (outlines && stretchLoaded());
}
