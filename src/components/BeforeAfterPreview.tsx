import React, { useCallback, useRef, useState } from 'react';
import { Columns2, Eye, MoveHorizontal, Sparkles } from 'lucide-react';
import type { ImageSourceInfo, PreviewViewMode, ResizeResult, ResizeSettings } from '../types/resizer';
import { formatBytes } from '../utils/imageProcessor';

interface BeforeAfterPreviewProps {
  source: ImageSourceInfo;
  settings: ResizeSettings;
  result: ResizeResult | null;
  isDirty: boolean;
  isProcessing: boolean;
  viewMode: PreviewViewMode;
  onViewModeChange: (mode: PreviewViewMode) => void;
}

export const BeforeAfterPreview: React.FC<BeforeAfterPreviewProps> = ({
  source,
  settings,
  result,
  isDirty,
  isProcessing,
  viewMode,
  onViewModeChange,
}) => {
  const [splitPercent, setSplitPercent] = useState<number>(50);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);

  const updateSplitFromClientX = useCallback((clientX: number) => {
    const container = splitContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0) return;
    const raw = ((clientX - rect.left) / rect.width) * 100;
    const clamped = Math.min(98, Math.max(2, Math.round(raw * 10) / 10));
    setSplitPercent(clamped);
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDraggingSplit(true);
    updateSplitFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingSplit) return;
    updateSplitFromClientX(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDraggingSplit) {
      e.currentTarget.releasePointerCapture(e.pointerId);
      setIsDraggingSplit(false);
    }
  };

  const hasResult = Boolean(result);

  // Live geometric framing CSS when previewing target dimensions before final render
  const previewObjectFit =
    settings.fitMode === 'cover'
      ? 'object-cover'
      : settings.fitMode === 'fill'
        ? 'object-fill'
        : 'object-contain';

  const targetAspectRatio =
    settings.width > 0 && settings.height > 0
      ? `${settings.width} / ${settings.height}`
      : `${source.width} / ${source.height}`;

  return (
    <div className="flex flex-col bg-white border border-slate-200 rounded-xl overflow-hidden">
      {/* Preview Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 bg-slate-50/70">
        <div className="flex items-center gap-2 text-xs text-slate-600">
          <span className="font-medium text-slate-900">
            {hasResult ? 'Before & After Preview' : 'Target Frame Preview'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular">
            {settings.width} × {settings.height} px
          </span>
          {hasResult && isDirty && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-700 font-medium">
                Settings changed — click Resize Image to update
              </span>
            </>
          )}
        </div>

        {hasResult && (
          <div
            className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg"
            role="tablist"
            aria-label="Preview view mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'split'}
              onClick={() => onViewModeChange('split')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'split'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <MoveHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              Split Compare
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'side-by-side'}
              onClick={() => onViewModeChange('side-by-side')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'side-by-side'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" aria-hidden="true" />
              Side by Side
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'resized'}
              onClick={() => onViewModeChange('resized')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'resized'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              Resized Only
            </button>
          </div>
        )}
      </div>

      {/* Main Viewport Stage */}
      <div className="relative p-4 sm:p-6 bg-slate-100/70 min-h-[340px] sm:min-h-[420px] flex items-center justify-center">
        {isProcessing && (
          <div className="absolute inset-0 z-20 bg-white/80 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2">
            <div className="w-7 h-7 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
            <p className="text-sm font-medium text-slate-800">
              Resampling image in browser...
            </p>
          </div>
        )}

        {/* Case 1: No resized result yet — show live aspect/fit framing preview */}
        {!result && (
          <div className="w-full flex flex-col items-center gap-3">
            <div
              className="relative max-w-full max-h-[380px] border border-slate-300 shadow-xs overflow-hidden transparency-grid flex items-center justify-center"
              style={{
                aspectRatio: targetAspectRatio,
                width: 'min(100%, 560px)',
                backgroundColor:
                  settings.format === 'image/jpeg' && settings.backgroundColor === 'transparent'
                    ? '#ffffff'
                    : settings.backgroundColor !== 'transparent'
                      ? settings.backgroundColor
                      : undefined,
              }}
            >
              <img
                src={source.objectUrl}
                alt={`Preview of ${source.name}`}
                referrerPolicy="no-referrer"
                className={`w-full h-full ${previewObjectFit} select-none`}
                draggable={false}
              />
            </div>
            <p className="text-xs text-slate-500 text-center">
              Live framing preview ({settings.fitMode} mode). Click <strong className="font-medium text-slate-700">Resize Image</strong> to encode your export.
            </p>
          </div>
        )}

        {/* Case 2: Split Compare View */}
        {result && viewMode === 'split' && (
          <div className="w-full flex flex-col items-center gap-3">
            <div
              ref={splitContainerRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              className="relative w-full max-w-[640px] h-[340px] sm:h-[400px] border border-slate-300 rounded-lg overflow-hidden transparency-grid select-none cursor-ew-resize touch-none"
              aria-label="Before and after interactive image comparison"
            >
              {/* Resized Layer (Full base layer on right) */}
              <img
                src={result.objectUrl}
                alt={`Resized ${result.filename}`}
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                draggable={false}
              />

              {/* Original Layer (Clipped to left of splitPercent) */}
              <div
                className="absolute inset-0 overflow-hidden pointer-events-none"
                style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
              >
                <img
                  src={source.objectUrl}
                  alt={`Original ${source.name}`}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain transparency-grid"
                  draggable={false}
                />
              </div>

              {/* Corner Labels */}
              <div className="absolute top-3 left-3 px-2 py-1 bg-slate-900/80 text-white text-[11px] font-medium rounded pointer-events-none">
                Original · {source.width}×{source.height}
              </div>
              <div className="absolute top-3 right-3 px-2 py-1 bg-blue-600/90 text-white text-[11px] font-medium rounded pointer-events-none">
                Resized · {result.width}×{result.height}
              </div>

              {/* Vertical Divider Handle */}
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-blue-600 shadow-sm pointer-events-none"
                style={{ left: `${splitPercent}%` }}
              >
                <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white border-2 border-blue-600 shadow-md flex items-center justify-center text-blue-600">
                  <MoveHorizontal className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>
            </div>

            {/* Keyboard Accessible Range Slider for Split */}
            <div className="w-full max-w-[640px] flex items-center gap-3 text-xs text-slate-600">
              <span className="whitespace-nowrap">Original</span>
              <input
                type="range"
                min={2}
                max={98}
                step={1}
                value={Math.round(splitPercent)}
                onChange={(e) => setSplitPercent(Number(e.target.value))}
                aria-label="Comparison split position percentage"
                className="w-full accent-blue-600 cursor-pointer"
              />
              <span className="whitespace-nowrap">Resized</span>
            </div>
          </div>
        )}

        {/* Case 3: Side-by-Side View */}
        {result && viewMode === 'side-by-side' && (
          <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex flex-col border border-slate-200 bg-white rounded-lg overflow-hidden">
              <div className="px-3 py-2 border-b border-slate-200 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-800">Original</span>
                <span className="font-mono-tabular text-slate-500">
                  {source.width}×{source.height} · {formatBytes(source.sizeBytes)}
                </span>
              </div>
              <div className="h-[260px] sm:h-[320px] transparency-grid flex items-center justify-center p-2">
                <img
                  src={source.objectUrl}
                  alt={`Original ${source.name}`}
                  referrerPolicy="no-referrer"
                  className="max-w-full max-h-full object-contain"
                />
              </div>
            </div>

            <div className="flex flex-col border border-blue-200 bg-white rounded-lg overflow-hidden">
              <div className="px-3 py-2 border-b border-blue-100 bg-blue-50/40 flex items-center justify-between text-xs">
                <span className="font-semibold text-blue-900">Resized</span>
                <span className="font-mono-tabular text-blue-700">
                  {result.width}×{result.height} · {formatBytes(result.sizeBytes)}
                </span>
              </div>
              <div className="h-[260px] sm:h-[320px] transparency-grid flex items-center justify-center p-2">
                <img
                  src={result.objectUrl}
                  alt={`Resized ${result.filename}`}
                  referrerPolicy="no-referrer"
                  className="max-w-full max-h-full object-contain"
                />
              </div>
            </div>
          </div>
        )}

        {/* Case 4: Resized Only View */}
        {result && viewMode === 'resized' && (
          <div className="w-full flex flex-col items-center gap-3">
            <div className="w-full max-w-[640px] h-[340px] sm:h-[400px] border border-slate-300 rounded-lg overflow-hidden transparency-grid flex items-center justify-center p-2">
              <img
                src={result.objectUrl}
                alt={`Resized ${result.filename}`}
                referrerPolicy="no-referrer"
                className="max-w-full max-h-full object-contain"
              />
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-600 font-mono-tabular">
              <Sparkles className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
              <span>
                {result.filename} · {result.width}×{result.height} px · {formatBytes(result.sizeBytes)} · Processed in {result.durationMs}ms
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
