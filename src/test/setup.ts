/**
 * Test setup file
 * ملف إعداد الاختبارات
 */

import { expect, afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import '@testing-library/jest-dom';

// Cleanup after each test
afterEach(() => {
  cleanup();
});

// Mock MediaRecorder
global.MediaRecorder = class MediaRecorder {
  state = 'inactive';
  ondataavailable = null;
  onstop = null;
  onerror = null;

  constructor(stream: any, options?: any) {}

  start() {
    this.state = 'recording';
  }

  stop() {
    this.state = 'inactive';
    if (this.onstop) {
      this.onstop(new Event('stop'));
    }
  }

  pause() {
    this.state = 'paused';
  }

  resume() {
    this.state = 'recording';
  }

  static isTypeSupported(type: string) {
    return true;
  }
} as any;

// Mock Canvas
HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
  clearRect: vi.fn(),
  drawImage: vi.fn(),
  fillRect: vi.fn(),
  fillText: vi.fn(),
  measureText: vi.fn(() => ({ width: 0 })),
})) as any;

HTMLCanvasElement.prototype.captureStream = vi.fn(() => ({
  getTracks: () => [],
  getVideoTracks: () => [],
  getAudioTracks: () => [],
})) as any;

// Mock URL.createObjectURL
global.URL.createObjectURL = vi.fn(() => 'mock-url');
global.URL.revokeObjectURL = vi.fn();

// Mock WebGL
HTMLCanvasElement.prototype.getContext = vi.fn((contextType) => {
  if (contextType === 'webgl' || contextType === 'experimental-webgl') {
    return {
      getExtension: vi.fn(),
      getParameter: vi.fn(),
    };
  }
  return null;
}) as any;
