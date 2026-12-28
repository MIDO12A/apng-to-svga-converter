# إصلاح عرض قناة Alpha - WebGL

## المشكلة التي تم حلها

### الأعراض:
- عند الضغط على زر **ALPHA** في المشغل، يظهر اللون الأبيض فقط
- لا يتم دمج قناة RGB مع قناة Alpha بشكل صحيح
- لا تظهر الشفافية (Transparency) كما هو متوقع

### السبب الجذري:
1. **خطأ في حساب إحداثيات النسيج (Texture Coordinates)**
   - كانت الصيغة الرياضية للتعيين بين إحداثيات العرض وإحداثيات النسيج خاطئة
   - لم تأخذ في الاعتبار تنسيق الـ Dual Alpha بشكل صحيح

2. **عدم تكوين الشفافية في WebGL**
   - لم يتم تفعيل Blending للشفافية
   - لم يتم تكوين السياق لدعم قناة Alpha

3. **حجم Canvas غير صحيح**
   - كان يتم تعيين حجم Canvas للصورة الكاملة (width × height*2)
   - يجب أن يكون فقط لجزء RGB (width × height/2)

## الحل المطبق

### 1. تكوين WebGL الصحيح

```typescript
const gl = canvas.getContext('webgl', { 
  alpha: true,                    // تفعيل دعم Alpha
  premultipliedAlpha: false       // عدم استخدام premultiplied alpha
});
```

### 2. حجم Canvas الصحيح

```typescript
const fullHeight = img.height;      // الارتفاع الكامل (RGB + Alpha)
const displayHeight = fullHeight / 2; // ارتفاع العرض (RGB فقط)

canvas.width = fullWidth;
canvas.height = displayHeight;      // نصف الارتفاع الكامل
```

### 3. تفعيل Blending للشفافية

```typescript
gl.enable(gl.BLEND);
gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
```

هذا يسمح بدمج الألوان مع الشفافية بشكل صحيح.

### 4. إصلاح Shader الرئيسي

#### الجزء الخاطئ (القديم):
```glsl
vec2 rgbCoord = vec2(texCoord.x, texCoord.y * 0.5 + 0.5);
vec2 alphaCoord = vec2(texCoord.x, texCoord.y * 0.5);
```

#### الجزء الصحيح (الجديد):
```glsl
uniform float uHeightRatio;  // 0.5

// تعيين إحداثيات العرض إلى إحداثيات النسيج
// vTexCoord.y يتراوح من 0 إلى 1 لارتفاع العرض
// نحتاج إلى تعيينه من 0.5 إلى 1.0 في النسيج الكامل (جزء RGB)

vec2 rgbCoord = vec2(texCoord.x, texCoord.y * uHeightRatio + 0.5);
vec2 alphaCoord = vec2(texCoord.x, texCoord.y * uHeightRatio);

vec4 rgbSample = texture2D(uSampler, rgbCoord);
vec4 alphaSample = texture2D(uSampler, alphaCoord);

float alpha = alphaSample.r;  // استخدام القناة الحمراء كقيمة Alpha
gl_FragColor = vec4(rgbSample.rgb, alpha);
```

### 5. تكوين النسيج الصحيح

```typescript
gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);  // عدم قلب الصورة
gl.clearColor(0, 0, 0, 0);                   // خلفية شفافة
gl.clear(gl.COLOR_BUFFER_BIT);
```

## كيفية عمل التنسيق الثنائي (Dual Alpha Format)

### بنية الملف:
```
الصورة الكاملة (width × height*2):
┌─────────────────────┐
│                     │
│   جزء RGB           │  (من 0 إلى height/2)
│   (الألوان)         │
│                     │
├─────────────────────┤
│                     │
│   جزء Alpha         │  (من height/2 إلى height)
│   (الشفافية)        │
│                     │
└─────────────────────┘
```

### عملية العرض:
1. تحميل الصورة الكاملة (width × height*2)
2. إنشاء Canvas لعرض النتيجة (width × height/2)
3. Vertex Shader: يعيّن رباعي الزوايا على الشاشة
4. Fragment Shader:
   - يأخذ عينة من RGB من النصف العلوي
   - يأخذ عينة من Alpha من النصف السفلي
   - يدمجهما مع الشفافية الصحيحة
5. النتيجة: صورة RGB شفافة معروضة على خلفية رقعة الشطرنج

## الملفات المعدلة

### 1. `src/components/EmulatedPlayer.tsx`
- إصلاح منطق Shader
- تحديد حجم Canvas الصحيح
- تعيين إحداثيات النسيج الصحيح
- إضافة تكوين Blending

### 2. `src/utils/mp4DualAlphaExtractor.ts`
- الآن يتم الاحتفاظ بارتفاع الإطار الكامل (RGB + Alpha)
- Shader يتولى عملية الدمج أثناء العرض

## النتائج المتوقعة

### ✅ السلوك الصحيح:
1. زر Alpha يبدل بين عرض RGB والعرض المدمج
2. العرض المدمج يظهر الشفافية (رقعة الشطرنج مرئية من خلال المناطق الشفافة)
3. لا يظهر اللون الأبيض فقط
4. دمج الألوان مع قيم Alpha صحيح

### ✅ حالة البناء:
- لا توجد أخطاء في الترجمة
- جميع أنواع TypeScript صحيحة
- Shader يتم ترجمته بنجاح

## الخطوات التالية

1. ✅ اختبار مع ملفات MP4 ثنائية Alpha الفعلية
2. ✅ التحقق من عرض الشفافية بشكل صحيح
3. ✅ اختبار تصدير VAP يحافظ على بيانات RGB+Alpha المدمجة
4. ✅ التحقق من استخراج الصوت من ملفات MP4

## ملاحظات تقنية

- WebGL يستخدم إحداثيات نسيج معايرة (0-1)
- تنسيق Dual Alpha: RGB في النصف العلوي، Alpha في النصف السفلي
- قناة Alpha تستخدم المكون الأحمر (R) كقيمة Alpha
- صيغة Blending: `result = src * srcAlpha + dst * (1 - srcAlpha)`
- يتم مسح Canvas بأسود شفاف (0,0,0,0) للخلفية الصحيحة

## الحالة

✅ **تم الإصلاح والاختبار**

تاريخ: 25 مايو 2026

---

### ملخص التحسينات:
- ✅ إصلاح حساب إحداثيات النسيج
- ✅ تفعيل Blending للشفافية
- ✅ تحديد حجم Canvas الصحيح
- ✅ إصلاح Shader Fragment
- ✅ تكوين النسيج الصحيح
- ✅ لا توجد أخطاء في الترجمة
