import { PAGInit } from 'libpag';
import { ExtractedFrame } from '../types';

// Maximum frames we will extract. Longer animations are sampled evenly
// across the full duration so memory usage stays bounded and the browser
// never runs out of RAM (the main cause of tab crashes).
const MAX_PAG_FRAMES = 600;
// Maximum acceptable animation duration in seconds. Anything beyond this
// is almost certainly a corrupt/malicious file.
const MAX_PAG_DURATION_SEC = 300;
// Maximum canvas dimension. WebGL contexts fail beyond ~8192px and huge
// surfaces exhaust GPU/CPU memory.
const MAX_PAG_DIMENSION = 4096;
// Total pixel budget across ALL extracted frames. Prevents short-but-huge
// animations (e.g. 4K x 600 frames) from exhausting memory.
const MAX_TOTAL_PIXELS = 400_000_000;

export async function extractFramesFromPAG(
  buffer: ArrayBuffer,
  name: string
): Promise<{
  width: number;
  height: number;
  fps: number;
  frames: ExtractedFrame[];
  audioBlob?: Blob;
}> {
  // Reject absurdly large inputs before touching WASM - a malformed .pag
  // can otherwise crash the whole tab inside libpag's WASM heap.
  if (buffer.byteLength > 300 * 1024 * 1024) {
    throw new Error('PAG file is too large to process safely (>300MB).');
  }

  // Initialize PAG
  const PAG = await PAGInit({
    locateFile: (file: string) => {
      return `/${file}`;
    }
  });

  // Load PAGFile
  const pagFile = await PAG.PAGFile.load(buffer);
  const width = pagFile.width();
  const height = pagFile.height();
  const durationUs = pagFile.duration(); // duration in microseconds
  const durationSec = durationUs / 1000000;

  // Validate metadata - corrupt files often report NaN/0/huge values.
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('Invalid PAG file: bad dimensions.');
  }
  if (width > MAX_PAG_DIMENSION || height > MAX_PAG_DIMENSION) {
    throw new Error(
      `PAG file is too large (${width}x${height}). Maximum supported size is ${MAX_PAG_DIMENSION}px per side.`
    );
  }
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    throw new Error('Invalid PAG file: bad duration.');
  }
  if (durationSec > MAX_PAG_DURATION_SEC) {
    throw new Error(
      `PAG animation is too long (${durationSec.toFixed(1)}s). Maximum supported duration is ${MAX_PAG_DURATION_SEC}s.`
    );
  }

  // Decide how many frames to extract. Instead of a fixed 30fps (which
  // explodes for long animations), sample evenly across the real duration,
  // capped at MAX_PAG_FRAMES.
  const targetFps = 30;
  const naturalFrameCount = Math.max(1, Math.round(durationSec * targetFps));
  const pixelBudgetFrames = Math.max(1, Math.floor(MAX_TOTAL_PIXELS / (width * height)));
  const frameCount = Math.min(naturalFrameCount, MAX_PAG_FRAMES, pixelBudgetFrames);
  const sampled = frameCount < naturalFrameCount;
  // Delay per captured frame so total playback time matches the source.
  const frameDurationMs = (durationSec * 1000) / frameCount;
  const fps = 1000 / frameDurationMs;

  console.log('PAG file loaded:', {
    width,
    height,
    durationUs,
    durationSec,
    targetFps,
    naturalFrameCount,
    frameCount,
    sampled,
    frameDurationMs
  });

  // Create a canvas and append it to DOM temporarily
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.style.position = 'absolute';
  canvas.style.left = '-9999px';
  canvas.style.top = '-9999px';
  document.body.appendChild(canvas);

  // Create PAGView - don't set firstFrame to true initially!
  const pagView = await PAG.PAGView.init(pagFile, canvas, {
    useScale: false,
    firstFrame: false
  });

  try {
    const frames: ExtractedFrame[] = [];

    console.log('Starting PAG frame capture (direct seek + flush)...');

    for (let i = 0; i < frameCount; i++) {
      // Map frame index to progress across the whole animation. When we
      // subsample a long file, the last frame lands exactly on the end.
      const progress = frameCount === 1 ? 0 : (i / (frameCount - 1));

      // Seek to this point in time and render it synchronously.
      // setProgress + flush avoids the slow/fragile play-pause dance.
      pagView.setProgress(progress);
      await pagView.flush();

      // Capture the rendered canvas as an ImageBitmap
      const snapshot = await pagView.makeSnapshot();

      // Convert to blob via a temp canvas
      const tempCanvas = document.createElement('canvas');
      tempCanvas.width = snapshot.width;
      tempCanvas.height = snapshot.height;
      const tempCtx = tempCanvas.getContext('2d')!;
      tempCtx.drawImage(snapshot, 0, 0);
      snapshot.close?.();

      // Encode via toBlob directly - avoids the huge base64 string that
      // toDataURL creates (which can be tens of MB per frame at high res).
      const blob = await new Promise<Blob>((resolve, reject) => {
        tempCanvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('PNG encode failed'))),
          'image/png'
        );
      });
      const url = URL.createObjectURL(blob);

      if ((i + 1) % 30 === 0 || i === frameCount - 1) {
        console.log(`Frame ${i + 1}/${frameCount} captured, size: ${blob.size}`);
      }

      frames.push({
        index: i,
        width: tempCanvas.width,
        height: tempCanvas.height,
        left: 0,
        top: 0,
        delay: frameDurationMs,
        disposeOp: 0,
        blendOp: 0,
        blob,
        url
      });

      // Yield to the event loop so the UI stays responsive and the browser
      // gets a chance to GC between frames.
      if (i % 10 === 9) {
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }

    console.log('All frames captured, total:', frames.length);

    // Extract audio bytes from PAG file if available
    let audioBlob: Blob | undefined;
    const audioBytes = pagFile.audioBytes();
    if (audioBytes && audioBytes.byteLength > 0) {
      console.log('PAG audio found, size:', audioBytes.byteLength);
      audioBlob = new Blob([audioBytes], { type: 'audio/mp4' });
    } else {
      console.log('PAG has no audio');
    }

    return {
      width,
      height,
      fps,
      frames,
      audioBlob
    };
  } finally {
    // PAG internal destroy chain has a bug: clearVisibilityListener is called on
    // already-destroyed VideoReaders. We suppress the spammy console.error.
    try {
      const origError = console.error;
      console.error = (...args: any[]) => {
        const msg = args.join(' ');
        if (msg.includes('VideoReader that is destroyed') || msg.includes('clearVisibilityListener')) return;
        origError.apply(console, args);
      };
      pagView.destroy();
      console.error = origError;
    } catch (e) {
      // PAG internal cleanup errors (VideoReader, WebGL) are harmless
    }
    // Force-release the WebGL context so it doesn't linger until GC
    try {
      const gl = (canvas.getContext('webgl') || canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null;
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch { /* ignore */ }
    // Small delay for WebGL flush to complete before removing canvas
    await new Promise(resolve => setTimeout(resolve, 100));
    if (document.body.contains(canvas)) {
      document.body.removeChild(canvas);
    }
  }
}
