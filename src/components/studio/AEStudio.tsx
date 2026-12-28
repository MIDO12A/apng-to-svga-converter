import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  Eraser,
  FilePlus,
  FolderOpen,
  Hand,
  Loader2,
  Maximize2,
  Minimize2,
  MousePointer2,
  Redo2,
  Settings,
  SlidersHorizontal,
  Tag,
  Trash2,
  Undo2,
  Wand2,
  ZoomIn,
} from 'lucide-react';
import { extractAudioFromMP4 } from '../../utils/mp4FrameExtractor';
import {
  AE_COLOR_LABELS,
  DecomposedTransform,
  EraserMode,
  KeyframeEasing,
  LayerColorAdjustment,
  StudioComposition,
  StudioLayerMeta,
  StudioSnapshot,
  StudioTool,
  TrackProperty,
  VAPXTagItem,
  ViewportBgMode,
} from './studioTypes';
import {
  applyColorAdjustmentsToBytes,
  applyShapeMaskToBytes,
  bakeMatteIntoImageBytes,
  buildLayerMetasFromMovie,
  cloneStudioState,
  compPointToLayerImagePoint,
  compPointToLayerLocalPoint,
  composeFrameTransform,
  composeFrameTransformAnchored,
  createBlankStudioComposition,
  createShapeMatteBytes,
  decomposeFrameTransform,
  eraseBrushStrokeOnBytes,
  exportStudioAEProject,
  exportStudioSVGA,
  exportStudioSVGAFlattened,
  exportStudioVAP,
  flattenStudioMovie,
  getImageDimensionsFromBytes,
  interpolateSpriteByKeyframes,
  layerImageScaleRatio,
  magicEraseColorOnBytes,
  MaskShapeType,
  renderTextLayerPNG,
  TextLayerOptions,
  unpackFileToStudio,
} from './studioEngine';
import StudioAssetsTagsPanel from './StudioAssetsTagsPanel';
import StudioViewport from './StudioViewport';
import StudioInspector from './StudioInspector';
import StudioTimeline from './StudioTimeline';
import {
  loadPresets,
  parsePresetImport,
  persistPresets,
  StudioMotionPreset,
} from './studioPresets';

interface AEStudioProps {
  /** Optional initial SVGA movie from Converter mode */
  initialSvgaBlob?: Blob | null;
  initialFileName?: string;
}

