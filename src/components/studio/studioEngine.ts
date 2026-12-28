import JSZip from 'jszip';
import { ExtractedFrame, SVGAMovieEntity } from '../../types';
import { decodeSVGA, encodeSVGA, encodeSVGAZip, finalizeSVGAForExport } from '../../utils/svgaService';
import { isAPNGFile, isPNGFile, renderAPNGToFrames } from '../../utils/apngRenderer';
import { extractFramesFromPAG } from '../../utils/pagFrameExtractor';
import { extractFramesFromMP4, extractAudioFromMP4 } from '../../utils/mp4FrameExtractor';
import { extractDualAlphaFrames } from '../../utils/mp4DualAlphaExtractor';
import { blendAllDualAlphaFrames } from '../../utils/frameBlender';
import { convertAPNGToVAP } from '../../utils/vapConverter';
import {
  AE_COLOR_LABELS,
  DecomposedTransform,
  EraserMode,
  KeyframeEasing,
  LayerColorAdjustment,
  StudioComposition,
  StudioLayerMeta,
  TrackProperty,
  VAPXTagItem,
} from './studioTypes';

export function cloneMovieEntity(movie: SVGAMovieEntity): SVGAMovieEntity {
  return finalizeSVGAForExport(movie);
}

/**
 * Lightweight structural-sharing snapshot for instant Undo/Redo without cloning image byte buffers.
 */
export function cloneStudioState(
  movie: SVGAMovieEntity,
  layerMetas: StudioLayerMeta[],
  vapxTags: VAPXTagItem[]
) {
  return {
    movie: {
      ...movie,
      params: { ...movie.params },
      images: { ...movie.images },
      sprites: [...movie.sprites],
      audios: movie.audios ? [...movie.audios] : [],
    },
    layerMetas: layerMetas.map((m) => ({
      ...m,
      keyframes: {
        position: [...m.keyframes.position],
        scale: [...m.keyframes.scale],
        rotation: [...m.keyframes.rotation],
        opacity: [...m.keyframes.opacity],
      },
    })),
    vapxTags: vapxTags.map((t) => ({
      ...t,
      frameRect: [...t.frameRect] as [number, number, number, number],
      maskRect: t.maskRect ? ([...t.maskRect] as [number, number, number, number]) : undefined,
    })),
  };
}

/**
 * Decomposes an SVGA frame's affine transform + layout into After Effects Transform values.
 */
export function decomposeFrameTransform(
  frame: any,
  fallbackW = 100,
  fallbackH = 100
): DecomposedTransform {
  if (!frame) {
    return {
      x: 0,
      y: 0,
      width: fallbackW,
      height: fallbackH,
      scaleX: 100,
      scaleY: 100,
      rotation: 0,
      opacity: 0,
    };
  }
  const layout = frame.layout || { x: 0, y: 0, width: fallbackW, height: fallbackH };
  const tf = frame.transform || { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
  const a = tf.a ?? 1;
  const b = tf.b ?? 0;
  const c = tf.c ?? 0;
  const d = tf.d ?? 1;
  const tx = tf.tx ?? 0;
  const ty = tf.ty ?? 0;

  const scaleXRatio = Math.hypot(a, b) || 1;
  // Preserve sign if flipped
  const det = a * d - b * c;
  const scaleYRatio = (det < 0 ? -1 : 1) * (Math.hypot(c, d) || 1);
  const rotation = (Math.atan2(b, a) * 180) / Math.PI;

  const lx = layout.x ?? 0;
  const ly = layout.y ?? 0;
  const lw = layout.width ?? fallbackW;
  const lh = layout.height ?? fallbackH;

  // Transformed top-left corner of layout rect
  const x = a * lx + c * ly + tx;
  const y = b * lx + d * ly + ty;

  return {
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
    width: Number((lw * Math.abs(scaleXRatio)).toFixed(2)),
    height: Number((lh * Math.abs(scaleYRatio)).toFixed(2)),
    scaleX: Number((scaleXRatio * 100).toFixed(2)),
    scaleY: Number((scaleYRatio * 100).toFixed(2)),
    rotation: Number(rotation.toFixed(2)),
    opacity: Number((((frame.alpha ?? 1) as number) * 100).toFixed(1)),
  };
}

/**
 * Recomposes After Effects Transform values back into an SVGA frame object.
 */
export function composeFrameTransform(
  existingFrame: any,
  next: Partial<DecomposedTransform>,
  fallbackW = 100,
  fallbackH = 100
): any {
  const base = existingFrame
    ? JSON.parse(JSON.stringify(existingFrame))
    : {
        alpha: 1,
        layout: { x: 0, y: 0, width: fallbackW, height: fallbackH },
        transform: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 },
        shapes: [],
        clipPath: '',
      };

  const current = decomposeFrameTransform(base, fallbackW, fallbackH);
  const target: DecomposedTransform = { ...current, ...next };

  const layout = base.layout || { x: 0, y: 0, width: fallbackW, height: fallbackH };
  const lw = Math.max(1, layout.width || fallbackW);
  const lh = Math.max(1, layout.height || fallbackH);
  const lx = layout.x ?? 0;
  const ly = layout.y ?? 0;

  const sx = target.scaleX / 100;
  const sy = target.scaleY / 100;
  const rad = (target.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const a = cos * sx;
  const b = sin * sx;
  const c = -sin * sy;
  const d = cos * sy;

  // Solve tx, ty so that transformed (lx, ly) equals (target.x, target.y)
  const tx = target.x - (a * lx + c * ly);
  const ty = target.y - (b * lx + d * ly);

  base.alpha = Math.max(0, Math.min(1, target.opacity / 100));
  base.layout = { x: lx, y: ly, width: lw, height: lh };
  base.transform = { a, b, c, d, tx, ty };

  return base;
}

export function detectLayerKeyframes(sprite: SVGAMovieEntity['sprites'][0]): StudioLayerMeta['keyframes'] {
  const frames = sprite.frames || [];
  const kf: StudioLayerMeta['keyframes'] = {
    position: [],
    scale: [],
    rotation: [],
    opacity: [],
  };
  if (frames.length === 0) return kf;

  let prev = decomposeFrameTransform(frames[0]);
  kf.position.push(0);
  kf.scale.push(0);
  kf.rotation.push(0);
  kf.opacity.push(0);

  for (let i = 1; i < frames.length; i++) {
    const curr = decomposeFrameTransform(frames[i]);
    if (Math.abs(curr.x - prev.x) > 0.1 || Math.abs(curr.y - prev.y) > 0.1) kf.position.push(i);
    if (Math.abs(curr.scaleX - prev.scaleX) > 0.1 || Math.abs(curr.scaleY - prev.scaleY) > 0.1) kf.scale.push(i);
    if (Math.abs(curr.rotation - prev.rotation) > 0.1) kf.rotation.push(i);
    if (Math.abs(curr.opacity - prev.opacity) > 0.5) kf.opacity.push(i);
    prev = curr;
  }

  // Keep sparse keyframes when every frame changes smoothly or trim duplicates
  return kf;
}

export function applyEasing(t: number, easing: KeyframeEasing): number {
  if (easing === 'hold') return t < 1 ? 0 : 1;
  if (easing === 'easeIn') return t * t;
  if (easing === 'easeOut') return 1 - (1 - t) * (1 - t);
  if (easing === 'easeInOut') return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  return t;
}

/**
 * Interpolates a property smoothly across its marked keyframes in a sprite.
 */
export function interpolateSpriteByKeyframes(
  sprite: SVGAMovieEntity['sprites'][0],
  keyframeIndices: number[],
  prop: TrackProperty,
  easing: KeyframeEasing
) {
  const sorted = Array.from(new Set(keyframeIndices))
    .filter((idx) => idx >= 0 && idx < sprite.frames.length)
    .sort((a, b) => a - b);

  if (sorted.length < 2) return sprite;

  const newFrames = [...sprite.frames];
  for (let k = 0; k < sorted.length - 1; k++) {
    const startIdx = sorted[k];
    const endIdx = sorted[k + 1];
    if (endIdx <= startIdx + 1) continue;

    const startVal = decomposeFrameTransform(newFrames[startIdx]);
    const endVal = decomposeFrameTransform(newFrames[endIdx]);

    for (let f = startIdx + 1; f < endIdx; f++) {
      const rawT = (f - startIdx) / (endIdx - startIdx);
      const t = applyEasing(rawT, easing);
      const patch: Partial<DecomposedTransform> = {};

      if (prop === 'position') {
        patch.x = startVal.x + (endVal.x - startVal.x) * t;
        patch.y = startVal.y + (endVal.y - startVal.y) * t;
      } else if (prop === 'scale') {
        patch.scaleX = startVal.scaleX + (endVal.scaleX - startVal.scaleX) * t;
        patch.scaleY = startVal.scaleY + (endVal.scaleY - startVal.scaleY) * t;
      } else if (prop === 'rotation') {
        patch.rotation = startVal.rotation + (endVal.rotation - startVal.rotation) * t;
      } else if (prop === 'opacity') {
        patch.opacity = startVal.opacity + (endVal.opacity - startVal.opacity) * t;
      }

      newFrames[f] = composeFrameTransform(newFrames[f], patch);
    }
  }

  return { ...sprite, frames: newFrames };
}

export function buildLayerMetasFromMovie(movie: SVGAMovieEntity): StudioLayerMeta[] {
  // Fast O(N) initialization; full per-frame keyframe scan runs lazily when a layer is expanded
  return (movie.sprites || []).map((sprite, idx) => ({
    id: `layer_${idx}_${sprite.imageKey || 'shape'}_${Math.random().toString(36).slice(2, 6)}`,
    name: sprite.imageKey || `Shape Layer ${idx + 1}`,
    visible: true,
    solo: false,
    locked: false,
    expanded: false,
    colorLabel: AE_COLOR_LABELS[idx % AE_COLOR_LABELS.length],
    isDynamicTag: false,
    tagName: sprite.imageKey || '',
    keyframes: { position: [0], scale: [0], rotation: [0], opacity: [0] },
    easing: 'linear',
  }));
}

export function createBlankStudioComposition(
  width = 500,
  height = 500,
  fps = 24,
  frames = 60,
  name = 'New Composition'
): StudioComposition {
  const movie: SVGAMovieEntity = {
    version: '2.0',
    params: {
      viewBoxWidth: width,
      viewBoxHeight: height,
      fps,
      frames,
    },
    images: {},
    sprites: [],
    audios: [],
  };

  return {
    fileName: name,
    sourceFormat: 'new',
    movie,
    layerMetas: [],
    vapxTags: [],
    audioBlob: null,
  };
}

async function framesToMovieEntity(
  width: number,
  height: number,
  fps: number,
  frames: ExtractedFrame[],
  prefix = 'frame'
): Promise<SVGAMovieEntity> {
  const total = Math.max(1, frames.length);
  const images: Record<string, Uint8Array> = {};
  const sprites: SVGAMovieEntity['sprites'] = [];

  // Read all frame blobs in parallel instead of sequentially
  const buffers = await Promise.all(frames.map((f) => f.blob.arrayBuffer()));

  // Shared immutable placeholder for inactive (alpha=0) frames
  const emptyFrame = {
    alpha: 0.0,
    layout: { x: 0, y: 0, width, height },
    transform: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 },
    shapes: [],
    clipPath: '',
  };

  for (let i = 0; i < frames.length; i++) {
    const key = `${prefix}_${String(i).padStart(3, '0')}`;
    images[key] = new Uint8Array(buffers[i]);
    if (frames[i].url) {
      try { URL.revokeObjectURL(frames[i].url); } catch {}
    }

    const spriteFrames = new Array(total).fill(emptyFrame);
    spriteFrames[i] = {
      alpha: 1.0,
      layout: { x: 0, y: 0, width, height },
      transform: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 },
      shapes: [],
      clipPath: '',
    };
    sprites.push({ imageKey: key, frames: spriteFrames });
  }

  return {
    version: '2.0',
    params: { viewBoxWidth: width, viewBoxHeight: height, fps, frames: total },
    images,
    sprites,
    audios: [],
  };
}

