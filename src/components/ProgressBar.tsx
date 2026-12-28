/**
 * Progress Bar Component
 * مكون شريط التقدم
 */

import { Loader, CheckCircle, AlertCircle } from 'lucide-react';
import { ConversionProgress } from '../hooks/useConversionProgress';

interface ProgressBarProps {
  progress: ConversionProgress;
}

export default function ProgressBar({ progress }: ProgressBarProps) {
  const getStageColor = () => {
    switch (progress.stage) {
      case 'complete':
        return 'bg-green-600';
      case 'error':
        return 'bg-red-600';
      case 'idle':
        return 'bg-zinc-300';
      default:
        return 'bg-blue-600';
    }
  };

  const getIcon = () => {
    switch (progress.stage) {
      case 'complete':
        return <CheckCircle className="h-5 w-5 text-green-600" />;
      case 'error':
        return <AlertCircle className="h-5 w-5 text-red-600" />;
      case 'idle':
        return null;
      default:
        return <Loader className="h-5 w-5 text-blue-600 animate-spin" />;
    }
  };

  if (progress.stage === 'idle') return null;

  return (
    <div className="bg-white rounded-xl border border-zinc-200 p-5 shadow-xs">
      {/* Header */}
      <div className="flex items-center gap-3 mb-4">
        {getIcon()}
        <div className="flex-1">
          <div className="flex items-center justify-between mb-1">
            <span className="text-sm font-semibold text-zinc-900">
              {progress.message}
            </span>
            <span className="text-xs font-mono font-bold text-zinc-600">
              {progress.progress.toFixed(0)}%
            </span>
          </div>
          
          {/* Frame counter */}
          {progress.currentFrame !== undefined && progress.totalFrames !== undefined && (
            <span className="text-2xs text-zinc-500">
              Frame {progress.currentFrame} of {progress.totalFrames}
            </span>
          )}
        </div>
      </div>

      {/* Progress Bar */}
      <div className="relative h-2 bg-zinc-100 rounded-full overflow-hidden">
        <div
          className={`absolute left-0 top-0 h-full ${getStageColor()} transition-all duration-300 ease-out`}
          style={{ width: `${progress.progress}%` }}
        >
          {progress.stage !== 'idle' && progress.stage !== 'complete' && progress.stage !== 'error' && (
            <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/30 to-transparent animate-shimmer" />
          )}
        </div>
      </div>

      {/* Stage Indicators */}
      <div className="flex items-center justify-between mt-4 text-3xs text-zinc-500">
        <span className={progress.stage === 'loading' ? 'text-blue-600 font-semibold' : ''}>
          Loading / تحميل
        </span>
        <span className={progress.stage === 'extracting' ? 'text-blue-600 font-semibold' : ''}>
          Extracting / استخراج
        </span>
        <span className={progress.stage === 'converting' ? 'text-blue-600 font-semibold' : ''}>
          Converting / تحويل
        </span>
        <span className={progress.stage === 'finalizing' ? 'text-blue-600 font-semibold' : ''}>
          Finalizing / إنهاء
        </span>
        <span className={progress.stage === 'complete' ? 'text-green-600 font-semibold' : ''}>
          Complete / اكتمل
        </span>
      </div>
    </div>
  );
}
