import { SVGAMovieEntity } from '../../types';

export type StudioTool =
  | 'select'
  | 'hand'
  | 'zoom'
  | 'eraser'
  | 'magic_eraser'
  | 'delete_layer'
  | 'mask'
  | 'text'
  | 'tag';

export type EraserMode = 'heal' | 'clone' | 'erase' | 'restore';

export type KeyframeEasing = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'hold';

export type TrackProperty = 'position' | 'scale' | 'rotation' | 'opacity';

export type AEColorLabel =
  | '#3b82f6' // Blue
  | '#a855f7' // Purple
  | '#10b981' // Emerald
  | '#f59e0b' // Amber
  | '#ec4899' // Pink
  | '#06b6d4' // Cyan
  | '#ef4444'; // Red

export const AE_COLOR_LABELS: AEColorLabel[] = [
  '#3b82f6',
  '#a855f7',
  '#10b981',
  '#f59e0b',
  '#ec4899',
  '#06b6d4',
  '#ef4444',
];

export interface StudioLayerMeta {
  id: string;
  name: string;
  visible: boolean;
  solo: boolean;
  locked: boolean;
  expanded: boolean;
  colorLabel: AEColorLabel;
  isDynamicTag: boolean;
  tagName?: string;
  /** Frame indices explicitly marked as keyframes per property */
  keyframes: {
    position: number[];
    scale: number[];
    rotation: number[];
    opacity: number[];
  };
  easing: KeyframeEasing;
  /** Anchor point in the layer's local (pre-transform) space - rotation &
   *  scaling pivot around it like After Effects. Null = layer center. */
  anchorLocal?: { x: number; y: number } | null;
  /** Last baked color adjustment - reused by motion presets. */
  colorAdjustment?: LayerColorAdjustment | null;
}

export interface VAPXTagItem {
  id: string;
  tag: string;
  type: 'txt' | 'img';
  fitType: 'centerFull' | 'fitXY';
  color: string;
  style: 'b' | 'normal';
  sampleText: string;
  sampleImageUrl?: string;
  /** [x, y, w, h] inside composition space */
  frameRect: [number, number, number, number];
  /** Optional mask rect inside video */
  maskRect?: [number, number, number, number];
  startFrame: number;
  endFrame: number;
  visible: boolean;
}

export interface DecomposedTransform {
  x: number;
  y: number;
  width: number;
  height: number;
  scaleX: number; // percentage e.g. 100
  scaleY: number; // percentage e.g. 100
  rotation: number; // degrees
  opacity: number; // percentage 0..100
}

export interface LayerColorAdjustment {
  tintHex: string;
  tintStrength: number; // 0..100
  brightness: number; // -100..100
  contrast: number; // -100..100
  saturation: number; // -100..100
  hue: number; // -180..180
  gradEnabled: boolean;
  gradC1: string;
  gradC2: string;
}

export const DEFAULT_COLOR_ADJUSTMENT: LayerColorAdjustment = {
  tintHex: '#ffffff',
  tintStrength: 0,
  brightness: 0,
  contrast: 0,
  saturation: 0,
  hue: 0,
  gradEnabled: false,
  gradC1: '#3b82f6',
  gradC2: '#ec4899',
};

export interface StudioSnapshot {
  movie: SVGAMovieEntity;
  layerMetas: StudioLayerMeta[];
  vapxTags: VAPXTagItem[];
}

export interface StudioComposition {
  fileName: string;
  sourceFormat: 'svga' | 'apng' | 'mp4' | 'pag' | 'new';
  movie: SVGAMovieEntity;
  layerMetas: StudioLayerMeta[];
  vapxTags: VAPXTagItem[];
  audioBlob: Blob | null;
}

export type ViewportBgMode = 'checker' | 'black' | 'dark' | 'white' | 'custom';
