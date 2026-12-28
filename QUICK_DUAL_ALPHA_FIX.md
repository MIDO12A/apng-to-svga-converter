# Quick Fix - Dual Alpha Merge ⚡

## المشكلة
RGB و Alpha يعرضان منفصلين بدلاً من الدمج

## السبب
Canvas بحجم خاطئ عند قراءة البيانات

## الحل

### قبل (خطأ):
```typescript
// Canvas: width x height
const canvas = document.createElement('canvas');
canvas.width = width;
canvas.height = height;

// محاولة قراءة: width x height*2 (خطأ!)
const fullImageData = ctx.getImageData(0, 0, width, height * 2);
```

### بعد (صحيح):
```typescript
// Canvas: width x height*2 (الحجم الفعلي)
const fullCanvas = document.createElement('canvas');
fullCanvas.width = width;
fullCanvas.height = height * 2;

// قراءة صحيحة
const fullImageData = fullCtx.getImageData(0, 0, width, height * 2);
```

## النتيجة
✅ RGB و Alpha يتم دمجهما بشكل صحيح
✅ المعاينة تعرض الصورة المدمجة
✅ الشفافية تظهر بشكل صحيح

---

**الملفات المعدلة:** 1
**الحالة:** ✅ مكتمل
