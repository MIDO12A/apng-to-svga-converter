import { useState, useRef, useCallback, useEffect, useMemo, CSSProperties, Fragment } from 'react';
import JSZip from 'jszip';
import {
  Upload,
  Download,
  Play,
  Pause,
  RotateCcw,
  Camera,
  Trash2,
  X,
  Layers,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import {
  renderAlphaVideoThumbnail,
  buildMergedAlphaCanvas,
  removeBackgroundFromCanvas,
  removeBackgroundML,
  cleanCutoutAlpha,
  cropToSquareWithPadding,
  describeLayout,
  AlphaVideoMeta,
} from '../utils/alphaVideoGallery';
import { formatFileSize } from '../utils/imageGallery';

interface GalleryItem {
  id: number;
  file: File;
  name: string;
  status: 'queued' | 'processing' | 'ready' | 'error';
  error?: string;
  thumbUrl?: string;
  meta?: AlphaVideoMeta;
}

let nextId = 1;

function stemOf(name: string): string {
  return name.replace(/\.mp4$/i, '').replace(/[\\/:*?"<>|]/g, '_').trim() || 'video';
}

function downloadName(item: GalleryItem): string {
  return `${stemOf(item.name)}.mp4`;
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

export default function AlphaVideoGallery() {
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

  const revokeThumb = useCallback((item: GalleryItem) => {
    if (item.thumbUrl) URL.revokeObjectURL(item.thumbUrl);
  }, []);

  // Drains the queue one file at a time. Thumbnails are small static PNGs
  // and the grid is virtualized, so tens of thousands of files stay
  // usable; no <video> elements exist in the grid (only in the preview).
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
        const { blob, meta } = await renderAlphaVideoThumbnail(next.file, 512);
        const thumbUrl = URL.createObjectURL(blob);
        patchItem(next.id, { status: 'ready', thumbUrl, meta });
      } catch (err: any) {
        patchItem(next.id, { status: 'error', error: err?.message || 'Failed to render' });
      }
      // Let the browser breathe between files
      await new Promise((r) => setTimeout(r, 0));
    }

    processingRef.current = false;
    setProcessing(false);
  }, [patchItem]);

  const addFiles = useCallback((fileList: FileList | File[]) => {
    const videoFiles = Array.from(fileList).filter(
      (f) => f.name.toLowerCase().endsWith('.mp4')
    );
    if (videoFiles.length === 0) return;

    const current = itemsRef.current;
    const existing = new Set(current.map((p) => p.file.name + ':' + p.file.size));
    const fresh = videoFiles
      .filter((f) => !existing.has(f.name + ':' + f.size))
      .map<GalleryItem>((f) => ({
        id: nextId++,
        file: f,
        name: f.name,
        status: 'queued',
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
    if (it) revokeThumb(it);
    itemMapRef.current.delete(id);
    const next = itemsRef.current.filter((p) => p.id !== id);
    itemsRef.current = next;
    setItems(next);
    if (previewId === id) setPreviewId(null);
  }, [previewId, revokeThumb]);

  const clearAll = useCallback(() => {
    cancelRef.current = true;
    itemsRef.current.forEach(revokeThumb);
    itemsRef.current = [];
    itemMapRef.current.clear();
    queueRef.current = [];
    setItems([]);
    setProcessing(false);
    processingRef.current = false;
    setScrollTop(0);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [revokeThumb]);

  const downloadItem = useCallback((item: GalleryItem) => {
    downloadBlob(item.file, downloadName(item));
  }, []);

  // ZIP of the original video files (renamed copies).
  const downloadAllZip = useCallback(async () => {
    const ready = itemsRef.current.filter((i) => i.status !== 'error');
    if (ready.length === 0) return;
    setZipping(true);
    try {
      const zip = new JSZip();
      const usedNames = new Set<string>();
      for (const item of ready) {
        zip.file(dedupedName(stemOf(item.name), 'mp4', usedNames), item.file);
      }
      const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
      downloadBlob(blob, `mp4alpha-gallery-${ready.length}-files.zip`);
    } finally {
      setZipping(false);
    }
  }, []);

  // ZIP of the merged frame thumbnails.
  const downloadAllImagesZip = useCallback(async () => {
    const ready = itemsRef.current.filter((i) => i.status === 'ready' && i.thumbUrl);
    if (ready.length === 0) return;
    setZippingThumbs(true);
    try {
      const zip = new JSZip();
      const usedNames = new Set<string>();
      for (const item of ready) {
        const fname = dedupedName(stemOf(item.name), 'png', usedNames);
        const blob = await (await fetch(item.thumbUrl!)).blob();
        zip.file(fname, blob);
      }
      const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
      downloadBlob(blob, `mp4alpha-gallery-${ready.length}-images.zip`);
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
  const thumbCount = items.filter((i) => i.status === 'ready' && i.thumbUrl).length;

  return (
    <div className="w-full flex flex-col gap-6">
      {/* Header / controls */}
      <div className="bg-white rounded-2xl border border-zinc-200 p-6 shadow-sm flex flex-col gap-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-teal-600 rounded-xl flex items-center justify-center text-white">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-zinc-900">MP4 Alpha Gallery / معرض فيديو ألفا</h2>
              <p className="text-xs text-zinc-500">
                {items.length.toLocaleString()} file{items.length === 1 ? '' : 's'} • 50,000+ files ready • virtualized grid • channels auto-detected
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 rounded-lg bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 transition-colors flex items-center gap-2"
            >
              <Upload className="w-4 h-4" /> Add .mp4 files
            </button>
            {items.length > 0 && (
              <>
                <button
                  onClick={downloadAllZip}
                  disabled={zipping || items.every((i) => i.status === 'error')}
                  className="px-4 py-2 rounded-lg bg-zinc-800 text-white text-sm font-semibold hover:bg-zinc-900 transition-colors flex items-center gap-2 disabled:opacity-50"
                >
                  {zipping ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                  {zipping ? 'Zipping...' : `Download all clips (${items.length.toLocaleString()})`}
                </button>
                <button
                  onClick={downloadAllImagesZip}
                  disabled={zippingThumbs || thumbCount === 0}
                  className="px-4 py-2 rounded-lg border border-teal-600 bg-teal-50 text-teal-700 text-sm font-semibold hover:bg-teal-100 transition-colors flex items-center gap-2 disabled:opacity-50"
                  title="Download all thumbnails as one ZIP of PNG images"
                >
                  {zippingThumbs ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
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
            Drag & drop dual-alpha .mp4 files here, or click to browse
          </p>
          <p className="text-xs text-zinc-400 mt-1">
            RGB/Alpha channels and direction are detected automatically (VAP rects or stacked halves) • visible cards autoplay muted, max 6 at once • only visible cards render
          </p>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".mp4"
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
        <AlphaVideoPreviewModal item={previewItem} onClose={() => setPreviewId(null)} onDownloadClip={downloadItem} />
      )}
    </div>
  );
}

// ---- Auto-playing grid preview ----
// Only cards actually inside the viewport play (muted), capped at a fixed
// number of concurrent players so the browser never melts down - the rest
// keep showing their static merged thumbnail. Slots are retried on a short
// interval so a visible card starts as soon as a slot frees up.
const MAX_CONCURRENT_PLAYERS = 6;
let activePlayerCount = 0;

function AutoPlayThumb({ item }: { item: GalleryItem }) {
  const meta = item.meta!;
  const isDual = meta.isDualAlpha;
  const wrapRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef(0);
  const playingRef = useRef(false);
  const startedRef = useRef(false);
  const [url, setUrl] = useState<string | null>(null);
  const [, setStartedTick] = useState(0);

  useEffect(() => {
    const u = URL.createObjectURL(item.file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [item.file]);

  const stopPlayback = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    videoRef.current?.pause();
    if (playingRef.current) {
      playingRef.current = false;
      activePlayerCount = Math.max(0, activePlayerCount - 1);
    }
    if (startedRef.current) {
      startedRef.current = false;
      setStartedTick((n) => n + 1);
    }
  }, []);

  const startPlayback = useCallback(() => {
    const video = videoRef.current;
    if (!video || playingRef.current) return;
    if (activePlayerCount >= MAX_CONCURRENT_PLAYERS) return;
    activePlayerCount++;
    playingRef.current = true;
    video.play().catch(() => undefined);

    if (!isDual) {
      startedRef.current = true;
      setStartedTick((n) => n + 1);
      return;
    }

    const srcCanvas = document.createElement('canvas');
    let lastTs = 0;
    const loop = (ts: number) => {
      if (!playingRef.current) return;
      rafRef.current = requestAnimationFrame(loop);
      if (ts - lastTs < 33) return; // ~30fps is plenty for grid previews
      lastTs = ts;
      const v = videoRef.current;
      const canvas = canvasRef.current;
      if (!v || !canvas || v.readyState < 2) return;
      srcCanvas.width = v.videoWidth;
      srcCanvas.height = v.videoHeight;
      srcCanvas.getContext('2d')!.drawImage(v, 0, 0);
      const merged = buildMergedAlphaCanvas(srcCanvas, meta, 320);
      const ctx = canvas.getContext('2d')!;
      if (canvas.width !== merged.width || canvas.height !== merged.height) {
        canvas.width = merged.width;
        canvas.height = merged.height;
      }
      ctx.drawImage(merged, 0, 0);
      if (!startedRef.current) {
        startedRef.current = true;
        setStartedTick((n) => n + 1);
      }
    };
    rafRef.current = requestAnimationFrame(loop);
  }, [isDual, meta]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    let timer: number | undefined;
    const io = new IntersectionObserver((entries) => {
      const entry = entries[0];
      if (entry.isIntersecting) {
        startPlayback();
        timer = window.setInterval(startPlayback, 350);
      } else {
        if (timer) window.clearInterval(timer);
        stopPlayback();
      }
    }, { threshold: 0.3 });
    io.observe(el);
    return () => {
      io.disconnect();
      if (timer) window.clearInterval(timer);
      stopPlayback();
    };
  }, [startPlayback, stopPlayback]);

  return (
    <div ref={wrapRef} className="absolute inset-0">
      {item.thumbUrl && (
        <img
          src={item.thumbUrl}
          alt={item.name}
          className="absolute inset-0 w-full h-full object-contain"
          loading="lazy"
          decoding="async"
        />
      )}
      {isDual ? (
        <>
          <video
            ref={videoRef}
            src={url ?? undefined}
            muted
            loop
            playsInline
            preload="auto"
            className="absolute w-px h-px opacity-0 pointer-events-none"
          />
          <canvas
            ref={canvasRef}
            className="absolute inset-0 w-full h-full object-contain"
          />
        </>
      ) : (
        <video
          ref={videoRef}
          src={url ?? undefined}
          poster={item.thumbUrl}
          muted
          loop
          playsInline
          preload="auto"
          className="absolute inset-0 w-full h-full object-contain bg-transparent"
        />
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
  const badge = item.meta
    ? item.meta.isDualAlpha
      ? item.meta.layout === 'vertical' ? 'DUAL V' : 'DUAL H'
      : 'MP4'
    : null;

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
        title={item.status === 'ready' ? 'Click to play with merged alpha' : undefined}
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
          item.meta ? (
            <AutoPlayThumb item={item} />
          ) : (
            <img
              src={item.thumbUrl}
              alt={item.name}
              className="absolute inset-0 w-full h-full object-contain"
              loading="lazy"
              decoding="async"
            />
          )
        ) : null}
        {badge && (
          <span className={`absolute top-2 left-2 px-1.5 py-0.5 rounded text-[9px] font-bold text-white ${item.meta!.isDualAlpha ? 'bg-teal-600' : 'bg-zinc-700'}`}>
            {badge}
          </span>
        )}
        {item.status === 'ready' && (
          <div className="absolute top-2 right-2 w-6 h-6 bg-teal-600 rounded-full flex items-center justify-center text-white opacity-0 group-hover:opacity-100 transition-opacity">
            <Play className="w-3 h-3" />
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
          {item.meta ? (
            <>
              <span>{item.meta.width}×{item.meta.height}</span>
              <span>{item.meta.durationSec.toFixed(1)}s</span>
            </>
          ) : <span />}
        </div>
        <div className="flex gap-1.5">
          <button
            onClick={onDownload}
            disabled={item.status === 'error'}
            className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-md bg-teal-50 text-teal-700 text-[11px] font-semibold hover:bg-teal-100 transition-colors disabled:opacity-40"
            title="Download clip to device"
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

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

/**
 * Preview player: dual-alpha clips play through a WebGL shader that merges
 * the auto-detected RGB/Alpha rects (same rect-uniform approach as
 * VideoAlphaPlayer's VAP mode); plain MP4s use a native <video>.
 * Frame capture downloads the current merged frame as PNG.
 */
function AlphaVideoPreviewModal({
  item,
  onClose,
  onDownloadClip,
}: {
  item: GalleryItem;
  onClose: () => void;
  onDownloadClip: (item: GalleryItem) => void;
}) {
  const meta = item.meta;
  const isDual = !!meta?.isDualAlpha && !!meta.alphaRect;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const seekRef = useRef<HTMLInputElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const [playing, setPlaying] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [ready, setReady] = useState(false);
  const [frameBusy, setFrameBusy] = useState(false);

  const maxDim = 640;
  const scale = meta ? Math.min(1, maxDim / Math.max(meta.width, meta.height)) : 1;
  const pw = meta ? Math.max(2, Math.round(meta.width * scale)) : 480;
  const ph = meta ? Math.max(2, Math.round(meta.height * scale)) : 480;

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const url = URL.createObjectURL(item.file);
    video.src = url;
    video.load();
    const onMeta = () => {
      setReady(true);
      video.play().catch(() => setPlaying(false));
    };
    const onErr = () => setErrorMsg('Failed to load video');
    video.addEventListener('loadedmetadata', onMeta);
    video.addEventListener('error', onErr);
    return () => {
      video.removeEventListener('loadedmetadata', onMeta);
      video.removeEventListener('error', onErr);
      video.pause();
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
    };
  }, [item.file]);

  // WebGL merge loop (dual-alpha only)
  useEffect(() => {
    if (!isDual || !meta) return;
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;
    const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true });
    if (!gl) {
      setErrorMsg('WebGL not supported');
      return;
    }

    const vsSource = `
      attribute vec2 aPosition;
      attribute vec2 aTexCoord;
      varying vec2 vTexCoord;
      void main() {
        gl_Position = vec4(aPosition, 0.0, 1.0);
        vTexCoord = aTexCoord;
      }
    `;
    const fsSource = `
      precision mediump float;
      uniform sampler2D uSampler;
      uniform vec4 uRgbRect;
      uniform vec4 uAlphaRect;
      varying vec2 vTexCoord;
      void main() {
        vec2 rgbCoord = vec2(uRgbRect.x + vTexCoord.x * uRgbRect.z, uRgbRect.y + vTexCoord.y * uRgbRect.w);
        vec2 alphaCoord = vec2(uAlphaRect.x + vTexCoord.x * uAlphaRect.z, uAlphaRect.y + vTexCoord.y * uAlphaRect.w);
        vec4 rgbSample = texture2D(uSampler, rgbCoord);
        vec4 alphaSample = texture2D(uSampler, alphaCoord);
        gl_FragColor = vec4(rgbSample.rgb, alphaSample.r);
      }
    `;
    const createShader = (type: number, source: string) => {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      return shader;
    };
    const program = gl.createProgram()!;
    gl.attachShader(program, createShader(gl.VERTEX_SHADER, vsSource));
    gl.attachShader(program, createShader(gl.FRAGMENT_SHADER, fsSource));
    gl.linkProgram(program);
    gl.useProgram(program);

    const vertices = new Float32Array([-1, -1, 0, 0, 1, -1, 1, 0, -1, 1, 0, 1, 1, 1, 1, 1]);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(program, 'aPosition');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 16, 0);
    const aTex = gl.getAttribLocation(program, 'aTexCoord');
    gl.enableVertexAttribArray(aTex);
    gl.vertexAttribPointer(aTex, 2, gl.FLOAT, false, 16, 8);

    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    // Normalized rects -> GL texture space (uploaded with FLIP_Y).
    const rgb = meta.rgbRect;
    const alp = meta.alphaRect!;
    const uRgb = gl.getUniformLocation(program, 'uRgbRect');
    const uAlpha = gl.getUniformLocation(program, 'uAlphaRect');
    gl.uniform4f(uRgb, rgb.x, 1 - (rgb.y + rgb.h), rgb.w, rgb.h);
    gl.uniform4f(uAlpha, alp.x, 1 - (alp.y + alp.h), alp.w, alp.h);

    let raf = 0;
    let cancelled = false;
    const render = () => {
      if (cancelled) return;
      if (video.readyState >= video.HAVE_CURRENT_DATA) {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        const dur = video.duration || 0;
        if (seekRef.current && dur > 0) seekRef.current.value = String((video.currentTime / dur) * 1000);
        if (timeRef.current) timeRef.current.textContent = `${formatTime(video.currentTime)} / ${formatTime(dur)}`;
      }
      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [isDual, meta]);

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => undefined);
      setPlaying(true);
    } else {
      video.pause();
      setPlaying(false);
    }
  };

  const replay = () => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = 0;
    video.play().catch(() => undefined);
    setPlaying(true);
  };

  const onSeek = (value: number) => {
    const video = videoRef.current;
    if (!video || !video.duration) return;
    video.currentTime = (value / 1000) * video.duration;
  };

  const downloadFrame = async () => {
    const video = videoRef.current;
    if (!video || !meta || video.readyState < 2 || frameBusy) return;
    setFrameBusy(true);
    try {
      const src = document.createElement('canvas');
      src.width = video.videoWidth;
      src.height = video.videoHeight;
      src.getContext('2d')!.drawImage(video, 0, 0);

      let out = buildMergedAlphaCanvas(src, meta, 1280);
      // If the merged result is essentially opaque (plain video without a
      // real alpha mask, or a mask that did not yield transparency), remove
      // the background with the ML model (offline, from /models/); if that
      // fails, fall back to the edge flood-fill cutout.
      const sampleCtx = out.getContext('2d', { willReadFrequently: true })!;
      const sampleData = sampleCtx.getImageData(0, 0, out.width, out.height).data;
      let transparent = 0;
      let sampled = 0;
      for (let i = 3; i < sampleData.length; i += 16 * 4) {
        sampled++;
        if (sampleData[i] < 128) transparent++;
      }
      if (!sampled || transparent / sampled < 0.02) {
        try {
          out = await removeBackgroundML(out);
        } catch (mlErr) {
          console.warn('[Alpha Video Gallery] ML background removal failed, using flood-fill fallback:', mlErr);
          out = removeBackgroundFromCanvas(out, 1280);
        }
        // Estimated masks (ML/flood) get hole-filling + speck cleanup so
        // the subject comes out solid like a clean cutout. Real alpha
        // channels skip this - their enclosed holes are intentional.
        out = cleanCutoutAlpha(out);
      }

      // Center the subject in a square 1:1 frame with 5% padding.
      out = cropToSquareWithPadding(out);

      const blob = await new Promise<Blob | null>((res) => out.toBlob(res, 'image/png'));
      if (blob) downloadBlob(blob, `${stemOf(item.name)}-frame.png`);
    } catch (err) {
      console.error('[Alpha Video Gallery] Frame download failed:', err);
    } finally {
      setFrameBusy(false);
    }
  };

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
            {meta && (
              <p className="text-[11px] text-zinc-500 font-mono">
                {meta.width}×{meta.height} • {meta.durationSec.toFixed(2)}s • {describeLayout(meta)} • {formatFileSize(item.file.size)}
              </p>
            )}
          </div>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-zinc-100 text-zinc-500">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="bg-zinc-900 checkerboard flex flex-col items-center justify-center p-6 min-h-[300px] gap-4">
          {errorMsg ? (
            <div className="flex flex-col items-center gap-3 text-red-400">
              <AlertTriangle className="w-8 h-8" />
              <span className="text-sm font-mono">{errorMsg}</span>
            </div>
          ) : isDual ? (
            <>
              <canvas
                ref={canvasRef}
                width={pw}
                height={ph}
                style={{ width: pw, height: ph }}
                className="max-w-full max-h-[55vh] rounded-lg"
              />
              <video
                ref={videoRef}
                muted
                loop
                playsInline
                preload="auto"
                className="absolute w-px h-px opacity-0 pointer-events-none"
              />
            </>
          ) : (
            <video
              ref={videoRef}
              controls
              autoPlay
              loop
              muted
              playsInline
              style={{ width: pw, height: ph }}
              className="max-w-full max-h-[55vh] object-contain rounded-lg bg-black"
            />
          )}

          {ready && !errorMsg && isDual && (
            <div className="flex items-center gap-3 w-full max-w-xl">
              <button
                onClick={togglePlay}
                className="flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 transition-colors"
              >
                {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                {playing ? 'Pause' : 'Play'}
              </button>
              <button
                onClick={replay}
                className="p-2 rounded-lg border border-zinc-600 text-zinc-200 hover:bg-zinc-800 transition-colors"
                title="Replay"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <input
                ref={seekRef}
                type="range"
                min={0}
                max={1000}
                defaultValue={0}
                onChange={(e) => onSeek(Number(e.target.value))}
                className="flex-1 accent-teal-500"
              />
              <span ref={timeRef} className="text-xs font-mono text-zinc-400 whitespace-nowrap">0:00.0 / 0:00.0</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-center gap-3 px-5 py-4 border-t border-zinc-100 flex-wrap">
          <button
            onClick={downloadFrame}
            disabled={!ready || !!errorMsg || frameBusy}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 transition-colors disabled:opacity-40"
            title="Download the current frame as a transparent 1:1 cutout (subject only, background removed)"
          >
            {frameBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
            {frameBusy ? 'Removing BG...' : 'Download frame'}
          </button>
          <button
            onClick={() => onDownloadClip(item)}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-zinc-800 text-white text-sm font-semibold hover:bg-zinc-900 transition-colors"
          >
            <Download className="w-4 h-4" /> Download clip
          </button>
        </div>
      </div>
    </div>
  );
}
