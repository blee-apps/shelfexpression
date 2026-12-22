// Feature slide videos for Share Studio: the book twirls (see book3d.ts),
// encoded on the device as an H.264 MP4 with WebCodecs and Mediabunny.
// Nothing is uploaded. Loaded only when a video is made.
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, canEncodeVideo } from 'mediabunny';
import { renderFeatureBase, SIZES, type ShareBook, type ShareOptions } from './render';
import { drawBook3D, TWIRL, bookArea } from './book3d';
import { loadFaceWear } from '../wear';
import { blurbFontReady } from '../blurb';
import { backTextOf } from '../books';

const FPS = 30;

// Draws frame t (seconds) of a feature video onto ctx, from the slide drawn
// once without its book.
export function videoFrame(ctx: CanvasRenderingContext2D, base: HTMLCanvasElement, spot: { x: number; y: number; w: number; h: number; shadow: number }, book: ShareBook, t: number, o: ShareOptions) {
  // Only the area the book can cover changes from frame to frame.
  const a = bookArea(spot, base.width, base.height);
  ctx.drawImage(base, a.x, a.y, a.w, a.h, a.x, a.y, a.w, a.h);
  if (book.img) drawBook3D(ctx, book.img, spot.x, spot.y, spot.w, spot.h, (book.pose?.turn ?? 0) + TWIRL.angle(t), { tilt: book.pose?.tilt ?? 0, pages: book.pages, title: book.title, author: book.author, synopsis: backTextOf(book), shadow: spot.shadow, wear: o.wear });
}

export async function canMakeVideo(o: ShareOptions, codec: 'avc' | 'vp9' = 'avc') {
  const { w, h } = SIZES[o.size];
  try { return typeof VideoEncoder !== 'undefined' && await canEncodeVideo(codec, { width: w, height: h }); }
  catch { return false; }
}

export async function makeFeatureVideo(book: ShareBook, o: ShareOptions, tint: [number, number, number] | null, onProgress: (f: number) => void, codec: 'avc' | 'vp9' = 'avc', signal?: AbortSignal): Promise<Blob> {
  const { w, h } = SIZES[o.size];
  const base = document.createElement('canvas');
  const spot = renderFeatureBase(base, book, o, tint);
  if (!spot || !book.img) throw new Error('No cover to turn.');
  // The blurb's type face and the spine and back wear must be ready before the first frame.
  await blurbFontReady();
  if (o.wear !== 'new' && book.img.naturalWidth) await loadFaceWear(book.title, book.author, book.img.naturalWidth / book.img.naturalHeight, o.wear);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  // About 10 Mbps: a still cover with fine type needs it, or the back
  // ghosts the cover as it turns.
  // Safari's H.264 encoder has been seen to stall silently at 1080p in the
  // default 'quality' mode, so Safari uses 'realtime'. Elsewhere 'quality'
  // keeps the turning frames clean.
  const safari = /^((?!chrome|chromium|crios|android).)*safari/i.test(navigator.userAgent);
  const source = new CanvasSource(canvas, { codec, bitrate: 10_000_000, latencyMode: safari ? 'realtime' : 'quality', keyFrameInterval: 2 });
  output.addVideoTrack(source, { frameRate: FPS });
  await output.start();
  ctx.drawImage(base, 0, 0);
  const n = Math.round(TWIRL.seconds * FPS);
  for (let i = 0; i < n; i++) {
    // Stopped from the button: drop what's made so far.
    if (signal?.aborted) {
      await output.cancel().catch(() => {});
      base.width = base.height = 0; canvas.width = canvas.height = 0;
      throw new DOMException('Cancelled', 'AbortError');
    }
    videoFrame(ctx, base, spot, book, i / FPS, o);
    await source.add(i / FPS, 1 / FPS);
    if (i % 10 === 0) { onProgress(i / n); await new Promise(r => setTimeout(r, 0)); }
  }
  await output.finalize();
  base.width = base.height = 0; canvas.width = canvas.height = 0;
  onProgress(1);
  return new Blob([output.target.buffer!], { type: 'video/mp4' });
}

export const VIDEO_SECONDS = TWIRL.seconds;
