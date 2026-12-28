/**
 * Custom Hook for Conversion Progress
 * Hook مخصص لتتبع تقدم التحويل
 */

import { useState, useCallback } from 'react';

export interface ConversionProgress {
  stage: 'idle' | 'loading' | 'extracting' | 'converting' | 'finalizing' | 'complete' | 'error';
  progress: number; // 0-100
  message: string;
  currentFrame?: number;
  totalFrames?: number;
}

export function useConversionProgress() {
  const [progress, setProgress] = useState<ConversionProgress>({
    stage: 'idle',
    progress: 0,
    message: 'Ready to convert / جاهز للتحويل',
  });

  const updateProgress = useCallback((update: Partial<ConversionProgress>) => {
    setProgress(prev => ({ ...prev, ...update }));
  }, []);

  const startLoading = useCallback(() => {
    updateProgress({
      stage: 'loading',
      progress: 10,
      message: 'Loading file... / جاري تحميل الملف...',
    });
  }, [updateProgress]);

  const startExtracting = useCallback((totalFrames: number) => {
    updateProgress({
      stage: 'extracting',
      progress: 30,
      message: 'Extracting frames... / جاري استخراج الإطارات...',
      totalFrames,
      currentFrame: 0,
    });
  }, [updateProgress]);

  const updateExtracting = useCallback((currentFrame: number, totalFrames: number) => {
    const frameProgress = (currentFrame / totalFrames) * 40; // 40% of total progress
    updateProgress({
      stage: 'extracting',
      progress: 30 + frameProgress,
      message: `Extracting frame ${currentFrame}/${totalFrames}... / استخراج إطار ${currentFrame}/${totalFrames}...`,
      currentFrame,
      totalFrames,
    });
  }, [updateProgress]);

  const startConverting = useCallback(() => {
    updateProgress({
      stage: 'converting',
      progress: 70,
      message: 'Converting to target format... / جاري التحويل إلى التنسيق المستهدف...',
    });
  }, [updateProgress]);

  const startFinalizing = useCallback(() => {
    updateProgress({
      stage: 'finalizing',
      progress: 90,
      message: 'Finalizing... / جاري الإنهاء...',
    });
  }, [updateProgress]);

  const complete = useCallback((message?: string) => {
    updateProgress({
      stage: 'complete',
      progress: 100,
      message: message || 'Conversion complete! / اكتمل التحويل!',
    });
  }, [updateProgress]);

  const error = useCallback((errorMessage: string) => {
    updateProgress({
      stage: 'error',
      progress: 0,
      message: errorMessage,
    });
  }, [updateProgress]);

  const reset = useCallback(() => {
    setProgress({
      stage: 'idle',
      progress: 0,
      message: 'Ready to convert / جاهز للتحويل',
    });
  }, []);

  return {
    progress,
    startLoading,
    startExtracting,
    updateExtracting,
    startConverting,
    startFinalizing,
    complete,
    error,
    reset,
  };
}
