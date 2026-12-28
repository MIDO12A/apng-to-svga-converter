/**
 * MP4 Dual Alpha Extractor
 * استخراج الإطارات من ملفات MP4 بصيغة ALPHA المزدوجة
 * (RGB في الجزء العلوي + Alpha في الجزء السفلي)
 */

import { ExtractedFrame } from '../types';
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { toBlobURL } from '@ffmpeg/util';

let ffmpegInstance: FFmpeg | null = null;
let ffmpegLoaded = false;

async function loadFFmpeg(): Promise<FFmpeg> {
  if (ffmpegInstance && ffmpegLoaded) return ffmpegInstance;
  if (!ffmpegInstance) {
    ffmpegInstance = new FFmpeg();
    ffmpegInstance.on('log', ({ message }) => console.log('[FFmpeg Dual Alpha]', message));
    ffmpegInstance.on('progress', ({ progress }) => console.log('[FFmpeg Dual Alpha]', `${Math.round(progress * 100)}%`));
  }
  if (!ffmpegLoaded) {
    console.log('[FFmpeg Dual Alpha] Loading...');
    try {
      await ffmpegInstance.load({
        coreURL: await toBlobURL('/ffmpeg/ffmpeg-core.js', 'text/javascript'),
        wasmURL: await toBlobURL('/ffmpeg/ffmpeg-core.wasm', 'application/wasm'),
      });
      ffmpegLoaded = true;
      console.log('[FFmpeg Dual Alpha] Loaded successfully!');
    } catch (error) {
      console.error('[FFmpeg Dual Alpha] Failed to load:', error);
      ffmpegInstance = null;
      throw new Error(`Failed to load FFmpeg: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return ffmpegInstance;
}

/**
 * Check whether a canvas region is (mostly) grayscale.
 * A real dual-alpha mask is grayscale; a normal video's halves are colorful.
 */
function isRegionGrayscale(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number
): boolean {
  if (w <= 0 || h <= 0) return false;
  const data = ctx.getImageData(x, y, w, h).data;
  const pixelCount = w * h;
  const step = 4 * Math.max(1, Math.floor(pixelCount / 3000));
  let checked = 0;
  let gray = 0;
  for (let i = 0; i < data.length; i += step) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    checked++;
    if (Math.max(r, g, b) - Math.min(r, g, b) <= 24) gray++;
  }
  return checked > 0 && gray / checked >= 0.8;
}

/**
 * Verify dual-alpha by checking that exactly ONE half of the frame is a
 * grayscale alpha mask. Returns false for normal videos that merely have a
 * tall/wide aspect ratio.
 */
function verifyDualAlphaLayout(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): boolean {
  const isVert = height >= width * 1.8;
  const isHoriz = width >= height * 1.8;
  if (isVert) {
    const half = Math.floor(height / 2);
    const topGray = isRegionGrayscale(ctx, 0, 0, width, half);
    const bottomGray = isRegionGrayscale(ctx, 0, half, width, height - half);
    return topGray !== bottomGray;
  }
  if (isHoriz) {
    const half = Math.floor(width / 2);
    const leftGray = isRegionGrayscale(ctx, 0, 0, half, height);
    const rightGray = isRegionGrayscale(ctx, half, 0, width - half, height);
    return leftGray !== rightGray;
  }
  return false;
}

/**
 * Extract frames from Dual Alpha MP4 using HTML5 Video API (primary method)
 */
async function extractDualAlphaFramesUsingHTML5Video(
  buffer: ArrayBuffer,
  maxFrames?: number,
  onProgress?: (progress: number, message: string) => void
): Promise<{
  width: number;
  height: number;
  fps: number;
  frames: ExtractedFrame[];
  isDualAlpha: boolean;
}> {
  return new Promise((resolve, reject) => {
    try {
      const blob = new Blob([buffer], { type: 'video/mp4' });
      const url = URL.createObjectURL(blob);
      
      const video = document.createElement('video');
      video.src = url;
      video.crossOrigin = 'anonymous';
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';

      // Append to DOM to activate video decoder (needed for drawImage to capture frames)
      const hiddenContainer = document.createElement('div');
      hiddenContainer.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;overflow:hidden';
      document.body.appendChild(hiddenContainer);
      hiddenContainer.appendChild(video);
      
      const frames: ExtractedFrame[] = [];
      let width = 1080;
      let height = 1920;
      let isDualAlpha = false;
      
      video.onloadedmetadata = async () => {
        try {
          width = video.videoWidth;
          height = video.videoHeight;
          
          // كشف dual-alpha تلقائياً: vertical (الطول ضعف العرض) أو horizontal (العرض ضعف الطول)
          const isVert = height >= width * 1.8;
          const isHoriz = width >= height * 1.8;
          isDualAlpha = isVert || isHoriz;
          console.log(`[HTML5 Video] Video loaded: ${width}x${height}, Dual Alpha: ${isDualAlpha} (vert=${isVert}, horiz=${isHoriz})`);
          
          const duration = video.duration;

          // Spread frames evenly across the full video duration
          const frameCount = (maxFrames && maxFrames > 0)
            ? Math.min(maxFrames, Math.max(1, Math.ceil(duration * 30)))
            : Math.max(1, Math.ceil(duration * 10));
          const frameStep = frameCount > 1 ? duration / frameCount : duration;

          onProgress?.(10, `Video loaded: ${width}x${height}, ${frameCount} frames`);

          // Activate decoder: seek to start and play/pause to ensure drawImage captures real frames
          video.currentTime = 0;
          try { await video.play(); video.pause(); } catch (_) {}

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          
          if (!ctx) {
            throw new Error('Failed to get canvas context');
          }
          
          let currentFrame = 0;
          
          const extractFrame = () => {
            if (currentFrame >= frameCount) {
              // All frames extracted
              onProgress?.(95, 'Finalizing...');
              URL.revokeObjectURL(url);
              try { document.body.removeChild(hiddenContainer); } catch (_) {}
              
              const isVert = height >= width * 1.8;
              resolve({
                width: isDualAlpha ? (isVert ? width : Math.round(width / 2)) : width,
                height: isDualAlpha ? (isVert ? Math.round(height / 2) : height) : height,
                fps: Math.round(1 / frameStep),
                frames,
                isDualAlpha
              });
              return;
            }
            
            const currentTime = currentFrame * frameStep;
            video.currentTime = currentTime;
            
            onProgress?.(10 + Math.round((currentFrame / frameCount) * 80), `Extracting frame ${currentFrame + 1}/${frameCount}`);
          };
          
          video.onseeked = () => {
            try {
              ctx.drawImage(video, 0, 0, width, height);

              // Verify on the first frame that one half is really a grayscale
              // alpha mask — aspect ratio alone misclassifies tall/wide normal videos.
              if (currentFrame === 0 && isDualAlpha) {
                const verified = verifyDualAlphaLayout(ctx, width, height);
                if (!verified) {
                  console.log('[HTML5 Video] Aspect ratio suggested dual-alpha but alpha region is not grayscale — treating as normal video');
                  isDualAlpha = false;
                }
              }

              canvas.toBlob((blob) => {
                if (!blob) {
                  throw new Error('Failed to create blob from canvas');
                }
                
                const frameUrl = URL.createObjectURL(blob);
                // For dual alpha, keep the full height (RGB + Alpha stacked)
                // The WebGL shader will handle the merging during display
                const actualHeight = isDualAlpha ? height : height;
                
                frames.push({
                  index: currentFrame,
                  width,
                  height: actualHeight,
                  left: 0,
                  top: 0,
                  delay: Math.round(frameStep * 1000),
                  disposeOp: 0,
                  blendOp: 0,
                  blob,
                  url: frameUrl
                });
                
                currentFrame++;
                extractFrame();
              }, 'image/png');
            } catch (error) {
              try { document.body.removeChild(hiddenContainer); } catch (_) {}
              reject(error);
            }
          };
          
          extractFrame();
        } catch (error) {
          try { document.body.removeChild(hiddenContainer); } catch (_) {}
          reject(error);
        }
      };
      
      video.onerror = () => {
        try { document.body.removeChild(hiddenContainer); } catch (_) {}
        reject(new Error('Failed to load video'));
      };
      
    } catch (error) {
      try { document.body.removeChild(hiddenContainer); } catch (_) {}
      reject(error);
    }
  });
}

/**
 * Process a dual alpha frame: separate RGB and Alpha, then merge
 */
async function processDualAlphaFrame(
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
          // Create canvas to read the full image (width x height*2)
          const fullCanvas = document.createElement('canvas');
          fullCanvas.width = width;
          fullCanvas.height = height * 2;
          const fullCtx = fullCanvas.getContext('2d');
          
          if (!fullCtx) {
            throw new Error('Failed to get canvas context');
          }

          // Draw the full image (RGB + Alpha stacked vertically)
          fullCtx.drawImage(img, 0, 0);

          // Get image data from full image
          const fullImageData = fullCtx.getImageData(0, 0, width, height * 2);
          const fullData = fullImageData.data;

          // Create output canvas (only RGB part, height)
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

          // Process each pixel
          for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
              // RGB pixel index (top half of the full image)
              const rgbIndex = (y * width + x) * 4;
              
              // Alpha pixel index (bottom half of the full image)
              const alphaY = y + height;
              const alphaIndex = (alphaY * width + x) * 4;

              // Get RGB values from top half
              const r = fullData[rgbIndex];
              const g = fullData[rgbIndex + 1];
              const b = fullData[rgbIndex + 2];

              // Get Alpha value from bottom half
              const alphaR = fullData[alphaIndex];
              const alphaG = fullData[alphaIndex + 1];
              const alphaB = fullData[alphaIndex + 2];
              
              // Use the maximum value from RGB as alpha
              const a = Math.max(alphaR, alphaG, alphaB);

              // Set output pixel with merged RGB + Alpha
              const outIndex = (y * width + x) * 4;
              outputData[outIndex] = r;
              outputData[outIndex + 1] = g;
              outputData[outIndex + 2] = b;
              outputData[outIndex + 3] = a;
            }
          }

          // Put processed image data back
          outputCtx.putImageData(outputImageData, 0, 0);

          // Convert to blob and create URL
          outputCanvas.toBlob((blob) => {
            if (!blob) {
              throw new Error('Failed to create blob from canvas');
            }
            const url = URL.createObjectURL(blob);
            console.log('[MP4 Dual Alpha] Frame processed successfully with transparency');
            resolve(url);
          }, 'image/png');
        } catch (error) {
          console.error('[MP4 Dual Alpha] Error processing frame:', error);
          reject(error);
        }
      };
      
      img.onerror = () => {
        clearTimeout(timeout);
        console.error('[MP4 Dual Alpha] Failed to load frame image');
        reject(new Error('Failed to load frame image'));
      };
    } catch (error) {
      console.error('[MP4 Dual Alpha] Error in processDualAlphaFrame:', error);
      reject(error);
    }
  });
}

/**
 * Extract frames from Dual Alpha MP4 (RGB + Alpha in one video)
 */
export async function extractDualAlphaFrames(
  buffer: ArrayBuffer,
  name: string,
  maxFrames?: number,
  onProgress?: (progress: number, message: string) => void
): Promise<{
  width: number;
  height: number;
  fps: number;
  frames: ExtractedFrame[];
  isDualAlpha: boolean;
}> {
  try {
    console.log('[MP4 Dual Alpha] Attempting to extract using HTML5 Video API...');
    onProgress?.(0, 'Loading video...');
    
    // Use HTML5 Video API as primary method
    const result = await extractDualAlphaFramesUsingHTML5Video(buffer, maxFrames, onProgress);
    console.log('[MP4 Dual Alpha] Successfully extracted frames using HTML5 Video API');
    return result;
  } catch (html5Error) {
    console.warn('[MP4 Dual Alpha] HTML5 Video API failed:', html5Error);
    throw new Error(
      `Failed to extract frames from MP4. ` +
      `The file may be corrupted or in an unsupported format. ` +
      `Please try converting the file: ffmpeg -i input.mp4 -c:v libx264 -c:a aac output.mp4`
    );
  }
}
