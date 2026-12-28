# Visual Guide - MP4 Dual Alpha Format

## Understanding Dual Alpha Format

### What is Dual Alpha?

A video format where RGB color data and Alpha transparency data are stacked vertically in a single video file.

```
┌─────────────────────────────────────────┐
│                                         │
│         FULL VIDEO FILE                 │
│      (width × height × 2)               │
│                                         │
├─────────────────────────────────────────┤
│                                         │
│    RGB PART (width × height)            │
│    Colors: Red, Green, Blue             │
│                                         │
├─────────────────────────────────────────┤
│                                         │
│    ALPHA PART (width × height)          │
│    Transparency: Grayscale              │
│                                         │
└─────────────────────────────────────────┘
```

---

## Example: 1080×2160 Video

```
Full Video: 1080 × 2160 pixels

┌──────────────────────────────┐
│                              │
│   RGB Part: 1080 × 1080      │
│   (Top Half)                 │
│                              │
│   Contains color information │
│   Red, Green, Blue channels  │
│                              │
├──────────────────────────────┤
│                              │
│   Alpha Part: 1080 × 1080    │
│   (Bottom Half)              │
│                              │
│   Contains transparency info │
│   Grayscale values           │
│                              │
└──────────────────────────────┘

Display Result: 1080 × 1080 with transparency
```

---

## How the Application Processes It

### Step 1: Upload
```
User selects MP4 file
        ↓
App detects file type
        ↓
Checks if height = width × 2
        ↓
isDualAlpha = true
```

### Step 2: Extract Frames
```
For each frame:
  ├─ Read full frame (width × height*2)
  ├─ Store with full height
  └─ Mark as dual-alpha

Result: Array of frames with full height
```

### Step 3: Display - RGB View
```
Display full frame as-is
┌──────────────────────┐
│   RGB (top half)     │
├──────────────────────┤
│   Alpha (bottom half)│
└──────────────────────┘

Shows: Stacked RGB + Alpha
```

### Step 4: Display - Alpha View (WebGL)
```
WebGL Shader Processing:

Input: Full frame (width × height*2)
  ├─ Sample RGB from top half
  ├─ Sample Alpha from bottom half
  └─ Merge with transparency

Output: Merged image (width × height)
┌──────────────────────┐
│  RGB with Alpha      │
│  (Transparent areas) │
└──────────────────────┘

Shows: Checkerboard through transparent areas
```

---

## WebGL Shader Coordinate Mapping

### Texture Coordinates

```
Full Texture (width × height*2):
┌─────────────────────────────┐
│ (0,1)           (1,1)       │
│                             │
│   RGB Part                  │
│   (y: 0.5 to 1.0)           │
│                             │
├─────────────────────────────┤
│ (0,0.5)         (1,0.5)     │
│                             │
│   Alpha Part                │
│   (y: 0 to 0.5)             │
│                             │
│ (0,0)           (1,0)       │
└─────────────────────────────┘

Display Coordinates (0-1):
┌─────────────────────────────┐
│ (0,1)           (1,1)       │
│                             │
│   Display Area              │
│   (y: 0 to 1)               │
│                             │
│ (0,0)           (1,0)       │
└─────────────────────────────┘

Mapping Formula:
rgbCoord.y = displayCoord.y * 0.5 + 0.5
alphaCoord.y = displayCoord.y * 0.5
```

---

## Transparency Blending

### How Alpha Blending Works

```
For each pixel:

1. Get RGB from top half
   RGB = (R, G, B)

2. Get Alpha from bottom half
   Alpha = A (0-255)

3. Blend with background
   Result = RGB * Alpha + Background * (1 - Alpha)

4. Display on checkerboard
   ┌─────────────────┐
   │ ▓▒▓▒▓▒▓▒▓▒▓▒▓▒ │
   │ ▒▓▒▓▒▓▒▓▒▓▒▓▒▓ │
   │ ▓▒▓▒▓▒▓▒▓▒▓▒▓▒ │
   │ ▒▓▒▓▒▓▒▓▒▓▒▓▒▓ │
   └─────────────────┘
   (Checkerboard visible through transparent areas)
```

---

## Example: Logo with Transparency

### Input Files

