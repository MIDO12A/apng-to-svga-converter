# VAP Format Selection Troubleshooting
# استكشاف أخطاء اختيار صيغة VAP

## المشكلة / Problem
عند اختيار صيغة VAP من السيلار (Slider) أو تغيير الخيارات (Codec, Quality, Alpha Scale, Version)، قد لا يعمل التحويل بشكل صحيح.

When selecting VAP format options from the slider or changing settings (Codec, Quality, Alpha Scale, Version), the conversion may not work properly.

---

## الأسباب المحتملة / Possible Causes

### 1. FFmpeg.wasm لم يتم تحميله بشكل صحيح
**Problem**: FFmpeg.wasm may fail to load from CDN
- Network issues
- CORS restrictions
- Browser compatibility issues

**Solution**: Check browser console for FFmpeg loading errors

### 2. معاملات الترميز غير صحيحة
**Problem**: Codec parameters not being passed correctly
- H.265 (libx265) may not be available in FFmpeg.wasm
- CRF values outside valid range

**Solution**: 
- Use H.264 (libx264) which is more widely supported
- CRF range: 0-51 (default: 29)
- Bitrate range: 500k-10000k (default: 2000k)

### 3. مشاكل في الذاكرة
**Problem**: Large files or many frames may cause memory issues
- FFmpeg.wasm runs in browser memory
- Limited to available RAM

**Solution**:
- Reduce number of frames
- Use lower resolution
- Close other browser tabs

---

## الحل / Solution

### الخطوة 1: تحقق من وحدة التحكم (Console)
1. افتح Developer Tools (F12)
2. انظر إلى Console tab
3. ابحث عن رسائل FFmpeg:
   - `[FFmpeg] Loading...` - يبدأ التحميل
   - `[FFmpeg] Loaded successfully!` - تم التحميل بنجاح
   - `[FFmpeg] Failed to load:` - فشل التحميل

### الخطوة 2: استخدم الإعدادات الافتراضية أولاً
```
- Codec: H.264 (AVC) ✅
- Quality: CRF
- CRF Value: 29 (default)
- Alpha Scale: 0.5×
- VAP Version: 0.5
- FPS: 20
```

### الخطوة 3: جرب التحويل
1. اختر ملف APNG
2. انقر "Convert to VAP (MP4)"
3. انتظر حتى ينتهي

### الخطوة 4: إذا فشل، جرب:
1. **تحديث الصفحة** (Ctrl+F5)
2. **استخدم متصفح آخر** (Chrome, Firefox, Edge)
3. **تقليل عدد الإطارات** (استخدم Frame Range)
4. **تقليل الدقة** (استخدم أصغر صورة)

---

## معاملات التحويل / Conversion Parameters

### Codec (نوع التشفير)
```
H.264 (AVC)
- ✅ توافق عالي جداً
- ✅ يعمل على جميع الأجهزة
- ✅ موصى به للإنتاج

H.265 (HEVC)
- ⚠️ قد لا يكون متاحاً في FFmpeg.wasm
- ⚠️ توافق أقل
- ⚠️ ضغط أفضل لكن أبطأ
```

### Quality Mode (نمط الجودة)
```
CRF (Constant Rate Factor)
- 0 = بدون فقدان (Lossless)
- 29 = افتراضي (Default)
- 51 = ضغط أقصى (Max Compression)
- ✅ موصى به

Bitrate (معدل البيانات)
- 500k = جودة منخفضة
- 2000k = افتراضي (Default)
- 10000k = جودة عالية جداً
```

### Alpha Scale (مقياس الشفافية)
```
0.5× (نصف الحجم)
- ✅ حجم ملف أصغر
- ✅ أسرع
- ⚠️ جودة alpha أقل

1× (حجم كامل)
- ✅ جودة alpha أفضل
- ⚠️ حجم ملف أكبر
- ⚠️ أبطأ
```

