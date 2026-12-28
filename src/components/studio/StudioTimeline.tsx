import React, { memo, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  CircleDot,
  Copy,
  Eye,
  EyeOff,
  Lock,
  Pencil,
  Trash2,
  Unlock,
} from 'lucide-react';
import { SVGAMovieEntity } from '../../types';
import { StudioLayerMeta, TrackProperty } from './studioTypes';

interface StudioTimelineProps {
  movie: SVGAMovieEntity;
  layerMetas: StudioLayerMeta[];
  thumbUrls: Record<string, string>;
  selectedLayerIdx: number | null;
  currentFrame: number;
  onSelectLayer: (idx: number) => void;
  onSeekFrame: (frame: number) => void;
  onToggleVisible: (idx: number) => void;
  onToggleSolo: (idx: number) => void;
  onToggleLock: (idx: number) => void;
  onToggleExpand: (idx: number) => void;
  onRenameLayer: (idx: number, name: string) => void;
  onMoveLayerOrder: (fromIdx: number, toIdx: number) => void;
  onDuplicateLayer: (idx: number) => void;
  onDeleteLayer: (idx: number) => void;
  allLayersSelected?: boolean;
  onSelectAllLayers?: () => void;
  onDeleteAllLayers?: () => void;
  onToggleKeyframe: (idx: number, prop: TrackProperty, frameIdx: number) => void;
  onTrimLayerRange: (idx: number, newStart: number, newEnd: number) => void;
  onShiftLayerFrames: (idx: number, deltaFrames: number) => void;
}

const TRACK_LABELS: Array<{ prop: TrackProperty; label: string }> = [
  { prop: 'position', label: 'Position' },
  { prop: 'scale', label: 'Scale' },
  { prop: 'rotation', label: 'Rotation' },
  { prop: 'opacity', label: 'Opacity' },
];

const CHECKER_BG: React.CSSProperties = {
  backgroundImage:
    'conic-gradient(#2a2a2e 0.25turn, #1e1e22 0.25turn 0.5turn, #2a2a2e 0.5turn 0.75turn, #1e1e22 0.75turn)',
  backgroundSize: '6px 6px',
};

