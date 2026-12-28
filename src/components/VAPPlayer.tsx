/**
 * VAP Player Component
 * مكون مشغل VAP
 */

import { useEffect, useRef, useState } from 'react';
import { Play, Pause, RotateCcw } from 'lucide-react';

interface VAPPlayerProps {
  videoSrc: string;
  configJson: any;
  width: number;
  height: number;
  title?: string;
}

export default function VAPPlayer({
  videoSrc,
  configJson,
  width,
  height,
  title = 'VAP Player',
}: VAPPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [vapInstance, setVapInstance] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!containerRef.current || !videoSrc) return;

    const initVAP = async () => {
      try {
        // تحميل مكتبة VAP ديناميكياً
        const Vap = (await import('video-animation-player')).default;

        // إنشاء مثيل VAP
        const vap = new Vap({
          container: containerRef.current,
          src: videoSrc,
          config: configJson,
          width: width,
          height: height,
          fps: configJson?.info?.fps || 20,
          loop: true,
          mute: true,
          accurate: true,
        });

        // الاستماع للأحداث
        vap.on('playing', () => {
          setIsPlaying(true);
        });

        vap.on('pause', () => {
          setIsPlaying(false);
        });

        vap.on('ended', () => {
          setIsPlaying(false);
        });

        setVapInstance(vap);
      } catch (err: any) {
        console.error('VAP initialization error:', err);
        setError(err.message || 'Failed to initialize VAP player');
      }
    };

    initVAP();

    return () => {
      if (vapInstance) {
        vapInstance.destroy();
      }
    };
  }, [videoSrc, configJson, width, height]);

  const handlePlayPause = () => {
    if (!vapInstance) return;

    if (isPlaying) {
      vapInstance.pause();
    } else {
      vapInstance.play();
    }
  };

  const handleRestart = () => {
    if (!vapInstance) return;
    vapInstance.setTime(0);
    vapInstance.play();
  };

  if (error) {
    return (
      <div className="bg-white rounded-2xl border border-red-200 p-6 shadow-xs">
        <div className="flex items-center gap-2 text-red-600 mb-2">
          <span className="text-xs font-semibold uppercase tracking-widest font-mono">
            VAP Error
          </span>
        </div>
        <p className="text-sm text-red-500">{error}</p>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-zinc-200 p-6 shadow-xs flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
        <span className="text-xs font-semibold text-zinc-950 uppercase tracking-widest font-mono">
          {title}
        </span>
        <div className="flex items-center gap-2">
          <button
            onClick={handlePlayPause}
            className="p-2 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-600 transition-colors"
            title={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? (
              <Pause className="h-4 w-4" />
            ) : (
              <Play className="h-4 w-4" />
            )}
          </button>
          <button
            onClick={handleRestart}
            className="p-2 rounded-lg bg-zinc-50 hover:bg-zinc-100 text-zinc-600 transition-colors"
            title="Restart"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* VAP Container */}
      <div
        ref={containerRef}
        className="relative bg-zinc-50 rounded-xl overflow-hidden flex items-center justify-center"
        style={{
          width: '100%',
          aspectRatio: `${width} / ${height}`,
        }}
      />

      {/* Info */}
      <div className="grid grid-cols-3 gap-2 text-2xs font-mono border-t border-zinc-100 pt-3">
        <div>
          <span className="text-4xs text-zinc-400 uppercase block mb-0.5">
            Resolution
          </span>
          <span className="font-semibold text-zinc-700">
            {width} × {height}
          </span>
        </div>
        <div>
          <span className="text-4xs text-zinc-400 uppercase block mb-0.5">FPS</span>
          <span className="font-semibold text-zinc-700">
            {configJson?.info?.fps || 'N/A'}
          </span>
        </div>
        <div>
          <span className="text-4xs text-zinc-400 uppercase block mb-0.5">
            Frames
          </span>
          <span className="font-semibold text-zinc-700">
            {configJson?.info?.frames || 'N/A'}
          </span>
        </div>
      </div>
    </div>
  );
}
