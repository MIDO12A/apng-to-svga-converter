import { useState } from 'react';
import { Terminal, Copy, Check, Eye, EyeOff } from 'lucide-react';

interface SpecInspectorProps {
  spec: any;
}

export default function SpecInspector({ spec }: SpecInspectorProps) {
  const [copied, setCopied] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);

  const jsonString = JSON.stringify(spec, null, 2);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(jsonString);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy text', err);
    }
  };

  // Basic syntax highlighters for a beautiful dark editor feel
  const renderHighlightedJSON = () => {
    if (!jsonString) return null;

    // Split on lines to handle expansion truncation comfortably
    const lines = jsonString.split('\n');
    const visibleLines = isExpanded ? lines : lines.slice(0, 32);
    const hasMore = lines.length > 32;

    const highlightLine = (line: string) => {
      // Basic regex for JSON highlighting
      return line.split(/(".*?"\s*:|(?:\d+(?:\.\d+)?)|true|false|null|[{}[\]:,])/g).map((token, idx) => {
        if (!token) return null;

        if (token.endsWith(':')) {
          // Key mapping
          return <span key={idx} className="text-zinc-300 font-semibold">{token}</span>;
        } else if (token.startsWith('"') && token.endsWith('"')) {
          // String mapping
          return <span key={idx} className="text-emerald-400">{token}</span>;
        } else if (/^\d+(?:\.\d+)?$/.test(token)) {
          // Number mapping
          return <span key={idx} className="text-amber-400">{token}</span>;
        } else if (token === 'true' || token === 'false') {
          // Boolean mapping
          return <span key={idx} className="text-cyan-400">{token}</span>;
        } else if (token === 'null') {
          // Null mapping
          return <span key={idx} className="text-red-400 font-bold">{token}</span>;
        } else {
          // Punctuators
          return <span key={idx} className="text-zinc-400">{token}</span>;
        }
      });
    };

    return (
      <div className="flex flex-col gap-0.5">
        {visibleLines.map((line, lineIdx) => (
          <div key={lineIdx} className="flex gap-4 select-text">
            <span className="text-zinc-600 font-mono text-right w-6 flex-shrink-0 select-none text-2xs">
              {lineIdx + 1}
            </span>
            <pre className="font-mono text-2xs overflow-x-auto m-0 leading-relaxed whitespace-pre font-medium">
              {highlightLine(line)}
            </pre>
          </div>
        ))}
        {hasMore && !isExpanded && (
          <div className="flex gap-4 pt-1">
            <span className="text-zinc-600 font-mono text-right w-6 flex-shrink-0 select-none text-2xs">...</span>
            <span className="text-zinc-500 font-mono text-2xs italic">
              Truncating long code structure ({lines.length - 32} additional lines)...
            </span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="bg-zinc-950 rounded-2xl border border-zinc-800 shadow-xl overflow-hidden flex flex-col" id="spec_inspector_root">
      {/* Editor Header Bar */}
      <div className="flex items-center justify-between px-5 py-3 border-b border-zinc-805 bg-zinc-900/60">
        <div className="flex items-center gap-2">
          <Terminal className="h-4 w-4 text-emerald-400" />
          <span className="text-xs font-mono font-medium text-zinc-200">movie.spec</span>
          <span className="text-5xs bg-zinc-800 text-zinc-400 px-1.5 py-0.5 rounded font-mono font-bold uppercase select-none tracking-wider">
            JSON Schema
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {/* Expand Toggle */}
          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            id="spec_toggle_expand"
            className="inline-flex items-center gap-1 text-4xs font-mono px-2 py-1 bg-zinc-800 text-zinc-300 rounded hover:bg-zinc-750 active:bg-zinc-700 transition-colors"
          >
            {isExpanded ? (
              <>
                <EyeOff className="h-3 w-3 text-zinc-400" /> Collapse
              </>
            ) : (
              <>
                <Eye className="h-3 w-3 text-zinc-400" /> Expand All
              </>
            )}
          </button>
          
          <button
            type="button"
            onClick={handleCopy}
            id="spec_copy_button"
            className="inline-flex items-center gap-1.5 text-4xs font-mono px-2 py-1.5 bg-zinc-800 text-zinc-100 rounded hover:bg-zinc-750 active:bg-zinc-700 transition-colors shadow-xs"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-emerald-400" /> Copied!
              </>
            ) : (
              <>
                <Copy className="h-3 w-3 text-zinc-400" /> Copy JSON
              </>
            )}
          </button>
        </div>
      </div>

      {/* Editor Code Area */}
      <div className="p-5 max-h-[420px] overflow-y-auto scrollbar-thin scrollbar-thumb-zinc-800 scrollbar-track-transparent">
        {renderHighlightedJSON()}
      </div>
    </div>
  );
}
