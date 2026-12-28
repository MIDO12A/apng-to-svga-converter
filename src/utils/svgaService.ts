
import { SVGAMovieEntity } from '../types';
import protobuf from 'protobufjs';
import pako from 'pako';
import JSZip from 'jszip';
import LibImageQuant from '@fe-daily/libimagequant-wasm';

let movieEntity: any;

let quantizer: LibImageQuant | null = null;

async function getQuantizer(): Promise<LibImageQuant> {
  if (!quantizer) {
    quantizer = new LibImageQuant();
  }
  return quantizer;
}

export const initProtobuf = async () => {
  if (movieEntity) return movieEntity;
  
  const root = new protobuf.Root();
  
  const MovieParams = new protobuf.Type("MovieParams")
    .add(new protobuf.Field("viewBoxWidth", 1, "float"))
    .add(new protobuf.Field("viewBoxHeight", 2, "float"))
    .add(new protobuf.Field("fps", 3, "int32"))
    .add(new protobuf.Field("frames", 4, "int32"));

  const Transform = new protobuf.Type("Transform")
    .add(new protobuf.Field("a", 1, "float")).add(new protobuf.Field("b", 2, "float"))
    .add(new protobuf.Field("c", 3, "float")).add(new protobuf.Field("d", 4, "float"))
    .add(new protobuf.Field("tx", 5, "float")).add(new protobuf.Field("ty", 6, "float"));

  const Layout = new protobuf.Type("Layout")
    .add(new protobuf.Field("x", 1, "float")).add(new protobuf.Field("y", 2, "float"))
    .add(new protobuf.Field("width", 3, "float")).add(new protobuf.Field("height", 4, "float"));

  const AudioEntity = new protobuf.Type("AudioEntity")
    .add(new protobuf.Field("audioKey", 1, "string"))
    .add(new protobuf.Field("startFrame", 2, "int32"))
    .add(new protobuf.Field("endFrame", 3, "int32"))
    .add(new protobuf.Field("startTime", 4, "int32"))
    .add(new protobuf.Field("totalTime", 5, "int32"));

  const ShapeEntity = new protobuf.Type("ShapeEntity")
    .add(new protobuf.Field("type", 1, "int32"))
    .add(new protobuf.Field("shape", 2, "string"))
    .add(new protobuf.Field("rect", 3, "bytes"))
    .add(new protobuf.Field("ellipse", 4, "bytes"))
    .add(new protobuf.Field("styles", 10, "bytes"))
    .add(new protobuf.Field("transform", 11, "Transform"));

  const FrameEntity = new protobuf.Type("FrameEntity")
    .add(new protobuf.Field("alpha", 1, "float"))
    .add(new protobuf.Field("layout", 2, "Layout"))
    .add(new protobuf.Field("transform", 3, "Transform"))
    .add(new protobuf.Field("clipPath", 4, "string"))
    .add(new protobuf.Field("shapes", 5, "ShapeEntity", "repeated"));

  const SpriteEntity = new protobuf.Type("SpriteEntity")
    .add(new protobuf.Field("imageKey", 1, "string"))
    .add(new protobuf.Field("frames", 2, "FrameEntity", "repeated"))
    .add(new protobuf.Field("matteKey", 3, "string"));

  movieEntity = new protobuf.Type("MovieEntity")
    .add(new protobuf.Field("version", 1, "string"))
    .add(new protobuf.Field("params", 2, "MovieParams"))
    .add(new protobuf.MapField("images", 3, "string", "bytes"))
    .add(new protobuf.Field("sprites", 4, "SpriteEntity", "repeated"))
    .add(new protobuf.Field("audios", 5, "AudioEntity", "repeated"));

  root.add(movieEntity).add(SpriteEntity).add(FrameEntity).add(Layout).add(Transform).add(MovieParams).add(ShapeEntity).add(AudioEntity);
  return movieEntity;
};

