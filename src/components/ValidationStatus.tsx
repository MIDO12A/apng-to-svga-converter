import { SVGAValidationResult, ValidationIssue } from '../utils/svgaValidator';
import { CheckCircle, AlertTriangle, AlertCircle, Info, HelpCircle } from 'lucide-react';

interface ValidationStatusProps {
  result: SVGAValidationResult | null;
  loading: boolean;
}

export default function ValidationStatus({ result, loading }: ValidationStatusProps) {
  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-zinc-200 p-6 shadow-xs animate-pulse flex flex-col gap-3">
        <div className="h-4 bg-zinc-200 rounded-md w-1/3"></div>
        <div className="h-20 bg-zinc-100 rounded-xl"></div>
      </div>
    );
  }

  if (!result) return null;

  const { isValid, errorsCount, warningsCount, issues } = result;

  return (
    <div className="bg-white rounded-2xl border border-zinc-200 p-6 shadow-xs flex flex-col gap-5" id="validation_status_root">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-100 pb-4">
        <div className="flex items-center gap-2.5">
          {isValid ? (
            <CheckCircle className="h-5 w-5 text-emerald-600 flex-shrink-0 animate-bounce" />
          ) : errorsCount > 0 ? (
            <AlertCircle className="h-5 w-5 text-red-500 flex-shrink-0" />
          ) : (
            <AlertTriangle className="h-5 w-5 text-amber-500 flex-shrink-0" />
          )}
          <div>
            <h3 className="text-sm font-semibold text-zinc-950 font-sans">
              Validation Report & Status / تقرير التحقق وصلاحية الملف
            </h3>
            <p className="text-4xs text-zinc-400 font-mono mt-0.5">
              AUTO-PARSING AUDIT RESULTS
            </p>
          </div>
        </div>

        {/* Badges overview */}
        <div className="flex items-center gap-2 flex-wrap">
          {isValid ? (
            <span className="text-5xs bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold px-2.5 py-1 rounded-lg uppercase tracking-wide select-none">
              SVGA Spec Compliant / مطابق للمواصفات
            </span>
          ) : (
            <span className="text-5xs bg-red-50 text-red-800 border border-red-200 font-bold px-2.5 py-1 rounded-lg uppercase tracking-wide select-none">
              Invalid Specs / غير مطابق
            </span>
          )}

          {errorsCount > 0 && (
            <span className="text-5xs bg-red-100 text-red-800 font-bold px-2 py-0.5 rounded-lg select-none font-mono">
              {errorsCount} {errorsCount === 1 ? 'Error' : 'Errors'} / أخطاء
            </span>
          )}

          {warningsCount > 0 && (
            <span className="text-5xs bg-amber-100 text-amber-800 font-bold px-2 py-0.5 rounded-lg select-none font-mono">
              {warningsCount} {warningsCount === 1 ? 'Warning' : 'Warnings'} / تنبيهات
            </span>
          )}
        </div>
      </div>

      {/* Main compliance card */}
      <div 
        className={`rounded-xl border p-4 flex flex-col gap-3.5 transition-all ${
          isValid
            ? 'bg-emerald-50/20 border-emerald-100 text-emerald-950'
            : errorsCount > 0
              ? 'bg-red-50/10 border-red-100 text-red-950'
              : 'bg-amber-50/20 border-amber-100 text-amber-950'
        }`}
      >
        <div className="flex items-start gap-3">
          <div className="mt-0.5">
            {isValid ? (
              <CheckCircle className="h-4.5 w-4.5 text-emerald-600" />
            ) : (
              <AlertTriangle className="h-4.5 w-4.5 text-zinc-500" />
            )}
          </div>
          <div className="flex-1 flex flex-col gap-2">
            <span className="text-xs font-semibold leading-normal">
              {isValid 
                ? 'Your animated file is structurally valid and matches standard SVGA specification format rules!' 
                : 'There are structural issues or compatibility alerts discovered during automatic validation checks.'}
            </span>
            
            <p className="text-3xs text-zinc-500 leading-relaxed font-sans">
              <strong>English:</strong> We compiled an <strong>SVGA v1.0 JSON-packed ZIP</strong> file containing <code>movie.spec</code>. 
              If the tool you are using is strict and only accepts the newer Binary Protobuf-based <strong>SVGA v2.0 format (which uses <code>movie.binary</code> inside)</strong>, it may reject or fail to play this v1.0 ZIP file. This is a common platform limitation and doesn't mean the generated motion bytes are corrupt!
            </p>

            <p className="text-3xs text-zinc-500 leading-relaxed font-sans" dir="rtl">
              <strong>العربية:</strong> تم تجميع الملف بصيغة <strong>SVGA v1.0 (مضغوط بصيغة ZIP مع JSON)</strong> الذي يحتوي على ملف <code>movie.spec</code>. 
              إذا كانت الأداة الخارجية التي تستخدمها صارمة وتدعم فقط صيغة <strong>SVGA v2.0 الحديثة المعتمدة على Protobuf (والتي تستخدم ملف <code>movie.binary</code> داخل الأرشيف)</strong>، فقد لا تقبل تشغيل هذا الملف. هذا قصور شائع في الأدوات القديمة أو المحدودة وليس عيباً في الملف الذي تم إنشاؤه!
            </p>
          </div>
        </div>
      </div>

      {/* Lists of specific issues */}
      {issues.length > 0 && (
        <div className="flex flex-col gap-3">
          <span className="text-3xs font-bold uppercase tracking-wider text-zinc-400 font-mono">
            Detailed Audit Trail Logs / تفاصيل سجل التدقيق والتحقق
          </span>

          <div className="max-h-[250px] overflow-y-auto border border-zinc-150 rounded-xl divide-y divide-zinc-100 scrollbar-thin">
            {issues.map((issue: ValidationIssue, idx: number) => {
              const isErr = issue.type === 'error';
              const isWarn = issue.type === 'warning';
              const isInfo = issue.type === 'info';

              return (
                <div key={idx} className="p-3.5 flex items-start gap-3 hover:bg-zinc-50/50 transition-colors">
                  {isErr ? (
                    <AlertCircle className="h-3.5 w-3.5 text-red-500 flex-shrink-0 mt-0.5" />
                  ) : isWarn ? (
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-500 flex-shrink-0 mt-0.5" />
                  ) : (
                    <Info className="h-3.5 w-3.5 text-cyan-600 flex-shrink-0 mt-0.5" />
                  )}

                  <div className="flex-1 flex flex-col gap-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded-md font-bold uppercase ${
                        isErr 
                          ? 'bg-red-50 text-red-700 border border-red-100' 
                          : isWarn 
                            ? 'bg-amber-50 text-amber-700 border border-amber-100' 
                            : 'bg-zinc-100 text-zinc-650'
                      }`}>
                        {issue.type}
                      </span>
                      {issue.path && (
                        <span className="text-[9px] text-zinc-400 font-mono truncate select-all bg-zinc-50 px-1.5 py-0.5 rounded border border-zinc-150">
                          {issue.path}
                        </span>
                      )}
                    </div>
                    <span className="text-2xs text-zinc-700 leading-normal select-text">
                      {issue.message}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
