// The light on the public shelf: one lamp, high and to the left, for the whole
// wall. Covers have a laminate like Share Studio's (laminate.ts), but
// here each one catches the lamp from where it stands: the shine is nearest on
// the left and falls away to the right, and no two books sit at quite the same
// angle, so it never repeats like a stamp. Covers also dim to suit the room,
// or they'd glow on a dark wall and inside a dark bookcase.
//
// It's all one CSS gradient per cover. The bright spot is where the lamp would
// be mirrored in the cover, and usually lies past its top left corner; how
// glossy or dim a point is depends only on how far it is from there. Turning a
// book moves the spot, so only a book you pick up changes. Keep it to one
// gradient with few stops: several fine ones made long shelves slow to draw.
import { GLOW, HOT } from './laminate';
import type { ShelfStyle } from './books';

// Seen from where you stand, a cover's height spans this many degrees of the
// angle that decides the gloss, so a book turned that far moves the spot by a
// cover's height.
const SPAN = 17.9;
// How far the gradient reaches, in cover heights.
const REACH = 2.6;
// The shine fades out much sooner than laminate.ts's glow, which reaches right
// across a cover. Even that little light turned blacks gray, so here they stay
// black except by the lamp's corner. The shade's ink is near black for the
// same reason. GLOW still sets how the shade falls off.
const SHEEN = 42;

// Where the spot lies on a book held in front of you (the open one), in cover
// heights from the cover's center: Share Studio's lamp.
const HELD = { x: -0.69, y: -0.62 };

// gloss: how strong the shine is. dim: how much a cover darkens away from the
// lamp. room: how much every cover darkens. ink: the color of that shade.
// under: extra shade at a cover's top, from the shelf above (bookcases only).
type Room = { gloss: number; dim: number; room: number; ink: [number, number, number]; under: number };
const ROOMS: Record<'light' | 'dark', { open: Room; billy: Room; athenaeum: Room }> = {
  light: {
    open: { gloss: 0.33, dim: 0.1, room: 0, ink: [10, 8, 6], under: 0 },
    billy: { gloss: 0.29, dim: 0.11, room: 0, ink: [10, 8, 6], under: 0.08 },
    athenaeum: { gloss: 0.31, dim: 0.14, room: 0.02, ink: [8, 4, 1], under: 0.1 },
  },
  dark: {
    open: { gloss: 0.31, dim: 0.17, room: 0.03, ink: [3, 3, 3], under: 0 },
    billy: { gloss: 0.31, dim: 0.17, room: 0.03, ink: [4, 3, 2], under: 0.12 },
    athenaeum: { gloss: 0.31, dim: 0.17, room: 0.04, ink: [5, 2, 1], under: 0.12 },
  },
};
const roomOf = (shelf: ShelfStyle, dark: boolean) =>
  ROOMS[dark ? 'dark' : 'light'][shelf === 'billy' || shelf === 'athenaeum' ? shelf : 'open'];

type Vars = Record<string, string>;

// The gradient's colors, set once at the top of the page and used by every
// cover. Gloss over shade, worked out as a single color for each stop.
export function lightVars(shelf: ShelfStyle, dark: boolean): Vars {
  const k = roomOf(shelf, dark);
  const stops = [0, 0.06, 0.13, 0.21, 0.3, 0.4, 0.52, 0.66, 0.82, 1].map(t => {
    const c = Math.cos((t * REACH * SPAN * Math.PI) / 180), glow = Math.pow(c, GLOW.size);
    const gloss = k.gloss * (Math.pow(c, HOT.size) * HOT.k + Math.pow(c, SHEEN) * GLOW.k);
    const shade = (1 - (1 - k.dim * (1 - glow)) * (1 - k.room)) * (1 - gloss);
    const a = gloss + shade;
    const rgb = [255, 252, 246].map((w, i) => Math.round((w * gloss + k.ink[i] * shade) / a));
    return `rgb(${rgb.join(' ')} / ${a.toFixed(4)}) ${(t * 100).toFixed(1)}%`;
  });
  return { '--light': stops.join(', '), '--shade-ink': k.ink.join(' '), '--shelf-under': `${k.under}` };
}

