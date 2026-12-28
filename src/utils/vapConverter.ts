import { ExtractedFrame } from '../types';
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';

const MIN_GAP = 4;

let ffmpegInstance: FFmpeg | null = null;
let ffmpegLoaded = false;

async function loadFFmpeg(): Promise<FFmpeg> {
  if (ffmpegInstance && ffmpegLoaded) return ffmpegInstance;
  if (!ffmpegInstance) {
    ffmpegInstance = new FFmpeg();
    ffmpegInstance.on('log', ({ message }) => console.log('[FFmpeg]', message));
    ffmpegInstance.on('progress', ({ progress }) => console.log('[FFmpeg]', `${Math.round(progress * 100)}%`));
  }
  if (!ffmpegLoaded) {
    console.log('[FFmpeg] Loading...');
    try {
      await ffmpegInstance.load({
        coreURL: await toBlobURL('/ffmpeg/ffmpeg-core.js', 'text/javascript'),
        wasmURL: await toBlobURL('/ffmpeg/ffmpeg-core.wasm', 'application/wasm'),
      });
      ffmpegLoaded = true;
      console.log('[FFmpeg] Loaded successfully!');
    } catch (error) {
      console.error('[FFmpeg] Failed to load:', error);
      ffmpegInstance = null;
      throw new Error(`Failed to load FFmpeg: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return ffmpegInstance;
}

function readUInt32BE(arr: Uint8Array, offset: number): number {
  return (arr[offset] << 24) | (arr[offset + 1] << 16) | (arr[offset + 2] << 8) | arr[offset + 3];
}

async function embedVAPCConfig(mp4Blob: Blob, configJson: any): Promise<Blob> {
  const configString = JSON.stringify(configJson);
  const configBytes = new TextEncoder().encode(configString);
  const vapcBoxSize = 8 + configBytes.length;
  const vapcBoxBuffer = new ArrayBuffer(vapcBoxSize);
  const vapcView = new DataView(vapcBoxBuffer);
  vapcView.setUint32(0, vapcBoxSize, false);
  vapcView.setUint8(4, 'v'.charCodeAt(0));
  vapcView.setUint8(5, 'a'.charCodeAt(0));
  vapcView.setUint8(6, 'p'.charCodeAt(0));
  vapcView.setUint8(7, 'c'.charCodeAt(0));
  const vapcData = new Uint8Array(vapcBoxBuffer, 8);
  vapcData.set(configBytes);
  
  const originalBuffer = await mp4Blob.arrayBuffer();
  const originalUint8 = new Uint8Array(originalBuffer);
  
  const combinedSize = originalUint8.length + vapcBoxSize;
  const combinedBuffer = new ArrayBuffer(combinedSize);
  const combinedView = new Uint8Array(combinedBuffer);
  
  let offset = 0;
  combinedView.set(originalUint8, offset);
  offset += originalUint8.length;
  combinedView.set(new Uint8Array(vapcBoxBuffer), offset);
  
  return new Blob([combinedBuffer], { type: 'video/mp4' });
}

function calSizeFill(outW: number, outH: number): [number, number] {
  let wFill = 0;
  if (outW % 16 !== 0) {
    wFill = Math.floor(outW / 16) * 16 + 16 - outW;
  }
  let hFill = 0;
  if (outH % 16 !== 0) {
    hFill = Math.floor(outH / 16) * 16 + 16 - outH;
  }
  return [wFill, hFill];
}

/**
 * Blend MP4 frames with transparency for display
 * التعامل مع الإطارات المدمجة من MP4 وإظهار الخلفية الشفافة
 */
export async function blendMP4FramesForDisplay(
  frames: ExtractedFrame[],
  alphaScale: number = 0.5
): Promise<ExtractedFrame[]> {
  const blendedFrames: ExtractedFrame[] = [];

  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    
    // Create canvas to load the frame image
    const canvas = document.createElement('canvas');
    canvas.width = frame.width;
    canvas.height = frame.height;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) continue;

    // Load the frame image
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Failed to load frame'));
      image.src = frame.url;
    });

    // Determine alpha region from the frame
    const alphaW = Math.floor(frame.width * alphaScale);
    const alphaH = Math.floor(frame.height * alphaScale);

    // Clear canvas with transparent background
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Draw RGB part
    ctx.drawImage(img, 0, 0, frame.width, frame.height, 0, 0, frame.width, frame.height);

    // Extract alpha channel from bottom/right part and apply transparency
    const alphaCanvas = document.createElement('canvas');
    alphaCanvas.width = alphaW;
    alphaCanvas.height = alphaH;
    const alphaCtx = alphaCanvas.getContext('2d', { alpha: true });
    if (alphaCtx) {
      // Draw the alpha region
      alphaCtx.drawImage(img, 0, 0, alphaW, alphaH);
      const imageData = alphaCtx.getImageData(0, 0, alphaW, alphaH);
      const data = imageData.data;

      // Extract alpha values and apply to RGB
      for (let j = 0; j < data.length; j += 4) {
        // Use red channel as alpha (or grayscale if available)
        const alphaValue = (data[j] + data[j + 1] + data[j + 2]) / 3;
        data[j + 3] = Math.round(alphaValue); // Set alpha channel
      }
      alphaCtx.putImageData(imageData, 0, 0);
    }

    // Apply alpha to the main image
    const mainImageData = ctx.getImageData(0, 0, frame.width, frame.height);
    const mainData = mainImageData.data;

    // Create alpha map from the extracted alpha
    const alphaMap = new Uint8ClampedArray(frame.width * frame.height);
    for (let ay = 0; ay < alphaH; ay++) {
      for (let ax = 0; ax < alphaW; ax++) {
        const alphaIdx = (ay * alphaW + ax) * 4;
        const alphaVal = alphaCanvas.getContext('2d')?.getImageData(ax, ay, 1, 1).data?.[3] || 255;
        alphaMap[ay * frame.width + ax] = alphaVal;
      }
    }

    // Apply alpha to main image
    for (let py = 0; py < frame.height; py++) {
      for (let px = 0; px < frame.width; px++) {
        const idx = (py * frame.width + px) * 4;
        const alpha = alphaMap[py * frame.width + px];
        mainData[idx + 3] = alpha;
      }
    }

    ctx.putImageData(mainImageData, 0, 0);

    // Convert blended canvas to blob
    const blob = await new Promise<Blob>((resolve) => {
      canvas.toBlob((b) => resolve(b!), 'image/png');
    });

    const blendedUrl = URL.createObjectURL(blob);
    blendedFrames.push({
      ...frame,
      blob,
      url: blendedUrl,
    });
  }

  return blendedFrames;
}

export interface VAPConversionOptions {
  width: number;
  height: number;
  fps: number;
  version?: '0.5' | '1.0';
  alphaScale?: 0.5 | 1;
  codec?: 'h264' | 'h265';
  qualityMode?: 'crf' | 'bitrate';
  crf?: number;
  bitrate?: number;
  onProgress?: (progress: number, message: string) => void;
  audioBlob?: Blob;
}

export interface VAPConversionResult {
  videoBlob: Blob;
  configJson: any;
  size: number;
  sampleFrameBlob: Blob;
}

export async function convertAPNGToVAP(
  frames: ExtractedFrame[],
  options: VAPConversionOptions
): Promise<VAPConversionResult> {
  try {
    const { 
      width, 
      height, 
      fps, 
      version = '0.5', 
      alphaScale = 0.5, 
      codec = 'h264', 
      qualityMode = 'crf', 
      crf = 29, 
      bitrate = 2000, 
      onProgress 
    } = options;

    onProgress?.(0, 'Loading FFmpeg...');
    const ffmpeg = await loadFFmpeg();

  onProgress?.(10, 'Preparing frames...');

  const rgbPoint = { x: 0, y: 0, w: width, h: height };
  const alphaPoint = { 
    x: 0, 
    y: 0, 
    w: Math.floor(width * alphaScale), 
    h: Math.floor(height * alphaScale) 
  };

  let isVLayout = false;
  let outputW: number, outputH: number;

  const hW = rgbPoint.w + MIN_GAP + alphaPoint.w;
  const hH = rgbPoint.h;
  const hMaxLen = Math.max(hW, hH);
  const vW = rgbPoint.w;
  const vH = rgbPoint.h + MIN_GAP + alphaPoint.h;
  const vMaxLen = Math.max(vW, vH);

  if (hMaxLen > vMaxLen) {
    isVLayout = true;
    alphaPoint.x = 0;
    alphaPoint.y = rgbPoint.h + MIN_GAP;
    outputW = rgbPoint.w;
    outputH = rgbPoint.h + MIN_GAP + alphaPoint.h;
  } else {
    isVLayout = false;
    alphaPoint.x = rgbPoint.w + MIN_GAP;
    alphaPoint.y = 0;
    outputW = rgbPoint.w + MIN_GAP + alphaPoint.w;
    outputH = rgbPoint.h;
  }

  const [wFill, hFill] = calSizeFill(outputW, outputH);
  outputW += wFill;
  outputH += hFill;

  const canvas = document.createElement('canvas');
  canvas.width = outputW;
  canvas.height = outputH;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Failed to get 2d context');

  // Decode frames lazily - one at a time. Pre-loading every frame as a
  // decoded image exhausts RAM on long/high-res animations and crashes
  // the tab.
  onProgress?.(20, 'Drawing frames...');
  const frameFiles: string[] = [];
  let sampleFrameBlob: Blob | null = null;

  for (let i = 0; i < frames.length; i++) {
    const img = await createImageBitmap(frames[i].blob);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, outputW, outputH);
    ctx.drawImage(img, 0, 0, width, height);

    const tempAlphaCanvas = document.createElement('canvas');
    tempAlphaCanvas.width = alphaPoint.w;
    tempAlphaCanvas.height = alphaPoint.h;
    const tempAlphaCtx = tempAlphaCanvas.getContext('2d', { alpha: true, willReadFrequently: true });
    if (tempAlphaCtx) {
      tempAlphaCtx.drawImage(img, 0, 0, alphaPoint.w, alphaPoint.h);
      const alphaData = tempAlphaCtx.getImageData(0, 0, alphaPoint.w, alphaPoint.h);
      const data = alphaData.data;
      for (let j = 0; j < data.length; j += 4) {
        const alpha = data[j + 3];
        data[j] = alpha;
        data[j + 1] = alpha;
        data[j + 2] = alpha;
        data[j + 3] = 255;
      }
      tempAlphaCtx.putImageData(alphaData, 0, 0);
      ctx.drawImage(tempAlphaCanvas, alphaPoint.x, alphaPoint.y, alphaPoint.w, alphaPoint.h);
    }

    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/png'));
    const fileName = `${String(i).padStart(3, '0')}.png`;
    await ffmpeg.writeFile(fileName, await fetchFile(blob));
    frameFiles.push(fileName);
    
    if (i === 0) {
      sampleFrameBlob = blob;
    }

    img.close();
    onProgress?.(20 + Math.round((frames.length > 0 ? (i / frames.length) : 0) * 50), `Processing ${i + 1}/${frames.length}`);
  }
  
  if (!sampleFrameBlob) {
    throw new Error('No frames were drawn');
  }

  onProgress?.(70, 'Encoding MP4...');

  // Write audio file to FFmpeg FS if available
  let hasAudio = false;
  if (options.audioBlob) {
    await ffmpeg.writeFile('audio.mp4', await fetchFile(options.audioBlob));
    hasAudio = true;
  }

  let ffmpegArgs: string[] = [
    '-framerate', fps.toString(),
    '-i', '%03d.png',
  ];
  
  if (hasAudio) {
    ffmpegArgs.push('-i', 'audio.mp4');
  }

  ffmpegArgs.push(
    '-pix_fmt', 'yuv420p',
    '-vcodec', codec === 'h265' ? 'libx265' : 'libx264',
  );
  
  if (qualityMode === 'crf') {
    ffmpegArgs.push('-crf', crf.toString());
  } else {
    ffmpegArgs.push('-b:v', `${bitrate}k`);
    ffmpegArgs.push('-bufsize', `${bitrate * 2}k`);
  }

  if (codec === 'h264') {
    ffmpegArgs.push('-profile:v', 'main');
    ffmpegArgs.push('-level', '4.0');
  }
  ffmpegArgs.push('-bf', '0');
  ffmpegArgs.push('-movflags', '+faststart');

  if (hasAudio) {
    ffmpegArgs.push('-c:a', 'copy');
    ffmpegArgs.push('-shortest');
  }

  ffmpegArgs.push('-y', 'output.mp4');

  console.log('[FFmpeg] Executing with args:', ffmpegArgs);
  try {
    await ffmpeg.exec(ffmpegArgs);
  } catch (error) {
    console.error('[FFmpeg] Execution failed:', error);
    throw new Error(`FFmpeg encoding failed: ${error instanceof Error ? error.message : String(error)}`);
  }

  onProgress?.(90, 'Reading video...');
  const mp4Data = await ffmpeg.readFile('output.mp4');
  let videoBlob = new Blob([mp4Data], { type: 'video/mp4' });

  for (const file of frameFiles) {
    try { await ffmpeg.deleteFile(file); } catch (e) {}
  }
  try { await ffmpeg.deleteFile('output.mp4'); } catch (e) {}

  onProgress?.(95, 'Creating config...');

  let configJson: any;
  if (version === '0.5') {
    configJson = {
      info: {
        v: 2,
        f: frames.length,
        w: rgbPoint.w,
        h: rgbPoint.h,
        fps: fps,
        videoW: outputW,
        videoH: outputH,
        aFrame: [alphaPoint.x, alphaPoint.y, alphaPoint.w, alphaPoint.h],
        rgbFrame: [rgbPoint.x, rgbPoint.y, rgbPoint.w, rgbPoint.h],
        isVapx: 0,
        orien: 0
      }
    };
  } else {
    configJson = {
      version: '1.0',
      info: {
        w: rgbPoint.w,
        h: rgbPoint.h,
        videoW: outputW,
        videoH: outputH,
        fps: fps,
        frames: frames.length,
        rgbFrame: { x: rgbPoint.x, y: rgbPoint.y, w: rgbPoint.w, h: rgbPoint.h },
        alphaFrame: { x: alphaPoint.x, y: alphaPoint.y, w: alphaPoint.w, h: alphaPoint.h },
      },
      resources: [],
    };
  }

  onProgress?.(97, 'Embedding vapc box...');
  videoBlob = await embedVAPCConfig(videoBlob, configJson);

  onProgress?.(100, 'Done!');

  return {
    videoBlob,
    configJson,
    size: videoBlob.size,
    sampleFrameBlob
  };
  } catch (error) {
    console.error('[VAP Converter] Error:', error);
    throw error;
  }
}

export function downloadVAPFiles(result: VAPConversionResult, baseName: string) {
  const videoUrl = URL.createObjectURL(result.videoBlob);
  const videoLink = document.createElement('a');
  videoLink.href = videoUrl;
  videoLink.download = `${baseName}.mp4`;
  document.body.appendChild(videoLink);
  videoLink.click();
  document.body.removeChild(videoLink);
  URL.revokeObjectURL(videoUrl);

  const configBlob = new Blob([JSON.stringify(result.configJson, null, 2)], { type: 'application/json' });
  const configUrl = URL.createObjectURL(configBlob);
  const configLink = document.createElement('a');
  configLink.href = configUrl;
  configLink.download = `${baseName}_config.json`;
  document.body.appendChild(configLink);
  configLink.click();
  document.body.removeChild(configLink);
  URL.revokeObjectURL(configUrl);
}

export async function createVAPCFile(result: VAPConversionResult): Promise<Blob> {
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  zip.file('video.mp4', result.videoBlob);
  zip.file('vapc.json', JSON.stringify(result.configJson));
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 9 } });
}

export async function downloadVAPCFile(result: VAPConversionResult, baseName: string) {
  const vapcBlob = await createVAPCFile(result);
  const url = URL.createObjectURL(vapcBlob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${baseName}.vapc`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
