import React, { memo, useEffect, useState } from 'react';
import {
  Check,
  Download,
  FileAudio,
  FolderOpen,
  ImagePlus,
  Layers,
  Plus,
  RefreshCw,
  Tag,
  Trash2,
} from 'lucide-react';
import { SVGAMovieEntity } from '../../types';
import { StudioLayerMeta, VAPXTagItem } from './studioTypes';

interface StudioAssetsTagsPanelProps {
  movie: SVGAMovieEntity;
  layerMetas: StudioLayerMeta[];
  thumbUrls: Record<string, string>;
  vapxTags: VAPXTagItem[];
  audioBlob: Blob | null;
  selectedLayerIdx: number | null;
  selectedTagId: string | null;
  onSelectLayer: (idx: number) => void;
  onSelectTag: (id: string | null) => void;
  onImportImageLayer: (file: File) => void;
  onInjectFileIntoComp: (file: File) => void;
  onReplaceAssetBytes: (imageKey: string, file: File) => void;
  onDownloadAsset: (imageKey: string) => void;
  onDeleteUnusedAssets: () => void;
  onRenameLayerKey: (layerIdx: number, nextKey: string, isDynamicTag: boolean) => void;
  onAddVapxTag: (tag: Omit<VAPXTagItem, 'id'>) => void;
  onUpdateVapxTag: (id: string, patch: Partial<VAPXTagItem>) => void;
  onDeleteVapxTag: (id: string) => void;
  onInjectAudio: (file: File | null) => void;
}

const SVGA_TAG_PRESETS = ['avatar', 'user_avatar', 'nick', 'username', 'badge', 'gift_icon', 'title', 'level'];

