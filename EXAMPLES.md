# Practical Examples / أمثلة عملية

## Table of Contents / جدول المحتويات

1. [Basic APNG to SVGA Conversion](#basic-apng-to-svga)
2. [APNG to VAP with Custom Settings](#apng-to-vap-custom)
3. [SVGA to VAP Conversion](#svga-to-vap)
4. [Using VAP Player in React](#vap-player-react)
5. [Batch Conversion](#batch-conversion)
6. [Advanced Frame Selection](#advanced-frames)

---

## 1. Basic APNG to SVGA Conversion
### تحويل أساسي من APNG إلى SVGA

```typescript
import { renderAPNGToFrames, compileSVGA } from './utils/apngRenderer';

async function convertAPNGToSVGA(file: File) {
  // 1. Read the file
  const buffer = await file.arrayBuffer();
  
  // 2. Extract frames
  const { frames, apng } = await renderAPNGToFrames(buffer);
  
  // 3. Compile to SVGA
  const svga = await compileSVGA(
    apng.width,
    apng.height,
    frames,
    20 // FPS
  );
  
  // 4. Download
  const url = URL.createObjectURL(svga.zipBlob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'animation.svga';
  link.click();
  URL.revokeObjectURL(url);
}
```

---

## 2. APNG to VAP with Custom Settings
### تحويل APNG إلى VAP مع إعدادات مخصصة

```typescript
import { convertAPNGToVAP, downloadVAPFiles } from './utils/vapConverter';

async function convertWithCustomSettings(frames: ExtractedFrame[]) {
  // Convert with high quality settings
  const result = await convertAPNGToVAP(frames, {
    width: 512,
    height: 512,
    fps: 30,
    quality: 0.95
  });
  
  console.log('Video size:', result.size);
  console.log('Config:', result.configJson);
  
  // Download both files
  downloadVAPFiles(result, 'my-animation');
}
```

---

## 3. SVGA to VAP Conversion
### تحويل SVGA إلى VAP

```typescript
import { convertSVGAToVAP } from './utils/vapConverter';

async function convertSVGAFile(svgaBlob: Blob) {
  try {
    const vapResult = await convertSVGAToVAP(svgaBlob, {
      width: 300,
      height: 300,
      fps: 24
    });
    
    // Create video URL
    const videoUrl = URL.createObjectURL(vapResult.videoBlob);
    
    // Save config
    const configJson = JSON.stringify(vapResult.configJson, null, 2);
    
    return { videoUrl, configJson };
  } catch (error) {
    console.error('Conversion failed:', error);
    throw error;
  }
}
```

---

## 4. Using VAP Player in React
### استخدام مشغل VAP في React

```tsx
import { useState, useEffect } from 'react';
import VAPPlayer from './components/VAPPlayer';

function AnimationComponent() {
  const [config, setConfig] = useState(null);
  
  useEffect(() => {
    // Load config from API or file
    fetch('/animations/config.json')
      .then(res => res.json())
      .then(data => setConfig(data));
  }, []);
  
  if (!config) return <div>Loading...</div>;
  
  return (
    <div className="animation-container">
      <VAPPlayer
        videoSrc="/animations/effect.mp4"
        configJson={config}
        width={400}
        height={400}
        title="Special Effect"
      />
    </div>
  );
}
```

---

## 5. Batch Conversion
### تحويل دفعي

```typescript
async function batchConvertAPNGToVAP(files: File[]) {
  const results = [];
  
  for (const file of files) {
    try {
      // Read file
      const buffer = await file.arrayBuffer();
      const { frames, apng } = await renderAPNGToFrames(buffer);
      
      // Convert to VAP
      const vapResult = await convertAPNGToVAP(frames, {
        width: apng.width,
        height: apng.height,
        fps: 20
      });
      
      results.push({
        filename: file.name,
        success: true,
        size: vapResult.size,
        videoBlob: vapResult.videoBlob,
        configJson: vapResult.configJson
      });
    } catch (error) {
      results.push({
        filename: file.name,
        success: false,
        error: error.message
      });
    }
  }
  
  return results;
}

// Usage
const files = Array.from(fileInput.files);
const results = await batchConvertAPNGToVAP(files);

results.forEach(result => {
  if (result.success) {
    console.log(`✅ ${result.filename}: ${result.size} bytes`);
  } else {
    console.error(`❌ ${result.filename}: ${result.error}`);
  }
});
```

---

## 6. Advanced Frame Selection
### اختيار متقدم للإطارات

```typescript
interface FrameSelectionOptions {
  startFrame: number;
  endFrame: number;
  skipFrames?: number; // Skip every N frames
  reverseOrder?: boolean;
}

function selectFrames(
  allFrames: ExtractedFrame[],
  options: FrameSelectionOptions
): ExtractedFrame[] {
  const { startFrame, endFrame, skipFrames = 0, reverseOrder = false } = options;
  
  // Get frame range
  let selectedFrames = allFrames.slice(startFrame, endFrame + 1);
  
  // Skip frames if needed
  if (skipFrames > 0) {
    selectedFrames = selectedFrames.filter((_, index) => index % (skipFrames + 1) === 0);
  }
  
  // Reverse if needed
  if (reverseOrder) {
    selectedFrames = selectedFrames.reverse();
  }
  
  return selectedFrames;
}

// Example usage
const frames = await renderAPNGToFrames(buffer);

// Select every other frame from 10 to 50
const selectedFrames = selectFrames(frames.frames, {
  startFrame: 10,
  endFrame: 50,
  skipFrames: 1 // Skip every other frame
});

// Convert selected frames
const svga = await compileSVGA(
  frames.apng.width,
  frames.apng.height,
  selectedFrames,
  15
);
```

---

## 7. Custom VAP Player with Controls
### مشغل VAP مخصص مع عناصر تحكم

```tsx
import { useRef, useState, useEffect } from 'react';

function CustomVAPPlayer({ videoSrc, configJson }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [vap, setVap] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  
  useEffect(() => {
    if (!containerRef.current) return;
    
    const initVAP = async () => {
      const Vap = (await import('video-animation-player')).default;
      
      const vapInstance = new Vap({
        container: containerRef.current,
        src: videoSrc,
        config: configJson,
        width: 400,
        height: 400,
        fps: configJson.info.fps,
        loop: true,
        mute: true
      });
      
      // Listen to frame updates
      vapInstance.on('frame', (frameIndex, timestamp) => {
        setCurrentTime(timestamp);
      });
      
      setVap(vapInstance);
    };
    
    initVAP();
    
    return () => {
      if (vap) vap.destroy();
    };
  }, [videoSrc, configJson]);
  
  const handlePlayPause = () => {
    if (!vap) return;
    
    if (isPlaying) {
      vap.pause();
      setIsPlaying(false);
    } else {
      vap.play();
      setIsPlaying(true);
    }
  };
  
  const handleSeek = (time: number) => {
    if (!vap) return;
    vap.setTime(time);
  };
  
  return (
    <div className="vap-player-container">
      <div ref={containerRef} className="vap-canvas" />
      
      <div className="controls">
        <button onClick={handlePlayPause}>
          {isPlaying ? 'Pause' : 'Play'}
        </button>
        
        <input
          type="range"
          min={0}
          max={configJson.info.frames / configJson.info.fps}
          step={0.1}
          value={currentTime}
          onChange={(e) => handleSeek(parseFloat(e.target.value))}
        />
        
        <span>{currentTime.toFixed(2)}s</span>
      </div>
    </div>
  );
}
```

---

## 8. Optimizing for Different Platforms
### تحسين لمنصات مختلفة

```typescript
interface PlatformConfig {
  maxWidth: number;
  maxHeight: number;
  maxFps: number;
  preferredFormat: 'svga' | 'vap';
}

const platformConfigs: Record<string, PlatformConfig> = {
  web: {
    maxWidth: 1024,
    maxHeight: 1024,
    maxFps: 60,
    preferredFormat: 'vap'
  },
  mobile: {
    maxWidth: 512,
    maxHeight: 512,
    maxFps: 30,
    preferredFormat: 'vap'
  },
  wechat: {
    maxWidth: 750,
    maxHeight: 750,
    maxFps: 24,
    preferredFormat: 'svga'
  }
};

async function optimizeForPlatform(
  frames: ExtractedFrame[],
  platform: keyof typeof platformConfigs
) {
  const config = platformConfigs[platform];
  
  // Resize if needed
  const scaledFrames = await resizeFrames(frames, {
    maxWidth: config.maxWidth,
    maxHeight: config.maxHeight
  });
  
  // Convert to preferred format
  if (config.preferredFormat === 'vap') {
    return await convertAPNGToVAP(scaledFrames, {
      width: config.maxWidth,
      height: config.maxHeight,
      fps: config.maxFps
    });
  } else {
    return await compileSVGA(
      config.maxWidth,
      config.maxHeight,
      scaledFrames,
      config.maxFps
    );
  }
}

// Usage
const optimized = await optimizeForPlatform(frames, 'mobile');
```

---

## 9. Error Handling Best Practices
### أفضل ممارسات معالجة الأخطاء

```typescript
async function safeConversion(file: File) {
  try {
    // Validate file type
    if (!file.name.endsWith('.png') && !file.name.endsWith('.apng')) {
      throw new Error('Invalid file type. Please upload a PNG or APNG file.');
    }
    
    // Validate file size (max 50MB)
    if (file.size > 50 * 1024 * 1024) {
      throw new Error('File too large. Maximum size is 50MB.');
    }
    
    // Read and validate
    const buffer = await file.arrayBuffer();
    
    if (!isPNGFile(buffer)) {
      throw new Error('Not a valid PNG file.');
    }
    
    if (!isAPNGFile(buffer)) {
      throw new Error('Not an animated PNG. Please upload an APNG file.');
    }
    
    // Extract frames
    const result = await renderAPNGToFrames(buffer);
    
    if (result.frames.length === 0) {
      throw new Error('No frames found in the animation.');
    }
    
    if (result.frames.length > 500) {
      console.warn('Large number of frames detected. This may take a while.');
    }
    
    // Convert
    const svga = await compileSVGA(
      result.apng.width,
      result.apng.height,
      result.frames,
      20
    );
    
    return {
      success: true,
      data: svga
    };
    
  } catch (error) {
    console.error('Conversion error:', error);
    
    return {
      success: false,
      error: error.message || 'Unknown error occurred'
    };
  }
}
```

---

## 10. Performance Monitoring
### مراقبة الأداء

```typescript
interface PerformanceMetrics {
  loadTime: number;
  extractionTime: number;
  conversionTime: number;
  totalTime: number;
  frameCount: number;
  fileSize: number;
  outputSize: number;
}

async function convertWithMetrics(file: File): Promise<PerformanceMetrics> {
  const startTime = performance.now();
  const metrics: Partial<PerformanceMetrics> = {};
  
  // Load
  const loadStart = performance.now();
  const buffer = await file.arrayBuffer();
  metrics.loadTime = performance.now() - loadStart;
  metrics.fileSize = file.size;
  
  // Extract
  const extractStart = performance.now();
  const { frames, apng } = await renderAPNGToFrames(buffer);
  metrics.extractionTime = performance.now() - extractStart;
  metrics.frameCount = frames.length;
  
  // Convert
  const convertStart = performance.now();
  const svga = await compileSVGA(apng.width, apng.height, frames, 20);
  metrics.conversionTime = performance.now() - convertStart;
  metrics.outputSize = svga.zipSize;
  
  metrics.totalTime = performance.now() - startTime;
  
  // Log metrics
  console.table(metrics);
  
  return metrics as PerformanceMetrics;
}
```

---

## Tips & Best Practices / نصائح وأفضل الممارسات

### 1. File Size Optimization / تحسين حجم الملف
- Use appropriate FPS (20-30 is usually enough)
- Reduce frame count when possible
- Optimize source images before conversion

### 2. Performance / الأداء
- Process large files in chunks
- Use Web Workers for heavy processing
- Implement progress indicators

### 3. Quality / الجودة
- Test on target devices
- Validate output files
- Keep backup of original files

### 4. Compatibility / التوافق
- Check browser support before using VAP
- Provide fallbacks for older browsers
- Test on different platforms

---

**Happy Converting! / تحويل سعيد!** 🎉