// The marks of a New book, as in Share Studio (finishEdges in wear.ts): the
// card rolling into the spine, and the clean cut of the other three edges.
const NEW_EDGES = [
  'linear-gradient(to right, rgb(0 0 0 / 0.153), rgb(0 0 0 / 0.045) 1.1%, transparent 3.1%)',
  'linear-gradient(rgb(255 255 255 / 0.336) 0 0) top / 100% max(0.6px, 0.25%) no-repeat',
  'linear-gradient(rgb(0 0 0 / 0.176) 0 0) right / max(0.6px, 0.4%) 100% no-repeat',
  'linear-gradient(rgb(0 0 0 / 0.176) 0 0) bottom / 100% max(0.75px, 0.33%) no-repeat',
];

// The light over a cover of this shape. --spot-x and --spot-y place the lamp's
// reflection for where the book is, --turn-x and --turn-y move it as the book
// turns, all in cover heights.
export function coverLight(aspect: number, { edges = false, bookcase = false } = {}): string {
  const x = `calc(50% + (var(--spot-x) + var(--turn-x)) * ${(100 / aspect).toFixed(2)}%)`;
  const y = 'calc(50% + (var(--spot-y) + var(--turn-y)) * 100%)';
  return [
    ...(edges ? NEW_EDGES : []),
    `radial-gradient(ellipse ${((REACH / aspect) * 100).toFixed(1)}% ${REACH * 100}% at ${x} ${y}, var(--light))`,
    ...(bookcase ? ['linear-gradient(rgb(var(--shade-ink) / var(--under)), rgb(var(--shade-ink) / 0) 45%)'] : []),
  ].join(', ');
}

// Two steady numbers from -1 to 1 for a book: how it happens to stand.
const wobble = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h ^= h >>> 15;
  return [((h >>> 0) % 1000) / 500 - 1, ((h >>> 10) % 1000) / 500 - 1];
};

// A book on the shelf, in column `col` of `cols`. `up` shifts the spot up or
// down, for a book just picked up (PICKED_UP).
export function shelfSpot(title: string, col: number, cols: number, up = 0): Vars {
  const [a, b] = wobble(title);
  return {
    '--spot-x': (-0.62 - 0.38 * (cols > 1 ? col / (cols - 1) : 0) + a * 0.07).toFixed(3),
    '--spot-y': (-0.6 + b * 0.09 + up).toFixed(3),
    '--under': 'var(--shelf-under)',
  };
}

// The open book, held in front of you and resting turned by `rest` degrees.
export const heldSpot = (rest = 0): Vars => ({ '--spot-x': (HELD.x - rest / SPAN).toFixed(3), '--spot-y': `${HELD.y}`, '--under': '0' });

// A book tipped back against the wall straightens as you pick it up, and the
// light slides up its cover. Less than the full 12 degrees, or it's gone.
export const PICKED_UP = -0.4;

// A book turned ry degrees round its spine and tipped rx: where that moves the
// light on its cover, and on its back (--back-x), which faces you half a turn on.
const around = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;
export const turnSpot = (ry: number, rx: number): Vars => ({
  '--turn-x': (-around(ry) / SPAN).toFixed(3), '--back-x': (-around(ry - 180) / SPAN).toFixed(3), '--turn-y': (rx / SPAN).toFixed(3),
});
// The back's --turn-x: its light is drawn mirrored, like its wear.
export const BACK_TURN = 'calc(-2 * var(--spot-x) - var(--back-x))';
// To move them together with a transform's own transition.
export const withLight = (transition: string) => transition === 'none' ? transition
  : ['transform', '--turn-x', '--turn-y', '--back-x'].map(p => transition.replace('transform', p)).join(', ');

// Numbers, so the browser can glide them. Without @property they just jump.
export const LIGHT_PROPERTIES = ['--spot-x', '--spot-y', '--turn-x', '--turn-y', '--back-x', '--under']
  .map(p => `@property ${p} { syntax: '<number>'; inherits: true; initial-value: 0; }`).join('\n');

// The wall behind Vitsoe and Ledge, under the same lamp.
export const WALL = {
  light: 'linear-gradient(to right, #f8f6f2, #f4f2ee 40%, #ebe8e2)',
  dark: 'linear-gradient(to right, #262524, #1b1b1c 50%, #161617)',
};
