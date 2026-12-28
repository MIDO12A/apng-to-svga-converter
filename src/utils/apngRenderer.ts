import parseAPNG, { APNG } from 'apng-js';
import JSZip from 'jszip';
import { ExtractedFrame, ResampledSVGAMovie, SVGAMovieEntity } from '../types';
import { encodeSVGAZip } from './svgaService';

/**
 * Checks if the buffer is a PNG file.
 */
export function isPNGFile(buffer: ArrayBuffer): boolean {
  const arr = new Uint8Array(buffer).subarray(0, 8);
  // PNG signature: 137 80 78 71 13 10 26 10 (or hex: 89 50 4E 47 0D 0A 1A 0A)
  return (
    arr[0] === 0x89 &&
    arr[1] === 0x50 &&
    arr[2] === 0x4e &&
    arr[3] === 0x47 &&
    arr[4] === 0x0d &&
    arr[5] === 0x0a &&
    arr[6] === 0x1a &&
    arr[7] === 0x0a
  );
}

/**
 * Checks if the buffer contains APNG animation control chunks.
 */
export function isAPNGFile(buffer: ArrayBuffer): boolean {
  if (!isPNGFile(buffer)) return false;
  
  // Search for acTL chunk signature in the first few kilobytes
  const arr = new Uint8Array(buffer);
  for (let i = 0; i < Math.min(arr.length - 4, 4096); i++) {
    // "acTL" ASCII: 97, 99, 84, 76
    if (
      arr[i] === 97 &&
      arr[i + 1] === 99 &&
      arr[i + 2] === 84 &&
      arr[i + 3] === 76
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Renders parsed APNG frames onto a full-sized Canvas following standard disposal and blend rules.
 */
export async function renderAPNGToFrames(
  buffer: ArrayBuffer
): Promise<{ apng: APNG; frames: ExtractedFrame[] }> {
  const result = parseAPNG(buffer);
  if (result instanceof Error) {
    throw result;
  }

  const apng = result;
  
  // Populate imageElements for all frames
  await Promise.all(apng.frames.map((frame) => frame.createImage()));

  const width = apng.width;
  const height = apng.height;

  // Active rendering canvas
  const playCanvas = document.createElement('canvas');
  playCanvas.width = width;
  playCanvas.height = height;
  const playCtx = playCanvas.getContext('2d', { willReadFrequently: true })!;

  // Backup canvas for RESTORE_TO_PREVIOUS operation (disposeOp === 2)
  const prevCanvas = document.createElement('canvas');
  prevCanvas.width = width;
  prevCanvas.height = height;
  const prevCtx = prevCanvas.getContext('2d', { willReadFrequently: true })!;

  const extractedFrames: ExtractedFrame[] = [];

  for (let i = 0; i < apng.frames.length; i++) {
    const frame = apng.frames[i];

    // 1. If disposeOp === 2 (RESTORE_TO_PREVIOUS), save canvas state BEFORE drawing this frame
    if (frame.disposeOp === 2) {
      prevCtx.clearRect(0, 0, width, height);
      prevCtx.drawImage(playCanvas, 0, 0);
    }

    // 2. Clear target region if blendOp === 0 (Source replacement)
    // BlendOp 0 = Source (overwrite), BlendOp 1 = Over (blend onto previous state)
    if (frame.blendOp === 0) {
      playCtx.clearRect(frame.left, frame.top, frame.width, frame.height);
    }

    // 3. Render frame's sub-image onto playCanvas
    if (frame.imageElement) {
      playCtx.drawImage(
        frame.imageElement,
        0, 0, frame.imageElement.naturalWidth, frame.imageElement.naturalHeight, // Source full image sizes safely
        frame.left, frame.top, frame.width, frame.height
      );
    }

    // 4. Extract as PNG Blob
    const frameBlob = await new Promise<Blob>((resolve) => {
      playCanvas.toBlob((blob) => {
        resolve(blob || new Blob());
      }, 'image/png');
    });

    const frameUrl = URL.createObjectURL(frameBlob);

    extractedFrames.push({
      index: i,
      width: frame.width,
      height: frame.height,
      left: frame.left,
      top: frame.top,
      delay: frame.delay,
      disposeOp: frame.disposeOp,
      blendOp: frame.blendOp,
      blob: frameBlob,
      url: frameUrl,
    });

    // 5. Apply dispose operation AFTER capture
    // disposeOp 0 = None (leave frame as is)
    // disposeOp 1 = Background (clear frame sub-rectangle)
    // disposeOp 2 = Previous (restore frame sub-rectangle from previous buffer state)
    if (frame.disposeOp === 1) {
      playCtx.clearRect(frame.left, frame.top, frame.width, frame.height);
    } else if (frame.disposeOp === 2) {
      playCtx.clearRect(frame.left, frame.top, frame.width, frame.height);
      playCtx.drawImage(
        prevCanvas,
        frame.left, frame.top, frame.width, frame.height, // Source sub-rect
        frame.left, frame.top, frame.width, frame.height  // Destination rect
      );
    }
  }

  return { apng, frames: extractedFrames };
}

/**
 * Packs multiple extracted PNG frames into a single SVGA file format using Protobuf (SVGA 2.x).
 */
export async function compileSVGA(
  width: number,
  height: number,
  extractedFrames: ExtractedFrame[],
  fps: number,
  overrideNumFrames?: number
): Promise<ResampledSVGAMovie> {
  let frameInterval = 1000 / fps; // how many milliseconds one SVGA frame spans

  // Calculate timelines of APNG frames
  let elapsed = 0;
  const intervals: { start: number; end: number; index: number; blob: Blob }[] = [];
  
  for (let i = 0; i < extractedFrames.length; i++) {
    const f = extractedFrames[i];
    intervals.push({
      start: elapsed,
      end: elapsed + f.delay,
      index: i,
      blob: f.blob,
    });
    elapsed += f.delay;
  }

  const totalDuration = elapsed;

  // عدد فريمات SVGA — عند override نستخدم العدد المطلوب بالضبط
  const numSVGAFrames: number = (() => {
    if (overrideNumFrames && overrideNumFrames > 0) {
      // استخدم العدد المطلوب بالضبط (لا إعادة حساب)
      fps = Math.max(1, Math.round(overrideNumFrames / (totalDuration / 1000)));
      frameInterval = totalDuration / overrideNumFrames;
      return overrideNumFrames;
    }
    fps = Math.max(1, Math.round(1000 / frameInterval));
    return Math.max(1, Math.ceil(totalDuration / frameInterval));
  })();

  const images: Record<string, Uint8Array> = {};
  const sprites: any[] = [];

  const makeFrame = (alpha: number) => ({
    alpha,
    transform: { a: 1.0, b: 0.0, c: 0.0, d: 1.0, tx: 0.0, ty: 0.0 },
    layout: { x: 0.0, y: 0.0, width: Number(width), height: Number(height) },
    shapes: [],
    clipPath: "",
  });

  // --- مسار واحد للجميع: نحسب activePerFrame ونستخدم original frames مباشرة ---
  // هذا يمنع المزج (blending) ويضمن اختيار فريمات متباعدة بانتظام مثل After Effects
  const activePerFrame: number[] = [];
  for (let k = 0; k < numSVGAFrames; k++) {
    const activeTime = k * frameInterval;
    let activeIndex = 0;
    for (let idx = 0; idx < intervals.length; idx++) {
      if (activeTime >= intervals[idx].start && activeTime < intervals[idx].end) {
        activeIndex = idx;
        break;
      }
      if (idx === intervals.length - 1) activeIndex = idx;
    }
    activePerFrame.push(activeIndex);
  }

  const usedOrigFrames = new Set(activePerFrame);
  const oldToNew = new Map<number, number>();
  {
    let newIdx = 0;
    for (let i = 0; i < extractedFrames.length; i++) {
      if (usedOrigFrames.has(i)) {
        oldToNew.set(i, newIdx++);
      }
    }
  }

  // Convert sequentially instead of Promise.all: loading every frame blob
  // into an ArrayBuffer at once doubles peak memory and can crash the tab
  // on large animations.
  for (const [oldIdx, newIdx] of oldToNew) {
    const buffer = await extractedFrames[oldIdx].blob.arrayBuffer();
    images[`img_${newIdx}`] = new Uint8Array(buffer);
  }

  for (const [oldIdx, newIdx] of oldToNew) {
    // extension: slot بعد آخر slot متصل في كل مجموعة، فقط إذا كان الـ slot التالي
    // ينتمي إلى sprite أحدث (index أكبر)
    const extendSlots = new Set<number>();
    let inGroup = false;
    let groupEnd = -1;
    for (let k = 0; k < numSVGAFrames; k++) {
      const isPrimary = activePerFrame[k] === oldIdx;
      if (isPrimary) {
        if (!inGroup) { inGroup = true; }
        groupEnd = k;
      } else {
        if (inGroup) {
          if (k < numSVGAFrames && activePerFrame[k] > oldIdx) {
            extendSlots.add(k);
          }
          inGroup = false;
        }
      }
    }
    if (inGroup && groupEnd + 1 < numSVGAFrames && activePerFrame[groupEnd + 1] > oldIdx) {
      extendSlots.add(groupEnd + 1);
    }

    const sf: any[] = [];
    for (let k = 0; k < numSVGAFrames; k++) {
      const isPrimary = activePerFrame[k] === oldIdx;
      sf.push(makeFrame(isPrimary || extendSlots.has(k) ? 1.0 : 0.0));
    }
    sprites.push({ imageKey: `img_${newIdx}`, frames: sf });
  }

  // Create SVGA 2.x movie entity for Protobuf encoding
  const movieEntity: SVGAMovieEntity = {
    version: "2.0",
    params: {
      viewBoxWidth: width,
      viewBoxHeight: height,
      fps,
      frames: numSVGAFrames,
    },
    images,
    sprites,
  };

  // Encode using Protobuf (SVGA 2.x format) - same as svgaService.ts
  const svgaBlob = await encodeSVGAZip(movieEntity);

  // Keep movieSpec for compatibility with existing UI
  const movieSpec = {
    version: '2.0',
    movie: {
      width,
      height,
      fps,
      frames: numSVGAFrames,
    },
    images: Object.keys(images).reduce((acc, k) => ({ ...acc, [k]: k }), {}),
    sprites,
  };

  return {
    width,
    height,
    fps,
    totalDuration,
    numFrames: numSVGAFrames,
    movieSpec,
    zipBlob: svgaBlob,
    zipSize: svgaBlob.size,
  };
}
