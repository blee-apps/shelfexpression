// Laminate: how light catches a glossy paperback cover. The one definition of
// that gloss, used by Share Studio and by the shelf on the site (shelfLight.ts), so the two
// look like the same material. Wear sits on top of it: where a cover is creased
// or its ink has rubbed off, there's no shine. In Share Studio, books drawn in
// 3D get it in the shader; flat ones (grids, shelves, a cover facing you) get
// the same sum worked out for a cover that isn't turned.

// A tight, bright hot spot in a soft glow, plus the gloss a plastic face picks
// up when seen at a glancing angle (only when turned toward the lamp). The glow
// fades out well before the far side of a cover: a wider one turned blacks gray.
export const HOT = { size: 140, k: 1.6 }, GLOW = { size: 42, k: 0.3 };
const GRAZE = { size: 4, k: 0.35 };
// How the lamp's light falls away across a cover, which sets the shade. Much
// wider than the glow.
export const FALLOFF = 14;

const f = (n: number) => n.toFixed(4);
// GLSL: the gloss at a point whose normal is N, lit from L and seen from V.
export const LAMINATE_GLSL = `
float laminate(vec3 N, vec3 L, vec3 V) {
  float h = max(dot(N, normalize(L + V)), 0.0);
  float graze = pow(1.0 - max(dot(N, V), 0.0), ${f(GRAZE.size)}) * smoothstep(0.0, 0.5, dot(N, L));
  return pow(h, ${f(HOT.size)}) * ${f(HOT.k)} + pow(h, ${f(GLOW.size)}) * ${f(GLOW.k)} + graze * ${f(GRAZE.k)};
}
// How much of the lamp's light a point misses: 0 where it shines, 1 far off.
// Only on a cover that nearly faces you; the usual shading darkens the rest.
float unlit(vec3 N, vec3 L, vec3 V) {
  return (1.0 - pow(max(dot(N, normalize(L + V)), 0.0), ${f(FALLOFF)})) * smoothstep(0.9, 1.0, N.z);
}`;

// The studio's lamp, above and to the left, out of the book's way, so no
// hot spot lands on a cover that faces you. In book heights about the book's
// center (y down, z toward you). k: how strong the gloss is. dim: how much a
// cover darkens away from the lamp, which is what shows on a white cover,
// since light can't make white any whiter.
export const STUDIO_LAMP = { x: -1.5, y: -1.35, z: 3.2, k: 0.4, dim: 0.12 };
// How far the camera is from a book, in book heights (see book3d.ts).
const CAMERA = 3.2;

type V3 = [number, number, number];

// The lamp for a stack or fan, whose front cover (facing along the turned
// normal of m) starts at an angle: placed so that cover catches the light just
// as a flat one does. From a lamp left where it is, a held stack would never
// show any gloss.
export function lampFor(m: number[][]): V3 {
  const { x, y, z } = STUDIO_LAMP, size = Math.hypot(x, y, z);
  const h0 = norm([x / size, y / size, z / size + 1]);
  const h = m.map(r => r[0] * h0[0] + r[1] * h0[1] + r[2] * h0[2]);
  // The light that bounces off that way toward you: the view, mirrored.
  return [2 * h[2] * h[0] * size, 2 * h[2] * h[1] * size, (2 * h[2] * h[2] - 1) * size];
}

const norm = ([x, y, z]: V3): V3 => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };

// Lays the gloss over a flat cover filling a w by h canvas, as the shader
// would light it facing you.
export function laminateFlat(x: CanvasRenderingContext2D, w: number, h: number) {
  // Worked out on a small grid and scaled up: it's all soft.
  const gw = 48, gh = 72;
  const layer = (rgb: number, alpha: (light: number, gloss: number) => number) => {
    const c = document.createElement('canvas');
    c.width = gw; c.height = gh;
    const g = c.getContext('2d')!, d = g.createImageData(gw, gh);
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
      const px = ((i + 0.5) / gw - 0.5) * (w / h), py = (j + 0.5) / gh - 0.5;
      const L = norm([STUDIO_LAMP.x - px, STUDIO_LAMP.y - py, STUDIO_LAMP.z]), V = norm([-px, -py, CAMERA]);
      // The cover faces you, so its normal is (0, 0, 1).
      const half = norm([L[0] + V[0], L[1] + V[1], L[2] + V[2]])[2];
      const t = Math.min(1, Math.max(0, L[2] / 0.5));
      const graze = Math.pow(1 - V[2], GRAZE.size) * t * t * (3 - 2 * t);
      const k = (j * gw + i) * 4;
      d.data[k] = d.data[k + 1] = d.data[k + 2] = rgb;
      d.data[k + 3] = Math.round(255 * alpha(Math.pow(half, FALLOFF), Math.pow(half, HOT.size) * HOT.k + Math.pow(half, GLOW.size) * GLOW.k + graze * GRAZE.k));
    }
    g.putImageData(d, 0, 0);
    return c;
  };
  x.save();
  x.imageSmoothingQuality = 'high';
  x.globalCompositeOperation = 'source-atop';
  x.drawImage(layer(0, light => STUDIO_LAMP.dim * (1 - light)), 0, 0, w, h);
  x.globalCompositeOperation = 'lighter';
  x.drawImage(layer(255, (_light, gloss) => gloss * STUDIO_LAMP.k), 0, 0, w, h);
  x.restore();
}
