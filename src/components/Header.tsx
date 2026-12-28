import { Sparkles, FileVideo } from 'lucide-react';

export default function Header() {
  return (
    <header className="border-b border-zinc-200 bg-white/80 backdrop-blur-md sticky top-0 z-50 px-6 py-4">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-teal-500 flex items-center justify-center text-white shadow-md shadow-teal-500/10">
            <FileVideo className="h-5.5 w-5.5" id="app_header_logo_icon" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight text-zinc-900 font-display" id="app_title">
                APNG to SVGA Compiler
              </h1>
              <span className="inline-flex items-center gap-1 rounded bg-teal-50 px-1.5 py-0.5 text-2xs font-medium text-teal-700 font-mono">
                <Sparkles className="h-3 w-3" /> SVGA 1.x Spec
              </span>
            </div>
            <p className="text-xs text-zinc-500 font-sans">
              Precision Swiss-styled Animated PNG parser & high-fidelity SVGA compiler.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-4 text-xs font-mono text-zinc-400">
          <div>Format: <span className="text-zinc-600 font-semibold select-all">ZIP/JSON Spec</span></div>
          <div className="h-4 w-px bg-zinc-200" />
          <div>Target: <span className="text-zinc-600 font-semibold">Web, iOS & Android</span></div>
        </div>
      </div>
    </header>
  );
}
