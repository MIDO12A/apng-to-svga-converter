# VAP Codec Selection Fix
# إصلاح اختيار الترميز في VAP

---

## 🔍 تحليل المشكلة

### المشكلة الأساسية:
عند اختيار H.265 (HEVC)، قد لا يعمل التحويل لأن **FFmpeg.wasm قد لا يحتوي على libx265**.

### السبب:
```
FFmpeg.wasm (الإصدار 0.12.6) يحتوي على:
✅ libx264 (H.264) - مدعوم بالكامل
❌ libx265 (H.265) - قد لا يكون متاحاً
```

---

## ✅ الحل المطبق

### 1. معالجة الأخطاء المحسّنة
```typescript
// في src/utils/vapConverter.ts
try {
  await ffmpeg.exec(ffmpegArgs);
} catch (error) {
  console.error('[FFmpeg] Execution failed:', error);
  throw new Error(`FFmpeg encoding failed: ${error.message}`);
}
```

### 2. تسجيل أفضل للمعاملات
```typescript
console.log('[FFmpeg] Executing with args:', ffmpegArgs);
// يساعد في تصحيح الأخطاء
```

### 3. معالجة تحميل FFmpeg
```typescript
try {
  await ffmpegInstance.load({...});
  ffmpegLoaded = true;
  console.log('[FFmpeg] Loaded successfully!');
} catch (error) {
  console.error('[FFmpeg] Failed to load:', error);
  throw new Error(`Failed to load FFmpeg: ${error.message}`);
}
```

---

## 🔧 التحسينات المقترحة

### الخيار 1: تعطيل H.265 (الأسهل)
```typescript
// في src/components/VAPConverter.tsx
// أضف تحذير عند اختيار H.265
if (codec === 'h265') {
  console.warn('H.265 may not be available in FFmpeg.wasm');
  // يمكن إظهار تحذير للمستخدم
}
```

### الخيار 2: التحقق من توفر الترميز
```typescript
// تحقق من الترميزات المتاحة
async function checkAvailableCodecs() {
  const ffmpeg = await loadFFmpeg();
  // يمكن تنفيذ أوامر FFmpeg للتحقق
}
```

### الخيار 3: استخدام Fallback
```typescript
// إذا فشل H.265، استخدم H.264
if (codec === 'h265') {
  try {
    // جرب H.265
  } catch {
    // استخدم H.264 كبديل
    codec = 'h264';
  }
}
```

---

## 📊 مقارنة الترميزات

### H.264 (libx264)
```
✅ متاح في FFmpeg.wasm
✅ توافق عالي جداً
✅ سرعة جيدة
✅ حجم معقول
✅ موصى به للإنتاج
```

### H.265 (libx265)
```
❌ قد لا يكون متاحاً
⚠️ توافق أقل
⚠️ أبطأ بكثير
✅ حجم أصغر
⚠️ غير موصى به للويب
```

---

## 🎯 الإعدادات الموصى بها

### للإنتاج (Production)
```typescript
{
  codec: 'h264',        // ✅ الأكثر توافقاً
  qualityMode: 'crf',
  crf: 29,              // ✅ جودة جيدة
  alphaScale: 0.5,      // ✅ حجم معقول
  version: '0.5'        // ✅ توافق أفضل
}
```

### للاختبار (Testing)
```typescript
{
  codec: 'h264',
  qualityMode: 'crf',
  crf: 35,              // ضغط أكثر
  alphaScale: 0.5,
  version: '0.5'
}
```

### للجودة العالية (High Quality)
```typescript
{
  codec: 'h264',
  qualityMode: 'crf',
  crf: 23,              // جودة أفضل
  alphaScale: 1,        // حجم كامل
  version: '0.5'
}
```

---

## 🔍 كيفية تصحيح الأخطاء

### 1. افتح Developer Console
```
اضغط: F12
اختر: Console tab
```

### 2. ابحث عن الأخطاء
```
[FFmpeg] Executing with args: [...]
[FFmpeg] Execution failed: ...
```

### 3. اقرأ رسالة الخطأ
```
- "Unknown encoder" → الترميز غير متاح
- "Invalid option" → معامل غير صحيح
- "Timeout" → استغرق وقتاً طويلاً
```

### 4. جرب الحل
```
1. استخدم H.264 بدلاً من H.265
2. قلل عدد الإطارات
3. استخدم ملف أصغر
4. أعد تحميل الصفحة
```

---

## 📝 معاملات FFmpeg

### معاملات الترميز
```bash
# H.264
-vcodec libx264
-profile:v main
-level 4.0

# H.265 (قد لا يعمل)
-vcodec libx265
```

### معاملات الجودة
```bash
# CRF (Constant Rate Factor)
-crf 29          # 0-51 (أقل = أفضل)

# Bitrate
-b:v 2000k       # معدل البيانات
-bufsize 4000k   # حجم المخزن المؤقت
```

### معاملات أخرى
```bash
-pix_fmt yuv420p # تنسيق البكسل
-bf 0            # B-frames
-movflags +faststart  # تحسين للويب
```

---

## 🚀 الخطوات التالية

### قصير الأجل (Short Term)
1. ✅ تحسين معالجة الأخطاء (تم)
2. ✅ إضافة تسجيل أفضل (تم)
3. ⏳ إضافة تحذيرات للمستخدم

### متوسط الأجل (Medium Term)
1. ⏳ التحقق من توفر الترميزات
2. ⏳ استخدام Fallback تلقائي
3. ⏳ إظهار رسائل خطأ أفضل

### طويل الأجل (Long Term)
1. ⏳ استخدام FFmpeg محلي (Node.js backend)
2. ⏳ دعم ترميزات متعددة
3. ⏳ تحسين الأداء

---

## 🔗 الملفات المتعلقة

```
src/components/VAPConverter.tsx
├── معالجة الخيارات
├── عرض الأخطاء
└── تحديث الحالة

src/utils/vapConverter.ts
├── تحميل FFmpeg
├── تنفيذ الترميز
└── معالجة الأخطاء

src/utils/vapHelpers.ts
├── كشف الإصدار
└── تنسيق المعلومات
```

---

## 📚 المراجع

- [FFmpeg Documentation](https://ffmpeg.org/documentation.html)
- [FFmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm)
- [H.264 vs H.265](https://en.wikipedia.org/wiki/Comparison_of_video_codecs)
- [VAP Format](https://github.com/Tencent/vap)

---

**آخر تحديث**: May 25, 2026
