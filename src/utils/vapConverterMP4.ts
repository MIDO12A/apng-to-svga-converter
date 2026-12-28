import { ExtractedFrame } from '../types';
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';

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
  
  const freeBoxBuffer = new ArrayBuffer(8);
  const freeView = new DataView(freeBoxBuffer);
  freeView.setUint32(0, 8, false);
  freeView.setUint8(4, 'f'.charCodeAt(0));
  freeView.setUint8(5, 'r'.charCodeAt(0));
  freeView.setUint8(6, 'e'.charCodeAt(0));
  freeView.setUint8(7, 'e'.charCodeAt(0));
  
  const originalBuffer = await mp4Blob.arrayBuffer();
  const originalUint8 = new Uint8Array(originalBuffer);
  const ftypSize = readUInt32BE(originalUint8, 0);
  
  const part1 = originalUint8.slice(0, ftypSize);
  const part2 = originalUint8.slice(ftypSize);
  
  const combinedSize = part1.length + vapcBoxSize + 8 + part2.length;
  const combinedBuffer = new ArrayBuffer(combinedSize);
  const combinedView = new Uint8Array(combinedBuffer);
  
  let offset = 0;
  combinedView.set(part1, offset);
  offset += part1.length;
  combinedView.set(new Uint8Array(vapcBoxBuffer), offset);
  offset += vapcBoxSize;
  combinedView.set(new Uint8Array(freeBoxBuffer), offset);
  offset += 8;
  combinedView.set(part2, offset);
  
  return new Blob([combinedBuffer], { type: 'video/mp4' });
}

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
    await ffmpegInstance.load({
      coreURL: await toBlobURL('/ffmpeg/ffmpeg-core.js', 'text/javascript'),
      wasmURL: await toBlobURL('/ffmpeg/ffmpeg-core.wasm', 'application/wasm'),
    });
    ffmpegLoaded = true;
    console.log('[FFmpeg] Loaded!');
  }
  return ffmpegInstance;
}

export interface VAPConversionOptions {
  width: number;
  height: number;
  fps: number;
  version?: '0.5' | '1.0';
  alphaLayout?: 'horizontal' | 'vertical';
  onProgress?: (progress: number, message: string) => void;
}

export interface VAPConversionResult {
  videoBlob: Blob;
  configJson: any;
  size: number;
}

export async function convertAPNGToVAPMP4(
  frames: ExtractedFrame[],
  options: VAPConversionOptions
): Promise<VAPConversionResult> {
  const { width, height, fps, version = '0.5', alphaLayout = 'horizontal', onProgress } = options;

  onProgress?.(0, 'Loading FFmpeg...');
  const ffmpeg = await loadFFmpeg();

  onProgress?.(10, 'Preparing frames...');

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

  const canvas = document.createElement('canvas');
  canvas.width = videoWidth;
  canvas.height = videoHeight;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Failed to get 2d context');

  // Decode frames lazily - one at a time to avoid exhausting RAM.
  onProgress?.(20, 'Drawing frames...');
  const frameFiles: string[] = [];

  for (let i = 0; i < frames.length; i++) {
    const img = await createImageBitmap(frames[i].blob);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, videoWidth, videoHeight);
    ctx.drawImage(img, 0, 0, width, height);

    const tempAlphaCanvas = document.createElement('canvas');
    tempAlphaCanvas.width = alphaWidth;
    tempAlphaCanvas.height = alphaHeight;
    const tempAlphaCtx = tempAlphaCanvas.getContext('2d', { alpha: true, willReadFrequently: true });
    if (tempAlphaCtx) {
      tempAlphaCtx.drawImage(img, 0, 0, alphaWidth, alphaHeight);
      const alphaData = tempAlphaCtx.getImageData(0, 0, alphaWidth, alphaHeight);
      const data = alphaData.data;
      for (let j = 0; j < data.length; j += 4) {
        const alpha = data[j + 3];
        data[j] = alpha;
        data[j + 1] = alpha;
        data[j + 2] = alpha;
        data[j + 3] = 255;
      }
      tempAlphaCtx.putImageData(alphaData, 0, 0);
      ctx.drawImage(tempAlphaCanvas, alphaX, alphaY, alphaWidth, alphaHeight);
    }

    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/png'));
    const fileName = `${String(i).padStart(3, '0')}.png`;
    await ffmpeg.writeFile(fileName, await fetchFile(blob));
    frameFiles.push(fileName);
    img.close();

    onProgress?.(20 + Math.round((frames.length > 0 ? (i / frames.length) : 0) * 50), `Processing ${i + 1}/${frames.length}`);
  }

  onProgress?.(70, 'Encoding MP4...');

  await ffmpeg.exec([
    '-framerate', fps.toString(),
    '-i', '%03d.png',
    '-pix_fmt', 'yuv420p',
    '-vcodec', 'libx264',
    '-b:v', '2000k',
    '-profile:v', 'main',
    '-level', '4.0',
    '-bf', '0',
    '-bufsize', '2000k',
    '-y', 'output.mp4'
  ]);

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

  onProgress?.(97, 'Embedding vapc box...');
  videoBlob = await embedVAPCConfig(videoBlob, configJson);

  onProgress?.(100, 'Done!');

  return {
    videoBlob,
    configJson,
    size: videoBlob.size
  };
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
