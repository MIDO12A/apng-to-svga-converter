import { Player } from 'svgaplayerweb';
import protobuf from 'protobufjs';
import pako from 'pako';
import JSZip from 'jszip';
import { decodeSVGA } from './svgaService';

export interface SvgaMeta {
  width: number;
  height: number;
  fps: number;
  frames: number;
  durationSec: number;
}

function validateMeta(width: number, height: number, fps: number, frames: number): SvgaMeta {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('Invalid SVGA: bad dimensions');
  }
  if (width > 8192 || height > 8192) {
    throw new Error(`SVGA too large: ${width}x${height}`);
  }
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 20;
  const safeFrames = Number.isFinite(frames) && frames > 0 ? Math.round(frames) : 1;
  return { width, height, fps: safeFps, frames: safeFrames, durationSec: safeFrames / safeFps };
}

/** Loads an .svga buffer just long enough to read its metadata. */
export async function readSvgaMeta(buffer: ArrayBuffer): Promise<SvgaMeta> {
  const decoded: any = await decodeSVGA(buffer);
  const p = decoded?.params || {};
  return validateMeta(p.viewBoxWidth, p.viewBoxHeight, p.fps, p.frames);
}

function isMatteKey(imageKey: unknown): boolean {
  return typeof imageKey === 'string' && imageKey.includes('.matte');
}

/**
 * Picks the frame with the most visible content (sum of sprite alphas), so
 * thumbnails don't end up blank when a file fades in from empty frames.
 */
