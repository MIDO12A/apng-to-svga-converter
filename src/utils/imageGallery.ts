export interface ImageMeta {
  width: number;
  height: number;
}

const IMAGE_EXTENSIONS = new Set([
  'png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'avif', 'ico', 'tif', 'tiff',
]);

export function isImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) return true;
  const ext = file.name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  return !!ext && IMAGE_EXTENSIONS.has(ext);
}

export function extensionOf(file: File): string {
  const ext = file.name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if (ext) return ext;
  const mime = file.type || '';
  const map: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/svg+xml': 'svg',
    'image/bmp': 'bmp',
    'image/avif': 'avif',
  };
  return map[mime] || 'png';
}

/**
 * Rasterizes the first frame of an image into a PNG thumbnail (maxDim on
 * the longest side, never upscaled). Throws for images the browser cannot
 * decode into a canvas (e.g. some SVG/ICO variants) - callers fall back to
 * showing the original file directly.
 */
export async function generateImageThumbnail(
  file: Blob,
  maxDim = 512,
): Promise<{ blob: Blob; meta: ImageMeta }> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const width = img.naturalWidth;
    const height = img.naturalHeight;
    if (!width || !height) throw new Error('Could not read image dimensions');
    if (width > 16384 || height > 16384) throw new Error(`Image too large: ${width}x${height}`);

    const scale = Math.min(1, maxDim / Math.max(width, height));
    const cw = Math.max(1, Math.round(width * scale));
    const ch = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0, cw, ch);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Thumbnail encode failed'))), 'image/png');
    });
    return { blob, meta: { width, height } };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
