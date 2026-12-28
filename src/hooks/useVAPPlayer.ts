/**
 * Custom Hook for VAP Player
 * Hook مخصص لمشغل VAP
 */

import { useEffect, useRef, useState, useCallback } from 'react';

interface UseVAPPlayerOptions {
  videoSrc: string;
  configJson: any;
  width: number;
  height: number;
  fps?: number;
  loop?: boolean;
  mute?: boolean;
  autoplay?: boolean;
}

interface VAPPlayerState {
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  isLoading: boolean;
  error: string | null;
}

export function useVAPPlayer(options: UseVAPPlayerOptions) {
  const containerRef = useRef<HTMLDivElement>(null);
  const vapInstanceRef = useRef<any>(null);
  
  const [state, setState] = useState<VAPPlayerState>({
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    isLoading: true,
    error: null,
  });

  // Initialize VAP player
  useEffect(() => {
    if (!containerRef.current || !options.videoSrc) return;

    let mounted = true;

    const initVAP = async () => {
      try {
        setState(prev => ({ ...prev, isLoading: true, error: null }));

        // Dynamically import VAP
        const Vap = (await import('video-animation-player')).default;

        if (!mounted) return;

        // Create VAP instance
        const vap = new Vap({
          container: containerRef.current,
          src: options.videoSrc,
          config: options.configJson,
          width: options.width,
          height: options.height,
          fps: options.fps || options.configJson?.info?.fps || 20,
          loop: options.loop ?? true,
          mute: options.mute ?? true,
          accurate: true,
        });

        // Setup event listeners
        vap.on('playing', () => {
          if (mounted) {
            setState(prev => ({ ...prev, isPlaying: true }));
          }
        });

        vap.on('pause', () => {
          if (mounted) {
            setState(prev => ({ ...prev, isPlaying: false }));
          }
        });

        vap.on('ended', () => {
          if (mounted) {
            setState(prev => ({ ...prev, isPlaying: false }));
          }
        });

        vap.on('frame', (frameIndex: number, timestamp: number) => {
          if (mounted) {
            setState(prev => ({ ...prev, currentTime: timestamp }));
          }
        });

        vapInstanceRef.current = vap;

        // Calculate duration
        const fps = options.fps || options.configJson?.info?.fps || 20;
        const frames = options.configJson?.info?.frames || 0;
        const duration = frames / fps;

        setState(prev => ({
          ...prev,
          isLoading: false,
          duration,
        }));

        // Autoplay if enabled
        if (options.autoplay) {
          vap.play();
        }
      } catch (err: any) {
        console.error('VAP initialization error:', err);
        if (mounted) {
          setState(prev => ({
            ...prev,
            isLoading: false,
            error: err.message || 'Failed to initialize VAP player',
          }));
        }
      }
    };

    initVAP();

    return () => {
      mounted = false;
      if (vapInstanceRef.current) {
        vapInstanceRef.current.destroy();
        vapInstanceRef.current = null;
      }
    };
  }, [options.videoSrc, options.configJson, options.width, options.height]);

  // Control methods
  const play = useCallback(() => {
    if (vapInstanceRef.current) {
      vapInstanceRef.current.play();
    }
  }, []);

  const pause = useCallback(() => {
    if (vapInstanceRef.current) {
      vapInstanceRef.current.pause();
    }
  }, []);

  const togglePlayPause = useCallback(() => {
    if (state.isPlaying) {
      pause();
    } else {
      play();
    }
  }, [state.isPlaying, play, pause]);

  const seek = useCallback((time: number) => {
    if (vapInstanceRef.current) {
      vapInstanceRef.current.setTime(time);
    }
  }, []);

  const restart = useCallback(() => {
    if (vapInstanceRef.current) {
      vapInstanceRef.current.setTime(0);
      vapInstanceRef.current.play();
    }
  }, []);

  return {
    containerRef,
    state,
    controls: {
      play,
      pause,
      togglePlayPause,
      seek,
      restart,
    },
  };
}
