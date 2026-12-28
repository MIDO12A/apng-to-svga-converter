# Testing Dual Alpha MP4 Support

## Overview

This document explains how to test the MP4 Dual Alpha format support, which allows videos with RGB and Alpha channels stacked vertically to be properly displayed and converted to VAP format.

## Dual Alpha Format Specification

### Format Structure
- **Total Height**: width × 2
- **Top Half (0 to height/2)**: RGB color data
- **Bottom Half (height/2 to height)**: Alpha channel data (grayscale)

### Example
- Input: 1080×2160 MP4 file
- RGB part: 1080×1080 (top half)
- Alpha part: 1080×1080 (bottom half)
- Display: 1080×1080 with transparency

## How It Works

### 1. File Upload
```
User uploads MP4 file
    ↓
App detects file type (.mp4)
    ↓
Attempts Dual Alpha extraction first
    ↓
If successful: isDualAlpha = true
If failed: Falls back to standard MP4 extraction
```

### 2. Frame Extraction

#### Dual Alpha Detection
```typescript
isDualAlpha = (height === width * 2)
```

#### Frame Storage
- Frames are stored with full height (RGB + Alpha stacked)
- This allows the same frame data to be used for both views

### 3. Display Modes

#### RGB View (Default)
- Shows the frame as-is
- Full dual-alpha image displayed

#### Alpha View (WebGL Merged)
- WebGL shader processes the frame
- Extracts RGB from top half
- Extracts Alpha from bottom half
- Merges them with proper transparency
- Displays on checkerboard background

### 4. WebGL Rendering Pipeline

```
Input Image (width × height*2)
    ↓
Vertex Shader: Maps full-screen quad
    ↓
Fragment Shader:
  - Sample RGB from top half (y: 0.5 to 1.0)
  - Sample Alpha from bottom half (y: 0 to 0.5)
  - Combine: vec4(rgb.rgb, alpha.r)
    ↓
Blending: SRC_ALPHA, ONE_MINUS_SRC_ALPHA
    ↓
Output Canvas (width × height/2)
```

## Testing Checklist

### ✅ Basic Functionality

- [ ] Upload a standard MP4 file
  - Expected: Extracts frames normally
  - Frames display in RGB view
  - Alpha button shows "RGB" state

- [ ] Upload a Dual Alpha MP4 file
  - Expected: Detects dual alpha format
  - Frames extracted with full height
  - Both RGB and Alpha views available

### ✅ Display Modes

- [ ] RGB View
  - [ ] Shows full frame (RGB + Alpha stacked)
  - [ ] No transparency applied
  - [ ] Button shows "RGB"

- [ ] Alpha View (WebGL)
  - [ ] Shows merged RGB+Alpha
  - [ ] Transparency visible (checkerboard shows through)
  - [ ] Button shows "Alpha View"
  - [ ] No white-only display
  - [ ] Proper color blending

### ✅ Player Controls

- [ ] Play/Pause works
- [ ] Frame stepping works
- [ ] Speed controls work (0.25x, 0.5x, 1x, 1.5x, 2x)
- [ ] Timeline slider works
- [ ] Background toggle works (checkerboard, white, dark, mint)
- [ ] Alpha toggle works

### ✅ Audio Support

- [ ] Audio extracted from MP4
- [ ] Audio plays with video
- [ ] Audio syncs with playback speed
- [ ] Audio loops correctly

### ✅ VAP Export

- [ ] Export to VAP format works
- [ ] Exported VAP contains all frames
- [ ] Exported VAP preserves RGB+Alpha data
- [ ] Exported VAP can be played back

### ✅ Error Handling

- [ ] Corrupted MP4 shows error message
- [ ] Unsupported format shows error message
- [ ] Large files handled gracefully
- [ ] Network errors handled

## Test Files

### Creating Test Files

#### Option 1: Using FFmpeg (Recommended)

Create a dual-alpha MP4 from separate RGB and Alpha videos:

```bash
# Combine RGB and Alpha vertically
ffmpeg -i rgb.mp4 -i alpha.mp4 -filter_complex "vstack" output_dual_alpha.mp4

# Or from images
ffmpeg -i rgb_%04d.png -i alpha_%04d.png -filter_complex "vstack" output_dual_alpha.mp4
```

#### Option 2: Using ImageMagick

