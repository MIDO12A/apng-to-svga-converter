/**
 * MP4 Frame Extractor
 * استخراج الإطارات من ملفات MP4
 */

import { ExtractedFrame } from '../types';
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { toBlobURL } from '@ffmpeg/util';

let ffmpegInstance: FFmpeg | null = null;
let ffmpegLoaded = false;

async function loadFFmpeg(): Promise<FFmpeg> {
  if (ffmpegInstance && ffmpegLoaded) return ffmpegInstance;
  if (!ffmpegInstance) {
    ffmpegInstance = new FFmpeg();
    ffmpegInstance.on('log', ({ message }) => console.log('[FFmpeg MP4]', message));
    ffmpegInstance.on('progress', ({ progress }) => console.log('[FFmpeg MP4]', `${Math.round(progress * 100)}%`));
  }
  if (!ffmpegLoaded) {
    console.log('[FFmpeg MP4] Loading...');
    try {
      await ffmpegInstance.load({
        coreURL: await toBlobURL('/ffmpeg/ffmpeg-core.js', 'text/javascript'),
        wasmURL: await toBlobURL('/ffmpeg/ffmpeg-core.wasm', 'application/wasm'),
      });
      ffmpegLoaded = true;
      console.log('[FFmpeg MP4] Loaded successfully!');
    } catch (error) {
      console.error('[FFmpeg MP4] Failed to load:', error);
      ffmpegInstance = null;
      throw new Error(`Failed to load FFmpeg: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return ffmpegInstance;
}

/**
 * Get video information (width, height, fps, duration)
 */
async function getVideoInfo(ffmpeg: FFmpeg, inputFile: string): Promise<{
  width: number;
  height: number;
  fps: number;
  duration: number;
  frameCount: number;
}> {
  try {
    // Use ffprobe to get video information
    const output = await ffmpeg.exec([
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height,r_frame_rate,duration',
      '-of', 'default=noprint_wrappers=1:nokey=1:noprint_wrappers=1',
      inputFile
    ]);

    // Parse the output (this is a simplified approach)
    // For a more robust solution, we'd use ffprobe directly
    
    // Default values - will be overridden by actual detection
    return {
      width: 1080,
      height: 1920,
      fps: 30,
      duration: 0,
      frameCount: 0
    };
  } catch (error) {
    console.error('[FFmpeg MP4] Failed to get video info:', error);
    // Return default values
    return {
      width: 1080,
      height: 1920,
      fps: 30,
      duration: 0,
      frameCount: 0
    };
  }
}

/**
 * Extract frames from MP4 using HTML5 Video API (fallback method)
 */
async function extractFramesUsingHTML5Video(
  buffer: ArrayBuffer,
  maxFrames?: number,
  onProgress?: (progress: number, message: string) => void
): Promise<{
  width: number;
  height: number;
  fps: number;
  frames: ExtractedFrame[];
}> {
  return new Promise((resolve, reject) => {
    try {
      const blob = new Blob([buffer], { type: 'video/mp4' });
      const url = URL.createObjectURL(blob);
      
      const video = document.createElement('video');
      video.src = url;
      video.crossOrigin = 'anonymous';
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';

      // Append to DOM to activate video decoder (needed for drawImage to capture frames)
      const hiddenContainer = document.createElement('div');
      hiddenContainer.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;overflow:hidden';
      document.body.appendChild(hiddenContainer);
      hiddenContainer.appendChild(video);
      
      const frames: ExtractedFrame[] = [];
      let width = 1080;
      let height = 1920;
      
      video.onloadedmetadata = async () => {
        try {
          width = video.videoWidth;
          height = video.videoHeight;
          const duration = video.duration;

          // Spread frames evenly across the full video duration
          // If maxFrames is set, extract that many frames spanning the whole duration
          const frameCount = (maxFrames && maxFrames > 0)
            ? Math.min(maxFrames, Math.max(1, Math.ceil(duration * 30)))
            : Math.max(1, Math.ceil(duration * 10));
          const frameStep = frameCount > 1 ? duration / frameCount : duration;
          
          onProgress?.(10, `Video loaded: ${width}x${height}, ${frameCount} frames`);

          // Activate decoder: seek to start and play/pause to ensure drawImage captures real frames
          video.currentTime = 0;
          try { await video.play(); video.pause(); } catch (_) {}
          
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          
          if (!ctx) {
            throw new Error('Failed to get canvas context');
          }
          
          let currentFrame = 0;
          
          const extractFrame = () => {
            if (currentFrame >= frameCount) {
              // All frames extracted
              onProgress?.(95, 'Finalizing...');
              URL.revokeObjectURL(url);
              try { document.body.removeChild(hiddenContainer); } catch (_) {}
              
              resolve({
                width,
                height,
                fps: Math.round(1 / frameStep),
                frames
              });
              return;
            }
            
            const currentTime = currentFrame * frameStep;
            video.currentTime = currentTime;
            
            onProgress?.(10 + Math.round((currentFrame / frameCount) * 80), `Extracting frame ${currentFrame + 1}/${frameCount}`);
          };
          
          video.onseeked = () => {
            try {
              ctx.drawImage(video, 0, 0, width, height);
              
              canvas.toBlob((blob) => {
                if (!blob) {
                  throw new Error('Failed to create blob from canvas');
                }
                
                const frameUrl = URL.createObjectURL(blob);
                frames.push({
                  index: currentFrame,
                  width,
                  height,
                  left: 0,
                  top: 0,
                  delay: Math.round(frameStep * 1000),
                  disposeOp: 0,
                  blendOp: 0,
                  blob,
                  url: frameUrl
                });
                
                currentFrame++;
                extractFrame();
              }, 'image/png');
            } catch (error) {
              reject(error);
            }
          };
          
          extractFrame();
        } catch (error) {
          try { document.body.removeChild(hiddenContainer); } catch (_) {}
          reject(error);
        }
      };
      
      video.onerror = () => {
        try { document.body.removeChild(hiddenContainer); } catch (_) {}
        reject(new Error('Failed to load video'));
      };
      
    } catch (error) {
      try { document.body.removeChild(hiddenContainer); } catch (_) {}
      reject(error);
    }
  });
}

/**
 * Extract frames from MP4 video
 */
export async function extractFramesFromMP4(
  buffer: ArrayBuffer,
  name: string,
  maxFrames?: number,
  onProgress?: (progress: number, message: string) => void
): Promise<{
  width: number;
  height: number;
  fps: number;
  frames: ExtractedFrame[];
}> {
  try {
    onProgress?.(0, 'Loading FFmpeg...');
    const ffmpeg = await loadFFmpeg();

    onProgress?.(10, 'Writing video file...');
    // Write the MP4 file to FFmpeg filesystem
    // Use Uint8Array directly instead of fetchFile (which doesn't accept ArrayBuffer)
    // Copy the buffer because ffmpeg.writeFile transfers (detaches) the ArrayBuffer via postMessage
    const videoData = new Uint8Array(buffer.slice(0));
    await ffmpeg.writeFile('input.mp4', videoData);

    onProgress?.(20, 'Extracting video information...');
    // Extract frames as PNG images
    // Use fps filter to control frame extraction rate
    const fps = 20; // Default FPS for extraction
    const framePattern = 'frame_%04d.png';

    onProgress?.(30, 'Extracting frames...');
    // Extract frames from the video
    let extractionSucceeded = false;
    
    // Try multiple extraction methods
    const extractionMethods = [
      // Method 1: Standard fps filter with overwrite
      async () => {
        await ffmpeg.exec([
          '-y',
          '-i', 'input.mp4',
          '-vf', `fps=${fps}`,
          framePattern
        ]);
      },
      // Method 2: Without fps filter, extract all frames
      async () => {
        await ffmpeg.exec([
          '-y',
          '-i', 'input.mp4',
          '-q:v', '2',
          framePattern
        ]);
      },
      // Method 3: Force pixel format and scale
      async () => {
        await ffmpeg.exec([
          '-y',
          '-i', 'input.mp4',
          '-pix_fmt', 'rgb24',
          '-vf', `fps=${fps}`,
          framePattern
        ]);
      },
      // Method 4: Use scale filter
      async () => {
        await ffmpeg.exec([
          '-y',
          '-i', 'input.mp4',
          '-vf', `scale=1080:1920,fps=${fps}`,
          framePattern
        ]);
      },
      // Method 5: Extract every frame without fps filter
      async () => {
        await ffmpeg.exec([
          '-y',
          '-i', 'input.mp4',
          framePattern
        ]);
      },
      // Method 6: Use PNG codec explicitly
      async () => {
        await ffmpeg.exec([
          '-y',
          '-i', 'input.mp4',
          '-c:v', 'png',
          framePattern
        ]);
      },
      // Method 7: Use bmp format
      async () => {
        await ffmpeg.exec([
          '-y',
          '-i', 'input.mp4',
          '-f', 'image2',
          '-vf', `fps=${fps}`,
          'frame_%04d.bmp'
        ]);
      },
      // Method 8: Use jpg format
      async () => {
        await ffmpeg.exec([
          '-y',
          '-i', 'input.mp4',
          '-f', 'image2',
          '-q:v', '2',
          'frame_%04d.jpg'
        ]);
      }
    ];

    for (let methodIndex = 0; methodIndex < extractionMethods.length; methodIndex++) {
      try {
        console.log(`[FFmpeg MP4] Trying extraction method ${methodIndex + 1}...`);
        
        // Clear previous frames before trying new method
        try {
          const existingFiles = await ffmpeg.listDir('/');
          for (const file of existingFiles) {
            if ((file.name.startsWith('frame_') && (file.name.endsWith('.png') || file.name.endsWith('.bmp') || file.name.endsWith('.jpg'))) || file.name === 'input.mp4') {
              try {
                await ffmpeg.deleteFile(file.name);
              } catch (e) {}
            }
          }
        } catch (e) {}
        
        // Re-write input file for each method using Uint8Array directly
        // Use a fresh copy each time because writeFile transfers (detaches) the ArrayBuffer
        await ffmpeg.writeFile('input.mp4', new Uint8Array(buffer.slice(0)));
        
        await extractionMethods[methodIndex]();
        
        // Check if frames were actually extracted
        const frameFiles = await ffmpeg.listDir('/');
        const pngFiles = frameFiles
          .filter((f: any) => (f.name.startsWith('frame_') && (f.name.endsWith('.png') || f.name.endsWith('.bmp') || f.name.endsWith('.jpg'))))
          .sort((a: any, b: any) => a.name.localeCompare(b.name));
        
        if (pngFiles.length > 0) {
          console.log(`[FFmpeg MP4] Successfully extracted ${pngFiles.length} frames using method ${methodIndex + 1}`);
          extractionSucceeded = true;
          break;
        }
      } catch (methodError) {
        console.warn(`[FFmpeg MP4] Method ${methodIndex + 1} failed:`, methodError);
        // Continue to next method
      }
    }

    if (!extractionSucceeded) {
      throw new Error('All frame extraction methods failed. The MP4 file may be corrupted or in an unsupported format.');
    }

    onProgress?.(70, 'Loading frames...');
    // Get list of extracted frames
    const frameFiles = await ffmpeg.listDir('/');
    const pngFiles = frameFiles
      .filter((f: any) => (f.name.startsWith('frame_') && (f.name.endsWith('.png') || f.name.endsWith('.bmp') || f.name.endsWith('.jpg'))))
      .sort((a: any, b: any) => a.name.localeCompare(b.name));

    // Limit frames if specified — sample evenly across the WHOLE video
    // instead of taking only the first N frames (which truncates the video).
    let framesToProcess = pngFiles;
    let frameStepCount = 1; // how many extracted frames each kept frame represents
    if (maxFrames && maxFrames > 0 && pngFiles.length > maxFrames) {
      frameStepCount = pngFiles.length / maxFrames;
      framesToProcess = [];
      for (let i = 0; i < maxFrames; i++) {
        framesToProcess.push(pngFiles[Math.min(pngFiles.length - 1, Math.floor(i * frameStepCount))]);
      }
    }

    // Effective timing: each kept frame spans `frameStepCount` extracted frames
    const frameDelay = (frameStepCount * 1000) / fps;
    const effectiveFps = 1000 / frameDelay;

    onProgress?.(75, `Loading ${framesToProcess.length} frames...`);

    // Load frames
    const frames: ExtractedFrame[] = [];
    let width = 1080;
    let height = 1920;

    for (let i = 0; i < framesToProcess.length; i++) {
      const frameFile = framesToProcess[i];
      const frameData = await ffmpeg.readFile(frameFile.name);
      const blob = new Blob([frameData], { type: 'image/png' });
      const url = URL.createObjectURL(blob);

      // Get frame dimensions from first frame
      if (i === 0) {
        const img = new Image();
        img.src = url;
        await new Promise((resolve) => {
          img.onload = () => {
            width = img.width;
            height = img.height;
            resolve(null);
          };
        });
      }

      frames.push({
        index: i,
        width,
        height,
        left: 0,
        top: 0,
        delay: frameDelay,
        disposeOp: 0,
        blendOp: 0,
        blob,
        url
      });

      onProgress?.(75 + Math.round((framesToProcess.length > 0 ? (i / framesToProcess.length) : 0) * 20), `Loaded ${i + 1}/${framesToProcess.length}`);
    }

    onProgress?.(95, 'Cleaning up...');
    // Clean up
    try {
      await ffmpeg.deleteFile('input.mp4');
    } catch (e) {}
    
    for (const frameFile of pngFiles) {
      try {
        await ffmpeg.deleteFile(frameFile.name);
      } catch (e) {}
    }

    onProgress?.(100, 'Done!');

    return {
      width,
      height,
      fps: effectiveFps,
      frames
    };
  } catch (error) {
    console.error('[MP4 Frame Extractor] FFmpeg extraction failed:', error);
    console.log('[MP4 Frame Extractor] Trying HTML5 Video API fallback...');
    
    // Try HTML5 Video API as fallback
    try {
      onProgress?.(0, 'Trying HTML5 Video API...');
      const result = await extractFramesUsingHTML5Video(buffer, maxFrames, onProgress);
      console.log('[MP4 Frame Extractor] Successfully extracted frames using HTML5 Video API');
      return result;
    } catch (html5Error) {
      console.error('[MP4 Frame Extractor] HTML5 Video API also failed:', html5Error);
      throw new Error(
        `Failed to extract frames from MP4 using both FFmpeg and HTML5 Video API. ` +
        `The file may be corrupted or in an unsupported format. ` +
        `Supported formats: H.264, H.265, VP8, VP9. ` +
        `Please try converting the file: ffmpeg -i input.mp4 -c:v libx264 -c:a aac output.mp4`
      );
    }
  }
}

/**
 * Extract audio from MP4 video
 */
export async function extractAudioFromMP4(
  buffer: ArrayBuffer
): Promise<Blob | null> {
  try {
    console.log('[FFmpeg MP4] Extracting audio...');
    const ffmpeg = await loadFFmpeg();

    // Copy the buffer because ffmpeg.writeFile transfers (detaches) the ArrayBuffer via postMessage
    await ffmpeg.writeFile('input.mp4', new Uint8Array(buffer.slice(0)));

    try {
      // Extract audio as MP3
      await ffmpeg.exec([
        '-y',
        '-i', 'input.mp4',
        '-q:a', '9',
        '-map', 'a',
        'audio.mp3'
      ]);

      // Check if audio file was created
      try {
        const audioData = await ffmpeg.readFile('audio.mp3');
        const audioBlob = new Blob([audioData], { type: 'audio/mpeg' });

        // Clean up
        try {
          await ffmpeg.deleteFile('audio.mp3');
        } catch (e) {}

        console.log('[FFmpeg MP4] Audio extracted successfully');
        return audioBlob;
      } catch (readError) {
        console.warn('[FFmpeg MP4] Audio file not found or empty - video may not have audio');
        return null;
      }
    } catch (execError) {
      console.warn('[FFmpeg MP4] Failed to extract audio - video may not have audio track');
      return null;
    } finally {
      // Clean up input file
      try {
        await ffmpeg.deleteFile('input.mp4');
      } catch (e) {}
    }
  } catch (error) {
    console.error('[FFmpeg MP4] Failed to extract audio:', error);
    return null;
  }
}