#### RGB Part (Top Half)
```
┌─────────────────────┐
│                     │
│   ███████████       │
│   ███████████       │
│   ███████████       │
│   ███████████       │
│                     │
│   (Logo on white)   │
│                     │
└─────────────────────┘
```

#### Alpha Part (Bottom Half)
```
┌─────────────────────┐
│                     │
│   ███████████       │
│   ███████████       │
│   ███████████       │
│   ███████████       │
│                     │
│   (White = opaque)  │
│   (Black = transparent)
│                     │
└─────────────────────┘
```

### Combined in Dual Alpha Format
```
Full Video (width × height*2):
┌─────────────────────┐
│   ███████████       │  ← RGB (Logo)
│   ███████████       │
│   ███████████       │
│   ███████████       │
├─────────────────────┤
│   ███████████       │  ← Alpha (Opaque)
│   ███████████       │
│   ███████████       │
│   ███████████       │
└─────────────────────┘
```

### Display Result
```
RGB View:
┌─────────────────────┐
│   ███████████       │
│   ███████████       │
│   ███████████       │
│   ███████████       │
├─────────────────────┤
│   ███████████       │
│   ███████████       │
│   ███████████       │
│   ███████████       │
└─────────────────────┘

Alpha View (WebGL Merged):
┌─────────────────────┐
│ ▓▒▓▒▓▒▓▒▓▒▓▒▓▒▓▒▓▒ │
│ ▒▓▒▓▒▓▒▓▒▓▒▓▒▓▒▓▒ │
│ ▓▒▓▒███████████▓▒ │  ← Logo visible
│ ▒▓▒▓███████████▒▓ │
│ ▓▒▓▒███████████▓▒ │
│ ▒▓▒▓███████████▒▓ │
│ ▓▒▓▒▓▒▓▒▓▒▓▒▓▒▓▒ │
│ ▒▓▒▓▒▓▒▓▒▓▒▓▒▓▒▓ │
└─────────────────────┘
(Checkerboard shows through transparent areas)
```

---

## Player Interface

### Display Modes

```
┌─────────────────────────────────────────┐
│  Monitor  Title                         │
│  [Checkerboard] [White] [Dark] [Mint]   │
│                              [RGB] [Alpha View]
├─────────────────────────────────────────┤
│                                         │
│         ┌─────────────────────┐         │
│         │                     │         │
│         │   Frame Display     │         │
│         │                     │         │
│         │  RGB View or        │         │
│         │  Alpha View (WebGL) │         │
│         │                     │         │
│         └─────────────────────┘         │
│                                         │
│  Frame 1/100                            │
│  ├─────────────────────────────────┤   │
│  │████████████░░░░░░░░░░░░░░░░░░░░│   │
│  └─────────────────────────────────┘   │
│                                         │
│  [⏮] [▶] [⏭]  [0.25x] [0.5x] [1x] ... │
│                                         │
└─────────────────────────────────────────┘
```

### Button States

```
RGB Button (Default):
┌──────────┐
│   RGB    │  ← Active (white background)
└──────────┘

Alpha Button (Inactive):
┌──────────────┐
│ Alpha View   │  ← Inactive (gray background)
└──────────────┘

After clicking Alpha:
┌──────────┐
│   RGB    │  ← Inactive (gray background)
└──────────┘

┌──────────────┐
│ Alpha View   │  ← Active (purple background)
└──────────────┘
```

---

## Data Flow Diagram

```
┌─────────────────────────────────────────────────────────┐
│                   User Uploads MP4                      │
└────────────────────┬────────────────────────────────────┘
                     │
                     ▼
        ┌────────────────────────────┐
        │  Detect Dual Alpha Format  │
        │  (height = width × 2)      │
        └────────────┬───────────────┘
                     │
        ┌────────────┴───────────────┐
        │                            │
        ▼                            ▼
    ┌────────────┐          ┌──────────────┐
    │ Dual Alpha │          │ Standard MP4 │
    └─────┬──────┘          └──────────────┘
          │
          ▼
    ┌──────────────────────────────┐
    │  Extract Frames              │
    │  (Full height: RGB + Alpha)  │
    └──────────┬───────────────────┘
               │
        ┌──────┴──────┐
        │             │
        ▼             ▼
    ┌────────┐   ┌──────────────┐
    │ RGB    │   │ Alpha View   │
    │ View   │   │ (WebGL)      │
    │        │   │              │
    │ Shows  │   │ Merges RGB + │
    │ Full   │   │ Alpha with   │
    │ Frame  │   │ Transparency │
    └────────┘   └──────────────┘
        │             │
        └──────┬──────┘
               │
               ▼
        ┌──────────────┐
        │   Display    │
        │   on Canvas  │
        └──────────────┘
               │
               ▼
        ┌──────────────┐
        │ Export to    │
        │ VAP Format   │
        └──────────────┘
```

