export interface APNGSource {
  name: string;
  size: number;
  width: number;
  height: number;
  numPlays: number;
  playTime: number; // in ms
  framesCount: number;
}

export interface ExtractedFrame {
  index: number;
  width: number;
  height: number;
  left: number;
  top: number;
  delay: number; // ms
  disposeOp: number;
  blendOp: number;
  blob: Blob;
  url: string; // Object URL for preview
}

export interface ResampledSVGAMovie {
  width: number;
  height: number;
  fps: number;
  totalDuration: number; // ms
  numFrames: number;
  movieSpec: any; // The JSON schema of movie.spec
  zipBlob: Blob;
  zipSize: number;
}

export interface SVGAMovieEntity {
  version: string;
  params: {
    viewBoxWidth: number;
    viewBoxHeight: number;
    fps: number;
    frames: number;
  };
  images: Record<string, Uint8Array>;
  sprites: Array<{
    imageKey: string;
    frames: Array<{
      alpha: number;
      layout: {
        x: number;
        y: number;
        width: number;
        height: number;
      };
      transform: {
        a: number;
        b: number;
        c: number;
        d: number;
        tx: number;
        ty: number;
      };
      clipPath?: string;
      shapes?: any[];
    }>;
    matteKey?: string;
  }>;
  audios?: Array<{
    audioKey: string;
    startFrame: number;
    endFrame: number;
    startTime: number;
    totalTime: number;
  }>;
}

declare module 'svgaplayerweb';


