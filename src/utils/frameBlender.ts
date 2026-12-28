/**
 * Frame Blender - دمج الفريمات
 * يقوم بدمج RGB مع Alpha بشكل صحيح
 */

import { ExtractedFrame } from '../types';

/**
 * دمج RGB مع Alpha من صورة Dual Alpha - يرجع Blob شفاف حقيقي
 * يدعم Vertical (فوق/تحت) و Horizontal (يمين/يسار)
 * @param layout 'vertical' (افتراضي) أو 'horizontal'
 * @param swapChannels false (افتراضي): RGB=أسفل/يسار، Alpha=أعلى/يمين
 *                     true: RGB=أعلى/يمين، Alpha=أسفل/يسار
 */
function loadImage(url: string, timeoutMs: number = 30000): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timeout = setTimeout(() => reject(new Error('Image loading timeout')), timeoutMs);
    img.onload = () => { clearTimeout(timeout); resolve(img); };
    img.onerror = () => { clearTimeout(timeout); reject(new Error('Failed to load frame image')); };
    img.src = url;
  });
}

export async function blendDualAlphaFrameToBlob(
  frameUrl: string,
  width: number,
  height: number,
  layout: 'vertical' | 'horizontal' = 'vertical',
  swapChannels: boolean = false,
  frameBlob?: Blob
): Promise<Blob> {
  const url = (frameBlob && !frameUrl.startsWith('blob:')) ? URL.createObjectURL(frameBlob) : frameUrl;
  const shouldRevoke = url !== frameUrl;

  const img = await loadImage(url, 30000);
  if (shouldRevoke) URL.revokeObjectURL(url);

  try {
    const fullCanvas = document.createElement('canvas');
    fullCanvas.width = img.width;
    fullCanvas.height = img.height;
    const fullCtx = fullCanvas.getContext('2d')!;
    fullCtx.drawImage(img, 0, 0);

    const fullData = fullCtx.getImageData(0, 0, img.width, img.height).data;
    const imgW = img.width;
    const imgH = img.height;

    // أبعاد الـ output (نصف الصورة فقط حسب الـ layout)
    const outW = layout === 'vertical' ? imgW : Math.round(imgW / 2);
    const outH = layout === 'vertical' ? Math.round(imgH / 2) : imgH;

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const outCtx = outCanvas.getContext('2d')!;
    const outImageData = outCtx.createImageData(outW, outH);
    const outData = outImageData.data;

    let rgbX = 0, rgbY = 0;
    let alphaX = 0, alphaY = 0;

    if (layout === 'vertical') {
      if (swapChannels) {
        rgbY = 0;
        alphaY = outH;
      } else {
        rgbY = outH;
        alphaY = 0;
      }
    } else {
      if (swapChannels) {
        rgbX = outW;
        alphaX = 0;
      } else {
        rgbX = 0;
        alphaX = outW;
      }
    }

    for (let y = 0; y < outH; y++) {
      for (let x = 0; x < outW; x++) {
        const rgbPx = (rgbY + y) * imgW + (rgbX + x);
        const rgbIdx = rgbPx * 4;
        const alphaPx = (alphaY + y) * imgW + (alphaX + x);
        const alphaIdx = alphaPx * 4;
        const alpha = fullData[alphaIdx];
        const outIdx = (y * outW + x) * 4;
        outData[outIdx]     = fullData[rgbIdx];
        outData[outIdx + 1] = fullData[rgbIdx + 1];
        outData[outIdx + 2] = fullData[rgbIdx + 2];
        outData[outIdx + 3] = alpha;
      }
    }

    outCtx.putImageData(outImageData, 0, 0);

    return new Promise<Blob>((resolve, reject) => {
      outCanvas.toBlob((blob) => {
        if (!blob) return reject(new Error('Failed to create blob'));
        resolve(blob);
      }, 'image/png');
    });
  } catch (err) {
    throw err;
  }
}

/**
 * دمج RGB مع Alpha من صورة Dual Alpha - يرجع URL
 */
export async function blendDualAlphaFrame(
  frameUrl: string,
  width: number,
  height: number,
  layout: 'vertical' | 'horizontal' = 'vertical',
  swapChannels: boolean = false
): Promise<string> {
  const blob = await blendDualAlphaFrameToBlob(frameUrl, width, height, layout, swapChannels);
  return URL.createObjectURL(blob);
}

