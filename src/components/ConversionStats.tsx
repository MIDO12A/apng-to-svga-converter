/**
 * Conversion Statistics Component
 * مكون إحصائيات التحويل
 */

import { useState, useEffect } from 'react';
import { TrendingUp, Clock, FileDown, Zap } from 'lucide-react';

interface ConversionStat {
  label: string;
  value: string | number;
  icon: React.ReactNode;
  color: string;
}

interface ConversionStatsProps {
  originalSize: number;
  convertedSize: number;
  conversionTime: number;
  frameCount: number;
  fps: number;
}

export default function ConversionStats({
  originalSize,
  convertedSize,
  conversionTime,
  frameCount,
  fps,
}: ConversionStatsProps) {
  const [compressionRatio, setCompressionRatio] = useState(0);
  const [savingsPercent, setSavingsPercent] = useState(0);

  useEffect(() => {
    const ratio = originalSize / convertedSize;
    const savings = ((originalSize - convertedSize) / originalSize) * 100;
    
    setCompressionRatio(ratio);
    setSavingsPercent(savings);
  }, [originalSize, convertedSize]);

  const formatSize = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const stats: ConversionStat[] = [
    {
      label: 'Compression Ratio / نسبة الضغط',
      value: `${compressionRatio.toFixed(2)}x`,
      icon: <TrendingUp className="h-5 w-5" />,
      color: 'text-green-600 bg-green-50',
    },
    {
      label: 'Space Saved / المساحة الموفرة',
      value: `${Math.abs(savingsPercent).toFixed(1)}%`,
      icon: <FileDown className="h-5 w-5" />,
      color: savingsPercent > 0 ? 'text-emerald-600 bg-emerald-50' : 'text-red-600 bg-red-50',
    },
    {
      label: 'Conversion Time / وقت التحويل',
      value: `${(conversionTime / 1000).toFixed(2)}s`,
      icon: <Clock className="h-5 w-5" />,
      color: 'text-blue-600 bg-blue-50',
    },
    {
      label: 'Processing Speed / سرعة المعالجة',
      value: `${(frameCount / (conversionTime / 1000)).toFixed(1)} fps`,
      icon: <Zap className="h-5 w-5" />,
      color: 'text-amber-600 bg-amber-50',
    },
  ];

  return (
    <div className="bg-white rounded-2xl border border-zinc-200 p-6 shadow-xs">
      {/* Header */}
      <div className="flex items-center gap-2 border-b border-zinc-100 pb-3 mb-5">
        <TrendingUp className="h-4.5 w-4.5 text-zinc-600" />
        <h3 className="text-xs font-semibold text-zinc-950 uppercase tracking-widest font-mono">
          Conversion Statistics / إحصائيات التحويل
        </h3>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {stats.map((stat, index) => (
          <div
            key={index}
            className="flex flex-col gap-2 p-4 rounded-xl border border-zinc-100 hover:border-zinc-200 transition-colors"
          >
            <div className={`w-10 h-10 rounded-lg ${stat.color} flex items-center justify-center`}>
              {stat.icon}
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-2xl font-bold text-zinc-900 font-mono">
                {stat.value}
              </span>
              <span className="text-3xs text-zinc-500 leading-tight">
                {stat.label}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Size Comparison Bar */}
      <div className="mt-6 pt-5 border-t border-zinc-100">
        <div className="flex items-center justify-between mb-2">
          <span className="text-2xs text-zinc-500 font-semibold">
            Size Comparison / مقارنة الحجم
          </span>
          <span className="text-2xs text-zinc-700 font-mono">
            {formatSize(originalSize)} → {formatSize(convertedSize)}
          </span>
        </div>
        
        <div className="relative h-8 bg-zinc-100 rounded-lg overflow-hidden">
          <div
            className="absolute left-0 top-0 h-full bg-gradient-to-r from-blue-500 to-blue-600 flex items-center justify-center text-white text-2xs font-bold transition-all duration-500"
            style={{ width: '100%' }}
          >
            Original / الأصلي
          </div>
          <div
            className="absolute left-0 top-0 h-full bg-gradient-to-r from-green-500 to-emerald-600 flex items-center justify-center text-white text-2xs font-bold transition-all duration-500"
            style={{ width: `${(convertedSize / originalSize) * 100}%` }}
          >
            Converted / المحول
          </div>
        </div>
      </div>

      {/* Additional Info */}
      <div className="mt-5 grid grid-cols-2 gap-3 text-2xs">
        <div className="bg-zinc-50 rounded-lg p-3">
          <span className="text-zinc-500 block mb-1">Total Frames / إجمالي الإطارات</span>
          <span className="text-zinc-900 font-bold font-mono">{frameCount} frames</span>
        </div>
        <div className="bg-zinc-50 rounded-lg p-3">
          <span className="text-zinc-500 block mb-1">Target FPS / معدل الإطارات</span>
          <span className="text-zinc-900 font-bold font-mono">{fps} fps</span>
        </div>
      </div>
    </div>
  );
}
