/**
 * Format Comparison Component
 * مكون مقارنة التنسيقات
 */

import { FileImage, Video, Zap, CheckCircle, XCircle } from 'lucide-react';

interface FormatFeature {
  name: string;
  apng: boolean | string;
  svga: boolean | string;
  vap: boolean | string;
}

const features: FormatFeature[] = [
  {
    name: 'Transparency Support / دعم الشفافية',
    apng: true,
    svga: true,
    vap: true,
  },
  {
    name: 'Hardware Decoding / فك تشفير الأجهزة',
    apng: false,
    svga: false,
    vap: true,
  },
  {
    name: 'File Size / حجم الملف',
    apng: 'Large / كبير',
    svga: 'Medium / متوسط',
    vap: 'Small / صغير',
  },
  {
    name: 'Browser Support / دعم المتصفحات',
    apng: 'Wide / واسع',
    svga: 'Wide / واسع',
    vap: 'Modern / حديثة',
  },
  {
    name: 'Particle Effects / تأثيرات الجزيئات',
    apng: false,
    svga: true,
    vap: true,
  },
  {
    name: 'Performance / الأداء',
    apng: 'Medium / متوسط',
    svga: 'Good / جيد',
    vap: 'Excellent / ممتاز',
  },
];

export default function FormatComparison() {
  const renderValue = (value: boolean | string) => {
    if (typeof value === 'boolean') {
      return value ? (
        <CheckCircle className="h-5 w-5 text-green-600 mx-auto" />
      ) : (
        <XCircle className="h-5 w-5 text-red-400 mx-auto" />
      );
    }
    return <span className="text-xs text-zinc-700">{value}</span>;
  };

  return (
    <div className="bg-white rounded-2xl border border-zinc-200 p-6 shadow-xs">
      {/* Header */}
      <div className="flex items-center gap-2 border-b border-zinc-100 pb-4 mb-6">
        <Zap className="h-5 w-5 text-amber-600" />
        <h2 className="text-sm font-semibold text-zinc-950 uppercase tracking-widest font-mono">
          Format Comparison / مقارنة التنسيقات
        </h2>
      </div>

      {/* Comparison Table */}
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-zinc-200">
              <th className="text-left py-3 px-4 text-xs font-semibold text-zinc-500 uppercase tracking-wider">
                Feature / الميزة
              </th>
              <th className="text-center py-3 px-4">
                <div className="flex flex-col items-center gap-2">
                  <FileImage className="h-6 w-6 text-blue-600" />
                  <span className="text-xs font-bold text-zinc-900">APNG</span>
                </div>
              </th>
              <th className="text-center py-3 px-4">
                <div className="flex flex-col items-center gap-2">
                  <Video className="h-6 w-6 text-teal-600" />
                  <span className="text-xs font-bold text-zinc-900">SVGA</span>
                </div>
              </th>
              <th className="text-center py-3 px-4">
                <div className="flex flex-col items-center gap-2">
                  <Zap className="h-6 w-6 text-purple-600" />
                  <span className="text-xs font-bold text-zinc-900">VAP</span>
                </div>
              </th>
            </tr>
          </thead>
          <tbody>
            {features.map((feature, index) => (
              <tr
                key={index}
                className="border-b border-zinc-100 hover:bg-zinc-50 transition-colors"
              >
                <td className="py-3 px-4 text-xs text-zinc-700 font-medium">
                  {feature.name}
                </td>
                <td className="py-3 px-4 text-center">
                  {renderValue(feature.apng)}
                </td>
                <td className="py-3 px-4 text-center">
                  {renderValue(feature.svga)}
                </td>
                <td className="py-3 px-4 text-center bg-purple-50/30">
                  {renderValue(feature.vap)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Recommendations */}
      <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-blue-50 rounded-xl p-4 border border-blue-200">
          <h3 className="text-xs font-bold text-blue-900 mb-2">
            Use APNG for / استخدم APNG لـ
          </h3>
          <ul className="text-2xs text-blue-800 space-y-1">
            <li>• Simple animations / رسوم بسيطة</li>
            <li>• Wide compatibility / توافق واسع</li>
            <li>• Static websites / مواقع ثابتة</li>
          </ul>
        </div>

        <div className="bg-teal-50 rounded-xl p-4 border border-teal-200">
          <h3 className="text-xs font-bold text-teal-900 mb-2">
            Use SVGA for / استخدم SVGA لـ
          </h3>
          <ul className="text-2xs text-teal-800 space-y-1">
            <li>• Complex animations / رسوم معقدة</li>
            <li>• Good performance / أداء جيد</li>
            <li>• Cross-platform / متعدد المنصات</li>
          </ul>
        </div>

        <div className="bg-purple-50 rounded-xl p-4 border border-purple-200">
          <h3 className="text-xs font-bold text-purple-900 mb-2">
            Use VAP for / استخدم VAP لـ
          </h3>
          <ul className="text-2xs text-purple-800 space-y-1">
            <li>• Best performance / أفضل أداء</li>
            <li>• Small file size / حجم صغير</li>
            <li>• Modern apps / تطبيقات حديثة</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