### VAP Version (إصدار VAP)
```
VAP 0.5
- ✅ توافق أفضل مع الأدوات القديمة
- ✅ موصى به

VAP 1.0
- ✅ معايير أحدث
- ⚠️ قد لا تدعمه بعض الأدوات
```

---

## رسائل الخطأ الشائعة / Common Error Messages

### "Failed to load FFmpeg"
```
السبب: FFmpeg.wasm لم يتم تحميله من CDN
الحل: 
1. تحقق من الاتصال بالإنترنت
2. جرب متصفح آخر
3. امسح ذاكرة التخزين المؤقت (Ctrl+Shift+Delete)
```

### "FFmpeg encoding failed"
```
السبب: معاملات FFmpeg غير صحيحة
الحل:
1. استخدم H.264 بدلاً من H.265
2. تقليل عدد الإطارات
3. تقليل الدقة
```

### "No frames were drawn"
```
السبب: فشل تحميل الإطارات
الحل:
1. تأكد من أن الملف APNG صحيح
2. جرب ملف آخر
3. تحقق من وحدة التحكم للأخطاء
```

---

## الخطوات التفصيلية للتحويل / Detailed Conversion Steps

### الطريقة الموصى بها:
```
1. حمّل ملف APNG
2. اختر الإطارات المطلوبة (Frame Range)
3. اترك الإعدادات الافتراضية:
   - Codec: H.264
   - Quality: CRF (29)
   - Alpha Scale: 0.5×
   - VAP Version: 0.5
   - FPS: 20
4. انقر "Convert to VAP (MP4)"
5. انتظر حتى ينتهي
6. نزّل الملفات (MP4 + JSON)
```

### للحصول على جودة أفضل:
```
1. استخدم Alpha Scale: 1× (حجم كامل)
2. استخدم CRF: 23 (جودة أفضل)
3. استخدم FPS: 30 (أسلس)
4. قد يستغرق وقتاً أطول
```

### للحصول على حجم أصغر:
```
1. استخدم Alpha Scale: 0.5× (نصف الحجم)
2. استخدم CRF: 35 (ضغط أكثر)
3. استخدم FPS: 15 (أقل إطارات)
4. سيكون أسرع لكن جودة أقل
```

---

## معلومات تقنية / Technical Information

### FFmpeg.wasm Configuration
```
- Version: 0.12.6
- CDN: unpkg.com
- Files:
  - ffmpeg-core.js (loader)
  - ffmpeg-core.wasm (binary)
  - ffmpeg-core.worker.js (worker)
```

### Supported Codecs in FFmpeg.wasm
```
✅ libx264 (H.264) - موصى به
⚠️ libx265 (H.265) - قد لا يكون متاحاً
✅ libvpx (VP8)
✅ libvpx-vp9 (VP9)
```

### VAP Configuration Structure
```
VAP 0.5:
{
  info: {
    v: 2,
    f: frames,
    w: width,
    h: height,
    fps: fps,
    videoW: videoWidth,
    videoH: videoHeight,
    aFrame: [x, y, w, h],
    rgbFrame: [x, y, w, h],
    isVapx: 0,
    orien: 0
  }
}

VAP 1.0:
{
  version: "1.0",
  info: {
    w: width,
    h: height,
    videoW: videoWidth,
    videoH: videoHeight,
    fps: fps,
    frames: frameCount,
    rgbFrame: { x, y, w, h },
    alphaFrame: { x, y, w, h }
  },
  resources: []
}
```

---

## الدعم / Support

إذا استمرت المشكلة:
1. افتح Developer Console (F12)
2. انسخ رسائل الخطأ
3. جرب متصفح آخر
4. جرب ملف APNG آخر
5. تحقق من الاتصال بالإنترنت

If the problem persists:
1. Open Developer Console (F12)
2. Copy error messages
3. Try another browser
4. Try another APNG file
5. Check internet connection

---

**آخر تحديث / Last Updated**: May 25, 2026
