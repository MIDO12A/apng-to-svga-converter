import { ExtractedFrame } from '../types';
import { Layers, Move, Clock } from 'lucide-react';

interface FrameAuditListProps {
  frames: ExtractedFrame[];
  activeIndex: number;
  onFrameClick: (index: number) => void;
}

export default function FrameAuditList({
  frames,
  activeIndex,
  onFrameClick,
}: FrameAuditListProps) {
  // Helper to get dispose op label
  const getDisposeLabel = (op: number) => {
    switch (op) {
      case 0:
        return 'none';
      case 1:
        return 'bg';
      case 2:
        return 'prev';
      default:
        return 'u';
    }
  };

  // Helper to get blend op label
  const getBlendLabel = (op: number) => {
    switch (op) {
      case 0:
        return 'source';
      case 1:
        return 'over';
      default:
        return 'u';
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-zinc-200 p-6 shadow-sm flex flex-col gap-4" id="frame_audit_container">
      <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-teal-600" />
          <h3 className="text-sm font-medium text-zinc-900 font-sans">Extracted Frame Auditer</h3>
        </div>
        <div className="text-3xs font-mono bg-zinc-100 text-zinc-500 px-2 py-0.5 rounded-full">
          Total: {frames.length} frames
        </div>
      </div>

      <div className="flex gap-4 overflow-x-auto pb-4 scrollbar-thin scrollbar-thumb-zinc-200 scrollbar-track-transparent">
        {frames.map((frame, idx) => {
          const isActive = idx === activeIndex;
          return (
            <div
              key={frame.index}
              onClick={() => onFrameClick(idx)}
              id={`frame_card_${idx}`}
              className={`flex-shrink-0 w-[145px] rounded-xl border p-3 cursor-pointer transition-all duration-300 flex flex-col gap-2 relative ${
                isActive
                  ? 'border-teal-500 bg-teal-50/20 shadow-sm ring-1 ring-teal-500/10'
                  : 'border-zinc-100 bg-zinc-50/50 hover:bg-zinc-50 hover:border-zinc-200'
              }`}
            >
              {/* Position Badge */}
              <span className={`absolute top-2 left-2 text-3xs font-mono font-bold px-1.5 py-0.5 rounded-md shadow-xs ${
                isActive ? 'bg-teal-600 text-white' : 'bg-zinc-800 text-white'
              }`}>
                #{idx + 1}
              </span>

              {/* Thumbnail Container */}
              <div className="h-24 rounded-lg border border-zinc-200/60 bg-white flex items-center justify-center relative overflow-hidden checkerboard">
                <img
                  src={frame.url}
                  alt={`Frame ${idx}`}
                  className="max-h-20 max-w-[120px] object-contain select-none"
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  decoding="async"
                />
              </div>

              {/* Geometry information */}
              <div className="flex flex-col gap-1.5 text-3xs font-mono text-zinc-500">
                <div className="flex items-center gap-1 justify-between">
                  <span className="flex items-center gap-0.5 text-zinc-400">
                    <Move className="h-3 w-3" /> Size:
                  </span>
                  <span className="text-zinc-700 font-medium">
                    {frame.width}×{frame.height}
                  </span>
                </div>
                
                <div className="flex items-center gap-1 justify-between">
                  <span className="text-zinc-400">Offset:</span>
                  <span className="text-zinc-600">
                    +{frame.left},+{frame.top}
                  </span>
                </div>

                <div className="flex items-center gap-1 justify-between">
                  <span className="flex items-center gap-0.5 text-zinc-400">
                    <Clock className="h-3 w-3" /> Delay:
                  </span>
                  <span className="text-zinc-700 font-medium">{frame.delay}ms</span>
                </div>
              </div>

              {/* Technical Flags */}
              <div className="flex items-center gap-1.5 mt-1 border-t border-zinc-100 pt-1.5 justify-between">
                <span className="text-5xs uppercase tracking-wider font-bold text-zinc-400 select-none">Flags:</span>
                <div className="flex gap-1">
                  <span
                    title={`Blend Op: ${frame.blendOp === 0 ? 'Replace' : 'Over'}`}
                    className={`text-5xs font-mono px-1 py-0.5 rounded-xs select-none ${
                      frame.blendOp === 0 ? 'bg-purple-50 text-purple-700 border border-purple-100' : 'bg-indigo-50 text-indigo-700 border border-indigo-100'
                    }`}
                  >
                    B:{getBlendLabel(frame.blendOp)}
                  </span>
                  <span
                    title={`Dispose Op: ${frame.disposeOp === 0 ? 'None' : frame.disposeOp === 1 ? 'Background' : 'Previous'}`}
                    className="text-5xs font-mono px-1 py-0.5 rounded-xs bg-amber-50 text-amber-700 border border-amber-100 select-none"
                  >
                    D:{getDisposeLabel(frame.disposeOp)}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
