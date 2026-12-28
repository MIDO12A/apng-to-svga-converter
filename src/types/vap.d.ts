/**
 * Type definitions for VAP (Video Animation Player)
 * تعريفات الأنواع لمكتبة VAP
 */

declare module 'video-animation-player' {
  export interface VapConfig {
    container: HTMLElement | null;
    src: string;
    config: VapConfigJson | VapConfigJsonLegacy | string;
    width?: number;
    height?: number;
    fps?: number;
    mute?: boolean;
    loop?: boolean;
    type?: string | number;
    beginPoint?: number;
    fontStyle?: string;
    accurate?: boolean;
    precache?: boolean;
    onDestroy?: () => void;
    onLoadError?: (error: Error) => void;
    [key: string]: any; // For custom fusion parameters
  }

  // VAP 1.0 Config
  export interface VapConfigJson {
    version: string;
    info: {
      w: number;
      h: number;
      videoW: number;
      videoH: number;
      fps: number;
      frames: number;
      rgbFrame?: {
        x: number;
        y: number;
        w: number;
        h: number;
      };
      alphaFrame?: {
        x: number;
        y: number;
        w: number;
        h: number;
      };
    };
    resources?: Array<{
      tag: string;
      src: string;
      w?: number;
      h?: number;
    }>;
    [key: string]: any;
  }

  // VAP 0.5 Config (Legacy)
  export interface VapConfigJsonLegacy {
    ver: string;
    w: number;
    h: number;
    videoW: number;
    videoH: number;
    fps: number;
    frames: number;
    [key: string]: any;
  }

  export interface VapInstance {
    on(event: string, callback: (...args: any[]) => void): void;
    destroy(): void;
    pause(): void;
    play(): void;
    setTime(seconds: number): void;
  }

  export default function Vap(options?: VapConfig): VapInstance;

  export function canWebGL(): boolean;
}

// Extend Window interface for VAP
declare global {
  interface Window {
    Vap?: typeof import('video-animation-player').default;
  }
}

export {};
