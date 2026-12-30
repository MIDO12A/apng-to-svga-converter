// يُعيد WebGL إن كان مدعومًا، و2D احتياطيًا على الهواتف التي لا تُنشئ سياق WebGL.
export type CanvasCtx =
  | { kind: 'webgl'; gl: WebGLRenderingContext }
  | { kind: '2d'; ctx: CanvasRenderingContext2D };

export function acquireCanvasContext(
  canvas: HTMLCanvasElement,
  opts: { preserveDrawingBuffer?: boolean; alpha?: boolean } = {}
): CanvasCtx | null {
  try {
    const gl = (canvas.getContext('webgl', {
      alpha: opts.alpha ?? true,
      preserveDrawingBuffer: opts.preserveDrawingBuffer ?? true,
      premultipliedAlpha: false,
      failIfMajorPerformanceCaveat: false,
    }) || canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null;
    if (gl) return { kind: 'webgl', gl };
  } catch {
    /* المتابعة إلى 2D */
  }
  const ctx = canvas.getContext('2d');
  if (ctx) return { kind: '2d', ctx };
  return null;
}

export function releaseCanvasContext(canvas: HTMLCanvasElement | null) {
  if (!canvas) return;
  try {
    (canvas.getContext('webgl') as WebGLRenderingContext | null)?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    /* تجاهل */
  }
}

// يستمع لفقدان سياق WebGL (يحدث على الهواتف عند تبديل التطبيقات) ويُعيد التهيئة.
export function onContextLost(canvas: HTMLCanvasElement, handler: () => void): () => void {
  const listener = (e: Event) => {
    e.preventDefault();
    handler();
  };
  canvas.addEventListener('webglcontextlost', listener, false);
  return () => canvas.removeEventListener('webglcontextlost', listener, false);
}

export const isMobileDevice = () =>
  typeof navigator !== 'undefined' &&
  /Android|iPhone|iPad|iPod|Mobile|Opera Mini|IEMobile/i.test(navigator.userAgent);