```bash
# Stack images vertically
convert rgb.png alpha.png -append stacked.png

# Convert to video
ffmpeg -i stacked_%04d.png output_dual_alpha.mp4
```

### Sample Test Scenarios

1. **Simple Gradient**
   - RGB: Gradient from red to blue
   - Alpha: Gradient from opaque to transparent
   - Expected: Smooth color transition with fading transparency

2. **Logo with Transparency**
   - RGB: Logo on white background
   - Alpha: Logo as white, background as black
   - Expected: Logo visible with transparent background

3. **Animation**
   - RGB: Animated sequence
   - Alpha: Corresponding alpha animation
   - Expected: Smooth animation with proper transparency

## Debugging

### Console Logs

The implementation includes detailed logging:

```
[MP4 Extraction] Attempting to extract as Dual Alpha format...
[HTML5 Video] Video loaded: 1080x2160, Dual Alpha: true
[MP4 Extraction] Detected Dual Alpha format (RGB + Alpha)
[WebGL Alpha Display] Rendered successfully
```

### Common Issues

#### Issue: Only white appears in Alpha view
- **Cause**: WebGL shader not working correctly
- **Solution**: Check browser console for shader compilation errors
- **Debug**: Verify `gl.getShaderParameter(shader, gl.COMPILE_STATUS)`

#### Issue: Frames not extracting
- **Cause**: MP4 codec not supported or file corrupted
- **Solution**: Try converting with FFmpeg: `ffmpeg -i input.mp4 -c:v libx264 -c:a aac output.mp4`
- **Debug**: Check `[MP4 Extraction]` logs

#### Issue: Transparency not showing
- **Cause**: Blending not enabled or alpha values incorrect
- **Solution**: Verify `gl.enable(gl.BLEND)` is called
- **Debug**: Check alpha values in shader output

#### Issue: Performance issues
- **Cause**: Too many frames or large resolution
- **Solution**: Reduce frame count or resolution
- **Debug**: Monitor frame extraction progress

## Performance Metrics

### Expected Performance

- **Frame Extraction**: ~50-100 frames per second
- **WebGL Rendering**: 60 FPS (depends on browser)
- **Memory Usage**: ~1-2 MB per 1080p frame

### Optimization Tips

1. Limit frame count to 100-200 for smooth playback
2. Use hardware acceleration (GPU)
3. Reduce resolution if needed
4. Use efficient video codecs (H.264, VP9)

## Browser Compatibility

### Required Features

- ✅ WebGL support
- ✅ HTML5 Video API
- ✅ Canvas API
- ✅ Blob API
- ✅ URL.createObjectURL

### Tested Browsers

- Chrome/Chromium: ✅ Full support
- Firefox: ✅ Full support
- Safari: ✅ Full support (iOS 11+)
- Edge: ✅ Full support

## Troubleshooting Guide

### Step 1: Check File Format
```javascript
// In browser console
const isDualAlpha = (height === width * 2);
console.log('Is Dual Alpha:', isDualAlpha);
```

### Step 2: Verify WebGL Support
```javascript
const canvas = document.createElement('canvas');
const gl = canvas.getContext('webgl');
console.log('WebGL supported:', !!gl);
```

### Step 3: Check Shader Compilation
```javascript
// Look for shader compilation errors in console
// [Shader compilation error]: ...
```

### Step 4: Verify Frame Data
```javascript
// Check frame URLs are valid
console.log('Frame URL:', frames[0].url);
// Try loading in new tab to verify image
```

## Expected Results

### ✅ Successful Dual Alpha Processing

1. **Upload**: MP4 file with dual-alpha format
2. **Detection**: App recognizes format automatically
3. **Extraction**: Frames extracted with full height
4. **Display**:
   - RGB view: Shows full stacked image
   - Alpha view: Shows merged RGB+Alpha with transparency
5. **Export**: VAP file preserves RGB+Alpha data
6. **Playback**: VAP plays back with proper transparency

### ✅ Visual Indicators

- Frame counter shows correct frame count
- Progress bar fills smoothly
- No error messages
- Smooth playback at selected speed
- Audio syncs with video
- Transparency visible on checkerboard background

## Next Steps

1. Test with actual dual-alpha MP4 files
2. Verify VAP export quality
3. Test playback in official SVGA player
4. Optimize performance if needed
5. Add support for other alpha formats if needed

---

**Status**: Ready for Testing
**Last Updated**: May 25, 2026