function StudioAssetsTagsPanel({
  movie,
  layerMetas,
  thumbUrls,
  vapxTags,
  audioBlob,
  selectedLayerIdx,
  selectedTagId,
  onSelectLayer,
  onSelectTag,
  onImportImageLayer,
  onInjectFileIntoComp,
  onReplaceAssetBytes,
  onDownloadAsset,
  onDeleteUnusedAssets,
  onRenameLayerKey,
  onAddVapxTag,
  onUpdateVapxTag,
  onDeleteVapxTag,
  onInjectAudio,
}: StudioAssetsTagsPanelProps) {
  const [activeTab, setActiveTab] = useState<'assets' | 'tags' | 'inject'>('assets');
  const [newTagName, setNewTagName] = useState('user_name');
  const [newTagType, setNewTagType] = useState<'txt' | 'img'>('txt');

  const imageKeys = Object.keys(movie.images || {});
  const compW = movie.params.viewBoxWidth || 500;
  const compH = movie.params.viewBoxHeight || 500;
  const totalFrames = Math.max(1, movie.params.frames || 1);

  const selectedSprite = selectedLayerIdx !== null ? movie.sprites[selectedLayerIdx] : null;
  const selectedMeta = selectedLayerIdx !== null ? layerMetas[selectedLayerIdx] : null;
  const selectedTag = vapxTags.find((t) => t.id === selectedTagId) || null;
  const [svgaTagDraft, setSvgaTagDraft] = useState('');

  useEffect(() => {
    setSvgaTagDraft(selectedSprite?.imageKey || '');
  }, [selectedLayerIdx, selectedSprite?.imageKey]);

  return (
    <aside className="w-64 bg-[#1c1c20] border-r border-[#2e2e34] flex flex-col shrink-0 select-none text-zinc-200 text-xs">
      {/* Panel Tabs (AE Project / Tags / Inject) */}
      <div className="flex border-b border-[#2e2e34] bg-[#161619] shrink-0">
        <button
          onClick={() => setActiveTab('assets')}
          className={`flex-1 py-2 text-[11px] font-semibold flex items-center justify-center gap-1 border-b-2 transition-colors ${
            activeTab === 'assets'
              ? 'border-[#00a2ff] text-white bg-[#1c1c20]'
              : 'border-transparent text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span>الأصول</span>
        </button>
        <button
          onClick={() => setActiveTab('tags')}
          className={`flex-1 py-2 text-[11px] font-semibold flex items-center justify-center gap-1 border-b-2 transition-colors ${
            activeTab === 'tags'
              ? 'border-amber-400 text-amber-300 bg-[#1c1c20]'
              : 'border-transparent text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Tag className="w-3.5 h-3.5" />
          <span>التاقرات</span>
        </button>
        <button
          onClick={() => setActiveTab('inject')}
          className={`flex-1 py-2 text-[11px] font-semibold flex items-center justify-center gap-1 border-b-2 transition-colors ${
            activeTab === 'inject'
              ? 'border-emerald-400 text-emerald-300 bg-[#1c1c20]'
              : 'border-transparent text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>الحقن</span>
        </button>
      </div>

      {/* Tab 1: Unpacked Assets Bin */}
      {activeTab === 'assets' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="p-2 border-b border-[#2e2e34] flex items-center justify-between gap-1 bg-[#18181b]">
            <span className="text-[10px] font-mono text-zinc-400 uppercase">
              Project Bin ({imageKeys.length})
            </span>
            <div className="flex items-center gap-1">
              <label
                title="إضافة صورة كطبقة جديدة"
                className="px-2 py-1 rounded bg-[#00a2ff] hover:bg-[#008ee0] text-white text-[10px] font-semibold cursor-pointer flex items-center gap-1"
              >
                <ImagePlus className="w-3 h-3" />
                <span>صورة</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onImportImageLayer(f);
                    e.target.value = '';
                  }}
                />
              </label>
              <button
                onClick={onDeleteUnusedAssets}
                title="تنظيف الأصول غير المستخدمة"
                className="p-1 rounded bg-white/5 hover:bg-rose-500/20 text-zinc-400 hover:text-rose-300"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
            {imageKeys.length === 0 && (
              <div className="text-center py-8 text-zinc-500 text-[11px]">
                لا توجد أصول بعد. ارفع ملفاً للتفكيك أو أضف صورة.
              </div>
            )}
            {imageKeys.map((key) => {
              const bytes = movie.images[key];
              const usedInIndex = movie.sprites.findIndex((s) => s.imageKey === key || s.matteKey === key);
              const isSelected = selectedLayerIdx !== null && usedInIndex === selectedLayerIdx;
              const url = thumbUrls[key];

              return (
                <div
                  key={key}
                  onClick={() => usedInIndex >= 0 && onSelectLayer(usedInIndex)}
                  className={`p-1.5 rounded border flex items-center gap-2 cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-[#00a2ff]/15 border-[#00a2ff]'
                      : 'bg-[#141416] border-[#2a2a30] hover:border-zinc-500'
                  }`}
                >
                  <div
                    className="w-9 h-9 rounded shrink-0 flex items-center justify-center overflow-hidden border border-white/10"
                    style={{
                      backgroundImage:
                        'conic-gradient(#2a2a2e 0.25turn, #1e1e22 0.25turn 0.5turn, #2a2a2e 0.5turn 0.75turn, #1e1e22 0.75turn)',
                      backgroundSize: '8px 8px',
                    }}
                  >
                    {url && (
                      <img
                        src={url}
                        alt={key}
                        className="max-w-full max-h-full object-contain"
                      />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-mono text-[10px] text-zinc-100 truncate">{key}</div>
                    <div className="text-[9px] text-zinc-500 flex items-center gap-1.5 mt-0.5">
                      <span>{(bytes.length / 1024).toFixed(1)} KB</span>
                      <span>•</span>
                      <span className={usedInIndex >= 0 ? 'text-emerald-400' : 'text-amber-400'}>
                        {usedInIndex >= 0 ? `Layer #${usedInIndex + 1}` : 'Unused'}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1" onClick={(e) => e.stopPropagation()}>
                    <label
                      title="استبدال هذا الأصل"
                      className="p-1 rounded bg-white/5 hover:bg-[#00a2ff]/30 text-zinc-300 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) onReplaceAssetBytes(key, f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <button
                      onClick={() => onDownloadAsset(key)}
                      title="تنزيل PNG"
                      className="p-1 rounded bg-white/5 hover:bg-white/15 text-zinc-300"
                    >
                      <Download className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Tab 2: Tags (SVGA Dynamic Keys + VAPX Tags) */}
      {activeTab === 'tags' && (
        <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
          {/* SVGA Dynamic Tag for Selected Layer */}
          <div className="bg-[#141416] border border-[#2e2e34] rounded-lg p-2.5 space-y-2">
            <div className="text-[10px] font-bold text-[#00a2ff] uppercase tracking-wider">
              تاق طبقة SVGA (Dynamic Key)
            </div>
            {selectedSprite && selectedMeta && selectedLayerIdx !== null ? (
              <>
                <div className="flex gap-1">
                  <input
                    type="text"
                    value={svgaTagDraft}
                    onChange={(e) => setSvgaTagDraft(e.target.value)}
                    onBlur={() => {
                      const t = svgaTagDraft.trim();
                      if (t && t !== selectedSprite.imageKey) onRenameLayerKey(selectedLayerIdx, t, true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        const t = svgaTagDraft.trim();
                        if (t) onRenameLayerKey(selectedLayerIdx, t, true);
                      }
                    }}
                    placeholder="مثال: avatar أو nick"
                    className="flex-1 bg-[#1f1f24] border border-[#34343c] rounded px-2 py-1 text-[11px] font-mono text-white outline-none focus:border-[#00a2ff]"
                  />
                  <button
                    onClick={() => {
                      const t = svgaTagDraft.trim();
                      if (t) onRenameLayerKey(selectedLayerIdx, t, true);
                    }}
                    title="تطبيق التاق"
                    className="px-2 py-1 rounded bg-[#00a2ff] hover:bg-[#008ee0] text-white"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex flex-wrap gap-1">
                  {SVGA_TAG_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      onClick={() => {
                        setSvgaTagDraft(preset);
                        onRenameLayerKey(selectedLayerIdx, preset, true);
                      }}
                      className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-[#00a2ff]/25 text-[9px] font-mono text-zinc-300 border border-white/10"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <p className="text-[9px] text-zinc-500 leading-relaxed">
                  تعيين `imageKey` باسم تاق (مثل `avatar`) يتيح للتطبيقات استبدال الصورة برمجياً داخل SVGA.
                </p>
              </>
            ) : (
              <p className="text-[10px] text-zinc-500">اختر طبقة من الجدول الزمني لتعيين تاق SVGA لها.</p>
            )}
          </div>

          {/* VAPX Tags Injection */}
          <div className="bg-[#141416] border border-[#2e2e34] rounded-lg p-2.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold text-amber-400 uppercase tracking-wider">
                تاقرات VAPX (vapc src/frame)
              </span>
              <span className="text-[9px] font-mono text-zinc-400">{vapxTags.length}</span>
            </div>

            <div className="flex gap-1">
              <input
                type="text"
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                placeholder="اسم التاق..."
                className="flex-1 bg-[#1f1f24] border border-[#34343c] rounded px-2 py-1 text-[11px] font-mono text-white outline-none"
              />
              <select
                value={newTagType}
                onChange={(e) => setNewTagType(e.target.value as 'txt' | 'img')}
                className="bg-[#1f1f24] border border-[#34343c] rounded px-1.5 py-1 text-[10px] text-white"
              >
                <option value="txt">نص</option>
                <option value="img">صورة</option>
              </select>
              <button
                onClick={() => {
                  const tag = newTagName.trim() || `tag_${vapxTags.length + 1}`;
                  onAddVapxTag({
                    tag,
                    type: newTagType,
                    fitType: 'centerFull',
                    color: '#ffffff',
                    style: 'b',
                    sampleText: tag,
                    frameRect: [
                      Math.round(compW * 0.15),
                      Math.round(compH * 0.4),
                      Math.round(compW * 0.7),
                      newTagType === 'txt' ? 56 : Math.round(compH * 0.25),
                    ],
                    startFrame: 0,
                    endFrame: Math.max(0, totalFrames - 1),
                    visible: true,
                  });
                }}
                className="px-2 py-1 rounded bg-amber-500 hover:bg-amber-400 text-black font-bold text-[10px] flex items-center gap-0.5"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>

            <div className="space-y-1.5">
              {vapxTags.map((tg) => (
                <div
                  key={tg.id}
                  onClick={() => onSelectTag(tg.id)}
                  className={`p-2 rounded border cursor-pointer flex items-center justify-between ${
                    selectedTagId === tg.id
                      ? 'bg-amber-500/15 border-amber-400'
                      : 'bg-[#1a1a1e] border-[#2e2e34] hover:border-zinc-500'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-mono text-[11px] text-amber-300 truncate">#{tg.tag}</div>
                    <div className="text-[9px] text-zinc-400">
                      {tg.type === 'txt' ? 'Text' : 'Image'} • [{tg.frameRect.join(', ')}]
                    </div>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteVapxTag(tg.id);
                    }}
                    className="p-1 text-zinc-500 hover:text-rose-400"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>

            {selectedTag && (
              <div className="pt-2 border-t border-[#2e2e34] space-y-2">
                <div className="text-[10px] font-semibold text-zinc-300">خصائص التاق المختار</div>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={selectedTag.tag}
                    onChange={(e) => onUpdateVapxTag(selectedTag.id, { tag: e.target.value })}
                    placeholder="Tag Key"
                    className="bg-[#1f1f24] border border-[#34343c] rounded px-1.5 py-1 text-[10px] font-mono text-white"
                  />
                  <input
                    type="text"
                    value={selectedTag.sampleText}
                    onChange={(e) => onUpdateVapxTag(selectedTag.id, { sampleText: e.target.value })}
                    placeholder="نص المعاينة"
                    className="bg-[#1f1f24] border border-[#34343c] rounded px-1.5 py-1 text-[10px] text-white"
                  />
                  <div>
                    <label className="text-[9px] text-zinc-500 block">X</label>
                    <input
                      type="number"
                      value={selectedTag.frameRect[0]}
                      onChange={(e) => {
                        const r = [...selectedTag.frameRect] as [number, number, number, number];
                        r[0] = parseInt(e.target.value || '0', 10);
                        onUpdateVapxTag(selectedTag.id, { frameRect: r });
                      }}
                      className="w-full bg-[#1f1f24] border border-[#34343c] rounded px-1.5 py-0.5 text-[10px] font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[9px] text-zinc-500 block">Y</label>
                    <input
                      type="number"
                      value={selectedTag.frameRect[1]}
                      onChange={(e) => {
                        const r = [...selectedTag.frameRect] as [number, number, number, number];
                        r[1] = parseInt(e.target.value || '0', 10);
                        onUpdateVapxTag(selectedTag.id, { frameRect: r });
                      }}
                      className="w-full bg-[#1f1f24] border border-[#34343c] rounded px-1.5 py-0.5 text-[10px] font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[9px] text-zinc-500 block">W</label>
                    <input
                      type="number"
                      value={selectedTag.frameRect[2]}
                      onChange={(e) => {
                        const r = [...selectedTag.frameRect] as [number, number, number, number];
                        r[2] = Math.max(8, parseInt(e.target.value || '8', 10));
                        onUpdateVapxTag(selectedTag.id, { frameRect: r });
                      }}
                      className="w-full bg-[#1f1f24] border border-[#34343c] rounded px-1.5 py-0.5 text-[10px] font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[9px] text-zinc-500 block">H</label>
                    <input
                      type="number"
                      value={selectedTag.frameRect[3]}
                      onChange={(e) => {
                        const r = [...selectedTag.frameRect] as [number, number, number, number];
                        r[3] = Math.max(8, parseInt(e.target.value || '8', 10));
                        onUpdateVapxTag(selectedTag.id, { frameRect: r });
                      }}
                      className="w-full bg-[#1f1f24] border border-[#34343c] rounded px-1.5 py-0.5 text-[10px] font-mono"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={selectedTag.color}
                    onChange={(e) => onUpdateVapxTag(selectedTag.id, { color: e.target.value })}
                    className="w-7 h-7 rounded bg-transparent border border-[#34343c]"
                  />
                  <select
                    value={selectedTag.fitType}
                    onChange={(e) =>
                      onUpdateVapxTag(selectedTag.id, { fitType: e.target.value as 'centerFull' | 'fitXY' })
                    }
                    className="flex-1 bg-[#1f1f24] border border-[#34343c] rounded px-1.5 py-1 text-[10px]"
                  >
                    <option value="centerFull">centerFull</option>
                    <option value="fitXY">fitXY</option>
                  </select>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 3: Injection Tools (Merge SVGA/APNG/MP4 + Audio Injection) */}
      {activeTab === 'inject' && (
        <div className="flex-1 overflow-y-auto p-2.5 space-y-3">
          <div className="bg-[#141416] border border-[#2e2e34] rounded-lg p-3 space-y-2">
            <div className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider">
              دمج وحقن ملف داخل المشروع
            </div>
            <p className="text-[10px] text-zinc-400 leading-relaxed">
              احقن طبقات ملف آخر (`.svga` أو `.apng` أو `.mp4` أو صورة) داخل الكومبوزيشن الحالي دون استبداله.
            </p>
            <label className="w-full py-2 px-3 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer">
              <Plus className="w-3.5 h-3.5" />
              <span>حقن ملف / طبقات</span>
              <input
                type="file"
                accept=".svga,.png,.apng,.mp4,.pag,image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onInjectFileIntoComp(f);
                  e.target.value = '';
                }}
              />
            </label>
          </div>

          <div className="bg-[#141416] border border-[#2e2e34] rounded-lg p-3 space-y-2">
            <div className="text-[10px] font-bold text-[#00a2ff] uppercase tracking-wider flex items-center gap-1.5">
              <FileAudio className="w-3.5 h-3.5" />
              <span>حقن مسار صوتي (VAP Audio)</span>
            </div>
            {audioBlob ? (
              <div className="space-y-2">
                <div className="text-[10px] text-emerald-400 font-mono">
                  ✓ صوت محقون ({(audioBlob.size / 1024).toFixed(1)} KB)
                </div>
                <button
                  onClick={() => onInjectAudio(null)}
                  className="w-full py-1.5 rounded bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 text-[10px] font-semibold"
                >
                  إزالة الصوت
                </button>
              </div>
            ) : (
              <p className="text-[10px] text-zinc-500">لا يوجد مسار صوتي محقون حالياً.</p>
            )}
            <label className="w-full py-1.5 px-3 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 text-[10px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer">
              <span>اختيار ملف صوت / MP4</span>
              <input
                type="file"
                accept="audio/*,video/mp4"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onInjectAudio(f);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        </div>
      )}
    </aside>
  );
}

export default memo(StudioAssetsTagsPanel);
