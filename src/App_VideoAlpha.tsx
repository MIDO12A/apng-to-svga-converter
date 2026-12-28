import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Upload, Image as ImageIcon, Video, Layers, Info, Github, ExternalLink, Palette, Plus, Trash2, Play, Pause, RotateCcw, Camera, Layout, RefreshCw, FileJson } from 'lucide-react';
import { VideoAlphaPlayer, VideoAlphaPlayerHandle } from './components/VideoAlphaPlayer';

export default function App() {
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [bgImage, setBgImage] = useState<string | null>(null);
  const [bgColor, setBgColor] = useState<string>('transparent');

  // VAP Configs Management
  const [vapConfigs, setVapConfigs] = useState<any[]>(() => {
    const saved = localStorage.getItem('vapConfigs');
    return saved ? JSON.parse(saved) : [];
  });

  const [activeVapIndex, setActiveVapIndex] = useState<number | null>(() => {
    const saved = localStorage.getItem('activeVapIndex');
    return saved ? parseInt(saved) : null;
  });

  const [isAddingVap, setIsAddingVap] = useState(false);
  const [vapInput, setVapInput] = useState('');

  // Drag and Drop State
  const [isDraggingVideo, setIsDraggingVideo] = useState(false);
  const [isDraggingBg, setIsDraggingBg] = useState(false);

  // Player Controls State (Moved from VideoAlphaPlayer)
  const [isPlaying, setIsPlaying] = useState(false);
  const [layout, setLayout] = useState<'vertical' | 'horizontal' | 'vap'>('vertical');
  const [swapChannels, setSwapChannels] = useState(false);
  const [flipY, setFlipY] = useState(false);
  const [progress, setProgress] = useState(0);

  const playerRef = useRef<VideoAlphaPlayerHandle>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const bgInputRef = useRef<HTMLInputElement>(null);

  const activeVapConfig = activeVapIndex !== null ? vapConfigs[activeVapIndex] : null;

  useEffect(() => {
    if (activeVapConfig) {
      setLayout('vap');
    }
  }, [activeVapConfig]);

  const handleVideoUpload = (e: React.ChangeEvent<HTMLInputElement> | React.DragEvent) => {
    let file: File | undefined;
    if ('files' in e.target && e.target.files) {
      file = e.target.files[0];
    } else if ('dataTransfer' in e) {
      file = e.dataTransfer.files[0];
    }
    if (file && file.type.startsWith('video/')) {
      setVideoFile(file);
    }
  };

  const handleBgUpload = (e: React.ChangeEvent<HTMLInputElement> | React.DragEvent) => {
    let file: File | undefined;
    if ('files' in e.target && e.target.files) {
      file = e.target.files[0];
    } else if ('dataTransfer' in e) {
      file = e.dataTransfer.files[0];
    }
    if (file && file.type.startsWith('image/')) {
      const url = URL.createObjectURL(file);
      setBgImage(url);
    }
  };

  const onDragOver = (e: React.DragEvent, setter: (val: boolean) => void) => {
    e.preventDefault();
    setter(true);
  };

  const onDragLeave = (e: React.DragEvent, setter: (val: boolean) => void) => {
    e.preventDefault();
    setter(false);
  };

  const onDrop = (e: React.DragEvent, handler: (e: React.DragEvent) => void, setter: (val: boolean) => void) => {
    e.preventDefault();
    setter(false);
    handler(e);
  };

  const resetBg = () => {
    setBgImage(null);
    setBgColor('transparent');
  };

  const handleVapJson = (val: string) => {
    setVapInput(val);
  };

  const saveVapConfig = () => {
    try {
      const parsed = JSON.parse(vapInput);
      const newConfigs = [...vapConfigs, parsed];
      setVapConfigs(newConfigs);
      setActiveVapIndex(newConfigs.length - 1);
      localStorage.setItem('vapConfigs', JSON.stringify(newConfigs));
      localStorage.setItem('activeVapIndex', (newConfigs.length - 1).toString());
      setVapInput('');
      setIsAddingVap(false);
    } catch (e) {
      alert('كود JSON غير صالح');
    }
  };

  const deleteVapConfig = (index: number) => {
    const newConfigs = vapConfigs.filter((_, i) => i !== index);
    setVapConfigs(newConfigs);
    localStorage.setItem('vapConfigs', JSON.stringify(newConfigs));
    if (activeVapIndex === index) {
      setActiveVapIndex(null);
      localStorage.removeItem('activeVapIndex');
    } else if (activeVapIndex !== null && activeVapIndex > index) {
      setActiveVapIndex(activeVapIndex - 1);
      localStorage.setItem('activeVapIndex', (activeVapIndex - 1).toString());
    }
  };

  const selectVapConfig = (index: number) => {
    setActiveVapIndex(index);
    localStorage.setItem('activeVapIndex', index.toString());
  };

  const downloadVapConfig = () => {
    if (!activeVapConfig) return;
    const baseName = videoFile ? videoFile.name.replace(/\.[^/.]+$/, '') : 'vap_config';
    const blob = new Blob([JSON.stringify(activeVapConfig, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${baseName}.vapc`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex h-screen overflow-hidden bg-bg-deep text-text-primary">
      {/* Sidebar / Controls */}
      <aside className="w-[320px] bg-bg-card border-r border-border-theme p-6 flex flex-col gap-8 overflow-y-auto">
        <div className="flex items-center gap-3 pb-6 border-b border-border-theme">
          <div className="w-8 h-8 bg-accent rounded-lg flex items-center justify-center font-bold text-white">α</div>
          <div>
            <h2 className="text-sm font-bold tracking-tight">AlphaMP4 Viewer</h2>
            <p className="text-[10px] text-text-secondary uppercase tracking-widest">Dual-Alpha Engine</p>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-[11px] uppercase tracking-wider font-semibold text-text-secondary">فيديو المصدر (RGB + Alpha)</span>
          <div
            onClick={() => videoInputRef.current?.click()}
            onDragOver={(e) => onDragOver(e, setIsDraggingVideo)}
            onDragLeave={(e) => onDragLeave(e, setIsDraggingVideo)}
            onDrop={(e) => onDrop(e, handleVideoUpload, setIsDraggingVideo)}
            className={`group relative h-32 rounded-xl border-2 border-dashed transition-all cursor-pointer flex flex-col items-center justify-center gap-2 overflow-hidden ${
              isDraggingVideo ? 'border-accent bg-accent/5 scale-[1.02]' : 'border-border-theme bg-bg-control hover:border-accent hover:bg-bg-control/80'
            }`}
          >
            <input type="file" ref={videoInputRef} onChange={handleVideoUpload} accept="video/mp4" className="hidden" />
            <Upload className={`w-5 h-5 transition-colors ${isDraggingVideo ? 'text-accent' : 'text-text-secondary group-hover:text-accent'}`} />
            <div className="text-center px-4">
              <p className="text-[11px] font-medium truncate max-w-[200px]">{videoFile ? videoFile.name : 'اسحب ملف MP4 هنا'}</p>
              <p className="text-[9px] text-text-secondary mt-0.5">أو انقر للاختيار من الجهاز</p>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] uppercase tracking-wider font-semibold text-text-secondary">إعدادات VAP</span>
            <button
              onClick={() => setIsAddingVap(!isAddingVap)}
              className="p-1 rounded hover:bg-white/5 text-accent"
              title="إضافة إحداثيات جديدة"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <AnimatePresence>
            {isAddingVap && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden flex flex-col gap-2"
              >
                <textarea
                  value={vapInput}
                  onChange={(e) => setVapInput(e.target.value)}
                  placeholder='أدخل كود JSON هنا...'
                  className="w-full h-24 bg-bg-control border border-border-theme rounded-xl p-3 text-[10px] font-mono text-text-secondary focus:border-accent focus:outline-none transition-colors resize-none"
                />
                <button
                  onClick={saveVapConfig}
                  className="w-full py-2 bg-accent/10 text-accent border border-accent/20 rounded-lg text-[10px] font-bold uppercase tracking-widest hover:bg-accent hover:text-white transition-all"
                >
                  حفظ الإحداثيات
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="flex flex-col gap-2 max-h-48 overflow-y-auto pr-1 custom-scrollbar">
            {vapConfigs.map((config, idx) => (
              <div
                key={idx}
                className={`group flex items-center justify-between p-2 rounded-lg border transition-all cursor-pointer ${
                  activeVapIndex === idx ? 'bg-accent/10 border-accent/30' : 'bg-bg-control border-border-theme hover:border-white/10'
                }`}
                onClick={() => selectVapConfig(idx)}
              >
                <div className="flex items-center gap-2 overflow-hidden">
                  <div className={`w-1.5 h-1.5 rounded-full ${activeVapIndex === idx ? 'bg-accent' : 'bg-neutral-600'}`} />
                  <span className="text-[10px] font-mono text-text-secondary truncate">VAP Config #{idx + 1} ({config.info?.w}x{config.info?.h})</span>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteVapConfig(idx);
                  }}
                  className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-red-500/20 text-red-400 transition-all"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            {vapConfigs.length === 0 && !isAddingVap && (
              <p className="text-[9px] text-text-secondary italic text-center py-2">لا توجد إحداثيات محفوظة</p>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-[11px] uppercase tracking-wider font-semibold text-text-secondary">خلفية مخصصة</span>
          <div
            onClick={() => bgInputRef.current?.click()}
            onDragOver={(e) => onDragOver(e, setIsDraggingBg)}
            onDragLeave={(e) => onDragLeave(e, setIsDraggingBg)}
            onDrop={(e) => onDrop(e, handleBgUpload, setIsDraggingBg)}
            className={`group relative h-24 rounded-xl border-2 border-dashed transition-all cursor-pointer flex flex-col items-center justify-center gap-2 overflow-hidden ${
              isDraggingBg ? 'border-accent bg-accent/5 scale-[1.02]' : 'border-border-theme bg-bg-control hover:border-accent hover:bg-bg-control/80'
            }`}
          >
            <input type="file" ref={bgInputRef} onChange={handleBgUpload} accept="image/*" className="hidden" />
            <ImageIcon className={`w-5 h-5 transition-colors ${isDraggingBg ? 'text-accent' : 'text-text-secondary group-hover:text-accent'}`} />
            <p className="text-[11px] font-medium">{bgImage ? 'تغيير الصورة' : 'اسحب صورة هنا'}</p>
          </div>
          {bgImage && (
            <button
              onClick={resetBg}
              className="w-full py-2 rounded-lg bg-bg-control border border-border-theme text-[11px] font-semibold text-text-primary hover:bg-neutral-800 transition-colors mt-1"
            >
              إعادة تعيين الخلفية
            </button>
          )}
        </div>

        <div className="flex flex-col gap-3">
          <span className="text-[11px] uppercase tracking-wider font-semibold text-text-secondary">ألوان صلبة</span>
          <div className="grid grid-cols-6 gap-2">
            {['transparent', '#000000', '#ffffff', '#3b82f6', '#ef4444', '#10b981'].map((color) => (
              <button
                key={color}
                onClick={() => {
                  setBgColor(color);
                  setBgImage(null);
                }}
                className={`aspect-square rounded-md border transition-all hover:scale-105 ${bgColor === color && !bgImage ? 'border-accent scale-110' : 'border-border-theme'}`}
                style={{
                  backgroundColor: color === 'transparent' ? '#262626' : color,
                  backgroundImage: color === 'transparent' ? 'conic-gradient(#333 0.25turn, #1a1a1a 0.25turn 0.5turn, #333 0.5turn 0.75turn, #1a1a1a 0.75turn)' : 'none',
                  backgroundSize: '6px 6px'
                }}
              />
            ))}
          </div>
        </div>

        <div className="mt-auto pt-6 border-t border-border-theme space-y-4">
          <div className="p-4 rounded-xl bg-accent/5 border border-accent/10 flex gap-3">
            <Info className="w-4 h-4 text-accent shrink-0" />
            <p className="text-[10px] text-accent/70 leading-relaxed">يتم دمج الجانب الأبيض (الماسك) مع الجانب الملون تلقائياً لإنتاج فيديو شفاف.</p>
          </div>
          <div className="grid gap-3">
            <button className="w-full py-3 rounded-lg bg-bg-control border border-border-theme text-[11px] font-bold uppercase tracking-widest text-text-secondary hover:text-text-primary transition-colors">
              تصدير WebM
            </button>
            <button
              onClick={downloadVapConfig}
              disabled={!activeVapConfig}
              className="w-full py-3 rounded-lg bg-bg-control border border-border-theme text-[11px] font-bold uppercase tracking-widest text-text-secondary hover:text-text-primary transition-colors disabled:cursor-not-allowed disabled:opacity-50 flex items-center justify-center gap-2"
            >
              <FileJson className="w-4 h-4" />
              تصدير VAP
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col p-8 gap-6 overflow-hidden">
        <header className="flex items-center justify-between">
          <h1 className="text-xl font-bold tracking-tight">Live Viewport</h1>
          <div className="flex items-center gap-6 font-mono text-[11px] text-text-secondary">
            <div className="flex items-center gap-2">
              Mode: <span className="text-accent">Transparent (Alpha)</span>
            </div>
            <div className="flex items-center gap-2">
              Background: <span className="text-accent">{bgImage ? 'Custom Image' : bgColor === 'transparent' ? 'Default Grid' : 'Solid Color'}</span>
            </div>
          </div>
        </header>

        <div className="flex-1 min-h-0 flex flex-col gap-6">
          <VideoAlphaPlayer
            ref={playerRef}
            videoFile={videoFile}
            bgImage={bgImage}
            bgColor={bgColor}
            vapConfig={activeVapConfig}
            isPlaying={isPlaying}
            setIsPlaying={setIsPlaying}
            layout={layout}
            setLayout={setLayout}
            swapChannels={swapChannels}
            setSwapChannels={setSwapChannels}
            flipY={flipY}
            setFlipY={setFlipY}
            progress={progress}
            setProgress={setProgress}
          />

          {/* External Controls Bar */}
          <div className="bg-bg-card border border-border-theme rounded-2xl p-4 flex flex-col gap-4 shadow-xl">
            <div className="flex items-center gap-4">
              <input
                type="range"
                min="0"
                max="100"
                value={progress}
                onChange={(e) => playerRef.current?.seek(parseFloat(e.target.value))}
                className="flex-1 h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-accent"
              />
              <span className="text-[10px] font-mono text-text-secondary w-12 text-right">{Math.round(progress)}%</span>
            </div>

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setIsPlaying(!isPlaying)}
                  className="w-10 h-10 rounded-full bg-accent text-white flex items-center justify-center hover:bg-accent/80 transition-all shadow-lg shadow-accent/20"
                >
                  {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
                </button>
                <button
                  onClick={() => playerRef.current?.seek(0)}
                  className="p-2.5 rounded-full bg-bg-control border border-border-theme text-text-secondary hover:text-text-primary transition-colors"
                  title="إعادة التشغيل"
                >
                  <RotateCcw className="w-4.5 h-4.5" />
                </button>
                <div className="w-px h-6 bg-border-theme mx-2" />
                <button
                  onClick={() => playerRef.current?.capture()}
                  className="flex items-center gap-2 px-4 py-2 rounded-full bg-bg-control border border-border-theme text-text-primary hover:border-accent transition-all group"
                  title="التقاط لقطة شاشة"
                >
                  <Camera className="w-4.5 h-4.5 text-accent group-hover:scale-110 transition-transform" />
                  <span className="text-[11px] font-bold uppercase tracking-widest">تصوير</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setFlipY(!flipY)}
                  className={`px-4 py-2 rounded-full transition-all text-[10px] font-bold uppercase tracking-widest border ${
                    flipY ? 'bg-accent text-white border-accent shadow-lg shadow-accent/20' : 'bg-bg-control text-text-primary border-border-theme hover:bg-neutral-800'
                  }`}
                >
                  عكس الاتجاه
                </button>
                <button
                  onClick={() => setSwapChannels(!swapChannels)}
                  className={`px-4 py-2 rounded-full transition-all text-[10px] font-bold uppercase tracking-widest border ${
                    swapChannels ? 'bg-accent text-white border-accent shadow-lg shadow-accent/20' : 'bg-bg-control text-text-primary border-border-theme hover:bg-neutral-800'
                  }`}
                >
                  تبديل القنوات
                </button>
                <button
                  onClick={() => setLayout(layout === 'vertical' ? 'horizontal' : layout === 'horizontal' ? 'vap' : 'vertical')}
                  className={`flex items-center gap-2 px-4 py-2 rounded-full transition-all text-[10px] font-bold uppercase tracking-widest border ${
                    layout === 'vap' ? 'bg-accent text-white border-accent shadow-lg shadow-accent/20' : 'bg-bg-control text-text-primary border-border-theme hover:bg-neutral-800'
                  }`}
                >
                  <Layout className="w-4 h-4" />
                  {layout === 'vertical' ? 'أعلى/أسفل' : layout === 'horizontal' ? 'يمين/يسار' : 'وضع VAP'}
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-between items-center bg-bg-card border border-border-theme px-6 py-3 rounded-xl font-mono text-[10px] text-text-secondary">
          <div className="flex gap-6">
            <div>
              Resolution: <span className="text-accent">{activeVapConfig?.info ? `${activeVapConfig.info.w}x${activeVapConfig.info.h}` : '1920x1080'}</span>
            </div>
            <div>
              Frame Rate: <span className="text-accent">{activeVapConfig?.info?.fps || '60'} FPS</span>
            </div>
          </div>
          <div className="flex gap-6">
            <div>
              Memory: <span className="text-accent">142 MB</span>
            </div>
            <div>
              Latency: <span className="text-accent">1.2ms</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