export function pickRepresentativeFrame(sprites: any[], meta: SvgaMeta, imageKeys: Set<string>): number {
  const frames = meta.frames;
  if (frames <= 1 || !sprites?.length) return 0;

  // Bound the scan for very long animations.
  const stride = frames > 1000 ? Math.ceil(frames / 1000) : 1;
  let best = 0;
  let bestScore = -1;
  for (let i = 0; i < frames; i += stride) {
    let score = 0;
    for (const sprite of sprites) {
      if (isMatteKey(sprite?.imageKey)) continue;
      const frame = sprite?.frames?.[i];
      const alpha = frame?.alpha ?? 0;
      if (!(alpha > 0.05)) continue;
      const hasImage = sprite.imageKey && imageKeys.has(sprite.imageKey);
      const hasShapes = Array.isArray(frame.shapes) && frame.shapes.length > 0;
      score += alpha * (hasImage ? 1 : hasShapes ? 0.6 : 0.2);
    }
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Correct protobuf types for sprites/shapes.
//
// src/utils/svgaService.ts defines ShapeEntity with shape=string and
// rect/ellipse/styles as raw bytes, which mangles vector shapes when the
// official player consumes them (layers then overlap/disappear). The types
// below follow the real SVGA proto (see svgaplayerweb src/proto.js) so
// shapes decode into {d} / {x,y,width,height,...} / {fill:{r,g,b,a}}.
// ---------------------------------------------------------------------------

let correctMovieEntity: any = null;

function initCorrectProtobuf(): any {
  if (correctMovieEntity) return correctMovieEntity;
  const F = (name: string, id: number, type: string, rule?: string) =>
    rule ? new protobuf.Field(name, id, type, rule as any) : new protobuf.Field(name, id, type);

  const RGBAColor = new protobuf.Type('RGBAColor')
    .add(F('r', 1, 'float')).add(F('g', 2, 'float')).add(F('b', 3, 'float')).add(F('a', 4, 'float'));
  const ShapeStyle = new protobuf.Type('ShapeStyle')
    .add(F('fill', 1, 'RGBAColor')).add(F('stroke', 2, 'RGBAColor'))
    .add(F('strokeWidth', 3, 'float')).add(F('lineCap', 4, 'int32')).add(F('lineJoin', 5, 'int32'))
    .add(F('miterLimit', 6, 'float')).add(F('lineDashI', 7, 'float'))
    .add(F('lineDashII', 8, 'float')).add(F('lineDashIII', 9, 'float'));
  const ShapeArgs = new protobuf.Type('ShapeArgs').add(F('d', 1, 'string'));
  const RectArgs = new protobuf.Type('RectArgs')
    .add(F('x', 1, 'float')).add(F('y', 2, 'float')).add(F('width', 3, 'float'))
    .add(F('height', 4, 'float')).add(F('cornerRadius', 5, 'float'));
  const EllipseArgs = new protobuf.Type('EllipseArgs')
    .add(F('x', 1, 'float')).add(F('y', 2, 'float')).add(F('radiusX', 3, 'float')).add(F('radiusY', 4, 'float'));
  const Transform = new protobuf.Type('Transform')
    .add(F('a', 1, 'float')).add(F('b', 2, 'float')).add(F('c', 3, 'float'))
    .add(F('d', 4, 'float')).add(F('tx', 5, 'float')).add(F('ty', 6, 'float'));
  const Layout = new protobuf.Type('Layout')
    .add(F('x', 1, 'float')).add(F('y', 2, 'float')).add(F('width', 3, 'float')).add(F('height', 4, 'float'));
  const ShapeEntity = new protobuf.Type('ShapeEntity')
    .add(F('type', 1, 'int32')).add(F('shape', 2, 'ShapeArgs')).add(F('rect', 3, 'RectArgs'))
    .add(F('ellipse', 4, 'EllipseArgs')).add(F('styles', 10, 'ShapeStyle')).add(F('transform', 11, 'Transform'));
  const FrameEntity = new protobuf.Type('FrameEntity')
    .add(F('alpha', 1, 'float')).add(F('layout', 2, 'Layout')).add(F('transform', 3, 'Transform'))
    .add(F('clipPath', 4, 'string')).add(new protobuf.Field('shapes', 5, 'ShapeEntity', 'repeated'));
  const SpriteEntity = new protobuf.Type('SpriteEntity')
    .add(F('imageKey', 1, 'string')).add(new protobuf.Field('frames', 2, 'FrameEntity', 'repeated'))
    .add(F('matteKey', 3, 'string'));
  const MovieParams = new protobuf.Type('MovieParams')
    .add(F('viewBoxWidth', 1, 'float')).add(F('viewBoxHeight', 2, 'float'))
    .add(F('fps', 3, 'int32')).add(F('frames', 4, 'int32'));
  correctMovieEntity = new protobuf.Type('MovieEntity')
    .add(F('version', 1, 'string')).add(F('params', 2, 'MovieParams'))
    .add(new protobuf.MapField('images', 3, 'string', 'bytes'))
    .add(new protobuf.Field('sprites', 4, 'SpriteEntity', 'repeated'));

  const root = new protobuf.Root();
  root.add(correctMovieEntity).add(SpriteEntity).add(FrameEntity).add(Layout).add(Transform)
    .add(MovieParams).add(ShapeEntity).add(ShapeArgs).add(RectArgs).add(EllipseArgs)
    .add(ShapeStyle).add(RGBAColor);
  return correctMovieEntity;
}

/** Decodes sprites with correct shape types; null for movie.spec (JSON) files. */
async function extractProtobufSprites(buffer: ArrayBuffer): Promise<any[] | null> {
  const entity = initCorrectProtobuf();
  const uint8 = new Uint8Array(buffer);
  const isZip = uint8[0] === 0x50 && uint8[1] === 0x4b;
  let protoBytes: Uint8Array;

  if (isZip) {
    const zip = await JSZip.loadAsync(buffer);
    const binary = zip.file('movie.binary');
    if (!binary) return null;
    const raw = await binary.async('uint8array');
    try { protoBytes = pako.inflate(raw); } catch { protoBytes = raw; }
  } else {
    try { protoBytes = pako.inflate(uint8); } catch { protoBytes = uint8; }
  }
  const decoded = entity.decode(protoBytes);
  return decoded.sprites || [];
}

function convertStyles(styles: any): any {
  if (!styles || typeof styles !== 'object') return styles;
  const out: any = { ...styles };
  for (const key of ['fill', 'stroke'] as const) {
    const c = out[key];
    if (c && typeof c === 'object' && !Array.isArray(c)) {
      out[key] = [c.r ?? 0, c.g ?? 0, c.b ?? 0, c.a ?? 1];
    }
  }
  // lineDash assembly + enum mapping, same as svgaplayerweb FrameEntity
  if (typeof out.lineJoin === 'number') {
    out.lineJoin = ['miter', 'round', 'bevel'][out.lineJoin] || 'miter';
  }
  if (typeof out.lineCap === 'number') {
    out.lineCap = ['butt', 'round', 'square'][out.lineCap] || 'butt';
  }
  const lineDash: number[] = Array.isArray(out.lineDash) ? [...out.lineDash] : [];
  if (out.lineDashI > 0) lineDash.push(out.lineDashI);
  if (out.lineDashII > 0) { lineDash.push(out.lineDashII); lineDash.push(0); }
  if (out.lineDashIII > 0) { if (lineDash.length < 2) lineDash.push(0); lineDash[2] = out.lineDashIII; }
  out.lineDash = lineDash;
  return out;
}

function convertShape(shape: any): any {
  let type = shape?.type;
  let pathArgs = shape?.args ?? shape?.pathArgs ?? undefined;
  if (type === 0 || type === 'shape') {
    type = 'shape';
    pathArgs = shape?.shape ?? pathArgs;
  } else if (type === 1 || type === 'rect') {
    type = 'rect';
    pathArgs = shape?.rect ?? pathArgs;
  } else if (type === 2 || type === 'ellipse') {
    type = 'ellipse';
    pathArgs = shape?.ellipse ?? pathArgs;
  } else if (type === 3 || type === 'keep') {
    type = 'keep';
  }
  return { type, pathArgs, transform: shape?.transform, styles: convertStyles(shape?.styles) };
}

/**
 * Converts raw decoded sprites into the shape svgaplayerweb's renderer
 * expects, following its FrameEntity conversion (defaults for
 * alpha/layout/transform, maskPath from clipPath, "keep" shapes reusing
 * the last non-keep shapes).
 */
export function convertSpritesForPlayer(spritesRaw: any[]): any[] {
  let lastShapes: any[] | undefined;
  return (spritesRaw || []).map((sprite: any) => ({
    imageKey: sprite?.imageKey || '',
    matteKey: sprite?.matteKey || '',
    frames: (sprite?.frames || []).map((frame: any) => {
      const layoutSrc = frame?.layout || {};
      const transformSrc = frame?.transform || {};
      let shapes: any[] = [];
      if (Array.isArray(frame?.shapes) && frame.shapes.length > 0) {
        const converted = frame.shapes.map(convertShape);
        if (converted[0]?.type === 'keep') {
          shapes = lastShapes || [];
        } else {
          shapes = converted;
          lastShapes = converted;
        }
      }
      return {
        alpha: parseFloat(frame?.alpha) || 0,
        layout: {
          x: parseFloat(layoutSrc.x) || 0,
          y: parseFloat(layoutSrc.y) || 0,
          width: parseFloat(layoutSrc.width) || 0,
          height: parseFloat(layoutSrc.height) || 0,
        },
        transform: {
          a: parseFloat(transformSrc.a) || 1,
          b: parseFloat(transformSrc.b) || 0,
          c: parseFloat(transformSrc.c) || 0,
          d: parseFloat(transformSrc.d) || 1,
          tx: parseFloat(transformSrc.tx) || 0,
          ty: parseFloat(transformSrc.ty) || 0,
        },
        maskPath: frame?.clipPath
          ? { _d: frame.clipPath, _transform: undefined, _styles: { fill: '#000000' } }
          : null,
        shapes,
      };
    }),
  }));
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)));
  }
  return btoa(binary);
}

