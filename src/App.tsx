import { useState, useEffect, useRef, Fragment } from 'react';
import { renderAPNGToFrames, compileSVGA, isPNGFile, isAPNGFile } from './utils/apngRenderer';
import { generateSampleFrames } from './utils/sampleGenerator';
import { APNGSource, ExtractedFrame, ResampledSVGAMovie } from './types';
import { validateSVGA, SVGAValidationResult } from './utils/svgaValidator';
import { extractFramesFromSVGA } from './utils/svgaFrameExtractor';
import { extractFramesFromPAG } from './utils/pagFrameExtractor';
import { extractFramesFromMP4, extractAudioFromMP4 } from './utils/mp4FrameExtractor';
import { extractDualAlphaFrames } from './utils/mp4DualAlphaExtractor';
import { blendAllDualAlphaFrames } from './utils/frameBlender';
import { convertAPNGToVAP } from './utils/vapConverter';
import { compressSVGAActual, decodeSVGA } from './utils/svgaService';

// Components
import Header from './components/Header';
import UploadZone from './components/UploadZone';
import FrameAuditList from './components/FrameAuditList';
import EmulatedPlayer from './components/EmulatedPlayer';
import SpecInspector from './components/SpecInspector';
import ValidationStatus from './components/ValidationStatus';
import VAPConverter from './components/VAPConverter';
import { VideoAlphaPlayer, VideoAlphaPlayerHandle } from './components/VideoAlphaPlayer';
import AEStudio from './components/studio/AEStudio';
import PagGallery from './components/PagGallery';
import SvgaGallery from './components/SvgaGallery';
import ImagesGallery from './components/ImagesGallery';
import Mp4VapGallery from './components/Mp4VapGallery';
import AlphaVideoGallery from './components/AlphaVideoGallery';

// Icons
import {
  FileCode,
  Download,
  Info,
  Sliders,
  Play,
  CheckCircle,
  Activity,
  Maximize2,
  Minimize2,
  Trash2,
  RefreshCw,
  Upload,
  ImageIcon,
} from 'lucide-react';

/**
 * DualAlphaThumb - يعرض فريم dual-alpha بشفافية حقيقية باستخدام WebGL
 * يستخدم نفس shader الكود المرجعي VideoAlphaPlayer بالضبط
 * يستجيب لـ layout و swapChannels و flipY
 */
function DualAlphaThumb({
  frameUrl,
  index,
  layout = 'vertical',
  swapChannels = false,
  flipY = false,
}: {
  frameUrl: string;
  index: number;
  layout?: 'vertical' | 'horizontal' | 'vap';
  swapChannels?: boolean;
  flipY?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: false });
    if (!gl) return;

    const vsSource = `
      attribute vec2 aPosition;
      attribute vec2 aTexCoord;
      varying vec2 vTexCoord;
      void main() {
        gl_Position = vec4(aPosition, 0.0, 1.0);
        vTexCoord = aTexCoord;
      }
    `;

    // نفس shader VideoAlphaPlayer بالضبط - يدعم vertical/horizontal/swapChannels/flipY
    const fsSource = `
      precision mediump float;
      uniform sampler2D uSampler;
      uniform bool uIsVertical;
      uniform bool uSwapChannels;
      uniform bool uFlipY;
      varying vec2 vTexCoord;
      void main() {
        vec2 texCoord = vTexCoord;
        if (uFlipY) {
          texCoord.y = 1.0 - texCoord.y;
        }
        vec2 rgbCoord;
        vec2 alphaCoord;
        if (uIsVertical) {
          if (uSwapChannels) {
            rgbCoord   = vec2(texCoord.x, texCoord.y * 0.5);
            alphaCoord = vec2(texCoord.x, texCoord.y * 0.5 + 0.5);
          } else {
            rgbCoord   = vec2(texCoord.x, texCoord.y * 0.5 + 0.5);
            alphaCoord = vec2(texCoord.x, texCoord.y * 0.5);
          }
        } else {
          if (uSwapChannels) {
            rgbCoord   = vec2(texCoord.x * 0.5 + 0.5, texCoord.y);
            alphaCoord = vec2(texCoord.x * 0.5, texCoord.y);
          } else {
            rgbCoord   = vec2(texCoord.x * 0.5, texCoord.y);
            alphaCoord = vec2(texCoord.x * 0.5 + 0.5, texCoord.y);
          }
        }
        vec4 rgb   = texture2D(uSampler, rgbCoord);
        vec4 alpha = texture2D(uSampler, alphaCoord);
        gl_FragColor = vec4(rgb.rgb, alpha.r);
      }
    `;

    const makeShader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, makeShader(gl.VERTEX_SHADER, vsSource));
    gl.attachShader(prog, makeShader(gl.FRAGMENT_SHADER, fsSource));
    gl.linkProgram(prog);
    gl.useProgram(prog);

    const verts = new Float32Array([-1,-1,0,0, 1,-1,1,0, -1,1,0,1, 1,1,1,1]);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);

    const aPos = gl.getAttribLocation(prog, 'aPosition');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 16, 0);

    const aTex = gl.getAttribLocation(prog, 'aTexCoord');
    gl.enableVertexAttribArray(aTex);
    gl.vertexAttribPointer(aTex, 2, gl.FLOAT, false, 16, 8);

    const uIsVertical   = gl.getUniformLocation(prog, 'uIsVertical');
    const uSwapChannels = gl.getUniformLocation(prog, 'uSwapChannels');
    const uFlipY        = gl.getUniformLocation(prog, 'uFlipY');

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const isVert = layout !== 'horizontal';

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      // حجم الـ canvas يعتمد على layout - نفس منطق VideoAlphaPlayer
      const W = isVert ? img.width       : img.width  / 2;
      const H = isVert ? img.height / 2  : img.height;
      canvas.width  = W;
      canvas.height = H;
      gl.viewport(0, 0, W, H);

      gl.uniform1i(uIsVertical,   isVert ? 1 : 0);
      gl.uniform1i(uSwapChannels, swapChannels ? 1 : 0);
      gl.uniform1i(uFlipY,        flipY ? 1 : 0);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      setReady(true);
    };
    img.src = frameUrl;
  }, [frameUrl, layout, swapChannels, flipY]);

  return (
    <div
      className="relative flex-shrink-0 group rounded-lg overflow-hidden border border-zinc-200 hover:border-teal-500 transition-colors"
      style={{
        width: '56px',
        height: '72px',
        backgroundImage: 'conic-gradient(#d4d4d4 0.25turn, #ffffff 0.25turn 0.5turn, #d4d4d4 0.5turn 0.75turn, #ffffff 0.75turn)',
        backgroundSize: '8px 8px',
      }}
      title={`Frame ${index + 1}`}
    >
      <canvas
        ref={canvasRef}
        style={{ width: '100%', height: '100%', objectFit: 'contain', display: ready ? 'block' : 'none' }}
      />
      {!ready && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="w-3 h-3 border border-teal-500 border-t-transparent rounded-full animate-spin" />
        </div>
      )}
      <div className="absolute bottom-0 left-0 right-0 bg-black/50 text-white text-[8px] text-center py-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
        {index + 1}
      </div>
    </div>
  );
}

