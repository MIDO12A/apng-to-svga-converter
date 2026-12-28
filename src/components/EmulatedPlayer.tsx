import React, { useState, useEffect, useRef } from 'react';
import { Play, Pause, SkipBack, SkipForward, Maximize2, Monitor, RefreshCw, Cpu, Flame } from 'lucide-react';
import OfficialSVGAPlayer from './OfficialSVGAPlayer';

/**
 * WebGL-based Alpha Channel Display Component
 * نفس shader الكود المرجعي VideoAlphaPlayer.tsx بالضبط
 * يدمج RGB (النصف العلوي) مع Alpha (النصف السفلي) من صورة Dual Alpha
 */
function AlphaChannelDisplay({ 
  imageUrl, 
  className,
  width,
  height 
}: { 
  imageUrl: string; 
  className: string;
  width: number;
  height: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const glRef = useRef<WebGLRenderingContext | null>(null);
  const programRef = useRef<WebGLProgram | null>(null);
  const textureRef = useRef<WebGLTexture | null>(null);
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // إنشاء WebGL context مرة واحدة
    const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, alpha: true });
    if (!gl) { console.error('WebGL not supported'); return; }
    glRef.current = gl;

    // نفس الـ shaders من VideoAlphaPlayer.tsx بالضبط
    const vsSource = `
      attribute vec2 aPosition;
      attribute vec2 aTexCoord;
      varying vec2 vTexCoord;
      void main() {
        gl_Position = vec4(aPosition, 0.0, 1.0);
        vTexCoord = aTexCoord;
      }
    `;

    // الـ shader يفترض:
    // - uIsVertical = true (الصورة مقسومة أعلى/أسفل)
    // - uSwapChannels = false (RGB أعلى، Alpha أسفل)
    // - uFlipY = false
    // مع UNPACK_FLIP_Y_WEBGL=1:
    //   texCoord.y=0 → أسفل الـ texture = أعلى الصورة الأصلية = RGB
    //   texCoord.y=1 → أعلى الـ texture = أسفل الصورة الأصلية = Alpha
    // لذلك: rgbCoord = texCoord.y * 0.5 + 0.5  (النصف العلوي من الـ texture بعد الـ flip)
    //        alphaCoord = texCoord.y * 0.5       (النصف السفلي من الـ texture بعد الـ flip)
    const fsSource = `
      precision mediump float;
      uniform sampler2D uSampler;
      varying vec2 vTexCoord;
      void main() {
        vec2 texCoord = vTexCoord;

        // vertical layout, no swap, no flipY - نفس الكود المرجعي
        vec2 rgbCoord   = vec2(texCoord.x, texCoord.y * 0.5 + 0.5);
        vec2 alphaCoord = vec2(texCoord.x, texCoord.y * 0.5);

        vec4 rgbSample   = texture2D(uSampler, rgbCoord);
        vec4 alphaSample = texture2D(uSampler, alphaCoord);

        gl_FragColor = vec4(rgbSample.rgb, alphaSample.r);
      }
    `;

    const createShader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
        console.error('Shader error:', gl.getShaderInfoLog(s));
      return s;
    };

    const program = gl.createProgram()!;
    gl.attachShader(program, createShader(gl.VERTEX_SHADER, vsSource));
    gl.attachShader(program, createShader(gl.FRAGMENT_SHADER, fsSource));
    gl.linkProgram(program);
    gl.useProgram(program);
    programRef.current = program;

    const vertices = new Float32Array([
      -1, -1, 0, 0,
       1, -1, 1, 0,
      -1,  1, 0, 1,
       1,  1, 1, 1,
    ]);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);

    const aPos = gl.getAttribLocation(program, 'aPosition');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 16, 0);

    const aTex = gl.getAttribLocation(program, 'aTexCoord');
    gl.enableVertexAttribArray(aTex);
    gl.vertexAttribPointer(aTex, 2, gl.FLOAT, false, 16, 8);

    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1); // نفس الكود المرجعي
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    textureRef.current = texture;
  }, []); // مرة واحدة فقط

  // عند تغيير الصورة - ارسم من جديد
  useEffect(() => {
    const gl = glRef.current;
    const texture = textureRef.current;
    const canvas = canvasRef.current;
    if (!gl || !texture || !canvas) return;

    setIsReady(false);

    const img = new Image();
    img.crossOrigin = 'anonymous';
    imgRef.current = img;

    img.onload = () => {
      // حجم الـ canvas = عرض الصورة × نصف الارتفاع (لأن الصورة dual alpha)
      const displayW = img.width;
      const displayH = img.height / 2;

      canvas.width  = displayW;
      canvas.height = displayH;
      gl.viewport(0, 0, displayW, displayH);

      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      setIsReady(true);
    };

    img.onerror = () => console.error('[AlphaDisplay] Failed to load:', imageUrl);
    img.src = imageUrl;
  }, [imageUrl]);

  return (
    <canvas
      ref={canvasRef}
      className={className}
      style={{ display: isReady ? 'block' : 'none' }}
    />
  );
}

