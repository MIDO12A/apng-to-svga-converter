export interface VideoMeta {
  /** Display width/height (logical VAP size when a vapc config exists). */
  width: number;
  height: number;
  fps?: number;
  frames?: number;
  durationSec: number;
  isVap: boolean;
}

type Rect = { x: number; y: number; w: number; h: number };

/** Extracts the embedded `vapc` JSON config from an MP4 buffer, if present. */
export function extractVapcConfig(buffer: ArrayBuffer): any | null {
  try {
    const arr = new Uint8Array(buffer);
    let offset = 0;
    while (offset < arr.length - 8) {
      const size =
        ((arr[offset] << 24) |
          (arr[offset + 1] << 16) |
          (arr[offset + 2] << 8) |
          arr[offset + 3]) >>>
        0;
      const type = String.fromCharCode(arr[offset + 4], arr[offset + 5], arr[offset + 6], arr[offset + 7]);
      if (type === 'vapc' && size > 8 && offset + size <= arr.length) {
        return JSON.parse(new TextDecoder().decode(arr.slice(offset + 8, offset + size)));
      }
      if (size === 0) break;
      offset += size;
      // 64-bit large size header: payload starts after the extra 8 bytes.
      if (size === 1) offset += 8;
    }
    return null;
  } catch {
    return null;
  }
}

export function normalizeFrameRect(frame: any): Rect | null {
  if (!frame) return null;
  if (Array.isArray(frame) && frame.length >= 4) {
    return { x: +frame[0] || 0, y: +frame[1] || 0, w: +frame[2] || 0, h: +frame[3] || 0 };
  }
  if (typeof frame === 'object') {
    return {
      x: +frame.x || 0,
      y: +frame.y || 0,
      w: +(frame.w ?? frame.width) || 0,
      h: +(frame.h ?? frame.height) || 0,
    };
  }
  return null;
}

interface VapLayout {
  outW: number;
  outH: number;
  rgbRect: Rect;
  alphaRect: Rect | null;
}

function vapLayoutFromConfig(config: any, videoW: number, videoH: number): VapLayout | null {
  const info = config?.info;
  if (!info) return null;
  const outW = +info.w || 0;
  const outH = +info.h || 0;
  if (!outW || !outH) return null;
  const rgbRect = normalizeFrameRect(info.rgbFrame) || { x: 0, y: 0, w: outW, h: outH };
  const alphaRect = normalizeFrameRect(info.aFrame) || normalizeFrameRect(info.alphaFrame);
  return { outW, outH, rgbRect, alphaRect };
}

function loadVideoMeta(video: HTMLVideoElement, timeoutMs = 15000): Promise<{ width: number; height: number; duration: number }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Video metadata load timeout')), timeoutMs);
    video.addEventListener('loadedmetadata', () => {
      clearTimeout(timer);
      resolve({ width: video.videoWidth, height: video.videoHeight, duration: video.duration });
    }, { once: true });
    video.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error('Failed to load video metadata'));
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
 * Parses a video file: reads its `vapc` config (when present) and its
 * container metadata via a throwaway <video> element.
 */
export async function parseVideoFile(file: Blob): Promise<{ meta: VideoMeta; vapConfig: any | null }> {
  const buffer = await file.arrayBuffer();
  const vapConfig = extractVapcConfig(buffer);

  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';
  video.src = url;
  try {
    const { width, height, duration } = await loadVideoMeta(video);
    if (!width || !height) throw new Error('Invalid video dimensions');

    const info = vapConfig?.info || {};
    const isVap = !!vapConfig;
    const meta: VideoMeta = {
      width: isVap && +info.w ? +info.w : width,
      height: isVap && +info.h ? +info.h : height,
      fps: +info.fps || undefined,
      frames: +info.f || +info.frames || undefined,
      durationSec: Number.isFinite(duration) && duration > 0 ? duration : (info.fps && info.f ? info.f / info.fps : 0),
      isVap,
    };
    if (meta.width > 16384 || meta.height > 16384) {
      throw new Error(`Video too large: ${meta.width}x${meta.height}`);
    }
    return { meta, vapConfig };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

/**
 * Draws one video frame (with VAP alpha merged when a vapc layout exists)
 * into a canvas of at most maxDim on the longest side.
 */
function drawVideoFrame(
  video: HTMLVideoElement,
  meta: VideoMeta,
  vapConfig: any | null,
  maxDim: number,
): HTMLCanvasElement {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const layout = vapConfig ? vapLayoutFromConfig(vapConfig, vw, vh) : null;

  const outLogicalW = layout ? layout.outW : meta.width;
  const outLogicalH = layout ? layout.outH : meta.height;
  const scale = Math.min(1, maxDim / Math.max(outLogicalW, outLogicalH));
  const cw = Math.max(1, Math.round(outLogicalW * scale));
  const ch = Math.max(1, Math.round(outLogicalH * scale));

  // Source snapshot at a bounded resolution (rects scale proportionally).
  const srcScale = Math.min(1, 1024 / Math.max(vw, vh));
  const srcW = Math.max(1, Math.round(vw * srcScale));
  const srcH = Math.max(1, Math.round(vh * srcScale));
  const src = document.createElement('canvas');
  src.width = srcW;
  src.height = srcH;
  const srcCtx = src.getContext('2d')!;
  srcCtx.drawImage(video, 0, 0, srcW, srcH);

  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d')!;

  if (!layout) {
    ctx.drawImage(src, 0, 0, cw, ch);
    return canvas;
  }

  const sx = (r: Rect) => ({
    x: (r.x / vw) * srcW,
    y: (r.y / vh) * srcH,
    w: (r.w / vw) * srcW,
    h: (r.h / vh) * srcH,
  });
  const rgb = sx(layout.rgbRect);
  ctx.drawImage(src, rgb.x, rgb.y, rgb.w, rgb.h, 0, 0, cw, ch);

  if (layout.alphaRect) {
    // Alpha lives in its own rect (possibly at a different scale) - sample
    // it scaled to the output size and take its luminance as alpha.
    const temp = document.createElement('canvas');
    temp.width = cw;
    temp.height = ch;
    const tempCtx = temp.getContext('2d', { willReadFrequently: true })!;
    const a = sx(layout.alphaRect);
    tempCtx.drawImage(src, a.x, a.y, a.w, a.h, 0, 0, cw, ch);

    const rgbData = ctx.getImageData(0, 0, cw, ch);
    const alphaData = tempCtx.getImageData(0, 0, cw, ch).data;
    for (let i = 0; i < rgbData.data.length; i += 4) {
      rgbData.data[i + 3] = Math.max(alphaData[i], alphaData[i + 1], alphaData[i + 2]);
    }
    ctx.putImageData(rgbData, 0, 0);
  }
  return canvas;
}

export interface VideoThumbnailResult {
  blob: Blob;
  meta: VideoMeta;
  vapConfig: any | null;
}

/**
 * Captures a representative frame (a quarter into the video, so fade-ins
 * don't produce blank thumbnails) as a PNG. For VAP files the alpha
 * channel is merged using the vapc rgbFrame/aFrame layout.
 */
export async function renderVideoThumbnail(file: Blob, maxDim = 512): Promise<VideoThumbnailResult> {
  const { meta, vapConfig } = await parseVideoFile(file);

  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;
  try {
    const { duration } = await loadVideoMeta(video);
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
    const canvas = drawVideoFrame(video, meta, vapConfig, maxDim);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Thumbnail encode failed'))), 'image/png');
    });
    return { blob, meta, vapConfig };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}
