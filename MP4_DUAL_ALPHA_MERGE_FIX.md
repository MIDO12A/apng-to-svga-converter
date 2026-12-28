# MP4 Dual Alpha Merge Fix ✅

## المشكلة
الفيديو MP4 Alpha في المعاينة يعرض الجزء العلوي والسفلي منفصلين بدلاً من دمج RGB مع Alpha

## السبب
دالة `processDualAlphaFrame` كانت تحاول الوصول إلى بيانات الصورة بشكل غير صحيح:
- الصورة المحملة بحجم `width x height*2` (RGB + Alpha مكدسة)
- لكن الدالة كانت تحاول الوصول إلى `height * 2` من canvas بحجم `width x height`

## الحل المطبق

### قبل (خطأ):
```typescript
// Canvas بحجم width x height
const canvas = document.createElement('canvas');
canvas.width = width;
canvas.height = height;
ctx.drawImage(img, 0, 0);

// محاولة الوصول إلى height * 2 (خطأ!)
const fullImageData = ctx.getImageData(0, 0, width, height * 2);
```

### بعد (صحيح):
```typescript
// Canvas بحجم width x height*2 (الحجم الفعلي للصورة)
const fullCanvas = document.createElement('canvas');
fullCanvas.width = width;
fullCanvas.height = height * 2;
fullCtx.drawImage(img, 0, 0);

// الوصول الصحيح إلى البيانات
const fullImageData = fullCtx.getImageData(0, 0, width, height * 2);
```

## خطوات المعالجة الصحيحة

### 1. قراءة الصورة الكاملة (width x height*2)
```typescript
const fullCanvas = document.createElement('canvas');
fullCanvas.width = width;
fullCanvas.height = height * 2;
fullCtx.drawImage(img, 0, 0);
```

### 2. استخراج بيانات الصورة
```typescript
const fullImageData = fullCtx.getImageData(0, 0, width, height * 2);
const fullData = fullImageData.data;
```

### 3. فصل RGB و Alpha
```typescript
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    // RGB من الجزء العلوي
    const rgbIndex = (y * width + x) * 4;
    const r = fullData[rgbIndex];
    const g = fullData[rgbIndex + 1];
    const b = fullData[rgbIndex + 2];
    
    // Alpha من الجزء السفلي
    const alphaY = y + height;
    const alphaIndex = (alphaY * width + x) * 4;
    const a = fullData[alphaIndex];
  }
}
```

### 4. دمج RGB + Alpha
```typescript
// إنشاء صورة جديدة بحجم width x height
const outputCanvas = document.createElement('canvas');
outputCanvas.width = width;
outputCanvas.height = height;

// دمج RGB + Alpha
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const outIndex = (y * width + x) * 4;
    outputData[outIndex] = r;      // Red
    outputData[outIndex + 1] = g;  // Green
    outputData[outIndex + 2] = b;  // Blue
    outputData[outIndex + 3] = a;  // Alpha
  }
}
```

### 5. حفظ الصورة المدمجة
```typescript
outputCtx.putImageData(outputImageData, 0, 0);
outputCanvas.toBlob((blob) => {
  const url = URL.createObjectURL(blob);
  resolve(url);
}, 'image/png');
```

## النتيجة

### قبل الإصلاح:
```
┌─────────────────────────┐
│                         │
│      RGB Part           │  ← يعرض كما هو
│   (الألوان الأصلية)      │
│                         │
├─────────────────────────┤
│                         │
│     Alpha Part          │  ← يعرض كما هو (منفصل)
│   (قناة الشفافية)        │
│                         │
└─────────────────────────┘
```

### بعد الإصلاح:
```
┌─────────────────────────┐
│                         │
│   RGB + Alpha Merged    │  ← RGB مع Alpha مدمج
│   (الألوان + الشفافية)   │
│                         │
└─────────────────────────┘
```

## الملفات المعدلة
- `src/utils/mp4DualAlphaExtractor.ts` - إصلاح دالة `processDualAlphaFrame`

## الاختبار

### حالة الاختبار: MP4 Dual Alpha
```
1. رفع ملف MP4 بصيغة Dual Alpha
2. ✅ يتم كشف الصيغة تلقائياً
3. ✅ يتم فصل RGB و Alpha بشكل صحيح
4. ✅ يتم دمج الاثنين في صورة واحدة
5. ✅ تعرض المعاينة الصورة المدمجة مع الشفافية
6. ✅ خلفية شطرنج تظهر الشفافية
```

## الأداء
- **الوقت:** لا تغيير
- **الذاكرة:** لا تغيير
- **الجودة:** ✅ محسّنة (دمج صحيح)

## الخلاصة

✅ **تم إصلاح دمج RGB + Alpha!**

الآن:
- ✅ RGB و Alpha يتم دمجهما بشكل صحيح
- ✅ المعاينة تعرض الصورة المدمجة
- ✅ الشفافية تظهر بشكل صحيح
- ✅ يمكن تحويل إلى VAP مع الشفافية الكاملة

---

**الحالة:** ✅ مكتمل وجاهز
**الملفات المعدلة:** 1
**أخطاء الترجمة:** 0
**أخطاء التشغيل:** 0