/**
 * دمج جميع الفريمات من Dual Alpha
 */
export async function blendAllDualAlphaFrames(
  frames: ExtractedFrame[],
  width: number,
  height: number,
  onProgress?: (progress: number, message: string) => void,
  layout: 'vertical' | 'horizontal' = 'vertical',
  swapChannels: boolean = false
): Promise<ExtractedFrame[]> {
  const blendedFrames: ExtractedFrame[] = new Array(frames.length);
  const BATCH_SIZE = 6;

  for (let start = 0; start < frames.length; start += BATCH_SIZE) {
    const end = Math.min(frames.length, start + BATCH_SIZE);
    onProgress?.(Math.round((start / Math.max(1, frames.length)) * 100), `Blending frames ${start + 1}-${end}/${frames.length}`);

    await Promise.all(
      Array.from({ length: end - start }, async (_, offset) => {
        const i = start + offset;
        try {
          const blendedBlob = await blendDualAlphaFrameToBlob(
            frames[i].url,
            width,
            height,
            layout,
            swapChannels,
            frames[i].blob
          );
          const blendedUrl = URL.createObjectURL(blendedBlob);
          blendedFrames[i] = {
            ...frames[i],
            url: blendedUrl,
            blob: blendedBlob,
            height,
          };
        } catch (error) {
          console.error(`[Frame Blender] Error blending frame ${i}:`, error);
          blendedFrames[i] = frames[i];
        }
      })
    );

    // Yield to UI thread between batches so browser never freezes
    await new Promise((r) => setTimeout(r, 0));
  }

  onProgress?.(100, 'Blending complete');
  return blendedFrames;
}

/**
 * استخراج قناة Alpha من Dual Alpha frame
 * يعرض Alpha كصورة رمادية
 */
export async function extractAlphaChannel(
  frameUrl: string,
  width: number,
  height: number
): Promise<string> {
  return new Promise((resolve, reject) => {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = frameUrl;

      const timeout = setTimeout(() => {
        reject(new Error('Image loading timeout'));
      }, 5000);

      img.onload = () => {
        clearTimeout(timeout);
        try {
          // Create canvas for full image
          const fullCanvas = document.createElement('canvas');
          fullCanvas.width = width;
          fullCanvas.height = height * 2;
          const fullCtx = fullCanvas.getContext('2d');

          if (!fullCtx) {
            throw new Error('Failed to get canvas context');
          }

          fullCtx.drawImage(img, 0, 0);

          // Get image data
          const fullImageData = fullCtx.getImageData(0, 0, width, height * 2);
          const fullData = fullImageData.data;

          // Create output canvas for alpha channel
          const outputCanvas = document.createElement('canvas');
          outputCanvas.width = width;
          outputCanvas.height = height;
          const outputCtx = outputCanvas.getContext('2d');

          if (!outputCtx) {
            throw new Error('Failed to get output canvas context');
          }

          // Create image data for output
          const outputImageData = outputCtx.createImageData(width, height);
          const outputData = outputImageData.data;

          // Extract alpha channel
          for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
              // Alpha pixel index (bottom half)
              const alphaY = y + height;
              const alphaIndex = (alphaY * width + x) * 4;

              // Get alpha value
              const alphaR = fullData[alphaIndex];
              const alphaG = fullData[alphaIndex + 1];
              const alphaB = fullData[alphaIndex + 2];

              // Use max of RGB channels
              const alphaValue = Math.max(alphaR, alphaG, alphaB);

              // Set output as grayscale
              const outIndex = (y * width + x) * 4;
              outputData[outIndex] = alphaValue;
              outputData[outIndex + 1] = alphaValue;
              outputData[outIndex + 2] = alphaValue;
              outputData[outIndex + 3] = 255;
            }
          }

          outputCtx.putImageData(outputImageData, 0, 0);

          outputCanvas.toBlob((blob) => {
            if (!blob) {
              throw new Error('Failed to create blob from canvas');
            }
            const url = URL.createObjectURL(blob);
            console.log('[Frame Blender] Alpha channel extracted successfully');
            resolve(url);
          }, 'image/png');
        } catch (error) {
          console.error('[Frame Blender] Error extracting alpha:', error);
          reject(error);
        }
      };

      img.onerror = () => {
        clearTimeout(timeout);
        reject(new Error('Failed to load frame image'));
      };
    } catch (error) {
      console.error('[Frame Blender] Error in extractAlphaChannel:', error);
      reject(error);
    }
  });
}

