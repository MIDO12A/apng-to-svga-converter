import React, { useState, useEffect, useRef } from 'react';
import { Play, Pause, SkipBack, SkipForward, Maximize2, Monitor, RefreshCw, Cpu, Flame } from 'lucide-react';
import OfficialSVGAPlayer from './OfficialSVGAPlayer';
import { acquireCanvasContext, releaseCanvasContext, onContextLost } from '../utils/canvasFallback';

/**
 * WebGL-based Alpha Channel Display Component
 * نفس shader الكود المرجعي VideoAlphaPlayer.tsx بالضبط
 * يدمج RGB (النصف العلوي) مع Alpha (النصف السفلي) من صورة Dual Alpha
 * يتحول تلقائيًا إلى Canvas 2D على الهواتف التي لا تُنشئ سياق WebGL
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
  const ctx2dRef = useRef<CanvasRenderingContext2D | null>(null);
  const programRef = useRef<WebGLProgram | null>(null);
  const textureRef = useRef<WebGLTexture | null>(null);
  const lostRef = useRef(false);
  const [isReady, setIsReady] = useState(false);
  const [ready2dFallback, setReady2dFallback] = useState(false);
  const [mode2d, setMode2d] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // إنشاء السياق مرة واحدة، مع بديل 2D على الهواتف التي لا تُنشئ WebGL
    const acquired = acquireCanvasContext(canvas, { preserveDrawingBuffer: true, alpha: true });
    if (!acquired) { console.error('[AlphaDisplay] لا يوجد سياق canvas متاح'); return; }

    if (acquired.kind === '2d') {
      ctx2dRef.current = acquired.ctx;
      setMode2d(true);
      setReady2dFallback(true);
      return;
    }
    const gl = acquired.gl;
    glRef.current = gl;

    // الهاتف يفقد سياق WebGL عند تبديل التطبيقات — نرسم بـ 2D بدلًا من الشاشة السوداء
    const offLost = onContextLost(canvas, () => {
      lostRef.current = true;
      glRef.current = null;
      setReady2dFallback(true);
    });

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

    return () => {
      offLost();
      releaseCanvasContext(canvas);
    };
  }, []); // مرة واحدة فقط

  // عند تغيير الصورة - ارسم من جديد
  useEffect(() => {
    const gl = glRef.current;
    const texture = textureRef.current;
    const canvas = canvasRef.current;
    if (!canvas) return;

    setIsReady(false);

    const img = new Image();
    img.crossOrigin = 'anonymous';
    imgRef.current = img;

    img.onload = () => {
      const displayW = img.width;
      const displayH = img.height / 2;

      canvas.width  = displayW;
      canvas.height = displayH;

      // مسار البديل 2D: ادمج النصفين برمجيًا بنفس معادلة الـ shader
      if (!gl || !texture) {
        const ctx2d = ctx2dRef.current;
        if (!ctx2d) return;
        const off = document.createElement('canvas');
        off.width = displayW;
        off.height = displayH;
        const octx = off.getContext('2d');
        if (!octx) return;
        octx.drawImage(img, 0, 0);
        const src2d = octx.getImageData(0, 0, displayW, displayH);
        const out2d = octx.createImageData(displayW, displayH);
        for (let y = 0; y < displayH; y++) {
          for (let x = 0; x < displayW; x++) {
            const rgbIdx = (y * displayW + x) * 4;                 // النصف العلوي = RGB
            const aIdx = ((y + displayH) * displayW + x) * 4;     // النصف السفلي = Alpha
            const o = (y * displayW + x) * 4;
            out2d.data[o]     = src2d.data[rgbIdx];
            out2d.data[o + 1] = src2d.data[rgbIdx + 1];
            out2d.data[o + 2] = src2d.data[rgbIdx + 2];
            out2d.data[o + 3] = src2d.data[aIdx];
          }
        }
        ctx2d.putImageData(out2d, 0, 0);
        setIsReady(true);
        return;
      }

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
    <>
      {(ready2dFallback || mode2d) && (
        <div className="relative z-10 text-3xs font-mono text-center text-cyan-300 bg-cyan-950/60 border border-cyan-500/30 rounded px-2 py-1 mb-1">
          وضع المتصفح المبسّط (2D) — الشفافية محسوبة برمجيًا
        </div>
      )}
      <canvas
        ref={canvasRef}
        className={className}
        style={{ display: isReady ? 'block' : 'none' }}
      />
    </>
  );
}