interface EmulatedPlayerProps {
  images: string[]; // List of image URLs representing the resampled frames
  fps: number;
  totalDuration: number;
  activeIndex: number;
  setActiveIndex: (index: number | ((prev: number) => number)) => void;
  title: string;
  zipBlob?: Blob;
  width?: number;
  height?: number;
  audioBlob?: Blob;
}

export default function EmulatedPlayer({
  images,
  fps,
  totalDuration,
  activeIndex,
  setActiveIndex,
  title,
  zipBlob,
  width,
  height,
  audioBlob,
}: EmulatedPlayerProps) {
  const [isPlaying, setIsPlaying] = useState(true);
  const [speed, setSpeed] = useState(1); // 0.25, 0.5, 1, 1.5, 2
  const [bgType, setBgType] = useState<'checkerboard' | 'white' | 'dark' | 'mint'>('checkerboard');
  const [playerMode, setPlayerMode] = useState<'emulated' | 'official'>('emulated');
  const [showAlphaChannel, setShowAlphaChannel] = useState(false); // Toggle for alpha channel display

  console.log('EmulatedPlayer render:', {
    imagesLength: images.length,
    activeIndex,
    playerMode,
    zipBlob: !!zipBlob,
    showAlphaChannel
  });
  const [audioEl, setAudioEl] = useState<HTMLAudioElement | null>(null);

  // Force playerMode to emulated when there's no zipBlob
  useEffect(() => {
    if (!zipBlob && playerMode !== 'emulated') {
      setPlayerMode('emulated');
    }
  }, [zipBlob, playerMode]);

  const frameInterval = 1000 / fps;
  const numFrames = images.length;

  // Initialize audio element when audioBlob is provided
  useEffect(() => {
    if (audioBlob) {
      const newAudioEl = document.createElement('audio');
      newAudioEl.src = URL.createObjectURL(audioBlob);
      newAudioEl.preload = 'auto';
      newAudioEl.loop = true;
      setAudioEl(newAudioEl);
      
      return () => {
        URL.revokeObjectURL(newAudioEl.src);
        newAudioEl.pause();
      };
    } else {
      setAudioEl(null);
    }
  }, [audioBlob]);

  // Play/Pause audio when isPlaying changes
  useEffect(() => {
    if (!audioEl) return;
    if (isPlaying) {
      // Only reset currentTime to 0 if we were previously paused
      audioEl.playbackRate = speed;
      audioEl.play().catch(() => {
        console.log('Audio play prevented (user gesture required?)');
      });
    } else {
      audioEl.pause();
    }
  }, [isPlaying, audioEl, speed]);

  // Animation Loop based on target FPS and Speed
  useEffect(() => {
    if (!isPlaying) return;

    const msPerFrame = frameInterval / speed;
    let lastTime = performance.now();
    let rAFId: number;

    const loop = (time: number) => {
      const delta = time - lastTime;
      if (delta >= msPerFrame) {
        setActiveIndex((prev) => (prev + 1) % numFrames);
        // Correct for drift
        lastTime = time - (delta % msPerFrame);
      }
      rAFId = requestAnimationFrame(loop);
    };

    rAFId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rAFId);
  }, [isPlaying, fps, speed, numFrames, frameInterval, setActiveIndex]);

  const togglePlay = () => setIsPlaying(!isPlaying);

  const stepBackward = () => {
    setIsPlaying(false);
    setActiveIndex((activeIndex - 1 + numFrames) % numFrames);
  };

  const stepForward = () => {
    setIsPlaying(false);
    setActiveIndex((activeIndex + 1) % numFrames);
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    setIsPlaying(false);
    setActiveIndex(parseInt(e.target.value, 10));
  };

  // Helper to format delay timestamps
  const formatTime = (ms: number) => {
    const totalSec = ms / 1000;
    return `${totalSec.toFixed(2)}s`;
  };

  const getBackgroundClass = () => {
    switch (bgType) {
      case 'white':
        return 'bg-white border border-zinc-200';
      case 'dark':
        return 'bg-zinc-900 border border-zinc-800';
      case 'mint':
        return 'bg-emerald-950 border border-emerald-900';
      case 'checkerboard':
      default:
        return 'checkerboard border border-zinc-200';
    }
  };

  const currentElapsedMs = (activeIndex % numFrames) * frameInterval;

  return (
    <div className="bg-white rounded-2xl border border-zinc-200 p-6 shadow-sm flex flex-col gap-5" id="emulated_player_container">
      {/* Name and Background Toggles */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Monitor className="h-4 w-4 text-teal-600" />
          <h4 className="text-sm font-medium text-zinc-900 font-sans">{title}</h4>
        </div>

        {/* Backdrop Toggles and Alpha Channel Toggle */}
        <div className="flex items-center gap-2">
          {/* Backdrop Toggles */}
          <div className="flex items-center gap-1.5 p-1 bg-zinc-100/80 rounded-lg">
            {(['checkerboard', 'white', 'dark', 'mint'] as const).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setBgType(type)}
                id={`bg_toggle_${type}`}
                className={`text-3xs font-medium px-2 py-1 rounded transition-colors uppercase ${
                  bgType === type
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-500 hover:text-zinc-805'
                }`}
              >
                {type === 'mint' ? 'emerald' : type}
              </button>
            ))}
          </div>

          {/* Alpha Channel Toggle */}
          <button
            type="button"
            onClick={() => setShowAlphaChannel(!showAlphaChannel)}
            id="alpha_channel_toggle"
            className={`text-3xs font-medium px-3 py-1 rounded transition-colors uppercase ${
              showAlphaChannel
                ? 'bg-purple-600 text-white shadow-xs'
                : 'bg-zinc-100/80 text-zinc-500 hover:text-zinc-700'
            }`}
            title="Toggle Alpha Channel Visualization"
          >
            {showAlphaChannel ? 'Alpha View' : 'RGB'}
          </button>
        </div>
      </div>

      {zipBlob && (
        <div className="flex bg-zinc-100 rounded-xl p-1 gap-1" id="player_mode_selector">
          <button
            type="button"
            onClick={() => setPlayerMode('emulated')}
            className={`flex-1 py-1.5 text-xs rounded-lg font-medium transition-all text-center ${
              playerMode === 'emulated'
                ? 'bg-white text-zinc-900 shadow-xs font-semibold'
                : 'text-zinc-500 hover:text-zinc-800'
            }`}
          >
            Emulated Render (Sequence)
          </button>
          <button
            type="button"
            onClick={() => setPlayerMode('official')}
            className={`flex-1 py-1.5 text-xs rounded-lg font-medium transition-all text-center flex items-center justify-center gap-1.5 ${
              playerMode === 'official'
                ? 'bg-teal-600 text-white shadow-xs font-semibold'
                : 'text-zinc-500 hover:text-zinc-800'
            }`}
          >
            <Cpu className="h-3 w-3" /> Official Player (True Engine)
          </button>
        </div>
      )}



      {/* Screen Frame Player */}
      <div className="relative group rounded-xl overflow-hidden aspect-square max-h-[380px] w-full mx-auto flex items-center justify-center bg-zinc-50 border border-zinc-200">
        <div className={`absolute inset-0 transition-all duration-300 ${getBackgroundClass()}`} />
        
        {playerMode === 'emulated' ? (
          <>
            {images.length > 0 && (
              showAlphaChannel ? (
                <AlphaChannelDisplay
                  imageUrl={images[activeIndex % numFrames]}
                  width={width || 300}
                  height={height || 300}
                  className="relative z-10 max-h-[90%] max-w-[90%] object-contain select-none shadow-xs"
                />
              ) : (
                <img
                  src={images[activeIndex % numFrames]}
                  alt="Frame Emulated"
                  className="relative z-10 max-h-[90%] max-w-[90%] object-contain select-none shadow-xs"
                />
              )
            )}
            
            {images.length === 0 && (
              <div className="text-zinc-500 text-sm font-mono">
                No frames to display
              </div>
            )}

            {/* Playback Indicators */}
            <div className="absolute top-3 right-3 z-20 flex gap-2">
              <span className="bg-black/75 backdrop-blur-xs text-white text-4xs uppercase tracking-widest font-mono px-2 py-1 rounded-md font-bold select-none border border-white/10">
                {showAlphaChannel ? 'Alpha Merged' : 'RGB + Alpha'} {(activeIndex % numFrames) + 1}/{numFrames}
              </span>
            </div>
          </>
        ) : (
          zipBlob && (
            <div className="relative z-10 w-full h-full">
              <OfficialSVGAPlayer 
                zipBlob={zipBlob} 
                width={width || 300} 
                height={height || 300} 
              />
            </div>
          )
        )}
      </div>

      {playerMode === 'official' ? (
        <div className="bg-teal-50/20 rounded-xl p-3.5 border border-teal-500/10 text-center">
          <p className="text-[11px] font-sans text-teal-950/80 leading-normal">
            ✨ <strong>Official SVGA rendering validated dynamically.</strong> The compiled payload is running live inside the official engine canvas. Switch to <strong>Emulated Render</strong> to inspect individual frames sequentially.
          </p>
        </div>
      ) : (
        <>
          {/* Progress & Timing */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-2xs font-mono text-zinc-500">
              <span>{formatTime(currentElapsedMs)}</span>
              <span className="text-zinc-400">Total Duration: {formatTime(totalDuration)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={Math.max(0, numFrames - 1)}
              value={numFrames > 0 ? (activeIndex % numFrames) : 0}
              onChange={handleSeek}
              className="w-full accent-teal-600 h-1 rounded-lg bg-zinc-100 cursor-pointer appearance-none transition-all hover:bg-zinc-200"
              id="player_timeline_slider"
            />
          </div>

          {/* Player Utilities Bar */}
          <div className="flex flex-col lg:flex-row items-center justify-between gap-4 border-t border-zinc-100 pt-4">
            {/* Playback tools */}
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={stepBackward}
                id="player_prev_bttn"
                title="Step Back"
                className="p-2.5 rounded-xl border border-zinc-205 text-zinc-650 bg-white hover:bg-zinc-50 active:bg-zinc-100 transition-colors shadow-xs"
              >
                <SkipBack className="h-4 w-4" />
              </button>
              
              <button
                type="button"
                onClick={togglePlay}
                id="player_play_bttn"
                className={`p-3 rounded-xl shadow-md text-white transition-all transform active:scale-95 ${
                  isPlaying
                    ? 'bg-zinc-900 hover:bg-zinc-800 shadow-zinc-900/10'
                    : 'bg-teal-600 hover:bg-teal-700 shadow-teal-600/10'
                }`}
              >
                {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
              </button>

              <button
                type="button"
                onClick={stepForward}
                id="player_next_bttn"
                title="Step Forward"
                className="p-2.5 rounded-xl border border-zinc-205 text-zinc-650 bg-white hover:bg-zinc-50 active:bg-zinc-100 transition-colors shadow-xs"
              >
                <SkipForward className="h-4 w-4" />
              </button>
            </div>

            {/* Speed Controllers */}
            <div className="flex items-center gap-1 bg-zinc-50 p-1 border border-zinc-150/60 rounded-xl">
              {[0.25, 0.5, 1, 1.5, 2].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSpeed(s)}
                  id={`player_speed_${s}`}
                  className={`text-2xs font-mono font-medium px-2.5 py-1.5 rounded-lg transition-colors leading-none ${
                    speed === s
                      ? 'bg-white text-teal-700 shadow-sm border border-zinc-200/50'
                      : 'text-zinc-500 hover:text-zinc-850'
                  }`}
                >
                  {s}x
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
