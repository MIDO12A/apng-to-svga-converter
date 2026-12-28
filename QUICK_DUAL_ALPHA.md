# Quick Reference - MP4 Dual Alpha ⚡

## المتطلب
دعم MP4 بصيغة ALPHA المزدوجة (RGB + Alpha في فيديو واحد)

## الحل المطبق

### 1. ملف جديد
`src/utils/mp4DualAlphaExtractor.ts`

### 2. الكشف التلقائي
```typescript
isDualAlpha = videoHeight === videoWidth * 2
```

### 3. فصل وتطبيق Alpha
```typescript
// RGB من الجزء العلوي
// Alpha من الجزء السفلي
// دمج الاثنين في Canvas
```

### 4. معالجة في App.tsx
```typescript
// محاولة Dual Alpha أولاً
// الرجوع إلى MP4 العادي إذا فشل
```

## النتيجة
✅ كشف تلقائي لـ Dual Alpha
✅ فصل وتطبيق Alpha
✅ عرض الشفافية في المعاينة
✅ تحويل إلى VAP مع الشفافية

---

**الملفات المعدلة:** 2
**الحالة:** ✅ مكتمل
