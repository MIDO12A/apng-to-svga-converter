/**
 * VAP Player with Alpha Channel Support
 * مشغل VAP مع دعم قناة الشفافية
 * 
 * يدعم طريقة VAP لتخزين Alpha: RGB في الأعلى، Alpha في الأسفل
 */

import { useEffect, useRef, useState } from 'react';
import { Play, Pause, RotateCcw, AlertCircle } from 'lucide-react';

async function extractVAPCConfig(videoSrc: string): Promise<any | null> {
  try {
    const response = await fetch(videoSrc);
    const buffer = await response.arrayBuffer();
    const uint8Array = new Uint8Array(buffer);
    
    function readUInt32BE(arr: Uint8Array, offset: number): number {
      return (arr[offset] << 24) | (arr[offset + 1] << 16) | (arr[offset + 2] << 8) | arr[offset + 3];
    }
    
    let offset = 0;
    while (offset < uint8Array.length - 8) {
      const size = readUInt32BE(uint8Array, offset);
      const type = String.fromCharCode(...uint8Array.slice(offset + 4, offset + 8));
      
      if (type === 'vapc') {
        const data = uint8Array.slice(offset + 8, offset + size);
        const text = new TextDecoder().decode(data);
        return JSON.parse(text);
      }
      
      offset += size;
      if (size === 0) break;
    }
    return null;
  } catch (e) {
    console.error('[VAPPlayerWithAlpha] Failed to extract vapc config:', e);
    return null;
  }
}

interface VAPPlayerWithAlphaProps {
  videoSrc: string;
  configJson?: any;
  width: number;
  height: number;
  title?: string;
  showAlphaDebug?: boolean;
}

