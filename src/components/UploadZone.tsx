import React, { useState, useRef } from 'react';
import { UploadCloud, FileImage, Sparkles, Loader2, AlertCircle } from 'lucide-react';
import { isPNGFile, isAPNGFile } from '../utils/apngRenderer';

interface UploadZoneProps {
  onFileSelected: (buffer: ArrayBuffer, name: string, size: number) => void;
  onLoadSample: () => void;
  loading: boolean;
  error: string | null;
}

export default function UploadZone({
  onFileSelected,
  onLoadSample,
  loading,
  error,
}: UploadZoneProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      processFile(files[0]);
    }
  };

  const processFile = async (file: File) => {
    try {
      const buffer = await file.arrayBuffer();
      onFileSelected(buffer, file.name, file.size);
    } catch (err: any) {
      console.error(err);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      processFile(files[0]);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-zinc-200 p-6 shadow-sm flex flex-col gap-6" id="upload_zone_container">
      <div className="flex flex-col gap-1">
        <h2 className="text-sm font-medium text-zinc-900 font-sans">Source Animation</h2>
        <p className="text-2xs text-zinc-400 font-sans">
          Upload an Animated PNG (APNG), SVGA, PAG, or MP4 video, or try our interactive procedural generator.
        </p>
      </div>

      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        id="drop_target_container"
        className={`border-2 border-dashed rounded-xl p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-all duration-300 min-h-[220px] ${
          isDragOver
            ? 'border-teal-500 bg-teal-50/50'
            : 'border-zinc-200 hover:border-zinc-300 hover:bg-zinc-50/50'
        }`}
      >
        <input
          type="file"
          ref={fileInputRef}
          onChange={handleFileChange}
          accept=".png,.apng,.svga,.pag,.mp4"
          className="hidden"
          id="file_input_element"
        />

        {loading ? (
          <div className="flex flex-col items-center gap-3">
            <Loader2 className="h-10 w-10 text-teal-600 animate-spin" />
            <p className="text-xs text-zinc-500 font-sans font-medium">Decompressing chunks & parsing frames...</p>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-4">
            <div className="h-12 w-12 rounded-full bg-zinc-50 flex items-center justify-center border border-zinc-100 shadow-xs">
              <UploadCloud className="h-6 w-6 text-zinc-400" />
            </div>
            <div className="flex flex-col gap-1.5 max-w-[280px]">
              <p className="text-xs font-medium text-zinc-700 font-sans">
                Drag & drop your APNG, SVGA, PAG, or MP4 file here, or{' '}
                <span className="text-teal-600 hover:text-teal-700 underline font-semibold transition-colors">browse</span>
              </p>
              <p className="text-2xs text-zinc-400 font-sans font-mono">
                Supports .apng, .png, .svga, .pag, and .mp4 files.
              </p>
            </div>
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-100 p-3 flex items-start gap-2.5" id="upload_error_display">
          <AlertCircle className="h-4 w-4 text-red-500 mt-0.5 flex-shrink-0" />
          <div className="flex flex-col gap-0.5">
            <span className="text-xs font-semibold text-red-800 font-sans">Verification Failed</span>
            <span className="text-2xs text-red-600 font-sans">{error}</span>
          </div>
        </div>
      )}

      <div className="flex items-center gap-3 justify-between">
        <div className="text-3xs text-zinc-400 font-mono flex items-center gap-1">
          <FileImage className="h-3.5 w-3.5" /> Max size: ~50MB
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onLoadSample();
          }}
          disabled={loading}
          id="load_sample_bttn"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-2xs font-medium text-teal-700 bg-teal-50 border border-teal-100 rounded-lg hover:bg-teal-100/80 active:bg-teal-100 transition-colors disabled:opacity-50"
        >
          <Sparkles className="h-3.5 w-3.5" /> Use Sample Vector Animation
        </button>
      </div>
    </div>
  );
}