function loadImageAsBlobUrl(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    const timeout = setTimeout(() => { URL.revokeObjectURL(url); reject(new Error('Image loading timeout')); }, 30000);
    img.onload = () => { clearTimeout(timeout); URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { clearTimeout(timeout); URL.revokeObjectURL(url); reject(new Error('Failed to load image')); };
    img.src = url;
  });
}

/**
 * مزج فريمين مع بعض بنسبة محددة (لإنشاء فريمات وسيطة)
 * ratio = 0 → فريم A بالكامل، ratio = 1 → فريم B بالكامل
 */
export async function blendTwoFrames(
  blobA: Blob,
  blobB: Blob,
  width: number,
  height: number,
  ratio: number
): Promise<Blob> {
  const [imgA, imgB] = await Promise.all([
    loadImageAsBlobUrl(blobA),
    loadImageAsBlobUrl(blobB),
  ]);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  ctx.globalAlpha = 1 - ratio;
  ctx.drawImage(imgA, 0, 0, width, height);
  ctx.globalAlpha = ratio;
  ctx.drawImage(imgB, 0, 0, width, height);
  ctx.globalAlpha = 1;

  // أجبر كل pixels على alpha=255 عشان SVGA ما يظهرش خلفية
  const d = ctx.getImageData(0, 0, width, height);
  for (let i = 3; i < d.data.length; i += 4) d.data[i] = 255;
  ctx.putImageData(d, 0, 0);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) return reject(new Error('Failed to create blended blob'));
      resolve(blob);
    }, 'image/png');
  });
}

/**
 * قص الهوامش العلوية والسفلية وإعادة تحجيم الإطار للتصدير
 * cropTop / cropTop = عدد البكسلات المراد قصها من الأعلى/الأسفل
 * targetW / targetH = أبعاد الإطار النهائي (0 = استخدام الأبعاد بعد القص)
 * feather = عرض منطقة التلاشي عند حافة القص (لإخفاء حافة القطع)
 */
export async function cropAndResizeFrame(
  frameBlob: Blob,
  srcWidth: number,
  srcHeight: number,
  cropTopPx: number,
  cropBottomPx: number,
  targetW: number,
  targetH: number,
  feather: number = 4
): Promise<Blob> {
  const img = await loadImageAsBlobUrl(frameBlob);

  const croppedH = srcHeight - cropTopPx - cropBottomPx;
  if (croppedH <= 0) return frameBlob;

  const outW = targetW > 0 ? targetW : srcWidth;
  const outH = targetH > 0 ? targetH : croppedH;

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d')!;

  // رسم الإطار مع القص وإعادة التحجيم
  ctx.drawImage(img, 0, cropTopPx, srcWidth, croppedH, 0, 0, outW, outH);

  // تلاشي ناعم عند حافة القص لإخفاء القطع
  if (feather > 0 && cropTopPx > 0) {
    const gradTop = ctx.createLinearGradient(0, 0, 0, Math.min(feather, outH));
    gradTop.addColorStop(0, 'rgba(0,0,0,0)');
    gradTop.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = gradTop;
    ctx.fillRect(0, 0, outW, Math.min(feather, outH));
    ctx.globalCompositeOperation = 'source-over';
  }
  if (feather > 0 && cropBottomPx > 0) {
    const gradBottom = ctx.createLinearGradient(0, outH, 0, outH - Math.min(feather, outH));
    gradBottom.addColorStop(0, 'rgba(0,0,0,0)');
    gradBottom.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = gradBottom;
    ctx.fillRect(0, outH - Math.min(feather, outH), outW, Math.min(feather, outH));
    ctx.globalCompositeOperation = 'source-over';
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) return reject(new Error('Failed to create cropped blob'));
      resolve(blob);
    }, 'image/png');
  });
}
