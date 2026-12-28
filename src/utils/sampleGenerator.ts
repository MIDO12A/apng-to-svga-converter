import { ExtractedFrame } from '../types';

/**
 * Procedurally draws a beautiful, looping, high-fidelity cyber-ring animation on a Canvas
 * and converts them into standard ExtractedFrame objects (24 frames @ 12fps = 2000ms loop).
 */
export async function generateSampleFrames(): Promise<ExtractedFrame[]> {
  const width = 300;
  const height = 300;
  const numFrames = 24;
  const delayPerFrame = 83; // ms (approx 12 fps)

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

  const extractedFrames: ExtractedFrame[] = [];

  for (let i = 0; i < numFrames; i++) {
    const progress = i / numFrames; // 0.0 to 1.0 loops
    const angle = progress * Math.PI * 2;

    // Reset canvas with full alpha transparency
    ctx.clearRect(0, 0, width, height);

    // Save context state for nesting rotations
    ctx.save();
    ctx.translate(width / 2, height / 2);

    // 1. Draw glowing outer pulsing ring
    const ringRadius = 90 + Math.sin(angle * 2) * 8;
    ctx.beginPath();
    ctx.arc(0, 0, ringRadius, 0, Math.PI * 2);
    ctx.lineWidth = 3;
    const gradientOuter = ctx.createRadialGradient(0, 0, ringRadius - 10, 0, 0, ringRadius + 10);
    gradientOuter.addColorStop(0, 'rgba(20, 184, 166, 0.2)'); // Teal
    gradientOuter.addColorStop(0.5, 'rgba(20, 184, 166, 0.8)'); // Teal solid
    gradientOuter.addColorStop(1, 'rgba(20, 184, 166, 0)'); // Fade
    ctx.strokeStyle = gradientOuter;
    ctx.stroke();

    // 2. Draw spinning dashed technical indicators
    ctx.save();
    ctx.rotate(-angle * 1.5);
    ctx.beginPath();
    ctx.arc(0, 0, 75, 0, Math.PI * 2);
    ctx.lineWidth = 1.5;
    ctx.setLineDash([12, 18, 5, 18]);
    ctx.strokeStyle = 'rgba(14, 165, 233, 0.65)'; // Sky blue
    ctx.stroke();
    ctx.restore();

    // 3. Draw central shape - a color-shifting glowing hexagram or circle
    const coreRadius = 38 + Math.cos(angle * 3) * 4;
    ctx.beginPath();
    ctx.arc(0, 0, coreRadius, 0, Math.PI * 2);
    const gradientCore = ctx.createRadialGradient(0, 0, 0, 0, 0, coreRadius);
    // Cycle hue: 320 is magenta/purple, 180 is cyan
    const hue = Math.floor(180 + progress * 140);
    gradientCore.addColorStop(0, `hsla(${hue}, 95%, 65%, 0.95)`);
    gradientCore.addColorStop(0.8, `hsla(${hue}, 95%, 45%, 0.4)`);
    gradientCore.addColorStop(1, `hsla(${hue}, 95%, 45%, 0)`);
    ctx.fillStyle = gradientCore;
    ctx.fill();

    // 4. Draw satellites orbiting the central nucleus
    const numOrbits = 3;
    for (let orbit = 0; orbit < numOrbits; orbit++) {
      const orbitPhase = angle + (orbit * Math.PI * 2) / numOrbits;
      const dist = 54 + Math.sin(angle + orbit) * 5;
      const ox = Math.cos(orbitPhase) * dist;
      const oy = Math.sin(orbitPhase) * dist;

      // Draw orbit dot
      ctx.beginPath();
      ctx.arc(ox, oy, 7, 0, Math.PI * 2);
      ctx.fillStyle = orbit === 0 ? '#10b981' : orbit === 1 ? '#f59e0b' : '#ec4899'; // Green, Yellow, pink
      ctx.shadowBlur = 10;
      ctx.shadowColor = ctx.fillStyle;
      ctx.fill();
      ctx.shadowBlur = 0; // reset shadow
    }

    // 5. Draw dynamic central text ticker
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowBlur = 4;
    ctx.shadowColor = 'rgba(0,0,0,0.4)';
    ctx.fillText('SVGA', 0, -3);
    
    ctx.font = '900 8px sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillText(`${Math.round(progress * 100)}%`, 0, 7);
    ctx.shadowBlur = 0;

    ctx.restore();

    // Export frame visual to Blob
    const blob = await new Promise<Blob>((resolve) => {
      canvas.toBlob((b) => {
        resolve(b || new Blob());
      }, 'image/png');
    });

    const url = URL.createObjectURL(blob);

    extractedFrames.push({
      index: i,
      width,
      height,
      left: 0,
      top: 0,
      delay: delayPerFrame,
      disposeOp: 0, // NONE
      blendOp: 1, // OVER
      blob,
      url,
    });
  }

  return extractedFrames;
}