export default function AEStudio({ initialSvgaBlob, initialFileName }: AEStudioProps) {
  const [comp, setComp] = useState<StudioComposition>(() =>
    createBlankStudioComposition(500, 500, 24, 60, 'Composition 1')
  );
  const [selectedLayerIdx, setSelectedLayerIdx] = useState<number | null>(null);
  const [selectedTagId, setSelectedTagId] = useState<string | null>(null);
  const [currentFrame, setCurrentFrame] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loop, setLoop] = useState(true);

  const [activeTool, setActiveTool] = useState<StudioTool>('select');
  const [eraserMode, setEraserMode] = useState<EraserMode>('heal');
  const [cloneSource, setCloneSource] = useState<{
    compPt: { x: number; y: number };
    imgPt: { x: number; y: number };
  } | null>(null);
  const [brushSize, setBrushSize] = useState(24);
  const [brushHardness, setBrushHardness] = useState(0.75);
  const [magicTolerance, setMagicTolerance] = useState(35);
  const [magicContiguous, setMagicContiguous] = useState(true);
  const [magicFillBg, setMagicFillBg] = useState(true);
  const [eraserApplyAll, setEraserApplyAll] = useState(false);
  const [allLayersSelected, setAllLayersSelected] = useState(false);
  const [presets, setPresets] = useState<StudioMotionPreset[]>(() => loadPresets());

  useEffect(() => {
    persistPresets(presets);
  }, [presets]);

  const [showGuides, setShowGuides] = useState(true);
  const [showTagPreview, setShowTagPreview] = useState(true);
  const [bgMode, setBgMode] = useState<ViewportBgMode>('checker');
  const [customBgColor] = useState('#141416');

  const [imageElements, setImageElements] = useState<Record<string, HTMLImageElement>>({});
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  const imageCacheRef = useRef<
    Record<string, { bytes: Uint8Array; img: HTMLImageElement; thumbUrl: string }>
  >({});
  const originalImagesRef = useRef<Record<string, Uint8Array>>({});
  const studioRootRef = useRef<HTMLDivElement>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [undoStack, setUndoStack] = useState<StudioSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<StudioSnapshot[]>([]);

  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [showCompModal, setShowCompModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);

  // Export VAP Settings
  const [vapVersion, setVapVersion] = useState<'0.5' | '1.0'>('0.5');
  const [vapCodec, setVapCodec] = useState<'h264' | 'h265'>('h264');
  const [vapQualityMode, setVapQualityMode] = useState<'crf' | 'bitrate'>('crf');
  const [vapCrf, setVapCrf] = useState(26);
  const [vapBitrate, setVapBitrate] = useState(2500);
  const [vapAlphaScale, setVapAlphaScale] = useState<0.5 | 1>(0.5);
  const [includeHiddenLayers, setIncludeHiddenLayers] = useState(false);

  // Composition Settings draft
  const [compDraft, setCompDraft] = useState({ width: 500, height: 500, fps: 24, frames: 60 });

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 3200);
  };

  // Load initial SVGA blob if user opened Studio after loading/compiling a file
  const loadedInitialRef = useRef<Blob | null>(null);
  useEffect(() => {
    if (initialSvgaBlob && initialSvgaBlob !== loadedInitialRef.current && comp.movie.sprites.length === 0) {
      loadedInitialRef.current = initialSvgaBlob;
      const f = new File([initialSvgaBlob], initialFileName || 'project.svga', {
        type: 'application/octet-stream',
      });
      handleOpenFile(f);
    }
  }, [initialSvgaBlob]);

  // Incremental image + thumbnail cache (decodes only added/modified image keys for instant speed)
  useEffect(() => {
    let cancelled = false;
    const images = comp.movie.images || {};
    const keys = Object.keys(images);

    // Revoke removed keys
    Object.keys(imageCacheRef.current).forEach((cachedKey) => {
      if (!images[cachedKey]) {
        URL.revokeObjectURL(imageCacheRef.current[cachedKey].thumbUrl);
        delete imageCacheRef.current[cachedKey];
      }
    });

    if (keys.length === 0) {
      setImageElements({});
      setThumbUrls({});
      return;
    }

    const keysToDecode = keys.filter((k) => {
      const cached = imageCacheRef.current[k];
      return !cached || cached.bytes !== images[k];
    });

    if (keysToDecode.length === 0) {
      const elMap: Record<string, HTMLImageElement> = {};
      const urlMap: Record<string, string> = {};
      keys.forEach((k) => {
        const c = imageCacheRef.current[k];
        if (c) {
          elMap[k] = c.img;
          urlMap[k] = c.thumbUrl;
        }
      });
      setImageElements(elMap);
      setThumbUrls(urlMap);
      return;
    }

    (async () => {
      await Promise.all(
        keysToDecode.map(
          (k) =>
            new Promise<void>((res) => {
              const bytes = images[k];
              if (!originalImagesRef.current[k]) {
                originalImagesRef.current[k] = new Uint8Array(bytes);
              }
              const prevCached = imageCacheRef.current[k];
              const thumbUrl = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
              const img = new Image();
              img.onload = () => {
                if (prevCached && prevCached.thumbUrl !== thumbUrl) {
                  URL.revokeObjectURL(prevCached.thumbUrl);
                }
                imageCacheRef.current[k] = { bytes, img, thumbUrl };
                res();
              };
              img.onerror = () => {
                URL.revokeObjectURL(thumbUrl);
                res();
              };
              img.src = thumbUrl;
            })
        )
      );

      if (cancelled) return;
      const elMap: Record<string, HTMLImageElement> = {};
      const urlMap: Record<string, string> = {};
      keys.forEach((k) => {
        const c = imageCacheRef.current[k];
        if (c) {
          elMap[k] = c.img;
          urlMap[k] = c.thumbUrl;
        }
      });
      setImageElements(elMap);
      setThumbUrls(urlMap);
    })();

    return () => {
      cancelled = true;
    };
  }, [comp.movie.images]);

  // Revoke cached thumbnail URLs only when AEStudio unmounts
  useEffect(() => {
    return () => {
      Object.keys(imageCacheRef.current).forEach((k) => {
        URL.revokeObjectURL(imageCacheRef.current[k].thumbUrl);
      });
      imageCacheRef.current = {};
    };
  }, []);

  // Smooth requestAnimationFrame Playback Loop
  useEffect(() => {
    if (!isPlaying) return;
    const fps = Math.max(1, comp.movie.params.fps || 24);
    const total = Math.max(1, comp.movie.params.frames || 1);
    const frameDuration = 1000 / fps;
    let rafId = 0;
    let lastTime = performance.now();
    let acc = 0;

    const tick = (now: number) => {
      acc += now - lastTime;
      lastTime = now;
      if (acc >= frameDuration) {
        const steps = Math.floor(acc / frameDuration);
        acc -= steps * frameDuration;
        setCurrentFrame((prev) => {
          const next = prev + steps;
          if (next >= total) {
            if (!loop) {
              setIsPlaying(false);
              return total - 1;
            }
            return next % total;
          }
          return next;
        });
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, loop, comp.movie.params.fps, comp.movie.params.frames]);

  const pushHistory = useCallback(() => {
    const snap = cloneStudioState(comp.movie, comp.layerMetas, comp.vapxTags);
    setUndoStack((s) => [...s.slice(-19), snap]);
    setRedoStack([]);
  }, [comp.movie, comp.layerMetas, comp.vapxTags]);

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    const currentSnap = cloneStudioState(comp.movie, comp.layerMetas, comp.vapxTags);
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s.slice(-19), currentSnap]);
    setComp((c) => ({ ...c, movie: prev.movie, layerMetas: prev.layerMetas, vapxTags: prev.vapxTags }));
    setSelectedLayerIdx((idx) => {
      if (prev.movie.sprites.length === 0) return null;
      if (idx === null) return 0;
      return Math.min(idx, prev.movie.sprites.length - 1);
    });
    notify('تراجع (Undo)');
  }, [undoStack, comp.movie, comp.layerMetas, comp.vapxTags]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    const currentSnap = cloneStudioState(comp.movie, comp.layerMetas, comp.vapxTags);
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s.slice(-19), currentSnap]);
    setComp((c) => ({ ...c, movie: next.movie, layerMetas: next.layerMetas, vapxTags: next.vapxTags }));
    setSelectedLayerIdx((idx) => {
      if (next.movie.sprites.length === 0) return null;
      if (idx === null) return 0;
      return Math.min(idx, next.movie.sprites.length - 1);
    });
    notify('إعادة (Redo)');
  }, [redoStack, comp.movie, comp.layerMetas, comp.vapxTags]);

  const handleOpenFile = async (file: File) => {
    setBusyMessage(`جاري تفكيك ${file.name}...`);
    setIsPlaying(false);
    try {
      const unpacked = await unpackFileToStudio(file);
      originalImagesRef.current = {};
      Object.keys(unpacked.movie.images).forEach((k) => {
        originalImagesRef.current[k] = new Uint8Array(unpacked.movie.images[k]);
      });
      setComp(unpacked);
      setUndoStack([]);
      setRedoStack([]);
      setCurrentFrame(0);
      setSelectedLayerIdx(unpacked.movie.sprites.length > 0 ? 0 : null);
      setSelectedTagId(unpacked.vapxTags.length > 0 ? unpacked.vapxTags[0].id : null);
      setCompDraft({
        width: unpacked.movie.params.viewBoxWidth,
        height: unpacked.movie.params.viewBoxHeight,
        fps: unpacked.movie.params.fps,
        frames: unpacked.movie.params.frames,
      });
      notify(`تم تفكيك ${file.name} (${unpacked.movie.sprites.length} طبقة)`);
    } catch (err: any) {
      notify(err?.message || 'فشل فتح وتفكيك الملف');
    } finally {
      setBusyMessage(null);
    }
  };

  const handleNewComp = () => {
    const fresh = createBlankStudioComposition(500, 500, 24, 60, 'New Composition');
    originalImagesRef.current = {};
    setComp(fresh);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedLayerIdx(null);
    setCurrentFrame(0);
    setCompDraft({ width: 500, height: 500, fps: 24, frames: 60 });
    notify('تم إنشاء كومبوزيشن جديد');
  };

  const handleTransformChange = (
    layerIdx: number,
    patch: Partial<DecomposedTransform>,
    applyAllFrames = false
  ) => {
    setComp((prev) => {
      const sprite = prev.movie.sprites[layerIdx];
      if (!sprite) return prev;
      const img = sprite.imageKey ? imageElements[sprite.imageKey] : undefined;
      const fbW = img?.naturalWidth || prev.movie.params.viewBoxWidth;
      const fbH = img?.naturalHeight || prev.movie.params.viewBoxHeight;
      const anchorLocal = prev.layerMetas[layerIdx]?.anchorLocal;

      const nextFrames = sprite.frames.map((fr, idx) => {
        if (applyAllFrames || idx === currentFrame) {
          return composeFrameTransformAnchored(fr, patch, anchorLocal, fbW, fbH);
        }
        return fr;
      });

      const nextSprites = [...prev.movie.sprites];
      nextSprites[layerIdx] = { ...sprite, frames: nextFrames };

      return { ...prev, movie: { ...prev.movie, sprites: nextSprites } };
    });
  };

  // Anchor point: convert the dropped comp position into the layer's local
  // (pre-transform) space and store it - rotation/scale then pivot around it.
  const handleAnchorPointChange = (layerIdx: number, compX: number, compY: number) => {
    const local = compPointToLayerLocalPoint(comp.movie, layerIdx, currentFrame, compX, compY);
    if (!local) return;
    pushHistory();
    setComp((prev) => ({
      ...prev,
      layerMetas: prev.layerMetas.map((m, i) =>
        i === layerIdx ? { ...m, anchorLocal: { x: local.x, y: local.y } } : m
      ),
    }));
    notify('✓ تم تعيين نقطة الارتكاز');
  };

  const handleToggleKeyframe = (layerIdx: number, prop: TrackProperty, frameIdx = currentFrame) => {
    pushHistory();
    setComp((prev) => {
      const metas = [...prev.layerMetas];
      const meta = metas[layerIdx];
      if (!meta) return prev;
      const list = meta.keyframes[prop];
      const exists = list.includes(frameIdx);
      const nextList = exists ? list.filter((x) => x !== frameIdx) : [...list, frameIdx].sort((a, b) => a - b);
      metas[layerIdx] = {
        ...meta,
        keyframes: { ...meta.keyframes, [prop]: nextList },
      };
      return { ...prev, layerMetas: metas };
    });
  };

  const handleInterpolateTrack = (layerIdx: number, prop: TrackProperty, easing: KeyframeEasing) => {
    pushHistory();
    setComp((prev) => {
      const sprite = prev.movie.sprites[layerIdx];
      const meta = prev.layerMetas[layerIdx];
      if (!sprite || !meta) return prev;
      const updated = interpolateSpriteByKeyframes(sprite, meta.keyframes[prop], prop, easing);
      const nextSprites = [...prev.movie.sprites];
      nextSprites[layerIdx] = updated;
      return { ...prev, movie: { ...prev.movie, sprites: nextSprites } };
    });
    notify(`تم توليد الحركة البينية لـ ${prop}`);
  };

  const handleImportImageLayer = async (file: File) => {
    pushHistory();
    const bytes = new Uint8Array(await file.arrayBuffer());
    const dims = await getImageDimensionsFromBytes(bytes);
    const key = `layer_${Date.now()}`;
    originalImagesRef.current[key] = bytes;

    setComp((prev) => {
      const total = Math.max(1, prev.movie.params.frames || 60);
      const frames = Array.from({ length: total }, () => ({
        alpha: 1,
        layout: { x: 0, y: 0, width: dims.w, height: dims.h },
        transform: {
          a: 1,
          b: 0,
          c: 0,
          d: 1,
          tx: Math.round((prev.movie.params.viewBoxWidth - dims.w) / 2),
          ty: Math.round((prev.movie.params.viewBoxHeight - dims.h) / 2),
        },
        shapes: [],
        clipPath: '',
      }));

      const nextSprite = { imageKey: key, frames };
      const nextMeta: StudioLayerMeta = {
        id: `layer_${Date.now()}`,
        name: file.name.replace(/\.[^/.]+$/, ''),
        visible: true,
        solo: false,
        locked: false,
        expanded: false,
        colorLabel: AE_COLOR_LABELS[prev.movie.sprites.length % AE_COLOR_LABELS.length],
        isDynamicTag: false,
        tagName: key,
        keyframes: { position: [0], scale: [0], rotation: [0], opacity: [0] },
        easing: 'linear',
      };

      const nextSprites = [...prev.movie.sprites, nextSprite];
      const nextMetas = [...prev.layerMetas, nextMeta];
      setSelectedLayerIdx(nextSprites.length - 1);
      return {
        ...prev,
        movie: {
          ...prev.movie,
          images: { ...prev.movie.images, [key]: bytes },
          sprites: nextSprites,
        },
        layerMetas: nextMetas,
      };
    });
    notify('تمت إضافة الصورة كطبقة جديدة');
  };

  const handleInjectFileIntoComp = async (file: File) => {
    if (file.type.startsWith('image/')) {
      return handleImportImageLayer(file);
    }
    setBusyMessage(`جاري حقن طبقات ${file.name}...`);
    pushHistory();
    try {
      const imported = await unpackFileToStudio(file);
      const prefix = `inj_${Date.now()}_`;

      setComp((prev) => {
        const targetFrames = Math.max(prev.movie.params.frames, imported.movie.params.frames);
        const nextImages = { ...prev.movie.images };
        Object.keys(imported.movie.images).forEach((k) => {
          const nk = `${prefix}${k}`;
          nextImages[nk] = imported.movie.images[k];
          originalImagesRef.current[nk] = new Uint8Array(imported.movie.images[k]);
        });

        const padFrames = (frames: any[]) => {
          const out = [...frames];
          while (out.length < targetFrames) {
            out.push({ alpha: 0, layout: { x: 0, y: 0, width: 100, height: 100 }, transform: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 } });
          }
          return out.slice(0, targetFrames);
        };

        const existingSprites = prev.movie.sprites.map((s) => ({ ...s, frames: padFrames(s.frames) }));
        const injectedSprites = imported.movie.sprites.map((s) => ({
          ...s,
          imageKey: s.imageKey ? `${prefix}${s.imageKey}` : s.imageKey,
          matteKey: s.matteKey ? `${prefix}${s.matteKey}` : s.matteKey,
          frames: padFrames(s.frames),
        }));

        const injectedMetas = imported.layerMetas.map((m, i) => ({
          ...m,
          id: `${prefix}${m.id}_${i}`,
          name: `${prefix}${m.name}`,
        }));

        return {
          ...prev,
          movie: {
            ...prev.movie,
            params: { ...prev.movie.params, frames: targetFrames },
            images: nextImages,
            sprites: [...existingSprites, ...injectedSprites],
          },
          layerMetas: [...prev.layerMetas, ...injectedMetas],
          vapxTags: [...prev.vapxTags, ...imported.vapxTags],
        };
      });

      notify(`تم حقن ${imported.movie.sprites.length} طبقة بنجاح`);
    } catch (err: any) {
      notify(err?.message || 'فشل حقن الملف');
    } finally {
      setBusyMessage(null);
    }
  };

  const handleReplaceAssetBytes = async (imageKey: string, file: File) => {
    pushHistory();
    const bytes = new Uint8Array(await file.arrayBuffer());
    originalImagesRef.current[imageKey] = bytes;
    setComp((prev) => ({
      ...prev,
      movie: { ...prev.movie, images: { ...prev.movie.images, [imageKey]: bytes } },
    }));
    notify(`تم استبدال الأصل ${imageKey}`);
  };

  const handleDownloadAsset = (imageKey: string) => {
    const bytes = comp.movie.images[imageKey];
    if (!bytes) return;
    const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${imageKey}.png`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDeleteUnusedAssets = () => {
    pushHistory();
    const used = new Set<string>();
    comp.movie.sprites.forEach((s) => {
      if (s.imageKey) used.add(s.imageKey);
      if (s.matteKey) used.add(s.matteKey);
    });
    const nextImages: Record<string, Uint8Array> = {};
    Object.keys(comp.movie.images).forEach((k) => {
      if (used.has(k)) nextImages[k] = comp.movie.images[k];
    });
    const removed = Object.keys(comp.movie.images).length - Object.keys(nextImages).length;
    setComp((prev) => ({ ...prev, movie: { ...prev.movie, images: nextImages } }));
    notify(`تم تنظيف ${removed} أصل غير مستخدم`);
  };

  const handleRenameLayerKey = (layerIdx: number, nextKey: string, isDynamicTag: boolean) => {
    const cleanKey = nextKey.trim();
    if (!cleanKey) return;
    const targetSprite = comp.movie.sprites[layerIdx];
    if (!targetSprite) return;
    const oldKey = targetSprite.imageKey;
    if (oldKey === cleanKey && comp.layerMetas[layerIdx]?.isDynamicTag === isDynamicTag) return;

    pushHistory();
    setComp((prev) => {
      const sprite = prev.movie.sprites[layerIdx];
      if (!sprite) return prev;
      const prevKey = sprite.imageKey;
      const nextImages = { ...prev.movie.images };
      let finalKey = cleanKey;

      // Avoid overwriting a different unrelated asset if key already exists
      if (prevKey !== cleanKey && nextImages[cleanKey]) {
        let suffix = 1;
        while (nextImages[`${cleanKey}_${suffix}`]) suffix++;
        finalKey = `${cleanKey}_${suffix}`;
      }

      if (prevKey && prevKey !== finalKey && nextImages[prevKey]) {
        nextImages[finalKey] = nextImages[prevKey];
        if (originalImagesRef.current[prevKey]) {
          originalImagesRef.current[finalKey] = originalImagesRef.current[prevKey];
        }
        const stillUsed = prev.movie.sprites.some(
          (s, i) => i !== layerIdx && (s.imageKey === prevKey || s.matteKey === prevKey)
        );
        if (!stillUsed) delete nextImages[prevKey];
      }

      const nextSprites = prev.movie.sprites.map((s, i) => {
        if (i === layerIdx) return { ...s, imageKey: finalKey };
        if (s.matteKey === prevKey && !nextImages[prevKey]) return { ...s, matteKey: finalKey };
        return s;
      });
      const nextMetas = prev.layerMetas.map((m, i) =>
        i === layerIdx ? { ...m, name: finalKey, tagName: finalKey, isDynamicTag } : m
      );
      return {
        ...prev,
        movie: { ...prev.movie, images: nextImages, sprites: nextSprites },
        layerMetas: nextMetas,
      };
    });
    notify(`تم تغيير اسم الطبقة إلى ${cleanKey}`);
  };

  // Layers targeted by eraser strokes: the selected layer, or every visible
  // unlocked layer when "apply to all" is enabled. Deduped by imageKey.
  const getEraserTargets = (fallbackIdx: number): Map<string, number> => {
    const targets = new Map<string, number>();
    const indices = eraserApplyAll
      ? comp.movie.sprites.map((_, i) => i)
      : [fallbackIdx];
    for (const i of indices) {
      const sprite = comp.movie.sprites[i];
      const key = sprite?.imageKey;
      if (!key || !comp.movie.images[key]) continue;
      if (eraserApplyAll) {
        const meta = comp.layerMetas[i];
        if (meta && (!meta.visible || meta.locked)) continue;
      }
      if (!targets.has(key)) targets.set(key, i);
    }
    return targets;
  };

  const handleBrushStroke = async (
    layerIdx: number,
    compPoints: Array<{ x: number; y: number }>,
    altPressed: boolean
  ) => {
    const effectiveMode: EraserMode = altPressed && eraserMode === 'erase' ? 'restore' : eraserMode;
    const targets = getEraserTargets(layerIdx);
    if (targets.size === 0) return;

    if (effectiveMode === 'clone' && !cloneSource) {
      notify('اضغط Alt + نقر على الخلفية لتحديد مصدر النسخ أولاً');
      return;
    }

    pushHistory();
    const nextImages = { ...comp.movie.images };
    let touched = 0;
    let failed = 0;
    // Apply layer-by-layer: commit each healed image immediately so the user
    // sees progressive updates, then yield so GC can reclaim memory before
    // the next (potentially huge) layer is decoded/in-painted.
    const yieldToGC = () => new Promise<void>((r) => setTimeout(r, 30));
    for (const [key, spriteIdx] of targets) {
      try {
        const imgPts = compPoints
          .map((p) =>
            compPointToLayerImagePoint(comp.movie, imageElements, spriteIdx, currentFrame, p.x, p.y)
          )
          .filter((p): p is { x: number; y: number } => p !== null);
        if (imgPts.length === 0) continue;

        const scale = layerImageScaleRatio(comp.movie, imageElements, spriteIdx, currentFrame);
        const radius = Math.max(1, brushSize * scale);

        // Skip layers whose image doesn't overlap the stroke at all -
        // avoids decoding/re-encoding full images for nothing (OOM guard)
        const imgEl = imageElements[key];
        const iw = imgEl?.naturalWidth || 0;
        const ih = imgEl?.naturalHeight || 0;
        const hits =
          iw > 0 &&
          ih > 0 &&
          imgPts.some((p) => p.x > -radius && p.x < iw + radius && p.y > -radius && p.y < ih + radius);
        if (!hits) continue;

        let cloneOffset: { dx: number; dy: number } | null = null;
        if (effectiveMode === 'clone' && cloneSource) {
          const src = compPointToLayerImagePoint(
            comp.movie,
            imageElements,
            spriteIdx,
            currentFrame,
            cloneSource.compPt.x,
            cloneSource.compPt.y
          );
          if (src) cloneOffset = { dx: src.x - imgPts[0].x, dy: src.y - imgPts[0].y };
        }

        nextImages[key] = await eraseBrushStrokeOnBytes(
          nextImages[key],
          imgPts,
          radius,
          brushHardness,
          effectiveMode,
          originalImagesRef.current[key],
          cloneOffset
        );
        touched++;
        // Commit this layer's result immediately - progressive visual update
        setComp((prev) => ({
          ...prev,
          movie: { ...prev.movie, images: { ...prev.movie.images, [key]: nextImages[key] } },
        }));
        await yieldToGC();
      } catch {
        failed++;
      }
    }
    if (touched === 0) {
      if (failed > 0) notify(`⚠️ فشل تعديل ${failed} طبقة`);
      return;
    }
    const scope = eraserApplyAll ? ` على ${touched} طبقة` : '';
    const failNote = failed > 0 ? ` (${failed} فشلت)` : '';
    if (effectiveMode === 'heal') {
      notify(`✓ تمت إزالة الكائن وتعبئة الخلفية تلقائياً${scope}${failNote}`);
    } else if (eraserApplyAll) {
      notify(`تم تطبيق التعديل${scope}${failNote}`);
    }
  };

  const handleMagicEraseClick = async (layerIdx: number, compX: number, compY: number) => {
    const targets = getEraserTargets(layerIdx);
    if (targets.size === 0) return;

    pushHistory();
    const nextImages = { ...comp.movie.images };
    let touched = 0;
    let failed = 0;
    const yieldToGC = () => new Promise<void>((r) => setTimeout(r, 30));
    for (const [key, spriteIdx] of targets) {
      try {
        const pt = compPointToLayerImagePoint(
          comp.movie,
          imageElements,
          spriteIdx,
          currentFrame,
          compX,
          compY
        );
        if (!pt) continue;

        // Skip images the click doesn't reach (OOM guard for batch edits)
        const imgEl = imageElements[key];
        const iw = imgEl?.naturalWidth || 0;
        const ih = imgEl?.naturalHeight || 0;
        const margin = 64;
        if (iw > 0 && ih > 0 && (pt.x < -margin || pt.x > iw + margin || pt.y < -margin || pt.y > ih + margin)) {
          continue;
        }

        nextImages[key] = await magicEraseColorOnBytes(
          nextImages[key],
          pt.x,
          pt.y,
          magicTolerance,
          magicContiguous,
          magicFillBg
        );
        touched++;
        setComp((prev) => ({
          ...prev,
          movie: { ...prev.movie, images: { ...prev.movie.images, [key]: nextImages[key] } },
        }));
        await yieldToGC();
      } catch {
        failed++;
      }
    }
    if (touched === 0) {
      if (failed > 0) notify(`⚠️ فشل تعديل ${failed} طبقة`);
      return;
    }
    const scope = eraserApplyAll ? ` على ${touched} طبقة` : '';
    notify(`${magicFillBg ? '✓ تمت إزالة الكائن وتعبئة الخلفية' : 'تمت إزالة المنطقة/اللون'}${scope}`);
  };

  const handleResetLayerImage = (layerIdx: number) => {
    const key = comp.movie.sprites[layerIdx]?.imageKey;
    if (!key || !originalImagesRef.current[key]) return;
    pushHistory();
    setComp((prev) => ({
      ...prev,
      movie: {
        ...prev.movie,
        images: { ...prev.movie.images, [key]: new Uint8Array(originalImagesRef.current[key]) },
      },
    }));
    notify('تمت استعادة الصورة الأصلية');
  };

  const handleApplyShapeCrop = async (layerIdx: number, shape: MaskShapeType, invert: boolean) => {
    const key = comp.movie.sprites[layerIdx]?.imageKey;
    if (!key || !comp.movie.images[key]) return;
    pushHistory();
    const cropped = await applyShapeMaskToBytes(comp.movie.images[key], shape, invert);
    setComp((prev) => ({
      ...prev,
      movie: { ...prev.movie, images: { ...prev.movie.images, [key]: cropped } },
    }));
    notify(`تم قص الطبقة بشكل ${shape}`);
  };

  const handleAssignShapeMatte = async (layerIdx: number, shape: MaskShapeType, invert: boolean) => {
    const key = comp.movie.sprites[layerIdx]?.imageKey;
    if (!key || !comp.movie.images[key]) return;
    pushHistory();
    const dims = await getImageDimensionsFromBytes(comp.movie.images[key]);
    const matteBytes = await createShapeMatteBytes(dims.w, dims.h, shape, invert);
    const matteKey = `matte_${shape}_${Date.now()}`;
    originalImagesRef.current[matteKey] = matteBytes;

    setComp((prev) => {
      const nextSprites = prev.movie.sprites.map((s, i) =>
        i === layerIdx ? { ...s, matteKey } : s
      );
      return {
        ...prev,
        movie: {
          ...prev.movie,
          images: { ...prev.movie.images, [matteKey]: matteBytes },
          sprites: nextSprites,
        },
      };
    });
    notify(`تم تعيين Track Matte (${shape})`);
  };

  const handleAssignLayerMatte = (layerIdx: number, matteKey: string | undefined) => {
    pushHistory();
    setComp((prev) => ({
      ...prev,
      movie: {
        ...prev.movie,
        sprites: prev.movie.sprites.map((s, i) =>
          i === layerIdx ? { ...s, matteKey } : s
        ),
      },
    }));
  };

  const handleBakeMatte = async (layerIdx: number) => {
    const sp = comp.movie.sprites[layerIdx];
    if (!sp?.imageKey || !sp?.matteKey) return;
    const imgB = comp.movie.images[sp.imageKey];
    const matB = comp.movie.images[sp.matteKey];
    if (!imgB || !matB) return;
    pushHistory();
    const baked = await bakeMatteIntoImageBytes(imgB, matB);
    setComp((prev) => ({
      ...prev,
      movie: {
        ...prev.movie,
        images: { ...prev.movie.images, [sp.imageKey]: baked },
        sprites: prev.movie.sprites.map((s, i) =>
          i === layerIdx ? { ...s, matteKey: undefined } : s
        ),
      },
    }));
    notify('تم تثبيت الماسك داخل الصورة');
  };

  const handleApplyColorAdjustment = async (layerIdx: number, adj: LayerColorAdjustment) => {
    const key = comp.movie.sprites[layerIdx]?.imageKey;
    if (!key || !comp.movie.images[key]) return;
    pushHistory();
    const baseBytes = originalImagesRef.current[key] || comp.movie.images[key];
    const nextBytes = await applyColorAdjustmentsToBytes(baseBytes, adj);
    setComp((prev) => ({
      ...prev,
      movie: { ...prev.movie, images: { ...prev.movie.images, [key]: nextBytes } },
      layerMetas: prev.layerMetas.map((m, i) =>
        i === layerIdx ? { ...m, colorAdjustment: { ...adj } } : m
      ),
    }));
    notify('تم تطبيق الألوان والتأثيرات');
  };

  // ---------- Motion / Effects Presets ----------
  const handleSavePreset = (name: string) => {
    if (selectedLayerIdx === null) {
      notify('حدد طبقة أولاً');
      return;
    }
    const sprite = comp.movie.sprites[selectedLayerIdx];
    const meta = comp.layerMetas[selectedLayerIdx];
    if (!sprite || !meta) return;

    const preset: StudioMotionPreset = {
      id: `preset_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: name.trim() || `Preset ${presets.length + 1}`,
      createdAt: Date.now(),
      motion:
        sprite.frames.length > 0
          ? {
              frames: sprite.frames.map((fr) => ({
                alpha: fr.alpha ?? 1,
                layout: { ...(fr.layout || { x: 0, y: 0, width: 0, height: 0 }) },
                transform: { ...(fr.transform || { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 }) },
              })),
              keyframes: {
                position: [...meta.keyframes.position],
                scale: [...meta.keyframes.scale],
                rotation: [...meta.keyframes.rotation],
                opacity: [...meta.keyframes.opacity],
              },
              easing: meta.easing,
            }
          : null,
      effects: meta.colorAdjustment ? { ...meta.colorAdjustment } : null,
    };
    if (!preset.motion && !preset.effects) {
      notify('لا توجد حركة أو تأثيرات لحفظها في Preset');
      return;
    }
    setPresets((prev) => [preset, ...prev]);
    notify(`✓ تم حفظ "${preset.name}"`);
  };

  const handleApplyPreset = async (presetId: string) => {
    if (selectedLayerIdx === null) {
      notify('حدد طبقة أولاً');
      return;
    }
    const preset = presets.find((p) => p.id === presetId);
    const sprite = comp.movie.sprites[selectedLayerIdx];
    if (!preset || !sprite) return;
    pushHistory();

    // Effects: re-bake the stored color adjustment onto the layer image
    let nextImageBytes: Uint8Array | null = null;
    const imgKey = sprite.imageKey;
    if (preset.effects && imgKey && comp.movie.images[imgKey]) {
      const base = originalImagesRef.current[imgKey] || comp.movie.images[imgKey];
      try {
        nextImageBytes = await applyColorAdjustmentsToBytes(base, preset.effects);
      } catch {
        nextImageBytes = null;
      }
    }

    setComp((prev) => {
      const sp = prev.movie.sprites[selectedLayerIdx];
      const mt = prev.layerMetas[selectedLayerIdx];
      if (!sp || !mt) return prev;

      let nextSprites = prev.movie.sprites;
      let nextMetas = prev.layerMetas;
      let nextImages = prev.movie.images;

      if (preset.motion && preset.motion.frames.length > 0) {
        const src = preset.motion.frames;
        const n = sp.frames.length;
        const m = src.length;
        const rescaleKf = (arr: number[]) =>
          [
            ...new Set(
              arr.map((k) => Math.max(0, Math.min(n - 1, Math.round((k * (n - 1)) / Math.max(1, m - 1)))))
            ),
          ].sort((a, b) => a - b);
        const motion = preset.motion;
        nextSprites = prev.movie.sprites.map((s, i) =>
          i === selectedLayerIdx
            ? {
                ...s,
                frames: s.frames.map((fr, fi) => {
                  const si = m === 1 ? 0 : Math.round((fi * (m - 1)) / Math.max(1, n - 1));
                  const sf = src[Math.min(si, m - 1)];
                  return {
                    ...fr,
                    alpha: sf.alpha,
                    layout: { ...sf.layout },
                    transform: { ...sf.transform },
                  };
                }),
              }
            : s
        );
        nextMetas = prev.layerMetas.map((mm, i) =>
          i === selectedLayerIdx
            ? {
                ...mm,
                keyframes: {
                  position: rescaleKf(motion.keyframes.position),
                  scale: rescaleKf(motion.keyframes.scale),
                  rotation: rescaleKf(motion.keyframes.rotation),
                  opacity: rescaleKf(motion.keyframes.opacity),
                },
                easing: motion.easing,
              }
            : mm
        );
      }

      if (nextImageBytes && imgKey) {
        nextImages = { ...prev.movie.images, [imgKey]: nextImageBytes };
        nextMetas = nextMetas.map((mm, i) =>
          i === selectedLayerIdx
            ? { ...mm, colorAdjustment: preset.effects ? { ...preset.effects } : null }
            : mm
        );
      }

      return {
        ...prev,
        movie: { ...prev.movie, sprites: nextSprites, images: nextImages },
        layerMetas: nextMetas,
      };
    });
    notify(`✓ تم تطبيق "${preset.name}"`);
  };

  const handleDeletePreset = (id: string) => {
    setPresets((prev) => prev.filter((p) => p.id !== id));
  };

  const handleExportPreset = (id: string) => {
    const preset = presets.find((p) => p.id === id);
    if (!preset) return;
    const blob = new Blob([JSON.stringify({ aeStudioPresets: [preset] }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${preset.name.replace(/[^\w\u0600-\u06FF-]+/g, '_')}.preset.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('✓ تم تصدير الـ Preset كملف JSON');
  };

  const handleImportPresets = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parsePresetImport(JSON.parse(text));
      if (parsed.length === 0) {
        notify('⚠️ ملف غير صالح - لا توجد presets');
        return;
      }
      setPresets((prev) => [...parsed, ...prev]);
      notify(`✓ تم استيراد ${parsed.length} preset`);
    } catch {
      notify('⚠️ فشل قراءة ملف الـ preset');
    }
  };

  const handleAddTextLayer = async (opts: TextLayerOptions) => {
    pushHistory();
    const bytes = await renderTextLayerPNG(opts);
    const key = `text_${Date.now()}`;
    originalImagesRef.current[key] = bytes;

    setComp((prev) => {
      const total = Math.max(1, prev.movie.params.frames || 60);
      const tx = Math.round((prev.movie.params.viewBoxWidth - opts.width) / 2);
      const ty = Math.round((prev.movie.params.viewBoxHeight - opts.height) / 2);
      const frames = Array.from({ length: total }, () => ({
        alpha: 1,
        layout: { x: 0, y: 0, width: opts.width, height: opts.height },
        transform: { a: 1, b: 0, c: 0, d: 1, tx, ty },
        shapes: [],
        clipPath: '',
      }));
      const nextSprites = [...prev.movie.sprites, { imageKey: key, frames }];
      const nextMetas: StudioLayerMeta[] = [
        ...prev.layerMetas,
        {
          id: `layer_${Date.now()}`,
          name: `Text: ${opts.text.slice(0, 14)}`,
          visible: true,
          solo: false,
          locked: false,
          expanded: false,
          colorLabel: '#a855f7',
          isDynamicTag: false,
          tagName: key,
          keyframes: { position: [0], scale: [0], rotation: [0], opacity: [0] },
          easing: 'linear',
        },
      ];
      setSelectedLayerIdx(nextSprites.length - 1);
      return {
        ...prev,
        movie: {
          ...prev.movie,
          images: { ...prev.movie.images, [key]: bytes },
          sprites: nextSprites,
        },
        layerMetas: nextMetas,
      };
    });
    notify('تمت إضافة طبقة النص');
  };

  const handleDuplicateLayer = (idx: number) => {
    pushHistory();
    setComp((prev) => {
      const sp = prev.movie.sprites[idx];
      const mt = prev.layerMetas[idx];
      if (!sp || !mt) return prev;
      const spClone = JSON.parse(JSON.stringify(sp));
      const mtClone: StudioLayerMeta = {
        ...JSON.parse(JSON.stringify(mt)),
        id: `layer_dup_${Date.now()}`,
        name: `${mt.name} Copy`,
      };
      const nextSprites = [...prev.movie.sprites];
      const nextMetas = [...prev.layerMetas];
      nextSprites.splice(idx + 1, 0, spClone);
      nextMetas.splice(idx + 1, 0, mtClone);
      setSelectedLayerIdx(idx + 1);
      return { ...prev, movie: { ...prev.movie, sprites: nextSprites }, layerMetas: nextMetas };
    });
    notify('تم استنساخ الطبقة');
  };

  const handleDeleteLayer = (idx: number) => {
    setAllLayersSelected(false);
    pushHistory();
    setComp((prev) => {
      const nextSprites = prev.movie.sprites.filter((_, i) => i !== idx);
      const nextMetas = prev.layerMetas.filter((_, i) => i !== idx);
      setSelectedLayerIdx(nextSprites.length > 0 ? Math.max(0, idx - 1) : null);
      return { ...prev, movie: { ...prev.movie, sprites: nextSprites }, layerMetas: nextMetas };
    });
    notify('تم حذف الطبقة');
  };

  // Batch delete: removes every layer under a clicked point in ONE history
  // step and ONE state update - no per-layer re-renders, no freeze.
  const handleDeleteLayersAtPoint = (indices: number[]) => {
    if (indices.length === 0) return;
    setAllLayersSelected(false);
    pushHistory();
    const removeSet = new Set(indices);
    setComp((prev) => {
      const nextSprites = prev.movie.sprites.filter((_, i) => !removeSet.has(i));
      const nextMetas = prev.layerMetas.filter((_, i) => !removeSet.has(i));
      setSelectedLayerIdx(nextSprites.length > 0 ? Math.min(indices[0], nextSprites.length - 1) : null);
      return { ...prev, movie: { ...prev.movie, sprites: nextSprites }, layerMetas: nextMetas };
    });
    notify(`تم حذف ${indices.length} طبقة`);
  };

  const handleDeleteAllLayers = () => {
    if (comp.movie.sprites.length === 0) return;
    setAllLayersSelected(false);
    pushHistory();
    setComp((prev) => ({
      ...prev,
      movie: { ...prev.movie, sprites: [] },
      layerMetas: [],
    }));
    setSelectedLayerIdx(null);
    notify('تم حذف كل الطبقات');
  };

  const handleSelectLayer = (idx: number | null) => {
    setAllLayersSelected(false);
    setSelectedLayerIdx(idx);
  };

  const handleMoveLayerOrder = (fromIdx: number, toIdx: number) => {
    pushHistory();
    setComp((prev) => {
      const nextSprites = [...prev.movie.sprites];
      const nextMetas = [...prev.layerMetas];
      const [sp] = nextSprites.splice(fromIdx, 1);
      const [mt] = nextMetas.splice(fromIdx, 1);
      nextSprites.splice(toIdx, 0, sp);
      nextMetas.splice(toIdx, 0, mt);
      setSelectedLayerIdx(toIdx);
      return { ...prev, movie: { ...prev.movie, sprites: nextSprites }, layerMetas: nextMetas };
    });
  };

  const handleTrimLayerRange = (idx: number, newStart: number, newEnd: number) => {
    pushHistory();
    setComp((prev) => {
      const sp = prev.movie.sprites[idx];
      if (!sp) return prev;
      const nextFrames = sp.frames.map((fr, fIdx) => {
        if (fIdx < newStart || fIdx > newEnd) {
          return { ...fr, alpha: 0 };
        }
        return { ...fr, alpha: (fr.alpha ?? 0) > 0.001 ? fr.alpha : 1 };
      });
      const nextSprites = [...prev.movie.sprites];
      nextSprites[idx] = { ...sp, frames: nextFrames };
      return { ...prev, movie: { ...prev.movie, sprites: nextSprites } };
    });
  };

  const handleShiftLayerFrames = (idx: number, deltaFrames: number) => {
    pushHistory();
    setComp((prev) => {
      const sp = prev.movie.sprites[idx];
      if (!sp) return prev;
      const total = sp.frames.length;
      const nextFrames = Array.from({ length: total }, (_, fIdx) => {
        const srcIdx = fIdx - deltaFrames;
        if (srcIdx >= 0 && srcIdx < total) {
          return JSON.parse(JSON.stringify(sp.frames[srcIdx]));
        }
        return {
          alpha: 0,
          layout: { x: 0, y: 0, width: 100, height: 100 },
          transform: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 },
        };
      });
      const nextSprites = [...prev.movie.sprites];
      nextSprites[idx] = { ...sp, frames: nextFrames };
      return { ...prev, movie: { ...prev.movie, sprites: nextSprites } };
    });
  };

  // Keyboard shortcuts like After Effects
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement).tagName)) return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.repeat) return;
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        if (e.repeat) return;
        handleRedo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && selectedLayerIdx !== null) {
        e.preventDefault();
        if (e.repeat) return;
        handleDuplicateLayer(selectedLayerIdx);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        if (comp.movie.sprites.length === 0) return;
        setAllLayersSelected(true);
        setSelectedLayerIdx(comp.movie.sprites.length - 1);
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        if (e.repeat) return;
        if (allLayersSelected) {
          handleDeleteAllLayers();
        } else if (selectedLayerIdx !== null) {
          handleDeleteLayer(selectedLayerIdx);
        }
        return;
      }

      switch (e.key.toLowerCase()) {
        case 'v':
          setActiveTool('select');
          break;
        case 'h':
          setActiveTool('hand');
          break;
        case 'z':
          setActiveTool('zoom');
          break;
        case 'b':
          setActiveTool('eraser');
          break;
        case 'e':
          setActiveTool('magic_eraser');
          break;
        case 'x':
          setActiveTool('delete_layer');
          break;
        case ',':
        case 'pageup':
          e.preventDefault();
          setCurrentFrame((f) => Math.max(0, f - 1));
          break;
        case '.':
        case 'pagedown':
          e.preventDefault();
          setCurrentFrame((f) => Math.min(Math.max(1, comp.movie.params.frames) - 1, f + 1));
          break;
        case 'arrowup':
        case 'arrowdown':
        case 'arrowleft':
        case 'arrowright':
          if (selectedLayerIdx !== null && comp.movie.sprites[selectedLayerIdx]) {
            e.preventDefault();
            const step = e.shiftKey ? 10 : 1;
            const dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0;
            const dy = e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0;
            const sf = comp.movie.sprites[selectedLayerIdx].frames[currentFrame];
            if (sf) {
              const dec = decomposeFrameTransform(
                sf,
                comp.movie.params.viewBoxWidth,
                comp.movie.params.viewBoxHeight
              );
              handleTransformChange(selectedLayerIdx, { x: dec.x + dx, y: dec.y + dy });
            }
          }
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedLayerIdx, currentFrame, comp.movie, handleUndo, handleRedo]);

  // Export handlers
  const downloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportSVGA = async (format: 'svga2' | 'svgazip') => {
    setBusyMessage('جاري تصدير ملف SVGA حقيقي...');
    try {
      const blob = await exportStudioSVGA(comp.movie, comp.layerMetas, format, includeHiddenLayers);
      const stem = comp.fileName.replace(/\.[^/.]+$/, '');
      downloadBlob(blob, `${stem}_studio.svga`);
      notify('✓ تم تصدير SVGA بنجاح');
      setShowExportModal(false);
    } catch (err: any) {
      notify(err?.message || 'فشل تصدير SVGA');
    } finally {
      setBusyMessage(null);
    }
  };

  // Flatten all layers + tags into a single-layer composition (baked pixels)
  const handleMergeAllLayers = async () => {
    if (comp.movie.sprites.length <= 1 && comp.vapxTags.length === 0) {
      notify('المشروع طبقة واحدة بالفعل');
      return;
    }
    setBusyMessage('جاري دمج كل الطبقات في طبقة واحدة...');
    try {
      pushHistory();
      const flat = await flattenStudioMovie(comp.movie, comp.layerMetas, comp.vapxTags, (_, msg) =>
        setBusyMessage(msg)
      );
      const metas = buildLayerMetasFromMovie(flat).map((m, i) => ({
        ...m,
        name: `Merged Frame ${i + 1}`,
      }));
      setComp((prev) => ({
        ...prev,
        movie: flat,
        layerMetas: metas,
        vapxTags: [],
      }));
      setSelectedLayerIdx(null);
      setSelectedTagId(null);
      notify('✓ تم دمج كل الطبقات في طبقة واحدة');
    } catch (err: any) {
      notify(err?.message || 'فشل دمج الطبقات');
    } finally {
      setBusyMessage(null);
    }
  };

  // Export flattened single-layer SVGA in official plugin ZIP layout
  const handleExportSVGAFlattened = async () => {
    setBusyMessage('جاري تسطيح المشروع وتصدير SVGA...');
    try {
      const blob = await exportStudioSVGAFlattened(
        comp.movie, comp.layerMetas, comp.vapxTags, includeHiddenLayers,
        (_, msg) => setBusyMessage(msg)
      );
      const stem = comp.fileName.replace(/\.[^/.]+$/, '');
      downloadBlob(blob, `${stem}_flat.svga`);
      notify('✓ تم تصدير SVGA المسطّح بنجاح');
      setShowExportModal(false);
    } catch (err: any) {
      notify(err?.message || 'فشل تصدير SVGA المسطّح');
    } finally {
      setBusyMessage(null);
    }
  };

  const handleExportVAP = async (asVapcZip = false) => {
    setBusyMessage('جاري تصيير المشروع وحقن VAP (vapc + tags)...');
    try {
      const res = await exportStudioVAP(comp.movie, comp.layerMetas, comp.vapxTags, {
        version: vapVersion,
        codec: vapCodec,
        qualityMode: vapQualityMode,
        crf: vapCrf,
        bitrate: vapBitrate,
        alphaScale: vapAlphaScale,
        audioBlob: comp.audioBlob,
        onProgress: (_, msg) => setBusyMessage(msg),
      });
      const stem = comp.fileName.replace(/\.[^/.]+$/, '');
      if (asVapcZip) {
        const JSZip = (await import('jszip')).default;
        const zip = new JSZip();
        zip.file('video.mp4', res.videoBlob);
        zip.file('vapc.json', JSON.stringify(res.configJson, null, 2));
        const zBlob = await zip.generateAsync({ type: 'blob' });
        downloadBlob(zBlob, `${stem}_studio.vapc`);
      } else {
        downloadBlob(res.videoBlob, `${stem}_vap.mp4`);
      }
      notify('✓ تم تصدير وحقن VAP بنجاح');
      setShowExportModal(false);
    } catch (err: any) {
      notify(err?.message || 'فشل تصدير VAP');
    } finally {
      setBusyMessage(null);
    }
  };

  const handleExportAE = async () => {
    setBusyMessage('جاري تجهيز مشروع After Effects (.jsx)...');
    try {
      const blob = await exportStudioAEProject(comp.movie, comp.layerMetas);
      const stem = comp.fileName.replace(/\.[^/.]+$/, '');
      downloadBlob(blob, `${stem}_AE_Project.zip`);
      notify('✓ تم تصدير مشروع After Effects');
      setShowExportModal(false);
    } catch (err: any) {
      notify(err?.message || 'فشل تصدير AE');
    } finally {
      setBusyMessage(null);
    }
  };

  const applyCompSettings = () => {
    pushHistory();
    setComp((prev) => {
      const nextTotal = Math.max(1, compDraft.frames);
      const nextSprites = prev.movie.sprites.map((sp) => {
        const frames = [...sp.frames];
        while (frames.length < nextTotal) {
          frames.push({
            alpha: 0,
            layout: { x: 0, y: 0, width: compDraft.width, height: compDraft.height },
            transform: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 },
          });
        }
        return { ...sp, frames: frames.slice(0, nextTotal) };
      });
      return {
        ...prev,
        movie: {
          ...prev.movie,
          params: {
            viewBoxWidth: Math.max(16, compDraft.width),
            viewBoxHeight: Math.max(16, compDraft.height),
            fps: Math.max(1, Math.min(120, compDraft.fps)),
            frames: nextTotal,
          },
          sprites: nextSprites,
        },
      };
    });
    setCurrentFrame((f) => Math.min(f, Math.max(0, compDraft.frames - 1)));
    setShowCompModal(false);
    notify('تم تحديث إعدادات الكومبوزيشن');
  };

  const toggleFullscreen = async () => {
    const next = !isFullscreen;
    setIsFullscreen(next);
    try {
      if (next && studioRootRef.current?.requestFullscreen) {
        await studioRootRef.current.requestFullscreen().catch(() => {});
      } else if (!next && document.fullscreenElement) {
        await document.exitFullscreen().catch(() => {});
      }
    } catch {}
  };

  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement && isFullscreen) {
        // Keep CSS maximized state unless user explicitly pressed Escape or button
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onEsc);
    };
  }, [isFullscreen]);

  return (
    <div
      ref={studioRootRef}
      className={
        isFullscreen
          ? 'fixed inset-0 z-[100] w-screen h-screen bg-[#141416] text-zinc-200 overflow-hidden flex flex-col'
          : 'w-full h-[calc(100vh-120px)] min-h-[640px] bg-[#141416] text-zinc-200 rounded-xl border border-[#2e2e34] shadow-2xl overflow-hidden flex flex-col relative'
      }
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const f = e.dataTransfer.files?.[0];
        if (f) handleOpenFile(f);
      }}
    >
      {/* TOP AE MENU & TOOLBAR */}
      <header className="h-11 bg-[#1f1f23] border-b border-[#2e2e34] px-3 flex items-center justify-between shrink-0 gap-3">
        {/* Left: File & Tools */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 pr-2 border-r border-[#2e2e34]">
            <span className="px-1.5 py-0.5 rounded bg-[#00a2ff] text-white font-black text-[10px] tracking-wider">
              Ae
            </span>
            <span className="text-xs font-bold text-white hidden sm:inline">Motion Studio</span>
          </div>

          {/* Tools */}
          <div className="flex items-center bg-[#141416] border border-[#2e2e34] rounded p-0.5 gap-0.5">
            {[
              { id: 'select', icon: MousePointer2, title: 'أداة التحديد والتحريك (V)' },
              { id: 'hand', icon: Hand, title: 'تحريك مساحة العمل (H)' },
              { id: 'zoom', icon: ZoomIn, title: 'تكبير/تصغير (Z)' },
              { id: 'eraser', icon: Eraser, title: 'فرشاة مسح الكائنات (B)' },
              { id: 'magic_eraser', icon: Wand2, title: 'الممحاة السحرية لإزالة الألوان/الخلفيات (E)' },
              { id: 'delete_layer', icon: Trash2, title: 'حذف الطبقة العلوية تحت المؤشر — نقرة لكل طبقة (X)' },
              { id: 'tag', icon: Tag, title: 'تحديد وتحريك التاقرات (T)' },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => setActiveTool(t.id as StudioTool)}
                  title={t.title}
                  className={`p-1.5 rounded transition-colors ${
                    activeTool === t.id
                      ? 'bg-[#00a2ff] text-white'
                      : 'text-zinc-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </button>
              );
            })}
          </div>

          {/* Quick Eraser Mode pills when eraser tool is active */}
          {activeTool === 'eraser' && (
            <div className="hidden xl:flex items-center bg-[#141416] border border-[#2e2e34] rounded p-0.5 gap-0.5 text-[10px]">
              {[
                { id: 'heal', label: '✨ تعبئة ذكية', active: 'bg-emerald-600 text-white' },
                { id: 'clone', label: '🎯 ختم', active: 'bg-amber-500 text-black font-bold' },
                { id: 'erase', label: '🧹 شفاف', active: 'bg-rose-600 text-white' },
                { id: 'restore', label: '↩️ استعادة', active: 'bg-sky-600 text-white' },
              ].map((m) => (
                <button
                  key={m.id}
                  onClick={() => setEraserMode(m.id as EraserMode)}
                  className={`px-1.5 py-0.5 rounded transition-colors ${
                    eraserMode === m.id ? m.active : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}

          {/* Apply eraser/magic-erase to all layers toggle */}
          {(activeTool === 'eraser' || activeTool === 'magic_eraser') && (
            <button
              onClick={() => setEraserApplyAll((v) => !v)}
              title="تطبيق التعديل على كل الطبقات المرئية غير المقفلة دفعة واحدة"
              className={`px-2 py-1 rounded text-[10px] border transition-colors ${
                eraserApplyAll
                  ? 'bg-fuchsia-600 border-fuchsia-500 text-white'
                  : 'bg-[#141416] border-[#2e2e34] text-zinc-400 hover:text-white'
              }`}
            >
              كل الطبقات{eraserApplyAll ? ' ✓' : ''}
            </button>
          )}

          {/* Undo / Redo */}
          <div className="flex items-center gap-0.5">
            <button
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              title="تراجع (Ctrl+Z)"
              className="p-1.5 rounded hover:bg-white/10 text-zinc-300 disabled:opacity-30"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              title="إعادة (Ctrl+Y)"
              className="p-1.5 rounded hover:bg-white/10 text-zinc-300 disabled:opacity-30"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Center: Active File + Comp Settings */}
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-mono text-zinc-300 truncate max-w-[200px]">
            {comp.fileName}
          </span>
          <button
            onClick={() => {
              setCompDraft({
                width: comp.movie.params.viewBoxWidth,
                height: comp.movie.params.viewBoxHeight,
                fps: comp.movie.params.fps,
                frames: comp.movie.params.frames,
              });
              setShowCompModal(true);
            }}
            className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-[#2e2e34] text-[10px] flex items-center gap-1 text-zinc-300"
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>Comp Settings</span>
          </button>
        </div>

        {/* Right: Open / New / Export */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={handleNewComp}
            title="مشروع جديد"
            className="px-2.5 py-1 rounded bg-white/5 hover:bg-white/10 border border-[#2e2e34] text-[11px] flex items-center gap-1 text-zinc-200"
          >
            <FilePlus className="w-3.5 h-3.5" />
            <span className="hidden md:inline">جديد</span>
          </button>

          <label className="px-2.5 py-1 rounded bg-[#2a2a32] hover:bg-[#34343e] border border-[#3c3c46] text-[11px] flex items-center gap-1.5 cursor-pointer font-semibold text-white">
            <FolderOpen className="w-3.5 h-3.5 text-[#00a2ff]" />
            <span>فتح وتفكيك ملف</span>
            <input
              type="file"
              accept=".svga,.png,.apng,.mp4,.pag"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleOpenFile(f);
                e.target.value = '';
              }}
            />
          </label>

          <button
            onClick={() => setShowExportModal(true)}
            className="px-3 py-1 rounded bg-[#00a2ff] hover:bg-[#008ee0] text-white text-[11px] font-bold flex items-center gap-1.5 shadow"
          >
            <Download className="w-3.5 h-3.5" />
            <span>تصدير / حقن</span>
          </button>

          <button
            onClick={toggleFullscreen}
            title={isFullscreen ? 'تصغير الشاشة (Esc)' : 'تكبير ملء الشاشة'}
            className={`px-2 py-1 rounded border text-[11px] flex items-center gap-1 transition-colors ${
              isFullscreen
                ? 'bg-amber-500 text-black border-amber-400 font-bold'
                : 'bg-white/5 hover:bg-white/10 border-[#2e2e34] text-zinc-200'
            }`}
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span className="hidden lg:inline">{isFullscreen ? 'تصغير' : 'ملء الشاشة'}</span>
          </button>
        </div>
      </header>

      {/* MIDDLE 3-COLUMN WORKSPACE */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <StudioAssetsTagsPanel
          movie={comp.movie}
          layerMetas={comp.layerMetas}
          thumbUrls={thumbUrls}
          vapxTags={comp.vapxTags}
          audioBlob={comp.audioBlob}
          selectedLayerIdx={selectedLayerIdx}
          selectedTagId={selectedTagId}
          onSelectLayer={handleSelectLayer}
          onSelectTag={(id) => setSelectedTagId(id)}
          onImportImageLayer={handleImportImageLayer}
          onInjectFileIntoComp={handleInjectFileIntoComp}
          onReplaceAssetBytes={handleReplaceAssetBytes}
          onDownloadAsset={handleDownloadAsset}
          onDeleteUnusedAssets={handleDeleteUnusedAssets}
          onRenameLayerKey={handleRenameLayerKey}
          onAddVapxTag={(t) => {
            pushHistory();
            const id = `tag_${Date.now()}`;
            setComp((prev) => ({ ...prev, vapxTags: [...prev.vapxTags, { ...t, id }] }));
            setSelectedTagId(id);
            setShowTagPreview(true);
            notify(`تمت إضافة تاق #${t.tag}`);
          }}
          onUpdateVapxTag={(id, patch) => {
            setComp((prev) => ({
              ...prev,
              vapxTags: prev.vapxTags.map((t) => (t.id === id ? { ...t, ...patch } : t)),
            }));
          }}
          onDeleteVapxTag={(id) => {
            pushHistory();
            setComp((prev) => ({
              ...prev,
              vapxTags: prev.vapxTags.filter((t) => t.id !== id),
            }));
            if (selectedTagId === id) setSelectedTagId(null);
          }}
          onInjectAudio={async (file) => {
            if (!file) {
              setComp((prev) => ({ ...prev, audioBlob: null }));
              notify('تمت إزالة الصوت');
              return;
            }
            if (file.name.toLowerCase().endsWith('.mp4')) {
              const buf = await file.arrayBuffer();
              const audio = await extractAudioFromMP4(buf);
              setComp((prev) => ({ ...prev, audioBlob: audio || file }));
            } else {
              setComp((prev) => ({ ...prev, audioBlob: file }));
            }
            notify('✓ تم حقن المسار الصوتي');
          }}
        />

        <StudioViewport
          movie={comp.movie}
          layerMetas={comp.layerMetas}
          vapxTags={comp.vapxTags}
          imageElements={imageElements}
          currentFrame={currentFrame}
          isPlaying={isPlaying}
          loop={loop}
          selectedLayerIdx={selectedLayerIdx}
          selectedTagId={selectedTagId}
          activeTool={activeTool}
          eraserMode={eraserMode}
          cloneSourceComp={cloneSource?.compPt || null}
          brushSize={brushSize}
          showGuides={showGuides}
          showTagPreview={showTagPreview}
          bgMode={bgMode}
          customBgColor={customBgColor}
          onSelectLayer={handleSelectLayer}
          onSelectTag={(id) => setSelectedTagId(id)}
          onTogglePlay={() => setIsPlaying((p) => !p)}
          onToggleLoop={() => setLoop((l) => !l)}
          onSeekFrame={(f) => setCurrentFrame(f)}
          onToggleGuides={() => setShowGuides((g) => !g)}
          onToggleTagPreview={() => setShowTagPreview((v) => !v)}
          onChangeBgMode={(m) => setBgMode(m)}
          onTransformCommit={(idx, patch) => handleTransformChange(idx, patch, false)}
          onTagRectChange={(id, nextRect) => {
            setComp((prev) => ({
              ...prev,
              vapxTags: prev.vapxTags.map((t) => (t.id === id ? { ...t, frameRect: nextRect } : t)),
            }));
          }}
          onPickCloneSource={(compPt, imgPt) => {
            setCloneSource({ compPt, imgPt });
            notify('✓ تم تحديد نقطة مصدر الختم — اسحب فوق الكائن للنسخ');
          }}
          onBrushStroke={handleBrushStroke}
          onMagicEraseClick={handleMagicEraseClick}
          onDeleteLayersAtPoint={handleDeleteLayersAtPoint}
          onAnchorPointChange={handleAnchorPointChange}
        />

        <StudioInspector
          movie={comp.movie}
          layerMetas={comp.layerMetas}
          selectedLayerIdx={selectedLayerIdx}
          currentFrame={currentFrame}
          activeTool={activeTool}
          eraserMode={eraserMode}
          hasCloneSource={!!cloneSource}
          brushSize={brushSize}
          brushHardness={brushHardness}
          magicTolerance={magicTolerance}
          magicContiguous={magicContiguous}
          magicFillBg={magicFillBg}
          onSetActiveTool={setActiveTool}
          onSetEraserMode={setEraserMode}
          onSetBrushSize={setBrushSize}
          onSetBrushHardness={setBrushHardness}
          onSetMagicTolerance={setMagicTolerance}
          onSetMagicContiguous={setMagicContiguous}
          onSetMagicFillBg={setMagicFillBg}
          onTransformChange={handleTransformChange}
          onToggleKeyframe={(idx, prop) => handleToggleKeyframe(idx, prop, currentFrame)}
          onInterpolateTrack={handleInterpolateTrack}
          onResetLayerImage={handleResetLayerImage}
          onApplyShapeCrop={handleApplyShapeCrop}
          onAssignShapeMatte={handleAssignShapeMatte}
          onAssignLayerMatte={handleAssignLayerMatte}
          onBakeMatte={handleBakeMatte}
          onApplyColorAdjustment={handleApplyColorAdjustment}
          onAddTextLayer={handleAddTextLayer}
          onDuplicateLayer={handleDuplicateLayer}
          onDeleteLayer={handleDeleteLayer}
          onRenameLayer={(idx, name) =>
            handleRenameLayerKey(idx, name, comp.layerMetas[idx]?.isDynamicTag || false)
          }
          presets={presets}
          onSavePreset={handleSavePreset}
          onApplyPreset={handleApplyPreset}
          onDeletePreset={handleDeletePreset}
          onExportPreset={handleExportPreset}
          onImportPresets={handleImportPresets}
        />
      </div>

      {/* BOTTOM AFTER EFFECTS TIMELINE */}
      <StudioTimeline
        movie={comp.movie}
        layerMetas={comp.layerMetas}
        thumbUrls={thumbUrls}
        selectedLayerIdx={selectedLayerIdx}
        currentFrame={currentFrame}
        onSelectLayer={handleSelectLayer}
        onSeekFrame={(f) => setCurrentFrame(f)}
        onToggleVisible={(idx) => {
          setComp((prev) => ({
            ...prev,
            layerMetas: prev.layerMetas.map((m, i) => (i === idx ? { ...m, visible: !m.visible } : m)),
          }));
        }}
        onToggleSolo={(idx) => {
          setComp((prev) => ({
            ...prev,
            layerMetas: prev.layerMetas.map((m, i) => (i === idx ? { ...m, solo: !m.solo } : m)),
          }));
        }}
        onToggleLock={(idx) => {
          setComp((prev) => ({
            ...prev,
            layerMetas: prev.layerMetas.map((m, i) => (i === idx ? { ...m, locked: !m.locked } : m)),
          }));
        }}
        onToggleExpand={(idx) => {
          setComp((prev) => ({
            ...prev,
            layerMetas: prev.layerMetas.map((m, i) => (i === idx ? { ...m, expanded: !m.expanded } : m)),
          }));
        }}
        onRenameLayer={(idx, name) => handleRenameLayerKey(idx, name, comp.layerMetas[idx]?.isDynamicTag || false)}
        onMoveLayerOrder={handleMoveLayerOrder}
        onDuplicateLayer={handleDuplicateLayer}
        onDeleteLayer={handleDeleteLayer}
        allLayersSelected={allLayersSelected}
        onSelectAllLayers={() => {
          if (comp.movie.sprites.length === 0) return;
          setAllLayersSelected(true);
          setSelectedLayerIdx(comp.movie.sprites.length - 1);
        }}
        onDeleteAllLayers={handleDeleteAllLayers}
        onToggleKeyframe={handleToggleKeyframe}
        onTrimLayerRange={handleTrimLayerRange}
        onShiftLayerFrames={handleShiftLayerFrames}
      />

      {/* Composition Settings Modal */}
      {showCompModal && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-[#1e1e24] border border-[#34343c] rounded-xl w-full max-w-sm p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#2e2e34] pb-2">
              <div className="flex items-center gap-2 font-bold text-sm text-white">
                <Settings className="w-4 h-4 text-[#00a2ff]" />
                <span>Composition Settings</span>
              </div>
              <button onClick={() => setShowCompModal(false)} className="text-zinc-400 hover:text-white">
                ✕
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="text-[10px] text-zinc-400 block mb-1">العرض (Width)</label>
                <input
                  type="number"
                  value={compDraft.width}
                  onChange={(e) => setCompDraft({ ...compDraft, width: parseInt(e.target.value || '500', 10) })}
                  className="w-full bg-[#141416] border border-[#34343c] rounded px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="text-[10px] text-zinc-400 block mb-1">الارتفاع (Height)</label>
                <input
                  type="number"
                  value={compDraft.height}
                  onChange={(e) => setCompDraft({ ...compDraft, height: parseInt(e.target.value || '500', 10) })}
                  className="w-full bg-[#141416] border border-[#34343c] rounded px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="text-[10px] text-zinc-400 block mb-1">معدل الإطارات (FPS)</label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={compDraft.fps}
                  onChange={(e) => setCompDraft({ ...compDraft, fps: parseInt(e.target.value || '24', 10) })}
                  className="w-full bg-[#141416] border border-[#34343c] rounded px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="text-[10px] text-zinc-400 block mb-1">عدد الفريمات (Frames)</label>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={compDraft.frames}
                  onChange={(e) => setCompDraft({ ...compDraft, frames: parseInt(e.target.value || '60', 10) })}
                  className="w-full bg-[#141416] border border-[#34343c] rounded px-2.5 py-1.5 font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setShowCompModal(false)}
                className="px-3 py-1.5 rounded bg-white/5 hover:bg-white/10 text-xs"
              >
                إلغاء
              </button>
              <button
                onClick={applyCompSettings}
                className="px-4 py-1.5 rounded bg-[#00a2ff] hover:bg-[#008ee0] text-white text-xs font-bold"
              >
                تطبيق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Export & Injection Modal */}
      {showExportModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-[#1e1e24] border border-[#34343c] rounded-xl w-full max-w-lg p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#2e2e34] pb-2">
              <span className="font-bold text-sm text-white">تصدير وحقن المشروع النهائي (Render Queue)</span>
              <button onClick={() => setShowExportModal(false)} className="text-zinc-400 hover:text-white">
                ✕
              </button>
            </div>

            {/* SVGA Real Export */}
            <div className="bg-[#141416] border border-[#2e2e34] rounded-lg p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#00a2ff]">1. تصدير SVGA حقيقي (Protobuf / ZIP)</span>
                <label className="flex items-center gap-1.5 text-[10px] text-zinc-400">
                  <input
                    type="checkbox"
                    checked={includeHiddenLayers}
                    onChange={(e) => setIncludeHiddenLayers(e.target.checked)}
                    className="accent-[#00a2ff]"
                  />
                  <span>تضمين الطبقات المخفية</span>
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => handleExportSVGA('svga2')}
                  className="py-2 rounded bg-[#00a2ff] hover:bg-[#008ee0] text-white font-bold text-xs"
                >
                  تصدير SVGA 2.0 (Protobuf)
                </button>
                <button
                  onClick={() => handleExportSVGA('svgazip')}
                  className="py-2 rounded bg-white/10 hover:bg-white/15 text-white font-semibold text-xs"
                >
                  تصدير SVGA ZIP (2.x + Spec)
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[#2e2e34]">
                <button
                  onClick={handleMergeAllLayers}
                  className="py-2 rounded bg-emerald-600/80 hover:bg-emerald-600 text-white font-bold text-xs"
                  title="يدمج كل الطبقات والتاقات في طبقة واحدة داخل المشروع (قابل للتراجع)"
                >
                  دمج كل الطبقات
                </button>
                <button
                  onClick={handleExportSVGAFlattened}
                  className="py-2 rounded bg-amber-500/90 hover:bg-amber-500 text-black font-bold text-xs"
                  title="يصدّر نسخة مسطّحة بطبقة واحدة بصيغة ZIP الرسمية — متوافقة 100% وتضغط أفضل"
                >
                  تصدير SVGA مسطّح ★
                </button>
              </div>
              <p className="text-[10px] text-zinc-500 leading-relaxed">
                المسطّح (★) يدمج كل الطبقات + التاقات في إطارات PNG كاملة — يضمن التشغيل في أي مشغّل SVGA
                بدون تلف، وحجم أصغر بعد الضغط. الدمج يطبّق التغييرات داخل المشروع نفسه.
              </p>
            </div>

            {/* VAP / VAPX Export & Injection */}
            <div className="bg-[#141416] border border-[#2e2e34] rounded-lg p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-400">
                  2. تصدير وحقن VAP / VAPX ({comp.vapxTags.length} تاقر)
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-[10px]">
                <select
                  value={vapVersion}
                  onChange={(e) => setVapVersion(e.target.value as '0.5' | '1.0')}
                  className="bg-[#1e1e24] border border-[#34343c] rounded px-2 py-1.5"
                >
                  <option value="0.5">VAP 0.5 (v2)</option>
                  <option value="1.0">VAP 1.0</option>
                </select>
                <select
                  value={vapCodec}
                  onChange={(e) => setVapCodec(e.target.value as 'h264' | 'h265')}
                  className="bg-[#1e1e24] border border-[#34343c] rounded px-2 py-1.5"
                >
                  <option value="h264">H.264 (AVC)</option>
                  <option value="h265">H.265 (HEVC)</option>
                </select>
                <select
                  value={vapAlphaScale}
                  onChange={(e) => setVapAlphaScale(parseFloat(e.target.value) as 0.5 | 1)}
                  className="bg-[#1e1e24] border border-[#34343c] rounded px-2 py-1.5"
                >
                  <option value={0.5}>Alpha 0.5x</option>
                  <option value={1}>Alpha 1.0x</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[10px]">
                <select
                  value={vapQualityMode}
                  onChange={(e) => setVapQualityMode(e.target.value as 'crf' | 'bitrate')}
                  className="bg-[#1e1e24] border border-[#34343c] rounded px-2 py-1.5"
                >
                  <option value="crf">CRF جودة ثابتة</option>
                  <option value="bitrate">Bitrate معدل ثابت</option>
                </select>
                {vapQualityMode === 'crf' ? (
                  <input
                    type="number"
                    min={0}
                    max={51}
                    value={vapCrf}
                    onChange={(e) => setVapCrf(parseInt(e.target.value || '26', 10))}
                    className="bg-[#1e1e24] border border-[#34343c] rounded px-2 py-1.5 font-mono"
                    title="CRF"
                  />
                ) : (
                  <input
                    type="number"
                    min={500}
                    max={12000}
                    step={250}
                    value={vapBitrate}
                    onChange={(e) => setVapBitrate(parseInt(e.target.value || '2500', 10))}
                    className="bg-[#1e1e24] border border-[#34343c] rounded px-2 py-1.5 font-mono"
                    title="Bitrate kbps"
                  />
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => handleExportVAP(false)}
                  className="py-2 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs"
                >
                  تصدير VAP MP4 (محقون vapc)
                </button>
                <button
                  onClick={() => handleExportVAP(true)}
                  className="py-2 rounded bg-white/10 hover:bg-white/15 text-white font-semibold text-xs"
                >
                  تصدير حزمة .vapc
                </button>
              </div>
            </div>

            {/* After Effects Project Export */}
            <div className="bg-[#141416] border border-[#2e2e34] rounded-lg p-3 flex items-center justify-between">
              <div>
                <div className="text-xs font-bold text-purple-400">3. مشروع Adobe After Effects</div>
                <div className="text-[10px] text-zinc-400">حزمة ZIP تحتوي على الصور + سكربت import_ae.jsx</div>
              </div>
              <button
                onClick={handleExportAE}
                className="px-3 py-2 rounded bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs shrink-0"
              >
                تصدير AE (.jsx)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Busy Overlay */}
      {busyMessage && (
        <div className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-xs flex items-center justify-center">
          <div className="bg-[#1e1e24] border border-[#34343c] rounded-xl px-6 py-4 flex items-center gap-3 shadow-2xl">
            <Loader2 className="w-5 h-5 text-[#00a2ff] animate-spin" />
            <span className="text-xs font-semibold text-white">{busyMessage}</span>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[70] bg-[#00a2ff] text-white px-4 py-2 rounded-full text-xs font-bold shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
