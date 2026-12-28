import { useState, useRef, useCallback, useEffect, useMemo, CSSProperties, Fragment } from 'react';
import JSZip from 'jszip';
import {
  Upload,
  Download,
  Eye,
  Trash2,
  X,
  Images,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import {
  generateImageThumbnail,
  isImageFile,
  extensionOf,
  formatFileSize,
  ImageMeta,
} from '../utils/imageGallery';

interface GalleryItem {
  id: number;
  file: File;
  name: string;
  status: 'queued' | 'processing' | 'ready' | 'error';
  error?: string;
  /** Object URL of the original file (preview + fallback thumbnail). */
  fullUrl: string;
  /** Object URL shown in the grid (downscaled PNG when rasterizable). */
  thumbUrl?: string;
  /** Rasterized thumbnail blob, when generation succeeded. */
  thumbBlob?: Blob;
  meta?: ImageMeta;
}

let nextId = 1;

function stemOf(name: string): string {
  return name.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, '_').trim() || 'image';
}

function downloadName(item: GalleryItem): string {
  return `${stemOf(item.name)}.${extensionOf(item.file)}`;
}

function dedupedName(base: string, ext: string, used: Set<string>): string {
  let fname = `${base}.${ext}`;
  let n = 1;
  while (used.has(fname)) {
    fname = `${base}_${n++}.${ext}`;
  }
  used.add(fname);
  return fname;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---- Virtual grid constants ----
const MIN_CARD_W = 150;
const CARD_INFO_H = 92; // fixed height of the info/button block under the thumb
const GRID_GAP = 16;
const VIEWPORT_H = 560; // scroll area height in px
const OVERSCAN_ROWS = 2;

export default function ImagesGallery() {
  const [items, setItems] = useState<GalleryItem[]>([]);
  const itemsRef = useRef<GalleryItem[]>([]);
  const itemMapRef = useRef(new Map<number, GalleryItem>());
  const queueRef = useRef<number[]>([]);
  const [processing, setProcessing] = useState(false);
  const processingRef = useRef(false);
  const cancelRef = useRef(false);
  const [isDragging, setIsDragging] = useState(false);
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [zipping, setZipping] = useState(false);
  const [zippingThumbs, setZippingThumbs] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Virtual scroll state
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [containerW, setContainerW] = useState(1200);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  // Track container width for column count
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) setContainerW(e.contentRect.width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const syncItems = useCallback((next: GalleryItem[]) => {
    itemsRef.current = next;
    const map = new Map<number, GalleryItem>();
    for (const it of next) map.set(it.id, it);
    itemMapRef.current = map;
  }, []);

  const patchItem = useCallback((id: number, patch: Partial<GalleryItem>) => {
    setItems((prev) => {
      const next = prev.map((it) => {
        if (it.id !== id) return it;
        const merged = { ...it, ...patch };
        itemMapRef.current.set(id, merged);
        return merged;
      });
      itemsRef.current = next;
      return next;
    });
  }, []);

  const revokeItemUrls = useCallback((item: GalleryItem) => {
    URL.revokeObjectURL(item.fullUrl);
    if (item.thumbUrl && item.thumbUrl !== item.fullUrl) URL.revokeObjectURL(item.thumbUrl);
  }, []);

  // Drains the queue one file at a time, generating a downscaled PNG
  // thumbnail per image (falls back to the original file when the browser
  // cannot rasterize it, e.g. some SVG/ICO variants).
  const drainQueue = useCallback(async () => {
    if (processingRef.current) return;
    processingRef.current = true;
    setProcessing(true);
    cancelRef.current = false;

    for (;;) {
      const id = queueRef.current.shift();
      if (id === undefined || cancelRef.current) break;
      const next = itemMapRef.current.get(id);
      if (!next || next.status !== 'queued') continue;

      patchItem(next.id, { status: 'processing' });

      try {
        const { blob, meta } = await generateImageThumbnail(next.file, 512);
        const thumbUrl = URL.createObjectURL(blob);
        patchItem(next.id, { status: 'ready', thumbUrl, thumbBlob: blob, meta });
      } catch {
        patchItem(next.id, { status: 'ready', thumbUrl: next.fullUrl });
      }
      // Let the browser breathe between files
      await new Promise((r) => setTimeout(r, 0));
    }

    processingRef.current = false;
    setProcessing(false);
  }, [patchItem]);

  const addFiles = useCallback((fileList: FileList | File[]) => {
    const imageFiles = Array.from(fileList).filter(isImageFile);
    if (imageFiles.length === 0) return;

    const current = itemsRef.current;
    const existing = new Set(current.map((p) => p.file.name + ':' + p.file.size));
    const fresh = imageFiles
      .filter((f) => !existing.has(f.name + ':' + f.size))
      .map<GalleryItem>((f) => ({
        id: nextId++,
        file: f,
        name: f.name,
        status: 'queued',
        fullUrl: URL.createObjectURL(f),
      }));
    if (fresh.length === 0) return;

    const merged = [...current, ...fresh];
    syncItems(merged);
    setItems(merged);
    queueRef.current.push(...fresh.map((f) => f.id));
    drainQueue();
  }, [drainQueue, syncItems]);

  const removeItem = useCallback((id: number) => {
    const it = itemMapRef.current.get(id);
    if (it) revokeItemUrls(it);
    itemMapRef.current.delete(id);
    const next = itemsRef.current.filter((p) => p.id !== id);
    itemsRef.current = next;
    setItems(next);
    if (previewId === id) setPreviewId(null);
  }, [previewId, revokeItemUrls]);

  const clearAll = useCallback(() => {
    cancelRef.current = true;
    itemsRef.current.forEach(revokeItemUrls);
    itemsRef.current = [];
    itemMapRef.current.clear();
    queueRef.current = [];
    setItems([]);
    setProcessing(false);
    processingRef.current = false;
    setScrollTop(0);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [revokeItemUrls]);

  const downloadItem = useCallback((item: GalleryItem) => {
    downloadBlob(item.file, downloadName(item));
  }, []);

  // ZIP of the original image files (renamed copies).
  const downloadAllZip = useCallback(async () => {
    const ready = itemsRef.current.filter((i) => i.status !== 'error');
    if (ready.length === 0) return;
    setZipping(true);
    try {
      const zip = new JSZip();
      const usedNames = new Set<string>();
      for (const item of ready) {
        zip.file(dedupedName(stemOf(item.name), extensionOf(item.file), usedNames), item.file);
      }
      const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
      downloadBlob(blob, `images-gallery-${ready.length}-files.zip`);
    } finally {
      setZipping(false);
    }
  }, []);

  // ZIP of the generated PNG thumbnails.
  const downloadAllImagesZip = useCallback(async () => {
    const ready = itemsRef.current.filter((i) => i.status === 'ready' && i.thumbBlob);
    if (ready.length === 0) return;
    setZippingThumbs(true);
    try {
      const zip = new JSZip();
      const usedNames = new Set<string>();
      for (const item of ready) {
        zip.file(dedupedName(stemOf(item.name), 'png', usedNames), item.thumbBlob!);
      }
      const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
      downloadBlob(blob, `images-gallery-${ready.length}-images.zip`);
    } finally {
      setZippingThumbs(false);
    }
  }, []);

  const previewItem = (previewId !== null ? itemMapRef.current.get(previewId) : null) || null;

  // ---- Virtual grid math ----
  const cols = Math.max(1, Math.floor((containerW + GRID_GAP) / (MIN_CARD_W + GRID_GAP)));
  const cardW = (containerW - (cols - 1) * GRID_GAP) / cols;
  const cardH = cardW + CARD_INFO_H;
  const rowH = cardH + GRID_GAP;
  const totalRows = Math.ceil(items.length / cols);
  const totalH = totalRows * rowH;

  const startRow = Math.max(0, Math.floor(scrollTop / rowH) - OVERSCAN_ROWS);
  const endRow = Math.min(totalRows, Math.ceil((scrollTop + VIEWPORT_H) / rowH) + OVERSCAN_ROWS);

  const visibleItems = useMemo(() => {
    const start = startRow * cols;
    const end = Math.min(items.length, endRow * cols);
    return items.slice(start, end).map((item, idx) => ({
      item,
      row: Math.floor((start + idx) / cols),
      col: (start + idx) % cols,
    }));
  }, [items, startRow, endRow, cols]);

  // Position each visible card absolutely inside the tall spacer
  const cardNodes = visibleItems.map(({ item, row, col }) => (
    <Fragment key={item.id}>
      <GalleryCard
        item={item}
        style={{
          position: 'absolute' as const,
          left: col * (cardW + GRID_GAP),
          top: row * rowH,
          width: cardW,
        }}
        onPreview={() => item.status === 'ready' && setPreviewId(item.id)}
        onRename={(name) => patchItem(item.id, { name })}
        onDownload={() => downloadItem(item)}
        onRemove={() => removeItem(item.id)}
      />
    </Fragment>
  ));

  const doneCount = items.filter((i) => i.status === 'ready' || i.status === 'error').length;
  const activeCount = items.filter((i) => i.status === 'queued' || i.status === 'processing').length;
  const pct = doneCount + activeCount > 0 ? (doneCount / (doneCount + activeCount)) * 100 : 0;
  const thumbCount = items.filter((i) => i.status === 'ready' && i.thumbBlob).length;

  return (
    <div className="w-full flex flex-col gap-6">
      {/* Header / controls */}
      <div className="bg-white rounded-2xl border border-zinc-200 p-6 shadow-sm flex flex-col gap-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-teal-600 rounded-xl flex items-center justify-center text-white">
              <Images className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-zinc-900">Images Gallery / معرض الصور</h2>
              <p className="text-xs text-zinc-500">
                {items.length.toLocaleString()} file{items.length === 1 ? '' : 's'} • unlimited • virtualized grid
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 rounded-lg bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 transition-colors flex items-center gap-2"
            >
              <Upload className="w-4 h-4" /> Add image files
            </button>
            {items.length > 0 && (
              <>
                <button
                  onClick={downloadAllZip}
                  disabled={zipping || items.every((i) => i.status === 'error')}
                  className="px-4 py-2 rounded-lg bg-zinc-800 text-white text-sm font-semibold hover:bg-zinc-900 transition-colors flex items-center gap-2 disabled:opacity-50"
                >
                  {zipping ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                  {zipping ? 'Zipping...' : `Download all (${items.length.toLocaleString()})`}
                </button>
                <button
                  onClick={downloadAllImagesZip}
                  disabled={zippingThumbs || thumbCount === 0}
                  className="px-4 py-2 rounded-lg border border-teal-600 bg-teal-50 text-teal-700 text-sm font-semibold hover:bg-teal-100 transition-colors flex items-center gap-2 disabled:opacity-50"
                  title="Download all thumbnails as one ZIP of PNG images"
                >
                  {zippingThumbs ? <Loader2 className="w-4 h-4 animate-spin" /> : <Images className="w-4 h-4" />}
                  {zippingThumbs ? 'Zipping...' : `Download images (${thumbCount.toLocaleString()})`}
                </button>
                <button
                  onClick={clearAll}
                  className="px-4 py-2 rounded-lg border border-zinc-200 text-zinc-600 text-sm font-semibold hover:bg-zinc-50 transition-colors flex items-center gap-2"
                >
                  <Trash2 className="w-4 h-4" /> Clear
                </button>
              </>
            )}
          </div>
        </div>

        {/* Progress */}
        {processing && (
          <div className="flex items-center gap-3">
            <Loader2 className="w-4 h-4 animate-spin text-teal-600" />
            <div className="flex-1 h-2 bg-zinc-100 rounded-full overflow-hidden">
              <div className="h-full bg-teal-600 transition-all" style={{ width: `${pct}%` }} />
            </div>
            <span className="text-xs font-mono text-zinc-500">{doneCount}/{doneCount + activeCount} done</span>
          </div>
        )}

        {/* Drop zone */}
        <div
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            addFiles(e.dataTransfer.files);
          }}
          className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-all ${
            isDragging ? 'border-teal-600 bg-teal-50' : 'border-zinc-200 hover:border-teal-500 hover:bg-zinc-50'
          }`}
        >
          <Upload className={`w-6 h-6 mx-auto mb-2 ${isDragging ? 'text-teal-600' : 'text-zinc-400'}`} />
          <p className="text-sm font-medium text-zinc-700">
            Drag & drop image files here, or click to browse
          </p>
          <p className="text-xs text-zinc-400 mt-1">
            PNG, JPG, WebP, GIF, SVG, BMP, AVIF • no file limit • thumbnails generate one at a time
          </p>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {/* Virtualized grid */}
      {items.length > 0 && (
        <div
          ref={scrollRef}
          onScroll={(e) => setScrollTop((e.target as HTMLDivElement).scrollTop)}
          className="relative bg-white rounded-2xl border border-zinc-200 shadow-sm overflow-y-auto"
          style={{ height: VIEWPORT_H }}
        >
          <div className="relative" style={{ height: totalH, width: '100%' }}>
            {cardNodes}
          </div>
        </div>
      )}

      {/* Preview modal */}
      {previewItem && (
        <ImagePreviewModal item={previewItem} onClose={() => setPreviewId(null)} onDownload={downloadItem} />
      )}
    </div>
  );
}

interface GalleryCardProps {
  item: GalleryItem;
  style: CSSProperties;
  onPreview: () => void;
  onRename: (name: string) => void;
  onDownload: () => void;
  onRemove: () => void;
}

function GalleryCard({
  item,
  style,
  onPreview,
  onRename,
  onDownload,
  onRemove,
}: GalleryCardProps) {
  return (
    <div
      className="bg-white rounded-xl border border-zinc-200 overflow-hidden shadow-sm flex flex-col"
      style={style}
    >
      {/* Thumbnail */}
      <div
        className="group relative flex-1 min-h-0 bg-zinc-100 flex items-center justify-center cursor-pointer checkerboard"
        style={{ aspectRatio: '1 / 1' }}
        onClick={onPreview}
        title={item.status === 'ready' ? 'Click to preview image' : undefined}
      >
        {item.status === 'processing' || item.status === 'queued' ? (
          <div className="flex flex-col items-center gap-2 text-zinc-400">
            <Loader2 className="w-6 h-6 animate-spin" />
            <span className="text-[10px] font-mono">{item.status}</span>
          </div>
        ) : item.status === 'error' ? (
          <div className="flex flex-col items-center gap-1 text-red-400 px-2 text-center">
            <AlertTriangle className="w-6 h-6" />
            <span className="text-[10px] font-mono break-all">{item.error}</span>
          </div>
        ) : item.thumbUrl ? (
          <img
            src={item.thumbUrl}
            alt={item.name}
            className="absolute inset-0 w-full h-full object-contain"
            loading="lazy"
            decoding="async"
          />
        ) : null}
        {item.status === 'ready' && (
          <div className="absolute top-2 right-2 w-6 h-6 bg-teal-600 rounded-full flex items-center justify-center text-white opacity-0 group-hover:opacity-100 transition-opacity">
            <Eye className="w-3 h-3" />
          </div>
        )}
      </div>

      {/* Info + controls - fixed height keeps the virtual math correct */}
      <div className="p-2 flex flex-col gap-1.5" style={{ height: CARD_INFO_H }}>
        <input
          type="text"
          value={item.name}
          onChange={(e) => onRename(e.target.value)}
          className="w-full text-[11px] font-mono bg-zinc-50 border border-zinc-200 rounded-md px-2 py-1.5 text-zinc-800 outline-none focus:border-teal-500 focus:bg-white"
          title="Rename file"
        />
        <div className="text-[10px] font-mono text-zinc-400 flex justify-between px-0.5 h-3.5">
          <span>{item.meta ? `${item.meta.width}×${item.meta.height}` : ''}</span>
          <span>{formatFileSize(item.file.size)}</span>
        </div>
        <div className="flex gap-1.5">
          <button
            onClick={onDownload}
            disabled={item.status === 'error'}
            className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-md bg-teal-50 text-teal-700 text-[11px] font-semibold hover:bg-teal-100 transition-colors disabled:opacity-40"
            title="Download to device"
          >
            <Download className="w-3.5 h-3.5" /> Save
          </button>
          <button
            onClick={onRemove}
            className="px-2 py-1.5 rounded-md bg-zinc-50 text-zinc-500 hover:bg-red-50 hover:text-red-600 transition-colors"
            title="Remove"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Modal that shows the original image at full size.
 */
function ImagePreviewModal({
  item,
  onClose,
  onDownload,
}: {
  item: GalleryItem;
  onClose: () => void;
  onDownload: (item: GalleryItem) => void;
}) {
  return (
    <div
      className="fixed inset-0 z-[100] bg-black/70 flex items-center justify-center p-6"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3 border-b border-zinc-100">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-zinc-900 truncate">{item.name}</h3>
            <p className="text-[11px] text-zinc-500 font-mono">
              {item.meta ? `${item.meta.width}×${item.meta.height} • ` : ''}
              {formatFileSize(item.file.size)} • {extensionOf(item.file).toUpperCase()}
            </p>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-zinc-100 text-zinc-500">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="bg-zinc-900 checkerboard flex items-center justify-center p-6 min-h-[300px]">
          <img
            src={item.fullUrl}
            alt={item.name}
            className="max-w-full max-h-[60vh] object-contain rounded-lg"
          />
        </div>

        <div className="flex items-center justify-center gap-3 px-5 py-4 border-t border-zinc-100">
          <button
            onClick={() => onDownload(item)}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-zinc-800 text-white text-sm font-semibold hover:bg-zinc-900 transition-colors"
          >
            <Download className="w-4 h-4" /> Download
          </button>
        </div>
      </div>
    </div>
  );
}