---

## Color Space Representation

### RGB Part
```
Red Channel:    Green Channel:   Blue Channel:
┌──────────┐   ┌──────────┐    ┌──────────┐
│ ▓▓▓▓▓▓▓▓ │   │ ░░░░░░░░ │    │ ░░░░░░░░ │
│ ▓▓▓▓▓▓▓▓ │   │ ░░░░░░░░ │    │ ░░░░░░░░ │
│ ▓▓▓▓▓▓▓▓ │   │ ░░░░░░░░ │    │ ░░░░░░░░ │
│ ▓▓▓▓▓▓▓▓ │   │ ░░░░░░░░ │    │ ░░░░░░░░ │
└──────────┘   └──────────┘    └──────────┘
(Red values)   (Green values)  (Blue values)

Combined RGB:
┌──────────┐
│ ▓▓▓▓▓▓▓▓ │  (Red + Green + Blue = Color)
│ ▓▓▓▓▓▓▓▓ │
│ ▓▓▓▓▓▓▓▓ │
│ ▓▓▓▓▓▓▓▓ │
└──────────┘
```

### Alpha Part
```
Alpha Channel:
┌──────────┐
│ ▓▓▓▓▓▓▓▓ │  (White = Opaque)
│ ▓▓▓▓▓▓▓▓ │
│ ▓▓▓▓▓▓▓▓ │
│ ▓▓▓▓▓▓▓▓ │
└──────────┘

Or with gradient:
┌──────────┐
│ ▓▓▓▓▓▓▓▓ │  (Opaque)
│ ▓▓▓▓▓▓▓▓ │
│ ░░░░░░░░ │  (Transparent)
│ ░░░░░░░░ │
└──────────┘
```

---

## Performance Visualization

### Frame Processing Timeline

```
Frame 1:
├─ Extract: 10ms
├─ Display RGB: 5ms
├─ WebGL Merge: 8ms
└─ Total: 23ms (43 FPS)

Frame 2:
├─ Extract: 10ms
├─ Display RGB: 5ms
├─ WebGL Merge: 8ms
└─ Total: 23ms (43 FPS)

...

Optimized:
├─ Extract: 5ms
├─ Display RGB: 2ms
├─ WebGL Merge: 3ms
└─ Total: 10ms (100 FPS)
```

---

## Troubleshooting Visual Guide

### Issue: White Only Display

```
Expected:
┌──────────────────┐
│ ▓▒▓▒▓▒▓▒▓▒▓▒▓▒ │
│ ▒▓▒▓▒▓▒▓▒▓▒▓▒▓ │
│ ▓▒▓▒███████▓▒ │  ← Logo visible
│ ▒▓▒▓███████▒▓ │
│ ▓▒▓▒▓▒▓▒▓▒▓▒▓▒ │
│ ▒▓▒▓▒▓▒▓▒▓▒▓▒▓ │
└──────────────────┘

Actual (Bug):
┌──────────────────┐
│ ░░░░░░░░░░░░░░░░ │
│ ░░░░░░░░░░░░░░░░ │
│ ░░░░░░░░░░░░░░░░ │  ← All white
│ ░░░░░░░░░░░░░░░░ │
│ ░░░░░░░░░░░░░░░░ │
│ ░░░░░░░░░░░░░░░░ │
└──────────────────┘

Solution: Check WebGL shader compilation
```

---

## Summary

The dual-alpha format allows combining RGB color and Alpha transparency in a single video file. The application:

1. ✅ Detects the format automatically
2. ✅ Extracts frames with full height
3. ✅ Displays RGB view (full stacked image)
4. ✅ Uses WebGL to merge RGB+Alpha with transparency
5. ✅ Shows checkerboard through transparent areas
6. ✅ Exports to VAP format preserving transparency

---

**Visual Guide Complete**
