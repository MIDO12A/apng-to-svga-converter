import React, { memo, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eraser,
  Layers,
  Lock,
  Palette,
  RotateCcw,
  Save,
  Scissors,
  Sparkles,
  Trash2,
  Type,
  Unlock,
  Upload,
  Wand2,
} from 'lucide-react';
import { SVGAMovieEntity } from '../../types';
import {
  DEFAULT_COLOR_ADJUSTMENT,
  DecomposedTransform,
  EraserMode,
  KeyframeEasing,
  LayerColorAdjustment,
  StudioLayerMeta,
  StudioTool,
  TrackProperty,
} from './studioTypes';
import { decomposeFrameTransform, MaskShapeType, TextLayerOptions } from './studioEngine';
import { StudioMotionPreset } from './studioPresets';

interface StudioInspectorProps {
  movie: SVGAMovieEntity;
  layerMetas: StudioLayerMeta[];
  selectedLayerIdx: number | null;
  currentFrame: number;
  activeTool: StudioTool;
  eraserMode: EraserMode;
  hasCloneSource: boolean;
  brushSize: number;
  brushHardness: number;
  magicTolerance: number;
  magicContiguous: boolean;
  magicFillBg: boolean;
  onSetActiveTool: (tool: StudioTool) => void;
  onSetEraserMode: (mode: EraserMode) => void;
  onSetBrushSize: (v: number) => void;
  onSetBrushHardness: (v: number) => void;
  onSetMagicTolerance: (v: number) => void;
  onSetMagicContiguous: (v: boolean) => void;
  onSetMagicFillBg: (v: boolean) => void;
  onTransformChange: (layerIdx: number, patch: Partial<DecomposedTransform>, applyAllFrames?: boolean) => void;
  onToggleKeyframe: (layerIdx: number, prop: TrackProperty) => void;
  onInterpolateTrack: (layerIdx: number, prop: TrackProperty, easing: KeyframeEasing) => void;
  onResetLayerImage: (layerIdx: number) => void;
  onApplyShapeCrop: (layerIdx: number, shape: MaskShapeType, invert: boolean) => void;
  onAssignShapeMatte: (layerIdx: number, shape: MaskShapeType, invert: boolean) => void;
  onAssignLayerMatte: (layerIdx: number, matteImageKey: string | undefined) => void;
  onBakeMatte: (layerIdx: number) => void;
  onApplyColorAdjustment: (layerIdx: number, adj: LayerColorAdjustment) => void;
  onAddTextLayer: (opts: TextLayerOptions) => void;
  onDuplicateLayer: (layerIdx: number) => void;
  onDeleteLayer: (layerIdx: number) => void;
  onRenameLayer: (layerIdx: number, nextKey: string) => void;
  presets: StudioMotionPreset[];
  onSavePreset: (name: string) => void;
  onApplyPreset: (presetId: string) => void;
  onDeletePreset: (id: string) => void;
  onExportPreset: (id: string) => void;
  onImportPresets: (file: File) => void;
}

