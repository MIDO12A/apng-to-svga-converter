import { extractVapcConfig, normalizeFrameRect } from './videoGallery';

export interface NormRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AlphaVideoMeta {
  /** Logical output width/height (half-size for dual-alpha videos). */
  width: number;
  height: number;
  srcWidth: number;
  srcHeight: number;
  durationSec: number;
  isDualAlpha: boolean;
  layout: 'vertical' | 'horizontal' | null;
  /** RGB region as normalized fractions of the source frame. */
  rgbRect: NormRect;
  /** Alpha region as normalized fractions, null for plain videos. */
  alphaRect: NormRect | null;
}

function waitForMetadata(video: HTMLVideoElement, timeoutMs = 15000): Promise<void> {
  return new Promise((resolve, reject) => {
    if (video.readyState >= 1) {
      resolve();
      return;
    }
    const timer = setTimeout(() => reject(new Error('Video metadata load timeout')), timeoutMs);
    video.addEventListener('loadedmetadata', () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
    video.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error('Failed to load video'));
    }, { once: true });
  });
}

function seekVideo(video: HTMLVideoElement, time: number, timeoutMs = 10000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Video seek timeout')), timeoutMs);
    video.addEventListener('seeked', () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
    video.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error('Video seek failed'));
    }, { once: true });
    video.currentTime = time;
  });
}

