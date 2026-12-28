import React, { useEffect, useRef, useState, useImperativeHandle, forwardRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Download, Video, Info, Camera, X, Play, Pause, RotateCcw, Layout } from 'lucide-react';

interface VideoAlphaPlayerProps {
  videoFile: File | null;
  bgImage: string | null;
  bgColor: string;
  vapConfig?: any;
  isPlaying: boolean;
  setIsPlaying: (playing: boolean) => void;
  layout: 'vertical' | 'horizontal' | 'vap';
  setLayout: (layout: 'vertical' | 'horizontal' | 'vap') => void;
  swapChannels: boolean;
  setSwapChannels: (swap: boolean) => void;
  flipY: boolean;
  setFlipY: (flip: boolean) => void;
  progress: number;
  setProgress: (progress: number) => void;
}

export interface VideoAlphaPlayerHandle {
  seek: (percent: number) => void;
  capture: () => void;
}

export const VideoAlphaPlayer = forwardRef<VideoAlphaPlayerHandle, VideoAlphaPlayerProps>(({ 
  videoFile, bgImage, bgColor, vapConfig, 
  isPlaying, setIsPlaying, 
  layout, setLayout, 
  swapChannels, setSwapChannels, 
  flipY, setFlipY, 
  progress, setProgress 
}, ref) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const requestRef = useRef<number>(null);
  
  // Capture State
  const [isCaptureMode, setIsCaptureMode] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [capturePos, setCapturePos] = useState({ x: 50, y: 50 }); // percentage
  const [captureSize, setCaptureSize] = useState(30); // percentage of width
  const [capturedImage, setCapturedImage] = useState<string | null>(null);

  useImperativeHandle(ref, () => ({
    seek: (percent: number) => {
      if (videoRef.current) {
        const time = (percent / 100) * videoRef.current.duration;
        videoRef.current.currentTime = time;
        setProgress(percent);
      }
    },
    capture: () => {
      setIsCaptureMode(true);
      setIsLocked(false);
    }
  }));

  useEffect(() => {
    if (vapConfig) {
      setLayout('vap');
    }
  }, [vapConfig]);

  useEffect(() => {
    if (!videoFile) return;

    const video = videoRef.current;
    if (!video) return;

    const url = URL.createObjectURL(videoFile);
    video.src = url;
    video.load();

    return () => {
      URL.revokeObjectURL(url);
    };
  }, [videoFile]);

  useEffect(() => {
    if (!videoRef.current || !videoFile) return;
    
    const video = videoRef.current;
    const handleMetadata = () => {
      if (layout !== 'vap') {
        const ratio = video.videoWidth / video.videoHeight;
        if (ratio < 0.7) {
          setLayout('vertical');
          setSwapChannels(false);
        } else if (ratio > 1.5) {
          setLayout('horizontal');
          setSwapChannels(false);
        }
      }
      // تشغيل تلقائي فور تحميل الفيديو
      if (isPlaying && video.paused) {
        video.play().catch(() => {});
      }
    };

    video.addEventListener('loadedmetadata', handleMetadata);
    if (video.readyState >= 1) handleMetadata();
    
    return () => video.removeEventListener('loadedmetadata', handleMetadata);
  }, [videoFile, layout, isPlaying]);

  useEffect(() => {
    if (videoRef.current) {
      if (isPlaying) {
        const playPromise = videoRef.current.play();
        if (playPromise !== undefined) {
          playPromise.catch(() => {});
        }
      } else {
        videoRef.current.pause();
      }
    }
  }, [isPlaying]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;

    const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true });
    if (!gl) {
      console.error('WebGL not supported');
      return;
    }

    // Shaders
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
      uniform bool uIsVertical;
      uniform bool uSwapChannels;
      uniform bool uFlipY;
      uniform bool uIsVap;
      uniform vec4 uRgbRect;   // x, y, w, h (normalized)
      uniform vec4 uAlphaRect; // x, y, w, h (normalized)
      varying vec2 vTexCoord;
      void main() {
        vec2 texCoord = vTexCoord;
        if (uFlipY) {
          texCoord.y = 1.0 - texCoord.y;
        }

        vec2 rgbCoord;
        vec2 alphaCoord;
        
        if (uIsVap) {
          rgbCoord = vec2(uRgbRect.x + texCoord.x * uRgbRect.z, uRgbRect.y + texCoord.y * uRgbRect.w);
          alphaCoord = vec2(uAlphaRect.x + texCoord.x * uAlphaRect.z, uAlphaRect.y + texCoord.y * uAlphaRect.w);
        } else if (uIsVertical) {
          if (uSwapChannels) {
            rgbCoord = vec2(texCoord.x, texCoord.y * 0.5);
            alphaCoord = vec2(texCoord.x, texCoord.y * 0.5 + 0.5);
          } else {
            rgbCoord = vec2(texCoord.x, texCoord.y * 0.5 + 0.5);
            alphaCoord = vec2(texCoord.x, texCoord.y * 0.5);
          }
        } else {
          if (uSwapChannels) {
            rgbCoord = vec2(texCoord.x * 0.5 + 0.5, texCoord.y);
            alphaCoord = vec2(texCoord.x * 0.5, texCoord.y);
          } else {
            rgbCoord = vec2(texCoord.x * 0.5, texCoord.y);
            alphaCoord = vec2(texCoord.x * 0.5 + 0.5, texCoord.y);
          }
        }
        
        vec4 rgbSample = texture2D(uSampler, rgbCoord);
        vec4 alphaSample = texture2D(uSampler, alphaCoord);
        
        gl_FragColor = vec4(rgbSample.rgb, alphaSample.r);
      }
    `;

    const createShader = (gl: WebGLRenderingContext, type: number, source: string) => {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      return shader;
    };

    const program = gl.createProgram()!;
    gl.attachShader(program, createShader(gl, gl.VERTEX_SHADER, vsSource));
    gl.attachShader(program, createShader(gl, gl.FRAGMENT_SHADER, fsSource));
    gl.linkProgram(program);
    gl.useProgram(program);

    const vertices = new Float32Array([
      -1, -1, 0, 0,
       1, -1, 1, 0,
      -1,  1, 0, 1,
       1,  1, 1, 1,
    ]);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);

    const aPosition = gl.getAttribLocation(program, 'aPosition');
    gl.enableVertexAttribArray(aPosition);
    gl.vertexAttribPointer(aPosition, 2, gl.FLOAT, false, 16, 0);

    const aTexCoord = gl.getAttribLocation(program, 'aTexCoord');
    gl.enableVertexAttribArray(aTexCoord);
    gl.vertexAttribPointer(aTexCoord, 2, gl.FLOAT, false, 16, 8);

    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const uIsVertical = gl.getUniformLocation(program, 'uIsVertical');
    const uSwapChannels = gl.getUniformLocation(program, 'uSwapChannels');
    const uFlipY = gl.getUniformLocation(program, 'uFlipY');
    const uIsVap = gl.getUniformLocation(program, 'uIsVap');
    const uRgbRect = gl.getUniformLocation(program, 'uRgbRect');
    const uAlphaRect = gl.getUniformLocation(program, 'uAlphaRect');

    const render = () => {
      if (video.readyState >= video.HAVE_CURRENT_DATA) {
        let targetWidth = video.videoWidth;
        let targetHeight = video.videoHeight;
        
        const isVapMode = layout === 'vap' && vapConfig?.info;
        
        if (isVapMode) {
          targetWidth = vapConfig.info.w;
          targetHeight = vapConfig.info.h;
        } else if (layout === 'vertical') {
          targetHeight /= 2;
        } else {
          targetWidth /= 2;
        }

        if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
          canvas.width = targetWidth;
          canvas.height = targetHeight;
          gl.viewport(0, 0, canvas.width, canvas.height);
        }

        gl.uniform1i(uIsVertical, layout === 'vertical' ? 1 : 0);
        gl.uniform1i(uSwapChannels, swapChannels ? 1 : 0);
        gl.uniform1i(uFlipY, flipY ? 1 : 0);
        gl.uniform1i(uIsVap, isVapMode ? 1 : 0);

        if (isVapMode) {
          const info = vapConfig.info;
          const vW = info.videoW;
          const vH = info.videoH;
          const rgb = info.rgbFrame;
          gl.uniform4f(uRgbRect, rgb[0] / vW, (vH - rgb[1] - rgb[3]) / vH, rgb[2] / vW, rgb[3] / vH);
          const alpha = info.aFrame;
          gl.uniform4f(uAlphaRect, alpha[0] / vW, (vH - alpha[1] - alpha[3]) / vH, alpha[2] / vW, alpha[3] / vH);
        }
        
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        
        setProgress((video.currentTime / video.duration) * 100);
      }
      requestRef.current = requestAnimationFrame(render);
    };

    render();

    return () => {
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
    };
  }, [layout, swapChannels, flipY, vapConfig]);

  const handleCapture = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const cropCanvas = document.createElement('canvas');
    const size = (captureSize / 100) * canvas.width;
    cropCanvas.width = size;
    cropCanvas.height = size;
    const ctx = cropCanvas.getContext('2d');
    if (!ctx) return;

    const sourceX = (capturePos.x / 100) * canvas.width - size / 2;
    const sourceY = (capturePos.y / 100) * canvas.height - size / 2;

    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    ctx.clip();

    ctx.drawImage(canvas, sourceX, sourceY, size, size, 0, 0, size, size);

    const dataUrl = cropCanvas.toDataURL('image/png');
    setCapturedImage(dataUrl);
    setIsCaptureMode(false);
  };

  const downloadCapture = () => {
    if (!capturedImage) return;
    const baseName = videoFile ? videoFile.name.replace(/\.[^/.]+$/, "") : "capture";
    const link = document.createElement('a');
    link.download = `${baseName}-${Date.now()}.png`;
    link.href = capturedImage;
    link.click();
  };

  return (
    <div className="flex flex-col gap-4 h-full relative max-h-[55vh]">
      <div className="relative flex-1 flex items-center justify-center p-4 overflow-hidden">
        <div 
          className="relative rounded-3xl border-8 border-zinc-800 bg-black shadow-2xl overflow-hidden transition-all duration-500 flex items-center justify-center group ring-4 ring-zinc-900/50"
          style={{ 
            aspectRatio: vapConfig?.info ? `${vapConfig.info.w}/${vapConfig.info.h}` : (layout === 'vertical' ? `${videoRef.current?.videoWidth || 1080}/${(videoRef.current?.videoHeight || 1920) / 2}` : `${(videoRef.current?.videoWidth || 1920) / 2}/${videoRef.current?.videoHeight || 1080}`),
            maxHeight: '100%',
            maxWidth: '100%',
            backgroundColor: bgColor === 'transparent' ? 'transparent' : bgColor,
            backgroundImage: bgImage ? `url(${bgImage})` : bgColor === 'transparent' ? 'conic-gradient(#333 0.25turn, #1a1a1a 0.25turn 0.5turn, #333 0.5turn 0.75turn, #1a1a1a 0.75turn)' : 'none',
            backgroundSize: bgColor === 'transparent' ? '12px 12px' : 'cover',
            backgroundPosition: 'center',
          }}
          onMouseMove={(e) => {
            if (!isCaptureMode || isLocked) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const x = ((e.clientX - rect.left) / rect.width) * 100;
            const y = ((e.clientY - rect.top) / rect.height) * 100;
            setCapturePos({ x, y });
          }}
          onClick={(e) => {
            if (!isCaptureMode) return;
            if ((e.target as HTMLElement).closest('.capture-controls')) return;
            setIsLocked(!isLocked);
          }}
        >
          <canvas ref={canvasRef} className="w-full h-full object-contain z-10" />
          
          <video 
            ref={videoRef} 
            className="hidden" 
            loop muted playsInline
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
          />

          {isCaptureMode && (
            <div className={`absolute inset-0 z-40 ${isLocked ? 'pointer-events-none' : 'cursor-crosshair bg-black/20'}`}>
              <div 
                className={`absolute border-2 rounded-full shadow-[0_0_0_9999px_rgba(0,0,0,0.5)] pointer-events-none transition-colors ${isLocked ? 'border-green-500' : 'border-teal-600'}`}
                style={{
                  left: `${capturePos.x}%`,
                  top: `${capturePos.y}%`,
                  width: `${captureSize}%`,
                  aspectRatio: '1/1',
                  transform: 'translate(-50%, -50%)'
                }}
              >
                <div className={`absolute -top-8 left-1/2 -translate-x-1/2 text-white text-[10px] font-bold px-2 py-1 rounded uppercase tracking-widest whitespace-nowrap transition-colors ${isLocked ? 'bg-green-600' : 'bg-teal-600'}`}>
                  {isLocked ? 'تم تثبيت الموقع' : 'حرك الماوس لتحديد المكان'}
                </div>
              </div>
              
              <div className="absolute bottom-12 left-1/2 -translate-x-1/2 flex gap-4 pointer-events-auto capture-controls">
                <button 
                  onClick={(e) => { e.stopPropagation(); setIsCaptureMode(false); setIsLocked(false); }}
                  className="p-3 rounded-full bg-zinc-800 text-white hover:bg-zinc-700 transition-colors border border-white/10"
                >
                  <X className="w-6 h-6" />
                </button>
                
                <div className="flex items-center gap-2 bg-zinc-900/80 backdrop-blur-md px-4 py-2 rounded-full border border-white/10">
                  <span className="text-[10px] font-bold text-zinc-400 uppercase">الحجم:</span>
                  <input 
                    type="range" min="5" max="80" 
                    value={captureSize} 
                    onChange={(e) => setCaptureSize(parseInt(e.target.value))}
                    className="w-24 h-1 bg-white/20 rounded-lg appearance-none cursor-pointer accent-teal-600"
                  />
                </div>

                {!isLocked ? (
                  <button 
                    onClick={(e) => { e.stopPropagation(); setIsLocked(true); }}
                    className="px-6 py-2 rounded-full bg-teal-600 text-white hover:bg-teal-500 transition-colors font-bold text-[11px] uppercase tracking-widest"
                  >
                    تثبيت المكان
                  </button>
                ) : (
                  <button 
                    onClick={(e) => { e.stopPropagation(); handleCapture(); setIsLocked(false); }}
                    className="px-6 py-2 rounded-full bg-green-600 text-white hover:bg-green-500 transition-colors font-bold text-[11px] uppercase tracking-widest flex items-center gap-2"
                  >
                    <Camera className="w-4 h-4" />
                    تصوير الآن
                  </button>
                )}
              </div>
            </div>
          )}

          {!videoFile && (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-zinc-500 gap-4 z-20">
              <div className="p-4 rounded-2xl bg-zinc-900 border border-zinc-800">
                <Video className="w-8 h-8 text-teal-600 opacity-50" />
              </div>
              <p className="text-xs font-mono uppercase tracking-widest">في انتظار ملف الفيديو...</p>
            </div>
          )}
        </div>
      </div>

      {/* Controls Bar */}
      <div className="bg-white rounded-2xl border border-zinc-200 p-4 flex flex-col gap-4 shadow-lg">
        <div className="flex items-center gap-4">
          <input 
            type="range" 
            min="0" 
            max="100" 
            value={progress}
            onChange={(e) => {
              const percent = parseFloat(e.target.value);
              if (videoRef.current) {
                const time = (percent / 100) * videoRef.current.duration;
                videoRef.current.currentTime = time;
                setProgress(percent);
              }
            }}
            className="flex-1 h-1.5 bg-zinc-200 rounded-lg appearance-none cursor-pointer accent-teal-600"
          />
          <span className="text-[10px] font-mono text-zinc-500 w-12 text-right">
            {Math.round(progress)}%
          </span>
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <button 
              onClick={() => setIsPlaying(!isPlaying)}
              className="w-10 h-10 rounded-full bg-teal-600 text-white flex items-center justify-center hover:bg-teal-700 transition-all shadow-lg shadow-teal-600/20"
            >
              {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
            </button>
            <button 
              onClick={() => {
                if (videoRef.current) {
                  videoRef.current.currentTime = 0;
                  setProgress(0);
                }
              }}
              className="p-2.5 rounded-full bg-zinc-100 border border-zinc-200 text-zinc-600 hover:text-zinc-900 transition-colors"
              title="إعادة التشغيل"
            >
              <RotateCcw className="w-4.5 h-4.5" />
            </button>
            <div className="w-px h-6 bg-zinc-200 mx-2" />
            <button 
              onClick={() => setIsCaptureMode(true)}
              className="flex items-center gap-2 px-4 py-2 rounded-full bg-zinc-100 border border-zinc-200 text-zinc-900 hover:border-teal-600 transition-all group"
              title="التقاط لقطة شاشة"
            >
              <Camera className="w-4.5 h-4.5 text-teal-600 group-hover:scale-110 transition-transform" />
              <span className="text-[11px] font-bold uppercase tracking-widest">تصوير</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button 
              onClick={() => setFlipY(!flipY)}
              className={`px-4 py-2 rounded-full transition-all text-[10px] font-bold uppercase tracking-widest border ${flipY ? 'bg-teal-600 text-white border-teal-600 shadow-lg shadow-teal-600/20' : 'bg-zinc-100 text-zinc-900 border-zinc-200 hover:bg-zinc-200'}`}
            >
              عكس الاتجاه
            </button>
            <button 
              onClick={() => setSwapChannels(!swapChannels)}
              className={`px-4 py-2 rounded-full transition-all text-[10px] font-bold uppercase tracking-widest border ${swapChannels ? 'bg-teal-600 text-white border-teal-600 shadow-lg shadow-teal-600/20' : 'bg-zinc-100 text-zinc-900 border-zinc-200 hover:bg-zinc-200'}`}
            >
              تبديل القنوات
            </button>
            <button 
              onClick={() => setLayout(layout === 'vertical' ? 'horizontal' : layout === 'horizontal' ? 'vap' : 'vertical')}
              className={`flex items-center gap-2 px-4 py-2 rounded-full transition-all text-[10px] font-bold uppercase tracking-widest border ${layout === 'vap' ? 'bg-teal-600 text-white border-teal-600 shadow-lg shadow-teal-600/20' : 'bg-zinc-100 text-zinc-900 border-zinc-200 hover:bg-zinc-200'}`}
            >
              <Layout className="w-4 h-4" />
              {layout === 'vertical' ? 'أعلى/أسفل' : layout === 'horizontal' ? 'يمين/يسار' : 'وضع VAP'}
            </button>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {capturedImage && (
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className="absolute right-0 bottom-24 z-50 p-4 bg-white border border-zinc-200 rounded-2xl shadow-2xl flex flex-col gap-4 w-48"
          >
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-bold uppercase text-zinc-500">تم الالتقاط</span>
              <button onClick={() => setCapturedImage(null)} className="text-zinc-500 hover:text-zinc-900">
                <X className="w-3 h-3" />
              </button>
            </div>
            <div className="aspect-square rounded-full overflow-hidden border border-teal-600/20 bg-zinc-100">
              <img src={capturedImage} alt="Captured" className="w-full h-full object-cover" />
            </div>
            <button 
              onClick={downloadCapture}
              className="w-full py-2 bg-teal-600 text-white rounded-lg text-[10px] font-bold uppercase tracking-widest flex items-center justify-center gap-2 hover:bg-teal-700 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              حفظ الصورة
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
});
