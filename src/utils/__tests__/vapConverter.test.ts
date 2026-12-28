/**
 * Tests for VAP Converter
 * اختبارات محول VAP
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { convertAPNGToVAP, downloadVAPFiles } from '../vapConverter';
import { ExtractedFrame } from '../../types';

describe('VAP Converter', () => {
  let mockFrames: ExtractedFrame[];

  beforeEach(() => {
    // Create mock frames
    mockFrames = Array.from({ length: 10 }, (_, i) => ({
      url: `data:image/png;base64,mock-frame-${i}`,
      delay: 100,
      width: 300,
      height: 300,
    }));
  });

  describe('convertAPNGToVAP', () => {
    it('should convert frames to VAP format', async () => {
      const result = await convertAPNGToVAP(mockFrames, {
        width: 300,
        height: 300,
        fps: 20,
      });

      expect(result).toBeDefined();
      expect(result.videoBlob).toBeInstanceOf(Blob);
      expect(result.configJson).toBeDefined();
      expect(result.configJson.info.fps).toBe(20);
      expect(result.configJson.info.frames).toBe(10);
    });

    it('should handle custom FPS', async () => {
      const result = await convertAPNGToVAP(mockFrames, {
        width: 300,
        height: 300,
        fps: 30,
      });

      expect(result.configJson.info.fps).toBe(30);
    });

    it('should handle different dimensions', async () => {
      const result = await convertAPNGToVAP(mockFrames, {
        width: 512,
        height: 512,
        fps: 20,
      });

      expect(result.configJson.info.w).toBe(512);
      expect(result.configJson.info.h).toBe(512);
    });

    it('should throw error for empty frames', async () => {
      await expect(
        convertAPNGToVAP([], {
          width: 300,
          height: 300,
          fps: 20,
        })
      ).rejects.toThrow();
    });

    it('should throw error for invalid dimensions', async () => {
      await expect(
        convertAPNGToVAP(mockFrames, {
          width: 0,
          height: 0,
          fps: 20,
        })
      ).rejects.toThrow();
    });
  });

  describe('downloadVAPFiles', () => {
    it('should create download links', () => {
      const mockResult = {
        videoBlob: new Blob(['mock video'], { type: 'video/webm' }),
        configJson: {
          version: '1.0',
          info: {
            w: 300,
            h: 300,
            videoW: 300,
            videoH: 300,
            fps: 20,
            frames: 10,
          },
          resources: [],
        },
        size: 1024,
      };

      // Mock document methods
      const createElementSpy = jest.spyOn(document, 'createElement');
      const appendChildSpy = jest.spyOn(document.body, 'appendChild');
      const removeChildSpy = jest.spyOn(document.body, 'removeChild');

      downloadVAPFiles(mockResult, 'test-animation');

      expect(createElementSpy).toHaveBeenCalledWith('a');
      expect(appendChildSpy).toHaveBeenCalled();
      expect(removeChildSpy).toHaveBeenCalled();

      createElementSpy.mockRestore();
      appendChildSpy.mockRestore();
      removeChildSpy.mockRestore();
    });
  });
});
