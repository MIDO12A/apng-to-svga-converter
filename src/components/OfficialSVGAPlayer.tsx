import React, { useEffect, useRef, useState } from 'react';
import { Player } from 'svgaplayerweb';
import { Play, Pause, RefreshCw, AlertTriangle, Check, ShieldCheck } from 'lucide-react';
import JSZip from 'jszip';
import { initProtobuf } from '../utils/svgaService';

interface OfficialSVGAPlayerProps {
  zipBlob: Blob;
  width: number;
  height: number;
}

export default function OfficialSVGAPlayer({ zipBlob, width, height }: OfficialSVGAPlayerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const playerRef = useRef<Player | null>(null);
  const destroyedRef = useRef(false);
  const [player, setPlayer] = useState<Player | null>(null);
  const [isPlaying, setIsPlaying] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [isSuccessfullyParsed, setIsSuccessfullyParsed] = useState(false);

  useEffect(() => {
    if (!canvasRef.current || !zipBlob) return;

    destroyedRef.current = false;
    setLoading(true);
    setLoadError(null);
    setIsSuccessfullyParsed(false);

    let activePlayer: Player | null = null;
    try {
      activePlayer = new Player(canvasRef.current);
      activePlayer.loops = 0;
      activePlayer.clearsAfterStop = false;
      playerRef.current = activePlayer;
      setPlayer(activePlayer);

      zipBlob.arrayBuffer()
        .then(async (buffer) => {
          if (destroyedRef.current) return;

          try {
            const uint8 = new Uint8Array(buffer);
            const isZip = uint8.length >= 2 && uint8[0] === 0x50 && uint8[1] === 0x4B;

            let decoded: any;
            const imagesBase64: Record<string, string> = {};

            if (isZip) {
              const zip = await JSZip.loadAsync(buffer);

              const movieFile = zip.file('movie.binary') || zip.file('movie.spec');
              if (!movieFile) throw new Error('SVGA zip missing movie.binary and movie.spec');

              const isProtobuf = movieFile.name === 'movie.binary';

              if (isProtobuf) {
                const movieBytes = await movieFile.async('uint8array');
                const entity = await initProtobuf();
                decoded = entity.decode(movieBytes);

                for (const key of Object.keys(decoded.images || {})) {
                  const imgFile = zip.file(key + '.png') || zip.file(key);
                  if (imgFile) {
                    imagesBase64[key] = await imgFile.async('base64');
                  } else {
                    const val = decoded.images[key];
                    if (val && val.length > 0) {
                      let binary = '';
                      const chunkSize = 0x8000;
                      for (let i = 0; i < val.length; i += chunkSize) {
                        binary += String.fromCharCode.apply(null, val.subarray(i, i + chunkSize));
                      }
                      imagesBase64[key] = btoa(binary);
                    }
                  }
                }
              } else {
                const specStr = await movieFile.async('string');
                const specObj = JSON.parse(specStr);
                decoded = specObj;

                for (const key of Object.keys(specObj.images || {})) {
                  const ref = specObj.images[key];
                  const imgFile = zip.file(ref + '.png');
                  if (imgFile) {
                    imagesBase64[key] = await imgFile.async('base64');
                  }
                }
              }
            } else {
              const pako = await import('pako');
              const inflated = pako.inflate(uint8);
              const entity = await initProtobuf();
              decoded = entity.decode(inflated);

              for (const key of Object.keys(decoded.images || {})) {
                const imgBytes = new Uint8Array(decoded.images[key]);
                let binary = '';
                const chunkSize = 0x8000;
                for (let i = 0; i < imgBytes.length; i += chunkSize) {
                  binary += String.fromCharCode.apply(null, imgBytes.subarray(i, i + chunkSize));
                }
                imagesBase64[key] = btoa(binary);
              }
            }

            if (destroyedRef.current) return;

            let vw: number = width || 0, vh: number = height || 0, vfps = 20, vframes = 0;

            if (decoded.params) {
              vw = decoded.params.viewBoxWidth || width || 0;
              vh = decoded.params.viewBoxHeight || height || 0;
              vfps = decoded.params.fps || 20;
              vframes = decoded.params.frames || 0;
            } else if (decoded.movie) {
              if (decoded.movie.viewBox) {
                vw = parseFloat(decoded.movie.viewBox.width) || width || 0;
                vh = parseFloat(decoded.movie.viewBox.height) || height || 0;
              }
              vfps = parseInt(decoded.movie.fps) || 20;
              vframes = parseInt(decoded.movie.frames) || 0;
            }

            const videoItem = {
              version: decoded.version || decoded.ver || '2.0',
              videoSize: { width: vw, height: vh },
              FPS: vfps,
              frames: vframes,
              images: imagesBase64,
              sprites: decoded.sprites || [],
              audios: decoded.audios || [],
            };

            setLoading(false);
            setIsSuccessfullyParsed(true);
            if (activePlayer) {
              try {
                activePlayer.setVideoItem(videoItem as any);
                activePlayer.startAnimation();
                setIsPlaying(true);
              } catch (playErr: any) {
                console.error("Playback exception:", playErr);
                setLoadError(`Playback error: ${playErr.message || playErr}`);
              }
            }
          } catch (parseErr: any) {
            if (destroyedRef.current) return;
            setLoading(false);
            setLoadError(parseErr.message || 'Failed to parse SVGA data');
          }
        })
        .catch((err) => {
          if (destroyedRef.current) return;
          setLoading(false);
          setLoadError(err.message || "Failed to read zip binary contents");
        });
    } catch (err: any) {
      setLoading(false);
      setLoadError(err.message || "Failed to boot standard SVGA Canvas instance");
    }

    return () => {
      destroyedRef.current = true;
      if (activePlayer) {
        try {
          activePlayer.stopAnimation();
        } catch (_) {}
      }
      playerRef.current = null;
    };
  }, [zipBlob]);

  const togglePlay = () => {
    if (!player || !isSuccessfullyParsed) return;
    try {
      if (isPlaying) {
        player.pauseAnimation();
      } else {
        player.startAnimation();
      }
      setIsPlaying(!isPlaying);
    } catch (_) {}
  };

  const restart = () => {
    if (!player || !isSuccessfullyParsed) return;
    try {
      player.stopAnimation();
      player.startAnimation();
      setIsPlaying(true);
    } catch (_) {}
  };

  return (
    <div className="relative w-full h-full flex flex-col items-center justify-center p-3" id="official_svga_player_workspace">
      {/* Loading Overlay */}
      {loading && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-zinc-50/90 z-20 rounded-xl">
          <RefreshCw className="h-6 w-6 text-teal-600 animate-spin mb-2" />
          <span className="text-3xs font-mono uppercase tracking-wider text-zinc-500">Unpacking SVGA Zip in Official Sandbox...</span>
        </div>
      )}

      {/* Error View */}
      {loadError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-zinc-50 z-20 p-5 text-center rounded-xl border border-zinc-200">
          <AlertTriangle className="h-8 w-8 text-amber-500 mb-2" />
          <span className="text-xs font-semibold text-zinc-900 font-sans">Official Parser Failed</span>
          <p className="text-[10px] font-mono text-zinc-500 mt-2 max-w-[200px] bg-red-50/50 p-2 rounded-lg border border-red-100 select-text overflow-auto max-h-[100px]">
            {loadError}
          </p>
          <span className="text-[9px] text-zinc-400 mt-3 font-sans">
            Please make sure image keys match ZIP entry paths.
          </span>
        </div>
      )}

      {/* Header validation badge */}
      {isSuccessfullyParsed && !loadError && (
        <div className="absolute top-3 left-3 z-20 flex gap-2">
          <span className="inline-flex items-center gap-1 bg-teal-50 text-teal-800 text-[9px] font-medium px-2 py-0.5 rounded-full border border-teal-200 shadow-3xs">
            <ShieldCheck className="h-3 w-3 text-teal-600 animate-pulse" /> Official Web Engine Verified
          </span>
        </div>
      )}

      {/* Canvas viewport wrapper */}
      <div className="relative w-full h-full flex items-center justify-center overflow-hidden">
        <canvas
          ref={canvasRef}
          className="max-h-[85%] max-w-[85%] object-contain"
          style={{ width: `${width}px`, height: `${height}px` }}
        />
      </div>

      {/* Floating play & reset tools bar */}
      {isSuccessfullyParsed && !loadError && (
        <div className="absolute bottom-3 left-1/2 transform -translate-x-1/2 flex items-center gap-2 bg-zinc-900/90 backdrop-blur-md px-3 py-1.5 rounded-xl border border-zinc-800 z-10 shadow-md">
          <button
            type="button"
            onClick={togglePlay}
            className="text-white hover:text-teal-400 p-1 transition-colors outline-none cursor-pointer"
            title={isPlaying ? 'Pause Animation' : 'Start Animation'}
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          </button>
          
          <div className="h-3 w-px bg-zinc-800" />

          <button
            type="button"
            onClick={restart}
            className="text-white hover:text-teal-400 p-1 transition-colors outline-none cursor-pointer"
            title="Restart Animation"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