/**
 * Extracts embedded `vapc` JSON config from an MP4 file if present.
 */
export function extractVAPCFromBuffer(buffer: ArrayBuffer): any | null {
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
        const jsonText = new TextDecoder().decode(arr.slice(offset + 8, offset + size));
        return JSON.parse(jsonText);
      }
      if (size === 0) break;
      offset += size;
    }
    return null;
  } catch {
    return null;
  }
}

export function extractVAPXTagsFromVAPC(vapcConfig: any): VAPXTagItem[] {
  if (!vapcConfig) return [];
  const tags: VAPXTagItem[] = [];
  const srcList = Array.isArray(vapcConfig.src) ? vapcConfig.src : [];
  const frameList = Array.isArray(vapcConfig.frame) ? vapcConfig.frame : [];
  const totalFrames = vapcConfig.info?.f || vapcConfig.info?.frames || 60;

  srcList.forEach((s: any, idx: number) => {
    const srcId = s.srcId ?? idx + 1;
    // Find first frame entry matching srcId
    let firstRect: [number, number, number, number] = [40, 40 + idx * 70, s.w || 200, s.h || 60];
    let firstMask: [number, number, number, number] | undefined;
    let minF = totalFrames - 1;
    let maxF = 0;
    let foundAny = false;

    for (const fr of frameList) {
      const objs = Array.isArray(fr.obj) ? fr.obj : [];
      const match = objs.find((o: any) => o.srcId === srcId);
      if (match) {
        if (!foundAny && Array.isArray(match.frame) && match.frame.length >= 4) {
          firstRect = [match.frame[0], match.frame[1], match.frame[2], match.frame[3]];
          if (Array.isArray(match.mFrame) && match.mFrame.length >= 4) {
            firstMask = [match.mFrame[0], match.mFrame[1], match.mFrame[2], match.mFrame[3]];
          }
          foundAny = true;
        }
        if (typeof fr.i === 'number') {
          minF = Math.min(minF, fr.i);
          maxF = Math.max(maxF, fr.i);
        }
      }
    }

    tags.push({
      id: `vapx_${idx}_${Date.now()}`,
      tag: s.srcTag || `tag_${idx + 1}`,
      type: s.srcType === 'img' ? 'img' : 'txt',
      fitType: s.fitType === 'fitXY' ? 'fitXY' : 'centerFull',
      color: s.color || '#ffffff',
      style: s.style === 'b' ? 'b' : 'normal',
      sampleText: s.srcTag || `Tag ${idx + 1}`,
      frameRect: firstRect,
      maskRect: firstMask,
      startFrame: foundAny ? minF : 0,
      endFrame: foundAny ? maxF : Math.max(0, totalFrames - 1),
      visible: true,
    });
  });

  // Also check VAP 1.0 resources array
  if (tags.length === 0 && Array.isArray(vapcConfig.resources)) {
    vapcConfig.resources.forEach((r: any, idx: number) => {
      tags.push({
        id: `vapx_res_${idx}_${Date.now()}`,
        tag: r.tag || `tag_${idx + 1}`,
        type: 'img',
        fitType: 'centerFull',
        color: '#ffffff',
        style: 'normal',
        sampleText: r.tag || `Tag ${idx + 1}`,
        frameRect: [40, 40 + idx * 80, r.w || 160, r.h || 160],
        startFrame: 0,
        endFrame: Math.max(0, totalFrames - 1),
        visible: true,
      });
    });
  }

  return tags;
}

const yieldToUI = () => new Promise<void>((r) => setTimeout(r, 0));

/**
 * Unpacks SVGA, APNG, PAG, or MP4 (including Dual-Alpha / VAP) into an editable StudioComposition.
 */
export async function unpackFileToStudio(
  file: File,
  onProgress?: (message: string) => void
): Promise<StudioComposition> {
  onProgress?.(`جاري قراءة ${file.name}...`);
  await yieldToUI();
  const buffer = await file.arrayBuffer();
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.svga')) {
    onProgress?.('جاري فك ضغط وتفكيك طبقات SVGA...');
    await yieldToUI();
    const movie = await decodeSVGA(buffer);
    onProgress?.('تجهيز الطبقات...');
    await yieldToUI();
    return {
      fileName: file.name,
      sourceFormat: 'svga',
      movie,
      layerMetas: buildLayerMetasFromMovie(movie),
      vapxTags: [],
      audioBlob: null,
    };
  }

  if (isPNGFile(buffer) || lower.endsWith('.apng')) {
    if (!isAPNGFile(buffer)) {
      throw new Error('الملف PNG ثابت. لتحرير ملفات متحركة يرجى رفع APNG أو SVGA أو MP4 أو PAG.');
    }
    onProgress?.('جاري تفكيك إطارات APNG...');
    await yieldToUI();
    const rendered = await renderAPNGToFrames(buffer);
    const totalMs = rendered.apng.playTime || 1000;
    const fps = Math.max(1, Math.round((rendered.frames.length * 1000) / totalMs));
    onProgress?.('تحويل الإطارات إلى طبقات...');
    const movie = await framesToMovieEntity(
      rendered.apng.width,
      rendered.apng.height,
      fps,
      rendered.frames,
      'apng'
    );
    return {
      fileName: file.name,
      sourceFormat: 'apng',
      movie,
      layerMetas: buildLayerMetasFromMovie(movie),
      vapxTags: [],
      audioBlob: null,
    };
  }

  if (lower.endsWith('.pag')) {
    onProgress?.('جاري تفكيك إطارات PAG...');
    await yieldToUI();
    const pagRes = await extractFramesFromPAG(buffer, file.name);
    onProgress?.('تحويل الإطارات إلى طبقات...');
    const movie = await framesToMovieEntity(pagRes.width, pagRes.height, pagRes.fps, pagRes.frames, 'pag');
    return {
      fileName: file.name,
      sourceFormat: 'pag',
      movie,
      layerMetas: buildLayerMetasFromMovie(movie),
      vapxTags: [],
      audioBlob: pagRes.audioBlob || null,
    };
  }

  if (lower.endsWith('.mp4')) {
    onProgress?.('فحص بيانات VAP وملف الفيديو...');
    await yieldToUI();
    const vapc = extractVAPCFromBuffer(buffer);
    const vapxTags = extractVAPXTagsFromVAPC(vapc);
    const audioBlob = await extractAudioFromMP4(buffer).catch(() => null);

    let result: { width: number; height: number; fps: number; frames: ExtractedFrame[]; isDualAlpha?: boolean };
    try {
      const dual = await extractDualAlphaFrames(buffer, file.name, 60, (_, msg) => {
        onProgress?.(msg);
      });
      if (dual.isDualAlpha) {
        const raw = dual.frames[0];
        const isHoriz = raw && raw.width > raw.height * 1.3;
        const blended = await blendAllDualAlphaFrames(
          dual.frames,
          dual.width,
          dual.height,
          (_, msg) => onProgress?.(msg),
          isHoriz ? 'horizontal' : 'vertical',
          false
        );
        // Revoke pre-blend frame URLs immediately
        dual.frames.forEach((f) => {
          try { URL.revokeObjectURL(f.url); } catch {}
        });
        result = { ...dual, frames: blended };
      } else {
        result = dual;
      }
    } catch {
      result = await extractFramesFromMP4(buffer, file.name, 60, (_, msg) => {
        onProgress?.(msg);
      });
    }

    onProgress?.('تحويل الإطارات إلى طبقات الاستوديو...');
    const movie = await framesToMovieEntity(result.width, result.height, result.fps || 24, result.frames, 'mp4');
    return {
      fileName: file.name,
      sourceFormat: 'mp4',
      movie,
      layerMetas: buildLayerMetasFromMovie(movie),
      vapxTags,
      audioBlob,
    };
  }

  throw new Error('صيغة غير مدعومة في الاستوديو. الصيغ المدعومة: .svga, .apng, .mp4, .pag');
}