function StudioInspector({
  movie,
  layerMetas,
  selectedLayerIdx,
  currentFrame,
  activeTool,
  eraserMode,
  hasCloneSource,
  brushSize,
  brushHardness,
  magicTolerance,
  magicContiguous,
  magicFillBg,
  onSetActiveTool,
  onSetEraserMode,
  onSetBrushSize,
  onSetBrushHardness,
  onSetMagicTolerance,
  onSetMagicContiguous,
  onSetMagicFillBg,
  onTransformChange,
  onToggleKeyframe,
  onInterpolateTrack,
  onResetLayerImage,
  onApplyShapeCrop,
  onAssignShapeMatte,
  onAssignLayerMatte,
  onBakeMatte,
  onApplyColorAdjustment,
  onAddTextLayer,
  onDuplicateLayer,
  onDeleteLayer,
  onRenameLayer,
  presets,
  onSavePreset,
  onApplyPreset,
  onDeletePreset,
  onExportPreset,
  onImportPresets,
}: StudioInspectorProps) {
  const [tab, setTab] = useState<'transform' | 'erase' | 'effects' | 'text' | 'presets'>('transform');
  const [presetName, setPresetName] = useState('');
  const [scaleLocked, setScaleLocked] = useState(true);
  const [applyAll, setApplyAll] = useState(false);
  const [easing, setEasing] = useState<KeyframeEasing>('easeInOut');
  const [invertMask, setInvertMask] = useState(false);

  const [colorAdj, setColorAdj] = useState<LayerColorAdjustment>(DEFAULT_COLOR_ADJUSTMENT);

  const [textOpts, setTextOpts] = useState<TextLayerOptions>({
    text: 'VIP GIFT',
    width: 360,
    height: 120,
    fontSize: 54,
    fontFamily: 'sans-serif',
    color: '#ffffff',
    strokeColor: '#00a2ff',
    strokeWidth: 3,
    shadowBlur: 12,
    shadowColor: '#000000',
    is3D: true,
    depth3D: 6,
    gradient: true,
    gradC1: '#ffffff',
    gradC2: '#a5f3fc',
  });

  const compW = movie.params.viewBoxWidth || 500;
  const compH = movie.params.viewBoxHeight || 500;
  const sprite = selectedLayerIdx !== null ? movie.sprites[selectedLayerIdx] : null;
  const meta = selectedLayerIdx !== null ? layerMetas[selectedLayerIdx] : null;
  const [nameDraft, setNameDraft] = useState('');

  useEffect(() => {
    setNameDraft(sprite?.imageKey || meta?.name || '');
  }, [selectedLayerIdx, sprite?.imageKey, meta?.name]);

  const currentTransform = sprite
    ? decomposeFrameTransform(sprite.frames[currentFrame], compW, compH)
    : null;

  const isKeyframed = (prop: TrackProperty) =>
    meta ? meta.keyframes[prop].includes(currentFrame) : false;

  return (
    <aside className="w-72 bg-[#1c1c20] border-l border-[#2e2e34] flex flex-col shrink-0 select-none text-zinc-200 text-xs">
      {/* Inspector Tabs */}
      <div className="flex border-b border-[#2e2e34] bg-[#161619] shrink-0">
        {[
          { id: 'transform', label: 'Transform', icon: Layers },
          { id: 'erase', label: 'إزالة/ماسك', icon: Eraser },
          { id: 'effects', label: 'ألوان', icon: Palette },
          { id: 'text', label: 'نص 3D', icon: Type },
          { id: 'presets', label: 'Presets', icon: Sparkles },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id as any)}
              className={`flex-1 py-2 text-[10px] font-semibold flex items-center justify-center gap-1 border-b-2 transition-colors ${
                tab === t.id
                  ? 'border-[#00a2ff] text-white bg-[#1c1c20]'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Icon className="w-3 h-3" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {tab === 'text' ? (
          <div className="space-y-3">
            <div className="text-[10px] font-bold text-[#00a2ff] uppercase tracking-wider">
              إنشاء طبقة نص / 3D Text
            </div>
            <input
              type="text"
              value={textOpts.text}
              onChange={(e) => setTextOpts({ ...textOpts, text: e.target.value })}
              placeholder="اكتب النص هنا..."
              className="w-full bg-[#141416] border border-[#34343c] rounded px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#00a2ff]"
            />
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[9px] text-zinc-400 block">حجم الخط</label>
                <input
                  type="number"
                  min={8}
                  max={240}
                  value={textOpts.fontSize}
                  onChange={(e) => setTextOpts({ ...textOpts, fontSize: parseInt(e.target.value || '48', 10) })}
                  className="w-full bg-[#141416] border border-[#34343c] rounded px-2 py-1 text-[11px] font-mono"
                />
              </div>
              <div>
                <label className="text-[9px] text-zinc-400 block">سمك الحد (Stroke)</label>
                <input
                  type="number"
                  min={0}
                  max={20}
                  value={textOpts.strokeWidth}
                  onChange={(e) => setTextOpts({ ...textOpts, strokeWidth: parseInt(e.target.value || '0', 10) })}
                  className="w-full bg-[#141416] border border-[#34343c] rounded px-2 py-1 text-[11px] font-mono"
                />
              </div>
              <div>
                <label className="text-[9px] text-zinc-400 block">العرض (px)</label>
                <input
                  type="number"
                  value={textOpts.width}
                  onChange={(e) => setTextOpts({ ...textOpts, width: parseInt(e.target.value || '300', 10) })}
                  className="w-full bg-[#141416] border border-[#34343c] rounded px-2 py-1 text-[11px] font-mono"
                />
              </div>
              <div>
                <label className="text-[9px] text-zinc-400 block">الارتفاع (px)</label>
                <input
                  type="number"
                  value={textOpts.height}
                  onChange={(e) => setTextOpts({ ...textOpts, height: parseInt(e.target.value || '120', 10) })}
                  className="w-full bg-[#141416] border border-[#34343c] rounded px-2 py-1 text-[11px] font-mono"
                />
              </div>
            </div>

            <div className="flex items-center justify-between bg-[#141416] border border-[#2e2e34] rounded p-2">
              <span className="text-[10px]">تدرج لوني</span>
              <input
                type="checkbox"
                checked={textOpts.gradient}
                onChange={(e) => setTextOpts({ ...textOpts, gradient: e.target.checked })}
                className="accent-[#00a2ff]"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-[9px] text-zinc-400 block">لون 1</label>
                <input
                  type="color"
                  value={textOpts.gradient ? textOpts.gradC1 : textOpts.color}
                  onChange={(e) =>
                    textOpts.gradient
                      ? setTextOpts({ ...textOpts, gradC1: e.target.value })
                      : setTextOpts({ ...textOpts, color: e.target.value })
                  }
                  className="w-full h-7 rounded bg-transparent border border-[#34343c]"
                />
              </div>
              <div>
                <label className="text-[9px] text-zinc-400 block">لون 2</label>
                <input
                  type="color"
                  value={textOpts.gradC2}
                  onChange={(e) => setTextOpts({ ...textOpts, gradC2: e.target.value })}
                  className="w-full h-7 rounded bg-transparent border border-[#34343c]"
                />
              </div>
              <div>
                <label className="text-[9px] text-zinc-400 block">الحد</label>
                <input
                  type="color"
                  value={textOpts.strokeColor}
                  onChange={(e) => setTextOpts({ ...textOpts, strokeColor: e.target.value })}
                  className="w-full h-7 rounded bg-transparent border border-[#34343c]"
                />
              </div>
            </div>

            <div className="flex items-center justify-between bg-[#141416] border border-[#2e2e34] rounded p-2">
              <span className="text-[10px]">بروز ثلاثي الأبعاد (3D)</span>
              <input
                type="checkbox"
                checked={textOpts.is3D}
                onChange={(e) => setTextOpts({ ...textOpts, is3D: e.target.checked })}
                className="accent-[#00a2ff]"
              />
            </div>

            <button
              onClick={() => onAddTextLayer(textOpts)}
              className="w-full py-2 rounded bg-[#00a2ff] hover:bg-[#008ee0] text-white font-semibold text-xs"
            >
              + إضافة النص كطبقة في الكومبوزيشن
            </button>
          </div>
        ) : selectedLayerIdx === null || !sprite || !meta || !currentTransform ? (
          <div className="py-12 text-center text-zinc-500 space-y-2">
            <Layers className="w-8 h-8 mx-auto opacity-30" />
            <p className="text-[11px]">اختر طبقة من مسرح العرض أو الجدول الزمني</p>
          </div>
        ) : (
          <>
            {/* Selected Layer Header with Real Name/Key Edit */}
            <div className="bg-[#141416] border border-[#2e2e34] rounded-lg p-2 space-y-1.5">
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 flex-1 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: meta.colorLabel }} />
                  <input
                    type="text"
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    onBlur={() => {
                      const t = nameDraft.trim();
                      if (t && t !== (sprite.imageKey || meta.name)) onRenameLayer(selectedLayerIdx, t);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        const t = nameDraft.trim();
                        if (t) onRenameLayer(selectedLayerIdx, t);
                        (e.target as HTMLInputElement).blur();
                      }
                    }}
                    title="اسم الطبقة الحقيقي داخل SVGA (imageKey)"
                    className="flex-1 min-w-0 bg-[#1c1c20] border border-[#34343c] focus:border-[#00a2ff] rounded px-1.5 py-0.5 font-mono text-[11px] font-bold text-white outline-none"
                  />
                  {nameDraft.trim() && nameDraft.trim() !== (sprite.imageKey || meta.name) && (
                    <button
                      onClick={() => onRenameLayer(selectedLayerIdx, nameDraft.trim())}
                      title="تطبيق الاسم"
                      className="p-1 rounded bg-[#00a2ff] text-white"
                    >
                      <Check className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    onClick={() => onDuplicateLayer(selectedLayerIdx)}
                    title="استنساخ الطبقة (Ctrl+D)"
                    className="p-1 rounded hover:bg-white/10 text-zinc-400 hover:text-white"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => onDeleteLayer(selectedLayerIdx)}
                    title="حذف الطبقة (Del)"
                    className="p-1 rounded hover:bg-rose-500/20 text-zinc-400 hover:text-rose-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <div className="text-[9px] text-zinc-500 font-mono truncate">
                imageKey: <span className="text-zinc-300">{sprite.imageKey || '—'}</span>
              </div>
            </div>

            {/* TAB: TRANSFORM */}
            {tab === 'transform' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between bg-[#141416] border border-[#2e2e34] rounded px-2.5 py-1.5">
                  <span className="text-[10px] text-zinc-300">تطبيق التعديل على كل الفريمات</span>
                  <input
                    type="checkbox"
                    checked={applyAll}
                    onChange={(e) => setApplyAll(e.target.checked)}
                    className="accent-[#00a2ff]"
                  />
                </div>

                {/* Position */}
                <div className="bg-[#141416] border border-[#2e2e34] rounded-lg p-2.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <button
                      onClick={() => onToggleKeyframe(selectedLayerIdx, 'position')}
                      className={`flex items-center gap-1 text-[10px] font-bold ${
                        isKeyframed('position') ? 'text-[#00a2ff]' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <span>◆</span>
                      <span>Position (الموضع)</span>
                    </button>
                    <button
                      onClick={() => onInterpolateTrack(selectedLayerIdx, 'position', easing)}
                      className="text-[9px] px-1.5 py-0.5 rounded bg-white/5 hover:bg-[#00a2ff]/25 text-zinc-300"
                    >
                      توليد حركة
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[9px] text-zinc-500">X</label>
                      <input
                        type="number"
                        value={currentTransform.x}
                        onChange={(e) =>
                          onTransformChange(selectedLayerIdx, { x: parseFloat(e.target.value || '0') }, applyAll)
                        }
                        className="w-full bg-[#1c1c20] border border-[#34343c] rounded px-2 py-1 text-[11px] font-mono text-[#00a2ff]"
                      />
                    </div>
                    <div>
                      <label className="text-[9px] text-zinc-500">Y</label>
                      <input
                        type="number"
                        value={currentTransform.y}
                        onChange={(e) =>
                          onTransformChange(selectedLayerIdx, { y: parseFloat(e.target.value || '0') }, applyAll)
                        }
                        className="w-full bg-[#1c1c20] border border-[#34343c] rounded px-2 py-1 text-[11px] font-mono text-[#00a2ff]"
                      />
                    </div>
                  </div>
                </div>

                {/* Scale */}
                <div className="bg-[#141416] border border-[#2e2e34] rounded-lg p-2.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <button
                      onClick={() => onToggleKeyframe(selectedLayerIdx, 'scale')}
                      className={`flex items-center gap-1 text-[10px] font-bold ${
                        isKeyframed('scale') ? 'text-[#00a2ff]' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <span>◆</span>
                      <span>Scale % (الحجم)</span>
                    </button>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => setScaleLocked(!scaleLocked)}
                        title="ربط النسبة"
                        className="p-0.5 text-zinc-400 hover:text-white"
                      >
                        {scaleLocked ? <Lock className="w-3 h-3 text-[#00a2ff]" /> : <Unlock className="w-3 h-3" />}
                      </button>
                      <button
                        onClick={() => onInterpolateTrack(selectedLayerIdx, 'scale', easing)}
                        className="text-[9px] px-1.5 py-0.5 rounded bg-white/5 hover:bg-[#00a2ff]/25 text-zinc-300"
                      >
                        توليد حركة
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[9px] text-zinc-500">Scale X %</label>
                      <input
                        type="number"
                        value={currentTransform.scaleX}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value || '100');
                          onTransformChange(
                            selectedLayerIdx,
                            scaleLocked ? { scaleX: v, scaleY: v } : { scaleX: v },
                            applyAll
                          );
                        }}
                        className="w-full bg-[#1c1c20] border border-[#34343c] rounded px-2 py-1 text-[11px] font-mono text-[#00a2ff]"
                      />
                    </div>
                    <div>
                      <label className="text-[9px] text-zinc-500">Scale Y %</label>
                      <input
                        type="number"
                        value={currentTransform.scaleY}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value || '100');
                          onTransformChange(
                            selectedLayerIdx,
                            scaleLocked ? { scaleX: v, scaleY: v } : { scaleY: v },
                            applyAll
                          );
                        }}
                        className="w-full bg-[#1c1c20] border border-[#34343c] rounded px-2 py-1 text-[11px] font-mono text-[#00a2ff]"
                      />
                    </div>
                  </div>
                </div>

                {/* Rotation & Opacity */}
                <div className="bg-[#141416] border border-[#2e2e34] rounded-lg p-2.5 space-y-2.5">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <button
                        onClick={() => onToggleKeyframe(selectedLayerIdx, 'rotation')}
                        className={`flex items-center gap-1 text-[10px] font-bold ${
                          isKeyframed('rotation') ? 'text-[#00a2ff]' : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        <span>◆</span>
                        <span>Rotation (الدوران°)</span>
                      </button>
                      <button
                        onClick={() => onInterpolateTrack(selectedLayerIdx, 'rotation', easing)}
                        className="text-[9px] px-1.5 py-0.5 rounded bg-white/5 hover:bg-[#00a2ff]/25 text-zinc-300"
                      >
                        توليد
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        min={-360}
                        max={360}
                        value={currentTransform.rotation}
                        onChange={(e) =>
                          onTransformChange(selectedLayerIdx, { rotation: parseFloat(e.target.value) }, applyAll)
                        }
                        className="flex-1 accent-[#00a2ff]"
                      />
                      <span className="font-mono text-[10px] w-11 text-right text-[#00a2ff]">
                        {currentTransform.rotation}°
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <button
                        onClick={() => onToggleKeyframe(selectedLayerIdx, 'opacity')}
                        className={`flex items-center gap-1 text-[10px] font-bold ${
                          isKeyframed('opacity') ? 'text-[#00a2ff]' : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        <span>◆</span>
                        <span>Opacity (الشفافية %)</span>
                      </button>
                      <button
                        onClick={() => onInterpolateTrack(selectedLayerIdx, 'opacity', easing)}
                        className="text-[9px] px-1.5 py-0.5 rounded bg-white/5 hover:bg-[#00a2ff]/25 text-zinc-300"
                      >
                        توليد
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={currentTransform.opacity}
                        onChange={(e) =>
                          onTransformChange(selectedLayerIdx, { opacity: parseFloat(e.target.value) }, applyAll)
                        }
                        className="flex-1 accent-[#00a2ff]"
                      />
                      <span className="font-mono text-[10px] w-11 text-right text-[#00a2ff]">
                        {currentTransform.opacity}%
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1 border-t border-[#2e2e34]">
                    <span className="text-[9px] text-zinc-400">منحنى الحركة (Easing)</span>
                    <select
                      value={easing}
                      onChange={(e) => setEasing(e.target.value as KeyframeEasing)}
                      className="bg-[#1c1c20] border border-[#34343c] rounded px-1.5 py-0.5 text-[10px]"
                    >
                      <option value="linear">Linear</option>
                      <option value="easeIn">Easy Ease In</option>
                      <option value="easeOut">Easy Ease Out</option>
                      <option value="easeInOut">Easy Ease (In-Out)</option>
                      <option value="hold">Hold Keyframe</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* TAB: OBJECT REMOVAL & TRACK MATTE */}
            {tab === 'erase' && (
              <div className="space-y-3">
                {/* Brush / Magic Wand Object Eraser */}
                <div className="bg-[#141416] border border-[#2e2e34] rounded-lg p-2.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-rose-400 uppercase">إزالة الكائنات (Object Eraser)</span>
                    <button
                      onClick={() => onResetLayerImage(selectedLayerIdx)}
                      title="استعادة الصورة الأصلية للطبقة"
                      className="text-[9px] px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/15 text-zinc-300 flex items-center gap-1"
                    >
                      <RotateCcw className="w-2.5 h-2.5" />
                      <span>استعادة</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      onClick={() => onSetActiveTool(activeTool === 'eraser' ? 'select' : 'eraser')}
                      className={`py-1.5 px-2 rounded border text-[10px] font-semibold flex items-center justify-center gap-1 ${
                        activeTool === 'eraser'
                          ? 'bg-rose-600 border-rose-400 text-white'
                          : 'bg-[#1c1c20] border-[#34343c] text-zinc-300 hover:border-rose-400'
                      }`}
                    >
                      <Eraser className="w-3.5 h-3.5" />
                      <span>فرشاة المسح</span>
                    </button>
                    <button
                      onClick={() => onSetActiveTool(activeTool === 'magic_eraser' ? 'select' : 'magic_eraser')}
                      className={`py-1.5 px-2 rounded border text-[10px] font-semibold flex items-center justify-center gap-1 ${
                        activeTool === 'magic_eraser'
                          ? 'bg-purple-600 border-purple-400 text-white'
                          : 'bg-[#1c1c20] border-[#34343c] text-zinc-300 hover:border-purple-400'
                      }`}
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>ممحاة سحرية</span>
                    </button>
                  </div>

                  {activeTool === 'eraser' && (
                    <div className="space-y-2 pt-1">
                      <div className="grid grid-cols-2 gap-1">
                        {[
                          { id: 'heal', label: '✨ إزالة ذكية (فوتوشوب)', cls: 'bg-emerald-600 border-emerald-400 text-white' },
                          { id: 'clone', label: '🎯 أداة الختم (Clone)', cls: 'bg-amber-500 border-amber-300 text-black font-bold' },
                          { id: 'erase', label: '🧹 مسح شفاف (Alpha)', cls: 'bg-rose-600 border-rose-400 text-white' },
                          { id: 'restore', label: '↩️ استعادة الأصل', cls: 'bg-sky-600 border-sky-400 text-white' },
                        ].map((m) => (
                          <button
                            key={m.id}
                            onClick={() => onSetEraserMode(m.id as EraserMode)}
                            className={`py-1 px-1.5 rounded border text-[9px] font-semibold transition-colors ${
                              eraserMode === m.id
                                ? m.cls
                                : 'bg-[#1c1c20] border-[#34343c] text-zinc-300 hover:border-zinc-500'
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>

                      <div>
                        <div className="flex justify-between text-[9px] text-zinc-400">
                          <span>حجم الفرشاة</span>
                          <span>{brushSize}px</span>
                        </div>
                        <input
                          type="range"
                          min={4}
                          max={120}
                          value={brushSize}
                          onChange={(e) => onSetBrushSize(parseInt(e.target.value, 10))}
                          className="w-full accent-emerald-500"
                        />
                      </div>
                      <div>
                        <div className="flex justify-between text-[9px] text-zinc-400">
                          <span>نعومة الحافة (Hardness)</span>
                          <span>{Math.round(brushHardness * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min={0.1}
                          max={1}
                          step={0.05}
                          value={brushHardness}
                          onChange={(e) => onSetBrushHardness(parseFloat(e.target.value))}
                          className="w-full accent-emerald-500"
                        />
                      </div>

                      {eraserMode === 'heal' && (
                        <p className="text-[9px] text-emerald-300/90 leading-relaxed">
                          ✨ ارسم فوق الكائن وسيتم حذفه وتعبئة مكانه تلقائياً بنفس لون ونسيج الخلفية المحيطة (مثل Photoshop Content-Aware Fill).
                        </p>
                      )}
                      {eraserMode === 'clone' && (
                        <p className="text-[9px] text-amber-300/90 leading-relaxed">
                          🎯 اضغط <kbd className="px-1 bg-white/15 rounded">Alt</kbd> + نقر على الخلفية لتحديد المصدر{' '}
                          {hasCloneSource ? '✓ (تم تحديد المصدر)' : '(لم يُحدد بعد)'}، ثم ارسم فوق الكائن.
                        </p>
                      )}
                      {eraserMode === 'erase' && (
                        <p className="text-[9px] text-zinc-400">
                          يمسح البكسلات إلى شفافية، أو اضغط <kbd className="px-1 bg-white/10 rounded">Alt</kbd>+سحب للاستعادة.
                        </p>
                      )}
                    </div>
                  )}

                  {activeTool === 'magic_eraser' && (
                    <div className="space-y-2 pt-1">
                      <div>
                        <div className="flex justify-between text-[9px] text-zinc-400">
                          <span>حساسية اللون (Tolerance)</span>
                          <span>{magicTolerance}</span>
                        </div>
                        <input
                          type="range"
                          min={5}
                          max={120}
                          value={magicTolerance}
                          onChange={(e) => onSetMagicTolerance(parseInt(e.target.value, 10))}
                          className="w-full accent-purple-500"
                        />
                      </div>
                      <label className="flex items-center justify-between text-[10px] text-zinc-300">
                        <span>تعبئة مكان الكائن من الخلفية (فوتوشوب)</span>
                        <input
                          type="checkbox"
                          checked={magicFillBg}
                          onChange={(e) => onSetMagicFillBg(e.target.checked)}
                          className="accent-emerald-500"
                        />
                      </label>
                      <label className="flex items-center justify-between text-[10px] text-zinc-300">
                        <span>مسح متصل فقط (Contiguous)</span>
                        <input
                          type="checkbox"
                          checked={magicContiguous}
                          onChange={(e) => onSetMagicContiguous(e.target.checked)}
                          className="accent-purple-500"
                        />
                      </label>
                      <p className="text-[9px] text-zinc-500">
                        انقر على الكائن لإزالته وتعبئة مكانه تلقائياً بنفس الخلفية المحيطة.
                      </p>
                    </div>
                  )}
                </div>

                {/* Shape Crop & Track Matte */}
                <div className="bg-[#141416] border border-[#2e2e34] rounded-lg p-2.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-emerald-400 uppercase flex items-center gap-1">
                      <Scissors className="w-3 h-3" />
                      <span>القص والماسك (Track Matte)</span>
                    </span>
                    <label className="flex items-center gap-1 text-[9px] text-zinc-400">
                      <input
                        type="checkbox"
                        checked={invertMask}
                        onChange={(e) => setInvertMask(e.target.checked)}
                        className="accent-emerald-500"
                      />
                      <span>عكس</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-3 gap-1">
                    {(['circle', 'rect', 'rounded', 'heart', 'star', 'polygon'] as MaskShapeType[]).map((sh) => (
                      <button
                        key={sh}
                        onClick={() => onAssignShapeMatte(selectedLayerIdx, sh, invertMask)}
                        className="py-1 rounded bg-[#1c1c20] hover:bg-emerald-600/25 border border-[#34343c] text-[10px]"
                      >
                        ماسك {sh}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-3 gap-1 pt-1 border-t border-[#2e2e34]">
                    {(['circle', 'heart', 'star'] as MaskShapeType[]).map((sh) => (
                      <button
                        key={sh}
                        onClick={() => onApplyShapeCrop(selectedLayerIdx, sh, invertMask)}
                        className="py-1 rounded bg-[#1c1c20] hover:bg-[#00a2ff]/25 border border-[#34343c] text-[9px] text-zinc-300"
                      >
                        قص {sh}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-1.5 pt-1 border-t border-[#2e2e34]">
                    <label className="text-[9px] text-zinc-400 block">تعيين Track Matte من الأصول</label>
                    <select
                      value={sprite.matteKey || ''}
                      onChange={(e) => onAssignLayerMatte(selectedLayerIdx, e.target.value || undefined)}
                      className="w-full bg-[#1c1c20] border border-[#34343c] rounded px-2 py-1 text-[10px] font-mono"
                    >
                      <option value="">بدون ماسك (None)</option>
                      {Object.keys(movie.images).map((k) => (
                        <option key={k} value={k}>
                          {k}
                        </option>
                      ))}
                    </select>
                    {sprite.matteKey && (
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          onClick={() => onBakeMatte(selectedLayerIdx)}
                          className="py-1 rounded bg-amber-600/20 hover:bg-amber-600/35 text-amber-300 text-[10px]"
                        >
                          تثبيت الماسك (Bake)
                        </button>
                        <button
                          onClick={() => onAssignLayerMatte(selectedLayerIdx, undefined)}
                          className="py-1 rounded bg-rose-600/20 hover:bg-rose-600/35 text-rose-300 text-[10px]"
                        >
                          إزالة الماسك
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* TAB: COLOR & EFFECTS */}
            {tab === 'effects' && (
              <div className="space-y-3">
                <div className="bg-[#141416] border border-[#2e2e34] rounded-lg p-2.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-[#00a2ff] uppercase flex items-center gap-1">
                      <Sparkles className="w-3 h-3" />
                      <span>تصحيح الألوان والتلوين</span>
                    </span>
                    <button
                      onClick={() => {
                        setColorAdj(DEFAULT_COLOR_ADJUSTMENT);
                        onResetLayerImage(selectedLayerIdx);
                      }}
                      className="text-[9px] text-zinc-400 hover:text-white"
                    >
                      إعادة الأصلي
                    </button>
                  </div>

                  {[
                    { key: 'brightness', label: 'السطوع', min: -100, max: 100 },
                    { key: 'contrast', label: 'التباين', min: -100, max: 100 },
                    { key: 'saturation', label: 'التشبع', min: -100, max: 100 },
                    { key: 'hue', label: 'درجة اللون (Hue)', min: -180, max: 180 },
                    { key: 'tintStrength', label: 'شدة صبغة اللون (Tint)', min: 0, max: 100 },
                  ].map((item) => (
                    <div key={item.key}>
                      <div className="flex justify-between text-[9px] text-zinc-400">
                        <span>{item.label}</span>
                        <span className="font-mono">{(colorAdj as any)[item.key]}</span>
                      </div>
                      <input
                        type="range"
                        min={item.min}
                        max={item.max}
                        value={(colorAdj as any)[item.key]}
                        onChange={(e) =>
                          setColorAdj({ ...colorAdj, [item.key]: parseInt(e.target.value, 10) })
                        }
                        className="w-full accent-[#00a2ff]"
                      />
                    </div>
                  ))}

                  <div className="flex items-center gap-2">
                    <span className="text-[9px] text-zinc-400">لون الصبغة:</span>
                    <input
                      type="color"
                      value={colorAdj.tintHex}
                      onChange={(e) => setColorAdj({ ...colorAdj, tintHex: e.target.value })}
                      className="w-8 h-6 rounded bg-transparent border border-[#34343c]"
                    />
                  </div>

                  <div className="pt-2 border-t border-[#2e2e34] space-y-2">
                    <label className="flex items-center justify-between text-[10px]">
                      <span>تدرج لوني (Gradient Overlay)</span>
                      <input
                        type="checkbox"
                        checked={colorAdj.gradEnabled}
                        onChange={(e) => setColorAdj({ ...colorAdj, gradEnabled: e.target.checked })}
                        className="accent-[#00a2ff]"
                      />
                    </label>
                    {colorAdj.gradEnabled && (
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="color"
                          value={colorAdj.gradC1}
                          onChange={(e) => setColorAdj({ ...colorAdj, gradC1: e.target.value })}
                          className="w-full h-7 rounded bg-transparent border border-[#34343c]"
                        />
                        <input
                          type="color"
                          value={colorAdj.gradC2}
                          onChange={(e) => setColorAdj({ ...colorAdj, gradC2: e.target.value })}
                          className="w-full h-7 rounded bg-transparent border border-[#34343c]"
                        />
                      </div>
                    )}
                  </div>

                  <button
                    onClick={() => onApplyColorAdjustment(selectedLayerIdx, colorAdj)}
                    className="w-full py-2 rounded bg-[#00a2ff] hover:bg-[#008ee0] text-white font-semibold text-[11px]"
                  >
                    تطبيق التعديلات اللونية على الطبقة
                  </button>
                </div>
              </div>
            )}
            {tab === 'presets' && (
          <div className="space-y-3">
            <div className="text-[10px] font-bold text-[#00a2ff] uppercase tracking-wider">
              Motion & Effects Presets
            </div>
            <p className="text-[10px] text-zinc-400 leading-relaxed">
              احفظ حركة الطبقة (مفتاح الإطارات + الـ easing) وتأثيراتها اللونية كـ Preset، ثم طبّقها على أي
              طبقة في أي ملف SVGA/VAP/PAG — أو صدّرها كملف JSON وشاركها.
            </p>

            {/* Save current layer as preset */}
            <div className="bg-[#141416] border border-[#2e2e34] rounded p-2.5 space-y-2">
              <div className="text-[10px] font-semibold text-zinc-300">حفظ الطبقة المحددة كـ Preset</div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  placeholder="اسم الـ Preset..."
                  className="flex-1 bg-[#0f1012] border border-[#34343c] rounded px-2 py-1.5 text-[11px] text-white outline-none focus:border-[#00a2ff]"
                />
                <button
                  onClick={() => {
                    onSavePreset(presetName);
                    setPresetName('');
                  }}
                  disabled={selectedLayerIdx === null}
                  className="px-2.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-[10px] font-bold flex items-center gap-1"
                >
                  <Save className="w-3 h-3" />
                  حفظ
                </button>
              </div>
              {selectedLayerIdx === null && (
                <div className="text-[9px] text-amber-400">⚠ حدد طبقة من التايم لاين أولاً</div>
              )}
            </div>

            {/* Import / Export */}
            <div className="flex gap-1.5">
              <label className="flex-1 cursor-pointer">
                <input
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onImportPresets(f);
                    e.target.value = '';
                  }}
                />
                <span className="w-full py-1.5 rounded bg-[#2a2a30] hover:bg-[#34343c] text-zinc-200 text-[10px] font-semibold flex items-center justify-center gap-1">
                  <Upload className="w-3 h-3" /> استيراد JSON
                </span>
              </label>
            </div>

            {/* Preset list */}
            <div className="space-y-1.5">
              {presets.length === 0 && (
                <div className="text-[10px] text-zinc-500 text-center py-4">
                  لا توجد presets — احفظ حركة طبقة من الأعلى
                </div>
              )}
              {presets.map((p) => (
                <div
                  key={p.id}
                  className="bg-[#141416] border border-[#2e2e34] rounded p-2 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-white truncate flex-1">{p.name}</span>
                    <div className="flex gap-1 shrink-0">
                      {p.motion && (
                        <span className="px-1 py-0.5 rounded bg-[#00a2ff]/20 text-[#00a2ff] text-[8px] font-bold">
                          حركة
                        </span>
                      )}
                      {p.effects && (
                        <span className="px-1 py-0.5 rounded bg-fuchsia-600/20 text-fuchsia-400 text-[8px] font-bold">
                          تأثير
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-[8px] text-zinc-500 font-mono">
                    {p.motion ? `${p.motion.frames.length} frames` : ''}
                    {p.motion && p.effects ? ' + ' : ''}
                    {p.effects ? 'color fx' : ''}
                  </div>
                  <div className="flex gap-1">
                    <button
                      onClick={() => onApplyPreset(p.id)}
                      disabled={selectedLayerIdx === null}
                      className="flex-1 py-1 rounded bg-[#00a2ff] hover:bg-[#008ee0] disabled:opacity-40 text-white text-[10px] font-bold"
                    >
                      تطبيق على الطبقة
                    </button>
                    <button
                      onClick={() => onExportPreset(p.id)}
                      title="تصدير كملف JSON"
                      className="px-1.5 py-1 rounded bg-[#2a2a30] hover:bg-[#34343c] text-zinc-300"
                    >
                      <Download className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => onDeletePreset(p.id)}
                      title="حذف"
                      className="px-1.5 py-1 rounded bg-rose-600/20 hover:bg-rose-600/40 text-rose-400"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

export default memo(StudioInspector);