export const decodeSVGA = async (buffer: ArrayBuffer | Blob): Promise<SVGAMovieEntity> => {
  if (buffer instanceof Blob) buffer = await buffer.arrayBuffer();
  const uint8 = new Uint8Array(buffer);
  
  let protoData: Uint8Array;
  let zipInstance: any = null;
  let movieSpecJson: any = null;

  const isZip = uint8[0] === 0x50 && uint8[1] === 0x4B;

  if (isZip) {
    zipInstance = await JSZip.loadAsync(buffer);
    const movieBinaryFile = zipInstance.file("movie.binary");
    const movieSpecFile = zipInstance.file("movie.spec");

    if (movieBinaryFile) {
      const raw = await movieBinaryFile.async("uint8array");
      try { protoData = pako.inflate(raw); } catch { protoData = raw; }
    } else if (movieSpecFile) {
      const specText = await movieSpecFile.async("string");
      movieSpecJson = JSON.parse(specText);
      protoData = new Uint8Array(0);
    } else {
      throw new Error("Invalid SVGA ZIP: no movie.binary or movie.spec found");
    }
  } else {
    try {
      protoData = pako.inflate(uint8);
    } catch {
      protoData = uint8;
    }
  }

  const entity = await initProtobuf();
  let decoded: any;
  const images: Record<string, Uint8Array> = {};

  if (protoData.length > 0) {
    decoded = entity.decode(protoData);
    const zipTasks: Array<Promise<void>> = [];

    for (const key in decoded.images) {
      const val = decoded.images[key];
      if (val && val.length > 0 && val.length < 200 && zipInstance) {
        const str = new TextDecoder().decode(val);
        const imgFile = zipInstance.file(str + ".png") || zipInstance.file(str);
        if (imgFile) {
          zipTasks.push(
            imgFile.async("uint8array").then((u8: Uint8Array) => {
              images[key] = u8;
            })
          );
          continue;
        }
      }
      if ((!val || val.length === 0) && zipInstance) {
        const imgFile = zipInstance.file(key + ".png") || zipInstance.file(key);
        if (imgFile) {
          zipTasks.push(
            imgFile.async("uint8array").then((u8: Uint8Array) => {
              images[key] = u8;
            })
          );
          continue;
        }
      }
      images[key] = val instanceof Uint8Array ? val : new Uint8Array(val);
    }

    if (zipTasks.length > 0) {
      await Promise.all(zipTasks);
    }
  }

  if (movieSpecJson) {
    decoded = decoded || { version: movieSpecJson.ver || "2.0", params: {}, sprites: [] };
    if (movieSpecJson.movie) {
      decoded.params = {
        viewBoxWidth: movieSpecJson.movie.viewBox?.width || 0,
        viewBoxHeight: movieSpecJson.movie.viewBox?.height || 0,
        fps: movieSpecJson.movie.fps || 20,
        frames: movieSpecJson.movie.frames || 0,
      };
    }
    if (movieSpecJson.images && zipInstance) {
      const specTasks: Array<Promise<void>> = [];
      for (const key of Object.keys(movieSpecJson.images)) {
        if (!images[key] || images[key].length === 0) {
          const imgFile = zipInstance.file(key + ".png") || zipInstance.file(key);
          if (imgFile) {
            specTasks.push(
              imgFile.async("uint8array").then((u8: Uint8Array) => {
                images[key] = u8;
              })
            );
          }
        }
      }
      if (specTasks.length > 0) await Promise.all(specTasks);
    }
    if (movieSpecJson.sprites) decoded.sprites = movieSpecJson.sprites;
  }

  const audios: any[] = [];
  if (decoded?.audios && Array.isArray(decoded.audios)) {
    for (const audio of decoded.audios) {
      audios.push({
        audioKey: audio.audioKey || "",
        startFrame: audio.startFrame || 0,
        endFrame: audio.endFrame || 0,
        startTime: audio.startTime || 0,
        totalTime: audio.totalTime || 0,
      });
    }
  }
  return { ...decoded, images, audios } as SVGAMovieEntity;
};

export const encodeSVGA = async (data: any): Promise<Blob> => {
  const entity = await initProtobuf();
  const message = entity.create(data);
  const buffer = entity.encode(message).finish();
  // SVGA 2.0 الرسمي (مثل AE plugin): zlib.deflateSync مباشر (بدون ZIP)
  const deflated = pako.deflate(buffer, { level: 9 });
  return new Blob([deflated], { type: 'application/octet-stream' });
};