export interface PreparedSvga {
  meta: SvgaMeta;
  /** Player-ready plain videoItem for svgaplayerweb Player.setVideoItem. */
  videoItem: any;
  /** Decoded sprite list (converted) - for frame picking / manual fallback. */
  sprites: any[];
  /** Raw image bytes by key - for the manual fallback renderer. */
  imageBytes: Record<string, Uint8Array>;
}

/**
 * Decodes an .svga buffer into everything the official player needs:
 * metadata, base64 images, and sprites with shapes converted the same way
 * svgaplayerweb's own FrameEntity converts them.
 */
export async function prepareSvgaForPlayer(buffer: ArrayBuffer): Promise<PreparedSvga> {
  const decoded: any = await decodeSVGA(buffer);
  const p = decoded?.params || {};
  const meta = validateMeta(p.viewBoxWidth, p.viewBoxHeight, p.fps, p.frames);

  let spritesRaw: any[] | null = null;
  try {
    spritesRaw = await extractProtobufSprites(buffer);
  } catch {
    spritesRaw = null;
  }
  if (!spritesRaw) spritesRaw = decoded.sprites || [];

  const sprites = convertSpritesForPlayer(spritesRaw);
  const imageBytes: Record<string, Uint8Array> = {};
  const imagesBase64: Record<string, string> = {};
  for (const [key, bytes] of Object.entries(decoded.images || {})) {
    const arr = bytes as Uint8Array;
    if (!arr || arr.length === 0) continue;
    imageBytes[key] = arr;
    imagesBase64[key] = uint8ToBase64(arr);
  }

  return {
    meta,
    sprites,
    imageBytes,
    videoItem: {
      version: decoded.version || '2.0',
      videoSize: { width: meta.width, height: meta.height },
      FPS: meta.fps,
      frames: meta.frames,
      images: imagesBase64,
      sprites,
      audios: [],
    },
  };
}