export async function getImageDimensionsFromBytes(bytes: Uint8Array): Promise<{ w: number; h: number }> {
  return new Promise((resolve) => {
    const blob = new Blob([bytes], { type: 'image/png' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ w: img.naturalWidth || img.width || 100, h: img.naturalHeight || img.height || 100 });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ w: 100, h: 100 });
    };
    img.src = url;
  });
}

/**
 * Photoshop-style Content-Aware Inpainting inside a binary mask (0 = keep, 1..255 = replace).
 * 1) Multi-directional ray + onion-peel inward diffusion for seamless color & gradient continuity.
 * 2) Surrounding background patch synthesis to preserve real texture instead of plain blur.
 */
function inpaintRegionInImageData(
  d: Uint8ClampedArray,
  w: number,
  h: number,
  mask: Uint8Array,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
) {
  const bx0 = Math.max(0, minX - 24);
  const by0 = Math.max(0, minY - 24);
  const bx1 = Math.min(w - 1, maxX + 24);
  const by1 = Math.min(h - 1, maxY + 24);

  const origCopy = new Uint8ClampedArray(d);
  const known = new Uint8Array(w * h);
  const ringSamples: Array<{ x: number; y: number; r: number; g: number; b: number; a: number }> = [];

  for (let y = by0; y <= by1; y++) {
    for (let x = bx0; x <= bx1; x++) {
      const idx = y * w + x;
      if (mask[idx] === 0 && origCopy[idx * 4 + 3] > 12) {
        known[idx] = 1;
        // Collect surrounding ring samples near the mask boundary (within 24px outside)
        if (x >= minX - 20 && x <= maxX + 20 && y >= minY - 20 && y <= maxY + 20) {
          if ((x + y) % 2 === 0) {
            const p = idx * 4;
            ringSamples.push({
              x,
              y,
              r: origCopy[p],
              g: origCopy[p + 1],
              b: origCopy[p + 2],
              a: origCopy[p + 3],
            });
          }
        }
      }
    }
  }

  // If there are no background pixels around the masked object, clear alpha cleanly
  if (ringSamples.length === 0) {
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const idx = y * w + x;
        const m = mask[idx];
        if (m > 0) {
          const factor = 1 - m / 255;
          d[idx * 4 + 3] = Math.round(d[idx * 4 + 3] * factor);
        }
      }
    }
    return;
  }

  // Working buffer for full-strength healed pixels
  const healed = new Float32Array(w * h * 4);
  for (let y = by0; y <= by1; y++) {
    for (let x = bx0; x <= bx1; x++) {
      const p = (y * w + x) * 4;
      healed[p] = origCopy[p];
      healed[p + 1] = origCopy[p + 1];
      healed[p + 2] = origCopy[p + 2];
      healed[p + 3] = origCopy[p + 3];
    }
  }

  // 8-direction ray helper to fetch nearest original background pixel in each direction
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ];

  const rayEstimate = (cx: number, cy: number) => {
    let sr = 0;
    let sg = 0;
    let sb = 0;
    let sa = 0;
    let sw = 0;
    const maxSteps = Math.max(maxX - minX, maxY - minY) + 20;
    for (const [dx, dy] of dirs) {
      for (let step = 1; step <= maxSteps; step++) {
        const nx = cx + dx * step;
        const ny = cy + dy * step;
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) break;
        const nIdx = ny * w + nx;
        if (mask[nIdx] === 0 && origCopy[nIdx * 4 + 3] > 12) {
          const wt = 1 / (step * Math.hypot(dx, dy));
          const p = nIdx * 4;
          sr += origCopy[p] * wt;
          sg += origCopy[p + 1] * wt;
          sb += origCopy[p + 2] * wt;
          sa += origCopy[p + 3] * wt;
          sw += wt;
          break;
        }
      }
    }
    if (sw <= 0) return null;
    return [sr / sw, sg / sw, sb / sw, sa / sw];
  };

  // Phase 1: Onion-peel inward fill from boundary
  const remaining: number[] = [];
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const idx = y * w + x;
      if (mask[idx] > 0) remaining.push(idx);
    }
  }

  let frontier = remaining;
  for (let pass = 0; pass < 120 && frontier.length > 0; pass++) {
    const filledThisPass: number[] = [];
    const nextFrontier: number[] = [];

    for (const idx of frontier) {
      const x = idx % w;
      const y = (idx - x) / w;

      let nr = 0;
      let ng = 0;
      let nb = 0;
      let na = 0;
      let nw = 0;

      for (let oy = -2; oy <= 2; oy++) {
        const ny = y + oy;
        if (ny < 0 || ny >= h) continue;
        for (let ox = -2; ox <= 2; ox++) {
          if (ox === 0 && oy === 0) continue;
          const nx = x + ox;
          if (nx < 0 || nx >= w) continue;
          const nIdx = ny * w + nx;
          if (known[nIdx]) {
            const wt = 1 / (ox * ox + oy * oy);
            const p = nIdx * 4;
            nr += healed[p] * wt;
            ng += healed[p + 1] * wt;
            nb += healed[p + 2] * wt;
            na += healed[p + 3] * wt;
            nw += wt;
          }
        }
      }

      if (nw > 0) {
        const p = idx * 4;
        const lr = nr / nw;
        const lg = ng / nw;
        const lb = nb / nw;
        const la = na / nw;

        // Blend local diffusion with directional ray estimate on early passes
        const ray = pass < 16 ? rayEstimate(x, y) : null;
        if (ray) {
          healed[p] = lr * 0.72 + ray[0] * 0.28;
          healed[p + 1] = lg * 0.72 + ray[1] * 0.28;
          healed[p + 2] = lb * 0.72 + ray[2] * 0.28;
          healed[p + 3] = la * 0.72 + ray[3] * 0.28;
        } else {
          healed[p] = lr;
          healed[p + 1] = lg;
          healed[p + 2] = lb;
          healed[p + 3] = la;
        }
        filledThisPass.push(idx);
      } else {
        nextFrontier.push(idx);
      }
    }

    if (filledThisPass.length === 0) break;
    for (const idx of filledThisPass) known[idx] = 1;
    frontier = nextFrontier;
  }

  // Phase 2: Texture Synthesis pass — match best surrounding background sample to keep crisp texture
  if (ringSamples.length > 0) {
    const stride = ringSamples.length > 600 ? Math.ceil(ringSamples.length / 600) : 1;
    const synth = new Float32Array(healed);

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const idx = y * w + x;
        if (mask[idx] === 0) continue;
        const p = idx * 4;
        const er = healed[p];
        const eg = healed[p + 1];
        const eb = healed[p + 2];

        let bestSample = ringSamples[0];
        let bestScore = Infinity;

        for (let s = 0; s < ringSamples.length; s += stride) {
          const smp = ringSamples[s];
          const dr = smp.r - er;
          const dg = smp.g - eg;
          const db = smp.b - eb;
          const distPenalty = ((smp.x - x) * (smp.x - x) + (smp.y - y) * (smp.y - y)) * 0.04;
          const score = dr * dr + dg * dg + db * db + distPenalty;
          if (score < bestScore) {
            bestScore = score;
            bestSample = smp;
          }
        }

        // Pull subtle 3x3 texture detail from best matching background neighborhood
        let tr = 0;
        let tg = 0;
        let tb = 0;
        let tw = 0;
        for (let oy = -1; oy <= 1; oy++) {
          const sy = Math.max(0, Math.min(h - 1, bestSample.y + oy));
          for (let ox = -1; ox <= 1; ox++) {
            const sx = Math.max(0, Math.min(w - 1, bestSample.x + ox));
            const sIdx = sy * w + sx;
            if (mask[sIdx] === 0 && origCopy[sIdx * 4 + 3] > 12) {
              const sp = sIdx * 4;
              const wt = ox === 0 && oy === 0 ? 2 : 1;
              tr += origCopy[sp] * wt;
              tg += origCopy[sp + 1] * wt;
              tb += origCopy[sp + 2] * wt;
              tw += wt;
            }
          }
        }

        if (tw > 0) {
          synth[p] = er * 0.55 + (tr / tw) * 0.45;
          synth[p + 1] = eg * 0.55 + (tg / tw) * 0.45;
          synth[p + 2] = eb * 0.55 + (tb / tw) * 0.45;
        }
      }
    }

    // Write back feathered result into imgData
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const idx = y * w + x;
        const m = mask[idx];
        if (m === 0) continue;
        const alphaBlend = m / 255;
        const p = idx * 4;
        d[p] = Math.round(origCopy[p] * (1 - alphaBlend) + synth[p] * alphaBlend);
        d[p + 1] = Math.round(origCopy[p + 1] * (1 - alphaBlend) + synth[p + 1] * alphaBlend);
        d[p + 2] = Math.round(origCopy[p + 2] * (1 - alphaBlend) + synth[p + 2] * alphaBlend);
        d[p + 3] = Math.round(origCopy[p + 3] * (1 - alphaBlend) + healed[p + 3] * alphaBlend);
      }
    }
  }
}

