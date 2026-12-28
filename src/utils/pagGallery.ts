import { PAGInit } from 'libpag';

// Shared PAG module instance - initialized once for the whole gallery so we
// don't pay WASM startup cost per file.
let pagPromise: Promise<any> | null = null;

export function getPAGModule(): Promise<any> {
  if (!pagPromise) {
    pagPromise = PAGInit({
      locateFile: (file: string) => `/${file}`,
    });
  }
  return pagPromise;
}

export interface PagMeta {
  width: number;
  height: number;
  durationSec: number;
}

function validateMeta(width: number, height: number, durationSec: number): void {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('Invalid PAG: bad dimensions');
  }
  if (width > 8192 || height > 8192) {
    throw new Error(`PAG too large: ${width}x${height}`);
  }
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    throw new Error('Invalid PAG: bad duration');
  }
}

/**
 * Loads a .pag buffer just long enough to read its metadata, then destroys it.
 */
export async function readPagMeta(buffer: ArrayBuffer): Promise<PagMeta> {
  const PAG = await getPAGModule();
  const pagFile = await PAG.PAGFile.load(buffer);
  try {
    const width = pagFile.width();
    const height = pagFile.height();
    const durationSec = pagFile.duration() / 1000000;
    validateMeta(width, height, durationSec);
    return { width, height, durationSec };
  } finally {
    try { pagFile.destroy?.(); } catch { /* ignore */ }
  }
}

/**
 * Renders the first frame of a .pag file into a small PNG thumbnail.
 * Processes one file at a time - the caller must serialize calls to keep
 * memory bounded when handling hundreds of files.
 */
export async function renderPagThumbnail(
  buffer: ArrayBuffer,
  maxDim = 192
): Promise<{ blob: Blob; meta: PagMeta }> {
  const PAG = await getPAGModule();
  const pagFile = await PAG.PAGFile.load(buffer);
  let view: any = null;
  let canvas: HTMLCanvasElement | null = null;
  try {
    const width = pagFile.width();
    const height = pagFile.height();
    const durationSec = pagFile.duration() / 1000000;
    validateMeta(width, height, durationSec);
    const meta: PagMeta = { width, height, durationSec };

    // Small canvas - PAGView's default LetterBox scaleMode fits the
    // composition into it preserving aspect ratio.
    const scale = Math.min(1, maxDim / Math.max(width, height));
    const cw = Math.max(2, Math.round((width * scale) / 2) * 2);
    const ch = Math.max(2, Math.round((height * scale) / 2) * 2);

    canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;

    view = await PAG.PAGView.init(pagFile, canvas, {
      useScale: false,
      firstFrame: true,
    });

    const snapshot = await view.makeSnapshot();
    const out = document.createElement('canvas');
    out.width = snapshot.width;
    out.height = snapshot.height;
    const outCtx = out.getContext('2d')!;
    outCtx.drawImage(snapshot, 0, 0);
    snapshot.close?.();

    const blob = await new Promise<Blob>((resolve, reject) => {
      out.toBlob((b) => (b ? resolve(b) : reject(new Error('Thumbnail encode failed'))), 'image/png');
    });

    return { blob, meta };
  } finally {
    // PAG internal destroy chain logs "clearVisibilityListener of the
    // VideoReader that is destroyed" via console.error - harmless spam,
    // suppress it while destroying.
    const origError = console.error;
    console.error = (...args: any[]) => {
      const msg = args.join(' ');
      if (msg.includes('VideoReader that is destroyed') || msg.includes('clearVisibilityListener')) return;
      origError.apply(console, args);
    };
    try {
      view?.destroy();
    } catch { /* ignore */ }
    try {
      pagFile.destroy?.();
    } catch { /* ignore */ }
    console.error = origError;
    // Force-release the WebGL context - browsers cap active contexts and
    // PAGView.destroy() alone doesn't drop it fast enough for batch jobs.
    releaseCanvasGL(canvas);
  }
}

/**
 * Forces the browser to release a canvas's WebGL context. PAGView.destroy()
 * doesn't always drop the GL context immediately, and browsers cap active
 * WebGL contexts (~16) - without this, processing many files kills the
 * oldest contexts and thumbnails start failing.
 */
export function releaseCanvasGL(canvas: HTMLCanvasElement | null | undefined) {
  if (!canvas) return;
  try {
    const gl = (canvas.getContext('webgl') || canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch { /* ignore */ }
}
