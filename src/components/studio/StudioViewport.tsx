import React, { memo, useEffect, useRef, useState } from 'react';
import {
  Grid,
  Maximize2,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  StepBack,
  StepForward,
  Tag,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { SVGAMovieEntity } from '../../types';
import {
  DecomposedTransform,
  EraserMode,
  StudioLayerMeta,
  StudioTool,
  VAPXTagItem,
  ViewportBgMode,
} from './studioTypes';
import {
  decomposeFrameTransform,
  layerLocalPointToComp,
  renderStudioFrameToCanvas,
} from './studioEngine';

interface StudioViewportProps {
  movie: SVGAMovieEntity;
  layerMetas: StudioLayerMeta[];
  vapxTags: VAPXTagItem[];
  imageElements: Record<string, HTMLImageElement>;
  currentFrame: number;
  isPlaying: boolean;
  loop: boolean;
  selectedLayerIdx: number | null;
  selectedTagId: string | null;
  activeTool: StudioTool;
  eraserMode: EraserMode;
  cloneSourceComp: { x: number; y: number } | null;
  brushSize: number;
  showGuides: boolean;
  showTagPreview: boolean;
  bgMode: ViewportBgMode;
  customBgColor: string;
  onSelectLayer: (idx: number | null) => void;
  onSelectTag: (id: string | null) => void;
  onTogglePlay: () => void;
  onToggleLoop: () => void;
  onSeekFrame: (frame: number) => void;
  onToggleGuides: () => void;
  onToggleTagPreview: () => void;
  onChangeBgMode: (mode: ViewportBgMode) => void;
  onTransformCommit: (layerIdx: number, patch: Partial<DecomposedTransform>) => void;
  onTagRectChange: (tagId: string, nextRect: [number, number, number, number]) => void;
  onPickCloneSource: (compPt: { x: number; y: number }, imgPt: { x: number; y: number }) => void;
  onBrushStroke: (
    layerIdx: number,
    // Points in composition space - the parent maps them per target layer
    points: Array<{ x: number; y: number }>,
    altPressed: boolean
  ) => void;
  onMagicEraseClick: (layerIdx: number, compX: number, compY: number) => void;
  onDeleteLayersAtPoint: (layerIndices: number[]) => void;
  onAnchorPointChange: (layerIdx: number, compX: number, compY: number) => void;
}

type DragAction =
  | { kind: 'pan'; startX: number; startY: number; origPanX: number; origPanY: number }
  | { kind: 'move'; layerIdx: number; startX: number; startY: number; origX: number; origY: number }
  | {
      kind: 'scale';
      layerIdx: number;
      handle: string;
      startX: number;
      startY: number;
      orig: DecomposedTransform;
    }
  | {
      kind: 'rotate';
      layerIdx: number;
      centerX: number;
      centerY: number;
      startAngle: number;
      origRot: number;
    }
  | {
      kind: 'tag_move';
      tagId: string;
      startX: number;
      startY: number;
      origRect: [number, number, number, number];
    }
  | {
      kind: 'brush';
      layerIdx: number;
      restore: boolean;
      points: Array<{ x: number; y: number }>;
    }
  | {
      kind: 'anchor';
      layerIdx: number;
      x: number;
      y: number;
    };

function StudioViewport({
  movie,
  layerMetas,
  vapxTags,
  imageElements,
  currentFrame,
  isPlaying,
  loop,
  selectedLayerIdx,
  selectedTagId,
  activeTool,
  eraserMode,
  cloneSourceComp,
  brushSize,
  showGuides,
  showTagPreview,
  bgMode,
  customBgColor,
  onSelectLayer,
  onSelectTag,
  onTogglePlay,
  onToggleLoop,
  onSeekFrame,
  onToggleGuides,
  onToggleTagPreview,
  onChangeBgMode,
  onTransformCommit,
  onTagRectChange,
  onPickCloneSource,
  onBrushStroke,
  onMagicEraseClick,
  onDeleteLayersAtPoint,
  onAnchorPointChange,
}: StudioViewportProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [cursorCompPos, setCursorCompPos] = useState<{ x: number; y: number } | null>(null);
  const [brushPreviewPoints, setBrushPreviewPoints] = useState<Array<{ x: number; y: number }>>([]);
  const [anchorDragPt, setAnchorDragPt] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<DragAction | null>(null);
  const latestCallbacksRef = useRef({
    onTransformCommit,
    onTagRectChange,
    onBrushStroke,
    onAnchorPointChange,
  });
  latestCallbacksRef.current = { onTransformCommit, onTagRectChange, onBrushStroke, onAnchorPointChange };

  const compW = movie.params.viewBoxWidth || 500;
  const compH = movie.params.viewBoxHeight || 500;
  const fps = movie.params.fps || 24;
  const totalFrames = Math.max(1, movie.params.frames || 1);

  // Fit composition on container resize or dimension change
  const fitToScreen = () => {
    const el = containerRef.current;
    if (!el) return;
    const pad = 56;
    const availW = Math.max(120, el.clientWidth - pad);
    const availH = Math.max(120, el.clientHeight - pad);
    const nextZoom = Math.min(availW / compW, availH / compH, 2);
    setZoom(Number(Math.max(0.15, nextZoom).toFixed(2)));
    setPan({ x: 0, y: 0 });
  };

  useEffect(() => {
    fitToScreen();
  }, [compW, compH]);

  // Render frame to Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== compW || canvas.height !== compH) {
      canvas.width = compW;
      canvas.height = compH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderStudioFrameToCanvas(
      ctx,
      movie,
      layerMetas,
      imageElements,
      currentFrame,
      vapxTags,
      showTagPreview
    );
  }, [movie, layerMetas, imageElements, currentFrame, vapxTags, showTagPreview, compW, compH]);

  const toCompCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / Math.max(1, rect.width)) * compW,
      y: ((clientY - rect.top) / Math.max(1, rect.height)) * compH,
    };
  };

  /** Maps composition coordinate (cx, cy) into selected layer's natural image pixel coordinates */
  const compToLayerImageCoords = (layerIdx: number, cx: number, cy: number) => {
    const sprite = movie.sprites[layerIdx];
    const sf = sprite?.frames[currentFrame];
    const img = sprite?.imageKey ? imageElements[sprite.imageKey] : undefined;
    if (!sf || !img) return null;

    const tf = sf.transform || { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
    const layout = sf.layout || { x: 0, y: 0, width: img.naturalWidth, height: img.naturalHeight };
    const a = tf.a ?? 1;
    const b = tf.b ?? 0;
    const c = tf.c ?? 0;
    const d = tf.d ?? 1;
    const tx = tf.tx ?? 0;
    const ty = tf.ty ?? 0;
    const det = a * d - b * c;
    if (Math.abs(det) < 1e-6) return null;

    const dx = cx - tx;
    const dy = cy - ty;
    const localX = (d * dx - c * dy) / det;
    const localY = (-b * dx + a * dy) / det;

    const lw = Math.max(1, layout.width || img.naturalWidth);
    const lh = Math.max(1, layout.height || img.naturalHeight);
    const imgX = ((localX - (layout.x ?? 0)) / lw) * img.naturalWidth;
    const imgY = ((localY - (layout.y ?? 0)) / lh) * img.naturalHeight;
    return { x: imgX, y: imgY };
  };

  const hitTestLayer = (cx: number, cy: number): number | null => {
    // Check from topmost rendered sprite (or reverse? In SVGA sprites[last] is rendered on top)
    for (let i = movie.sprites.length - 1; i >= 0; i--) {
      const meta = layerMetas[i];
      if (meta && (!meta.visible || meta.locked)) continue;
      const sprite = movie.sprites[i];
      const sf = sprite.frames[currentFrame];
      if (!sf || (sf.alpha ?? 0) <= 0.001) continue;
      const t = decomposeFrameTransform(sf, compW, compH);
      if (cx >= t.x && cx <= t.x + t.width && cy >= t.y && cy <= t.y + t.height) {
        return i;
      }
    }
    return null;
  };

  const handleStageMouseDown = (e: React.MouseEvent) => {
    if (e.button === 1 || activeTool === 'hand') {
      dragRef.current = {
        kind: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        origPanX: pan.x,
        origPanY: pan.y,
      };
      return;
    }

    if (activeTool === 'zoom') {
      setZoom((z) => (e.altKey ? Math.max(0.15, z * 0.8) : Math.min(4, z * 1.25)));
      return;
    }

    const pt = toCompCoords(e.clientX, e.clientY);

    // Delete-layer tool: each click removes ONLY the topmost layer under the
    // cursor, so layers disappear one at a time. Tool stays active - click
    // the same spot again to peel the next layer underneath.
    if (activeTool === 'delete_layer') {
      const idx = hitTestLayer(pt.x, pt.y);
      if (idx !== null) onDeleteLayersAtPoint([idx]);
      return;
    }

    if (activeTool === 'eraser' && selectedLayerIdx !== null) {
      const imgPt = compToLayerImageCoords(selectedLayerIdx, pt.x, pt.y);
      if (imgPt) {
        if (eraserMode === 'clone' && e.altKey) {
          onPickCloneSource(pt, imgPt);
          return;
        }
        setBrushPreviewPoints([pt]);
        dragRef.current = {
          kind: 'brush',
          layerIdx: selectedLayerIdx,
          restore: e.altKey,
          points: [{ x: pt.x, y: pt.y }],
        };
      }
      return;
    }

    if (activeTool === 'magic_eraser' && selectedLayerIdx !== null) {
      const imgPt = compToLayerImageCoords(selectedLayerIdx, pt.x, pt.y);
      if (imgPt) {
        onMagicEraseClick(selectedLayerIdx, pt.x, pt.y);
      }
      return;
    }

    // Check if clicking a VAPX tag box
    if (showTagPreview || activeTool === 'tag') {
      for (let i = vapxTags.length - 1; i >= 0; i--) {
        const tg = vapxTags[i];
        if (!tg.visible || currentFrame < tg.startFrame || currentFrame > tg.endFrame) continue;
        const [rx, ry, rw, rh] = tg.frameRect;
        if (pt.x >= rx && pt.x <= rx + rw && pt.y >= ry && pt.y <= ry + rh) {
          onSelectTag(tg.id);
          dragRef.current = {
            kind: 'tag_move',
            tagId: tg.id,
            startX: pt.x,
            startY: pt.y,
            origRect: [...tg.frameRect] as [number, number, number, number],
          };
          return;
        }
      }
    }

    const hitIdx = hitTestLayer(pt.x, pt.y);
    onSelectLayer(hitIdx);
    if (hitIdx !== null) {
      const sf = movie.sprites[hitIdx].frames[currentFrame];
      const dec = decomposeFrameTransform(sf, compW, compH);
      dragRef.current = {
        kind: 'move',
        layerIdx: hitIdx,
        startX: pt.x,
        startY: pt.y,
        origX: dec.x,
        origY: dec.y,
      };
    }
  };

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const drag = dragRef.current;
      if (!drag) return;

      if (drag.kind === 'pan') {
        setPan({
          x: drag.origPanX + (e.clientX - drag.startX),
          y: drag.origPanY + (e.clientY - drag.startY),
        });
        return;
      }

      const pt = toCompCoords(e.clientX, e.clientY);

      if (drag.kind === 'move') {
        latestCallbacksRef.current.onTransformCommit(drag.layerIdx, {
          x: Math.round(drag.origX + (pt.x - drag.startX)),
          y: Math.round(drag.origY + (pt.y - drag.startY)),
        });
      } else if (drag.kind === 'scale') {
        const dx = pt.x - drag.startX;
        const dy = pt.y - drag.startY;
        const baseW = Math.max(1, drag.orig.width);
        const baseH = Math.max(1, drag.orig.height);
        let factorX = 1;
        let factorY = 1;
        if (drag.handle.includes('e')) factorX = Math.max(0.05, (baseW + dx) / baseW);
        if (drag.handle.includes('w')) factorX = Math.max(0.05, (baseW - dx) / baseW);
        if (drag.handle.includes('s')) factorY = Math.max(0.05, (baseH + dy) / baseH);
        if (drag.handle.includes('n')) factorY = Math.max(0.05, (baseH - dy) / baseH);
        if (e.shiftKey) {
          const uniform = Math.max(factorX, factorY);
          factorX = uniform;
          factorY = uniform;
        }
        latestCallbacksRef.current.onTransformCommit(drag.layerIdx, {
          scaleX: Number((drag.orig.scaleX * factorX).toFixed(1)),
          scaleY: Number((drag.orig.scaleY * factorY).toFixed(1)),
          x: drag.handle.includes('w') ? drag.orig.x + (baseW - baseW * factorX) : drag.orig.x,
          y: drag.handle.includes('n') ? drag.orig.y + (baseH - baseH * factorY) : drag.orig.y,
        });
      } else if (drag.kind === 'rotate') {
        const ang = (Math.atan2(pt.y - drag.centerY, pt.x - drag.centerX) * 180) / Math.PI;
        latestCallbacksRef.current.onTransformCommit(drag.layerIdx, {
          rotation: Number((drag.origRot + (ang - drag.startAngle)).toFixed(1)),
        });
      } else if (drag.kind === 'tag_move') {
        const [ox, oy, ow, oh] = drag.origRect;
        latestCallbacksRef.current.onTagRectChange(drag.tagId, [
          Math.round(ox + (pt.x - drag.startX)),
          Math.round(oy + (pt.y - drag.startY)),
          ow,
          oh,
        ]);
      } else if (drag.kind === 'anchor') {
        drag.x = pt.x;
        drag.y = pt.y;
        setAnchorDragPt({ x: pt.x, y: pt.y });
      } else if (drag.kind === 'brush') {
        const prev = drag.points[drag.points.length - 1];
        const dist = prev ? Math.hypot(pt.x - prev.x, pt.y - prev.y) : 0;
        const step = Math.max(2, brushSize * 0.25);
        if (prev && dist > step) {
          const steps = Math.ceil(dist / step);
          for (let s = 1; s <= steps; s++) {
            drag.points.push({
              x: prev.x + ((pt.x - prev.x) * s) / steps,
              y: prev.y + ((pt.y - prev.y) * s) / steps,
            });
          }
        } else {
          drag.points.push({ x: pt.x, y: pt.y });
        }
        setBrushPreviewPoints((arr) => [...arr.slice(-120), pt]);
      }
    };

    const onUp = () => {
      const drag = dragRef.current;
      dragRef.current = null;
      setBrushPreviewPoints([]);
      if (drag && drag.kind === 'anchor') {
        setAnchorDragPt(null);
        latestCallbacksRef.current.onAnchorPointChange(drag.layerIdx, drag.x, drag.y);
      }
      if (drag && drag.kind === 'brush' && drag.points.length > 0) {
        latestCallbacksRef.current.onBrushStroke(drag.layerIdx, drag.points, drag.restore);
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [movie, currentFrame, compW, compH, imageElements, brushSize]);

  // Selected layer transform for Gizmo overlay
  const selectedTransform =
    selectedLayerIdx !== null && movie.sprites[selectedLayerIdx]
      ? decomposeFrameTransform(movie.sprites[selectedLayerIdx].frames[currentFrame], compW, compH)
      : null;
  const selectedMeta = selectedLayerIdx !== null ? layerMetas[selectedLayerIdx] : null;
  const showGizmo =
    selectedLayerIdx !== null &&
    selectedTransform &&
    selectedTransform.opacity > 0 &&
    selectedMeta?.visible &&
    !selectedMeta?.locked &&
    activeTool === 'select';

  // Anchor point position in comp space: stored anchorLocal mapped through the
  // current frame transform, falling back to the layer's bounding-box center.
  const anchorCompPos = (() => {
    if (selectedLayerIdx === null) return null;
    const sprite = movie.sprites[selectedLayerIdx];
    const sf = sprite?.frames[currentFrame];
    if (!sf) return null;
    const al = selectedMeta?.anchorLocal;
    if (al) return layerLocalPointToComp(sf, al.x, al.y);
    if (!selectedTransform) return null;
    return {
      x: selectedTransform.x + selectedTransform.width / 2,
      y: selectedTransform.y + selectedTransform.height / 2,
    };
  })();
  const renderedAnchorPos = anchorDragPt || anchorCompPos;

  const bgStyle: React.CSSProperties =
    bgMode === 'checker'
      ? {
          backgroundImage:
            'conic-gradient(#2a2a2e 0.25turn, #1e1e22 0.25turn 0.5turn, #2a2a2e 0.5turn 0.75turn, #1e1e22 0.75turn)',
          backgroundSize: '16px 16px',
        }
      : bgMode === 'black'
      ? { backgroundColor: '#000000' }
      : bgMode === 'white'
      ? { backgroundColor: '#ffffff' }
      : bgMode === 'custom'
      ? { backgroundColor: customBgColor }
      : { backgroundColor: '#121316' };

  const formatTimecode = (f: number) => {
    const totalSec = Math.floor(f / fps);
    const remFrames = f % fps;
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}:${String(remFrames).padStart(2, '0')}`;
  };

  return (
    <div className="flex-1 flex flex-col bg-[#141416] min-w-0 min-h-0 select-none">
      {/* Viewport Top Mini Bar */}
      <div className="h-8 bg-[#1f1f23] border-b border-[#2e2e34] px-3 flex items-center justify-between text-[11px] text-zinc-300 shrink-0">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[#00a2ff] font-semibold">
            Composition: {compW} × {compH}
          </span>
          <span className="text-zinc-500">|</span>
          <span className="font-mono text-zinc-400">{fps} fps</span>
          {cursorCompPos && (
            <>
              <span className="text-zinc-500">|</span>
              <span className="font-mono text-[10px] text-zinc-400">
                X:{Math.round(cursorCompPos.x)} Y:{Math.round(cursorCompPos.y)}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {/* Background selector */}
          <div className="flex items-center bg-[#141416] rounded border border-[#2e2e34] p-0.5 gap-0.5">
            {(['checker', 'black', 'dark', 'white'] as ViewportBgMode[]).map((m) => (
              <button
                key={m}
                onClick={() => onChangeBgMode(m)}
                title={`خلفية: ${m}`}
                className={`px-1.5 py-0.5 rounded text-[10px] transition-colors ${
                  bgMode === m ? 'bg-[#00a2ff] text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {m === 'checker' ? 'شفاف' : m === 'black' ? 'أسود' : m === 'dark' ? 'داكن' : 'أبيض'}
              </button>
            ))}
          </div>

          <button
            onClick={onToggleGuides}
            title="شبكة وإرشادات التمركز (Title/Action Safe)"
            className={`p-1 rounded border text-[10px] flex items-center gap-1 ${
              showGuides
                ? 'bg-[#00a2ff]/20 border-[#00a2ff] text-[#00a2ff]'
                : 'border-[#2e2e34] text-zinc-400 hover:text-white'
            }`}
          >
            <Grid className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={onToggleTagPreview}
            title="إظهار / إخفاء معاينة التاقرات (VAPX Tags)"
            className={`px-1.5 py-0.5 rounded border text-[10px] flex items-center gap-1 ${
              showTagPreview
                ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                : 'border-[#2e2e34] text-zinc-400 hover:text-white'
            }`}
          >
            <Tag className="w-3 h-3" />
            <span>Tags</span>
          </button>

          {/* Zoom */}
          <div className="flex items-center gap-1 bg-[#141416] rounded border border-[#2e2e34] px-1.5 py-0.5">
            <button
              onClick={() => setZoom((z) => Math.max(0.15, Number((z - 0.15).toFixed(2))))}
              className="text-zinc-400 hover:text-white"
            >
              <ZoomOut className="w-3 h-3" />
            </button>
            <span className="font-mono text-[10px] w-10 text-center">{Math.round(zoom * 100)}%</span>
            <button
              onClick={() => setZoom((z) => Math.min(4, Number((z + 0.15).toFixed(2))))}
              className="text-zinc-400 hover:text-white"
            >
              <ZoomIn className="w-3 h-3" />
            </button>
            <button
              onClick={fitToScreen}
              title="ملاءمة للشاشة (Fit)"
              className="text-zinc-400 hover:text-[#00a2ff] ml-0.5"
            >
              <Maximize2 className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {/* Stage Canvas Area */}
      <div
        ref={containerRef}
        className={`flex-1 relative overflow-hidden flex items-center justify-center bg-[#0f1012] ${
          activeTool === 'hand'
            ? 'cursor-grab'
            : activeTool === 'zoom'
            ? 'cursor-zoom-in'
            : activeTool === 'eraser' || activeTool === 'magic_eraser' || activeTool === 'delete_layer'
            ? 'cursor-crosshair'
            : 'cursor-default'
        }`}
        onMouseDown={handleStageMouseDown}
        onMouseMove={(e) => setCursorCompPos(toCompCoords(e.clientX, e.clientY))}
        onMouseLeave={() => setCursorCompPos(null)}
        onWheel={(e) => {
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            setZoom((z) => Math.max(0.15, Math.min(4, z * (e.deltaY < 0 ? 1.1 : 0.9))));
          }
        }}
      >
        <div
          className="relative shadow-[0_0_40px_rgba(0,0,0,0.75)] ring-1 ring-white/15"
          style={{
            width: compW * zoom,
            height: compH * zoom,
            transform: `translate(${pan.x}px, ${pan.y}px)`,
            ...bgStyle,
          }}
        >
          <canvas
            ref={canvasRef}
            className="w-full h-full block"
            style={{ imageRendering: zoom > 1.5 ? 'pixelated' : 'auto' }}
          />

          {/* AE Safe Guides Overlay */}
          {showGuides && (
            <div className="absolute inset-0 pointer-events-none">
              <div className="absolute inset-[5%] border border-dashed border-cyan-400/35" />
              <div className="absolute inset-[10%] border border-dashed border-amber-400/35" />
              <div className="absolute left-1/2 top-0 bottom-0 w-px bg-cyan-400/20" />
              <div className="absolute top-1/2 left-0 right-0 h-px bg-cyan-400/20" />
            </div>
          )}

          {/* VAPX Tag Boxes Overlay */}
          {showTagPreview &&
            vapxTags.map((tg) => {
              if (!tg.visible || currentFrame < tg.startFrame || currentFrame > tg.endFrame) return null;
              const [rx, ry, rw, rh] = tg.frameRect;
              const isSel = selectedTagId === tg.id;
              return (
                <div
                  key={tg.id}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    onSelectTag(tg.id);
                    const pt = toCompCoords(e.clientX, e.clientY);
                    dragRef.current = {
                      kind: 'tag_move',
                      tagId: tg.id,
                      startX: pt.x,
                      startY: pt.y,
                      origRect: [...tg.frameRect] as [number, number, number, number],
                    };
                  }}
                  className={`absolute border-2 cursor-move ${
                    isSel ? 'border-amber-400 bg-amber-400/10' : 'border-amber-400/60 border-dashed'
                  }`}
                  style={{
                    left: rx * zoom,
                    top: ry * zoom,
                    width: rw * zoom,
                    height: rh * zoom,
                  }}
                >
                  <span className="absolute -top-5 left-0 bg-amber-500 text-black text-[9px] font-mono font-bold px-1.5 py-0.5 rounded whitespace-nowrap">
                    #{tg.tag} ({tg.type})
                  </span>
                </div>
              );
            })}

          {/* Selected Layer Transform Gizmo (AE Bounding Box + Handles) */}
          {showGizmo && selectedTransform && selectedLayerIdx !== null && (
            <div
              className="absolute pointer-events-none border border-[#00a2ff]"
              style={{
                left: selectedTransform.x * zoom,
                top: selectedTransform.y * zoom,
                width: Math.max(8, selectedTransform.width * zoom),
                height: Math.max(8, selectedTransform.height * zoom),
                transformOrigin: 'top left',
                transform: `rotate(${selectedTransform.rotation}deg)`,
              }}
            >
              {/* Rotation stem & handle - pivots around the anchor point */}
              <div
                onMouseDown={(e) => {
                  e.stopPropagation();
                  const pt = toCompCoords(e.clientX, e.clientY);
                  const pivot = anchorCompPos || {
                    x: selectedTransform.x + selectedTransform.width / 2,
                    y: selectedTransform.y + selectedTransform.height / 2,
                  };
                  const startAngle = (Math.atan2(pt.y - pivot.y, pt.x - pivot.x) * 180) / Math.PI;
                  dragRef.current = {
                    kind: 'rotate',
                    layerIdx: selectedLayerIdx,
                    centerX: pivot.x,
                    centerY: pivot.y,
                    startAngle,
                    origRot: selectedTransform.rotation,
                  };
                }}
                title="تدوير الطبقة"
                className="pointer-events-auto absolute -top-6 left-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-[#00a2ff] border-2 border-white cursor-grab shadow"
              />
              <div className="absolute -top-3 left-1/2 -translate-x-1/2 w-px h-3 bg-[#00a2ff]" />

              {/* 8 Resize Handles */}
              {[
                { h: 'nw', cls: '-top-1.5 -left-1.5 cursor-nwse-resize' },
                { h: 'n', cls: '-top-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' },
                { h: 'ne', cls: '-top-1.5 -right-1.5 cursor-nesw-resize' },
                { h: 'e', cls: 'top-1/2 -translate-y-1/2 -right-1.5 cursor-ew-resize' },
                { h: 'se', cls: '-bottom-1.5 -right-1.5 cursor-nwse-resize' },
                { h: 's', cls: '-bottom-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' },
                { h: 'sw', cls: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
                { h: 'w', cls: 'top-1/2 -translate-y-1/2 -left-1.5 cursor-ew-resize' },
              ].map(({ h, cls }) => (
                <div
                  key={h}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    const pt = toCompCoords(e.clientX, e.clientY);
                    dragRef.current = {
                      kind: 'scale',
                      layerIdx: selectedLayerIdx,
                      handle: h,
                      startX: pt.x,
                      startY: pt.y,
                      orig: selectedTransform,
                    };
                  }}
                  className={`pointer-events-auto absolute w-2.5 h-2.5 bg-white border border-[#00a2ff] ${cls}`}
                />
              ))}
            </div>
          )}

          {/* Anchor Point handle (AE-style) - drag to move the pivot */}
          {showGizmo && renderedAnchorPos && selectedLayerIdx !== null && (
            <div
              onMouseDown={(e) => {
                e.stopPropagation();
                const pt = toCompCoords(e.clientX, e.clientY);
                dragRef.current = {
                  kind: 'anchor',
                  layerIdx: selectedLayerIdx,
                  x: pt.x,
                  y: pt.y,
                };
                setAnchorDragPt({ x: pt.x, y: pt.y });
              }}
              title="نقطة الارتكاز — اسحب لتغيير محور الدوران/التكبير"
              className="absolute pointer-events-auto cursor-move"
              style={{
                left: renderedAnchorPos.x * zoom,
                top: renderedAnchorPos.y * zoom,
                transform: 'translate(-50%, -50%)',
              }}
            >
              <div className="w-3.5 h-3.5 rounded-full border-2 border-amber-400 bg-black/60 flex items-center justify-center shadow">
                <div className="w-1 h-1 rounded-full bg-amber-400" />
              </div>
            </div>
          )}

          {/* Live Brush Stroke Preview + Cursor + Clone Source Crosshair */}
          {activeTool === 'eraser' && brushPreviewPoints.length > 0 && (
            <>
              {brushPreviewPoints.map((bp, idx) => (
                <div
                  key={idx}
                  className="absolute pointer-events-none rounded-full bg-emerald-400/35"
                  style={{
                    left: (bp.x - brushSize) * zoom,
                    top: (bp.y - brushSize) * zoom,
                    width: brushSize * 2 * zoom,
                    height: brushSize * 2 * zoom,
                  }}
                />
              ))}
            </>
          )}

          {activeTool === 'eraser' && eraserMode === 'clone' && cloneSourceComp && (
            <div
              className="absolute pointer-events-none w-5 h-5 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center"
              style={{ left: cloneSourceComp.x * zoom, top: cloneSourceComp.y * zoom }}
              title="مصدر الختم (Clone Source)"
            >
              <div className="w-4 h-4 rounded-full border-2 border-amber-400 flex items-center justify-center">
                <div className="w-1 h-1 rounded-full bg-amber-400" />
              </div>
            </div>
          )}

          {activeTool === 'eraser' && cursorCompPos && (
            <div
              className={`absolute pointer-events-none rounded-full border ${
                eraserMode === 'heal'
                  ? 'border-emerald-400 bg-emerald-500/15'
                  : eraserMode === 'clone'
                  ? 'border-amber-400 bg-amber-500/15'
                  : eraserMode === 'restore'
                  ? 'border-sky-400 bg-sky-500/15'
                  : 'border-rose-400 bg-rose-500/15'
              }`}
              style={{
                left: (cursorCompPos.x - brushSize) * zoom,
                top: (cursorCompPos.y - brushSize) * zoom,
                width: brushSize * 2 * zoom,
                height: brushSize * 2 * zoom,
              }}
            />
          )}
        </div>
      </div>

      {/* AE Transport & Timecode Footer */}
      <div className="h-9 bg-[#1f1f23] border-t border-[#2e2e34] px-3 flex items-center justify-between text-xs text-zinc-300 shrink-0">
        <div className="flex items-center gap-2 font-mono">
          <span className="text-[#00a2ff] font-bold text-xs">{formatTimecode(currentFrame)}</span>
          <span className="text-[10px] text-zinc-400">
            Frame {currentFrame + 1} / {totalFrames}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={() => onSeekFrame(0)}
            title="أول إطار (Home)"
            className="p-1.5 rounded hover:bg-white/10 text-zinc-300"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => onSeekFrame(Math.max(0, currentFrame - 1))}
            title="الإطار السابق"
            className="p-1.5 rounded hover:bg-white/10 text-zinc-300"
          >
            <StepBack className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onTogglePlay}
            title="تشغيل / إيقاف (Space)"
            className={`px-3 py-1 rounded flex items-center gap-1.5 font-semibold text-[11px] transition-colors ${
              isPlaying ? 'bg-amber-500 text-black' : 'bg-[#00a2ff] text-white hover:bg-[#008ee0]'
            }`}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPlaying ? 'Pause' : 'Play'}</span>
          </button>
          <button
            onClick={() => onSeekFrame(Math.min(totalFrames - 1, currentFrame + 1))}
            title="الإطار التالي"
            className="p-1.5 rounded hover:bg-white/10 text-zinc-300"
          >
            <StepForward className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => onSeekFrame(totalFrames - 1)}
            title="آخر إطار (End)"
            className="p-1.5 rounded hover:bg-white/10 text-zinc-300"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={onToggleLoop}
            title="تكرار التشغيل"
            className={`p-1 rounded border text-[10px] flex items-center gap-1 ${
              loop
                ? 'bg-[#00a2ff]/20 border-[#00a2ff] text-[#00a2ff]'
                : 'border-[#2e2e34] text-zinc-400 hover:text-white'
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

export default memo(StudioViewport);
