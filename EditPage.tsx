import React, { useState, useEffect, useRef } from 'react';
import { decodeSVGA, encodeSVGA, finalizeSVGAForExport } from '../services/svgaService';
import { SVGAMovieEntity } from '../types';
import { apiService } from '../services/apiService';

declare const SVGA: any;

interface EditPageProps {
  onComplete?: () => void;
  trialBanner?: string | null;
}

const EditPage: React.FC<EditPageProps> = ({ onComplete, trialBanner }) => {
  const [movie, setMovie] = useState<SVGAMovieEntity | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [clipboard, setClipboard] = useState<any[] | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [layerDims, setLayerDims] = useState<Record<number, { w: number; h: number } | null>>({});
  
  // --- Store / Publish States ---
  const [canPublish, setCanPublish] = useState(false);
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);
  const [showPublishModal, setShowPublishModal] = useState(false); // للتحكم في نافذة النشر
  const [publishName, setPublishName] = useState<string>('Edited SVGA');
  const [publishPrice, setPublishPrice] = useState<number>(0);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('');
  const [publishType, setPublishType] = useState<'svga' | '1.1' | '0.5'>('svga');

  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [tintByKey, setTintByKey] = useState<Record<string, string>>({});
  const originalImagesRef = useRef<Record<string, Uint8Array>>({});
  const dragIndexRef = useRef<number | null>(null);
  const framesDragIndexRef = useRef<number | null>(null);
  const isDraggingCanvasRef = useRef(false);
  const lastMouseRef = useRef<{ x: number; y: number } | null>(null);
  const [gradC1, setGradC1] = useState<string>('#291c1cff');
  const [gradC2, setGradC2] = useState<string>('#0000ff');
  const clipboardMaskRef = useRef<string | null>(null);
  const layoutClipboardRef = useRef<{ layout: { x: number; y: number; width: number; height: number }, alpha?: number, transform?: any } | null>(null);
  const rafRef = useRef<number | null>(null);
  const pendingMoveRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const [showFramesModal, setShowFramesModal] = useState(false);
  const [framesItems, setFramesItems] = useState<Array<{ name: string; data: Uint8Array; url: string; w: number; h: number }>>([]);
  const [framesOut, setFramesOut] = useState<number>(0);
  const [framesFps, setFramesFps] = useState<number>(24);
  const [framesW, setFramesW] = useState<number>(0);
  const [framesH, setFramesH] = useState<number>(0);
  const [blurBottom, setBlurBottom] = useState<number>(0);
  const [blurRight, setBlurRight] = useState<number>(0);
  const [cropFeather, setCropFeather] = useState<boolean>(false);
  const [showInfoIdx, setShowInfoIdx] = useState<number | null>(null);
  const [showImageEditor, setShowImageEditor] = useState<{ open: boolean; idx: number | null }>({ open: false, idx: null });
  const editorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [editorCenter, setEditorCenter] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [editorRadius, setEditorRadius] = useState<number>(50);

  const prevFrameDimsRef = useRef<Record<number, { w: number; h: number } | null>>({});
  const playerRef = useRef<any>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const setMovieFps = (fps: number) => {
    if (!movie) return;
    const next = Math.max(1, Math.min(120, Math.round(fps)));
    setMovie({ ...movie, params: { ...movie.params, fps: next } });
    incEdit();
  };

  // --- Helpers ---
  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  };

  const incEdit = () => {
    const v = parseInt(localStorage.getItem('mido_user_edits') || '0', 10);
    localStorage.setItem('mido_user_edits', String((isNaN(v) ? 0 : v) + 1));
  };

  // --- Export AE ---
  const exportAEZip = async () => {
    if (!movie) return;
    const ensureZip = async () => {
      if (!(window as any).JSZip) {
        const s = document.createElement('script');
        s.src = 'https://unpkg.com/jszip@3.10.1/dist/jszip.min.js';
        await new Promise<void>(res => { s.onload = () => res(); s.onerror = () => res(); document.head.appendChild(s); });
      }
      return (window as any).JSZip;
    };
    const JSZip = await ensureZip();
    const zip = new JSZip();

    const usedKeys = new Set<string>();
    movie.sprites.forEach(s => {
      if (s.imageKey) usedKeys.add(s.imageKey);
      if (s.matteKey) usedKeys.add(s.matteKey);
    });

    const renameMap: Record<string, string> = {};
    const takenNames = new Set<string>();

    const makeSafePngName = (raw: string) => {
      const base0 = (raw || 'img').split(/[\\/]/).pop() || 'img';
      const base1 = base0.replace(/[^a-zA-Z0-9._-]/g, '_');
      let base = base1.toLowerCase().endsWith('.png') ? base1 : `${base1}.png`;
      let n = 1;
      const stem = base.replace(/\.png$/i, '');
      while (takenNames.has(base)) {
        base = `${stem}_${n++}.png`;
      }
      takenNames.add(base);
      return base;
    };

    const imagesFolder = zip.folder("images");
    for (const k of Object.keys(movie.images)) {
      if (usedKeys.has(k)) {
        const safeName = makeSafePngName(k);
        renameMap[k] = safeName;
        imagesFolder.file(safeName, movie.images[k]);
      }
    }

    const aeData = {
      version: movie.version,
      width: movie.params.viewBoxWidth,
      height: movie.params.viewBoxHeight,
      fps: movie.params.fps,
      totalFrames: movie.params.frames,
      sprites: movie.sprites.map(s => ({
        imageKey: s.imageKey ? renameMap[s.imageKey] : null,
        matteKey: s.matteKey ? renameMap[s.matteKey] : null,
        frames: s.frames
      }))
    };

    zip.file('project_data.json', JSON.stringify(aeData, null, 2));

    const jsxImporter = `
    {
      function midoImportSVGA() {
        app.beginUndoGroup('Import SVGA Pro');
        var scriptFile = new File($.fileName);
        var baseFolder = scriptFile.parent;
        if (!baseFolder || !baseFolder.exists) baseFolder = Folder.selectDialog('Select Folder with project_data.json');
        if (!baseFolder) return;
        var jsonFile = new File(baseFolder.fsName + "/project_data.json");
        if (!jsonFile.exists) { alert("project_data.json not found!"); return; }
        jsonFile.open('r');
        var jsonContent = jsonFile.read();
        jsonFile.close();
        var data = (function() { try { return JSON.parse(jsonContent); } catch(e) { return eval('(' + jsonContent + ')'); } })();
        var win = new Window("palette", "Importing...", undefined);
        win.preferredSize = [350, 60];
        var pb = win.add("progressbar", [10, 30, 340, 50], 0, data.sprites.length);
        win.show(); win.update();
        var compName = "SVGA_" + Math.floor(Math.random()*1000);
        var comp = app.project.items.addComp(compName, data.width, data.height, 1.0, Math.max(1, data.totalFrames)/data.fps, data.fps);
        comp.openInViewer();
        var imagesPath = baseFolder.fsName + "/images";
        var footageMap = {};
        function importImg(fname) {
            if (!fname) return null;
            if (footageMap[fname]) return footageMap[fname];
            var f = new File(imagesPath + "/" + fname);
            if (f.exists) {
                var io = new ImportOptions(f);
                var item = app.project.importFile(io);
                footageMap[fname] = item;
                return item;
            }
            return null;
        }
        function applyAnimation(layer, frames, srcW, srcH) {
             layer.anchorPoint.setValue([0,0]);
             if(!frames || frames.length === 0) return;
             for (var i = 0; i < frames.length; i++) {
                 var fr = frames[i];
                 var t = i / data.fps;
                 if (!fr) continue;
                 var alpha = (fr.alpha !== undefined) ? fr.alpha * 100 : 100;
                 layer.opacity.setValueAtTime(t, alpha);
                 var layout = fr.layout || {x:0, y:0, width: srcW, height: srcH};
                 var tf = fr.transform || {a:1, b:0, c:0, d:1, tx:0, ty:0};
                 var matSx = Math.sqrt(tf.a * tf.a + tf.b * tf.b);
                 var matSy = Math.sqrt(tf.c * tf.c + tf.d * tf.d);
                 var laySx = (layout.width / Math.max(1, srcW));
                 var laySy = (layout.height / Math.max(1, srcH));
                 layer.scale.setValueAtTime(t, [matSx * laySx * 100, matSy * laySy * 100]);
                 var angle = Math.atan2(tf.b, tf.a) * (180 / Math.PI);
                 layer.rotation.setValueAtTime(t, angle);
                 var posX = layout.x + tf.tx;
                 var posY = layout.y + tf.ty;
                 layer.position.setValueAtTime(t, [posX, posY]);
             }
        }
        var sprites = data.sprites;
        for (var i = 0; i < sprites.length; i++) {
            pb.value = i + 1; win.update();
            var sprite = sprites[i];
            if (!sprite.imageKey) continue;
            var footage = importImg(sprite.imageKey);
            if (!footage) continue;
            var layer = comp.layers.add(footage);
            layer.name = (i+1) + "_" + sprite.imageKey;
            layer.moveToEnd();
            applyAnimation(layer, sprite.frames, footage.width, footage.height);
            if (sprite.matteKey) {
                var matteFootage = importImg(sprite.matteKey);
                if (matteFootage) {
                    var matteLayer = comp.layers.add(matteFootage);
                    matteLayer.name = "Matte_" + layer.name;
                    matteLayer.moveBefore(layer);
                    applyAnimation(matteLayer, sprite.frames, matteFootage.width, matteFootage.height);
                    try { layer.setTrackMatte(matteLayer, TrackMatteType.ALPHA); } catch(e) { layer.trackMatteType = TrackMatteType.ALPHA; }
                }
            }
        }
        win.close();
        app.endUndoGroup();
        alert("Done!");
      }
      midoImportSVGA();
    }
    `;

    zip.file('import_ae.jsx', jsxImporter);
    const blob = await zip.generateAsync({ type: 'blob' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `Mido_AE_Project_${Date.now()}.zip`;
    a.click();
    showToast('تم تصدير ملفات AE');
  };

  const loadSvgaDependencies = async () => {
    const load = (url: string) => new Promise<void>((resolve) => {
      const s = document.createElement('script'); s.src = url; s.onload = () => resolve(); s.onerror = () => resolve(); document.head.appendChild(s);
    });
    if (!(window as any).pako) await load('https://unpkg.com/pako@2.1.0/dist/pako.min.js');
    if (!(window as any).JSZip) await load('https://unpkg.com/jszip@3.10.1/dist/jszip.min.js');
    if (!(window as any).protobuf) await load('https://unpkg.com/protobufjs@7.2.4/dist/protobuf.min.js');
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (selectedIdx === null) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Delete', 'Backspace'].includes(e.key) || (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
      }
      switch (e.key) {
        case 'ArrowUp': moveLayer(0, -1); break;
        case 'ArrowDown': moveLayer(0, 1); break;
        case 'ArrowLeft': moveLayer(-1, 0); break;
        case 'ArrowRight': moveLayer(1, 0); break;
        case 'Delete': case 'Backspace': deleteLayer(selectedIdx); break;
      }
      if (e.ctrlKey || e.metaKey) {
        switch (e.key.toLowerCase()) {
          case 'd': duplicateLayer(selectedIdx); break;
          case 'c': copyEffect(selectedIdx); break;
          case 'v': if (clipboard) pasteEffect(selectedIdx); break;
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedIdx, movie, clipboard]);

  useEffect(() => {
    if (containerRef.current && !playerRef.current) {
      const player = new SVGA.Player(containerRef.current);
      player.setContentMode('AspectFit');
      player.loops = 0;
      playerRef.current = player;
    }
  }, []);
  useEffect(() => {
    const k = localStorage.getItem('active_mido_key') || '';
    setCanPublish(k === 'tooty.mido');
  }, []);
  useEffect(() => {
    if (canPublish) {
      apiService.getCategories().then(setCategories).catch(() => {});
    }
  }, [canPublish]);
  useEffect(() => {
    if (!selectedCategoryId && categories.length > 0) {
      setSelectedCategoryId(categories[0].id);
    }
  }, [categories, selectedCategoryId]);

  const computeImageDims = async (idx: number) => {
    if (!movie) return;
    const s = movie.sprites[idx];
    const key = s?.imageKey;
    if (!key || !movie.images[key]) {
      setLayerDims((d) => ({ ...d, [idx]: null }));
      return;
    }
    try {
      const blob = new Blob([movie.images[key]], { type: 'image/png' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise<void>((resolve) => {
        img.onload = () => resolve();
        img.onerror = () => resolve();
        img.src = url;
      });
      URL.revokeObjectURL(url);
      const w = img.naturalWidth || img.width || 0;
      const h = img.naturalHeight || img.height || 0;
      setLayerDims((d) => ({ ...d, [idx]: w && h ? { w, h } : null }));
    } catch (e) {
      setLayerDims((d) => ({ ...d, [idx]: null }));
    }
  };

  useEffect(() => {
    if (movie && selectedIdx !== null) {
      computeImageDims(selectedIdx);
    }
  }, [movie, selectedIdx]);
  useEffect(() => {
    if (movie) {
      movie.sprites.forEach((_, i) => computeImageDims(i));
    }
  }, [movie?.sprites?.length]);

  const getDimsByKey = async (key: string): Promise<{ w: number; h: number } | null> => {
    try {
      const bytes = movie?.images[key];
      if (!bytes) return null;
      const blob = new Blob([bytes], { type: 'image/png' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise<void>((res) => {
        img.onload = () => res();
        img.onerror = () => res();
        img.src = url;
      });
      URL.revokeObjectURL(url);
      const w = img.naturalWidth || img.width || 0;
      const h = img.naturalHeight || img.height || 0;
      return w && h ? { w, h } : null;
    } catch {
      return null;
    }
  };

  const openImageEditor = async (idx: number) => {
    if (!movie) return;
    const s = movie.sprites[idx];
    const dims = await getDimsByKey(s.imageKey);
    if (!dims) return;
    setEditorCenter({ x: Math.floor(dims.w / 2), y: Math.floor(dims.h / 2) });
    setEditorRadius(Math.floor(Math.min(dims.w, dims.h) / 3));
    setShowImageEditor({ open: true, idx });
    setTimeout(() => {
      const c = editorCanvasRef.current;
      if (!c) return;
      c.width = dims.w;
      c.height = dims.h;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      const bytes = movie.images[s.imageKey];
      const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
      const img = new Image();
      img.onload = () => {
        ctx.clearRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0);
        URL.revokeObjectURL(url);
      };
      img.src = url;
    }, 50);
  };

  const redrawEditorPreview = () => {
    if (!movie || !showImageEditor.open || showImageEditor.idx === null) return;
    const c = editorCanvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const s = movie.sprites[showImageEditor.idx];
    const bytes = movie.images[s.imageKey];
    const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
    const img = new Image();
    img.onload = () => {
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0);
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = 'rgba(0, 153, 255, 0.8)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(editorCenter.x, editorCenter.y, editorRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  useEffect(() => {
    redrawEditorPreview();
  }, [editorCenter.x, editorCenter.y, editorRadius, showImageEditor.open]);

  const applyEditorCrop = async () => {
    if (!movie || showImageEditor.idx === null) return;
    const idx = showImageEditor.idx;
    const s = movie.sprites[idx];
    const dims = await getDimsByKey(s.imageKey);
    if (!dims) return;
    const base = document.createElement('canvas');
    base.width = dims.w;
    base.height = dims.h;
    const bctx = base.getContext('2d');
    if (!bctx) return;
    const bytes = movie.images[s.imageKey];
    const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
    const img = new Image();
    await new Promise<void>((res) => {
      img.onload = () => res();
      img.onerror = () => res();
      img.src = url;
    });
    URL.revokeObjectURL(url);
    bctx.clearRect(0, 0, base.width, base.height);
    bctx.drawImage(img, 0, 0);
    const mask = document.createElement('canvas');
    mask.width = dims.w;
    mask.height = dims.h;
    const mctx = mask.getContext('2d');
    if (!mctx) return;
    mctx.clearRect(0, 0, mask.width, mask.height);
    mctx.fillStyle = '#ffffff';
    mctx.beginPath();
    mctx.arc(editorCenter.x, editorCenter.y, editorRadius, 0, Math.PI * 2);
    mctx.fill();
    const srcData = bctx.getImageData(0, 0, base.width, base.height);
    const maskData = mctx.getImageData(0, 0, mask.width, mask.height);
    const out = new ImageData(base.width, base.height);
    for (let i = 0; i < srcData.data.length; i += 4) {
      out.data[i] = srcData.data[i];
      out.data[i + 1] = srcData.data[i + 1];
      out.data[i + 2] = srcData.data[i + 2];
      out.data[i + 3] = maskData.data[i + 3];
    }
    bctx.putImageData(out, 0, 0);
    const dataUrl = base.toDataURL('image/png');
    const blob = await (await fetch(dataUrl)).blob();
    const ab = new Uint8Array(await blob.arrayBuffer());
    const newImages = { ...movie.images, [s.imageKey]: ab };
    const newSprites = [...movie.sprites];
    setMovie({ ...movie, images: newImages, sprites: newSprites });
    setShowImageEditor({ open: false, idx: null });
    showToast('تم تطبيق القص الدائري على الطبقة');
  };

  const applyEditorEraseInside = async () => {
    if (!movie || showImageEditor.idx === null) return;
    const idx = showImageEditor.idx;
    const s = movie.sprites[idx];
    const dims = await getDimsByKey(s.imageKey);
    if (!dims) return;
    const base = document.createElement('canvas');
    base.width = dims.w;
    base.height = dims.h;
    const bctx = base.getContext('2d');
    if (!bctx) return;
    const bytes = movie.images[s.imageKey];
    const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
    const img = new Image();
    await new Promise<void>((res) => {
      img.onload = () => res();
      img.onerror = () => res();
      img.src = url;
    });
    URL.revokeObjectURL(url);
    bctx.clearRect(0, 0, base.width, base.height);
    bctx.drawImage(img, 0, 0);
    const mask = document.createElement('canvas');
    mask.width = dims.w;
    mask.height = dims.h;
    const mctx = mask.getContext('2d');
    if (!mctx) return;
    mctx.clearRect(0, 0, mask.width, mask.height);
    mctx.fillStyle = '#ffffff';
    mctx.beginPath();
    mctx.arc(editorCenter.x, editorCenter.y, editorRadius, 0, Math.PI * 2);
    mctx.fill();
    const srcData = bctx.getImageData(0, 0, base.width, base.height);
    const maskData = mctx.getImageData(0, 0, mask.width, mask.height);
    for (let i = 0; i < srcData.data.length; i += 4) {
      const srcA = srcData.data[i + 3];
      const mA = maskData.data[i + 3];
      const outA = Math.max(0, srcA - mA); // امسح داخل الدائرة فقط
      srcData.data[i + 3] = outA;
    }
    bctx.putImageData(srcData, 0, 0);
    const dataUrl = base.toDataURL('image/png');
    const blob = await (await fetch(dataUrl)).blob();
    const ab = new Uint8Array(await blob.arrayBuffer());
    const newImages = { ...movie.images, [s.imageKey]: ab };
    const newSprites = [...movie.sprites];
    setMovie({ ...movie, images: newImages, sprites: newSprites });
    setShowImageEditor({ open: false, idx: null });
    showToast('تم مسح داخل الدائرة وترك باقي الصورة كما هو');
  };

  const bakeActiveMaskIntoImage = async () => {
    if (!movie || selectedIdx === null) return;
    const s = movie.sprites[selectedIdx];
    if (!s.matteKey) { showToast('لا يوجد ماسك نشط'); return; }
    const baseBytes = movie.images[s.imageKey];
    const maskBytes = movie.images[s.matteKey];
    if (!baseBytes || !maskBytes) { showToast('تعذر الوصول إلى الصور'); return; }
    const baseUrl = URL.createObjectURL(new Blob([baseBytes], { type: 'image/png' }));
    const maskUrl = URL.createObjectURL(new Blob([maskBytes], { type: 'image/png' }));
    const baseImg = new Image();
    const maskImg = new Image();
    await new Promise<void>((res) => { let c = 0; const done = () => { c++; if (c === 2) res(); }; baseImg.onload = done; maskImg.onload = done; baseImg.src = baseUrl; maskImg.src = maskUrl; });
    URL.revokeObjectURL(baseUrl); URL.revokeObjectURL(maskUrl);
    const w = Math.max(baseImg.naturalWidth || baseImg.width, maskImg.naturalWidth || maskImg.width);
    const h = Math.max(baseImg.naturalHeight || baseImg.height, maskImg.naturalHeight || maskImg.height);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(baseImg, 0, 0);
    const baseData = ctx.getImageData(0, 0, w, h);
    const maskC = document.createElement('canvas');
    maskC.width = w; maskC.height = h;
    const mctx = maskC.getContext('2d');
    if (!mctx) return;
    mctx.clearRect(0, 0, w, h);
    mctx.drawImage(maskImg, 0, 0, w, h);
    const maskData = mctx.getImageData(0, 0, w, h);
    for (let i = 0; i < baseData.data.length; i += 4) {
      baseData.data[i + 3] = maskData.data[i + 3];
    }
    ctx.putImageData(baseData, 0, 0);
    const dataUrl = canvas.toDataURL('image/png');
    const blob = await (await fetch(dataUrl)).blob();
    const ab = new Uint8Array(await blob.arrayBuffer());
    const newImages = { ...movie.images, [s.imageKey]: ab };
    const newSprites = [...movie.sprites];
    delete newSprites[selectedIdx].matteKey;
    setMovie({ ...movie, images: newImages, sprites: newSprites });
    showToast('تم تثبيت الماسك داخل الصورة');
  };

  const loadFramesFromFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const arr: Array<{ name: string; data: Uint8Array; url: string; w: number; h: number }> = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const buf = new Uint8Array(await f.arrayBuffer());
      const blob = new Blob([buf], { type: 'image/png' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      await new Promise<void>((res) => {
        img.onload = () => res();
        img.onerror = () => res();
        img.src = url;
      });
      const w = img.naturalWidth || img.width || 0;
      const h = img.naturalHeight || img.height || 0;
      arr.push({ name: f.name, data: buf, url, w, h });
    }
    setFramesItems(arr);
    const w0 = arr[0]?.w || 256;
    const h0 = arr[0]?.h || 256;
    setFramesW(w0);
    setFramesH(h0);
    setFramesOut(arr.length);
  };

  const onFramesItemDragStart = (idx: number) => { framesDragIndexRef.current = idx; };
  const onFramesItemDrop = (idx: number) => {
    const from = framesDragIndexRef.current;
    framesDragIndexRef.current = null;
    if (from == null || from === idx) return;
    const arr = [...framesItems];
    const [moved] = arr.splice(from, 1);
    arr.splice(idx, 0, moved);
    setFramesItems(arr);
  };

  const processImageWithFeather = async (bytes: Uint8Array, targetW: number, targetH: number, bBottom: number, bRight: number, crop: boolean): Promise<Uint8Array> => {
    return new Promise((resolve) => {
      const blob = new Blob([bytes], { type: 'image/png' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        URL.revokeObjectURL(url);
        let outW = Math.max(1, Math.floor(targetW || img.width || 1));
        let outH = Math.max(1, Math.floor(targetH || img.height || 1));
        const c = document.createElement('canvas'); c.width = outW; c.height = outH;
        const ctx = c.getContext('2d');
        if (!ctx) { resolve(bytes); return; }
        ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, outW, outH);
        if (bBottom > 0 || bRight > 0) {
          const mask = document.createElement('canvas'); mask.width = outW; mask.height = outH;
          const mctx = mask.getContext('2d')!;
          mctx.fillStyle = 'rgba(0,0,0,1)'; mctx.fillRect(0, 0, outW, outH);
          if (bBottom > 0) {
            const g = mctx.createLinearGradient(0, outH - bBottom, 0, outH);
            g.addColorStop(0, 'rgba(0,0,0,1)');
            g.addColorStop(1, 'rgba(0,0,0,0)');
            mctx.fillStyle = g;
            mctx.fillRect(0, outH - bBottom, outW, bBottom);
          }
          if (bRight > 0) {
            const g2 = mctx.createLinearGradient(outW - bRight, 0, outW, 0);
            g2.addColorStop(0, 'rgba(0,0,0,1)');
            g2.addColorStop(1, 'rgba(0,0,0,0)');
            mctx.fillStyle = g2;
            mctx.fillRect(outW - bRight, 0, bRight, outH);
          }
          ctx.globalCompositeOperation = 'destination-in';
          ctx.drawImage(mask, 0, 0);
          ctx.globalCompositeOperation = 'source-over';
        }
        if (crop && (bBottom > 0 || bRight > 0)) {
          const nc = document.createElement('canvas');
          nc.width = Math.max(1, outW - bRight);
          nc.height = Math.max(1, outH - bBottom);
          const nctx = nc.getContext('2d')!;
          nctx.drawImage(c, 0, 0, nc.width, nc.height, 0, 0, nc.width, nc.height);
          nc.toBlob((bb) => {
            if (!bb) { resolve(bytes); return; }
            const fr = new FileReader();
            fr.onloadend = () => resolve(new Uint8Array(fr.result as ArrayBuffer));
            fr.readAsArrayBuffer(bb);
          }, 'image/png');
        } else {
          c.toBlob((bb) => {
            if (!bb) { resolve(bytes); return; }
            const fr = new FileReader();
            fr.onloadend = () => resolve(new Uint8Array(fr.result as ArrayBuffer));
            fr.readAsArrayBuffer(bb);
          }, 'image/png');
        }
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(bytes); };
      img.src = url;
    });
  };

  const assembleFramesToSVGA = async () => {
    if (framesItems.length === 0) { showToast("أضف صور الإطارات أولاً"); return; }
    const tw = Math.max(1, framesW || framesItems[0].w || 256);
    const th = Math.max(1, framesH || framesItems[0].h || 256);
    const processed: Array<{ key: string; data: Uint8Array }> = [];
    for (let i = 0; i < framesItems.length; i++) {
      const d = await processImageWithFeather(framesItems[i].data, tw, th, blurBottom, blurRight, cropFeather);
      const key = `frame_${i}.png`;
      processed.push({ key, data: d });
    }
    const N = Math.max(1, framesOut || processed.length);
    const images: Record<string, Uint8Array> = {};
    for (const p of processed) images[p.key] = p.data;
    const assignedMap = new Map<number, number>();
    for (let i = 0; i < processed.length; i++) {
      const idx = processed.length === 1 ? 0 : Math.round((i / (processed.length - 1)) * (N - 1));
      if (!assignedMap.has(idx)) assignedMap.set(idx, i);
    }
    const sprites: any[] = [];
    for (const [frameIdx, srcIdx] of assignedMap.entries()) {
      const key = processed[srcIdx].key;
      const framesArr = new Array(N).fill(null).map((_, j) => ({
        alpha: j === frameIdx ? 1.0 : 0.0,
        layout: { x: 0, y: 0, width: tw, height: th },
        transform: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 }
      }));
      sprites.push({ imageKey: key, frames: framesArr });
    }
    const movieData = {
      version: "2.0.0",
      params: { viewBoxWidth: tw, viewBoxHeight: th, fps: Math.max(1, framesFps), frames: N },
      images,
      sprites
    };
    const blob = await encodeSVGA(movieData);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `frames_${Date.now()}.svga`;
    a.click();
    showToast("تم إنشاء SVGA من الإطارات");
    setShowFramesModal(false);
  };

  const refreshPlayer = async (data: SVGAMovieEntity) => {
    if (!playerRef.current) return;
    try {
      // نرسل البيانات كاملة لنضمن رؤية التعديلات
      const blob = await encodeSVGA(finalizeSVGAForExport(data));
      const url = URL.createObjectURL(blob);
      const parser = new SVGA.Parser();
      parser.load(url, (videoItem: any) => {
        if (playerRef.current) {
          playerRef.current.stopAnimation();
          playerRef.current.setVideoItem(videoItem);
          playerRef.current.startAnimation();
        }
        URL.revokeObjectURL(url);
      }, (err: any) => {
        console.error("SVGA Parsing Error:", err);
        URL.revokeObjectURL(url);
      });
    } catch (e) {
      console.error("Refresh Error:", e);
    }
  };

  useEffect(() => {
    if (movie) refreshPlayer(movie);
  }, [movie]);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.[0]) {
      await handleLoadSvgaFile(e.target.files[0]);
    }
  };

  const handleLoadSvgaFile = async (file: File) => {
    setIsProcessing(true);
    try {
      await loadSvgaDependencies();
      const buffer = await file.arrayBuffer();
      const decoded = await decodeSVGA(buffer);
      setMovie(decoded);
      setSelectedIdx(null);
      showToast("تم تحميل الملف بنجاح ✅");
    } catch (err) {
      alert("فشل تحميل ملف SVGA");
    }
    setIsProcessing(false);
  };

  const modifyLayerFrames = (modifier: (frame: any) => void) => {
    if (!movie || selectedIdx === null) return;
    const newSprites = [...movie.sprites];
    const sprite = { ...newSprites[selectedIdx] };
    const currentFrame = sprite.frames.find((f: any) => f && f.layout);
    if (currentFrame) {
      prevFrameDimsRef.current[selectedIdx] = {
        w: currentFrame.layout.width,
        h: currentFrame.layout.height
      };
    }
    sprite.frames = sprite.frames.map((f: any) => {
      if (!f) return f;
      const nf = JSON.parse(JSON.stringify(f));
      if (!nf.layout) nf.layout = { x: 0, y: 0, width: 100, height: 100 };
      if (!nf.transform) nf.transform = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
      modifier(nf);
      return nf;
    });
    newSprites[selectedIdx] = sprite;
    setMovie({ ...movie, sprites: newSprites });
    incEdit();
  };

  const moveLayer = (dx: number, dy: number) => {
    modifyLayerFrames(f => {
      f.layout.x += dx;
      f.layout.y += dy;
      f.transform.tx += dx;
      f.transform.ty += dy;
    });
  };

  const scaleLayer = (factor: number) => {
    modifyLayerFrames(f => {
      f.layout.width *= factor;
      f.layout.height *= factor;
      f.transform.a = 1;
      f.transform.d = 1;
    });
  };

  const renameImageKey = (idx: number, nextKeyRaw: string) => {
    if (!movie) return;
    const sprite = movie.sprites[idx];
    if (!sprite) return;
    const oldKey = sprite.imageKey;
    let nextKey = (nextKeyRaw || '').trim();
    if (!nextKey || nextKey === oldKey) return;
    nextKey = nextKey.replace(/[^a-zA-Z0-9._-]/g, '_');
    if (movie.images[nextKey]) {
      nextKey = `${nextKey}_${Date.now()}`;
    }
    const newImages = { ...movie.images };
    newImages[nextKey] = newImages[oldKey];
    delete newImages[oldKey];
    const newSprites = movie.sprites.map((s, i) => i === idx ? { ...s, imageKey: nextKey } : s);
    setMovie({ ...movie, images: newImages, sprites: newSprites });
    incEdit();
    showToast("تم تغيير اسم الطبقة داخل الملف");
  };

  const replaceImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!movie || selectedIdx === null || !e.target.files?.[0]) return;
    const file = e.target.files[0];
    const pngBytes = new Uint8Array(await file.arrayBuffer());
    const newKey = `img_${Date.now()}`;
    const newImages = { ...movie.images, [newKey]: pngBytes };
    const newSprites = [...movie.sprites];
    const oldSprite = newSprites[selectedIdx];
    const oldImageKey = oldSprite.imageKey;
    newSprites[selectedIdx] = { ...oldSprite, imageKey: newKey };
    const isOldImageInUse = newSprites.some((sprite, index) =>
      index !== selectedIdx && sprite.imageKey === oldImageKey
    );
    if (!isOldImageInUse && oldImageKey) {
      delete newImages[oldImageKey];
    }
    setMovie({ ...movie, images: newImages, sprites: newSprites });
    showToast("تم استبدال الصورة بنجاح (الماسك محفوظ)");
    incEdit();
  };

  const deleteLayer = (idx: number) => {
    if (!movie || idx === null) return;
    const spriteToDelete = movie.sprites[idx];
    const imageKeyToDelete = spriteToDelete.imageKey;
    const newSprites = movie.sprites.filter((_, i) => i !== idx);
    const isImageStillInUse = newSprites.some(sprite => sprite.imageKey === imageKeyToDelete);
    let newImages = { ...movie.images };
    if (!isImageStillInUse && imageKeyToDelete) {
      delete newImages[imageKeyToDelete];
    }
    setMovie({ ...movie, sprites: newSprites, images: newImages });
    setSelectedIdx(null);
    showToast("تم حذف الطبقة");
    incEdit();
  };

  const duplicateLayer = (idx: number) => {
    if (!movie || idx === null) return;
    const spriteToClone = JSON.parse(JSON.stringify(movie.sprites[idx]));
    const newSprites = [...movie.sprites];
    newSprites.splice(idx + 1, 0, spriteToClone);
    setMovie({ ...movie, sprites: newSprites });
    showToast("تم استنساخ الطبقة");
    incEdit();
  };

  const copyEffect = (idx: number) => {
    if (!movie || idx === null) return;
    const frames = JSON.parse(JSON.stringify(movie.sprites[idx].frames));
    setClipboard(frames);
    showToast("تم نسخ الحركة");
  };

  const pasteEffect = (idx: number) => {
    if (!movie || !clipboard || idx === null) return;
    const newSprites = [...movie.sprites];
    const targetSprite = newSprites[idx];
    const currentFrame = targetSprite.frames[0] || { layout: { width: 0, height: 0 } };
    const targetW = currentFrame.layout.width;
    const targetH = currentFrame.layout.height;

    const mergedFrames = clipboard.map((sourceFrame: any) => {
      return {
        ...sourceFrame,
        layout: {
          ...sourceFrame.layout,
          width: targetW,
          height: targetH
        }
      };
    });

    newSprites[idx] = { ...targetSprite, frames: mergedFrames };
    setMovie({ ...movie, sprites: newSprites });
    showToast("تم لصق الحركة (الحجم ثابت)");
    incEdit();
  };

  function changeLayerOrder(direction: 'up' | 'down') {
    if (!movie || selectedIdx === null) return;
    const newSprites = [...movie.sprites];
    const newIdx = direction === 'up' ? selectedIdx + 1 : selectedIdx - 1;
    if (newIdx < 0 || newIdx >= newSprites.length) return;
    [newSprites[selectedIdx], newSprites[newIdx]] = [newSprites[newIdx], newSprites[selectedIdx]];
    setMovie({ ...movie, sprites: newSprites });
    setSelectedIdx(newIdx);
    incEdit();
    showToast(direction === 'up' ? "تم رفع الطبقة 🔼" : "تم خفض الطبقة 🔽");
  }

  const addNewLayer = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!movie || !e.target.files?.[0]) return;
    const file = e.target.files[0];
    const buffer = await file.arrayBuffer();
    const newKey = `new_layer_${Date.now()}`;
    const bytes = new Uint8Array(buffer);
    const blob = new Blob([bytes], { type: 'image/png' });
    const url = URL.createObjectURL(blob);
    const img = document.createElement('img');
    await new Promise<void>((resolve) => {
      img.onload = () => resolve();
      img.onerror = () => resolve();
      img.src = url;
    });
    URL.revokeObjectURL(url);
    const iw = img.naturalWidth || 200;
    const ih = img.naturalHeight || 200;
    const newImages = { ...movie.images, [newKey]: bytes };
    const defaultFrame = {
      alpha: 1.0,
      layout: { x: 0, y: 0, width: iw, height: ih },
      transform: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 }
    };
    const newSprite: any = {
      imageKey: newKey,
      frames: new Array(movie.params.frames).fill(null).map(() => ({ ...defaultFrame }))
    };
    newSprite._createdAt = Date.now();
    setMovie({ ...movie, images: newImages, sprites: [newSprite, ...movie.sprites] });
    setSelectedIdx(0);
    showToast("أضيفت طبقة جديدة");
    incEdit();
  };

  const saveSelectedLayerImage = () => {
    if (!movie || selectedIdx === null) return;
    const key = movie.sprites[selectedIdx].imageKey;
    const bytes = movie.images[key];
    if (!bytes) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
    a.download = `${key || 'layer'}.png`;
    a.click();
  };

  const applyTintToImageBinary = async (imageBytes: Uint8Array, hex: string): Promise<Uint8Array> => {
    return new Promise<Uint8Array>((resolve) => {
      const blob = new Blob([imageBytes], { type: 'image/png' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        URL.revokeObjectURL(url);
        const c = document.createElement('canvas');
        c.width = img.width || 1;
        c.height = img.height || 1;
        const ctx = c.getContext('2d');
        if (!ctx) return resolve(imageBytes);
        ctx.drawImage(img, 0, 0);
        const imgData = ctx.getImageData(0, 0, c.width, c.height);
        const data = imgData.data;
        const r = parseInt(hex.slice(1, 3), 16);
        const g = parseInt(hex.slice(3, 5), 16);
        const b = parseInt(hex.slice(5, 7), 16);
        for (let i = 0; i < data.length; i += 4) {
          data[i] = Math.min(255, (data[i] * r) / 255);
          data[i + 1] = Math.min(255, (data[i + 1] * g) / 255);
          data[i + 2] = Math.min(255, (data[i + 2] * b) / 255);
        }
        ctx.putImageData(imgData, 0, 0);
        c.toBlob((b2) => {
          if (!b2) return resolve(imageBytes);
          const fr = new FileReader();
          fr.onloadend = () => resolve(new Uint8Array(fr.result as ArrayBuffer));
          fr.readAsArrayBuffer(b2);
        }, 'image/png');
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(imageBytes);
      };
      img.src = url;
    });
  };

  const setSelectedLayerTint = async (hex: string) => {
    if (!movie || selectedIdx === null) return;
    const key = movie.sprites[selectedIdx].imageKey;
    const orig = movie.images[key];
    if (!orig) return;
    if (!originalImagesRef.current[key]) {
      originalImagesRef.current[key] = orig;
    }
    const tinted = await applyTintToImageBinary(originalImagesRef.current[key], hex);
    const newImages = { ...movie.images, [key]: tinted };
    setTintByKey((m) => ({ ...m, [key]: hex }));
    setMovie({ ...movie, images: newImages });
    showToast("تم تغيير لون الطبقة");
  };

  const resetSelectedLayerTint = () => {
    if (!movie || selectedIdx === null) return;
    const key = movie.sprites[selectedIdx].imageKey;
    const orig = originalImagesRef.current[key];
    if (!orig) return;
    const newImages = { ...movie.images, [key]: orig };
    const nextTint = { ...tintByKey };
    delete nextTint[key];
    setTintByKey(nextTint);
    setMovie({ ...movie, images: newImages });
    showToast("تمت إعادة اللون الأصلي");
  };

  const applyGradientToImageBinary = async (imageBytes: Uint8Array, hexA: string, hexB: string): Promise<Uint8Array> => {
    return new Promise<Uint8Array>((resolve) => {
      const blob = new Blob([imageBytes], { type: 'image/png' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        URL.revokeObjectURL(url);
        const c = document.createElement('canvas');
        c.width = img.width || 1;
        c.height = img.height || 1;
        const ctx = c.getContext('2d');
        if (!ctx) return resolve(imageBytes);
        ctx.drawImage(img, 0, 0);
        const imgData = ctx.getImageData(0, 0, c.width, c.height);
        const data = imgData.data;
        const r1 = parseInt(hexA.slice(1, 3), 16), g1 = parseInt(hexA.slice(3, 5), 16), b1 = parseInt(hexA.slice(5, 7), 16);
        const r2 = parseInt(hexB.slice(1, 3), 16), g2 = parseInt(hexB.slice(3, 5), 16), b2 = parseInt(hexB.slice(5, 7), 16);
        for (let y = 0; y < c.height; y++) {
          for (let x = 0; x < c.width; x++) {
            const i = (y * c.width + x) * 4;
            const t = x / Math.max(1, c.width - 1);
            const gr = (1 - t) * r1 + t * r2;
            const gg = (1 - t) * g1 + t * g2;
            const gb = (1 - t) * b1 + t * b2;
            data[i] = Math.min(255, (data[i] * gr) / 255);
            data[i + 1] = Math.min(255, (data[i + 1] * gg) / 255);
            data[i + 2] = Math.min(255, (data[i + 2] * gb) / 255);
          }
        }
        ctx.putImageData(imgData, 0, 0);
        c.toBlob((b2) => {
          if (!b2) return resolve(imageBytes);
          const fr = new FileReader();
          fr.onloadend = () => resolve(new Uint8Array(fr.result as ArrayBuffer));
          fr.readAsArrayBuffer(b2);
        }, 'image/png');
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(imageBytes);
      };
      img.src = url;
    });
  };
  const setSelectedLayerGradient = async () => {
    if (!movie || selectedIdx === null) return;
    const key = movie.sprites[selectedIdx].imageKey;
    const orig = movie.images[key];
    if (!orig) return;
    if (!originalImagesRef.current[key]) originalImagesRef.current[key] = orig;
    const out = await applyGradientToImageBinary(originalImagesRef.current[key], gradC1, gradC2);
    const newImages = { ...movie.images, [key]: out };
    setMovie({ ...movie, images: newImages });
    showToast("تم تطبيق تدرج اللون");
  };

  const applyTextureToImageBinary = async (imageBytes: Uint8Array, textureBlob: Blob): Promise<Uint8Array> => {
    return new Promise<Uint8Array>(async (resolve) => {
      const baseUrl = URL.createObjectURL(new Blob([imageBytes], { type: 'image/png' }));
      const texUrl = URL.createObjectURL(textureBlob);
      const baseImg = new Image();
      const texImg = new Image();
      let loaded = 0;
      const done = () => {
        if (++loaded < 2) return;
        URL.revokeObjectURL(baseUrl);
        URL.revokeObjectURL(texUrl);
        const w = baseImg.width || 1;
        const h = baseImg.height || 1;
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const ctx = c.getContext('2d');
        if (!ctx) return resolve(imageBytes);
        ctx.drawImage(baseImg, 0, 0, w, h);
        const baseData = ctx.getImageData(0, 0, w, h);
        const bd = baseData.data;
        const c2 = document.createElement('canvas'); c2.width = w; c2.height = h;
        const ctx2 = c2.getContext('2d')!;
        ctx2.drawImage(texImg, 0, 0, w, h);
        const texData = ctx2.getImageData(0, 0, w, h);
        const td = texData.data;
        for (let i = 0; i < bd.length; i += 4) {
          bd[i] = Math.min(255, (bd[i] * td[i]) / 255);
          bd[i + 1] = Math.min(255, (bd[i + 1] * td[i + 1]) / 255);
          bd[i + 2] = Math.min(255, (bd[i + 2] * td[i + 2]) / 255);
        }
        ctx.putImageData(baseData, 0, 0);
        c.toBlob((b2) => {
          if (!b2) return resolve(imageBytes);
          const fr = new FileReader();
          fr.onloadend = () => resolve(new Uint8Array(fr.result as ArrayBuffer));
          fr.readAsArrayBuffer(b2);
        }, 'image/png');
      };
      baseImg.onload = done; baseImg.onerror = done;
      texImg.onload = done; texImg.onerror = done;
      baseImg.src = baseUrl;
      texImg.src = texUrl;
    });
  };
  const handleApplyTexture = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!movie || selectedIdx === null) return;
    const file = e.target.files?.[0];
    if (!file) return;
    const key = movie.sprites[selectedIdx].imageKey;
    const orig = movie.images[key];
    if (!orig) return;
    if (!originalImagesRef.current[key]) originalImagesRef.current[key] = orig;
    const out = await applyTextureToImageBinary(originalImagesRef.current[key], file);
    const newImages = { ...movie.images, [key]: out };
    setMovie({ ...movie, images: newImages });
    showToast("تم تطبيق نسيج اللون على الطبقة");
  };

  const copyMaskFromSelected = () => {
    if (!movie || selectedIdx === null) return;
    clipboardMaskRef.current = movie.sprites[selectedIdx].matteKey || null;
    showToast(clipboardMaskRef.current ? "تم نسخ الماسك" : "لا يوجد ماسك لنسخه");
  };
  const pasteMaskToSelected = async () => {
    if (!movie || selectedIdx === null) return;
    const maskKey = clipboardMaskRef.current;
    if (!maskKey) { showToast("لا يوجد ماسك في الحافظة"); return; }
    const newSprites = [...movie.sprites];
    newSprites[selectedIdx] = { ...newSprites[selectedIdx], matteKey: maskKey };
    const maskDims = await getDimsByKey(maskKey);
    if (maskDims) {
      const w = maskDims.w, h = maskDims.h;
      for (let i = 0; i < newSprites[selectedIdx].frames.length; i++) {
        const f = newSprites[selectedIdx].frames[i];
        if (f && f.layout) {
          f.layout.width = Math.min(f.layout.width, w);
          f.layout.height = Math.min(f.layout.height, h);
        }
      }
    }
    setMovie({ ...movie, sprites: newSprites });
    incEdit();
    showToast("تم لصق الماسك وضبط المقاس");
  };
  const copyLayoutFrom = (idx: number | null) => {
    if (!movie || idx === null) return;
    const sprite = movie.sprites[idx];
    const frame = sprite.frames?.find((f: any) => f && f.layout) || null;
    if (!frame || !frame.layout) { showToast("لا توجد معلومات مقاس/موضع"); return; }
    layoutClipboardRef.current = {
      layout: { x: frame.layout.x || 0, y: frame.layout.y || 0, width: frame.layout.width || 0, height: frame.layout.height || 0 },
      alpha: frame.alpha,
      transform: frame.transform
    };
    showToast("تم نسخ المقاس والموضع");
  };
  const pasteLayoutToSelected = () => {
    if (!movie || selectedIdx === null) return;
    const data = layoutClipboardRef.current;
    if (!data) { showToast("لا توجد بيانات مقاس/موضع منسوخة"); return; }
    const newSprites = [...movie.sprites];
    const frames = newSprites[selectedIdx].frames?.map((f: any) => {
      if (!f) return f;
      return {
        ...f,
        alpha: data.alpha ?? f.alpha,
        layout: { ...(f.layout || {}), ...data.layout },
        transform: data.transform ?? f.transform
      };
    }) || [];
    newSprites[selectedIdx] = { ...newSprites[selectedIdx], frames };
    setMovie({ ...movie, sprites: newSprites });
    incEdit();
    showToast("تم لصق المقاس والموضع");
  };

  const copyTextToClipboard = async (txt: string) => {
    try {
      await navigator.clipboard?.writeText(txt);
      showToast("تم النسخ");
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = txt; document.body.appendChild(ta); ta.select();
        document.execCommand('copy'); document.body.removeChild(ta);
        showToast("تم النسخ");
      } catch { }
    }
  };

  // --- دوال القص والماسك (المعدلة والمصلحة) ---

  const cropLayer = async (shape: 'circle' | 'rect' | 'heart' | 'polygon') => {
    if (!movie || selectedIdx === null) return;
    const key = movie.sprites[selectedIdx].imageKey;
    const origBytes = movie.images[key];
    if (!origBytes) return;

    if (!originalImagesRef.current[key]) {
      originalImagesRef.current[key] = origBytes;
    }

    const blob = new Blob([origBytes], { type: 'image/png' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.src = url;

    await new Promise((resolve) => { img.onload = resolve; });

    const cvs = document.createElement('canvas');
    const size = Math.min(img.width, img.height);
    cvs.width = img.width;
    cvs.height = img.height;
    const ctx = cvs.getContext('2d');
    if (!ctx) return;

    ctx.beginPath();
    const cx = img.width / 2;
    const cy = img.height / 2;
    const r = size / 2;

    if (shape === 'circle') {
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
    } else if (shape === 'rect') {
      const rectSize = size * 0.8;
      ctx.rect(cx - rectSize / 2, cy - rectSize / 2, rectSize, rectSize);
    } else if (shape === 'heart') {
      const topCurveHeight = r * 0.3;
      ctx.moveTo(cx, cy + r * 0.8);
      ctx.bezierCurveTo(cx - r, cy - r * 0.5, cx - r, cy - r, cx, cy - topCurveHeight);
      ctx.bezierCurveTo(cx + r, cy - r, cx + r, cy - r * 0.5, cx, cy + r * 0.8);
    } else if (shape === 'polygon') {
      const sides = 5;
      ctx.moveTo(cx + r * Math.cos(0), cy + r * Math.sin(0));
      for (let i = 1; i <= sides; i++) {
        ctx.lineTo(cx + r * Math.cos(i * 2 * Math.PI / sides), cy + r * Math.sin(i * 2 * Math.PI / sides));
      }
    }

    ctx.closePath();
    ctx.clip();

    ctx.drawImage(img, 0, 0);

    cvs.toBlob(async (b) => {
      if (b) {
        const buffer = new Uint8Array(await b.arrayBuffer());
        const newKey = `crop_${shape}_${Date.now()}.png`;
        const newImages = { ...movie.images, [newKey]: buffer };
        const newSprites = [...movie.sprites];
        newSprites[selectedIdx] = { ...newSprites[selectedIdx], imageKey: newKey };

        setMovie({ ...movie, images: newImages, sprites: newSprites });
        showToast(`تم القص: ${shape} (صورة ثابتة)`);
        incEdit();
      }
      URL.revokeObjectURL(url);
    }, 'image/png');
  };

  // --- دالة إنشاء الماسك عالية الجودة (للديناميك - تم الإصلاح هنا) ---
  const createShapeMaskBytes = async (w: number, h: number, type: string): Promise<Uint8Array> => {
    return await new Promise<Uint8Array>((resolve) => {
      const c = document.createElement('canvas');
      // نستخدم نفس الأبعاد بالضبط لضمان التطابق
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d')!;

      // مسح الكانفاس لضمان الشفافية الكاملة
      ctx.clearRect(0, 0, w, h);
      
      // إعدادات الرسم لضمان عدم وجود تداخلات
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#ffffff'; // اللون الأبيض يعني "ظهور" الصورة

      ctx.beginPath();
      const cx = w / 2;
      const cy = h / 2;

      if (type === 'circle') {
        const r = Math.min(w, h) / 2;
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
      } else if (type === 'square') {
        const s = Math.min(w, h);
        const x = (w - s) / 2;
        const y = (h - s) / 2;
        if (ctx.roundRect) ctx.roundRect(x, y, s, s, 0); else ctx.rect(x, y, s, s);
      } else if (type === 'rect') {
        if (ctx.roundRect) ctx.roundRect(0, 0, w, h, 20); else ctx.rect(0, 0, w, h);
      } else if (type === 'heart') {
        const s = Math.min(w, h) / 4;
        ctx.moveTo(cx, cy + s);
        ctx.bezierCurveTo(cx + 2 * s, cy - s, cx + s, cy - 2 * s, cx, cy - s);
        ctx.bezierCurveTo(cx - s, cy - 2 * s, cx - 2 * s, cy - s, cx, cy + s);
      } else if (type === 'polygon') {
        const sides = 6; const r = Math.min(w, h) / 2;
        for (let i = 0; i < sides; i++) {
          const ang = (Math.PI * 2 * i) / sides - Math.PI / 2;
          const px = cx + r * Math.cos(ang);
          const py = cy + r * Math.sin(ang);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
      }
      
      // ملء الشكل باللون الأبيض (Alpha = 1)
      ctx.fill();

      c.toBlob((b) => {
        if (!b) return resolve(new Uint8Array());
        const fr = new FileReader();
        fr.onloadend = () => resolve(new Uint8Array(fr.result as ArrayBuffer));
        fr.readAsArrayBuffer(b);
      }, 'image/png');
    });
  };

  // --- دالة تطبيق الماسك (للديناميك - تم الإصلاح هنا) ---
  const applyShapeMask = async (type: string, idx: number) => {
    if (!movie) return;
    const s = movie.sprites[idx];
    const dims = await getDimsByKey(s.imageKey);
    // نستخدم الأبعاد الأصلية للصورة
    const w = dims?.w || 500, h = dims?.h || 500;

    // نبني نسخة شفافة من الصورة بالألفا بناءً على شكل الماسك
    const base = document.createElement('canvas');
    base.width = w; base.height = h;
    const bctx = base.getContext('2d');
    if (!bctx) return;
    const srcBytes = movie.images[s.imageKey];
    const srcUrl = URL.createObjectURL(new Blob([srcBytes], { type: 'image/png' }));
    const srcImg = new Image();
    await new Promise<void>((res) => { srcImg.onload = () => res(); srcImg.onerror = () => res(); srcImg.src = srcUrl; });
    URL.revokeObjectURL(srcUrl);
    bctx.clearRect(0, 0, w, h);
    bctx.drawImage(srcImg, 0, 0, w, h);
    const srcData = bctx.getImageData(0, 0, w, h);

    // ارسم الماسك على كانفس مستقل
    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = w; maskCanvas.height = h;
    const mctx = maskCanvas.getContext('2d');
    if (!mctx) return;
    mctx.clearRect(0, 0, w, h);
    mctx.fillStyle = '#ffffff';
    mctx.beginPath();
    if (type === 'circle') {
      const r = Math.min(w, h) / 2;
      mctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
      mctx.fill();
    } else if (type === 'rect') {
      mctx.fillRect(0, 0, w, h);
    } else {
      // للأشكال المعقدة، استخدم مولّد الماسك الموجود ثم ارسمه
      const maskBytes = await createShapeMaskBytes(w, h, type);
      const imgUrl = URL.createObjectURL(new Blob([maskBytes], { type: 'image/png' }));
      const img = new Image();
      await new Promise<void>((res) => { img.onload = () => res(); img.onerror = () => res(); img.src = imgUrl; });
      mctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(imgUrl);
    }
    const maskData = mctx.getImageData(0, 0, w, h);

    // اكتب ألفا = ألفا الماسك (احتفاظ بالجزء الداخلي)
    for (let i = 0; i < srcData.data.length; i += 4) {
      srcData.data[i + 3] = maskData.data[i + 3];
    }
    bctx.putImageData(srcData, 0, 0);

    // حوّل للصيغة الثنائية وضعها في مفتاح جديد
    const dataUrl = base.toDataURL('image/png');
    const blob = await (await fetch(dataUrl)).blob();
    const ab = new Uint8Array(await blob.arrayBuffer());
    const newKey = `circ_${Date.now()}.png`;
    const newImages = { ...movie.images, [newKey]: ab };
    const newSprites = [...movie.sprites];
    newSprites[idx] = { ...s, imageKey: newKey };
    setMovie({ ...movie, images: newImages, sprites: newSprites });
    incEdit();
    showToast(`✅ تم إنشاء نسخة شفافة (${type}) وتعيينها لهذه الطبقة`);
  };

  const applyShapeMaskDuplicate = async (type: string, idx: number) => {
    if (!movie) return;
    const s = movie.sprites[idx];
    const dims = await getDimsByKey(s.imageKey);
    const w = dims?.w || 500, h = dims?.h || 500;
    const base = document.createElement('canvas');
    base.width = w; base.height = h;
    const bctx = base.getContext('2d');
    if (!bctx) return;
    const srcBytes = movie.images[s.imageKey];
    const srcUrl = URL.createObjectURL(new Blob([srcBytes], { type: 'image/png' }));
    const srcImg = new Image();
    await new Promise<void>((res) => { srcImg.onload = () => res(); srcImg.onerror = () => res(); srcImg.src = srcUrl; });
    URL.revokeObjectURL(srcUrl);
    bctx.clearRect(0, 0, w, h);
    bctx.drawImage(srcImg, 0, 0, w, h);
    const srcData = bctx.getImageData(0, 0, w, h);
    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = w; maskCanvas.height = h;
    const mctx = maskCanvas.getContext('2d');
    if (!mctx) return;
    mctx.clearRect(0, 0, w, h);
    mctx.fillStyle = '#ffffff';
    mctx.beginPath();
    if (type === 'circle') {
      const r = Math.min(w, h) / 2;
      mctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
      mctx.fill();
    } else if (type === 'rect') {
      mctx.fillRect(0, 0, w, h);
    } else {
      const maskBytes = await createShapeMaskBytes(w, h, type);
      const imgUrl = URL.createObjectURL(new Blob([maskBytes], { type: 'image/png' }));
      const img = new Image();
      await new Promise<void>((res) => { img.onload = () => res(); img.onerror = () => res(); img.src = imgUrl; });
      mctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(imgUrl);
    }
    const maskData = mctx.getImageData(0, 0, w, h);
    for (let i = 0; i < srcData.data.length; i += 4) {
      srcData.data[i + 3] = maskData.data[i + 3];
    }
    bctx.putImageData(srcData, 0, 0);
    const dataUrl = base.toDataURL('image/png');
    const blob = await (await fetch(dataUrl)).blob();
    const ab = new Uint8Array(await blob.arrayBuffer());
    const newKey = `circ_${Date.now()}.png`;
    const newImages = { ...movie.images, [newKey]: ab };
    const newSprites = [...movie.sprites];
    const newSprite = JSON.parse(JSON.stringify(s));
    newSprite.imageKey = newKey;
    delete newSprite.matteKey;
    newSprites.splice(idx + 1, 0, newSprite);
    setMovie({ ...movie, images: newImages, sprites: newSprites });
    setSelectedIdx(idx + 1);
    incEdit();
    showToast(`✅ تم استنساخ الطبقة وإنشاء نسخة شفافة (${type})`);
  };
  const addTextLayer = async () => {
    if (!movie) return;
    const text = prompt('النص');
    if (!text) return;
    const wStr = prompt('العرض بالبكسل', '300');
    const hStr = prompt('الارتفاع بالبكسل', '120');
    const fsStr = prompt('حجم الخط', '64');
    const enable3D = (prompt('تفعيل تأثير ثلاثي الأبعاد؟ (y/n)', 'y') || 'y').toLowerCase().startsWith('y');
    const w = Math.max(10, parseInt(wStr || '300', 10) || 300);
    const h = Math.max(10, parseInt(hStr || '120', 10) || 120);
    const fs = Math.max(8, parseInt(fsStr || '64', 10) || 64);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.font = `900 ${fs}px sans-serif`;
    if (enable3D) {
      const depth = Math.max(4, Math.floor(fs / 12));
      for (let i = depth; i >= 1; i--) {
        ctx.fillStyle = `rgba(0,0,0,${0.08 + (i / (depth * 10))})`;
        ctx.fillText(text, w / 2 + i, h / 2 + i);
      }
      const grad = ctx.createLinearGradient(0, h * 0.2, 0, h * 0.8);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(1, '#d0d4ff');
      ctx.fillStyle = grad;
      ctx.fillText(text, w / 2, h / 2);
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = Math.max(1, Math.floor(fs / 24));
      ctx.strokeText(text, w / 2, h / 2);
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.fillText(text, w / 2, h / 2);
    }
    const blob: Blob | null = await new Promise((res) => c.toBlob(res, 'image/png'));
    if (!blob) return;
    const buffer = new Uint8Array(await blob.arrayBuffer());
    const newKey = `text_${Date.now()}`;
    const newImages = { ...movie.images, [newKey]: buffer };
    const defaultFrame = {
      alpha: 1.0,
      layout: { x: 0, y: 0, width: w, height: h },
      transform: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 }
    };
    const newSprite: any = {
      imageKey: newKey,
      frames: new Array(movie.params.frames).fill(null).map(() => ({ ...defaultFrame }))
    };
    newSprite._createdAt = Date.now();
    setMovie({ ...movie, images: newImages, sprites: [newSprite, ...movie.sprites] });
    setSelectedIdx(0);
    showToast("تمت إضافة نص");
    incEdit();
  };

  const onItemDragStart = (idx: number) => {
    dragIndexRef.current = idx;
  };
  const onItemDrop = (idx: number) => {
    if (!movie) return;
    const from = dragIndexRef.current;
    dragIndexRef.current = null;
    if (from === null || from === idx) return;
    const arr = [...movie.sprites];
    const [moved] = arr.splice(from, 1);
    arr.splice(idx, 0, moved);
    setMovie({ ...movie, sprites: arr });
    setSelectedIdx(idx);
    incEdit();
  };

  const onCanvasMouseDown = (e: React.MouseEvent) => {
    if (!movie || selectedIdx === null) return;
    isDraggingCanvasRef.current = true;
    lastMouseRef.current = { x: e.clientX, y: e.clientY };
    window.addEventListener('mousemove', onCanvasMouseMove as any);
    window.addEventListener('mouseup', onCanvasMouseUp as any, { once: true });
  };
  const onCanvasMouseMove = (e: MouseEvent) => {
    if (!movie || selectedIdx === null || !isDraggingCanvasRef.current || !lastMouseRef.current) return;
    const dx = e.clientX - lastMouseRef.current.x;
    const dy = e.clientY - lastMouseRef.current.y;
    lastMouseRef.current = { x: e.clientX, y: e.clientY };
    const root = containerRef.current;
    const canvas = root?.querySelector('canvas') as HTMLCanvasElement | null;
    const cw = canvas?.clientWidth || 1;
    const ch = canvas?.clientHeight || 1;
    const vx = movie.params.viewBoxWidth || cw;
    const vy = movie.params.viewBoxHeight || ch;
    const ux = vx / cw;
    const uy = vy / ch;
    pendingMoveRef.current.dx += dx * ux;
    pendingMoveRef.current.dy += dy * uy;
    if (rafRef.current == null) {
      rafRef.current = requestAnimationFrame(() => {
        const { dx, dy } = pendingMoveRef.current;
        pendingMoveRef.current = { dx: 0, dy: 0 };
        rafRef.current = null;
        if (dx !== 0 || dy !== 0) moveLayer(dx, dy);
      });
    }
  };
  const onCanvasMouseUp = () => {
    isDraggingCanvasRef.current = false;
    lastMouseRef.current = null;
    window.removeEventListener('mousemove', onCanvasMouseMove as any);
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      pendingMoveRef.current = { dx: 0, dy: 0 };
    }
  };

  const exportPNG11 = () => {
    const root = containerRef.current;
    if (!root) return;
    const canvas = root.querySelector('canvas') as HTMLCanvasElement | null;
    if (!canvas) return;
    const w = canvas.width;
    const h = canvas.height;
    const size = Math.max(w, h);
    const out = document.createElement('canvas');
    out.width = size; out.height = size;
    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(canvas, (size - w) / 2, (size - h) / 2);
    out.toBlob(b => {
      if (!b) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(b);
      a.download = 'svga_preview.png';
      a.click();
    });
  };

  const exportFinalSVGA = async () => {
    if (!movie) return;
    // التأكد من تضمين مفاتيح الماسك
    const allUsedKeys = new Set<string>();
    movie.sprites.forEach(s => {
       if (s.imageKey) allUsedKeys.add(s.imageKey);
       if (s.matteKey) allUsedKeys.add(s.matteKey);
    });

    const finalImages: Record<string, Uint8Array> = {};
    for (const key of Array.from(allUsedKeys)) {
      if (movie.images[key]) {
        finalImages[key] = movie.images[key];
      }
    }
    const movieToExport = { ...movie, images: finalImages };
    const blob = await encodeSVGA(finalizeSVGAForExport(movieToExport));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `mido_edit_masked_${Date.now()}.svga`;
    a.click();
    onComplete?.();
  };

  const getPreviewBlob = async (): Promise<Blob | null> => {
    const root = containerRef.current;
    if (!root) return null;
    const canvas = root.querySelector('canvas') as HTMLCanvasElement | null;
    if (!canvas) return null;
    const w = canvas.width;
    const h = canvas.height;
    const size = Math.max(w, h);
    const out = document.createElement('canvas');
    out.width = size; out.height = size;
    const ctx = out.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(canvas, (size - w) / 2, (size - h) / 2);
    const b: Blob | null = await new Promise(resolve => out.toBlob(resolve));
    return b;
  };

  const publishToStore = async () => {
    if (!movie || !canPublish) return;
    if (!publishName || publishPrice === 0 || !selectedCategoryId) {
       showToast("يرجى ملء جميع البيانات");
       return;
    }
    try {
      setShowPublishModal(false); // إغلاق النافذة
      const svgaBlob = await encodeSVGA(finalizeSVGAForExport(movie));
      const previewBlob = await getPreviewBlob();
      const svgaRes = await apiService.uploadFile(svgaBlob, 'mido_products', `mido_edit_${Date.now()}.svga`);
      let imgUrl = '';
      if (previewBlob) {
        const imgRes = await apiService.uploadFile(previewBlob, 'mido_thumbnails', `mido_preview_${Date.now()}.png`);
        imgUrl = imgRes?.secure_url || '';
      }
      const catId = selectedCategoryId || '';
      if (!catId) { alert('اختر القسم أولاً'); return; }
      const product = {
        id: 'prod_' + Date.now(),
        name: publishName,
        price: publishPrice,
        type: publishType,
        categoryId: catId,
        fileUrl: svgaRes.secure_url,
        imageUrl: imgUrl,
        createdAt: Date.now()
      } as any;
      await apiService.addProduct(product);
      showToast('تمت إضافة الملف إلى المتجر');
    } catch (e: any) {
      alert(e?.message || 'تعذر إضافة الملف إلى المتجر');
    }
  };

  // Desktop Keyboard Shortcuts
  useEffect(() => {
    const handleShortcuts = (e: KeyboardEvent) => {
      // Don't trigger if user is typing in an input/textarea
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName)) return;
      
      if (selectedIdx === null) return;

      switch(e.key.toLowerCase()) {
        case 'arrowup':
          e.preventDefault();
          moveLayer(0, -1);
          break;
        case 'arrowdown':
          e.preventDefault();
          moveLayer(0, 1);
          break;
        case 'arrowleft':
          e.preventDefault();
          moveLayer(-1, 0);
          break;
        case 'arrowright':
          e.preventDefault();
          moveLayer(1, 0);
          break;
        case 'delete':
        case 'backspace':
          if (confirm('هل أنت متأكد من حذف هذه الطبقة؟')) deleteLayer(selectedIdx);
          break;
        case 'd':
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            duplicateLayer(selectedIdx);
          }
          break;
        case 'c':
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            copyEffect(selectedIdx);
          }
          break;
        case 'v':
          if ((e.ctrlKey || e.metaKey) && clipboard) {
            e.preventDefault();
            pasteEffect(selectedIdx);
          }
          break;
      }
    };

    window.addEventListener('keydown', handleShortcuts);
    return () => window.removeEventListener('keydown', handleShortcuts);
  }, [selectedIdx, clipboard, movie]);

  return (
    <div 
      className="h-[calc(100vh-80px)] w-full flex flex-col sm:flex-row bg-[#05070a] text-right overflow-hidden relative" 
      dir="rtl"
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const files = e.dataTransfer.files;
        if (files && files.length > 0) {
          const file = files[0];
          if (file.name.toLowerCase().endsWith('.svga')) {
            loadFromLocalFile(file);
          } else if (file.type.startsWith('image/')) {
            // If we have a movie, we can replace or add frames
            showToast("تم سحب صورة - يمكنك استبدالها في طبقة أو استخدام تجميع الإطارات");
          }
        }
      }}
    >

      {/* Sidebar (Layers Manager) */}
      <aside className="w-full sm:w-[280px] md:w-[350px] glass border-l sm:border-white/5 bg-[#0d1117]/98 flex flex-col shadow-2xl z-30 h-[40vh] sm:h-full shrink-0">
        <div
          className="p-4 sm:p-6 border-b border-white/5 space-y-4 shrink-0 bg-black/20"
          onDragOver={(e) => { e.preventDefault(); }}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f && f.name.toLowerCase().endsWith('.svga')) {
              handleLoadSvgaFile(f);
            }
          }}
        >
            <div className="flex justify-between items-center">
            <div>
              <h3 className="text-xl font-black text-white italic tracking-tight uppercase">مدير الطبقات</h3>
              <p className="text-[9px] text-blue-500 font-bold uppercase tracking-widest mt-1">اسحب وأسقط ملف SVGA هنا</p>
            </div>
            <div className="flex gap-2">
              {canPublish && (
                <button onClick={() => setShowPublishModal(true)} className="p-3 bg-emerald-600 rounded-xl cursor-pointer hover:bg-emerald-500 transition-all shadow-lg active:scale-90 text-white text-sm" title="إضافة إلى المتجر tooty_mido">➕</button>
              )}
              <label className="p-3 bg-blue-600 rounded-xl cursor-pointer hover:bg-blue-500 transition-all shadow-lg active:scale-90">
                <span className="text-sm">📂</span>
                <input type="file" accept=".svga" onChange={handleFile} className="hidden" />
              </label>
              <label className="p-3 bg-green-600 rounded-xl cursor-pointer hover:bg-green-500 transition-all shadow-lg active:scale-90">
                <span className="text-sm">➕</span>
                <input type="file" accept="image/*" onChange={addNewLayer} className="hidden" />
              </label>
              <button onClick={addTextLayer} className="p-3 bg-purple-600 rounded-xl cursor-pointer hover:bg-purple-500 transition-all shadow-lg active:scale-90 text-white text-sm">✎</button>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 no-scrollbar bg-black/10 custom-scroll">
          {movie?.sprites.map((s, i) => (
            <div
              key={i}
              onClick={() => setSelectedIdx(i)}
              onMouseEnter={() => setHoveredIdx(i)}
              onMouseLeave={() => setHoveredIdx(null)}
              draggable
              onDragStart={() => onItemDragStart(i)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => onItemDrop(i)}
              className={`relative p-4 rounded-[1.8rem] border transition-all flex items-center gap-5 cursor-pointer group ${selectedIdx === i ? 'border-blue-500 bg-blue-500/15 shadow-[0_0_30px_rgba(31,111,235,0.1)] scale-[1.02]' : 'border-white/5 bg-black/40 hover:bg-white/5 hover:scale-[1.01]'}`}
            >
              <button
                onClick={(e) => { e.stopPropagation(); setShowInfoIdx(i); }}
                className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/40 border border-white/10 text-white text-[12px] font-black hover:bg-black/60 hover:border-blue-500/40 transition-all flex items-center justify-center"
                title="تفاصيل"
              >?</button>
              <div className="relative w-14 h-14 bg-black rounded-2xl border border-white/5 flex items-center justify-center overflow-hidden shrink-0 shadow-inner group-hover:border-white/20 transition-all">
                <button
                  onClick={(e) => { e.stopPropagation(); openImageEditor(i); }}
                  className="absolute top-1 left-1 w-6 h-6 rounded-md bg-white/10 border border-white/20 text-white text-[10px] hover:bg-white/20 transition-all flex items-center justify-center z-10"
                  title="تحرير الصورة"
                >✏️</button>
                {movie.images[s.imageKey] && (() => {
                  const imgUrl = URL.createObjectURL(new Blob([movie.images[s.imageKey]], { type: 'image/png' }));
                  // هنا نعرض الماسك فقط للمعاينة داخل المحرر
                  const maskUrl = s.matteKey && movie.images[s.matteKey] ? URL.createObjectURL(new Blob([movie.images[s.matteKey]], { type: 'image/png' })) : null;
                  const style: React.CSSProperties = maskUrl ? {
                    WebkitMaskImage: `url(${maskUrl})`,
                    maskImage: `url(${maskUrl})`,
                    WebkitMaskRepeat: 'no-repeat',
                    maskRepeat: 'no-repeat',
                    WebkitMaskPosition: 'center',
                    maskPosition: 'center',
                    WebkitMaskSize: 'contain',
                    maskSize: 'contain'
                  } : {};
                  return (
                    <div style={style} className="w-full h-full flex items-center justify-center">
                      <img
                        src={imgUrl}
                        className="max-w-[85%] max-h-[85%] object-contain pointer-events-none"
                        alt=""
                      />
                    </div>
                  );
                })()}
                {s.matteKey && movie.images[s.matteKey] && (
                  <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full border-2 border-[#0d1117] bg-green-500 z-10 flex items-center justify-center overflow-hidden shadow-sm" title="طبقة ماسك نشطة">
                     <span className="text-[8px]">🎭</span>
                  </div>
                )}
              </div>
              <div className="flex-1 min-w-0">
                {selectedIdx === i ? (
                  <input
                    className="w-full text-[10px] font-mono text-white font-black tracking-tight uppercase bg-white/5 border border-white/10 rounded-lg px-2 py-1 outline-none"
                    value={s.imageKey}
                    onChange={(ev) => renameImageKey(i, ev.target.value)}
                  />
                ) : (
                  <div className="text-[10px] font-mono text-white truncate font-black tracking-tight uppercase">
                    {s.imageKey}
                  </div>
                )}
                <div className="text-[9px] text-gray-500 font-black mt-1 italic opacity-60">
                  {layerDims[i] ? `W: ${layerDims[i]?.w}px H: ${layerDims[i]?.h}px` : `ID: ${i}`}
                  {s.matteKey && (
                    <div className="flex items-center gap-1 mt-1 text-green-400 bg-green-400/10 px-2 py-1 rounded w-fit border border-green-400/20">
                      <span>🎭</span>
                      <span>ماسك مفعل</span>
                    </div>
                  )}
                </div>
              </div>
              {selectedIdx === i && (
                <div className="flex flex-col gap-1">
                  <div className="flex gap-1">
                    <button onClick={(e) => { e.stopPropagation(); changeLayerOrder('up'); }} className="w-6 h-6 rounded bg-white/5 hover:bg-blue-600 text-[10px] flex items-center justify-center transition-all" title="رفع">🔼</button>
                    <button onClick={(e) => { e.stopPropagation(); changeLayerOrder('down'); }} className="w-6 h-6 rounded bg-white/5 hover:bg-blue-600 text-[10px] flex items-center justify-center transition-all" title="خفض">🔽</button>
                  </div>
                  <label className="text-[9px] bg-blue-600 text-white px-2 py-1 rounded-lg font-black hover:bg-blue-500 cursor-pointer transition-all active:scale-95 text-center">
                    استبدال
                    <input type="file" accept="image/*" onChange={replaceImage} className="hidden" />
                  </label>
                  <button onClick={(e) => { e.stopPropagation(); saveSelectedLayerImage(); }} className="text-[9px] bg-white/5 text-white px-2 py-1 rounded-lg font-black hover:bg-white/10 transition-all active:scale-95 text-center">حفظ الصورة</button>
                </div>
              )}
            </div>
          ))}
          {!movie && (
            <div className="flex flex-col items-center justify-center py-24 text-center space-y-5 opacity-40">
              <span className="text-5xl animate-bounce">📁</span>
              <div className="text-gray-400 font-black italic uppercase text-[11px] tracking-[4px]">ارفع ملف SVGA للبدء</div>
            </div>
          )}
        </div>

        <div className="p-6 bg-black/60 border-t border-white/5 space-y-3 shrink-0">
          {movie && (
            <>
              <button onClick={exportFinalSVGA} className="w-full py-5 bg-blue-600 hover:bg-blue-500 rounded-2xl font-black text-sm shadow-2xl transition-all shadow-blue-600/30 flex items-center justify-center gap-2 active:scale-95">
                🚀 تصدير الملف النهائي (مع الماسك)
              </button>
              <button onClick={exportAEZip} className="w-full py-4 bg-purple-600 hover:bg-purple-500 rounded-2xl font-black text-sm shadow-2xl transition-all shadow-purple-600/30 flex items-center justify-center gap-2 active:scale-95 mt-2">
                📦 تصدير AE (Pro)
              </button>
              
              {/* زر النشر الجديد المختصر */}
              {canPublish && (
                <button onClick={() => setShowPublishModal(true)} className="w-full py-4 bg-emerald-600 hover:bg-emerald-500 rounded-2xl font-black text-sm shadow-2xl transition-all shadow-emerald-600/30 flex items-center justify-center gap-2 active:scale-95">
                  🛒 نشر إلى المتجر
                </button>
              )}

              <button onClick={exportPNG11} className="w-full py-3 bg-white/5 hover:bg-white/10 text-white rounded-2xl font-black text-[10px] border border-white/5 transition-all">تصدير صورة PNG</button>
            </>
          )}
        </div>
      </aside>

      {/* Main Workspace Area */}
      <main className="flex-1 flex flex-col overflow-hidden relative bg-[#05070a] h-full">
        {trialBanner && (
          <div className="bg-blue-600/10 border-b border-blue-500/20 py-2 px-6 flex justify-center items-center gap-3 shrink-0 z-50">
            <span className="text-blue-500 animate-pulse">⏳</span>
            <span className="text-[10px] font-black text-blue-400 uppercase tracking-widest">
              يتبقى {trialBanner}
            </span>
          </div>
        )}

        <div className="flex-1 relative flex items-center justify-center p-4 sm:p-6 lg:p-12 bg-black/20 overflow-hidden">
          <div className="w-full h-full glass rounded-[4rem] ring-1 ring-white/10 bg-[#0d1117]/60 shadow-2xl relative overflow-hidden flex items-center justify-center">
            <div
              ref={containerRef}
              className="w-full h-full flex items-center justify-center svga-mount-point-container"
              style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            />
            {selectedIdx !== null && (
              <div
                className="absolute inset-0 cursor-move"
                onMouseDown={onCanvasMouseDown}
                style={{ zIndex: 5 }}
              />
            )}
            {!movie && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0d1117]/80 z-10 space-y-4">
                <div className="w-16 h-16 bg-white/5 rounded-2xl flex items-center justify-center text-3xl animate-bounce shadow-xl">✏️</div>
                <div className="text-gray-500 font-black italic uppercase tracking-widest text-[10px]">MIDO STUDIO ENGINE...</div>
              </div>
            )}
          </div>
        </div>

        {/* Floating Controls Overlay - Mobile & Tablet/Small Laptop */}
        {selectedIdx !== null && (
          <div className="absolute bottom-8 left-1/2 -translate-x-1/2 z-40 pointer-events-none w-full px-6 flex justify-center animate-in slide-in-from-bottom-10 lg:hidden">
            <div className="glass p-5 rounded-[2.5rem] ring-1 ring-white/10 bg-[#0d1117]/95 shadow-[0_0_50px_rgba(0,0,0,0.5)] flex flex-wrap items-center justify-center gap-6 md:gap-10 backdrop-blur-3xl pointer-events-auto border border-blue-500/10 max-w-fit">
              <div className="flex flex-col items-center gap-1">
                <span className="text-[7px] font-black text-gray-500 uppercase tracking-tighter">التحريك</span>
                <div className="grid grid-cols-3 gap-1">
                  <div />
                  <button onClick={() => moveLayer(0, -1)} className="tool-btn small">↑</button>
                  <div />
                  <button onClick={() => moveLayer(-1, 0)} className="tool-btn small">←</button>
                  <button onClick={() => moveLayer(0, 1)} className="tool-btn small">↓</button>
                  <button onClick={() => moveLayer(1, 0)} className="tool-btn small">→</button>
                </div>
              </div>
              <div className="h-10 w-px bg-white/5 hidden md:block" />
              <div className="flex flex-col items-center gap-2">
                <span className="text-[7px] font-black text-green-500 uppercase tracking-tighter">ماسك (Track Matte)</span>
                <div className="flex gap-1 flex-wrap justify-center w-44">
                  <button onClick={() => applyShapeMask('circle', selectedIdx!)} className="tool-btn small bg-green-900/40 border-green-500/30" title="دائري (يعمل مع الصور المتغيرة)">⚪</button>
                  <button onClick={() => applyShapeMask('rect', selectedIdx!)} className="tool-btn small bg-green-900/40 border-green-500/30" title="مستطيل">⬜</button>
                  <button onClick={() => applyShapeMask('heart', selectedIdx!)} className="tool-btn small bg-green-900/40 border-green-500/30" title="قلب">❤️</button>
                  <button onClick={() => applyShapeMask('polygon', selectedIdx!)} className="tool-btn small bg-green-900/40 border-green-500/30" title="مضلع">🔷</button>
                  <button onClick={() => applyShapeMaskDuplicate('circle', selectedIdx!)} className="tool-btn small bg-blue-900/40 border-blue-500/30" title="استنساخ + ماسك دائري">➕⚪</button>
                  <button onClick={bakeActiveMaskIntoImage} className="tool-btn small bg-amber-900/40 border-amber-500/30" title="تثبيت الماسك داخل الصورة">📌</button>
                  <button onClick={() => {
                    if (!movie) return;
                    const newSprites = [...movie.sprites];
                    delete newSprites[selectedIdx!].matteKey;
                    setMovie({ ...movie, sprites: newSprites });
                    showToast("تم إزالة الماسك");
                  }} className="tool-btn small bg-red-900/40 border-red-500/30" title="إزالة الماسك">❌</button>
                </div>
              </div>
              <div className="h-10 w-px bg-white/5 hidden md:block" />
              <div className="flex flex-col items-center gap-2 opacity-60 hover:opacity-100 transition-opacity">
                <span className="text-[7px] font-black text-gray-500 uppercase tracking-tighter">قص (صورة فقط)</span>
                <div className="flex gap-1">
                  <button onClick={() => cropLayer('circle')} className="tool-btn small" title="دائري">🔵</button>
                  <button onClick={() => cropLayer('heart')} className="tool-btn small" title="قلب">❤️</button>
                </div>
              </div>
              <div className="h-10 w-px bg-white/5 hidden md:block" />
              <div className="flex flex-col items-center gap-2">
                <span className="text-[7px] font-black text-gray-500 uppercase tracking-tighter">السرعة</span>
                <div className="flex items-center gap-2">
                  <button onClick={() => setMovieFps((movie?.params.fps || 24) - 1)} className="tool-btn small">-</button>
                  <input type="range" min={1} max={120} value={movie?.params.fps || 24} onChange={(e) => setMovieFps(parseInt(e.target.value, 10) || 24)} className="w-40" />
                  <button onClick={() => setMovieFps((movie?.params.fps || 24) + 1)} className="tool-btn small">+</button>
                  <div className="text-[10px] text-gray-400 font-black w-10 text-center">{movie?.params.fps || 24}</div>
                </div>
              </div>
              <div className="h-10 w-px bg-white/5 hidden md:block" />
              <div className="flex flex-col items-center gap-2">
                <span className="text-[7px] font-black text-gray-500 uppercase tracking-tighter">اللون</span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={movie ? (tintByKey[movie.sprites[selectedIdx].imageKey] || '#ffffff') : '#ffffff'}
                    onChange={(e) => setSelectedLayerTint(e.target.value)}
                    className="w-8 h-8 rounded-md border border-white/10 bg-transparent p-0"
                  />
                  <button onClick={resetSelectedLayerTint} className="action-pill bg-white/5 text-gray-300">إعادة</button>
                </div>
              </div>
              <div className="h-10 w-px bg-white/5 hidden md:block" />
              <div className="flex flex-wrap justify-center gap-2">
                <button onClick={() => duplicateLayer(selectedIdx)} className="action-pill bg-purple-600/10 text-purple-400">استنساخ</button>
                <button onClick={() => deleteLayer(selectedIdx)} className="action-pill bg-red-600/10 text-red-500">حذف</button>
                <button onClick={() => copyEffect(selectedIdx)} className="action-pill bg-white/5 text-gray-400">نسخ حركة</button>
                <button onClick={() => pasteEffect(selectedIdx)} disabled={!clipboard} className="action-pill bg-green-600/10 text-green-500 disabled:opacity-20">لصق حركة</button>
                <button onClick={() => setShowFramesModal(true)} className="action-pill bg-blue-600/10 text-blue-400">🖼️ تجميع إطارات</button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Properties Sidebar - Large Desktop Only */}
      <aside className="hidden lg:flex w-[320px] glass border-r border-white/5 bg-[#0d1117]/98 flex-col shadow-2xl z-30 h-full shrink-0 overflow-y-auto custom-scroll">
        <div className="p-6 border-b border-white/5 bg-black/20">
          <h3 className="text-lg font-black text-white italic tracking-tight uppercase">الخصائص والأدوات</h3>
          <p className="text-[9px] text-blue-500 font-bold uppercase tracking-widest mt-1">تعديل الطبقة المختارة</p>
        </div>

        {selectedIdx !== null ? (
          <div className="p-6 space-y-8">
            {/* Movement Section */}
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">التحريك والموضع</span>
                <span className="text-[9px] text-blue-500">Arrows</span>
              </div>
              <div className="flex justify-center">
                <div className="grid grid-cols-3 gap-2">
                  <div />
                  <button onClick={() => moveLayer(0, -1)} className="tool-btn lg:w-12 lg:h-12">↑</button>
                  <div />
                  <button onClick={() => moveLayer(-1, 0)} className="tool-btn lg:w-12 lg:h-12">←</button>
                  <button onClick={() => moveLayer(0, 1)} className="tool-btn lg:w-12 lg:h-12">↓</button>
                  <button onClick={() => moveLayer(1, 0)} className="tool-btn lg:w-12 lg:h-12">→</button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 mt-4">
                <button onClick={() => scaleLayer(1.1)} className="action-pill bg-white/5 text-white text-[10px]">تكبير +10%</button>
                <button onClick={() => scaleLayer(0.9)} className="action-pill bg-white/5 text-white text-[10px]">تصغير -10%</button>
              </div>
            </div>

            <div className="h-px bg-white/5" />

            {/* Mask Section */}
            <div className="space-y-4">
              <span className="text-[10px] font-black text-green-500 uppercase tracking-widest">ماسك (Track Matte)</span>
              <div className="grid grid-cols-4 gap-2">
                <button onClick={() => applyShapeMask('circle', selectedIdx!)} className="tool-btn small bg-green-900/20 border-green-500/20" title="دائري">⚪</button>
                <button onClick={() => applyShapeMask('rect', selectedIdx!)} className="tool-btn small bg-green-900/20 border-green-500/20" title="مستطيل">⬜</button>
                <button onClick={() => applyShapeMask('heart', selectedIdx!)} className="tool-btn small bg-green-900/20 border-green-500/20" title="قلب">❤️</button>
                <button onClick={() => applyShapeMask('polygon', selectedIdx!)} className="tool-btn small bg-green-900/20 border-green-500/20" title="مضلع">🔷</button>
              </div>
              <div className="space-y-2">
                <button onClick={() => applyShapeMaskDuplicate('circle', selectedIdx!)} className="w-full action-pill bg-blue-600/10 text-blue-400 text-center">استنساخ + ماسك دائري</button>
                <button onClick={bakeActiveMaskIntoImage} className="w-full action-pill bg-amber-600/10 text-amber-400 text-center">تثبيت الماسك نهائياً</button>
                <button onClick={() => {
                  if (!movie) return;
                  const newSprites = [...movie.sprites];
                  delete newSprites[selectedIdx!].matteKey;
                  setMovie({ ...movie, sprites: newSprites });
                  showToast("تم إزالة الماسك");
                }} className="w-full action-pill bg-red-600/10 text-red-500 text-center text-[9px]">إزالة الماسك الحالي</button>
              </div>
            </div>

            <div className="h-px bg-white/5" />

            {/* Speed & Color */}
            <div className="space-y-6">
              <div className="space-y-3">
                <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest block">سرعة العرض (FPS)</span>
                <div className="flex items-center gap-3">
                  <input type="range" min={1} max={120} value={movie?.params.fps || 24} onChange={(e) => setMovieFps(parseInt(e.target.value, 10) || 24)} className="flex-1" />
                  <span className="text-xs font-mono text-blue-400 w-8">{movie?.params.fps || 24}</span>
                </div>
              </div>

              <div className="space-y-3">
                <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest block">تغيير اللون (Tint)</span>
                <div className="flex items-center gap-3">
                  <input
                    type="color"
                    value={movie ? (tintByKey[movie.sprites[selectedIdx].imageKey] || '#ffffff') : '#ffffff'}
                    onChange={(e) => setSelectedLayerTint(e.target.value)}
                    className="w-10 h-10 rounded-xl border border-white/10 bg-transparent p-0 cursor-pointer"
                  />
                  <button onClick={resetSelectedLayerTint} className="flex-1 action-pill bg-white/5 text-gray-300">إعادة اللون الأصلي</button>
                </div>
              </div>
            </div>

            <div className="h-px bg-white/5" />

            {/* General Actions */}
            <div className="space-y-3">
              <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest block">عمليات سريعة</span>
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => duplicateLayer(selectedIdx)} className="action-pill bg-purple-600/10 text-purple-400">استنساخ</button>
                <button onClick={() => deleteLayer(selectedIdx)} className="action-pill bg-red-600/10 text-red-500">حذف</button>
                <button onClick={() => copyEffect(selectedIdx)} className="action-pill bg-white/5 text-gray-400">نسخ حركة</button>
                <button onClick={() => pasteEffect(selectedIdx)} disabled={!clipboard} className="action-pill bg-green-600/10 text-green-500 disabled:opacity-20">لصق حركة</button>
              </div>
              <button onClick={() => setShowFramesModal(true)} className="w-full py-3 bg-blue-600/10 text-blue-400 rounded-xl font-black text-[10px] border border-blue-500/20 mt-2">🖼️ تجميع إطارات جديدة</button>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-10 text-center opacity-30 space-y-4">
            <span className="text-4xl">🖱️</span>
            <p className="text-[10px] font-black uppercase tracking-widest leading-relaxed">اختر طبقة من القائمة<br/>لتعديل خصائصها هنا</p>
          </div>
        )}
      </aside>

      {/* نافذة النشر المنبثقة (Popup) */}
      {showPublishModal && (
        <div className="fixed inset-0 z-[200] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
          <div className="glass w-full max-w-md bg-[#0d1117] border border-white/10 rounded-3xl p-8 shadow-2xl relative">
             <button onClick={() => setShowPublishModal(false)} className="absolute top-4 right-4 text-gray-500 hover:text-white transition-colors">✕</button>
             <h3 className="text-xl font-black text-white mb-6 text-center">نشر الملف إلى المتجر</h3>
             
             <div className="space-y-4">
               <div>
                  <label className="text-[10px] text-gray-400 font-bold block mb-2 uppercase">اسم المنتج</label>
                  <input
                    type="text"
                    value={publishName}
                    onChange={(e) => setPublishName(e.target.value)}
                    placeholder="اسم المنتج"
                    className="w-full py-3 bg-white/5 text-white rounded-xl font-bold text-sm border border-white/10 px-4 focus:border-blue-500 outline-none transition-all"
                  />
               </div>
               
               <div>
                  <label className="text-[10px] text-gray-400 font-bold block mb-2 uppercase">السعر ($)</label>
                  <input
                    type="number"
                    value={publishPrice}
                    onChange={(e) => setPublishPrice(Number(e.target.value))}
                    placeholder="0.00"
                    className="w-full py-3 bg-white/5 text-white rounded-xl font-bold text-sm border border-white/10 px-4 focus:border-blue-500 outline-none transition-all"
                  />
               </div>

               <div>
                  <label className="text-[10px] text-gray-400 font-bold block mb-2 uppercase">النوع</label>
                  <select
                    value={publishType}
                    onChange={(e) => setPublishType(e.target.value as any)}
                    className="w-full py-3 bg-white/5 text-white rounded-xl font-bold text-sm border border-white/10 px-4 outline-none"
                  >
                    <option value="svga">SVGA Standard</option>
                    <option value="1.1">SBS 1.1</option>
                    <option value="0.5">Transparent 0.5</option>
                  </select>
               </div>

               <div>
                  <label className="text-[10px] text-gray-400 font-bold block mb-2 uppercase">القسم</label>
                  <select
                    value={selectedCategoryId}
                    onChange={(e) => setSelectedCategoryId(e.target.value)}
                    className="w-full py-3 bg-white/5 text-white rounded-xl font-bold text-sm border border-white/10 px-4 outline-none"
                  >
                    {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
               </div>

               <button onClick={publishToStore} className="w-full py-4 mt-4 bg-blue-600 hover:bg-blue-500 rounded-xl font-black text-sm shadow-xl transition-all active:scale-95 flex justify-center items-center gap-2">
                 <span>🚀</span>
                 <span>نشر الآن</span>
               </button>
             </div>
          </div>
        </div>
      )}

      {showImageEditor.open && showImageEditor.idx !== null && (
        <div className="fixed inset-0 z-[210] bg-black/80 backdrop-blur-sm flex items-center justify-center p-6">
          <div className="glass w-full max-w-3xl rounded-3xl border border-white/10 bg-[#0d1117]/95 p-6 shadow-2xl relative">
            <button onClick={() => setShowImageEditor({ open: false, idx: null })} className="absolute top-4 right-4 tool-btn small">✕</button>
            <div className="flex flex-col md:flex-row gap-6">
              <div className="flex-1 overflow-auto border border-white/10 rounded-xl bg-black">
                <canvas
                  ref={editorCanvasRef}
                  className="w-full h-full max-h-[60vh] object-contain"
                  onClick={(e) => {
                    const c = editorCanvasRef.current;
                    if (!c) return;
                    const r = c.getBoundingClientRect();
                    const x = Math.round(((e.clientX - r.left) / r.width) * c.width);
                    const y = Math.round(((e.clientY - r.top) / r.height) * c.height);
                    setEditorCenter({ x, y });
                  }}
                />
              </div>
              <div className="w-full md:w-64 space-y-4">
                <div>
                  <div className="text-[10px] text-gray-400 font-bold mb-2 uppercase">المركز X</div>
                  <input type="number" className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm"
                         value={editorCenter.x} onChange={(e) => setEditorCenter({ ...editorCenter, x: parseInt(e.target.value || '0', 10) })} />
                </div>
                <div>
                  <div className="text-[10px] text-gray-400 font-bold mb-2 uppercase">المركز Y</div>
                  <input type="number" className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm"
                         value={editorCenter.y} onChange={(e) => setEditorCenter({ ...editorCenter, y: parseInt(e.target.value || '0', 10) })} />
                </div>
                <div>
                  <div className="text-[10px] text-gray-400 font-bold mb-2 uppercase">نصف القطر</div>
                  <input type="range" min={1} max={2000} value={editorRadius} onChange={(e) => setEditorRadius(parseInt(e.target.value || '0', 10))} className="w-full" />
                  <div className="text-[10px] text-gray-500">{editorRadius}px</div>
                </div>
                <button onClick={applyEditorEraseInside} className="w-full py-3 bg-red-600 hover:bg-red-500 rounded-xl font-black text-sm">مسح داخل الدائرة</button>
                <button onClick={applyEditorCrop} className="w-full py-3 bg-blue-600 hover:bg-blue-500 rounded-xl font-black text-sm">قص داخل الدائرة</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showInfoIdx !== null && movie && movie.sprites[showInfoIdx] && (
        <div className="fixed inset-0 z-[205] bg-black/70 backdrop-blur-sm flex items-center justify-center p-6">
          <div className="glass w-full max-w-2xl rounded-3xl border border-white/10 bg-[#0d1117]/95 p-6 shadow-2xl relative">
            <button onClick={() => setShowInfoIdx(null)} className="absolute top-4 right-4 tool-btn small">✕</button>
            <h3 className="text-lg font-black text-white mb-4">معلومات الصورة</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="border border-white/10 rounded-xl p-3 bg-black/40 flex items-center justify-center">
                {(() => {
                  const key = movie.sprites[showInfoIdx].imageKey;
                  const bytes = movie.images[key];
                  const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
                  return (
                    <img
                      src={url}
                      onLoad={(e) => URL.revokeObjectURL(url)}
                      alt=""
                      className="max-h-[60vh] object-contain rounded-lg"
                    />
                  );
                })()}
              </div>
              <div className="space-y-2">
                <div className="text-[11px] text-gray-400">Image Key</div>
                <div className="text-sm font-mono text-white break-all">
                  {movie.sprites[showInfoIdx].imageKey}
                </div>
                <div className="text-[11px] text-gray-400 mt-4">الأبعاد</div>
                <div className="text-sm text-white">
                  {layerDims[showInfoIdx]?.w || '—'} × {layerDims[showInfoIdx]?.h || '—'} px
                </div>
                <div className="text-[11px] text-gray-400 mt-4">Mask</div>
                <div className="text-sm text-white">
                  {movie.sprites[showInfoIdx].matteKey ? movie.sprites[showInfoIdx].matteKey : 'لا يوجد'}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed top-24 left-1/2 -translate-x-1/2 z-[100] animate-in fade-in slide-in-from-top-4">
          <div className="glass px-6 py-3 rounded-full border-blue-500/40 text-white font-black text-[10px] shadow-2xl flex items-center gap-2">
            <span className="text-blue-500">✨</span> {toast}
          </div>
        </div>
      )}

      {showFramesModal && (
        <div className="fixed inset-0 z-[120] bg-black/70 flex items-center justify-center p-6">
          <div className="glass w-full max-w-5xl rounded-3xl border border-white/10 bg-[#0d1117]/95 p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <div className="text-white font-black text-sm">تجميع إطارات → SVGA</div>
              <button onClick={() => setShowFramesModal(false)} className="tool-btn small">✕</button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="md:col-span-2">
                <div className="flex items-center justify-between mb-3">
                  <label className="action-pill bg-blue-600/10 text-blue-400 cursor-pointer">
                    إضافة صور
                    <input type="file" multiple accept="image/*" className="hidden" onChange={(e) => loadFramesFromFiles(e.target.files)} />
                  </label>
                  <div className="text-[10px] text-gray-400 font-black">{framesItems.length} صور</div>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3 max-h-80 overflow-auto custom-scroll p-1 rounded-xl border border-white/5">
                  {framesItems.map((it, i) => (
                    <div
                      key={i}
                      draggable
                      onDragStart={() => onFramesItemDragStart(i)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => onFramesItemDrop(i)}
                      className="relative group bg-black/40 border border-white/10 rounded-xl overflow-hidden"
                    >
                      <img src={it.url} alt={it.name} className="w-full h-28 object-contain bg-black" />
                      <div className="absolute top-1 left-1 text-[10px] font-black bg-white/10 text-white rounded-md px-2 py-1">{i + 1}</div>
                      <div className="absolute bottom-0 left-0 right-0 text-[9px] text-gray-300 bg-black/60 px-2 py-1 truncate">{it.name}</div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="space-y-3">
                <div className="bg-black/30 rounded-2xl p-3 border border-white/5">
                  <div className="text-[10px] text-gray-400 font-black mb-2">الإخراج</div>
                  <div className="grid grid-cols-2 gap-2">
                    <input type="number" className="bg-white/5 text-white text-xs rounded-lg px-3 py-2" placeholder="العرض" value={framesW} onChange={(e) => setFramesW(parseInt(e.target.value || '0', 10) || 0)} />
                    <input type="number" className="bg-white/5 text-white text-xs rounded-lg px-3 py-2" placeholder="الارتفاع" value={framesH} onChange={(e) => setFramesH(parseInt(e.target.value || '0', 10) || 0)} />
                    <input type="number" className="bg-white/5 text-white text-xs rounded-lg px-3 py-2" placeholder="FPS" value={framesFps} onChange={(e) => setFramesFps(parseInt(e.target.value || '24', 10) || 24)} />
                    <input type="number" className="bg-white/5 text-white text-xs rounded-lg px-3 py-2" placeholder="عدد الإطارات" value={framesOut} onChange={(e) => setFramesOut(Math.max(1, parseInt(e.target.value || '1', 10) || 1))} />
                  </div>
                </div>
                <div className="bg-black/30 rounded-2xl p-3 border border-white/5">
                  <div className="text-[10px] text-gray-400 font-black mb-2">طمس وقص</div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-gray-400 font-black w-16">أسفل</span>
                      <input type="number" className="bg-white/5 text-white text-xs rounded-lg px-3 py-2 w-full" value={blurBottom} onChange={(e) => setBlurBottom(Math.max(0, parseInt(e.target.value || '0', 10) || 0))} />
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-gray-400 font-black w-16">يمين</span>
                      <input type="number" className="bg-white/5 text-white text-xs rounded-lg px-3 py-2 w-full" value={blurRight} onChange={(e) => setBlurRight(Math.max(0, parseInt(e.target.value || '0', 10) || 0))} />
                    </div>
                    <label className="flex items-center gap-2 col-span-2">
                      <input type="checkbox" checked={cropFeather} onChange={(e) => setCropFeather(e.target.checked)} />
                      <span className="text-[10px] text-gray-400 font-black">قص بمقدار الطمس</span>
                    </label>
                  </div>
                </div>
                <button onClick={assembleFramesToSVGA} disabled={framesItems.length === 0} className="w-full py-3 rounded-xl bg-blue-600 text-white font-black text-sm hover:bg-blue-500 active:scale-95 transition-all shadow-lg disabled:opacity-30">
                  تحويل وحفظ SVGA
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <style>{`
        .tool-btn.small { width: 32px; height: 32px; background: rgba(255,255,255,0.03); border-radius: 12px; font-weight: 900; transition: all 0.2s; color: #fff; display: flex; align-items: center; justify-content: center; font-size: 14px; border: 1px solid rgba(255,255,255,0.05); }
        .tool-btn.small:hover { background: #1f6feb; border-color: #1f6feb; transform: scale(1.1); box-shadow: 0 0 15px rgba(31,111,235,0.4); }
        .action-pill { padding: 8px 16px; border-radius: 12px; font-size: 10px; font-weight: 900; transition: all 0.2s; white-space: nowrap; }
        .action-pill:hover { transform: translateY(-2px); filter: brightness(1.2); }
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .custom-scroll::-webkit-scrollbar { width: 4px; }
        .custom-scroll::-webkit-scrollbar-track { background: transparent; }
        .custom-scroll::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.08); border-radius: 10px; }
        .svga-mount-point-container { display: flex !important; align-items: center !important; justify-content: center !important; }
        .svga-mount-point-container canvas { max-width: 100% !important; max-height: 100% !important; width: auto !important; height: auto !important; object-fit: contain !important; margin: auto !important; display: block !important; }
      `}</style>
    </div>
  );
};

export default EditPage;
