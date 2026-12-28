import { decodeSVGA } from './svgaService';
import { ExtractedFrame, SVGAMovieEntity } from '../types';

async function loadImageFromBytes(bytes: Uint8Array): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([bytes], { type: 'image/png' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to load image from bytes'));
    };
    img.src = url;
  });
}

export async function extractFramesFromSVGA(
  buffer: ArrayBuffer,
  name: string
): Promise<{
  width: number;
  height: number;
  fps: number;
  frames: ExtractedFrame[];
}> {
  const svgaData = await decodeSVGA(buffer);

  const width = svgaData.params.viewBoxWidth;
  const height = svgaData.params.viewBoxHeight;
  const fps = svgaData.params.fps;
  const frameCount = svgaData.params.frames;
  const frameDuration = 1000 / fps;

  // Load all images
  const images: Record<string, HTMLImageElement> = {};
  for (const [key, bytes] of Object.entries(svgaData.images)) {
    images[key] = await loadImageFromBytes(bytes);
  }

  // Create canvas to render frames
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  if (!ctx) {
    throw new Error('Failed to get canvas context');
  }

  const frames: ExtractedFrame[] = [];

  // Render each frame
  for (let frameIdx = 0; frameIdx < frameCount; frameIdx++) {
    // Clear canvas with transparent background
    ctx.clearRect(0, 0, width, height);

    // Render each sprite
    for (const sprite of svgaData.sprites) {
      if (!sprite.imageKey || !images[sprite.imageKey]) continue;

      const spriteFrame = sprite.frames[frameIdx];
      if (!spriteFrame || spriteFrame.alpha <= 0.001) continue;

      ctx.save();
      ctx.globalAlpha = spriteFrame.alpha;

      // Apply transform if available
      if (spriteFrame.transform) {
        const { a, b, c, d, tx, ty } = spriteFrame.transform;
        ctx.transform(a, b, c, d, tx, ty);
      }

      // Draw the image
      const img = images[sprite.imageKey];
      const layout = spriteFrame.layout || { x: 0, y: 0, width: img.width, height: img.height };
      ctx.drawImage(
        img,
        layout.x,
        layout.y,
        layout.width,
        layout.height
      );

      ctx.restore();
    }

    // Capture the frame
    const blob = await new Promise<Blob>((resolve) => {
      canvas.toBlob((b) => resolve(b!), 'image/png');
    });
    const url = URL.createObjectURL(blob);

    frames.push({
      index: frameIdx,
      width,
      height,
      left: 0,
      top: 0,
      delay: frameDuration,
      disposeOp: 0,
      blendOp: 0,
      blob,
      url
    });
  }

  return {
    width,
    height,
    fps,
    frames
  };
}