function waitForFrame(video: HTMLVideoElement, timeoutMs = 10000): Promise<void> {
  return new Promise((resolve, reject) => {
    if (video.readyState >= 2) {
      resolve();
      return;
    }
    const timer = setTimeout(() => reject(new Error('Video frame load timeout')), timeoutMs);
    video.addEventListener('loadeddata', () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  });
}

/**
 * Captures one representative frame (25% into the video) as a canvas capped
 * at maxSrcDim on the longest side. The throwaway <video> is attached to
 * the DOM off-screen because some browsers only decode frames for
 * attached elements.
 */
async function captureVideoFrame(file: Blob, maxSrcDim = 1600): Promise<{ canvas: HTMLCanvasElement; duration: number; srcWidth: number; srcHeight: number }> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.crossOrigin = 'anonymous';

  const holder = document.createElement('div');
  holder.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;overflow:hidden;pointer-events:none;';
  document.body.appendChild(holder);
  holder.appendChild(video);

  try {
    video.src = url;
    await waitForMetadata(video);
    const duration = video.duration;
    const srcWidth = video.videoWidth;
    const srcHeight = video.videoHeight;
    if (!srcWidth || !srcHeight) throw new Error('Invalid video dimensions');
    if (srcWidth > 16384 || srcHeight > 16384) throw new Error(`Video too large: ${srcWidth}x${srcHeight}`);

    const t = Number.isFinite(duration) && duration > 0
      ? Math.min(Math.max(duration * 0.25, 0), Math.max(0, duration - 0.05))
      : 0;
    if (t > 0) {
      try {
        await seekVideo(video, t);
      } catch {
        await seekVideo(video, 0).catch(() => undefined);
      }
    }
    await waitForFrame(video);

    const scale = Math.min(1, maxSrcDim / Math.max(srcWidth, srcHeight));
    const cw = Math.max(1, Math.round(srcWidth * scale));
    const ch = Math.max(1, Math.round(srcHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    canvas.getContext('2d')!.drawImage(video, 0, 0, cw, ch);
    return { canvas, duration: Number.isFinite(duration) ? duration : 0, srcWidth, srcHeight };
  } finally {
    video.removeAttribute('src');
    video.load();
    holder.remove();
    URL.revokeObjectURL(url);
  }
}

/** Average per-pixel channel spread - near zero for grayscale (alpha) areas. */
function halfSaturation(data: Uint8ClampedArray, imgW: number, x0: number, y0: number, w: number, h: number): number {
  let sum = 0;
  let count = 0;
  const step = 4;
  for (let y = y0; y < y0 + h; y += step) {
    for (let x = x0; x < x0 + w; x += step) {
      const i = (y * imgW + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      sum += Math.max(r, g, b) - Math.min(r, g, b);
      count++;
    }
  }
  return count ? sum / count : 0;
}

/**
 * Auto-detects dual-alpha layout and which half carries RGB vs Alpha by
 * analyzing frame pixels: the alpha half is grayscale (low saturation),
 * the RGB half is colorful. Ambiguous frames fall back to the project
 * convention (vertical: RGB top / alpha bottom; horizontal: RGB left /
 * alpha right).
 */
export function analyzeDualAlphaFrame(
  canvas: HTMLCanvasElement,
  srcWidth: number,
  srcHeight: number,
  durationSec: number,
): AlphaVideoMeta {
  const W = canvas.width;
  const H = canvas.height;
  const full: NormRect = { x: 0, y: 0, w: 1, h: 1 };
  const base: AlphaVideoMeta = {
    width: srcWidth,
    height: srcHeight,
    srcWidth,
    srcHeight,
    durationSec,
    isDualAlpha: false,
    layout: null,
    rgbRect: full,
    alphaRect: null,
  };

  // Sample on a downscaled copy to keep analysis cheap on huge frames.
  const scale = Math.min(1, 360 / Math.max(W, H));
  const sw = Math.max(2, Math.round(W * scale));
  const sh = Math.max(2, Math.round(H * scale));
  const sample = document.createElement('canvas');
  sample.width = sw;
  sample.height = sh;
  const sctx = sample.getContext('2d', { willReadFrequently: true })!;
  sctx.drawImage(canvas, 0, 0, sw, sh);
  const data = sctx.getImageData(0, 0, sw, sh).data;

  const hh = Math.floor(sh / 2);
  const hw = Math.floor(sw / 2);
  const topSat = halfSaturation(data, sw, 0, 0, sw, hh);
  const bottomSat = halfSaturation(data, sw, 0, hh, sw, sh - hh);
  const leftSat = halfSaturation(data, sw, 0, 0, hw, sh);
  const rightSat = halfSaturation(data, sw, hw, 0, sw - hw, sh);

  // Strong evidence: one half is near-grayscale while the other is colorful.
  const strong = (a: number, b: number) => Math.min(a, b) <= 16 && Math.abs(a - b) >= 6;

  const ratio = W / H;
  let layout: 'vertical' | 'horizontal' | null = null;
  // alphaFirst = alpha is the top (vertical) or left (horizontal) half.
  let alphaFirst = false;

  if (ratio >= 1.8) {
    // Classic side-by-side dual alpha; ambiguous -> alpha on the right.
    layout = 'horizontal';
    alphaFirst = leftSat < rightSat - 3;
  } else if (ratio <= 1 / 1.8) {
    // Classic stacked dual alpha; ambiguous -> alpha at the bottom.
    layout = 'vertical';
    alphaFirst = topSat < bottomSat - 3;
  } else if (ratio >= 1.15 && strong(leftSat, rightSat)) {
    // Wider than tall but under 1.8 (e.g. 16:9 total, portrait halves):
    // accept only with clear grayscale evidence on one side.
    layout = 'horizontal';
    alphaFirst = leftSat < rightSat;
  } else if (ratio <= 1 / 1.15 && strong(topSat, bottomSat)) {
    layout = 'vertical';
    alphaFirst = topSat < bottomSat;
  } else if (ratio > 1 / 1.15 && ratio < 1.15) {
    // Near-square frame: either orientation is possible - take the
    // orientation whose halves differ most in saturation.
    const vStrong = strong(topSat, bottomSat);
    const hStrong = strong(leftSat, rightSat);
    if (vStrong || hStrong) {
      if (vStrong && (!hStrong || Math.abs(topSat - bottomSat) >= Math.abs(leftSat - rightSat))) {
        layout = 'vertical';
        alphaFirst = topSat < bottomSat;
      } else {
        layout = 'horizontal';
        alphaFirst = leftSat < rightSat;
      }
    }
  }

  if (!layout) return base;

  if (layout === 'vertical') {
    return {
      ...base,
      width: srcWidth,
      height: Math.round(srcHeight / 2),
      isDualAlpha: true,
      layout: 'vertical',
      rgbRect: alphaFirst ? { x: 0, y: 0.5, w: 1, h: 0.5 } : { x: 0, y: 0, w: 1, h: 0.5 },
      alphaRect: alphaFirst ? { x: 0, y: 0, w: 1, h: 0.5 } : { x: 0, y: 0.5, w: 1, h: 0.5 },
    };
  }

  return {
    ...base,
    width: Math.round(srcWidth / 2),
    height: srcHeight,
    isDualAlpha: true,
    layout: 'horizontal',
    rgbRect: alphaFirst ? { x: 0.5, y: 0, w: 0.5, h: 1 } : { x: 0, y: 0, w: 0.5, h: 1 },
    alphaRect: alphaFirst ? { x: 0, y: 0, w: 0.5, h: 1 } : { x: 0.5, y: 0, w: 0.5, h: 1 },
  };
}

/**
 * Merges a captured source frame into an RGBA canvas using the detected
 * rects, scaled to at most maxDim on the longest side.
 */
export function buildMergedAlphaCanvas(source: HTMLCanvasElement, meta: AlphaVideoMeta, maxDim: number): HTMLCanvasElement {
  const scale = Math.min(1, maxDim / Math.max(meta.width, meta.height));
  const cw = Math.max(1, Math.round(meta.width * scale));
  const ch = Math.max(1, Math.round(meta.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

  if (!meta.isDualAlpha || !meta.alphaRect) {
    ctx.drawImage(source, 0, 0, cw, ch);
    return canvas;
  }

  const sw = source.width;
  const sh = source.height;
  const rgb = meta.rgbRect;
  ctx.drawImage(
    source,
    rgb.x * sw, rgb.y * sh, rgb.w * sw, rgb.h * sh,
    0, 0, cw, ch,
  );

  const temp = document.createElement('canvas');
  temp.width = cw;
  temp.height = ch;
  const tempCtx = temp.getContext('2d', { willReadFrequently: true })!;
  const a = meta.alphaRect;
  tempCtx.drawImage(
    source,
    a.x * sw, a.y * sh, a.w * sw, a.h * sh,
    0, 0, cw, ch,
  );

  const out = ctx.getImageData(0, 0, cw, ch);
  const alphaData = tempCtx.getImageData(0, 0, cw, ch).data;
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i + 3] = Math.max(alphaData[i], alphaData[i + 1], alphaData[i + 2]);
  }
  ctx.putImageData(out, 0, 0);
  return canvas;
}

export interface AlphaThumbnailResult {
  blob: Blob;
  meta: AlphaVideoMeta;
}

/**
 * Builds meta from a VAP `vapc` config's rgbFrame/aFrame rects (anywhere in
 * the frame: alpha left/right/top/bottom, any size). Returns null when the
 * config carries no usable rects.
 */
function metaFromVapConfig(vapConfig: any, srcWidth: number, srcHeight: number, durationSec: number): AlphaVideoMeta | null {
  const info = vapConfig?.info;
  if (!info) return null;
  const alphaRaw = normalizeFrameRect(info.aFrame) || normalizeFrameRect(info.alphaFrame);
  if (!alphaRaw || !alphaRaw.w || !alphaRaw.h) return null;
  // Some configs only embed the alpha rect - assume RGB is the logical
  // frame at the origin in that case.
  const rgbRaw = normalizeFrameRect(info.rgbFrame)
    || { x: 0, y: 0, w: +info.w || srcWidth, h: +info.h || srcHeight };

  const toNorm = (r: { x: number; y: number; w: number; h: number }): NormRect => ({
    x: r.x / srcWidth,
    y: r.y / srcHeight,
    w: r.w / srcWidth,
    h: r.h / srcHeight,
  });
  const rgbRect = toNorm(rgbRaw);
  const alphaRect = toNorm(alphaRaw);
  const dx = Math.abs((alphaRect.x + alphaRect.w / 2) - (rgbRect.x + rgbRect.w / 2));
  const dy = Math.abs((alphaRect.y + alphaRect.h / 2) - (rgbRect.y + rgbRect.h / 2));

  return {
    width: +info.w || rgbRaw.w,
    height: +info.h || rgbRaw.h,
    srcWidth,
    srcHeight,
    durationSec,
    isDualAlpha: true,
    layout: dy >= dx ? 'vertical' : 'horizontal',
    rgbRect,
    alphaRect,
  };
}

/**
 * Captures one frame, auto-detects dual-alpha channels/direction, and
 * renders the merged RGBA thumbnail. Plain videos yield a normal frame.
 *
 * Detection order:
 * 1. VAP `vapc` config rects (rgbFrame/aFrame) when embedded - covers
 *    alpha on any side at any size/offset.
 * 2. Pixel analysis of stacked halves (dual-alpha MP4) - the grayscale
 *    half is alpha, the colorful half is RGB.
 */
export async function renderAlphaVideoThumbnail(file: Blob, maxDim = 512): Promise<AlphaThumbnailResult> {
  let vapConfig: any = null;
  try {
    vapConfig = extractVapcConfig(await file.arrayBuffer());
  } catch {
    vapConfig = null;
  }

  const { canvas, duration, srcWidth, srcHeight } = await captureVideoFrame(file);
  const meta = metaFromVapConfig(vapConfig, srcWidth, srcHeight, duration)
    || analyzeDualAlphaFrame(canvas, srcWidth, srcHeight, duration);
  const merged = buildMergedAlphaCanvas(canvas, meta, maxDim);
  const blob = await new Promise<Blob>((resolve, reject) => {
    merged.toBlob((b) => (b ? resolve(b) : reject(new Error('Thumbnail encode failed'))), 'image/png');
  });
  return { blob, meta };
}

/**
 * Removes the background from a frame by flood-filling from the borders:
 * pixels connected to the edges whose colors gradually match their
 * background neighbours become transparent, leaving only the subject
 * (like a background-removal cutout). Used for plain videos that carry
 * no real alpha channel. Edge subject pixels get a slight feather.
 */
export function removeBackgroundFromCanvas(source: HTMLCanvasElement, maxDim = 1280): HTMLCanvasElement {
  const scale = Math.min(1, maxDim / Math.max(source.width, source.height));
  const cw = Math.max(1, Math.round(source.width * scale));
  const ch = Math.max(1, Math.round(source.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, cw, ch);

  const imageData = ctx.getImageData(0, 0, cw, ch);
  const data = imageData.data;
  const total = cw * ch;
  const isBg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let qHead = 0;
  let qTail = 0;

  const seed = (idx: number) => {
    if (!isBg[idx]) {
      isBg[idx] = 1;
      queue[qTail++] = idx;
    }
  };
  // Seed the whole border - the background is assumed to touch the edges.
  for (let x = 0; x < cw; x++) {
    seed(x);
    seed((ch - 1) * cw + x);
  }
  for (let y = 0; y < ch; y++) {
    seed(y * cw);
    seed(y * cw + (cw - 1));
  }

  const TOLERANCE = 30;
  const colorDist2 = (a: number, b: number) => {
    const dr = data[a * 4] - data[b * 4];
    const dg = data[a * 4 + 1] - data[b * 4 + 1];
    const db = data[a * 4 + 2] - data[b * 4 + 2];
    return dr * dr + dg * dg + db * db;
  };

  while (qHead < qTail) {
    const idx = queue[qHead++];
    const x = idx % cw;
    const y = (idx / cw) | 0;
    const tryGrow = (nidx: number) => {
      if (!isBg[nidx] && colorDist2(idx, nidx) <= TOLERANCE * TOLERANCE) {
        isBg[nidx] = 1;
        queue[qTail++] = nidx;
      }
    };
    if (x > 0) tryGrow(idx - 1);
    if (x < cw - 1) tryGrow(idx + 1);
    if (y > 0) tryGrow(idx - cw);
    if (y < ch - 1) tryGrow(idx + cw);
  }

  for (let idx = 0; idx < total; idx++) {
    const aIdx = idx * 4 + 3;
    if (isBg[idx]) {
      data[aIdx] = 0;
    } else {
      const x = idx % cw;
      const y = (idx / cw) | 0;
      const touchesBg =
        (x > 0 && isBg[idx - 1]) ||
        (x < cw - 1 && isBg[idx + 1]) ||
        (y > 0 && isBg[idx - cw]) ||
        (y < ch - 1 && isBg[idx + cw]);
      if (touchesBg) data[aIdx] = 200; // slight feather on the cut edge
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

/**
 * Removes the background with the @imgly/background-removal ML model
 * (ISNet quint8 small - empirically more coherent silhouettes than the
 * fp16 medium on animated subjects, and half the size; fully offline
 * from /models/). Returns a canvas with a
 * transparent background. Throws when the model/runtime cannot load -
 * callers fall back to removeBackgroundFromCanvas.
 */
export async function removeBackgroundML(source: HTMLCanvasElement): Promise<HTMLCanvasElement> {
  const inputBlob = await new Promise<Blob>((resolve, reject) => {
    source.toBlob((b) => (b ? resolve(b) : reject(new Error('Frame encode failed'))), 'image/png');
  });
  const { removeBackground } = await import('@imgly/background-removal');
  const outBlob = await removeBackground(inputBlob, {
    publicPath: '/models/',
    model: 'isnet_quint8',
  } as any);
  const bitmap = await createImageBitmap(outBlob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  bitmap.close?.();
  return canvas;
}

/**
 * Cleans up an estimated alpha mask (ML / flood-fill output):
 * snaps near-opaque/near-transparent values, fills fully enclosed holes
 * inside the subject, drops tiny isolated specks, and lightly feathers
 * the cut edge. Real alpha channels (dual-alpha/VAP) must NOT go through
 * this - their enclosed transparent holes are intentional artwork.
 */
export function cleanCutoutAlpha(source: HTMLCanvasElement): HTMLCanvasElement {
  const w = source.width;
  const h = source.height;
  const total = w * h;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0);
  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;
  const alphaAt = (idx: number) => data[idx * 4 + 3];

  // 1) Snap alpha extremes (kills compression haze around the subject).
  for (let idx = 0; idx < total; idx++) {
    const aIdx = idx * 4 + 3;
    if (data[aIdx] >= 242) data[aIdx] = 255;
    else if (data[aIdx] <= 18) data[aIdx] = 0;
  }

  const stack: number[] = [];
  const tryPush = (idx: number, seen: Uint8Array) => {
    if (!seen[idx]) {
      seen[idx] = 1;
      stack.push(idx);
    }
  };

  // 2) Fill enclosed holes: transparent pixels unreachable from the
  //    border (alpha < 128) become opaque subject interior.
  const reached = new Uint8Array(total);
  stack.length = 0;
  for (let x = 0; x < w; x++) {
    tryPush(x, reached);
    tryPush((h - 1) * w + x, reached);
  }
  for (let y = 0; y < h; y++) {
    tryPush(y * w, reached);
    tryPush(y * w + (w - 1), reached);
  }
  while (stack.length) {
    const idx = stack.pop()!;
    if (alphaAt(idx) >= 128) continue;
    const x = idx % w;
    const y = (idx / w) | 0;
    if (x > 0 && alphaAt(idx - 1) < 128) tryPush(idx - 1, reached);
    if (x < w - 1 && alphaAt(idx + 1) < 128) tryPush(idx + 1, reached);
    if (y > 0 && alphaAt(idx - w) < 128) tryPush(idx - w, reached);
    if (y < h - 1 && alphaAt(idx + w) < 128) tryPush(idx + w, reached);
  }
  for (let idx = 0; idx < total; idx++) {
    if (!reached[idx] && alphaAt(idx) < 128) data[idx * 4 + 3] = 255;
  }

  // 3) Remove tiny isolated specks (keep the largest component always).
  const visited = new Uint8Array(total);
  const minArea = Math.max(300, Math.floor(total * 0.004));
  let largestArea = 0;
  const components: number[][] = [];
  for (let start = 0; start < total; start++) {
    if (visited[start] || alphaAt(start) < 128) continue;
    const comp: number[] = [];
    stack.length = 0;
    tryPush(start, visited);
    while (stack.length) {
      const idx = stack.pop()!;
      comp.push(idx);
      const x = idx % w;
      const y = (idx / w) | 0;
      if (x > 0 && alphaAt(idx - 1) >= 128) tryPush(idx - 1, visited);
      if (x < w - 1 && alphaAt(idx + 1) >= 128) tryPush(idx + 1, visited);
      if (y > 0 && alphaAt(idx - w) >= 128) tryPush(idx - w, visited);
      if (y < h - 1 && alphaAt(idx + w) >= 128) tryPush(idx + w, visited);
    }
    if (comp.length > largestArea) largestArea = comp.length;
    components.push(comp);
  }
  for (const comp of components) {
    if (comp.length < minArea && comp.length < largestArea) {
      for (const idx of comp) data[idx * 4 + 3] = 0;
    }
  }

  // 4) Light feather on subject pixels touching transparency.
  for (let idx = 0; idx < total; idx++) {
    const aIdx = idx * 4 + 3;
    if (data[aIdx] < 255) continue;
    const x = idx % w;
    const y = (idx / w) | 0;
    if (
      (x > 0 && alphaAt(idx - 1) < 128) ||
      (x < w - 1 && alphaAt(idx + 1) < 128) ||
      (y > 0 && alphaAt(idx - w) < 128) ||
      (y < h - 1 && alphaAt(idx + w) < 128)
    ) {
      data[aIdx] = 200;
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

/**
 * Crops to the subject's bounding box and centers it in a square canvas
 * with 5% padding on the longest side (1:1 output).
 */
export function cropToSquareWithPadding(source: HTMLCanvasElement): HTMLCanvasElement {
  const { width, height } = source;
  const data = source.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, width, height).data;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 10) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return source;

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const maxSide = Math.max(cropW, cropH);
  const padding = Math.round(maxSide * 0.05);
  const squareSize = maxSide + padding * 2;

  const out = document.createElement('canvas');
  out.width = squareSize;
  out.height = squareSize;
  const ctx = out.getContext('2d')!;
  ctx.drawImage(
    source,
    minX, minY, cropW, cropH,
    Math.round((squareSize - cropW) / 2),
    Math.round((squareSize - cropH) / 2),
    cropW, cropH,
  );
  return out;
}

/** Human-readable channel/direction description for the detected layout. */
export function describeLayout(meta: AlphaVideoMeta): string {
  if (!meta.isDualAlpha || !meta.alphaRect) return 'Plain video';
  const rgb = meta.rgbRect;
  const alpha = meta.alphaRect;
  if (meta.layout === 'vertical') {
    return rgb.y < alpha.y ? 'Vertical · RGB top / Alpha bottom' : 'Vertical · RGB bottom / Alpha top';
  }
  return rgb.x < alpha.x ? 'Horizontal · RGB left / Alpha right' : 'Horizontal · RGB right / Alpha left';
}