async function loadImageFromBytes(bytes: Uint8Array): Promise<HTMLImageElement> {
  const type = bytes[0] === 0xff && bytes[1] === 0xd8 ? 'image/jpeg' : 'image/png';
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function canvasHasVisiblePixel(canvas: HTMLCanvasElement): boolean {
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx || canvas.width === 0 || canvas.height === 0) return false;
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] > 0) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Thumbnail encode failed'))), 'image/png');
  });
}

function scaledSize(width: number, height: number, maxDim: number) {
  const scale = Math.min(1, maxDim / Math.max(width, height));
  return {
    cw: Math.max(1, Math.round(width * scale)),
    ch: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * Manual fallback renderer (image sprites only, layout semantics as in the
 * converter's frame extractor). Only used when the official player cannot
 * capture a frame - e.g. WebP bitmaps it doesn't support.
 */
async function renderManualThumbnail(prepared: PreparedSvga, frameIdx: number, maxDim: number): Promise<HTMLCanvasElement> {
  const { meta, sprites, imageBytes } = prepared;
  const images: Record<string, HTMLImageElement> = {};
  for (const [key, bytes] of Object.entries(imageBytes)) {
    try {
      images[key] = await loadImageFromBytes(bytes);
    } catch {
      /* broken image entry - skip it */
    }
  }

  const { cw, ch } = scaledSize(meta.width, meta.height, maxDim);
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(cw / meta.width, ch / meta.height);

  for (const sprite of sprites) {
    if (!sprite?.imageKey || isMatteKey(sprite.imageKey)) continue;
    const img = images[sprite.imageKey];
    if (!img) continue;
    const frame = sprite.frames?.[frameIdx];
    if (!frame || !(frame.alpha > 0.001)) continue;

    ctx.save();
    ctx.globalAlpha = Math.min(1, Math.max(0, frame.alpha));
    if (frame.transform) {
      const { a, b, c, d, tx, ty } = frame.transform;
      ctx.transform(a ?? 1, b ?? 0, c ?? 0, d ?? 1, tx ?? 0, ty ?? 0);
    }
    const layout = frame.layout || {};
    ctx.drawImage(
      img,
      layout.x || 0,
      layout.y || 0,
      layout.width || img.naturalWidth,
      layout.height || img.naturalHeight,
    );
    ctx.restore();
  }
  return canvas;
}

/**
 * Primary thumbnail capture via the official svgaplayerweb engine - the
 * same renderer the converter's "Official Player" mode uses, so shapes,
 * mattes and clip paths land exactly where the file intends. Returns a
 * downscaled canvas or null.
 */
async function renderViaOfficialPlayer(prepared: PreparedSvga, frameIdx: number, maxDim: number): Promise<HTMLCanvasElement | null> {
  const { meta, videoItem } = prepared;
  // The player's prepare() only tracks PNG/JPEG base64 images; with other
  // formats its "_prepared" flag never flips, so don't wait long for it.
  const allSupported = Object.values(videoItem.images as Record<string, string>)
    .every((v) => v.startsWith('iVBO') || v.startsWith('/9j/'));
  const waitBudgetMs = allSupported ? 3500 : 600;

  const container = document.createElement('div');
  container.style.cssText = `position:fixed;left:-10000px;top:0;width:${maxDim}px;height:${maxDim}px;pointer-events:none;`;
  document.body.appendChild(container);

  let player: any = null;
  try {
    player = new Player(container);
    player.loops = 0;
    player.clearsAfterStop = false;
    player.setVideoItem(videoItem);

    const start = Date.now();
    while (Date.now() - start < waitBudgetMs) {
      if (player._renderer?._prepared) break;
      const cache = player._renderer?._bitmapCache || {};
      const cached = Object.values(cache).filter((v: any) => v && typeof v === 'object' && 'complete' in v);
      if (cached.length > 0 && cached.every((v: any) => v.complete)) break;
      await new Promise((r) => setTimeout(r, 25));
    }

    player.stepToFrame(Math.min(frameIdx, meta.frames - 1), false);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    const playerCanvas = container.querySelector('canvas') as HTMLCanvasElement | null;
    if (!playerCanvas || playerCanvas.width === 0 || playerCanvas.height === 0) return null;

    const { cw, ch } = scaledSize(meta.width, meta.height, maxDim);
    const out = document.createElement('canvas');
    out.width = cw;
    out.height = ch;
    // The player's canvas may be larger than the video (container-sized
    // when the video fits inside it, content drawn at video coordinates
    // from the top-left) - crop the video-sized region before scaling.
    const srcW = Math.min(playerCanvas.width, meta.width);
    const srcH = Math.min(playerCanvas.height, meta.height);
    out.getContext('2d')!.drawImage(playerCanvas, 0, 0, srcW, srcH, 0, 0, cw, ch);
    return out;
  } catch {
    return null;
  } finally {
    try { player?.stopAnimation?.(true); } catch { /* ignore */ }
    container.remove();
  }
}

/**
 * Renders a representative frame of an .svga file into a small PNG thumbnail.
 * Primary path is the official svgaplayerweb engine (identical rendering to
 * the converter's official preview); the manual renderer is only a fallback.
 * Processes one file at a time - the caller must serialize calls to keep
 * memory bounded when handling hundreds of files.
 */
export async function renderSvgaThumbnail(
  buffer: ArrayBuffer,
  maxDim = 192,
): Promise<{ blob: Blob; meta: SvgaMeta }> {
  const prepared = await prepareSvgaForPlayer(buffer);
  const { meta } = prepared;
  const frameIdx = pickRepresentativeFrame(prepared.sprites, meta, new Set(Object.keys(prepared.imageBytes)));

  const viaPlayer = await renderViaOfficialPlayer(prepared, frameIdx, maxDim);
  if (viaPlayer && canvasHasVisiblePixel(viaPlayer)) {
    return { blob: await canvasToPngBlob(viaPlayer), meta };
  }

  const manual = await renderManualThumbnail(prepared, frameIdx, maxDim);
  return { blob: await canvasToPngBlob(manual), meta };
}