function StudioTimeline({
  movie,
  layerMetas,
  thumbUrls,
  selectedLayerIdx,
  currentFrame,
  onSelectLayer,
  onSeekFrame,
  onToggleVisible,
  onToggleSolo,
  onToggleLock,
  onToggleExpand,
  onRenameLayer,
  onMoveLayerOrder,
  onDuplicateLayer,
  onDeleteLayer,
  allLayersSelected = false,
  onSelectAllLayers,
  onDeleteAllLayers,
  onToggleKeyframe,
  onTrimLayerRange,
  onShiftLayerFrames,
}: StudioTimelineProps) {
  const [pxPerFrame, setPxPerFrame] = useState(16);
  const [editingNameIdx, setEditingNameIdx] = useState<number | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const dragLayerIdxRef = useRef<number | null>(null);
  const rulerRef = useRef<HTMLDivElement>(null);
  const leftScrollRef = useRef<HTMLDivElement>(null);
  const rightScrollRef = useRef<HTMLDivElement>(null);
  const syncingScrollRef = useRef(false);

  const totalFrames = Math.max(1, movie.params.frames || 1);
  const trackWidth = Math.max(400, totalFrames * pxPerFrame);

  const layerSpans = useMemo(() => {
    return movie.sprites.map((sprite) => {
      let start = -1;
      let end = -1;
      for (let i = 0; i < sprite.frames.length; i++) {
        if ((sprite.frames[i]?.alpha ?? 0) > 0.001) {
          if (start === -1) start = i;
          end = i;
        }
      }
      if (start === -1) return { start: 0, end: 0, empty: true };
      return { start, end, empty: false };
    });
  }, [movie.sprites]);

  const tickIndices = useMemo(() => {
    const step = pxPerFrame >= 18 ? 1 : pxPerFrame >= 10 ? 5 : 10;
    const arr: number[] = [];
    for (let f = 0; f < totalFrames; f += step) arr.push(f);
    return arr;
  }, [totalFrames, pxPerFrame]);

  const syncVerticalScroll = (source: 'left' | 'right') => {
    if (syncingScrollRef.current) return;
    syncingScrollRef.current = true;
    const left = leftScrollRef.current;
    const right = rightScrollRef.current;
    if (left && right) {
      if (source === 'left') right.scrollTop = left.scrollTop;
      else left.scrollTop = right.scrollTop;
    }
    requestAnimationFrame(() => {
      syncingScrollRef.current = false;
    });
  };

  const startEditingName = (idx: number, currentName: string) => {
    setEditingNameIdx(idx);
    setEditingValue(currentName);
  };

  const commitRename = (idx: number) => {
    const trimmed = editingValue.trim();
    if (trimmed) onRenameLayer(idx, trimmed);
    setEditingNameIdx(null);
  };

  const handleRulerMouseDown = (e: React.MouseEvent) => {
    const updateFromClientX = (clientX: number) => {
      const el = rulerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const x = clientX - rect.left;
      const f = Math.max(0, Math.min(totalFrames - 1, Math.floor(x / pxPerFrame)));
      onSeekFrame(f);
    };

    updateFromClientX(e.clientX);
    const onMove = (ev: MouseEvent) => updateFromClientX(ev.clientX);
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleBarDrag = (
    e: React.MouseEvent,
    idx: number,
    mode: 'move' | 'trim_in' | 'trim_out',
    origStart: number,
    origEnd: number
  ) => {
    e.stopPropagation();
    const startX = e.clientX;
    const onUp = (ev: MouseEvent) => {
      window.removeEventListener('mouseup', onUp);
      const deltaFrames = Math.round((ev.clientX - startX) / pxPerFrame);
      if (deltaFrames === 0) return;

      if (mode === 'move') {
        onShiftLayerFrames(idx, deltaFrames);
      } else if (mode === 'trim_in') {
        const nextStart = Math.max(0, Math.min(origEnd, origStart + deltaFrames));
        onTrimLayerRange(idx, nextStart, origEnd);
      } else {
        const nextEnd = Math.max(origStart, Math.min(totalFrames - 1, origEnd + deltaFrames));
        onTrimLayerRange(idx, origStart, nextEnd);
      }
    };
    window.addEventListener('mouseup', onUp);
  };

  return (
    <section className="h-64 bg-[#1a1a1e] border-t border-[#2e2e34] flex flex-col shrink-0 select-none text-zinc-200 text-xs">
      {/* Timeline Header Bar */}
      <div className="h-7 bg-[#222227] border-b border-[#2e2e34] px-3 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-300">
            Timeline & Layers ({movie.sprites.length})
          </span>
          <span className="text-[10px] font-mono text-[#00a2ff]">
            CTI: #{currentFrame + 1} / {totalFrames}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[9px] text-zinc-400">تكبير الخط الزمني:</span>
          <input
            type="range"
            min={6}
            max={34}
            value={pxPerFrame}
            onChange={(e) => setPxPerFrame(parseInt(e.target.value, 10))}
            className="w-24 accent-[#00a2ff]"
          />
        </div>
      </div>

      {/* Split Columns + Scrubbable Timeline */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* LEFT: AE Layer Controls with Thumbnails */}
        <div className="w-[450px] shrink-0 border-r border-[#2e2e34] flex flex-col bg-[#18181c]">
          {/* Column Titles */}
          <div className="h-6 bg-[#202026] border-b border-[#2e2e34] px-2 flex items-center text-[9px] font-bold text-zinc-400 uppercase tracking-wider shrink-0">
            <span className="w-6 text-center">#</span>
            <span className="w-6 text-center" title="إظهار/إخفاء">👁</span>
            <span className="w-5 text-center" title="عزل (Solo)">◉</span>
            <span className="w-5 text-center" title="قفل (Lock)">🔒</span>
            <span className="flex-1 px-2">Layer / Thumbnail / Name</span>
            <span className="w-24 text-center flex items-center justify-center gap-1">
              {onSelectAllLayers && (
                <button
                  onClick={onSelectAllLayers}
                  title="تحديد كل الطبقات (Ctrl+A)"
                  className={`px-1 py-0.5 rounded text-[8px] font-bold ${
                    allLayersSelected
                      ? 'bg-[#00a2ff] text-white'
                      : 'bg-white/10 text-zinc-300 hover:bg-white/20'
                  }`}
                >
                  الكل
                </button>
              )}
              {onDeleteAllLayers && (
                <button
                  onClick={onDeleteAllLayers}
                  title="حذف كل الطبقات"
                  className="px-1 py-0.5 rounded text-[8px] font-bold bg-rose-600/80 text-white hover:bg-rose-600"
                >
                  حذف الكل
                </button>
              )}
            </span>
          </div>

          <div
            ref={leftScrollRef}
            onScroll={() => syncVerticalScroll('left')}
            className="flex-1 overflow-y-auto"
          >
            {movie.sprites.length === 0 && (
              <div className="py-10 text-center text-[11px] text-zinc-500">
                لا توجد طبقات في التايم لاين
              </div>
            )}
            {movie.sprites.map((sprite, idx) => {
              const meta = layerMetas[idx];
              const isSelected = selectedLayerIdx === idx;
              const visible = meta ? meta.visible : true;
              const solo = meta ? meta.solo : false;
              const locked = meta ? meta.locked : false;
              const expanded = meta ? meta.expanded : false;
              const color = meta?.colorLabel || '#3b82f6';
              const displayName = sprite.imageKey || meta?.name || `Layer ${idx + 1}`;
              const thumbUrl = sprite.imageKey ? thumbUrls[sprite.imageKey] : undefined;

              return (
                <div key={meta?.id || idx} className="border-b border-[#24242a]">
                  {/* Main Layer Row */}
                  <div
                    draggable={editingNameIdx !== idx}
                    onDragStart={() => {
                      dragLayerIdxRef.current = idx;
                    }}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      const from = dragLayerIdxRef.current;
                      dragLayerIdxRef.current = null;
                      if (from !== null && from !== idx) onMoveLayerOrder(from, idx);
                    }}
                    onClick={() => onSelectLayer(idx)}
                    className={`h-8 px-2 flex items-center text-[11px] cursor-pointer transition-colors ${
                      allLayersSelected
                        ? 'bg-fuchsia-600/25 text-white'
                        : isSelected
                          ? 'bg-[#00a2ff]/20 text-white'
                          : 'hover:bg-white/5 text-zinc-300'
                    }`}
                  >
                    <span className="w-6 text-center font-mono text-[9px] text-zinc-500">{idx + 1}</span>

                    {/* Eye */}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleVisible(idx);
                      }}
                      title={visible ? 'إخفاء الطبقة' : 'إظهار الطبقة'}
                      className={`w-6 flex items-center justify-center ${
                        visible ? 'text-zinc-200 hover:text-[#00a2ff]' : 'text-zinc-600'
                      }`}
                    >
                      {visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    </button>

                    {/* Solo */}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleSolo(idx);
                      }}
                      title="عزل الطبقة (Solo)"
                      className={`w-5 flex items-center justify-center ${
                        solo ? 'text-amber-400' : 'text-zinc-600 hover:text-zinc-300'
                      }`}
                    >
                      <CircleDot className="w-3 h-3" />
                    </button>

                    {/* Lock */}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleLock(idx);
                      }}
                      title={locked ? 'إلغاء القفل' : 'قفل الطبقة'}
                      className={`w-5 flex items-center justify-center ${
                        locked ? 'text-rose-400' : 'text-zinc-600 hover:text-zinc-300'
                      }`}
                    >
                      {locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                    </button>

                    {/* Expand + Color Label + Thumbnail + Name */}
                    <div className="flex-1 flex items-center gap-1.5 min-w-0 px-1">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleExpand(idx);
                        }}
                        className="text-zinc-400 hover:text-white shrink-0"
                      >
                        {expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                      </button>

                      <span className="w-1.5 h-5 rounded-[2px] shrink-0" style={{ backgroundColor: color }} />

                      {/* Layer Image Thumbnail */}
                      <div
                        className="w-6 h-6 rounded border border-white/15 shrink-0 flex items-center justify-center overflow-hidden"
                        style={CHECKER_BG}
                      >
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={displayName}
                            className="max-w-full max-h-full object-contain pointer-events-none"
                          />
                        ) : (
                          <span className="text-[8px] text-zinc-500">?</span>
                        )}
                      </div>

                      {editingNameIdx === idx ? (
                        <input
                          autoFocus
                          value={editingValue}
                          onChange={(e) => setEditingValue(e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                          onBlur={() => commitRename(idx)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename(idx);
                            if (e.key === 'Escape') setEditingNameIdx(null);
                          }}
                          className="flex-1 min-w-0 bg-[#121215] border border-[#00a2ff] rounded px-1.5 py-0.5 text-[10px] font-mono text-white outline-none"
                        />
                      ) : (
                        <span
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            startEditingName(idx, displayName);
                          }}
                          title={`${displayName} — انقر مرتين لتعديل الاسم الحقيقي`}
                          className={`truncate font-mono text-[10px] ${!visible ? 'line-through opacity-50' : ''}`}
                        >
                          {displayName}
                        </span>
                      )}

                      {sprite.matteKey && (
                        <span className="text-[8px] px-1 rounded bg-emerald-500/20 text-emerald-300 shrink-0">
                          M
                        </span>
                      )}
                      {meta?.isDynamicTag && (
                        <span className="text-[8px] px-1 rounded bg-amber-500/20 text-amber-300 shrink-0">
                          Tag
                        </span>
                      )}
                    </div>

                    {/* Layer Quick Actions (including explicit Rename button) */}
                    <div
                      className="w-24 flex items-center justify-end gap-0.5 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        onClick={() => startEditingName(idx, displayName)}
                        title="تعديل اسم الطبقة (imageKey)"
                        className="p-1 text-zinc-400 hover:text-amber-300"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => idx > 0 && onMoveLayerOrder(idx, idx - 1)}
                        disabled={idx === 0}
                        title="تحريك لأعلى"
                        className="p-0.5 text-zinc-400 hover:text-white disabled:opacity-25"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => idx < movie.sprites.length - 1 && onMoveLayerOrder(idx, idx + 1)}
                        disabled={idx === movie.sprites.length - 1}
                        title="تحريك لأسفل"
                        className="p-0.5 text-zinc-400 hover:text-white disabled:opacity-25"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => onDuplicateLayer(idx)}
                        title="استنساخ"
                        className="p-0.5 text-zinc-400 hover:text-[#00a2ff]"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => onDeleteLayer(idx)}
                        title="حذف"
                        className="p-0.5 text-zinc-400 hover:text-rose-400"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* Expanded Property Tracks */}
                  {expanded &&
                    TRACK_LABELS.map((tr) => {
                      const hasKfHere = meta?.keyframes[tr.prop].includes(currentFrame);
                      return (
                        <div
                          key={tr.prop}
                          className="h-6 pl-16 pr-2 bg-[#141418] border-t border-[#202026] flex items-center justify-between text-[10px] text-zinc-400"
                        >
                          <span>{tr.label}</span>
                          <button
                            onClick={() => onToggleKeyframe(idx, tr.prop, currentFrame)}
                            title="إضافة/إزالة Keyframe عند الإطار الحالي"
                            className={`text-xs leading-none ${
                              hasKfHere ? 'text-[#00a2ff]' : 'text-zinc-600 hover:text-zinc-300'
                            }`}
                          >
                            ◆
                          </button>
                        </div>
                      );
                    })}
                </div>
              );
            })}
          </div>
        </div>

        {/* RIGHT: Frame Ruler, Duration Bars (with thumbnails) & Keyframes */}
        <div
          ref={rightScrollRef}
          onScroll={() => syncVerticalScroll('right')}
          className="flex-1 overflow-x-auto overflow-y-auto relative bg-[#141416]"
        >
          <div style={{ width: trackWidth }} className="min-h-full relative">
            {/* Frame Ruler */}
            <div
              ref={rulerRef}
              onMouseDown={handleRulerMouseDown}
              className="h-6 bg-[#202026] border-b border-[#2e2e34] relative cursor-pointer sticky top-0 z-20"
            >
              {tickIndices.map((f) => (
                <div
                  key={f}
                  style={{ left: f * pxPerFrame }}
                  className="absolute top-0 bottom-0 border-l border-white/15 pointer-events-none"
                >
                  <span className="text-[8px] font-mono text-zinc-400 pl-0.5 leading-none block mt-0.5">
                    {f + 1}
                  </span>
                </div>
              ))}

              {/* Playhead Handle on Ruler */}
              <div
                style={{ left: currentFrame * pxPerFrame + pxPerFrame / 2 - 5 }}
                className="absolute top-0 w-2.5 h-3.5 bg-[#00a2ff] rounded-b-sm pointer-events-none shadow"
              />
            </div>

            {/* Playhead Vertical Line across all tracks */}
            <div
              style={{ left: currentFrame * pxPerFrame + pxPerFrame / 2 }}
              className="absolute top-6 bottom-0 w-px bg-[#00a2ff] z-10 pointer-events-none"
            />

            {/* Layer Timeline Bars */}
            {movie.sprites.map((sprite, idx) => {
              const meta = layerMetas[idx];
              const color = meta?.colorLabel || '#3b82f6';
              const expanded = meta ? meta.expanded : false;
              const { start, end, empty } = layerSpans[idx] || { start: 0, end: 0, empty: true };
              const barLeft = start * pxPerFrame;
              const barWidth = Math.max(pxPerFrame, (end - start + 1) * pxPerFrame);
              const thumbUrl = sprite.imageKey ? thumbUrls[sprite.imageKey] : undefined;
              const displayName = sprite.imageKey || meta?.name || `Layer ${idx + 1}`;

              return (
                <div key={meta?.id || idx} className="border-b border-[#24242a]">
                  {/* Layer Span Row (height matches h-8 on left!) */}
                  <div
                    onClick={() => onSelectLayer(idx)}
                    className={`h-8 relative ${selectedLayerIdx === idx ? 'bg-[#00a2ff]/5' : ''}`}
                  >
                    {!empty && (
                      <div
                        onMouseDown={(e) => handleBarDrag(e, idx, 'move', start, end)}
                        title={`${displayName} (${start + 1} → ${end + 1})`}
                        style={{
                          left: barLeft,
                          width: barWidth,
                          backgroundColor: `${color}55`,
                          borderColor: color,
                        }}
                        className="absolute top-1 bottom-1 rounded-sm border cursor-grab active:cursor-grabbing flex items-center justify-between overflow-hidden"
                      >
                        {/* Trim In Handle */}
                        <div
                          onMouseDown={(e) => handleBarDrag(e, idx, 'trim_in', start, end)}
                          title="اسحب لقص البداية (In Point)"
                          className="w-1.5 h-full cursor-ew-resize hover:bg-white/60 shrink-0"
                        />

                        {/* Thumbnail & label inside duration bar */}
                        {barWidth >= 32 && (
                          <div className="flex items-center gap-1 px-1 min-w-0 flex-1 pointer-events-none">
                            {thumbUrl && (
                              <img
                                src={thumbUrl}
                                alt=""
                                className="w-4 h-4 object-contain rounded-[2px] bg-black/30 shrink-0"
                              />
                            )}
                            {barWidth >= 70 && (
                              <span className="text-[9px] font-mono text-white/90 truncate">
                                {displayName}
                              </span>
                            )}
                          </div>
                        )}

                        {/* Trim Out Handle */}
                        <div
                          onMouseDown={(e) => handleBarDrag(e, idx, 'trim_out', start, end)}
                          title="اسحب لقص النهاية (Out Point)"
                          className="w-1.5 h-full cursor-ew-resize hover:bg-white/60 shrink-0"
                        />
                      </div>
                    )}
                  </div>

                  {/* Keyframe Diamond Rows when expanded */}
                  {expanded &&
                    TRACK_LABELS.map((tr) => {
                      const kfList = meta?.keyframes[tr.prop] || [];
                      return (
                        <div
                          key={tr.prop}
                          className="h-6 relative bg-[#141418] border-t border-[#202026]"
                        >
                          {kfList.map((fIdx) => (
                            <button
                              key={fIdx}
                              onClick={(e) => {
                                e.stopPropagation();
                                onSeekFrame(fIdx);
                              }}
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                onToggleKeyframe(idx, tr.prop, fIdx);
                              }}
                              title={`Keyframe @ Frame ${fIdx + 1} (انقر مرتين للحذف)`}
                              style={{ left: fIdx * pxPerFrame + pxPerFrame / 2 - 5 }}
                              className={`absolute top-1 text-[11px] leading-none transition-transform hover:scale-125 ${
                                fIdx === currentFrame ? 'text-amber-400' : 'text-[#00a2ff]'
                              }`}
                            >
                              ◆
                            </button>
                          ))}
                        </div>
                      );
                    })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

export default memo(StudioTimeline);
