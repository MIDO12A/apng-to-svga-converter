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

    // preserveDrawingBuffer=false: نسخ البافر في كل إطار هو أكبر سبب للتشنج على الهاتف
    const gl = canvas.getContext('webgl', { preserveDrawingBuffer: false, alpha: true, premultipliedAlpha: false });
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

    // تحديث شريط التقدم بمعدل منخفض ومنفصل عن حلقة الرسم
    let lastProgressAt = 0;
    let lastDrawAt = 0;
    const drawInterval = 1000 / 30; // 30 إطارًا كحد أقصى بدل 60

    const render = (now: number = 0) => {
      requestRef.current = requestAnimationFrame(render);

      if (now - lastDrawAt < drawInterval) return;
      lastDrawAt = now;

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
        
        // شريط التقدم 4 مرات في الثانية فقط، لا في كل إطار
        if (now - lastProgressAt > 250) {
          lastProgressAt = now;
          setProgress((video.currentTime / video.duration) * 100);
        }
      }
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
