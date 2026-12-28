import { KeyframeEasing, LayerColorAdjustment, StudioLayerMeta } from './studioTypes';

/**
 * Motion + effects presets for the AE Motion Studio.
 * A preset captures a layer's per-frame transform animation (alpha/layout/
 * transform), its keyframe map & easing, and its last baked color adjustment.
 * Presets are plain JSON - they work on any SVGA/VAP/PAG file opened in the
 * studio, and can be exported/imported as .json for sharing.
 */

export interface PresetMotionFrame {
  alpha: number;
  layout: { x: number; y: number; width: number; height: number };
  transform: { a: number; b: number; c: number; d: number; tx: number; ty: number };
}

export interface StudioMotionPreset {
  id: string;
  name: string;
  createdAt: number;
  motion: {
    frames: PresetMotionFrame[];
    keyframes: StudioLayerMeta['keyframes'];
    easing: KeyframeEasing;
  } | null;
  effects: LayerColorAdjustment | null;
}

const STORAGE_KEY = 'aeStudio.presets.v1';

export function loadPresets(): StudioMotionPreset[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isValidPreset) : [];
  } catch {
    return [];
  }
}

export function persistPresets(list: StudioMotionPreset[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // storage full - ignore
  }
}

function isValidPreset(p: any): p is StudioMotionPreset {
  return (
    p &&
    typeof p.id === 'string' &&
    typeof p.name === 'string' &&
    (p.motion === null || (p.motion && Array.isArray(p.motion.frames))) &&
    (p.effects === null || typeof p.effects === 'object')
  );
}

/** Accepts a single preset object, an array, or { aeStudioPresets: [...] }. */
export function parsePresetImport(json: any): StudioMotionPreset[] {
  const arr = Array.isArray(json)
    ? json
    : Array.isArray(json?.aeStudioPresets)
      ? json.aeStudioPresets
      : json && typeof json === 'object'
        ? [json]
        : [];
  return arr
    .filter(isValidPreset)
    .map((p) => ({
      ...p,
      id: `preset_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: typeof p.name === 'string' && p.name.trim() ? p.name.trim() : 'Preset',
      createdAt: Date.now(),
    }));
}
