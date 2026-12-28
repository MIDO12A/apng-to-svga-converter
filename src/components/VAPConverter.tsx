/**
 * VAP Converter Component
 * مكون تحويل إلى VAP
 */

import { useEffect, useMemo, useState } from 'react';
import { Download, Loader, Video, FileJson, Info, Package, AlertCircle, Settings } from 'lucide-react';
import {
  convertAPNGToVAP,
  downloadVAPFiles,
  downloadVAPCFile,
  VAPConversionResult,
} from '../utils/vapConverter';
import { detectVAPVersion, formatVAPInfo } from '../utils/vapHelpers';
import { ExtractedFrame } from '../types';
import VAPPlayer from './VAPPlayer';
import VAPPlayerWithAlpha from './VAPPlayerWithAlpha';

interface VAPConverterProps {
  sourceType: 'apng' | 'svga' | 'mp4' | 'pag';
  frames?: ExtractedFrame[];
  svgaBlob?: Blob;
  width: number;
  height: number;
  sourceName: string;
  audioBlob?: Blob;
}

export default function VAPConverter({
  sourceType,
  frames,
  svgaBlob,
  width,
  height,
  sourceName,
  audioBlob,
}: VAPConverterProps) {
  const [converting, setConverting] = useState(false);
  const [vapResult, setVapResult] = useState<VAPConversionResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Detect effective FPS from frame delays so the output duration matches the source.
  const detectedFps = useMemo(() => {
    if (!frames || frames.length === 0) return null;
    const totalDelay = frames.reduce((sum, f) => sum + (f.delay || 0), 0);
    if (totalDelay <= 0) return null;
    const avgDelay = totalDelay / frames.length;
    const fps = Math.round(1000 / avgDelay);
    return fps > 0 && fps <= 120 ? fps : null;
  }, [frames]);

  const [fps, setFps] = useState(20);
  useEffect(() => {
    if (detectedFps) setFps(detectedFps);
  }, [detectedFps]);
  const [vapVersion, setVapVersion] = useState<'0.5' | '1.0'>('0.5');
  const [alphaScale, setAlphaScale] = useState<0.5 | 1>(0.5);
  const [codec, setCodec] = useState<'h264' | 'h265'>('h264');
  const [qualityMode, setQualityMode] = useState<'crf' | 'bitrate'>('crf');
  const [crf, setCrf] = useState(29);
  const [bitrate, setBitrate] = useState(2000);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [progress, setProgress] = useState<number>(0);
  const [progressMessage, setProgressMessage] = useState('');
  const [useSimpleConverter, setUseSimpleConverter] = useState(false);

  const handleConvert = async () => {
    setConverting(true);
    setError(null);
    setProgress(0);
    setProgressMessage('');

    try {
      if ((sourceType === 'apng' || sourceType === 'mp4' || sourceType === 'pag') && frames) {
        let result: VAPConversionResult;
        
        // استخدام المحول مع FFmpeg لإنتاج MP4 مثل الأداة الرسمية
        setProgressMessage('تحميل FFmpeg... / Loading FFmpeg...');
        result = await convertAPNGToVAP(frames, {
          width,
          height,
          fps,
          version: vapVersion,
          alphaScale,
          codec,
          qualityMode,
          crf,
          bitrate,
          audioBlob: audioBlob,
          onProgress: (prog, msg) => {
            setProgress(prog);
            setProgressMessage(msg);
          }
        });
        
        setUseSimpleConverter(false);
        setVapResult(result);
        const url = URL.createObjectURL(result.videoBlob);
        setVideoUrl(url);
      } else {
        throw new Error('SVGA to VAP conversion not yet supported');
      }
    } catch (err: any) {
      console.error('VAP conversion error:', err);
      setError(err.message || 'Failed to convert to VAP format');
    } finally {
      setConverting(false);
    }
  };

  const handleDownload = () => {
    if (!vapResult) return;

    const baseName = sourceName.replace(/\.[^/.]+$/, '');
    downloadVAPFiles(vapResult, baseName);
  };

  const formatSize = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  return (
    <div className="bg-gradient-to-br from-purple-50 to-blue-50 rounded-2xl border border-purple-200 p-6 shadow-xs flex flex-col gap-5">
      {/* Header */}
      <div className="flex items-center gap-2 border-b border-purple-100 pb-3">
        <Settings className="h-5 w-5 text-purple-600" />
        <span className="text-xs font-semibold text-purple-950 uppercase tracking-widest font-mono">
          VAP Converter / محول VAP (مطابق للأداة الرسمية)
        </span>
      </div>

      {/* Settings */}
      {!vapResult && (
        <div className="flex flex-col gap-4">
          {/* Codec Selection (مطابق للأداة الرسمية) */}
          <div className="bg-white rounded-xl p-4 border border-zinc-200">
            <label className="text-xs text-zinc-700 font-semibold block mb-3">
              Codec / نوع التشفير
            </label>
            <div className="grid grid-cols-2 gap-2 p-1 bg-zinc-100 rounded-xl">
              <button
                type="button"
                onClick={() => setCodec('h264')}
                className={`py-2.5 px-3 rounded-lg text-xs font-medium transition-all ${
                  codec === 'h264'
                    ? 'bg-white text-purple-900 shadow-sm ring-1 ring-purple-200 font-bold'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <div className="flex flex-col items-center gap-1">
                  <span>H.264 (AVC)</span>
                  <span className="text-3xs text-zinc-500">
                    توافق عالي / High Compatibility
                  </span>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setCodec('h265')}
                className={`py-2.5 px-3 rounded-lg text-xs font-medium transition-all ${
                  codec === 'h265'
                    ? 'bg-white text-purple-900 shadow-sm ring-1 ring-purple-200 font-bold'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <div className="flex flex-col items-center gap-1">
                  <span>H.265 (HEVC)</span>
                  <span className="text-3xs text-zinc-500">
                    ضغط أفضل / Better Compression
                  </span>
                </div>
              </button>
            </div>
          </div>

          {/* Quality Mode (مطابق للأداة الرسمية) */}
          <div className="bg-white rounded-xl p-4 border border-zinc-200">
            <label className="text-xs text-zinc-700 font-semibold block mb-3">
              Quality / نوع الجودة
            </label>
            <div className="grid grid-cols-2 gap-2 p-1 bg-zinc-100 rounded-xl mb-3">
              <button
                type="button"
                onClick={() => setQualityMode('crf')}
                className={`py-2.5 px-3 rounded-lg text-xs font-medium transition-all ${
                  qualityMode === 'crf'
                    ? 'bg-white text-purple-900 shadow-sm ring-1 ring-purple-200 font-bold'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                CRF / جودة ثابتة
              </button>
              <button
                type="button"
                onClick={() => setQualityMode('bitrate')}
                className={`py-2.5 px-3 rounded-lg text-xs font-medium transition-all ${
                  qualityMode === 'bitrate'
                    ? 'bg-white text-purple-900 shadow-sm ring-1 ring-purple-200 font-bold'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                Bitrate / معدل بيانات ثابت
              </button>
            </div>

            {qualityMode === 'crf' ? (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-600">
                    CRF Value (0-51)
                  </span>
                  <span className="text-sm font-mono font-bold text-purple-700 bg-purple-50 px-3 py-1 rounded-lg border border-purple-200">
                    {crf}
                  </span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="51"
                  value={crf}
                  onChange={(e) => setCrf(parseInt(e.target.value))}
                  className="w-full accent-purple-600 h-2 rounded-lg bg-purple-100 cursor-pointer"
                />
                <div className="flex justify-between text-[8px] text-zinc-400 font-mono">
                  <span>0 (Lossless)</span>
                  <span>29 (Default)</span>
                  <span>51 (Max Compression)</span>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-600">
                    Bitrate (kbps)
                  </span>
                  <span className="text-sm font-mono font-bold text-purple-700 bg-purple-50 px-3 py-1 rounded-lg border border-purple-200">
                    {bitrate}k
                  </span>
                </div>
                <input
                  type="range"
                  min="500"
                  max="10000"
                  step="500"
                  value={bitrate}
                  onChange={(e) => setBitrate(parseInt(e.target.value))}
                  className="w-full accent-purple-600 h-2 rounded-lg bg-purple-100 cursor-pointer"
                />
                <div className="flex justify-between text-[8px] text-zinc-400 font-mono">
                  <span>500k</span>
                  <span>2000k (Default)</span>
                  <span>10000k</span>
                </div>
              </div>
            )}
          </div>

          {/* Alpha Scale (مطابق للأداة الرسمية) */}
          <div className="bg-white rounded-xl p-4 border border-zinc-200">
            <label className="text-xs text-zinc-700 font-semibold block mb-3">
              Alpha Scale / مقياس قناة الشفافية
            </label>
            <div className="grid grid-cols-2 gap-2 p-1 bg-zinc-100 rounded-xl">
              <button
                type="button"
                onClick={() => setAlphaScale(0.5)}
                className={`py-2.5 px-3 rounded-lg text-xs font-medium transition-all ${
                  alphaScale === 0.5
                    ? 'bg-white text-purple-900 shadow-sm ring-1 ring-purple-200 font-bold'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <div className="flex flex-col items-center gap-1">
                  <span>Scale 0.5×</span>
                  <span className="text-3xs text-zinc-500">
                    حجم أصغر / Smaller Size
                  </span>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setAlphaScale(1)}
                className={`py-2.5 px-3 rounded-lg text-xs font-medium transition-all ${
                  alphaScale === 1
                    ? 'bg-white text-purple-900 shadow-sm ring-1 ring-purple-200 font-bold'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <div className="flex flex-col items-center gap-1">
                  <span>Scale 1×</span>
                  <span className="text-3xs text-zinc-500">
                    دقة كاملة / Full Quality
                  </span>
                </div>
              </button>
            </div>
          </div>

          {/* VAP Version */}
          <div className="bg-white rounded-xl p-4 border border-zinc-200">
            <label className="text-xs text-zinc-700 font-semibold block mb-3">
              VAP Version / إصدار VAP
            </label>
            <div className="grid grid-cols-2 gap-2 p-1 bg-zinc-100 rounded-xl">
              <button
                type="button"
                onClick={() => setVapVersion('0.5')}
                className={`py-2.5 px-3 rounded-lg text-xs font-medium transition-all ${
                  vapVersion === '0.5'
                    ? 'bg-white text-purple-900 shadow-sm ring-1 ring-purple-200 font-bold'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                VAP 0.5
              </button>
              <button
                type="button"
                onClick={() => setVapVersion('1.0')}
                className={`py-2.5 px-3 rounded-lg text-xs font-medium transition-all ${
                  vapVersion === '1.0'
                    ? 'bg-white text-purple-900 shadow-sm ring-1 ring-purple-200 font-bold'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                VAP 1.0
              </button>
            </div>
          </div>

          {/* FPS */}
          <div className="bg-white rounded-xl p-4 border border-zinc-200">
            <label className="text-xs text-zinc-700 font-semibold block mb-2">
              Target FPS / معدل الإطارات المستهدف
            </label>
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={1}
                max={60}
                value={fps}
                onChange={(e) => setFps(parseInt(e.target.value))}
                className="flex-1 accent-purple-600 h-2 rounded-lg bg-purple-100 cursor-pointer"
              />
              <span className="text-sm font-mono font-bold text-purple-700 bg-white px-3 py-1.5 rounded-lg border border-purple-200 min-w-[60px] text-center">
                {fps} FPS
              </span>
            </div>
          </div>

          <button
            onClick={handleConvert}
            disabled={converting}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-purple-600 hover:bg-purple-700 active:bg-purple-800 text-white font-medium text-sm py-3 shadow-md shadow-purple-600/10 transition-all hover:shadow-purple-600/20 disabled:opacity-50 disabled:cursor-not-allowed select-none"
          >
            {converting ? (
              <>
                <Loader className="h-4 w-4 animate-spin" />
                <div className="flex flex-col items-center gap-1">
                  <span>{progressMessage || 'Converting...'}</span>
                  <span className="text-xs opacity-75">{Math.round(progress || 0)}%</span>
                </div>
              </>
            ) : (
              <>
                <Video className="h-4 w-4" />
                Convert to VAP (MP4) / تحويل إلى VAP
              </>
            )}
          </button>
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4">
          <p className="text-sm text-red-600">{error}</p>
        </div>
      )}

      {/* Result */}
      {vapResult && videoUrl && (
        <div className="flex flex-col gap-4">
          {/* Stats */}
          <div className="grid grid-cols-2 gap-3 bg-white/50 rounded-xl p-4">
            <div>
              <span className="text-3xs text-zinc-500 uppercase tracking-wider block mb-1">
                Video Size / حجم الفيديو
              </span>
              <span className="text-sm font-semibold text-zinc-800">
                {formatSize(vapResult.size)}
              </span>
            </div>
            <div>
              <span className="text-3xs text-zinc-500 uppercase tracking-wider block mb-1">
                VAP Version / الإصدار
              </span>
              <span className="text-sm font-semibold text-zinc-800">
                {detectVAPVersion(vapResult.configJson)}
              </span>
            </div>
            <div>
              <span className="text-3xs text-zinc-500 uppercase tracking-wider block mb-1">
                Alpha Scale / مقياس Alpha
              </span>
              <span className="text-sm font-semibold text-zinc-800">
                {alphaScale}×
              </span>
            </div>
            <div>
              <span className="text-3xs text-zinc-500 uppercase tracking-wider block mb-1">
                Codec
              </span>
              <span className="text-sm font-semibold text-zinc-800">
                {codec === 'h264' ? 'H.264' : 'H.265'}
              </span>
            </div>
          </div>

          {/* Download Buttons */}
          <div className="flex flex-col gap-2">
            <button
              onClick={() => {
                if (!vapResult) return;
                const baseName = sourceName.replace(/\.[^/.]+$/, '');
                
                const videoUrl = URL.createObjectURL(vapResult.videoBlob);
                const videoLink = document.createElement('a');
                videoLink.href = videoUrl;
                videoLink.download = `${baseName}.mp4`;
                document.body.appendChild(videoLink);
                videoLink.click();
                document.body.removeChild(videoLink);
                URL.revokeObjectURL(videoUrl);
              }}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-green-600 hover:bg-green-700 text-white font-medium text-sm py-3 shadow-md transition-all"
            >
              <Download className="h-5 w-5" />
              <div className="flex flex-col items-start">
                <span className="font-bold">Download Video (MP4)</span>
                <span className="text-xs opacity-90">تنزيل الفيديو / Download Video</span>
              </div>
            </button>
            
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={handleDownload}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-medium text-xs py-2.5 shadow-md transition-all"
              >
                <Download className="h-4 w-4" />
                MP4+JSON
              </button>
              <button
                onClick={() => {
                  const blob = new Blob(
                    [JSON.stringify(vapResult.configJson, null, 2)],
                    { type: 'application/json' }
                  );
                  const url = URL.createObjectURL(blob);
                  const link = document.createElement('a');
                  link.href = url;
                  link.download = 'vap_config.json';
                  link.click();
                  URL.revokeObjectURL(url);
                }}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-medium text-xs py-2.5 shadow-md transition-all"
              >
                <FileJson className="h-4 w-4" />
                JSON
              </button>
            </div>
          </div>
          
          {/* VAP Player Preview */}
          <VAPPlayerWithAlpha
            videoSrc={videoUrl}
            configJson={vapResult.configJson}
            width={width}
            height={height}
            title="VAP Preview with Alpha / معاينة VAP مع الشفافية"
            showAlphaDebug={false}
          />
        </div>
      )}

      {/* Info */}
      <div className="bg-blue-50/50 border border-blue-200 rounded-xl p-4">
        <p className="text-2xs text-blue-800 leading-relaxed">
          <strong>ℹ️ About VAP:</strong> VAP (Video Animation Player) is a high-performance
          animation format developed by Tencent. It uses hardware-accelerated video
          decoding with alpha channel support for transparent animations.
          <br />
          <br />
          <strong>📦 Output Format:</strong> This tool generates WebM video with VAP configuration.
          WebM works great for web playback and testing. For production use on mobile apps,
          you may need to convert to MP4 using external tools.
          <br />
          <br />
          <strong>حول VAP:</strong> VAP هو تنسيق رسوم متحركة عالي الأداء طورته Tencent.
          يستخدم فك تشفير الفيديو المعجل بالأجهزة مع دعم قناة ألفا للرسوم المتحركة الشفافة.
          <br />
          <br />
          <strong>📦 تنسيق الإخراج:</strong> تنتج هذه الأداة فيديو WebM مع تكوين VAP.
          WebM يعمل بشكل رائع للتشغيل على الويب والاختبار. للاستخدام في تطبيقات الجوال،
          قد تحتاج إلى تحويله إلى MP4 باستخدام أدوات خارجية.
        </p>
      </div>
    </div>
  );
}