export const encodeSVGAZip = async (data: any): Promise<Blob> => {
  const entity = await initProtobuf();
  const message = entity.create(data);
  const buffer = entity.encode(message).finish();
  const zip = new JSZip();
  zip.file("movie.binary", buffer);

  const movieSpec: any = {
    version: data.version || "2.0",
    movie: {
      viewBox: {
        width: data.params?.viewBoxWidth || 0,
        height: data.params?.viewBoxHeight || 0,
      },
      fps: data.params?.fps || 20,
      frames: data.params?.frames || 0,
    },
    images: {},
    sprites: (data.sprites || []).map((s: any) => ({
      imageKey: s.imageKey,
      matteKey: s.matteKey || "",
      frames: (s.frames || []).map((f: any) => ({
        alpha: f.alpha ?? 1.0,
        layout: f.layout || { x: 0, y: 0, width: 0, height: 0 },
        transform: f.transform || { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 },
        clipPath: f.clipPath || "",
        shapes: f.shapes || [],
      })),
    })),
  };

  if (data.images) {
    for (const key of Object.keys(data.images)) {
      const val = data.images[key];
      const imgBytes = val instanceof Uint8Array ? val : new Uint8Array(val);
      zip.file(key + ".png", imgBytes);
      movieSpec.images[key] = key;
    }
  }

  if (data.audios && Array.isArray(data.audios) && data.audios.length > 0) {
    movieSpec.audios = data.audios;
  }

  zip.file("movie.spec", JSON.stringify(movieSpec));
  return await zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 9 } });
};
export const finalizeSVGAForExport = (data: SVGAMovieEntity): SVGAMovieEntity => {
  try {
    if (typeof structuredClone === 'function') {
      return structuredClone(data);
    }
  } catch {}
  const cloneImages: Record<string, Uint8Array> = {};
  for (const k in data.images) {
    const v = data.images[k];
    cloneImages[k] = v instanceof Uint8Array ? new Uint8Array(v) : new Uint8Array(v as any);
  }
  return {
    version: data.version,
    params: { ...data.params },
    images: cloneImages,
    sprites: JSON.parse(JSON.stringify(data.sprites)),
    audios: Array.isArray(data.audios) ? [...data.audios] : (data.audios || [])
  } as SVGAMovieEntity;
};

// مقارنة اثنين من frame entities لمعرفة إذا هما متطابقين
function framesEqual(a: any, b: any): boolean {
  if (!a || !b) return a === b;
  if (a.alpha !== b.alpha) return false;
  if (a.clipPath !== b.clipPath) return false;
  const al = a.layout, bl = b.layout;
  if (al && bl) {
    if (al.x !== bl.x || al.y !== bl.y || al.width !== bl.width || al.height !== bl.height) return false;
  } else if (al !== bl) return false;
  const at = a.transform, bt = b.transform;
  if (at && bt) {
    if (at.a !== bt.a || at.b !== bt.b || at.c !== bt.c || at.d !== bt.d || at.tx !== bt.tx || at.ty !== bt.ty) return false;
  } else if (at !== bt) return false;
  return true;
}