export default function VAPPlayerWithAlpha({
  videoSrc,
  configJson: initialConfigJson,
  width,
  height,
  title = 'VAP Player with Alpha',
  showAlphaDebug = false,
}: VAPPlayerWithAlphaProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const animationFrameRef = useRef<number>();
  
  const [isPlaying, setIsPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasAlpha, setHasAlpha] = useState(false);
  const [configJson, setConfigJson] = useState<any>(initialConfigJson);

  useEffect(() => {
    async function loadConfig() {
      if (!initialConfigJson && videoSrc) {
        const extracted = await extractVAPCConfig(videoSrc);
        console.log('[VAPPlayerWithAlpha] Extracted config:', extracted);
        if (extracted) {
          setConfigJson(extracted);
        }
      }
    }
    loadConfig();
  }, [videoSrc, initialConfigJson]);

  useEffect(() => {
    if (!configJson) return;
    
    console.log('[VAPPlayerWithAlpha] Checking hasAlpha, config:', configJson);
    const hasHorizontalAlpha = 
      configJson?.info?.alphaFrame || 
      configJson?.info?.aFrame ||
      configJson?.info?.videoW > configJson?.info?.w;
    const hasVerticalAlpha = configJson?.info?.videoH > configJson?.info?.h;
    
    console.log('[VAPPlayerWithAlpha] hasHorizontalAlpha:', hasHorizontalAlpha, 'hasVerticalAlpha:', hasVerticalAlpha);
    
    if (hasHorizontalAlpha || hasVerticalAlpha) {
      setHasAlpha(true);
    }
  }, [configJson]);

  useEffect(() => {
    if (!canvasRef.current || !videoRef.current || !videoSrc || !configJson) {
      console.log('[VAPPlayerWithAlpha] Missing required props:', { canvasRef, videoRef, videoSrc, configJson });
      return;
    }

    const canvas = canvasRef.current;
    const video = videoRef.current;
    const ctx = canvas.getContext('2d', { 
      alpha: true,
      willReadFrequently: false 
    });

    if (!ctx) {
      setError('Failed to get canvas context');
      return;
    }

    canvas.width = width;
    canvas.height = height;

    const renderFrame = () => {
      if (video.paused || video.ended) {
        setIsPlaying(false);
        return;
      }

      try {
        console.log('[VAPPlayerWithAlpha] Rendering frame');
        ctx.clearRect(0, 0, width, height);

        const isVersion05 = !!configJson.info?.v;
        const videoWidth = configJson.info?.videoW || width;
        const videoHeight = configJson.info?.videoH || height;
        
        console.log('[VAPPlayerWithAlpha] Render info:', {
          isVersion05, videoWidth, videoHeight, width, height
        });

        const isHorizontal = videoWidth > width;
        const isVertical = videoHeight > height;

        if (hasAlpha && (isHorizontal || isVertical)) {
          const tempCanvas = document.createElement('canvas');
          tempCanvas.width = videoWidth;
          tempCanvas.height = videoHeight;
          const tempCtx = tempCanvas.getContext('2d', { willReadFrequently: true });

          if (!tempCtx) return;

          tempCtx.drawImage(video, 0, 0, videoWidth, videoHeight);

          let rgbX = 0, rgbY = 0, rgbW = width, rgbH = height;
          let alphaX = 0, alphaY = 0, alphaW = width, alphaH = height;

          if (configJson?.info?.rgbFrame) {
            rgbX = configJson.info.rgbFrame.x || 0;
            rgbY = configJson.info.rgbFrame.y || 0;
            rgbW = configJson.info.rgbFrame.w || width;
            rgbH = configJson.info.rgbFrame.h || height;
            
            if (configJson.info.alphaFrame) {
              alphaX = configJson.info.alphaFrame.x || 0;
              alphaY = configJson.info.alphaFrame.y || 0;
              alphaW = configJson.info.alphaFrame.w || width;
              alphaH = configJson.info.alphaFrame.h || height;
            }
          } else if (configJson?.info?.aFrame) {
            const aFrame = configJson.info.aFrame || [0, 0, width, height];
            const rFrame = configJson.info.rgbFrame || [0, 0, width, height];
            
            const [aX, aY, aW, aH] = aFrame;
            const [rX, rY, rW, rH] = rFrame;
            
            alphaX = aX || 0;
            alphaY = aY || 0;
            alphaW = aW || width;
            alphaH = aH || height;
            
            rgbX = rX || 0;
            rgbY = rY || 0;
            rgbW = rW || width;
            rgbH = rH || height;
          } else if (isHorizontal) {
            alphaX = 0;
            alphaY = 0;
            alphaW = videoWidth / 2;
            alphaH = videoHeight;
            
            rgbX = videoWidth / 2;
            rgbY = 0;
            rgbW = videoWidth / 2;
            rgbH = videoHeight;
          } else {
            alphaX = 0;
            alphaY = 0;
            alphaW = videoWidth;
            alphaH = videoHeight / 2;
            
            rgbX = 0;
            rgbY = videoHeight / 2;
            rgbW = videoWidth;
            rgbH = videoHeight / 2;
          }
          
          console.log('[VAPPlayerWithAlpha] Frame positions:', {
            rgbX, rgbY, rgbW, rgbH,
            alphaX, alphaY, alphaW, alphaH
          });

          const rgbData = tempCtx.getImageData(rgbX, rgbY, rgbW, rgbH);
          const alphaData = tempCtx.getImageData(alphaX, alphaY, alphaW, alphaH);

          const finalData = ctx.createImageData(width, height);
          const rgb = rgbData.data;
          const alpha = alphaData.data;
          const final = finalData.data;

          for (let i = 0; i < rgb.length; i += 4) {
            final[i] = rgb[i];
            final[i + 1] = rgb[i + 1];
            final[i + 2] = rgb[i + 2];
            final[i + 3] = alpha[i];
          }

          ctx.putImageData(finalData, 0, 0);
        } else {
          console.log('[VAPPlayerWithAlpha] No alpha, drawing directly');
          ctx.drawImage(video, 0, 0, width, height);
        }

        animationFrameRef.current = requestAnimationFrame(renderFrame);
      } catch (err) {
        console.error('[VAPPlayerWithAlpha] Frame rendering error:', err);
      }
    };

    const handlePlay = () => {
      console.log('[VAPPlayerWithAlpha] Play event');
      setIsPlaying(true);
      renderFrame();
    };

    const handlePause = () => {
      console.log('[VAPPlayerWithAlpha] Pause event');
      setIsPlaying(false);
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };

    const handleError = (e: Event) => {
      console.error('[VAPPlayerWithAlpha] Video error:', e);
      setError('Failed to load video');
      setIsPlaying(false);
    };

    const handleLoadedMetadata = () => {
      console.log('[VAPPlayerWithAlpha] Video loaded metadata, ready!');
    };

    video.addEventListener('play', handlePlay);
    video.addEventListener('pause', handlePause);
    video.addEventListener('ended', handlePause);
    video.addEventListener('error', handleError);
    video.addEventListener('loadedmetadata', handleLoadedMetadata);

    video.src = videoSrc;
    video.load();

    return () => {
      video.removeEventListener('play', handlePlay);
      video.removeEventListener('pause', handlePause);
      video.removeEventListener('ended', handlePause);
      video.removeEventListener('error', handleError);
      video.removeEventListener('loadedmetadata', handleLoadedMetadata);
      
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, [videoSrc, width, height, hasAlpha, configJson]);

  const handlePlayPause = () => {
    if (!videoRef.current) return;

    if (isPlaying) {
      videoRef.current.pause();
    } else {
      videoRef.current.play();
    }
  };

  const handleRestart = () => {
    if (!videoRef.current) return;
    videoRef.current.currentTime = 0;
    videoRef.current.play();
  };

  if (error) {
    return (
      <div className="bg-white rounded-2xl border border-red-200 p-6 shadow-xs">
        <div className="flex items-center gap-2 text-red-600 mb-2">
          <AlertCircle className="h-5 w-5" />
          <span className="text-xs font-semibold uppercase tracking-widest font-mono">
            VAP Error
          </span>
        </div>
        <p className="text-sm text-red-500">{error}</p>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-purple-200 p-6 shadow-xs flex flex-col gap-4">
      <div className="flex items-center justify-between border-b border-purple-100 pb-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-purple-950 uppercase tracking-widest font-mono">
            {title}
          </span>
          {hasAlpha && (
            <span className="text-3xs bg-purple-100 text-purple-700 px-2 py-0.5 rounded-full font-bold">
              Alpha ✓
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handlePlayPause}
            className="p-2 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-600 transition-colors"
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

      <div className="relative bg-gradient-to-br from-zinc-100 to-zinc-200 rounded-xl overflow-hidden">
        <div 
          className="absolute inset-0"
          style={{
            backgroundImage: `
              linear-gradient(45deg, #e5e7eb 25%, transparent 25%),
              linear-gradient(-45deg, #e5e7eb 25%, transparent 25%),
              linear-gradient(45deg, transparent 75%, #e5e7eb 75%),
              linear-gradient(-45deg, transparent 75%, #e5e7eb 75%)
            `,
            backgroundSize: '20px 20px',
            backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
          }}
        />
        
        <canvas
          ref={canvasRef}
          className="relative w-full h-auto"
          style={{ 
            imageRendering: 'crisp-edges',
            aspectRatio: `${width} / ${height}`,
          }}
        />
      </div>

      <video
        ref={videoRef}
        className="hidden"
        muted
        loop
        playsInline
        controls
      />

      <div className="grid grid-cols-4 gap-2 text-2xs font-mono border-t border-purple-100 pt-3">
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
            {configJson?.info?.fps || configJson?.fps || 'N/A'}
          </span>
        </div>
        <div>
          <span className="text-4xs text-zinc-400 uppercase block mb-0.5">
            Version
          </span>
          <span className="font-semibold text-zinc-700">
            {configJson?.version || configJson?.ver || (configJson?.info?.v ? `0.5` : 'N/A')}
          </span>
        </div>
        <div>
          <span className="text-4xs text-zinc-400 uppercase block mb-0.5">
            Alpha Mode
          </span>
          <span className="font-semibold text-zinc-700">
            {hasAlpha ? 'Split' : 'None'}
          </span>
        </div>
      </div>

      {hasAlpha && (
        <div className="bg-purple-50 border border-purple-200 rounded-xl p-3">
          <p className="text-2xs text-purple-800 leading-relaxed">
            <strong>ℹ️ Alpha Channel:</strong> This video uses VAP's alpha channel method.
            {configJson?.info?.videoW > configJson?.info?.w
              ? ' Alpha data is on the right, RGB data on the left (Horizontal).'
              : ' Alpha data is on bottom, RGB data on top (Vertical).'}
            <br />
            <strong>قناة الشفافية:</strong> يستخدم هذا الفيديو طريقة VAP.
            {configJson?.info?.videoW > configJson?.info?.w
              ? ' بيانات Alpha على اليمين، بيانات RGB على اليسار (أفقي).'
              : ' بيانات Alpha في الأسفل، بيانات RGB في الأعلى (عمودي).'}
          </p>
        </div>
      )}
    </div>
  );
}
