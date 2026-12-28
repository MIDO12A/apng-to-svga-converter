<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/046418d7-9a28-42db-8109-483aea0c6e70

## Features / المميزات

### 🎨 Animation Format Conversion / تحويل تنسيقات الرسوم المتحركة

- **APNG to SVGA**: Convert Animated PNG files to SVGA format
- **APNG to VAP**: Convert Animated PNG files to VAP (Video Animation Player) format
- **SVGA to VAP**: Convert SVGA files to VAP format

### 🎬 Advanced Players / مشغلات متقدمة

- **SVGA Player**: Official SVGA player with full feature support
- **VAP Player**: Tencent VAP player with hardware acceleration
- **Frame-by-frame Preview**: Detailed frame inspection and editing

### ⚙️ Powerful Tools / أدوات قوية

- Frame range selection
- FPS adjustment
- Exact frame count control
- Real-time preview
- Validation and diagnostics

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`
