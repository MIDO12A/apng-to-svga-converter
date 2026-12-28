/**
 * VAP Converter Simple (بدون FFmpeg)
 * محول VAP بسيط بدون الحاجة لـ FFmpeg
 */

import { ExtractedFrame } from '../types';

export interface VAPConversionOptions {
  width: number;
  height: number;
  fps: number;
  quality?: number;
  version?: '0.5' | '1.0';
  alphaLayout?: 'horizontal' | 'vertical';
  onProgress?: (progress: number, message: string) => void;
}

export interface VAPConversionResult {
  videoBlob: Blob;
  configJson: any;
  size: number;
}

/**
 * تحويل APNG إلى VAP باستخدام MediaRecorder
 * ملاحظة: ينتج WebM لكن يمكن تحويله لاحقاً
 */
export async function convertAPNGToVAPSimple(
  frames: ExtractedFrame[],
  options: VAPConversionOptions
): Promise<VAPConversionResult> {
  const { width, height, fps, version = '0.5', alphaLayout = 'horizontal', onProgress } = options;

  onProgress?.(0, 'تحضير الإطارات... / Preparing frames...');

  // حساب أبعاد الفيديو
  let videoWidth: number, videoHeight: number, alphaWidth: number, alphaHeight: number, alphaX: number, alphaY: number;
  
  if (alphaLayout === 'horizontal') {
    videoWidth = Math.ceil((width + width / 2) / 16) * 16;
    videoHeight = Math.ceil(height / 16) * 16;
    alphaWidth = Math.floor(width / 2);
    alphaHeight = Math.floor(height / 2);
    alphaX = videoWidth - alphaWidth;
    alphaY = 0;
  } else {
    videoWidth = Math.ceil(width / 16) * 16;
    videoHeight = Math.ceil((height + height / 2) / 16) * 16;
    alphaWidth = Math.floor(width / 2);
    alphaHeight = Math.floor(height / 2);
    alphaX = 0;
    alphaY = videoHeight - alphaHeight;
  }

  // إنشاء canvas
  const canvas = document.createElement('canvas');
  canvas.width = videoWidth;
  canvas.height = videoHeight;
  const ctx = canvas.getContext('2d', { alpha: false });

  if (!ctx) {
    throw new Error('Failed to get canvas context');
  }

  onProgress?.(10, 'تحميل الصور... / Loading images...');

  // تحميل الصور
  const loadedImages = await Promise.all(
    frames.map((frame) => {
      return new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Failed to load frame'));
        img.src = frame.url;
      });
    })
  );

  onProgress?.(20, 'بدء التسجيل... / Starting recording...');

  // إنشاء MediaRecorder
  const stream = canvas.captureStream(fps);
  
  // محاولة استخدام أفضل codec
  let mimeType = 'video/webm;codecs=vp9';
  if (!MediaRecorder.isTypeSupported(mimeType)) {
    mimeType = 'video/webm;codecs=vp8';
  }
  if (!MediaRecorder.isTypeSupported(mimeType)) {
    mimeType = 'video/webm';
  }

  const mediaRecorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: 5000000,
  });

  const chunks: Blob[] = [];

  return new Promise((resolve, reject) => {
    mediaRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        chunks.push(event.data);
      }
    };

    mediaRecorder.onstop = async () => {
      onProgress?.(90, 'إنشاء الملف... / Creating file...');
      
      // إنشاء blob
      const videoBlob = new Blob(chunks, { type: 'video/webm' });
      
      // إنشاء config.json
      let configJson: any;
      
      if (version === '0.5') {
        configJson = {
          info: {
            v: 2,
            f: frames.length,
            w: width,
            h: height,
            fps: fps,
            videoW: videoWidth,
            videoH: videoHeight,
            aFrame: [alphaX, alphaY, alphaWidth, alphaHeight],
            rgbFrame: [0, 0, width, height],
            isVapx: 0,
            orien: 0
          }
        };
      } else {
        configJson = {
          version: '1.0',
          info: {
            w: width,
            h: height,
            videoW: videoWidth,
            videoH: videoHeight,
            fps: fps,
            frames: frames.length,
            rgbFrame: { x: 0, y: 0, w: width, h: height },
            alphaFrame: { x: alphaX, y: alphaY, w: alphaWidth, h: alphaHeight },
          },
          resources: [],
        };
      }

      onProgress?.(100, 'تم! / Done!');

      resolve({
        videoBlob,
        configJson,
        size: videoBlob.size,
      });
    };

    mediaRecorder.onerror = (error) => {
      reject(error);
    };

    // بدء التسجيل
    mediaRecorder.start();

    // رسم الإطارات
    const frameDuration = 1000 / fps;
    let currentIndex = 0;

    const drawFrame = () => {
      if (currentIndex >= loadedImages.length) {
        setTimeout(() => {
          mediaRecorder.stop();
        }, 100);
        return;
      }

      const img = loadedImages[currentIndex];
      
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, videoWidth, videoHeight);
      
      // رسم RGB
      ctx.drawImage(img, 0, 0, width, height);
      
      // رسم Alpha
      const tempCanvas = document.createElement('canvas');
      tempCanvas.width = alphaWidth;
      tempCanvas.height = alphaHeight;
      const tempCtx = tempCanvas.getContext('2d', { alpha: true, willReadFrequently: true });
      
      if (tempCtx) {
        tempCtx.drawImage(img, 0, 0, alphaWidth, alphaHeight);
        const imageData = tempCtx.getImageData(0, 0, alphaWidth, alphaHeight);
        const data = imageData.data;
        
        for (let j = 0; j < data.length; j += 4) {
          const alpha = data[j + 3];
          data[j] = data[j + 1] = data[j + 2] = alpha;
          data[j + 3] = 255;
        }
        
        tempCtx.putImageData(imageData, 0, 0);
        ctx.drawImage(tempCanvas, alphaX, alphaY, alphaWidth, alphaHeight);
      }
      
      const progress = 20 + (currentIndex / loadedImages.length) * 70;
      onProgress?.(progress, `رسم الإطار ${currentIndex + 1}/${loadedImages.length}`);
      
      currentIndex++;
      setTimeout(drawFrame, frameDuration);
    };

    drawFrame();
  });
}

/**
 * تنزيل ملفات VAP
 */
export function downloadVAPFiles(result: VAPConversionResult, baseName: string) {
  // تنزيل الفيديو
  const videoUrl = URL.createObjectURL(result.videoBlob);
  const videoLink = document.createElement('a');
  videoLink.href = videoUrl;
  videoLink.download = `${baseName}.webm`;
  document.body.appendChild(videoLink);
  videoLink.click();
  document.body.removeChild(videoLink);
  URL.revokeObjectURL(videoUrl);

  // تنزيل JSON
  const configBlob = new Blob([JSON.stringify(result.configJson, null, 2)], {
    type: 'application/json',
  });
  const configUrl = URL.createObjectURL(configBlob);
  const configLink = document.createElement('a');
  configLink.href = configUrl;
  configLink.download = `${baseName}_config.json`;
  document.body.appendChild(configLink);
  configLink.click();
  document.body.removeChild(configLink);
  URL.revokeObjectURL(configUrl);
}
