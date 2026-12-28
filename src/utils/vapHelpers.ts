/**
 * VAP Helper Functions
 * دوال مساعدة لـ VAP
 */

/**
 * تحديد إصدار VAP من ملف التكوين
 * Detect VAP version from config JSON
 */
export function detectVAPVersion(configJson: any): '0.5' | '1.0' | 'unknown' {
  if (configJson.info?.v === 2 || configJson.info?.aFrame) {
    return '0.5'; // VAP 0.5 الجديد
  }
  if (configJson.version === '1.0' || configJson.info?.alphaFrame) {
    return '1.0';
  }
  if (configJson.ver === '0.5') {
    return '0.5'; // VAP 0.5 القديم
  }
  return 'unknown';
}

/**
 * الحصول على معلومات الفيديو من التكوين
 * Get video info from config JSON (supports both versions)
 */
export function getVAPVideoInfo(configJson: any) {
  const version = detectVAPVersion(configJson);
  
  if (version === '0.5') {
    return {
      width: configJson.w,
      height: configJson.h,
      videoWidth: configJson.videoW,
      videoHeight: configJson.videoH,
      fps: configJson.fps,
      frames: configJson.frames,
      version: '0.5' as const,
    };
  }
  
  if (version === '1.0') {
    return {
      width: configJson.info.w,
      height: configJson.info.h,
      videoWidth: configJson.info.videoW,
      videoHeight: configJson.info.videoH,
      fps: configJson.info.fps,
      frames: configJson.info.frames,
      rgbFrame: configJson.info.rgbFrame,
      alphaFrame: configJson.info.alphaFrame,
      version: '1.0' as const,
    };
  }
  
  return null;
}

/**
 * التحقق من وجود قناة Alpha
 * Check if config has alpha channel
 */
export function hasAlphaChannel(configJson: any): boolean {
  const version = detectVAPVersion(configJson);
  
  if (version === '0.5') {
    // في 0.5 الجديد، نتحقق من وجود aFrame أو إذا كان عرض/ارتفاع الفيديو أكبر
    return !!(configJson.info?.aFrame || 
              configJson.info?.videoW > configJson.info?.w ||
              configJson.info?.videoH > configJson.info?.h);
  }
  
  if (version === '1.0') {
    // في 1.0، نتحقق من وجود معلومات alphaFrame
    return !!configJson.info?.alphaFrame;
  }
  
  return false;
}

/**
 * تحويل من VAP 0.5 إلى VAP 1.0
 * Convert VAP 0.5 config to VAP 1.0
 */
export function convertVAP05To10(config05: any): any {
  const hasAlpha = config05.videoW > config05.w;
  
  const config10: any = {
    version: '1.0',
    info: {
      w: config05.w,
      h: config05.h,
      videoW: config05.videoW,
      videoH: config05.videoH,
      fps: config05.fps,
      frames: config05.frames,
    },
    resources: [],
  };
  
  // إضافة معلومات Alpha إذا كانت موجودة (تخطيط أفقي)
  if (hasAlpha) {
    const halfWidth = config05.videoW / 2;
    config10.info.rgbFrame = {
      x: 0,
      y: 0,
      w: halfWidth,
      h: config05.h,
    };
    config10.info.alphaFrame = {
      x: halfWidth, // Alpha على اليمين
      y: 0,
      w: halfWidth,
      h: config05.h,
    };
  }
  
  return config10;
}

/**
 * تحويل من VAP 1.0 إلى VAP 0.5
 * Convert VAP 1.0 config to VAP 0.5
 */
export function convertVAP10To05(config10: any): any {
  return {
    ver: '0.5',
    w: config10.info.w,
    h: config10.info.h,
    videoW: config10.info.videoW,
    videoH: config10.info.videoH,
    fps: config10.info.fps,
    frames: config10.info.frames,
  };
}

/**
 * التحقق من صحة ملف تكوين VAP
 * Validate VAP config JSON
 */
export function validateVAPConfig(configJson: any): {
  valid: boolean;
  errors: string[];
  version?: '0.5' | '1.0';
} {
  const errors: string[] = [];
  const version = detectVAPVersion(configJson);
  
  if (version === 'unknown') {
    errors.push('Unknown VAP version. Must be 0.5 or 1.0');
    return { valid: false, errors };
  }
  
  if (version === '0.5') {
    // التحقق من الحقول المطلوبة في 0.5
    const required = ['ver', 'w', 'h', 'videoW', 'videoH', 'fps', 'frames'];
    for (const field of required) {
      if (!(field in configJson)) {
        errors.push(`Missing required field: ${field}`);
      }
    }
    
    // التحقق من القيم
    if (configJson.w <= 0 || configJson.h <= 0) {
      errors.push('Width and height must be positive');
    }
    if (configJson.fps <= 0) {
      errors.push('FPS must be positive');
    }
    if (configJson.frames <= 0) {
      errors.push('Frames must be positive');
    }
  }
  
  if (version === '1.0') {
    // التحقق من الحقول المطلوبة في 1.0
    if (!configJson.info) {
      errors.push('Missing required field: info');
      return { valid: false, errors, version };
    }
    
    const required = ['w', 'h', 'videoW', 'videoH', 'fps', 'frames'];
    for (const field of required) {
      if (!(field in configJson.info)) {
        errors.push(`Missing required field in info: ${field}`);
      }
    }
    
    // التحقق من القيم
    if (configJson.info.w <= 0 || configJson.info.h <= 0) {
      errors.push('Width and height must be positive');
    }
    if (configJson.info.fps <= 0) {
      errors.push('FPS must be positive');
    }
    if (configJson.info.frames <= 0) {
      errors.push('Frames must be positive');
    }
  }
  
  return {
    valid: errors.length === 0,
    errors,
    version,
  };
}

/**
 * تنسيق معلومات VAP للعرض
 * Format VAP info for display
 */
export function formatVAPInfo(configJson: any): string {
  const info = getVAPVideoInfo(configJson);
  if (!info) return 'Invalid VAP config';
  
  const hasAlpha = hasAlphaChannel(configJson);
  
  return `
VAP ${info.version}
Resolution: ${info.width}×${info.height}
Video Size: ${info.videoWidth}×${info.videoHeight}
FPS: ${info.fps}
Frames: ${info.frames}
Alpha: ${hasAlpha ? 'Yes' : 'No'}
  `.trim();
}