/**
 * Object removal & retouch brush:
 * - 'heal': Content-Aware Fill from surrounding background (Photoshop Spot Healing)
 * - 'clone': Clone Stamp copying sampled background texture (Alt+Click source)
 * - 'erase': Transparent alpha erase
 * - 'restore': Restore pixels from original image
 */
export async function eraseBrushStrokeOnBytes(
  bytes: Uint8Array,
  points: Array<{ x: number; y: number }>,
  radius: number,
  hardness: number, // 0..1
  mode: EraserMode,
  originalBytes?: Uint8Array,
  cloneOffset?: { dx: number; dy: number } | null
): Promise<Uint8Array> {
  if (points.length === 0) return bytes;
  const { w, h } = await getImageDimensionsFromBytes(bytes);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return bytes;

  const loadImg = (b: Uint8Array) =>
    new Promise<HTMLImageElement>((res, rej) => {
      const url = URL.createObjectURL(new Blob([b], { type: 'image/png' }));
      const im = new Image();
      im.onload = () => {
        URL.revokeObjectURL(url);
        res(im);
      };
      im.onerror = () => {
        URL.revokeObjectURL(url);
        rej(new Error('img load failed'));
      };
      im.src = url;
    });

  const img = await loadImg(bytes);
  ctx.drawImage(img, 0, 0, w, h);

  if (mode === 'heal') {
    const imgData = ctx.getImageData(0, 0, w, h);
    const mask = new Uint8Array(w * h);
    let minX = w - 1;
    let minY = h - 1;
    let maxX = 0;
    let maxY = 0;

    const rSq = radius * radius;
    const innerR = radius * Math.max(0.15, hardness * 0.85);

    for (const pt of points) {
      const x0 = Math.max(0, Math.floor(pt.x - radius));
      const y0 = Math.max(0, Math.floor(pt.y - radius));
      const x1 = Math.min(w - 1, Math.ceil(pt.x + radius));
      const y1 = Math.min(h - 1, Math.ceil(pt.y + radius));
      if (x0 < minX) minX = x0;
      if (y0 < minY) minY = y0;
      if (x1 > maxX) maxX = x1;
      if (y1 > maxY) maxY = y1;

      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const distSq = (x - pt.x) * (x - pt.x) + (y - pt.y) * (y - pt.y);
          if (distSq <= rSq) {
            const dist = Math.sqrt(distSq);
            const strength =
              dist <= innerR
                ? 255
                : Math.max(0, Math.min(255, Math.round(((radius - dist) / Math.max(1, radius - innerR)) * 255)));
            const idx = y * w + x;
            if (strength > mask[idx]) mask[idx] = strength;
          }
        }
      }
    }

    if (minX <= maxX && minY <= maxY) {
      inpaintRegionInImageData(imgData.data, w, h, mask, minX, minY, maxX, maxY);
      ctx.putImageData(imgData, 0, 0);
    }
  } else if (mode === 'clone' && cloneOffset) {
    const imgData = ctx.getImageData(0, 0, w, h);
    const orig = new Uint8ClampedArray(imgData.data);
    const d = imgData.data;
    const mask = new Uint8Array(w * h);
    const rSq = radius * radius;
    const innerR = radius * Math.max(0.1, hardness * 0.85);

    for (const pt of points) {
      const x0 = Math.max(0, Math.floor(pt.x - radius));
      const y0 = Math.max(0, Math.floor(pt.y - radius));
      const x1 = Math.min(w - 1, Math.ceil(pt.x + radius));
      const y1 = Math.min(h - 1, Math.ceil(pt.y + radius));

      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const distSq = (x - pt.x) * (x - pt.x) + (y - pt.y) * (y - pt.y);
          if (distSq <= rSq) {
            const dist = Math.sqrt(distSq);
            const strength =
              dist <= innerR
                ? 255
                : Math.max(0, Math.min(255, Math.round(((radius - dist) / Math.max(1, radius - innerR)) * 255)));
            const idx = y * w + x;
            if (strength > mask[idx]) mask[idx] = strength;
          }
        }
      }
    }

    for (let idx = 0; idx < w * h; idx++) {
      const m = mask[idx];
      if (m === 0) continue;
      const x = idx % w;
      const y = (idx - x) / w;
      const sx = Math.max(0, Math.min(w - 1, Math.round(x + cloneOffset.dx)));
      const sy = Math.max(0, Math.min(h - 1, Math.round(y + cloneOffset.dy)));
      const sp = (sy * w + sx) * 4;
      const dp = idx * 4;
      const a = m / 255;
      d[dp] = Math.round(orig[dp] * (1 - a) + orig[sp] * a);
      d[dp + 1] = Math.round(orig[dp + 1] * (1 - a) + orig[sp + 1] * a);
      d[dp + 2] = Math.round(orig[dp + 2] * (1 - a) + orig[sp + 2] * a);
      d[dp + 3] = Math.round(orig[dp + 3] * (1 - a) + orig[sp + 3] * a);
    }
    ctx.putImageData(imgData, 0, 0);
  } else if (mode === 'erase') {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    for (const pt of points) {
      const grad = ctx.createRadialGradient(pt.x, pt.y, radius * Math.max(0.05, hardness * 0.9), pt.x, pt.y, radius);
      grad.addColorStop(0, 'rgba(0,0,0,1)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (mode === 'restore' && originalBytes) {
    const origImg = await loadImg(originalBytes);
    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = w;
    maskCanvas.height = h;
    const mctx = maskCanvas.getContext('2d')!;
    for (const pt of points) {
      const grad = mctx.createRadialGradient(pt.x, pt.y, radius * Math.max(0.05, hardness * 0.9), pt.x, pt.y, radius);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      mctx.fillStyle = grad;
      mctx.beginPath();
      mctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      mctx.fill();
    }

    const patchCanvas = document.createElement('canvas');
    patchCanvas.width = w;
    patchCanvas.height = h;
    const pctx = patchCanvas.getContext('2d')!;
    pctx.drawImage(origImg, 0, 0, w, h);
    pctx.globalCompositeOperation = 'destination-in';
    pctx.drawImage(maskCanvas, 0, 0);

    ctx.drawImage(patchCanvas, 0, 0);
  }

  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
  if (!blob) return bytes;
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Magic Wand / Color-based Object & Background Removal (flood-fill or global chroma match).
 */
export async function magicEraseColorOnBytes(
  bytes: Uint8Array,
  clickX: number,
  clickY: number,
  tolerance = 35,
  contiguous = true,
  fillWithBackground = true
): Promise<Uint8Array> {
  const { w, h } = await getImageDimensionsFromBytes(bytes);
  const px = Math.max(0, Math.min(w - 1, Math.round(clickX)));
  const py = Math.max(0, Math.min(h - 1, Math.round(clickY)));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return bytes;

  const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
  const img = await new Promise<HTMLImageElement>((res) => {
    const i = new Image();
    i.onload = () => res(i);
    i.src = url;
  });
  URL.revokeObjectURL(url);
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  const startIdx = (py * w + px) * 4;
  const tr = d[startIdx];
  const tg = d[startIdx + 1];
  const tb = d[startIdx + 2];
  const ta = d[startIdx + 3];
  if (ta === 0) return bytes;

  const tolSq = tolerance * tolerance * 3;
  const matches = (idx: number) => {
    if (d[idx + 3] === 0) return false;
    const dr = d[idx] - tr;
    const dg = d[idx + 1] - tg;
    const db = d[idx + 2] - tb;
    return dr * dr + dg * dg + db * db <= tolSq;
  };

  const mask = new Uint8Array(w * h);
  let minX = w - 1;
  let minY = h - 1;
  let maxX = 0;
  let maxY = 0;

  if (contiguous) {
    const visited = new Uint8Array(w * h);
    const stack: number[] = [px, py];
    while (stack.length > 0) {
      const cy = stack.pop()!;
      const cx = stack.pop()!;
      const pIdx = cy * w + cx;
      if (visited[pIdx]) continue;
      visited[pIdx] = 1;
      const rgbaIdx = pIdx * 4;
      if (!matches(rgbaIdx)) continue;
      mask[pIdx] = 255;
      if (cx < minX) minX = cx;
      if (cy < minY) minY = cy;
      if (cx > maxX) maxX = cx;
      if (cy > maxY) maxY = cy;
      if (cx > 0) stack.push(cx - 1, cy);
      if (cx < w - 1) stack.push(cx + 1, cy);
      if (cy > 0) stack.push(cx, cy - 1);
      if (cy < h - 1) stack.push(cx, cy + 1);
    }
  } else {
    for (let i = 0; i < w * h; i++) {
      if (matches(i * 4)) {
        mask[i] = 255;
        const x = i % w;
        const y = (i - x) / w;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (minX <= maxX && minY <= maxY) {
    if (fillWithBackground) {
      inpaintRegionInImageData(d, w, h, mask, minX, minY, maxX, maxY);
    } else {
      for (let i = 0; i < w * h; i++) {
        if (mask[i] > 0) d[i * 4 + 3] = 0;
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
  if (!blob) return bytes;
  return new Uint8Array(await blob.arrayBuffer());
}

export type MaskShapeType = 'circle' | 'rect' | 'rounded' | 'heart' | 'star' | 'polygon';

function traceMaskPath(ctx: CanvasRenderingContext2D, w: number, h: number, shape: MaskShapeType) {
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.min(w, h) / 2;
  ctx.beginPath();

  if (shape === 'circle') {
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
  } else if (shape === 'rect') {
    ctx.rect(0, 0, w, h);
  } else if (shape === 'rounded') {
    const rad = Math.min(w, h) * 0.18;
    if (ctx.roundRect) ctx.roundRect(0, 0, w, h, rad);
    else ctx.rect(0, 0, w, h);
  } else if (shape === 'heart') {
    const s = Math.min(w, h) * 0.44;
    ctx.moveTo(cx, cy + s * 0.85);
    ctx.bezierCurveTo(cx - s * 1.25, cy + s * 0.1, cx - s * 1.05, cy - s * 0.9, cx, cy - s * 0.3);
    ctx.bezierCurveTo(cx + s * 1.05, cy - s * 0.9, cx + s * 1.25, cy + s * 0.1, cx, cy + s * 0.85);
  } else if (shape === 'star') {
    const spikes = 5;
    const outerR = r * 0.95;
    const innerR = r * 0.42;
    for (let i = 0; i < spikes * 2; i++) {
      const rad = i % 2 === 0 ? outerR : innerR;
      const ang = (i * Math.PI) / spikes - Math.PI / 2;
      const px = cx + Math.cos(ang) * rad;
      const py = cy + Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
  } else {
    const sides = 6;
    for (let i = 0; i < sides; i++) {
      const ang = (Math.PI * 2 * i) / sides - Math.PI / 2;
      const px = cx + r * 0.95 * Math.cos(ang);
      const py = cy + r * 0.95 * Math.sin(ang);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
  }
  ctx.closePath();
}

export async function createShapeMatteBytes(
  w: number,
  h: number,
  shape: MaskShapeType,
  invert = false
): Promise<Uint8Array> {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  if (invert) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'destination-out';
    traceMaskPath(ctx, w, h, shape);
    ctx.fill();
  } else {
    ctx.fillStyle = '#ffffff';
    traceMaskPath(ctx, w, h, shape);
    ctx.fill();
  }

  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
  if (!blob) return new Uint8Array();
  return new Uint8Array(await blob.arrayBuffer());
}

export async function applyShapeMaskToBytes(
  bytes: Uint8Array,
  shape: MaskShapeType,
  invert = false
): Promise<Uint8Array> {
  const { w, h } = await getImageDimensionsFromBytes(bytes);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
  const img = await new Promise<HTMLImageElement>((res) => {
    const i = new Image();
    i.onload = () => res(i);
    i.src = url;
  });
  URL.revokeObjectURL(url);

  ctx.drawImage(img, 0, 0, w, h);
  ctx.globalCompositeOperation = invert ? 'destination-out' : 'destination-in';
  traceMaskPath(ctx, w, h, shape);
  ctx.fill();

  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
  if (!blob) return bytes;
  return new Uint8Array(await blob.arrayBuffer());
}

export async function bakeMatteIntoImageBytes(
  imageBytes: Uint8Array,
  matteBytes: Uint8Array
): Promise<Uint8Array> {
  const { w, h } = await getImageDimensionsFromBytes(imageBytes);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const load = (b: Uint8Array) =>
    new Promise<HTMLImageElement>((res) => {
      const u = URL.createObjectURL(new Blob([b], { type: 'image/png' }));
      const im = new Image();
      im.onload = () => {
        URL.revokeObjectURL(u);
        res(im);
      };
      im.src = u;
    });

  const [img, matte] = await Promise.all([load(imageBytes), load(matteBytes)]);
  ctx.drawImage(img, 0, 0, w, h);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(matte, 0, 0, w, h);

  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
  if (!blob) return imageBytes;
  return new Uint8Array(await blob.arrayBuffer());
}

export async function applyColorAdjustmentsToBytes(
  bytes: Uint8Array,
  adj: LayerColorAdjustment
): Promise<Uint8Array> {
  const { w, h } = await getImageDimensionsFromBytes(bytes);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
  const img = await new Promise<HTMLImageElement>((res) => {
    const i = new Image();
    i.onload = () => res(i);
    i.src = url;
  });
  URL.revokeObjectURL(url);

  const bPct = 100 + adj.brightness;
  const cPct = 100 + adj.contrast;
  const sPct = 100 + adj.saturation;
  ctx.filter = `brightness(${bPct}%) contrast(${cPct}%) saturate(${sPct}%) hue-rotate(${adj.hue}deg)`;
  ctx.drawImage(img, 0, 0, w, h);
  ctx.filter = 'none';

  if (adj.tintStrength > 0 || adj.gradEnabled) {
    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    const tr = parseInt(adj.tintHex.slice(1, 3), 16) || 255;
    const tg = parseInt(adj.tintHex.slice(3, 5), 16) || 255;
    const tb = parseInt(adj.tintHex.slice(5, 7), 16) || 255;
    const ts = Math.max(0, Math.min(1, adj.tintStrength / 100));

    const r1 = parseInt(adj.gradC1.slice(1, 3), 16) || 0;
    const g1 = parseInt(adj.gradC1.slice(3, 5), 16) || 0;
    const b1 = parseInt(adj.gradC1.slice(5, 7), 16) || 255;
    const r2 = parseInt(adj.gradC2.slice(1, 3), 16) || 255;
    const g2 = parseInt(adj.gradC2.slice(3, 5), 16) || 0;
    const b2 = parseInt(adj.gradC2.slice(5, 7), 16) || 128;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (data[i + 3] === 0) continue;
        let r = data[i];
        let g = data[i + 1];
        let b = data[i + 2];

        if (ts > 0) {
          r = r * (1 - ts) + ((r * tr) / 255) * ts;
          g = g * (1 - ts) + ((g * tg) / 255) * ts;
          b = b * (1 - ts) + ((b * tb) / 255) * ts;
        }
        if (adj.gradEnabled) {
          const t = x / Math.max(1, w - 1);
          const gr = (1 - t) * r1 + t * r2;
          const gg = (1 - t) * g1 + t * g2;
          const gb = (1 - t) * b1 + t * b2;
          r = (r * gr) / 255;
          g = (g * gg) / 255;
          b = (b * gb) / 255;
        }

        data[i] = Math.min(255, Math.max(0, Math.round(r)));
        data[i + 1] = Math.min(255, Math.max(0, Math.round(g)));
        data[i + 2] = Math.min(255, Math.max(0, Math.round(b)));
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
  if (!blob) return bytes;
  return new Uint8Array(await blob.arrayBuffer());
}

export interface TextLayerOptions {
  text: string;
  width: number;
  height: number;
  fontSize: number;
  fontFamily: string;
  color: string;
  strokeColor: string;
  strokeWidth: number;
  shadowBlur: number;
  shadowColor: string;
  is3D: boolean;
  depth3D: number;
  gradient: boolean;
  gradC1: string;
  gradC2: string;
}

export async function renderTextLayerPNG(opts: TextLayerOptions): Promise<Uint8Array> {
  const c = document.createElement('canvas');
  c.width = Math.max(16, opts.width);
  c.height = Math.max(16, opts.height);
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.font = `900 ${opts.fontSize}px ${opts.fontFamily || 'sans-serif'}`;

  const cx = c.width / 2;
  const cy = c.height / 2;

  if (opts.is3D) {
    const depth = Math.max(2, opts.depth3D || 6);
    for (let i = depth; i >= 1; i--) {
      ctx.fillStyle = `rgba(0,0,0,${0.12 + i / (depth * 8)})`;
      ctx.fillText(opts.text, cx + i, cy + i);
    }
  }

  if (opts.shadowBlur > 0) {
    ctx.shadowColor = opts.shadowColor || 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = opts.shadowBlur;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 2;
  }

  if (opts.gradient) {
    const grad = ctx.createLinearGradient(0, cy - opts.fontSize * 0.5, 0, cy + opts.fontSize * 0.5);
    grad.addColorStop(0, opts.gradC1);
    grad.addColorStop(1, opts.gradC2);
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = opts.color;
  }

  ctx.fillText(opts.text, cx, cy);
  ctx.shadowBlur = 0;

  if (opts.strokeWidth > 0) {
    ctx.lineWidth = opts.strokeWidth;
    ctx.strokeStyle = opts.strokeColor;
    ctx.strokeText(opts.text, cx, cy);
  }

  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
  if (!blob) return new Uint8Array();
  return new Uint8Array(await blob.arrayBuffer());
}

let sharedMatteCanvas: HTMLCanvasElement | null = null;

function getSharedMatteCanvas(w: number, h: number): HTMLCanvasElement {
  if (!sharedMatteCanvas) {
    sharedMatteCanvas = document.createElement('canvas');
  }
  if (sharedMatteCanvas.width !== w) sharedMatteCanvas.width = w;
  if (sharedMatteCanvas.height !== h) sharedMatteCanvas.height = h;
  return sharedMatteCanvas;
}

/**
 * Maps a composition-space point into a layer's natural image pixel
 * coordinates (inverse of the layer's layout+transform at frameIdx).
 * Used to apply brush/magic-erase strokes to multiple layers at once.
 */
export function compPointToLayerImagePoint(
  movie: SVGAMovieEntity,
  imageElements: Record<string, HTMLImageElement>,
  layerIdx: number,
  frameIdx: number,
  cx: number,
  cy: number
): { x: number; y: number } | null {
  const sprite = movie.sprites[layerIdx];
  const sf = sprite?.frames[frameIdx];
  const img = sprite?.imageKey ? imageElements[sprite.imageKey] : undefined;
  if (!sf || !img) return null;

  const tf = sf.transform || { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
  const layout = sf.layout || { x: 0, y: 0, width: img.naturalWidth, height: img.naturalHeight };
  const a = tf.a ?? 1;
  const b = tf.b ?? 0;
  const c = tf.c ?? 0;
  const d = tf.d ?? 1;
  const tx = tf.tx ?? 0;
  const ty = tf.ty ?? 0;
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-6) return null;

  const dx = cx - tx;
  const dy = cy - ty;
  const localX = (d * dx - c * dy) / det;
  const localY = (-b * dx + a * dy) / det;

  const lw = Math.max(1, layout.width || img.naturalWidth);
  const lh = Math.max(1, layout.height || img.naturalHeight);
  return {
    x: ((localX - (layout.x ?? 0)) / lw) * img.naturalWidth,
    y: ((localY - (layout.y ?? 0)) / lh) * img.naturalHeight,
  };
}

/**
 * Ratio of image pixels per composition pixel for a layer - used to keep
 * brush radius visually consistent when applying strokes to all layers.
 */
export function layerImageScaleRatio(
  movie: SVGAMovieEntity,
  imageElements: Record<string, HTMLImageElement>,
  layerIdx: number,
  frameIdx: number
): number {
  const sprite = movie.sprites[layerIdx];
  const sf = sprite?.frames[frameIdx];
  const img = sprite?.imageKey ? imageElements[sprite.imageKey] : undefined;
  if (!sf || !img) return 1;
  const layout = sf.layout || { width: img.naturalWidth, height: img.naturalHeight };
  const sx = img.naturalWidth / Math.max(1, layout.width || img.naturalWidth);
  const sy = img.naturalHeight / Math.max(1, layout.height || img.naturalHeight);
  return (sx + sy) / 2;
}

/**
 * Converts a composition-space point into the layer's LOCAL (pre-transform)
 * coordinate space - the space anchor points live in. Inverse of the frame's
 * affine transform only (layout/image mapping NOT applied).
 */
export function compPointToLayerLocalPoint(
  movie: SVGAMovieEntity,
  layerIdx: number,
  frameIdx: number,
  cx: number,
  cy: number
): { x: number; y: number } | null {
  const sprite = movie.sprites[layerIdx];
  const sf = sprite?.frames[frameIdx];
  if (!sf) return null;
  const tf = sf.transform || { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
  const a = tf.a ?? 1;
  const b = tf.b ?? 0;
  const c = tf.c ?? 0;
  const d = tf.d ?? 1;
  const tx = tf.tx ?? 0;
  const ty = tf.ty ?? 0;
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-6) return null;
  const dx = cx - tx;
  const dy = cy - ty;
  return {
    x: (d * dx - c * dy) / det,
    y: (-b * dx + a * dy) / det,
  };
}

/** Applies a frame's affine transform to a local-space point → comp coords. */
export function layerLocalPointToComp(
  frame: any,
  lx: number,
  ly: number
): { x: number; y: number } {
  const tf = frame?.transform || { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
  const a = tf.a ?? 1;
  const b = tf.b ?? 0;
  const c = tf.c ?? 0;
  const d = tf.d ?? 1;
  const tx = tf.tx ?? 0;
  const ty = tf.ty ?? 0;
  return { x: a * lx + c * ly + tx, y: b * lx + d * ly + ty };
}

/**
 * composeFrameTransform + anchor compensation: when the patch changes
 * rotation/scale and the layer has an anchorLocal, the transform's tx/ty is
 * adjusted so the anchor's comp position stays fixed - i.e. rotation and
 * scaling pivot around the anchor point like After Effects.
 */
export function composeFrameTransformAnchored(
  existingFrame: any,
  next: Partial<DecomposedTransform>,
  anchorLocal: { x: number; y: number } | null | undefined,
  fallbackW = 100,
  fallbackH = 100
): any {
  const hasPivotChange =
    next.rotation !== undefined || next.scaleX !== undefined || next.scaleY !== undefined;
  if (!anchorLocal || !hasPivotChange || !existingFrame?.transform) {
    return composeFrameTransform(existingFrame, next, fallbackW, fallbackH);
  }

  const anchorBefore = layerLocalPointToComp(existingFrame, anchorLocal.x, anchorLocal.y);
  const composed = composeFrameTransform(existingFrame, next, fallbackW, fallbackH);
  const anchorAfter = layerLocalPointToComp(composed, anchorLocal.x, anchorLocal.y);

  if (composed.transform) {
    composed.transform.tx = (composed.transform.tx ?? 0) + (anchorBefore.x - anchorAfter.x);
    composed.transform.ty = (composed.transform.ty ?? 0) + (anchorBefore.y - anchorAfter.y);
  }
  return composed;
}

/**
 * Renders a single frame of an SVGAMovieEntity onto a 2D canvas, respecting visibility/solo/mattes & optional VAPX tag preview.
 */
export function renderStudioFrameToCanvas(
  ctx: CanvasRenderingContext2D,
  movie: SVGAMovieEntity,
  layerMetas: StudioLayerMeta[],
  imageElements: Record<string, HTMLImageElement>,
  frameIdx: number,
  vapxTags: VAPXTagItem[] = [],
  renderTags = false
) {
  const w = movie.params.viewBoxWidth || 500;
  const h = movie.params.viewBoxHeight || 500;
  ctx.clearRect(0, 0, w, h);

  const anySolo = layerMetas.some((m) => m.solo && m.visible);

  for (let i = 0; i < movie.sprites.length; i++) {
    const sprite = movie.sprites[i];
    const meta = layerMetas[i];
    if (meta) {
      if (!meta.visible) continue;
      if (anySolo && !meta.solo) continue;
    }

    const img = sprite.imageKey ? imageElements[sprite.imageKey] : undefined;
    if (!img) continue;

    const sf = sprite.frames[frameIdx];
    if (!sf || (sf.alpha ?? 0) <= 0.001) continue;

    const layout = sf.layout || { x: 0, y: 0, width: img.naturalWidth || w, height: img.naturalHeight || h };
    const tf = sf.transform || { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };

    if (sprite.matteKey && imageElements[sprite.matteKey]) {
      const off = getSharedMatteCanvas(w, h);
      const octx = off.getContext('2d')!;
      octx.globalCompositeOperation = 'source-over';
      octx.clearRect(0, 0, w, h);
      octx.save();
      octx.globalAlpha = sf.alpha ?? 1;
      octx.transform(tf.a ?? 1, tf.b ?? 0, tf.c ?? 0, tf.d ?? 1, tf.tx ?? 0, tf.ty ?? 0);
      octx.drawImage(img, layout.x ?? 0, layout.y ?? 0, layout.width || w, layout.height || h);
      octx.restore();

      octx.globalCompositeOperation = 'destination-in';
      octx.save();
      octx.transform(tf.a ?? 1, tf.b ?? 0, tf.c ?? 0, tf.d ?? 1, tf.tx ?? 0, tf.ty ?? 0);
      octx.drawImage(imageElements[sprite.matteKey], layout.x ?? 0, layout.y ?? 0, layout.width || w, layout.height || h);
      octx.restore();
      octx.globalCompositeOperation = 'source-over';

      ctx.drawImage(off, 0, 0);
    } else {
      ctx.save();
      ctx.globalAlpha = sf.alpha ?? 1;
      ctx.transform(tf.a ?? 1, tf.b ?? 0, tf.c ?? 0, tf.d ?? 1, tf.tx ?? 0, tf.ty ?? 0);
      ctx.drawImage(img, layout.x ?? 0, layout.y ?? 0, layout.width || w, layout.height || h);
      ctx.restore();
    }
  }

  if (renderTags && vapxTags.length > 0) {
    for (const tag of vapxTags) {
      if (!tag.visible) continue;
      if (frameIdx < tag.startFrame || frameIdx > tag.endFrame) continue;
      const [rx, ry, rw, rh] = tag.frameRect;
      ctx.save();
      if (tag.type === 'txt') {
        const fs = Math.max(12, Math.round(rh * 0.52));
        ctx.font = `${tag.style === 'b' ? 'bold' : 'normal'} ${fs}px sans-serif`;
        ctx.fillStyle = tag.color || '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tag.sampleText || tag.tag, rx + rw / 2, ry + rh / 2, rw);
      }
      ctx.restore();
    }
  }
}

/**
 * Flattens the whole composition (all visible layers + baked VAPX tags) into
 * a single-layer SVGAMovieEntity: one sprite whose frames are full-frame PNGs.
 * The result is universally compatible - every SVGA player renders it and the
 * ZIP container compresses the PNGs efficiently without corrupting timing.
 */
export async function flattenStudioMovie(
  movie: SVGAMovieEntity,
  layerMetas: StudioLayerMeta[],
  vapxTags: VAPXTagItem[] = [],
  onProgress?: (p: number, msg: string) => void
): Promise<SVGAMovieEntity> {
  const w = movie.params.viewBoxWidth || 500;
  const h = movie.params.viewBoxHeight || 500;
  const fps = movie.params.fps || 24;
  const totalFrames = Math.max(1, movie.params.frames || 1);

  // Decode all source images once
  const imageElements: Record<string, HTMLImageElement> = {};
  for (const key of Object.keys(movie.images)) {
    const url = URL.createObjectURL(new Blob([movie.images[key]], { type: 'image/png' }));
    imageElements[key] = await new Promise<HTMLImageElement>((res, rej) => {
      const im = new Image();
      im.onload = () => { URL.revokeObjectURL(url); res(im); };
      im.onerror = () => { URL.revokeObjectURL(url); rej(new Error(`Failed to decode image ${key}`)); };
      im.src = url;
    });
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const images: Record<string, Uint8Array> = {};
  const makeFrame = (alpha: number) => ({
    alpha,
    layout: { x: 0, y: 0, width: w, height: h },
    transform: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 },
    clipPath: '',
    shapes: [],
  });

  // In SVGA each sprite binds ONE imageKey, so a flattened full-frame
  // animation needs one sprite per frame image (same layout compileSVGA
  // uses): sprite f is visible only at timeline index f.
  const sprites: SVGAMovieEntity['sprites'] = [];

  for (let f = 0; f < totalFrames; f++) {
    onProgress?.(Math.round((f / totalFrames) * 90), `تسطيح الإطار ${f + 1}/${totalFrames}...`);
    renderStudioFrameToCanvas(ctx, movie, layerMetas, imageElements, f, vapxTags, vapxTags.length > 0);
    const blob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), 'image/png'));
    const buf = await blob.arrayBuffer();
    const key = `img_${String(f).padStart(4, '0')}`;
    images[key] = new Uint8Array(buf);

    const sf: SVGAMovieEntity['sprites'][number]['frames'] = [];
    for (let k = 0; k < totalFrames; k++) {
      sf.push(makeFrame(k === f ? 1 : 0));
    }
    sprites.push({ imageKey: key, frames: sf } as any);

    // periodic GC breather
    if (f % 20 === 19) await new Promise((r) => setTimeout(r, 0));
  }
  onProgress?.(95, 'finalizing...');

  return {
    version: '2.0',
    params: { viewBoxWidth: w, viewBoxHeight: h, fps, frames: totalFrames },
    images,
    sprites,
    audios: movie.audios || [],
  };
}

/**
 * Flattens the composition and exports it as an official-style SVGA ZIP
 * (movie.binary + movie.spec + per-frame PNGs) - the same layout the
 * After Effects SVGA plugin produces.
 */
export async function exportStudioSVGAFlattened(
  movie: SVGAMovieEntity,
  layerMetas: StudioLayerMeta[],
  vapxTags: VAPXTagItem[],
  includeHidden = false,
  onProgress?: (p: number, msg: string) => void
): Promise<Blob> {
  // When hidden layers should be included we keep them visible during flatten
  const metas = includeHidden
    ? layerMetas.map((m) => ({ ...m, visible: true }))
    : layerMetas;
  const flat = await flattenStudioMovie(movie, metas, vapxTags, onProgress);
  return encodeSVGAZip(flat);
}

/**
 * Exports a real SVGA 2.0 (zlib Protobuf) or SVGA ZIP package respecting hidden layers.
 */
export async function exportStudioSVGA(
  movie: SVGAMovieEntity,
  layerMetas: StudioLayerMeta[],
  format: 'svga2' | 'svgazip' = 'svga2',
  includeHidden = false
): Promise<Blob> {
  const activeSprites = movie.sprites.filter((_, idx) => {
    if (includeHidden) return true;
    const meta = layerMetas[idx];
    return !meta || meta.visible;
  });

  const usedKeys = new Set<string>();
  activeSprites.forEach((s) => {
    if (s.imageKey) usedKeys.add(s.imageKey);
    if (s.matteKey) usedKeys.add(s.matteKey);
  });

  const finalImages: Record<string, Uint8Array> = {};
  for (const k of Array.from(usedKeys)) {
    if (movie.images[k]) finalImages[k] = movie.images[k];
  }

  const exportMovie: SVGAMovieEntity = finalizeSVGAForExport({
    ...movie,
    images: finalImages,
    sprites: activeSprites,
  });

  return format === 'svga2' ? encodeSVGA(exportMovie) : encodeSVGAZip(exportMovie);
}

/**
 * Renders the Studio composition frames, encodes VAP MP4 via FFmpeg WASM, and injects `vapc` box (with VAPX `src` & `frame` tags if any!).
 */
export async function exportStudioVAP(
  movie: SVGAMovieEntity,
  layerMetas: StudioLayerMeta[],
  vapxTags: VAPXTagItem[],
  options: {
    version: '0.5' | '1.0';
    codec: 'h264' | 'h265';
    qualityMode: 'crf' | 'bitrate';
    crf: number;
    bitrate: number;
    alphaScale: 0.5 | 1;
    audioBlob?: Blob | null;
    onProgress?: (p: number, msg: string) => void;
  }
) {
  const w = movie.params.viewBoxWidth || 500;
  const h = movie.params.viewBoxHeight || 500;
  const fps = movie.params.fps || 24;
  const totalFrames = Math.max(1, movie.params.frames || 1);

  // Preload HTMLImageElement map
  const imageElements: Record<string, HTMLImageElement> = {};
  const keys = Object.keys(movie.images);
  for (const key of keys) {
    const url = URL.createObjectURL(new Blob([movie.images[key]], { type: 'image/png' }));
    imageElements[key] = await new Promise<HTMLImageElement>((res, rej) => {
      const im = new Image();
      im.onload = () => {
        URL.revokeObjectURL(url);
        res(im);
      };
      im.onerror = () => {
        URL.revokeObjectURL(url);
        rej(new Error(`Failed to decode image ${key}`));
      };
      im.src = url;
    });
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const extractedFrames: ExtractedFrame[] = [];
  for (let f = 0; f < totalFrames; f++) {
    options.onProgress?.(Math.round((f / totalFrames) * 25), `تصيير الإطار ${f + 1}/${totalFrames}...`);
    renderStudioFrameToCanvas(ctx, movie, layerMetas, imageElements, f, vapxTags, false);
    const blob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), 'image/png'));
    const url = URL.createObjectURL(blob);
    extractedFrames.push({
      index: f,
      width: w,
      height: h,
      left: 0,
      top: 0,
      delay: 1000 / fps,
      disposeOp: 0,
      blendOp: 0,
      blob,
      url,
    });
  }

  try {
    const vapResult = await convertAPNGToVAP(extractedFrames, {
      width: w,
      height: h,
      fps,
      version: options.version,
      alphaScale: options.alphaScale,
      codec: options.codec,
      qualityMode: options.qualityMode,
      crf: options.crf,
      bitrate: options.bitrate,
      audioBlob: options.audioBlob || undefined,
      onProgress: (p, msg) => options.onProgress?.(25 + Math.round(p * 0.7), msg),
    });

    // If VAPX tags exist, inject isVapx=1, src, and frame arrays into configJson & re-embed vapc box!
    if (vapxTags.length > 0) {
      const enrichedConfig = JSON.parse(JSON.stringify(vapResult.configJson));
      if (options.version === '0.5' && enrichedConfig.info) {
        enrichedConfig.info.isVapx = 1;
        enrichedConfig.src = vapxTags.map((t, idx) => ({
          srcId: idx + 1,
          srcTag: t.tag,
          srcType: t.type,
          fitType: t.fitType,
          color: t.color,
          style: t.style,
          w: Math.round(t.frameRect[2]),
          h: Math.round(t.frameRect[3]),
        }));

        const frameEntries: any[] = [];
        for (let f = 0; f < totalFrames; f++) {
          const objs: any[] = [];
          vapxTags.forEach((t, idx) => {
            if (t.visible && f >= t.startFrame && f <= t.endFrame) {
              const obj: any = {
                srcId: idx + 1,
                z: idx,
                frame: t.frameRect.map((n) => Math.round(n)),
                mt: 0,
              };
              if (t.maskRect) {
                obj.mFrame = t.maskRect.map((n) => Math.round(n));
              }
              objs.push(obj);
            }
          });
          if (objs.length > 0) {
            frameEntries.push({ i: f, obj: objs });
          }
        }
        enrichedConfig.frame = frameEntries;
      } else {
        enrichedConfig.resources = vapxTags.map((t) => ({
          tag: t.tag,
          type: t.type,
          fitType: t.fitType,
          color: t.color,
          w: Math.round(t.frameRect[2]),
          h: Math.round(t.frameRect[3]),
          frame: t.frameRect.map((n) => Math.round(n)),
        }));
      }

      // Replace trailing vapc box cleanly
      const oldBuf = await vapResult.videoBlob.arrayBuffer();
      const stripped = stripTrailingVapcBox(new Uint8Array(oldBuf));
      const newBlob = embedVAPCIntoUint8(stripped, enrichedConfig);
      vapResult.videoBlob = newBlob;
      vapResult.configJson = enrichedConfig;
      vapResult.size = newBlob.size;
    }

    return vapResult;
  } finally {
    extractedFrames.forEach((f) => URL.revokeObjectURL(f.url));
  }
}

function stripTrailingVapcBox(arr: Uint8Array): Uint8Array {
  let offset = 0;
  let lastGoodEnd = arr.length;
  while (offset < arr.length - 8) {
    const size =
      ((arr[offset] << 24) |
        (arr[offset + 1] << 16) |
        (arr[offset + 2] << 8) |
        arr[offset + 3]) >>>
      0;
    const type = String.fromCharCode(arr[offset + 4], arr[offset + 5], arr[offset + 6], arr[offset + 7]);
    if (type === 'vapc') {
      lastGoodEnd = offset;
      break;
    }
    if (size === 0) break;
    offset += size;
  }
  return arr.slice(0, lastGoodEnd);
}

function embedVAPCIntoUint8(originalUint8: Uint8Array, configJson: any): Blob {
  const configBytes = new TextEncoder().encode(JSON.stringify(configJson));
  const vapcBoxSize = 8 + configBytes.length;
  const combinedBuffer = new ArrayBuffer(originalUint8.length + vapcBoxSize);
  const combinedView = new Uint8Array(combinedBuffer);
  combinedView.set(originalUint8, 0);

  const view = new DataView(combinedBuffer, originalUint8.length, vapcBoxSize);
  view.setUint32(0, vapcBoxSize, false);
  view.setUint8(4, 'v'.charCodeAt(0));
  view.setUint8(5, 'a'.charCodeAt(0));
  view.setUint8(6, 'p'.charCodeAt(0));
  view.setUint8(7, 'c'.charCodeAt(0));
  new Uint8Array(combinedBuffer, originalUint8.length + 8).set(configBytes);

  return new Blob([combinedBuffer], { type: 'video/mp4' });
}

/**
 * Exports an After Effects Project package (images + project_data.json + import_ae.jsx).
 */
export async function exportStudioAEProject(
  movie: SVGAMovieEntity,
  layerMetas: StudioLayerMeta[]
): Promise<Blob> {
  const zip = new JSZip();
  const usedKeys = new Set<string>();
  const activeSprites = movie.sprites.filter((_, idx) => !layerMetas[idx] || layerMetas[idx].visible);
  activeSprites.forEach((s) => {
    if (s.imageKey) usedKeys.add(s.imageKey);
    if (s.matteKey) usedKeys.add(s.matteKey);
  });

  const renameMap: Record<string, string> = {};
  const takenNames = new Set<string>();
  const makeSafePngName = (raw: string) => {
    const base0 = (raw || 'img').split(/[\\/]/).pop() || 'img';
    const base1 = base0.replace(/[^a-zA-Z0-9._-]/g, '_');
    let base = base1.toLowerCase().endsWith('.png') ? base1 : `${base1}.png`;
    let n = 1;
    const stem = base.replace(/\.png$/i, '');
    while (takenNames.has(base)) base = `${stem}_${n++}.png`;
    takenNames.add(base);
    return base;
  };

  const imagesFolder = zip.folder('images')!;
  for (const k of Object.keys(movie.images)) {
    if (usedKeys.has(k)) {
      const safeName = makeSafePngName(k);
      renameMap[k] = safeName;
      imagesFolder.file(safeName, movie.images[k]);
    }
  }

  const aeData = {
    version: movie.version,
    width: movie.params.viewBoxWidth,
    height: movie.params.viewBoxHeight,
    fps: movie.params.fps,
    totalFrames: movie.params.frames,
    sprites: activeSprites.map((s) => ({
      imageKey: s.imageKey ? renameMap[s.imageKey] : null,
      matteKey: s.matteKey ? renameMap[s.matteKey] : null,
      frames: s.frames,
    })),
  };

  zip.file('project_data.json', JSON.stringify(aeData, null, 2));

  const jsxImporter = `{
  function importStudioSVGA() {
    app.beginUndoGroup('Import Studio SVGA');
    var scriptFile = new File($.fileName);
    var baseFolder = scriptFile.parent;
    if (!baseFolder || !baseFolder.exists) baseFolder = Folder.selectDialog('Select Folder with project_data.json');
    if (!baseFolder) return;
    var jsonFile = new File(baseFolder.fsName + "/project_data.json");
    if (!jsonFile.exists) { alert("project_data.json not found!"); return; }
    jsonFile.open('r');
    var jsonContent = jsonFile.read();
    jsonFile.close();
    var data = eval('(' + jsonContent + ')');
    var comp = app.project.items.addComp("Studio_Comp_" + Math.floor(Math.random()*1000), data.width, data.height, 1.0, Math.max(1, data.totalFrames)/data.fps, data.fps);
    comp.openInViewer();
    var imagesPath = baseFolder.fsName + "/images";
    var footageMap = {};
    function importImg(fname) {
      if (!fname) return null;
      if (footageMap[fname]) return footageMap[fname];
      var f = new File(imagesPath + "/" + fname);
      if (f.exists) {
        var item = app.project.importFile(new ImportOptions(f));
        footageMap[fname] = item;
        return item;
      }
      return null;
    }
    function applyAnimation(layer, frames, srcW, srcH) {
      layer.anchorPoint.setValue([0,0]);
      if (!frames || frames.length === 0) return;
      for (var i = 0; i < frames.length; i++) {
        var fr = frames[i];
        if (!fr) continue;
        var t = i / data.fps;
        layer.opacity.setValueAtTime(t, (fr.alpha !== undefined ? fr.alpha : 1) * 100);
        var layout = fr.layout || {x:0, y:0, width:srcW, height:srcH};
        var tf = fr.transform || {a:1, b:0, c:0, d:1, tx:0, ty:0};
        var matSx = Math.sqrt(tf.a * tf.a + tf.b * tf.b);
        var matSy = Math.sqrt(tf.c * tf.c + tf.d * tf.d);
        layer.scale.setValueAtTime(t, [matSx * (layout.width / Math.max(1, srcW)) * 100, matSy * (layout.height / Math.max(1, srcH)) * 100]);
        layer.rotation.setValueAtTime(t, Math.atan2(tf.b, tf.a) * (180 / Math.PI));
        layer.position.setValueAtTime(t, [layout.x + tf.tx, layout.y + tf.ty]);
      }
    }
    for (var i = 0; i < data.sprites.length; i++) {
      var sp = data.sprites[i];
      if (!sp.imageKey) continue;
      var footage = importImg(sp.imageKey);
      if (!footage) continue;
      var layer = comp.layers.add(footage);
      layer.name = (i+1) + "_" + sp.imageKey;
      layer.moveToEnd();
      applyAnimation(layer, sp.frames, footage.width, footage.height);
      if (sp.matteKey) {
        var mf = importImg(sp.matteKey);
        if (mf) {
          var ml = comp.layers.add(mf);
          ml.name = "Matte_" + layer.name;
          ml.moveBefore(layer);
          applyAnimation(ml, sp.frames, mf.width, mf.height);
          try { layer.setTrackMatte(ml, TrackMatteType.ALPHA); } catch(e) { layer.trackMatteType = TrackMatteType.ALPHA; }
        }
      }
    }
    app.endUndoGroup();
    alert("Imported successfully!");
  }
  importStudioSVGA();
}`;

  zip.file('import_ae.jsx', jsxImporter);
  return await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 9 } });
}