export const compressSVGAActual = async (
  original: SVGAMovieEntity, 
  targetFrames: number, 
  imageQuality: number, 
  imageScale: number,
  stripShapes: boolean,
  stripAudios: boolean,
  precision: number, 
  cropTop: number,
  cropBottom: number,
  onProgress: (p: number) => void
): Promise<Blob> => {
  const originalFrames = original.params.frames || 1;
  let target = Math.min(targetFrames, originalFrames);
  const skipRatio = originalFrames / target;
  const scaleFactor = imageScale > 0 ? 1.0 / imageScale : 1.0;

  // ========== المرحلة 1: اختيار الفريمات ==========
  // أولاً نختار الفريمات المتباعدة (زي After Effects)
  const sourceIndices: number[] = [];
  for (let i = 0; i < target; i++) {
    sourceIndices.push(Math.floor(i * skipRatio));
  }

  // ========== المرحلة 2: إزالة الفريمات المكررة ==========
  // نشوف كل sprite ونبني مصفوفة الفريمات
  const round = (v: number) => precision === 0 ? Math.round(v) : parseFloat(v.toFixed(precision));

  // نبني فريمات أولية لكل sprite
  interface TempFrame {
    alpha: number;
    layout: any;
    transform: any;
    clipPath: any;
  }
  const perSpriteFrames: TempFrame[][] = original.sprites.map((sprite) => {
    const frames: TempFrame[] = [];
    for (const si of sourceIndices) {
      const frame = sprite.frames[si];
      if (frame) {
        frames.push({
          alpha: round(frame.alpha || 0),
          layout: frame.layout ? {
            x: round((frame.layout.x || 0) * imageScale),
            y: round(((frame.layout.y || 0) - cropTop) * imageScale),
            width: round((frame.layout.width || 0) * imageScale),
            height: round((frame.layout.height || 0) * imageScale)
          } : null,
          transform: (frame.transform || scaleFactor !== 1) ? {
            a: round((frame.transform?.a || 1) * scaleFactor),
            b: round((frame.transform?.b || 0) * scaleFactor),
            c: round((frame.transform?.c || 0) * scaleFactor),
            d: round((frame.transform?.d || 1) * scaleFactor),
            tx: round(frame.transform?.tx || 0),
            ty: round((frame.transform?.ty || 0) - cropTop)
          } : null,
          clipPath: frame.clipPath
        });
      }
    }
    // تأكد أن عدد الفريمات = target
    while (frames.length < target) {
      frames.push({ alpha: 0, layout: null, transform: null, clipPath: null });
    }
    return frames;
  });

  // نشوف أي الفريمات مكررة عبر كل sprites
  const keepFrame = new Array(target).fill(true);
  if (target > 1) {
    for (let i = 1; i < target; i++) {
      let isDuplicate = true;
      for (let s = 0; s < perSpriteFrames.length; s++) {
        if (!framesEqual(perSpriteFrames[s][i], perSpriteFrames[s][i - 1])) {
          isDuplicate = false;
          break;
        }
      }
      keepFrame[i] = !isDuplicate;
    }
  }

  // بناء قائمة الفريمات المحتفظ بها
  const keptIndices: number[] = [];
  for (let i = 0; i < target; i++) {
    if (keepFrame[i]) keptIndices.push(i);
  }
  const newTarget = keptIndices.length;

  // ========== المرحلة 3: بناء sprites جديدة بدون مكررات وبدون sprites فارغة ==========
  const usedImages = new Set<string>();
  const processedSprites: any[] = [];

  for (let s = 0; s < perSpriteFrames.length; s++) {
    const sprite = original.sprites[s];
    const frames = perSpriteFrames[s];
    const newFrames = keptIndices.map((i, idx) => {
      const srcFrameIdx = keptIndices[idx];
      const srcFrame = sprite.frames[srcFrameIdx];
      return {
        ...frames[idx],
        shapes: stripShapes ? [] : (srcFrame?.shapes || []),
      };
    });

    let hasVisible = false;
    for (const f of newFrames) {
      if (f.alpha > 0.001) { hasVisible = true; break; }
    }
    const hasShapes = newFrames.some(f => f.shapes && f.shapes.length > 0);
    if (!hasVisible && !hasShapes && !sprite.matteKey) {
      continue;
    }

    for (const f of newFrames) {
      if (f.alpha > 0.001) usedImages.add(sprite.imageKey);
    }

    processedSprites.push({
      imageKey: sprite.imageKey,
      frames: newFrames,
      matteKey: sprite.matteKey,
    });
  }

  // ========== المرحلة 4: معالجة الصور ==========
  const processedImages: Record<string, Uint8Array> = {};
  const imageKeys = Object.keys(original.images);
  
  for (let i = 0; i < imageKeys.length; i++) {
    const key = imageKeys[i];
    if (usedImages.has(key)) {
      processedImages[key] = await resizeImageBinary(original.images[key], imageQuality, imageScale);
    }
    onProgress(Math.round(((i + 1) / imageKeys.length) * 100));
  }

  // ========== المرحلة 5: بناء البيانات النهائية ==========
  const finalData = {
    version: "2.0",
    params: {
      ...original.params,
      viewBoxHeight: Math.max(1, original.params.viewBoxHeight - cropTop - cropBottom),
      frames: newTarget,
      fps: Math.max(1, Math.round(original.params.fps * (newTarget / originalFrames)))
    },
    images: processedImages,
    sprites: processedSprites,
    audios: stripAudios ? [] : (original.audios || [])
  };

  return await encodeSVGAZip(finalData);
};

export const resizeImageBinary = async (imageBytes: Uint8Array, quality: number, scale: number): Promise<Uint8Array> => {
  if (quality <= 1 && scale >= 1) return imageBytes;

  const maxColors = Math.max(32, Math.round(256 - (quality - 1) / 99 * 224));
  const targetQuality = Math.max(25, Math.round(100 - (quality - 1) / 99 * 75));

  try {
    const q = await getQuantizer();

    if (scale >= 1) {
      const result = await q.quantizePng(imageBytes, {
        maxColors,
        speed: 2,
        quality: { min: 0, target: targetQuality },
        dithering: 1.0
      });
      return result.pngBytes;
    }

    return new Promise((resolve) => {
      const blob = new Blob([imageBytes], { type: 'image/png' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = async () => {
        URL.revokeObjectURL(url);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor((img.width || 1) * scale));
        canvas.height = Math.max(1, Math.floor((img.height || 1) * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(imageBytes);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const result = await q.quantizeImageData(imageData, {
          maxColors,
          speed: 2,
          quality: { min: 0, target: targetQuality },
          dithering: 1.0
        });
        resolve(result.pngBytes);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(imageBytes);
      };
      img.src = url;
    });
  } catch {
    return imageBytes;
  }
};