export default function App() {
  const [loading, setLoading] = useState(false);
  const [compiling, setCompiling] = useState(false);
  const [validating, setValidating] = useState(false);
  const [validationResult, setValidationResult] = useState<SVGAValidationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showValidationStatus, setShowValidationStatus] = useState(false);
  const [showSpecInspector, setShowSpecInspector] = useState(false);
  const [sourceType, setSourceType] = useState<'apng' | 'svga' | 'pag' | 'mp4' | null>(null);
  const [appMode, setAppMode] = useState<'converter' | 'mp4alpha' | 'studio' | 'gallery' | 'svgaGallery' | 'imagesGallery' | 'videoGallery' | 'alphaGallery'>('converter'); // تبديل بين المحول وعارض MP4 Alpha واستوديو التحرير

  // MP4 Alpha Viewer states
  const [mp4VideoFile, setMp4VideoFile] = useState<File | null>(null);
  const [mp4BgImage, setMp4BgImage] = useState<string | null>(null);
  const [mp4BgColor, setMp4BgColor] = useState<string>('transparent');
  const [mp4IsPlaying, setMp4IsPlaying] = useState(false);
  const [mp4Layout, setMp4Layout] = useState<'vertical' | 'horizontal' | 'vap'>('vertical');
  const [mp4SwapChannels, setMp4SwapChannels] = useState(false);
  const [mp4FlipY, setMp4FlipY] = useState(false);
  const [mp4Progress, setMp4Progress] = useState(0);
  const [mp4Exporting, setMp4Exporting] = useState(false);
  const [mp4ExportMessage, setMp4ExportMessage] = useState<string | null>(null);
  const [mp4VapVersion, setMp4VapVersion] = useState<'0.5' | '1.0'>('0.5');
  const [mp4AlphaScale, setMp4AlphaScale] = useState<0.5 | 1>(0.5);
  const [mp4Codec, setMp4Codec] = useState<'h264' | 'h265'>('h264');
  const [mp4QualityMode, setMp4QualityMode] = useState<'crf' | 'bitrate'>('crf');
  const [mp4Crf, setMp4Crf] = useState(29);
  const [mp4Bitrate, setMp4Bitrate] = useState(2000);
  const [mp4ExtractedFrames, setMp4ExtractedFrames] = useState<ExtractedFrame[]>([]);
  const [mp4RawFrames, setMp4RawFrames] = useState<ExtractedFrame[]>([]); // الفريمات الأصلية dual-alpha للعرض
  const [mp4FramesLoading, setMp4FramesLoading] = useState(false);
  const [mp4IsDualAlpha, setMp4IsDualAlpha] = useState(false); // هل الفيديو من نوع dual-alpha
  const [mp4IsDragging, setMp4IsDragging] = useState(false);
  const mp4PlayerRef = useRef<VideoAlphaPlayerHandle>(null);

  // Sources and extraction states
  const [sourceFile, setSourceFile] = useState<APNGSource | null>(null);
  const [frames, setFrames] = useState<ExtractedFrame[]>([]);
  const [rawDualAlphaFrames, setRawDualAlphaFrames] = useState<ExtractedFrame[]>([]); // الفريمات الأصلية قبل الدمج
  const [activeIndex, setActiveIndex] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [isDualAlpha, setIsDualAlpha] = useState(false);
  const [isBlended, setIsBlended] = useState(false);

  // Source Frame Cropping Range (for selecting source frames)
  const [sourceStartFrame, setSourceStartFrame] = useState(0);
  const [sourceEndFrame, setSourceEndFrame] = useState(0);

  // Compiler states
  const [targetFps, setTargetFps] = useState(20);
  const [exportFrameCountMode, setExportFrameCountMode] = useState<'fps' | 'exact'>('exact'); // Default to Exact Frame Count selection!
  const [customFrameCount, setCustomFrameCount] = useState(12);
  const [svgaMovie, setSvgaMovie] = useState<ResampledSVGAMovie | null>(null);

  // Compile latency tracker
  const [compileTimeSec, setCompileTimeSec] = useState<number>(0);

  // MP4 in converter mode states
  const [mp4ConverterFile, setMp4ConverterFile] = useState<File | null>(null);
  const [mp4ConverterUrl, setMp4ConverterUrl] = useState<string | null>(null);
  const [convMp4Playing, setConvMp4Playing] = useState(false);
  const [convMp4Layout, setConvMp4Layout] = useState<'vertical' | 'horizontal' | 'vap'>('vertical');
  const [convMp4Swap, setConvMp4Swap] = useState(false);
  const [convMp4Flip, setConvMp4Flip] = useState(false);
  const [convMp4Progress, setConvMp4Progress] = useState(0);
  const [convMp4ExportMsg, setConvMp4ExportMsg] = useState<string | null>(null);
  const [convMp4Exporting, setConvMp4Exporting] = useState(false);
  const [convMp4RawFrames, setConvMp4RawFrames] = useState<ExtractedFrame[] | null>(null); // النسخة الخام قبل الدمج
  const [convMp4ShowBlended, setConvMp4ShowBlended] = useState(true); // تبديل عرض خام/مدمج

  // تحكم في أبعاد التصدير وقص الهوامش
  const [exportCustomSize, setExportCustomSize] = useState(false);
  const [exportWidth, setExportWidth] = useState(0);
  const [exportHeight, setExportHeight] = useState(0);
  const [exportLockAspect, setExportLockAspect] = useState(true);
  const [cropTop, setCropTop] = useState(0);
  const [cropBottom, setCropBottom] = useState(0);

  // ضغط SVGA
  // تحجيم SVGA منفصل
  const [svgaCustomSize, setSvgaCustomSize] = useState(false);
  const [svgaOutputWidth, setSvgaOutputWidth] = useState(0);
  const [svgaOutputHeight, setSvgaOutputHeight] = useState(0);
  const [svgaLockAspect, setSvgaLockAspect] = useState(true);

  const [compressEnabled, setCompressEnabled] = useState(false);
  const [compressQuality, setCompressQuality] = useState(80);
  const [compressStripShapes, setCompressStripShapes] = useState(true);
  const [compressPreviousSize, setCompressPreviousSize] = useState<number | null>(null);
  const convMp4PlayerRef = useRef<VideoAlphaPlayerHandle>(null);

  // Ref to avoid stale closure in auto-compile effect (initialized after handleCompile definition)
  const handleCompileRef = useRef<(() => Promise<void>) | null>(null);

  // Automatically trigger compilation when target settings change
  useEffect(() => {
    if (frames.length > 0 && sourceFile) {
      handleCompileRef.current?.();
    }
  }, [frames, targetFps, exportFrameCountMode, customFrameCount, sourceStartFrame, sourceEndFrame, sourceFile, exportCustomSize, exportWidth, exportHeight, svgaCustomSize, svgaOutputWidth, svgaOutputHeight]);

  // تهيئة أبعاد SVGA من المصدر
  useEffect(() => {
    if (sourceFile) {
      if (!svgaOutputWidth) setSvgaOutputWidth(sourceFile.width);
      if (!svgaOutputHeight) setSvgaOutputHeight(sourceFile.height);
    }
  }, [sourceFile]);

  const handleFileSelected = async (buffer: ArrayBuffer, name: string, size: number) => {
    setLoading(true);
    setError(null);
    try {
      // Check if it's a PNG (APNG), SVGA, PAG, or MP4 file
      const isPNG = isPNGFile(buffer);
      const isSVGA = name.toLowerCase().endsWith('.svga');
      const isPAG = name.toLowerCase().endsWith('.pag');
      const isMP4 = name.toLowerCase().endsWith('.mp4');

      if (isPNG) {
        // Handle APNG
        if (!isAPNGFile(buffer)) {
          throw new Error(
            'This is a static PNG file. It does not contain any animated chunks (acTL). Please upload an Animated PNG, SVGA, PAG, or MP4 file.'
          );
        }

        frames.forEach((f) => URL.revokeObjectURL(f.url));

        const result = await renderAPNGToFrames(buffer);
        
        const sourceMeta: APNGSource = {
          name,
          size,
          width: result.apng.width,
          height: result.apng.height,
          numPlays: result.apng.numPlays,
          playTime: result.apng.playTime,
          framesCount: result.apng.frames.length,
        };

        setSourceFile(sourceMeta);
        setFrames(result.frames);
        setSourceType('apng');
        setSourceStartFrame(0);
        setSourceEndFrame(result.frames.length - 1);
        setCustomFrameCount(Math.min(result.frames.length, 30));
        setActiveIndex(0);
      } else if (isSVGA) {
        // Handle SVGA
        frames.forEach((f) => URL.revokeObjectURL(f.url));
        
        const result = await extractFramesFromSVGA(buffer, name);
        
        const sourceMeta: APNGSource = {
          name,
          size,
          width: result.width,
          height: result.height,
          numPlays: 0,
          playTime: (result.frames.length * 1000) / result.fps,
          framesCount: result.frames.length,
        };

        setSourceFile(sourceMeta);
        setFrames(result.frames);
        setSourceType('svga');
        setSourceStartFrame(0);
        setSourceEndFrame(result.frames.length - 1);
        setCustomFrameCount(Math.min(result.frames.length, 30));
        setActiveIndex(0);
      } else if (isPAG) {
        // Handle PAG
        frames.forEach((f) => URL.revokeObjectURL(f.url));
        
        const result = await extractFramesFromPAG(buffer, name);
        
        const sourceMeta: APNGSource = {
          name,
          size,
          width: result.width,
          height: result.height,
          numPlays: 0,
          playTime: (result.frames.length * 1000) / result.fps,
          framesCount: result.frames.length,
        };

        setSourceFile(sourceMeta);
        setFrames(result.frames);
        setSourceType('pag');
        setAudioBlob(result.audioBlob || null);
        setSourceStartFrame(0);
        setSourceEndFrame(result.frames.length - 1);
        setCustomFrameCount(Math.min(result.frames.length, 30));
        setActiveIndex(0);
      } else if (isMP4) {
        // Handle MP4 (including Dual Alpha format)
        frames.forEach((f) => URL.revokeObjectURL(f.url));
        
        setError(null);
        try {
          // Try to extract as dual alpha first
          let result;
          let isDualAlphaFormat = false;
          try {
            console.log('[MP4 Extraction] Attempting to extract as Dual Alpha format...');
            result = await extractDualAlphaFrames(buffer, name, 100, (progress, message) => {
              console.log(`[MP4 Extraction] ${progress}% - ${message}`);
            });
            
            if (result.isDualAlpha) {
              console.log('[MP4 Extraction] Detected Dual Alpha format (RGB + Alpha)');
              isDualAlphaFormat = true;
              
              // كشف اتجاه التكديس تلقائياً من أبعاد الفريم الخام (full stack)
              const rawFrame = result.frames[0];
              const rawFrameW = rawFrame?.width || result.width;
              const rawFrameH = rawFrame?.height || result.height;
              const isHorizontal = rawFrameW > rawFrameH * 1.3;
              const detectedLayout = isHorizontal ? 'horizontal' as const : 'vertical' as const;
              setConvMp4Layout(detectedLayout);
              console.log(`[MP4 Extraction] Auto-detected layout: ${detectedLayout} (raw frame: ${rawFrameW}x${rawFrameH})`);

              // حفظ الفريمات الخام قبل الدمج للتبديل بين عرض خام/مدمج
              setConvMp4RawFrames([...result.frames]);

              // Blend the frames automatically for dual alpha
              console.log('[MP4 Extraction] Blending frames...');
              const blendedFrames = await blendAllDualAlphaFrames(
                result.frames,
                result.width,
                result.height,
                (progress, message) => {
                  console.log(`[Frame Blender] ${progress}% - ${message}`);
                }
              );
              result.frames = blendedFrames;
            }
          } catch (dualAlphaError) {
            console.log('[MP4 Extraction] Not a Dual Alpha format, trying standard MP4...');
            // Fall back to standard MP4 extraction
            result = await extractFramesFromMP4(buffer, name, 100, (progress, message) => {
              console.log(`[MP4 Extraction] ${progress}% - ${message}`);
            });
            // حفظ الفريمات الخام (غير مدمجة) للعرض الخام
            setConvMp4RawFrames([...result.frames]);
          }
          
          // حفظ الفريمات الخام للحالات التي لم يتم حفظها فيها (مثلاً extractDualAlphaFrames أنتج فرمات غير dual-alpha)
          if (!isDualAlphaFormat && result.frames && result.frames.length > 0) {
            setConvMp4RawFrames([...result.frames]);
          }

          // Check if frames were extracted successfully
          if (!result.frames || result.frames.length === 0) {
            throw new Error('Failed to extract frames from MP4. The file may be corrupted or in an unsupported format. Please try a different MP4 file.');
          }
          
          // Extract audio if available
          const audio = await extractAudioFromMP4(buffer);
          
          const sourceMeta: APNGSource = {
            name,
            size,
            width: result.width,
            height: result.height,
            numPlays: 0,
            playTime: (result.frames.length * 1000) / result.fps,
            framesCount: result.frames.length,
          };

          setSourceFile(sourceMeta);
          setFrames(result.frames);
          setSourceType('mp4');
          setAudioBlob(audio);
          setIsDualAlpha(isDualAlphaFormat);
          setIsBlended(isDualAlphaFormat);
          setSourceStartFrame(0);
          setSourceEndFrame(result.frames.length - 1);
          setCustomFrameCount(Math.min(result.frames.length, 30));
          setActiveIndex(0);

          // Store MP4 file for WebGL player in converter mode
          if (mp4ConverterUrl) URL.revokeObjectURL(mp4ConverterUrl);
          const mp4File = new File([buffer], name, { type: 'video/mp4' });
          const mp4Url = URL.createObjectURL(mp4File);
          setMp4ConverterFile(mp4File);
          setMp4ConverterUrl(mp4Url);
          setConvMp4Playing(true); // تشغيل الفيديو تلقائياً فور التحميل
        } catch (mp4Error: any) {
          console.error('[MP4 Error]', mp4Error);
          if (mp4ConverterUrl) URL.revokeObjectURL(mp4ConverterUrl);
          setMp4ConverterFile(null);
          setMp4ConverterUrl(null);
          throw new Error(
            mp4Error.message || 
            'Failed to process MP4 file. The file may be corrupted, in an unsupported format, or too large. ' +
            'Supported formats: H.264, H.265, VP8, VP9 (including Dual Alpha format). ' +
            'Please try a different MP4 file or convert it using FFmpeg: ffmpeg -i input.mp4 -c:v libx264 -c:a aac output.mp4'
          );
        }
      } else {
        throw new Error('Unsupported file format. Please upload an APNG (.apng/.png), SVGA (.svga), PAG (.pag), or MP4 (.mp4) file.');
      }
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'An error occurred while parsing the file.');
      setSourceFile(null);
      setFrames([]);
      setSvgaMovie(null);
    } finally {
      setLoading(false);
    }
  };

  const handleLoadSample = async () => {
    setLoading(true);
    setError(null);
    try {
      // Clear previous frames
      frames.forEach((f) => URL.revokeObjectURL(f.url));

      // Simulate parsing latency for amazing UX
      await new Promise((resolve) => setTimeout(resolve, 800));

      const sampleFrames = await generateSampleFrames();

      const sourceMeta: APNGSource = {
        name: 'sample_neon_orbital_ring.apng',
        size: 147456, // ~144 KB
        width: 300,
        height: 300,
        numPlays: 0, // Infinite
        playTime: 2000,
        framesCount: sampleFrames.length,
      };

      setSourceFile(sourceMeta);
      setFrames(sampleFrames);
      setSourceType('apng');
      setSourceStartFrame(0);
      setSourceEndFrame(sampleFrames.length - 1);
      setCustomFrameCount(sampleFrames.length);
      setActiveIndex(0);
    } catch (err: any) {
      console.error(err);
      setError('An error occurred while generating structural samples.');
    } finally {
      setLoading(false);
    }
  };

  const handleCompile = async () => {
    if (!sourceFile || frames.length === 0) return;
    setCompiling(true);
    setValidating(true);
    setValidationResult(null);
    const t0 = performance.now();
    try {
      // Slice original frames list to the selected subset frame range
      let activeFramesSubset = frames.slice(sourceStartFrame, sourceEndFrame + 1);
      if (activeFramesSubset.length === 0) {
        throw new Error('Please select at least 1 valid frame in the range.');
      }

      // تطبيق أبعاد SVGA المخصصة (منفصلة عن Crop/VAP)
      const useSvgaSize = svgaCustomSize && svgaOutputWidth > 0 && svgaOutputHeight > 0;
      const compW = useSvgaSize ? svgaOutputWidth : sourceFile.width;
      const compH = useSvgaSize ? svgaOutputHeight : sourceFile.height;
      if (useSvgaSize) {
        const cropFn = (await import('./utils/frameBlender')).cropAndResizeFrame;
        const resized: ExtractedFrame[] = [];
        for (let i = 0; i < activeFramesSubset.length; i++) {
          const f = activeFramesSubset[i];
          try {
            const newBlob = await cropFn(f.blob, sourceFile.width, sourceFile.height,
              0, 0, compW, compH, 0);
            const newUrl = URL.createObjectURL(newBlob);
            resized.push({ ...f, width: compW, height: compH, blob: newBlob, url: newUrl });
            // لا نلغي frame URLs هنا لأن `frames` state لا يزال يشير لها
            // الإلغاء يتم فقط عند تحميل ملف جديد أو مسح المساحة العملية
          } catch { resized.push(f); }
        }
        activeFramesSubset = resized;
      }

      const compiled = await compileSVGA(
        compW, compH,
        activeFramesSubset,
        targetFps,
        exportFrameCountMode === 'exact' ? customFrameCount : undefined
      );
      setSvgaMovie(compiled);
      const t1 = performance.now();
      setCompileTimeSec((t1 - t0) / 1000);

      // Trigger lightweight byte verification scan
      try {
        const auditData = await validateSVGA(compiled.zipBlob);
        setValidationResult(auditData);
      } catch (valErr) {
        console.error('Lightweight parser error during validation:', valErr);
      }
    } catch (err: any) {
      console.error(err);
      setError('Failed to bundle resources into SVGA package.');
    } finally {
      setCompiling(false);
      setValidating(false);
    }
  };
  handleCompileRef.current = handleCompile;

  const downloadSVGAFile = () => {
    if (!svgaMovie || !sourceFile) return;

    // Get original filename without extension
    const baseName = sourceFile.name.replace(/\.[^/.]+$/, '');
    const svgaName = `${baseName}.svga`;

    const url = URL.createObjectURL(svgaMovie.zipBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = svgaName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const loadMp4Buffer = async (file: File) => {
    return await file.arrayBuffer();
  };

  // استخراج الفريمات فور اختيار الفيديو
  const handleMp4FileSelected = async (file: File) => {
    setMp4VideoFile(file);
    setMp4ExtractedFrames([]);
    setMp4RawFrames([]);
    setMp4FramesLoading(true);
    try {
      const buffer = await file.arrayBuffer();
      // أولاً: استخرج الفريمات الأصلية (dual alpha) للعرض بـ WebGL
      try {
        const rawResult = await extractDualAlphaFrames(buffer, file.name, 60, () => {});
        if (rawResult.isDualAlpha) {
          setMp4IsDualAlpha(true);
          setMp4RawFrames(rawResult.frames); // الفريمات الأصلية للعرض
          // ثم ادمجها للتصدير
          const blendLayout = mp4Layout === 'vap' ? 'vertical' : mp4Layout;
          const blended = await blendAllDualAlphaFrames(rawResult.frames, rawResult.width, rawResult.height, () => {}, blendLayout, mp4SwapChannels);
          setMp4ExtractedFrames(blended);
          return;
        }
        // لم يتم الكشف كـ dual-alpha — نخزن الفريمات ونستخدم الكشف بالابعاد في العرض
        setMp4RawFrames(rawResult.frames);
        setMp4ExtractedFrames(rawResult.frames);
      } catch (_) {
        // الفريمات من extractor dual-alpha فشلت — استخدم المستخرج العادي
        const standard = await extractFramesFromMP4(buffer, file.name, 60, () => {});
        setMp4RawFrames(standard.frames);
        setMp4ExtractedFrames(standard.frames);
        setMp4IsDualAlpha(false);
      }
    } catch (err) {
      console.error('[MP4 Frame Extract]', err);
    } finally {
      setMp4FramesLoading(false);
      setMp4IsPlaying(true); // تشغيل الفيديو تلقائياً فور التحميل
    }
  };

  const extractMp4FramesForExport = async (
    buffer: ArrayBuffer,
    fileName: string,
    onProgress?: (progress: number, message: string) => void
  ) => {
    try {
      const result = await extractDualAlphaFrames(buffer, fileName, 60, onProgress);
      if (result.isDualAlpha) {
        onProgress?.(50, 'Blending dual-alpha frames...');
        const blendLayout = mp4Layout === 'vap' ? 'vertical' : mp4Layout;
        const blendedFrames = await blendAllDualAlphaFrames(result.frames, result.width, result.height, onProgress, blendLayout, mp4SwapChannels);
        return {
          width: result.width,
          height: result.height,
          fps: result.fps,
          frames: blendedFrames,
        };
      }
      return {
        width: result.width,
        height: result.height,
        fps: result.fps,
        frames: result.frames,
      };
    } catch (dualAlphaError) {
      onProgress?.(0, 'Fallback to standard MP4 extraction...');
      const standard = await extractFramesFromMP4(buffer, fileName, 60, onProgress);
      return {
        width: standard.width,
        height: standard.height,
        fps: standard.fps,
        frames: standard.frames,
      };
    }
  };

  const exportVapFromMp4 = async () => {
    if (!mp4VideoFile) return;
    setMp4Exporting(true);
    setMp4ExportMessage('Initializing VAP export...');

    try {
      const buffer = await loadMp4Buffer(mp4VideoFile);
      const audio = await extractAudioFromMP4(buffer);

      // استخدم الفريمات المستخرجة مسبقاً إن وُجدت
      let frames = mp4ExtractedFrames;
      let width = 0, height = 0, fps = 20;

      if (frames.length === 0) {
        setMp4ExportMessage('Extracting frames...');
        const extracted = await extractMp4FramesForExport(buffer, mp4VideoFile.name, (p, m) => {
          setMp4ExportMessage(`${m} (${Math.round(p)}%)`);
        });
        frames = extracted.frames;
        width = extracted.width;
        height = extracted.height;
        fps = extracted.fps;
        setMp4ExtractedFrames(frames);
      } else {
        // احسب الأبعاد من الفريم الأول و fps من متوسط التأخير
        width = frames[0].width;
        height = frames[0].height;
        const avgDelay = frames.reduce((s, f) => s + (f.delay || 0), 0) / frames.length;
        fps = avgDelay > 0 ? Math.round(1000 / avgDelay) : 20;
      }

      setMp4ExportMessage('Converting frames to VAP format...');
      const vapResult = await convertAPNGToVAP(frames, {
        width,
        height,
        fps,
        version: mp4VapVersion,
        alphaScale: mp4AlphaScale,
        codec: mp4Codec,
        qualityMode: mp4QualityMode,
        crf: mp4Crf,
        bitrate: mp4Bitrate,
        audioBlob: audio,
        onProgress: (progress, message) => {
          setMp4ExportMessage(`${message} (${Math.round(progress)}%)`);
        },
      });

      setMp4ExportMessage('Preparing download...');
      const videoUrl = URL.createObjectURL(vapResult.videoBlob);
      const link = document.createElement('a');
      link.href = videoUrl;
      link.download = `${mp4VideoFile.name.replace(/\.[^/.]+$/, '')}.mp4`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      await new Promise(resolve => setTimeout(resolve, 500));
      URL.revokeObjectURL(videoUrl);

      setMp4ExportMessage('✓ تم تنزيل ملف MP4 بنجاح.');
    } catch (err: any) {
      console.error('VAP export failed:', err);
      setMp4ExportMessage(err?.message || 'فشل تصدير VAP');
    } finally {
      setMp4Exporting(false);
      setTimeout(() => setMp4ExportMessage(null), 4000);
    }
  };

  const exportSvgaFromMp4 = async () => {
    if (!mp4VideoFile) return;
    setMp4Exporting(true);
    setMp4ExportMessage('Initializing SVGA export...');

    try {
      const buffer = await loadMp4Buffer(mp4VideoFile);

      // استخدم الفريمات المستخرجة مسبقاً إن وُجدت
      let frames = mp4ExtractedFrames;
      let width = 0, height = 0, fps = 20;

      if (frames.length === 0) {
        setMp4ExportMessage('Extracting frames...');
        const extracted = await extractMp4FramesForExport(buffer, mp4VideoFile.name, (p, m) => {
          setMp4ExportMessage(`${m} (${Math.round(p)}%)`);
        });
        frames = extracted.frames;
        width = extracted.width;
        height = extracted.height;
        fps = extracted.fps;
        setMp4ExtractedFrames(frames);
      } else {
        width = frames[0].width;
        height = frames[0].height;
        const avgDelay = frames.reduce((s, f) => s + (f.delay || 0), 0) / frames.length;
        fps = avgDelay > 0 ? Math.round(1000 / avgDelay) : 20;
      }

      setMp4ExportMessage('Compiling SVGA package...');
      const compiled = await compileSVGA(width, height, frames, fps, undefined);

      setMp4ExportMessage('Preparing download...');
      const url = URL.createObjectURL(compiled.zipBlob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${mp4VideoFile.name.replace(/\.[^/.]+$/, '')}.svga`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      await new Promise(resolve => setTimeout(resolve, 500));
      URL.revokeObjectURL(url);

      setMp4ExportMessage('✓ تم إنشاء ملف SVGA بنجاح.');
    } catch (err: any) {
      console.error('SVGA export failed:', err);
      setMp4ExportMessage(err?.message || 'فشل تصدير SVGA');
    } finally {
      setMp4Exporting(false);
      setTimeout(() => setMp4ExportMessage(null), 4000);
    }
  };

  // دمج الشفافية يدوياً للإطارات (حال فشل الكشف التلقائي)
  const forceBlendMp4Frames = async () => {
    const sourceFrames = convMp4RawFrames || frames;
    if (!mp4ConverterFile || sourceFrames.length === 0) return;
    setConvMp4ExportMsg('جاري دمج الشفافية يدوياً...');
    setConvMp4Exporting(true);
    try {
      // استخدم أبعاد أول فريم لاكتشاف الترتيب
      const firstFrame = sourceFrames[0];
      const isHorizontalStack = firstFrame.width > firstFrame.height * 1.3;
      const layout = isHorizontalStack ? 'horizontal' as const : 'vertical' as const;
      const contentW = isHorizontalStack ? Math.round(firstFrame.width / 2) : firstFrame.width;
      const contentH = isHorizontalStack ? firstFrame.height : Math.round(firstFrame.height / 2);
      setConvMp4Layout(layout);
      const blended = await blendAllDualAlphaFrames(
        sourceFrames, contentW, contentH,
        (p, m) => setConvMp4ExportMsg(`دمج ${p}% - ${m}`),
        layout, false
      );
      // استبدال الفريمات بالمدمجة
      setFrames(blended);
      setIsDualAlpha(true);
      setIsBlended(true);
      setConvMp4ExportMsg(`✓ تم دمج ${blended.length} إطار بنجاح`);
    } catch (err: any) {
      setConvMp4ExportMsg(err?.message || 'فشل دمج الشفافية');
    } finally {
      setConvMp4Exporting(false);
      setTimeout(() => setConvMp4ExportMsg(null), 4000);
    }
  };

  // معالجة الفريمات بقص الهوامش وتغيير الحجم
  const processExportFrames = async (framesIn: ExtractedFrame[], msgPrefix: string): Promise<{
    frames: ExtractedFrame[]; w: number; h: number;
  }> => {
    const srcW = sourceFile?.width || framesIn[0]?.width || 1;
    const srcH = sourceFile?.height || framesIn[0]?.height || 1;
    const doCrop = cropTop > 0 || cropBottom > 0;
    const doResize = exportCustomSize && exportWidth > 0 && exportHeight > 0;

    const finalW = doResize ? exportWidth : srcW;
    const finalH = doResize ? exportHeight : (doCrop ? srcH - cropTop - cropBottom : srcH);

    if (!doCrop && !doResize) return { frames: framesIn, w: finalW, h: finalH };

    // Check if cropAndResizeFrame is available
    let cropFn: typeof import('./utils/frameBlender').cropAndResizeFrame;
    try {
      cropFn = (await import('./utils/frameBlender')).cropAndResizeFrame;
    } catch {
      return { frames: framesIn, w: finalW, h: finalH };
    }

    const processed: ExtractedFrame[] = [];
    for (let i = 0; i < framesIn.length; i++) {
      const f = framesIn[i];
      try {
        setConvMp4ExportMsg(`${msgPrefix} معالجة ${i + 1}/${framesIn.length}...`);
        const newBlob = await cropFn(f.blob, srcW, srcH, cropTop, cropBottom, finalW, finalH);
        const oldUrl = f.url;
        const newUrl = URL.createObjectURL(newBlob);
        processed.push({
          ...f, width: finalW, height: finalH, blob: newBlob, url: newUrl,
        });
        URL.revokeObjectURL(oldUrl);
      } catch {
        processed.push(f);
      }
    }
    return { frames: processed, w: finalW, h: finalH };
  };

  // تصدير VAP من MP4 في وضع المحول
  const exportVapFromConverterMp4 = async () => {
    if (!mp4ConverterFile) return;
    setConvMp4Exporting(true);
    setConvMp4ExportMsg('جاري تجهيز تصدير VAP...');
    try {
      const buffer = await mp4ConverterFile.arrayBuffer();
      const audio = await extractAudioFromMP4(buffer);
      let framesToUse = frames.length > 0 ? frames : [];
      if (framesToUse.length === 0) {
        setConvMp4ExportMsg('لا توجد إطارات للتصدير');
        return;
      }
      // تطبيق القص وإعادة التحجيم
      const processed = await processExportFrames(framesToUse, 'VAP');
      framesToUse = processed.frames;

      const w = processed.w;
      const h = processed.h;
      setConvMp4ExportMsg('تحويل الإطارات إلى VAP...');
      const vapResult = await convertAPNGToVAP(framesToUse, {
        width: w, height: h, fps: 20,
        version: '0.5', alphaScale: 0.5,
        codec: 'h264', qualityMode: 'crf', crf: 29, bitrate: 2000,
        audioBlob: audio,
        onProgress: (p, m) => setConvMp4ExportMsg(`${m} (${Math.round(p)}%)`),
      });
      const videoUrl = URL.createObjectURL(vapResult.videoBlob);
      const link = document.createElement('a');
      link.href = videoUrl;
      link.download = `${sourceFile!.name.replace(/\.[^/.]+$/, '')}.mp4`;
      document.body.appendChild(link); link.click(); document.body.removeChild(link);
      URL.revokeObjectURL(videoUrl);
      setConvMp4ExportMsg('✓ تم تصدير VAP بنجاح');
    } catch (err: any) {
      console.error('[Converter MP4 VAP Export]', err);
      setConvMp4ExportMsg(err?.message || 'فشل تصدير VAP');
    } finally {
      setConvMp4Exporting(false);
      setTimeout(() => setConvMp4ExportMsg(null), 4000);
    }
  };

  // تصدير SVGA من MP4 في وضع المحول
  const exportSvgaFromConverterMp4 = async () => {
    if (!mp4ConverterFile) return;
    setConvMp4Exporting(true);
    setConvMp4ExportMsg('جاري تجهيز تصدير SVGA...');
    try {
      let framesToUse = frames.length > 0 ? frames : [];
      if (framesToUse.length === 0) {
        setConvMp4ExportMsg('لا توجد إطارات للتصدير');
        return;
      }
      // تطبيق تغيير الحجم (بدون قص هوامش لـ SVGA)
      const srcW = sourceFile?.width || framesToUse[0]?.width || 1;
      const srcH = sourceFile?.height || framesToUse[0]?.height || 1;
      const doResize = exportCustomSize && exportWidth > 0 && exportHeight > 0;
      const finalW = doResize ? exportWidth : srcW;
      const finalH = doResize ? exportHeight : srcH;
      if (doResize) {
        const cropFn = (await import('./utils/frameBlender')).cropAndResizeFrame;
        const resized: ExtractedFrame[] = [];
        for (let i = 0; i < framesToUse.length; i++) {
          const f = framesToUse[i];
          setConvMp4ExportMsg(`SVGA تحجيم ${i + 1}/${framesToUse.length}...`);
          try {
            const newBlob = await cropFn(f.blob, srcW, srcH, 0, 0, finalW, finalH);
            const oldUrl = f.url;
            const newUrl = URL.createObjectURL(newBlob);
            resized.push({ ...f, width: finalW, height: finalH, blob: newBlob, url: newUrl });
            URL.revokeObjectURL(oldUrl);
          } catch { resized.push(f); }
        }
        framesToUse = resized;
      }
      setConvMp4ExportMsg('تجميع SVGA...');
      const compiled = await compileSVGA(finalW, finalH, framesToUse, 20, undefined);
      const url = URL.createObjectURL(compiled.zipBlob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${sourceFile!.name.replace(/\.[^/.]+$/, '')}.svga`;
      document.body.appendChild(link); link.click(); document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setConvMp4ExportMsg('✓ تم تصدير SVGA بنجاح');
    } catch (err: any) {
      console.error('[Converter MP4 SVGA Export]', err);
      setConvMp4ExportMsg(err?.message || 'فشل تصدير SVGA');
    } finally {
      setConvMp4Exporting(false);
      setTimeout(() => setConvMp4ExportMsg(null), 4000);
    }
  };

  // ضغط SVGA الحالي (يقلل الحجم فقط، لا يغير الأبعاد أو الفريمات)
  const compressCurrentSVGA = async () => {
    if (!svgaMovie) return;
    setCompiling(true);
    try {
      // فك تشفير الـ SVGA المترجم
      const decoded = await decodeSVGA(svgaMovie.zipBlob);
      const originalSize = svgaMovie.zipBlob.size;
      setCompressPreviousSize(originalSize);

      // الضغط: نحافظ على نفس عدد الفريمات والأبعاد الأصلية
      const compressedBlob = await compressSVGAActual(
        decoded,
        svgaMovie.numFrames,  // targetFrames = نفس العدد الأصلي
        compressQuality,       // جودة الصور فقط
        1.0,                   // imageScale = 1.0 (بدون تغيير أبعاد)
        compressStripShapes,   // إزالة الأشكال
        false,                 // stripAudios
        1,                     // precision
        0, 0,                  // cropTop, cropBottom
        (p) => {}              // progress
      );

      // تحديث svgaMovie بالملف المضغوط (نفس عدد الفريمات والأبعاد)
      const updatedMovie: ResampledSVGAMovie = {
        ...svgaMovie,
        zipBlob: compressedBlob,
        zipSize: compressedBlob.size,
      };
      setSvgaMovie(updatedMovie);
    } catch (err: any) {
      console.error('[SVGA Compress]', err);
      setError('فشل ضغط SVGA: ' + (err?.message || ''));
    } finally {
      setCompiling(false);
    }
  };

  const formatSize = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const clearWorkspace = () => {
    frames.forEach((f) => URL.revokeObjectURL(f.url));
    if (mp4ConverterUrl) URL.revokeObjectURL(mp4ConverterUrl);
    setSourceFile(null);
    setFrames([]);
    setMp4ConverterFile(null);
    setMp4ConverterUrl(null);
    setSourceStartFrame(0);
    setSourceEndFrame(0);
    setCustomFrameCount(12);
    setSvgaMovie(null);
    setValidationResult(null);
    setError(null);
    setActiveIndex(0);
  };

  // Set resampled frame images for playing emulations
  const getResampledFramesImages = () => {
    const activeSubset = frames.slice(sourceStartFrame, sourceEndFrame + 1);
    if (!svgaMovie || !activeSubset.length) return [];
    
    const outImages: string[] = [];
    const frameInterval = 1000 / svgaMovie.fps;

    for (let k = 0; k < svgaMovie.numFrames; k++) {
      const activeTime = k * frameInterval;
      
      // Compute the active frame URL matching this resampled time
      let cumulative = 0;
      let activeUrl = activeSubset[0].url;
      
      for (let idx = 0; idx < activeSubset.length; idx++) {
        const nextLimit = cumulative + activeSubset[idx].delay;
        if (activeTime >= cumulative && activeTime < nextLimit) {
          activeUrl = activeSubset[idx].url;
          break;
        }
        cumulative = nextLimit;
        if (idx === activeSubset.length - 1) {
          activeUrl = activeSubset[idx].url; // safe bounds
        }
      }
      outImages.push(activeUrl);
    }
    return outImages;
  };

  return (
    <div className="min-h-screen flex flex-col select-none pb-12 font-sans">
      <Header />

      {/* Mode Toggle */}
      <div className="max-w-7xl mx-auto px-6 py-4">
        <div className="flex flex-wrap gap-2 bg-white rounded-xl border border-zinc-200 p-1 w-fit max-w-full [&>button]:whitespace-nowrap">
          <button
            onClick={() => setAppMode('converter')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${appMode === 'converter' ? 'bg-teal-600 text-white shadow-md' : 'text-zinc-600 hover:bg-zinc-100'}`}
          >
            APNG to SVGA
          </button>
          <button
            onClick={() => setAppMode('mp4alpha')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${appMode === 'mp4alpha' ? 'bg-teal-600 text-white shadow-md' : 'text-zinc-600 hover:bg-zinc-100'}`}
          >
            MP4 Alpha Viewer
          </button>
          <button
            onClick={() => setAppMode('gallery')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${appMode === 'gallery' ? 'bg-teal-600 text-white shadow-md' : 'text-zinc-600 hover:bg-zinc-100'}`}
          >
            PAG Gallery
          </button>
          <button
            onClick={() => setAppMode('svgaGallery')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${appMode === 'svgaGallery' ? 'bg-teal-600 text-white shadow-md' : 'text-zinc-600 hover:bg-zinc-100'}`}
          >
            SVGA Gallery
          </button>
          <button
            onClick={() => setAppMode('imagesGallery')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${appMode === 'imagesGallery' ? 'bg-teal-600 text-white shadow-md' : 'text-zinc-600 hover:bg-zinc-100'}`}
          >
            Images Gallery
          </button>
          <button
            onClick={() => setAppMode('videoGallery')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${appMode === 'videoGallery' ? 'bg-teal-600 text-white shadow-md' : 'text-zinc-600 hover:bg-zinc-100'}`}
          >
            MP4 / VAP Gallery
          </button>
          <button
            onClick={() => setAppMode('alphaGallery')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${appMode === 'alphaGallery' ? 'bg-teal-600 text-white shadow-md' : 'text-zinc-600 hover:bg-zinc-100'}`}
          >
            MP4 Alpha Gallery
          </button>
          <button
            onClick={() => setAppMode('studio')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all flex items-center gap-1.5 ${appMode === 'studio' ? 'bg-[#00a2ff] text-white shadow-md' : 'text-zinc-600 hover:bg-zinc-100'}`}
          >
            <span className="px-1 py-0.2 rounded bg-black/25 text-[10px] font-black">Ae</span>
            <span>AE Motion Studio</span>
          </button>
        </div>
      </div>

      <main className={`${appMode === 'studio' ? 'max-w-[1920px] px-3 py-2' : 'max-w-7xl px-6 py-8'} mx-auto flex-grow w-full flex flex-col gap-8`}>
        
        {/* AE Motion Studio Mode */}
        {appMode === 'gallery' ? (
          <PagGallery />
        ) : appMode === 'svgaGallery' ? (
          <SvgaGallery />
        ) : appMode === 'imagesGallery' ? (
          <ImagesGallery />
        ) : appMode === 'videoGallery' ? (
          <Mp4VapGallery />
        ) : appMode === 'alphaGallery' ? (
          <AlphaVideoGallery />
        ) : appMode === 'studio' ? (
          <AEStudio
            initialSvgaBlob={svgaMovie?.zipBlob || null}
            initialFileName={sourceFile?.name}
          />
        ) : appMode === 'mp4alpha' ? (
          <div className="w-full h-[calc(100vh-200px)] flex gap-6">
            {/* Sidebar */}
            <div className="w-80 bg-white rounded-2xl border border-zinc-200 p-6 flex flex-col gap-6 shadow-sm">
              <div className="flex items-center gap-3 pb-4 border-b border-zinc-100">
                <div className="w-8 h-8 bg-teal-600 rounded-lg flex items-center justify-center font-bold text-white">
                  α
                </div>
                <div>
                  <h2 className="text-sm font-bold tracking-tight">MP4 Alpha Viewer</h2>
                  <p className="text-[10px] text-zinc-500 uppercase tracking-widest">Dual-Alpha Engine</p>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-[11px] uppercase tracking-wider font-semibold text-zinc-500">فيديو المصدر (RGB + Alpha)</span>
                <div 
                  onClick={() => {
                    const input = document.createElement('input');
                    input.type = 'file';
                    input.accept = 'video/mp4';
                    input.onchange = (e) => {
                      const file = (e.target as HTMLInputElement).files?.[0];
                      if (file) handleMp4FileSelected(file);
                    };
                    input.click();
                  }}
                  onDragOver={(e) => { e.preventDefault(); setMp4IsDragging(true); }}
                  onDragLeave={(e) => { e.preventDefault(); setMp4IsDragging(false); }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setMp4IsDragging(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file && file.type === 'video/mp4') handleMp4FileSelected(file);
                  }}
                  className={`group relative h-32 rounded-xl border-2 border-dashed transition-all cursor-pointer flex flex-col items-center justify-center gap-2 overflow-hidden ${
                    mp4IsDragging ? 'border-teal-600 bg-teal-50 scale-[1.02]' : 'border-zinc-200 hover:border-teal-600 hover:bg-zinc-50'
                  }`}
                >
                  <div className={`transition-colors ${mp4IsDragging ? 'text-teal-600' : 'text-zinc-400 group-hover:text-teal-600'}`}>
                    <Upload className="w-5 h-5 mx-auto" />
                  </div>
                  <div className="text-center px-4">
                    <p className="text-[11px] font-medium truncate max-w-[200px] text-zinc-700">
                      {mp4FramesLoading ? 'جاري استخراج الإطارات...' : mp4VideoFile ? mp4VideoFile.name : 'اسحب ملف MP4 هنا'}
                    </p>
                    <p className="text-[9px] text-zinc-400 mt-0.5">أو انقر للاختيار من الجهاز</p>
                  </div>
                  {mp4FramesLoading && (
                    <div className="absolute inset-0 bg-white/60 flex items-center justify-center">
                      <div className="w-5 h-5 border-2 border-teal-600 border-t-transparent rounded-full animate-spin" />
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-[11px] uppercase tracking-wider font-semibold text-zinc-500">خلفية مخصصة</span>
                <div 
                  onClick={() => {
                    const input = document.createElement('input');
                    input.type = 'file';
                    input.accept = 'image/*';
                    input.onchange = (e) => {
                      const file = (e.target as HTMLInputElement).files?.[0];
                      if (file) {
                        const url = URL.createObjectURL(file);
                        setMp4BgImage(url);
                      }
                    };
                    input.click();
                  }}
                  className="group relative h-24 rounded-xl border-2 border-dashed border-zinc-200 transition-all cursor-pointer flex flex-col items-center justify-center gap-2 overflow-hidden hover:border-teal-600 hover:bg-zinc-50"
                >
                  <div className="text-zinc-400 group-hover:text-teal-600 transition-colors">
                    <ImageIcon className="w-5 h-5 mx-auto" />
                  </div>
                  <p className="text-[11px] font-medium text-zinc-700">{mp4BgImage ? 'تغيير الصورة' : 'اسحب صورة هنا'}</p>
                </div>
                {mp4BgImage && (
                  <button 
                    onClick={() => {
                      setMp4BgImage(null);
                      setMp4BgColor('transparent');
                    }}
                    className="w-full py-2 rounded-lg bg-zinc-100 border border-zinc-200 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-200 transition-colors mt-1"
                  >
                    إعادة تعيين الخلفية
                  </button>
                )}
              </div>

              <div className="flex flex-col gap-3">
                <span className="text-[11px] uppercase tracking-wider font-semibold text-zinc-500">ألوان صلبة</span>
                <div className="grid grid-cols-6 gap-2">
                  {['transparent', '#000000', '#ffffff', '#3b82f6', '#ef4444', '#10b981'].map((color) => (
                    <button
                      key={color}
                      onClick={() => {
                        setMp4BgColor(color);
                        setMp4BgImage(null);
                      }}
                      className={`aspect-square rounded-md border transition-all hover:scale-105 ${mp4BgColor === color && !mp4BgImage ? 'border-teal-600 scale-110' : 'border-zinc-200'}`}
                      style={{ 
                        backgroundColor: color === 'transparent' ? '#f5f5f5' : color,
                        backgroundImage: color === 'transparent' ? 'conic-gradient(#e5e5e5 0.25turn, #ffffff 0.25turn 0.5turn, #e5e5e5 0.5turn 0.75turn, #ffffff 0.75turn)' : 'none',
                        backgroundSize: '6px 6px'
                      }}
                    />
                  ))}
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-zinc-200 p-4 shadow-sm space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] uppercase tracking-wider font-semibold text-zinc-500">إعدادات تصدير VAP</span>
                </div>
                <div className="grid gap-3">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setMp4VapVersion('0.5')}
                      className={`py-2.5 rounded-lg text-xs font-medium transition-all ${mp4VapVersion === '0.5' ? 'bg-teal-600 text-white shadow-sm' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}
                    >
                      VAP 0.5
                    </button>
                    <button
                      type="button"
                      onClick={() => setMp4VapVersion('1.0')}
                      className={`py-2.5 rounded-lg text-xs font-medium transition-all ${mp4VapVersion === '1.0' ? 'bg-teal-600 text-white shadow-sm' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}
                    >
                      VAP 1.0
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setMp4Codec('h264')}
                      className={`py-2.5 rounded-lg text-xs font-medium transition-all ${mp4Codec === 'h264' ? 'bg-teal-600 text-white shadow-sm' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}
                    >
                      H.264
                    </button>
                    <button
                      type="button"
                      onClick={() => setMp4Codec('h265')}
                      className={`py-2.5 rounded-lg text-xs font-medium transition-all ${mp4Codec === 'h265' ? 'bg-teal-600 text-white shadow-sm' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}
                    >
                      H.265
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setMp4QualityMode('crf')}
                      className={`py-2.5 rounded-lg text-xs font-medium transition-all ${mp4QualityMode === 'crf' ? 'bg-teal-600 text-white shadow-sm' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}
                    >
                      CRF
                    </button>
                    <button
                      type="button"
                      onClick={() => setMp4QualityMode('bitrate')}
                      className={`py-2.5 rounded-lg text-xs font-medium transition-all ${mp4QualityMode === 'bitrate' ? 'bg-teal-600 text-white shadow-sm' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}
                    >
                      Bitrate
                    </button>
                  </div>
                  <div className="grid gap-2">
                    <div className="flex items-center justify-between text-[10px] text-zinc-500 uppercase tracking-wider">
                      <span>CRF</span>
                      <span>{mp4Crf}</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="51"
                      value={mp4Crf}
                      onChange={(e) => setMp4Crf(parseInt(e.target.value))}
                      className="w-full h-2 accent-teal-600 bg-zinc-100 rounded-lg cursor-pointer"
                    />
                  </div>
                  <div className="grid gap-2">
                    <div className="flex items-center justify-between text-[10px] text-zinc-500 uppercase tracking-wider">
                      <span>Bitrate (kbps)</span>
                      <span>{mp4Bitrate}k</span>
                    </div>
                    <input
                      type="range"
                      min="500"
                      max="10000"
                      step="500"
                      value={mp4Bitrate}
                      onChange={(e) => setMp4Bitrate(parseInt(e.target.value))}
                      className="w-full h-2 accent-teal-600 bg-zinc-100 rounded-lg cursor-pointer"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setMp4AlphaScale(0.5)}
                      className={`py-2.5 rounded-lg text-xs font-medium transition-all ${mp4AlphaScale === 0.5 ? 'bg-teal-600 text-white shadow-sm' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}
                    >
                      نصف العرض
                    </button>
                    <button
                      type="button"
                      onClick={() => setMp4AlphaScale(1)}
                      className={`py-2.5 rounded-lg text-xs font-medium transition-all ${mp4AlphaScale === 1 ? 'bg-teal-600 text-white shadow-sm' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}
                    >
                      نفس العرض
                    </button>
                  </div>
                </div>
              </div>

              <div className="mt-auto pt-6 border-t border-zinc-100 space-y-3">
                <div className="p-4 rounded-xl bg-teal-50 border border-teal-100 flex gap-3">
                  <Info className="w-4 h-4 text-teal-600 shrink-0" />
                  <p className="text-[10px] text-teal-700 leading-relaxed">
                    يتم دمج الجانب الأبيض (الماسك) مع الجانب الملون تلقائياً لإنتاج فيديو شفاف.
                  </p>
                </div>

                <div className="grid gap-2">
                  <button
                    onClick={exportVapFromMp4}
                    disabled={!mp4VideoFile || mp4Exporting}
                    className="w-full py-3 rounded-lg bg-teal-600 text-white font-semibold text-[11px] uppercase tracking-widest hover:bg-teal-700 transition-all disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    تصدير VAP
                  </button>
                  <button
                    onClick={exportSvgaFromMp4}
                    disabled={!mp4VideoFile || mp4Exporting}
                    className="w-full py-3 rounded-lg bg-white border border-zinc-200 text-zinc-900 font-semibold text-[11px] uppercase tracking-widest hover:bg-zinc-100 transition-all disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    تصدير SVGA
                  </button>
                </div>

                {mp4ExportMessage && (
                  <div className="rounded-xl bg-zinc-100 border border-zinc-200 p-3 text-[10px] text-zinc-700">
                    {mp4ExportMessage}
                  </div>
                )}
              </div>
            </div>

            {/* Main Content */}
            <div className="flex-1 flex flex-col gap-4 overflow-y-auto min-h-0">
              <VideoAlphaPlayer 
                ref={mp4PlayerRef}
                videoFile={mp4VideoFile} 
                bgImage={mp4BgImage} 
                bgColor={mp4BgColor} 
                vapConfig={null}
                isPlaying={mp4IsPlaying}
                setIsPlaying={setMp4IsPlaying}
                layout={mp4Layout}
                setLayout={setMp4Layout}
                swapChannels={mp4SwapChannels}
                setSwapChannels={setMp4SwapChannels}
                flipY={mp4FlipY}
                setFlipY={setMp4FlipY}
                progress={mp4Progress}
                setProgress={setMp4Progress}
              />

              {/* Extracted Frames Display - تظهر فور تحميل الفيديو - مثل FrameAuditList */}
              {(mp4RawFrames.length > 0 || mp4FramesLoading) && (
                <div className="bg-white rounded-2xl border border-zinc-200 p-4 shadow-sm overflow-hidden">
                  <div className="flex items-center justify-between mb-3 border-b border-zinc-100 pb-3">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-zinc-900">الإطارات المدمجة</span>
                      {mp4RawFrames.length > 0 && (
                        <span className="text-[10px] font-mono bg-zinc-100 text-zinc-500 px-2 py-0.5 rounded-full">
                          {mp4RawFrames.length} frames
                        </span>
                      )}
                      {/* badge يوضح الوضع الحالي */}
                      <span className={`text-[9px] font-bold uppercase px-2 py-0.5 rounded-full ${
                        mp4Layout === 'horizontal'
                          ? 'bg-blue-100 text-blue-700'
                          : mp4SwapChannels
                          ? 'bg-amber-100 text-amber-700'
                          : 'bg-teal-100 text-teal-700'
                      }`}>
                        {mp4Layout === 'horizontal' ? 'يمين/يسار' : mp4SwapChannels ? 'مقلوب' : 'أعلى/أسفل'}
                      </span>
                    </div>
                    {mp4RawFrames.length > 0 && (
                      <button
                        onClick={() => { setMp4ExtractedFrames([]); setMp4RawFrames([]); }}
                        className="text-xs px-3 py-1 rounded-lg bg-zinc-100 text-zinc-600 hover:bg-zinc-200 transition-colors"
                      >
                        مسح
                      </button>
                    )}
                  </div>

                  {mp4FramesLoading ? (
                    <div className="flex items-center gap-3 py-4 text-zinc-500 text-sm">
                      <div className="w-5 h-5 border-2 border-teal-600 border-t-transparent rounded-full animate-spin flex-shrink-0" />
                      جاري استخراج ودمج الإطارات...
                    </div>
                  ) : (
                    <>
                      {/* شريط أفقي بارتفاع ثابت - لا يتوسع */}
                      <div
                        className="overflow-x-auto overflow-y-hidden pb-2"
                        style={{ height: '100px' }}
                      >
                        <div className="flex gap-2 h-full" style={{ width: 'max-content' }}>
                          {mp4RawFrames.map((frame, index) => {
                            // كشف dual-alpha: تكديس عمودي (height=2*width) أو أفقي (width=2*height)
                            const isVertStack = frame.height === 2 * frame.width;
                            const isHorizStack = frame.width === 2 * frame.height;
                            const frameIsDualAlpha = mp4IsDualAlpha || isVertStack || isHorizStack;
                            const detectedLayout = isHorizStack ? 'horizontal' : 'vertical';
                            return frameIsDualAlpha ? (
                              <Fragment key={`${index}-${mp4Layout}-${mp4SwapChannels}-${mp4FlipY}`}>
                              <DualAlphaThumb
                                frameUrl={frame.url}
                                index={index}
                                layout={detectedLayout}
                                swapChannels={mp4SwapChannels}
                                flipY={mp4FlipY}
                              />
                              </Fragment>
                            ) : (
                              <div
                                key={index}
                                className="relative flex-shrink-0 group rounded-lg overflow-hidden border border-zinc-200 hover:border-teal-500 transition-colors"
                                style={{
                                  width: '56px',
                                  height: '72px',
                                  backgroundImage: 'conic-gradient(#d4d4d4 0.25turn, #ffffff 0.25turn 0.5turn, #d4d4d4 0.5turn 0.75turn, #ffffff 0.75turn)',
                                  backgroundSize: '8px 8px',
                                }}
                                title={`Frame ${index + 1}`}
                              >
                                <img
                                  src={frame.url}
                                  alt={`Frame ${index + 1}`}
                                  className="w-full h-full object-contain"
                                  referrerPolicy="no-referrer"
                                />
                                <div className="absolute bottom-0 left-0 right-0 bg-black/50 text-white text-[8px] text-center py-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                                  {index + 1}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                      <p className="mt-1 text-[10px] text-zinc-400">
                        ✓ {mp4RawFrames.length} إطار — الخلفية الشفافة تظهر بنمط رقعة الشطرنج
                      </p>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Step 1: File selection workspace or dashboard */}
            {!sourceFile ? (
              <div className="max-w-2xl mx-auto w-full py-10 transition-all duration-300">
                <UploadZone
                  onFileSelected={handleFileSelected}
                  onLoadSample={handleLoadSample}
                  loading={loading}
                  error={error}
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start transition-all duration-500">
            
            {/* LEFT: Compiler Configurations & Details */}
            <div className="lg:col-span-4 flex flex-col gap-6">
              
              {/* File details */}
              <div className="bg-white rounded-2xl border border-zinc-200 p-6 shadow-xs flex flex-col gap-4">
                <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                  <span className="text-xs font-semibold text-zinc-950 uppercase tracking-widest font-mono">Source Info</span>
                  <button
                    onClick={clearWorkspace}
                    className="text-zinc-400 hover:text-red-500 p-1.5 hover:bg-zinc-100 rounded-lg transition-colors"
                    title="Clear File"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex flex-col gap-3">
                  <div>
                    <span className="text-3xs text-zinc-400 uppercase tracking-wider font-bold block mb-1">File Name</span>
                    <span className="text-sm font-semibold text-zinc-900 truncate block select-all font-mono" title={sourceFile.name}>
                      {sourceFile.name}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <span className="text-3xs text-zinc-400 uppercase tracking-wider font-bold block mb-0.5">Native Size</span>
                      <span className="text-xs font-semibold text-zinc-700">{formatSize(sourceFile.size)}</span>
                    </div>
                    <div>
                      <span className="text-3xs text-zinc-400 uppercase tracking-wider font-bold block mb-0.5">Resolution</span>
                      <span className="text-xs font-semibold text-zinc-700">{sourceFile.width} × {sourceFile.height}px</span>
                    </div>
                    <div>
                      <span className="text-3xs text-zinc-400 uppercase tracking-wider font-bold block mb-0.5">Frame Count</span>
                      <span className="text-xs font-semibold text-zinc-700">{sourceFile.framesCount} frames</span>
                    </div>
                    <div>
                      <span className="text-3xs text-zinc-400 uppercase tracking-wider font-bold block mb-0.5">Animation cycle</span>
                      <span className="text-xs font-semibold text-zinc-700">{(sourceFile.playTime / 1000).toFixed(2)}s</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* MP4 Alpha Controls - تظهر فقط عند رفع MP4 */}
              {sourceType === 'mp4' && mp4ConverterFile && (
                <>
                  {/* خلفية مخصصة */}
                  <div className="bg-white rounded-2xl border border-zinc-200 p-6 shadow-sm flex flex-col gap-4">
                    <div className="flex items-center gap-3 pb-2 border-b border-zinc-100">
                      <div className="w-6 h-6 bg-teal-600 rounded-lg flex items-center justify-center font-bold text-white text-[10px]">α</div>
                      <span className="text-xs font-semibold text-zinc-950 uppercase tracking-widest font-mono">
                        MP4 Alpha Controls / تحكمات الشفافية
                      </span>
                    </div>

                    <div className="flex flex-col gap-2">
                      <span className="text-[10px] uppercase tracking-wider font-semibold text-zinc-500">خلفية مخصصة</span>
                      <div onClick={() => { const input = document.createElement('input'); input.type = 'file'; input.accept = 'image/*'; input.onchange = (e) => { const file = (e.target as HTMLInputElement).files?.[0]; if (file) { const url = URL.createObjectURL(file); setMp4BgImage(url); } }; input.click(); }}
                        className="group relative h-20 rounded-xl border-2 border-dashed border-zinc-200 transition-all cursor-pointer flex flex-col items-center justify-center gap-1 overflow-hidden hover:border-teal-600 hover:bg-zinc-50"
                      >
                        <div className="text-zinc-400 group-hover:text-teal-600 transition-colors"><ImageIcon className="w-4 h-4 mx-auto" /></div>
                        <p className="text-[10px] font-medium text-zinc-700">{mp4BgImage ? 'تغيير الصورة' : 'اسحب صورة هنا'}</p>
                      </div>
                      {mp4BgImage && (
                        <button onClick={() => { setMp4BgImage(null); setMp4BgColor('transparent'); }}
                          className="w-full py-1.5 rounded-lg bg-zinc-100 border border-zinc-200 text-[10px] font-semibold text-zinc-700 hover:bg-zinc-200 transition-colors">
                          إعادة تعيين الخلفية
                        </button>
                      )}
                    </div>

                    <div className="flex flex-col gap-2">
                      <span className="text-[10px] uppercase tracking-wider font-semibold text-zinc-500">ألوان صلبة</span>
                      <div className="grid grid-cols-6 gap-1.5">
                        {['transparent', '#000000', '#ffffff', '#3b82f6', '#ef4444', '#10b981'].map((color) => (
                          <button key={color} onClick={() => { setMp4BgColor(color); setMp4BgImage(null); }}
                            className={`aspect-square rounded-md border transition-all hover:scale-105 ${mp4BgColor === color && !mp4BgImage ? 'border-teal-600 scale-110' : 'border-zinc-200'}`}
                            style={{ backgroundColor: color === 'transparent' ? '#f5f5f5' : color,
                              backgroundImage: color === 'transparent' ? 'conic-gradient(#e5e5e5 0.25turn, #ffffff 0.25turn 0.5turn, #e5e5e5 0.5turn 0.75turn, #ffffff 0.75turn)' : 'none',
                              backgroundSize: '6px 6px' }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* إعدادات تصدير VAP */}
                  <div className="bg-white rounded-2xl border border-zinc-200 p-6 shadow-sm flex flex-col gap-4">
                    <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
                      <span className="text-xs font-semibold text-zinc-950 uppercase tracking-widest font-mono">VAP Export Settings</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button onClick={() => setMp4VapVersion('0.5')} className={`py-2 rounded-lg text-xs font-medium transition-all ${mp4VapVersion === '0.5' ? 'bg-teal-600 text-white shadow-sm' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}>VAP 0.5</button>
                      <button onClick={() => setMp4VapVersion('1.0')} className={`py-2 rounded-lg text-xs font-medium transition-all ${mp4VapVersion === '1.0' ? 'bg-teal-600 text-white shadow-sm' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}>VAP 1.0</button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button onClick={() => setMp4Codec('h264')} className={`py-2 rounded-lg text-xs font-medium transition-all ${mp4Codec === 'h264' ? 'bg-teal-600 text-white shadow-sm' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}>H.264</button>
                      <button onClick={() => setMp4Codec('h265')} className={`py-2 rounded-lg text-xs font-medium transition-all ${mp4Codec === 'h265' ? 'bg-teal-600 text-white shadow-sm' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}>H.265</button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button onClick={() => setMp4QualityMode('crf')} className={`py-2 rounded-lg text-xs font-medium transition-all ${mp4QualityMode === 'crf' ? 'bg-teal-600 text-white shadow-sm' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}>CRF</button>
                      <button onClick={() => setMp4QualityMode('bitrate')} className={`py-2 rounded-lg text-xs font-medium transition-all ${mp4QualityMode === 'bitrate' ? 'bg-teal-600 text-white shadow-sm' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}>Bitrate</button>
                    </div>
                    {mp4QualityMode === 'crf' ? (
                      <div className="flex flex-col gap-1">
                        <div className="flex justify-between text-[10px] text-zinc-500"><span>CRF</span><span>{mp4Crf}</span></div>
                        <input type="range" min="0" max="51" value={mp4Crf} onChange={(e) => setMp4Crf(parseInt(e.target.value))} className="w-full accent-teal-600 h-1.5 rounded-lg bg-zinc-100 cursor-pointer" />
                      </div>
                    ) : (
                      <div className="flex flex-col gap-1">
                        <div className="flex justify-between text-[10px] text-zinc-500"><span>Bitrate (kbps)</span><span>{mp4Bitrate}k</span></div>
                        <input type="range" min="500" max="10000" step="500" value={mp4Bitrate} onChange={(e) => setMp4Bitrate(parseInt(e.target.value))} className="w-full accent-teal-600 h-1.5 rounded-lg bg-zinc-100 cursor-pointer" />
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <button onClick={() => setMp4AlphaScale(0.5)} className={`py-2 rounded-lg text-xs font-medium transition-all ${mp4AlphaScale === 0.5 ? 'bg-teal-600 text-white shadow-sm' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}>نصف العرض</button>
                      <button onClick={() => setMp4AlphaScale(1)} className={`py-2 rounded-lg text-xs font-medium transition-all ${mp4AlphaScale === 1 ? 'bg-teal-600 text-white shadow-sm' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}>نفس العرض</button>
                    </div>
                  </div>

                  {/* زر دمج الشفافية يدوياً */}
                  <div className="bg-white rounded-2xl border border-amber-200 p-6 shadow-sm flex flex-col gap-3">
                    <button onClick={forceBlendMp4Frames} disabled={convMp4Exporting}
                      className="w-full py-2.5 rounded-lg bg-amber-500 text-white font-semibold text-xs hover:bg-amber-600 transition-all disabled:opacity-50 disabled:cursor-not-allowed">
                      🔄 دمج الشفافية يدوياً
                    </button>
                    {!isDualAlpha && frames.length > 0 && (
                      <p className="text-[9px] text-amber-600 text-center">اضغط إذا كانت الشفافية لم تدمج تلقائياً</p>
                    )}
                  </div>

                  {/* أزرار التصدير السريع */}
                  <div className="bg-white rounded-2xl border border-zinc-200 p-6 shadow-sm flex flex-col gap-3">
                    <button onClick={exportVapFromConverterMp4} disabled={convMp4Exporting}
                      className="w-full py-3 rounded-lg bg-teal-600 text-white font-semibold text-xs uppercase tracking-widest hover:bg-teal-700 transition-all disabled:cursor-not-allowed disabled:opacity-50">
                      ⬇ تصدير VAP + صوت
                    </button>
                    <button onClick={exportSvgaFromConverterMp4} disabled={convMp4Exporting}
                      className="w-full py-3 rounded-lg bg-white border border-zinc-200 text-zinc-900 font-semibold text-xs uppercase tracking-widest hover:bg-zinc-100 transition-all disabled:cursor-not-allowed disabled:opacity-50">
                      ⬇ تصدير SVGA
                    </button>
                    {audioBlob && (
                      <div className="flex items-center gap-2 text-[10px] text-emerald-600 bg-emerald-50 px-3 py-2 rounded-xl">
                        ✓ الصوت مستخرج ({Math.round(audioBlob.size / 1024)}KB)
                      </div>
                    )}
                    {isDualAlpha && (
                      <div className="flex items-center gap-2 text-[10px] text-teal-600 bg-teal-50 px-3 py-2 rounded-xl">
                        α Alpha مدمج تلقائياً
                      </div>
                    )}
                    {convMp4ExportMsg && (
                      <div className="rounded-xl bg-zinc-100 border border-zinc-200 p-2.5 text-[10px] text-zinc-700">{convMp4ExportMsg}</div>
                    )}
                  </div>
                </>
              )}

              {/* Dynamic Resampling & Frame Choosing Widget */}
              <div className="bg-white rounded-2xl border border-zinc-200 p-6 shadow-xs flex flex-col gap-5">
                <div className="flex items-center gap-2 border-b border-zinc-100 pb-3">
                  <Sliders className="h-4 w-4 text-teal-600" />
                  <span className="text-xs font-semibold text-zinc-950 uppercase tracking-widest font-mono">
                    Frame & Export Settings / إعدادات التصدير والفرمات
                  </span>
                </div>

                <div className="flex flex-col gap-5">
                  {/* Section A: Trim Source Frames (اختيار عدد ونطاق فرمات المصدر) */}
                  <div className="flex flex-col gap-2 border-b border-zinc-100 pb-4">
                    <div className="flex items-center justify-between">
                      <span className="text-3xs font-bold uppercase tracking-wider text-zinc-500">
                        1. Source Frame Range / إطارات المصدر
                      </span>
                      <span className="text-3xs font-mono font-bold bg-teal-50 text-teal-750 px-2.5 py-0.5 rounded-lg">
                        Selected: {sourceEndFrame - sourceStartFrame + 1} frames / فرمات
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 mt-1.5">
                      <div>
                        <label className="text-[10px] text-zinc-400 block mb-1">Start Frame / من الفريم</label>
                        <select
                          value={sourceStartFrame}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10);
                            setSourceStartFrame(val);
                            if (val > sourceEndFrame) {
                              setSourceEndFrame(val);
                            }
                          }}
                          className="w-full text-xs font-mono bg-zinc-50 border border-zinc-250 rounded-lg p-2 text-zinc-700 outline-none focus:border-teal-500 focus:bg-white transition-colors"
                        >
                          {frames.map((f, i) => (
                            <option key={i} value={i} disabled={i > sourceEndFrame}>
                              Frame #{i + 1}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="text-[10px] text-zinc-400 block mb-1">End Frame / إلى الفريم</label>
                        <select
                          value={sourceEndFrame}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10);
                            setSourceEndFrame(val);
                            if (val < sourceStartFrame) {
                              setSourceStartFrame(val);
                            }
                          }}
                          className="w-full text-xs font-mono bg-zinc-50 border border-zinc-250 rounded-lg p-2 text-zinc-700 outline-none focus:border-teal-500 focus:bg-white transition-colors"
                        >
                          {frames.map((f, i) => (
                            <option key={i} value={i} disabled={i < sourceStartFrame}>
                              Frame #{i + 1}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Section B: Choose Output Method Mode (طريقة تصدير عدد الفرمات المستهدفة) */}
                  <div className="flex flex-col gap-3">
                    <span className="text-3xs font-bold uppercase tracking-wider text-zinc-500">
                      2. Destination Frames / الفرمات المستهدفة للتصدير
                    </span>

                    <div className="grid grid-cols-2 gap-1 p-1 bg-zinc-100 rounded-xl text-[10px] font-medium font-sans">
                      <button
                        type="button"
                        onClick={() => {
                          setExportFrameCountMode('exact');
                          // default target frame count to matching the subset frames length
                          setCustomFrameCount(sourceEndFrame - sourceStartFrame + 1);
                        }}
                        className={`py-2 px-1.5 rounded-lg text-center transition-all ${
                          exportFrameCountMode === 'exact'
                            ? 'bg-white text-zinc-900 shadow-xs ring-1 ring-zinc-200/50 font-semibold'
                            : 'text-zinc-500 hover:text-zinc-750'
                        }`}
                      >
                        Exact Frames / بالعدد المحدد
                      </button>
                      <button
                        type="button"
                        onClick={() => setExportFrameCountMode('fps')}
                        className={`py-2 px-1.5 rounded-lg text-center transition-all ${
                          exportFrameCountMode === 'fps'
                            ? 'bg-white text-zinc-900 shadow-xs ring-1 ring-zinc-200/50 font-semibold'
                            : 'text-zinc-500 hover:text-zinc-750'
                        }`}
                      >
                        By FPS Rate / بمعدل الإطارات
                      </button>
                    </div>

                    {/* Dynamic Inputs based on selection */}
                    {exportFrameCountMode === 'exact' ? (
                      <div className="flex flex-col gap-2 bg-teal-50/10 border border-teal-500/10 rounded-xl p-3">
                        <div className="flex items-center justify-between text-2xs">
                          <span className="text-zinc-650 font-semibold">تصدير بالعدد المحدد:</span>
                          <span className="font-mono font-bold text-teal-700 bg-teal-50 px-2.5 py-1 rounded-lg border border-teal-100">
                            {customFrameCount} Frames / فرمات
                          </span>
                        </div>
                        <input
                          type="range"
                          min={1}
                          max={Math.max(60, frames.length * 2)}
                          value={customFrameCount}
                          onChange={(e) => setCustomFrameCount(parseInt(e.target.value, 10))}
                          className="w-full accent-teal-600 h-1.5 rounded-lg bg-zinc-100 cursor-pointer appearance-none"
                        />
                        <div className="flex justify-between text-[8px] text-zinc-400 font-mono">
                          <span>1 frame / فريم</span>
                          <span>{sourceEndFrame - sourceStartFrame + 1} original / الأصلي</span>
                          <span>{Math.max(60, frames.length * 2)} max / الأقصى</span>
                        </div>
                        <p className="text-[10px] text-zinc-400 font-sans mt-1 leading-normal">
                          * سيتم تصدير ملف الـ SVGA ليحتوي على <strong>{customFrameCount} إطارات (فرمات)</strong> بالضبط مع تكييف سرعة وسلاسة الحركة تلقائياً.
                        </p>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2 bg-zinc-50 border border-zinc-100 rounded-xl p-3">
                        <div className="flex items-center justify-between text-2xs">
                          <span className="text-zinc-650 font-semibold">معدل الإطارات للفيديو:</span>
                          <span className="font-mono font-bold text-teal-700 bg-teal-50 px-2.5 py-1 rounded-lg border border-teal-100">
                            {targetFps} FPS
                          </span>
                        </div>
                        <input
                          type="range"
                          min={4}
                          max={60}
                          value={targetFps}
                          onChange={(e) => setTargetFps(parseInt(e.target.value, 10))}
                          className="w-full accent-teal-600 h-1.5 rounded-lg bg-zinc-100 cursor-pointer appearance-none"
                        />
                        <div className="flex justify-between text-[8px] text-zinc-400 font-mono">
                          <span>4 FPS</span>
                          <span>24 FPS (Cinema)</span>
                          <span>60 FPS</span>
                        </div>
                        <p className="text-[10px] text-zinc-400 font-sans mt-1 leading-normal">
                          * يعتمد عدد الإطارات هنا تلقائياً على معدل الفرمات في الثانية وطول دورة الحركة الأصلية.
                        </p>
                      </div>
                    )}

                  </div>
                </div>
              </div>

              {/* Output Dimensions & Crop Settings */}
              {sourceFile && (
                <div className="bg-white rounded-2xl border border-zinc-200 p-6 shadow-xs flex flex-col gap-5">
                  <div className="flex items-center gap-2 border-b border-zinc-100 pb-3">
                    <span className="text-xs font-semibold text-zinc-950 uppercase tracking-widest font-mono">
                      Output Size & Crop / حجم وقص التصدير
                    </span>
                  </div>

                  {/* Crop margins */}
                  <div className="flex flex-col gap-3">
                    <span className="text-3xs font-bold uppercase tracking-wider text-zinc-500">
                      Crop Margins / قص الهوامش
                    </span>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] text-zinc-500">Top / أعلى ({cropTop}px)</label>
                        <input type="range" min={0} max={Math.max(1, Math.floor((sourceFile?.height || 100) * 0.3))}
                          value={cropTop}
                          onChange={(e) => {
                            const val = parseInt(e.target.value);
                            setCropTop(val);
                            setCropBottom(Math.min(cropBottom, (sourceFile?.height || 100) - val - 10));
                          }}
                          className="w-full accent-teal-600 h-1.5 rounded-lg bg-zinc-100 cursor-pointer"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] text-zinc-500">Bottom / أسفل ({cropBottom}px)</label>
                        <input type="range" min={0} max={Math.max(1, Math.floor((sourceFile?.height || 100) * 0.3))}
                          value={cropBottom}
                          onChange={(e) => {
                            const val = parseInt(e.target.value);
                            setCropBottom(val);
                            setCropTop(Math.min(cropTop, (sourceFile?.height || 100) - val - 10));
                          }}
                          className="w-full accent-teal-600 h-1.5 rounded-lg bg-zinc-100 cursor-pointer"
                        />
                      </div>
                    </div>
                    {(cropTop > 0 || cropBottom > 0) && (
                      <p className="text-[10px] text-teal-600">
                        الناتج: {(sourceFile?.height || 0) - cropTop - cropBottom}px ارتفاع (بدلاً من {sourceFile?.height || 0}px)
                      </p>
                    )}
                  </div>

                  <p className="text-[9px] text-zinc-400">
                    * Crop يطبق على VAP export. تحجيم SVGA منفصل في لوحة Compiler Status.
                  </p>
                </div>
              )}

              {/* Conversion Output Panel */}
              {svgaMovie && (
                <div className="bg-white rounded-2xl border border-teal-100 p-6 shadow-xs flex flex-col gap-4 bg-gradient-to-br from-white to-teal-50/20">
                  <div className="flex items-center gap-2 border-b border-teal-50 pb-3">
                    <CheckCircle className="h-4.5 w-4.5 text-teal-600" />
                    <span className="text-xs font-semibold text-teal-950 uppercase tracking-widest font-mono">Compiler Status</span>
                  </div>

                  <div className="flex flex-col gap-3.5">
                    <div className="grid grid-cols-2 gap-4 text-2xs font-mono">
                      <div>
                        <span className="text-4xs text-zinc-400 uppercase tracking-wider block mb-0.5">Output Weight</span>
                        <span className="font-semibold text-zinc-700">{formatSize(svgaMovie.zipSize)}</span>
                        
                        {/* Saving percentage */}
                        <span className="block text-5xs text-emerald-600 font-bold mt-0.5">
                          {svgaMovie.zipSize < sourceFile.size
                            ? `${((1 - svgaMovie.zipSize / sourceFile.size) * 100).toFixed(0)}% lighter`
                            : `${(((svgaMovie.zipSize - sourceFile.size) / sourceFile.size) * 100).toFixed(0)}% heavier`}
                        </span>
                      </div>
                      
                      <div>
                        <span className="text-4xs text-zinc-400 uppercase tracking-wider block mb-0.5">SVGA Frames</span>
                        <span className="font-semibold text-zinc-700">{svgaMovie.numFrames} frames</span>
                      </div>

                      <div>
                        <span className="text-4xs text-zinc-400 uppercase tracking-wider block mb-0.5 font-sans">Compile Duration</span>
                        <span className="font-semibold text-zinc-700">{(compileTimeSec * 1000).toFixed(0)}ms</span>
                      </div>

                      <div>
                        <span className="text-4xs text-zinc-400 uppercase tracking-wider block mb-0.5 font-sans">Movie Layout</span>
                        <span className="font-semibold text-zinc-700">1 Sprite Layer</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={downloadSVGAFile}
                      id="export_svga_bttn"
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 hover:bg-teal-700 active:bg-teal-800 text-white font-medium text-xs py-3 shadow-md shadow-teal-600/10 transition-all hover:shadow-teal-600/20 select-none transform active:scale-98"
                    >
                      <Download className="h-4 w-4" /> Download Compiled .svga
                    </button>

                    {/* SVGA Output Size (منفصل عن Crop) */}
                    <div className="border-t border-teal-100 pt-3 mt-1 flex flex-col gap-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-semibold text-zinc-600 uppercase tracking-wider">
                          SVGA Size / حجم SVGA
                        </span>
                        <button onClick={() => setSvgaCustomSize(!svgaCustomSize)}
                          className={`text-[9px] px-2 py-0.5 rounded-full font-medium transition-all ${
                            svgaCustomSize
                              ? 'bg-teal-600 text-white'
                              : 'bg-zinc-100 text-zinc-500 hover:bg-zinc-200'
                          }`}
                        >
                          {svgaCustomSize ? 'Custom / مخصص' : 'Auto / تلقائي'}
                        </button>
                      </div>
                      {svgaCustomSize && (
                        <div className="grid grid-cols-2 gap-2 bg-teal-50/30 rounded-xl p-3">
                          <div className="flex flex-col gap-1">
                            <label className="text-[9px] text-zinc-500">Width / العرض</label>
                            <input type="number" min={1} max={10000}
                              value={svgaOutputWidth || sourceFile?.width || 0}
                              onChange={(e) => {
                                const w = Math.max(1, parseInt(e.target.value) || 1);
                                setSvgaOutputWidth(w);
                                if (svgaLockAspect && sourceFile) {
                                  setSvgaOutputHeight(Math.round(w * sourceFile.height / sourceFile.width));
                                }
                              }}
                              className="w-full text-[10px] border border-zinc-200 rounded-lg px-2 py-1.5 bg-white font-mono"
                            />
                          </div>
                          <div className="flex flex-col gap-1">
                            <label className="text-[9px] text-zinc-500">Height / الارتفاع</label>
                            <input type="number" min={1} max={10000}
                              value={svgaOutputHeight || sourceFile?.height || 0}
                              onChange={(e) => {
                                const h = Math.max(1, parseInt(e.target.value) || 1);
                                setSvgaOutputHeight(h);
                                if (svgaLockAspect && sourceFile) {
                                  setSvgaOutputWidth(Math.round(h * sourceFile.width / sourceFile.height));
                                }
                              }}
                              className="w-full text-[10px] border border-zinc-200 rounded-lg px-2 py-1.5 bg-white font-mono"
                            />
                          </div>
                          <div className="col-span-2">
                            <button onClick={() => setSvgaLockAspect(!svgaLockAspect)}
                              className={`text-[9px] px-2 py-1 rounded-lg font-medium transition-all ${
                                svgaLockAspect
                                  ? 'bg-teal-100 text-teal-700'
                                  : 'bg-zinc-100 text-zinc-500'
                              }`}
                            >
                              {svgaLockAspect ? '🔗 Aspect Ratio Locked' : '⛓️‍💥 Ratio Free'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* SVGA Compression Controls */}
                    <div className="border-t border-teal-100 pt-3 mt-1 flex flex-col gap-3">
                      <button
                        onClick={() => setCompressEnabled(!compressEnabled)}
                        className="flex items-center justify-between w-full text-left"
                      >
                        <span className="text-[10px] font-semibold text-zinc-600 uppercase tracking-wider">
                          Compression / ضغط
                        </span>
                        <span className={`text-[9px] px-2 py-0.5 rounded-full font-medium ${
                          compressEnabled ? 'bg-teal-100 text-teal-700' : 'bg-zinc-100 text-zinc-500'
                        }`}>
                          {compressEnabled ? 'ON / مفعل' : 'OFF / معطل'}
                        </span>
                      </button>

                      {compressEnabled && (
                        <div className="flex flex-col gap-3 bg-teal-50/30 rounded-xl p-3">
                          {/* Image Quality */}
                          <div className="flex flex-col gap-1">
                            <div className="flex justify-between text-[10px]">
                              <span className="text-zinc-500">Image Quality / جودة الصورة</span>
                              <span className="font-mono font-semibold text-teal-700">{compressQuality}%</span>
                            </div>
                            <input type="range" min={10} max={100} step={5}
                              value={compressQuality}
                              onChange={(e) => setCompressQuality(parseInt(e.target.value))}
                              className="w-full accent-teal-600 h-1.5 rounded-lg bg-zinc-100 cursor-pointer"
                            />
                            <div className="flex justify-between text-[8px] text-zinc-400">
                              <span>Smaller</span>
                              <span>Original</span>
                            </div>
                          </div>

                          <p className="text-[9px] text-zinc-400 leading-relaxed">
                            الضغط يقلل حجم الملف عبر جودة PNG فقط — لا يغير الأبعاد أو الفريمات.
                          </p>

                          {/* Strip Shapes */}
                          <label className="flex items-center gap-2 text-[10px] text-zinc-500 cursor-pointer">
                            <input type="checkbox" checked={compressStripShapes}
                              onChange={(e) => setCompressStripShapes(e.target.checked)}
                              className="accent-teal-600 rounded"
                            />
                            Strip shapes / إزالة الأشكال
                          </label>

                          {/* Compress Button + Size Comparison */}
                          <div className="flex flex-col gap-2">
                            <button onClick={compressCurrentSVGA} disabled={compiling}
                              className="w-full py-2 rounded-lg bg-amber-500 text-white font-semibold text-[10px] hover:bg-amber-600 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              {compiling ? 'جاري الضغط...' : 'ضغط SVGA الحالي'}
                            </button>
                            {compressPreviousSize !== null && (
                              <div className="flex items-center justify-between text-[10px] font-mono px-2">
                                <span className="text-zinc-400">قبل: {formatSize(compressPreviousSize)}</span>
                                <span className="text-emerald-600 font-bold">→ بعد: {formatSize(svgaMovie.zipSize)}</span>
                                <span className="text-emerald-600 font-bold">
                                  (-{((1 - svgaMovie.zipSize / compressPreviousSize) * 100).toFixed(0)}%)
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

            </div>

            {/* RIGHT: Visual Editor Preview Players */}
            <div className="lg:col-span-8 flex flex-col gap-6">
              
              {/* Native Extracted Loop Player */}
              <div className="w-full">
                {sourceType === 'mp4' && mp4ConverterFile ? (
                  <div className="flex flex-col gap-4">
                    {/* WebGL مشغل فيديو Alpha شفاف - لنظام MP4 */}
                    <VideoAlphaPlayer
                      ref={convMp4PlayerRef}
                      videoFile={mp4ConverterFile}
                      bgImage={mp4BgImage}
                      bgColor={mp4BgColor}
                      vapConfig={null}
                      isPlaying={convMp4Playing}
                      setIsPlaying={setConvMp4Playing}
                      layout={convMp4Layout}
                      setLayout={setConvMp4Layout}
                      swapChannels={convMp4Swap}
                      setSwapChannels={setConvMp4Swap}
                      flipY={convMp4Flip}
                      setFlipY={setConvMp4Flip}
                      progress={convMp4Progress}
                      setProgress={setConvMp4Progress}
                    />
                  </div>
                ) : (
                  <EmulatedPlayer
                    images={frames.slice(sourceStartFrame, sourceEndFrame + 1).map((f) => f.url)}
                    fps={Math.max(1, Math.round(
                      frames.slice(sourceStartFrame, sourceEndFrame + 1).length / 
                      ((frames.slice(sourceStartFrame, sourceEndFrame + 1).reduce((acc, f) => acc + f.delay, 0) || 1000) / 1000)
                    ))}
                    totalDuration={frames.slice(sourceStartFrame, sourceEndFrame + 1).reduce((acc, f) => acc + f.delay, 0)}
                    activeIndex={activeIndex}
                    setActiveIndex={setActiveIndex}
                    title="Source Frames Preview / معاينة الإطارات المصدرية"
                    audioBlob={audioBlob}
                  />
                )}
              </div>

              {/* Toggle raw/blended frames for dual-alpha MP4 */}
              {isDualAlpha && convMp4RawFrames && sourceType === 'mp4' && (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-zinc-500 uppercase tracking-widest font-mono">
                    Frame View / عرض الفريمات
                  </span>
                  <div className="flex rounded-lg overflow-hidden border border-zinc-200">
                    <button
                      onClick={() => setConvMp4ShowBlended(true)}
                      className={`px-3 py-1.5 text-xs font-medium transition-all ${
                        convMp4ShowBlended
                          ? 'bg-teal-600 text-white shadow-sm'
                          : 'bg-white text-zinc-600 hover:bg-zinc-50'
                      }`}
                    >
                      مدمج
                    </button>
                    <button
                      onClick={() => setConvMp4ShowBlended(false)}
                      className={`px-3 py-1.5 text-xs font-medium transition-all ${
                        !convMp4ShowBlended
                          ? 'bg-teal-600 text-white shadow-sm'
                          : 'bg-white text-zinc-600 hover:bg-zinc-50'
                      }`}
                    >
                      خام
                    </button>
                  </div>
                </div>
              )}

              {/* Horizontal Frame Audit View */}
              <FrameAuditList
                frames={convMp4ShowBlended || !convMp4RawFrames ? frames : convMp4RawFrames}
                activeIndex={activeIndex}
                onFrameClick={(idx) => setActiveIndex(idx)}
              />

              {/* Validation Status Toggle & Component */}
              {(svgaMovie || validating) && (
                <div className="flex flex-col gap-3">
                  <button
                    onClick={() => setShowValidationStatus(!showValidationStatus)}
                    className="text-xs font-semibold text-zinc-500 uppercase tracking-widest font-mono hover:text-zinc-700 transition-colors text-left flex items-center gap-2"
                  >
                    <Activity className="h-4 w-4" />
                    {showValidationStatus ? 'Hide' : 'Show'} Validation Report
                  </button>
                  {showValidationStatus && (
                    <ValidationStatus result={validationResult} loading={validating} />
                  )}
                </div>
              )}

              {/* Code spec view */}
              {svgaMovie && (
                <div className="flex flex-col gap-3">
                  <button
                    onClick={() => setShowSpecInspector(!showSpecInspector)}
                    className="text-xs font-semibold text-zinc-500 uppercase tracking-widest font-mono hover:text-zinc-700 transition-colors text-left flex items-center gap-2"
                  >
                    <FileCode className="h-4.5 w-4.5" />
                    {showSpecInspector ? 'Hide' : 'Show'} Spec Inspector
                  </button>
                  {showSpecInspector && (
                    <SpecInspector spec={svgaMovie.movieSpec} />
                  )}
                </div>
              )}

              {/* VAP Converter Section */}
              {frames.length > 0 && sourceType && (
                <VAPConverter
                  sourceType={sourceType}
                  frames={frames.slice(sourceStartFrame, sourceEndFrame + 1)}
                  width={sourceFile.width}
                  height={sourceFile.height}
                  sourceName={sourceFile.name}
                  audioBlob={audioBlob}
                />
              )}

              {/* VAP Converter for SVGA */}
              {svgaMovie && (
                <VAPConverter
                  sourceType="svga"
                  svgaBlob={svgaMovie.zipBlob}
                  width={svgaMovie.width}
                  height={svgaMovie.height}
                  sourceName={sourceFile.name.replace(/\.[^/.]+$/, '') + '.svga'}
                />
              )}

            </div>

          </div>
        )}
          </>
        )}

      </main>
    </div>
  );
}
