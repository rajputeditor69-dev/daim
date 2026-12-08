import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  Image as ImageIcon,
  Link2,
  Link2Off,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { BeforeAfterPreview } from './components/BeforeAfterPreview';
import { IntegrationContractModal } from './components/IntegrationContractModal';
import {
  netronomicBridge,
  type NetronomicBridgeState,
} from './integration/netronomicBridge';
import type {
  FitMode,
  ImageSourceInfo,
  OutputFormat,
  PresetSize,
  PreviewViewMode,
  ResizeResult,
  ResizeSettings,
} from './types/resizer';
import {
  FORMAT_OPTIONS,
  MAX_DIMENSION_PX,
  MAX_FILE_SIZE_BYTES,
  MIN_DIMENSION_PX,
  PRESET_SIZES,
  formatBytes,
  loadImageSource,
  processImageResize,
  validateTargetDimensions,
} from './utils/imageProcessor';

const SCALE_PRESETS = [25, 50, 75, 100, 150];

const DEFAULT_SETTINGS: ResizeSettings = {
  width: 1200,
  height: 800,
  lockAspectRatio: true,
  scalePercent: 100,
  fitMode: 'contain',
  format: 'image/webp',
  quality: 88,
  backgroundColor: 'transparent',
};

function inferInitialFormat(mimeType: string): OutputFormat {
  if (mimeType === 'image/jpeg') return 'image/jpeg';
  if (mimeType === 'image/png') return 'image/png';
  return 'image/webp';
}

export default function App() {
  const [bridgeState, setBridgeState] = useState<NetronomicBridgeState>(() =>
    netronomicBridge.getState()
  );
  const [isContractOpen, setIsContractOpen] = useState(false);

  const [source, setSource] = useState<ImageSourceInfo | null>(null);
  const [settings, setSettings] = useState<ResizeSettings>(DEFAULT_SETTINGS);
  const [widthInput, setWidthInput] = useState<string>('1200');
  const [heightInput, setHeightInput] = useState<string>('800');

  const [result, setResult] = useState<ResizeResult | null>(null);
  const [isDirty, setIsDirty] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<PreviewViewMode>('split');

  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [isLoadingFile, setIsLoadingFile] = useState<boolean>(false);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sourceUrlRef = useRef<string | null>(null);
  const resultUrlRef = useRef<string | null>(null);

  // Start Netronomic host bridge listener
  useEffect(() => {
    netronomicBridge.start();
    const unsubscribe = netronomicBridge.subscribe((next) => {
      setBridgeState(next);
    });
    return () => {
      unsubscribe();
      netronomicBridge.stop();
    };
  }, []);

  // Revoke object URLs on unmount to prevent memory leaks
  useEffect(() => {
    return () => {
      if (sourceUrlRef.current) {
        URL.revokeObjectURL(sourceUrlRef.current);
        sourceUrlRef.current = null;
      }
      if (resultUrlRef.current) {
        URL.revokeObjectURL(resultUrlRef.current);
        resultUrlRef.current = null;
      }
    };
  }, []);

  const clearResult = useCallback(() => {
    if (resultUrlRef.current) {
      URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = null;
    }
    setResult(null);
    setIsDirty(false);
  }, []);

  const handleFileSelected = useCallback(
    async (file: File) => {
      setErrorMessage(null);
      setSuccessMessage(null);
      setIsLoadingFile(true);

      try {
        const loaded = await loadImageSource(file);

        // Revoke previous object URLs cleanly
        if (sourceUrlRef.current) {
          URL.revokeObjectURL(sourceUrlRef.current);
        }
        if (resultUrlRef.current) {
          URL.revokeObjectURL(resultUrlRef.current);
          resultUrlRef.current = null;
        }

        sourceUrlRef.current = loaded.objectUrl;
        setSource(loaded);
        setResult(null);
        setIsDirty(false);
        setViewMode('split');

        const initialFormat = inferInitialFormat(loaded.mimeType);
        const initialSettings: ResizeSettings = {
          width: loaded.width,
          height: loaded.height,
          lockAspectRatio: true,
          scalePercent: 100,
          fitMode: 'contain',
          format: initialFormat,
          quality: 88,
          backgroundColor: initialFormat === 'image/jpeg' ? '#ffffff' : 'transparent',
        };
        setSettings(initialSettings);
        setWidthInput(String(loaded.width));
        setHeightInput(String(loaded.height));
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to open the selected image file.'
        );
      } finally {
        setIsLoadingFile(false);
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
      }
    },
    []
  );

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragOver(false);

      const files = e.dataTransfer.files;
      if (!files || files.length === 0) return;
      if (files.length > 1) {
        setErrorMessage('Please drop a single image file at a time.');
        return;
      }
      void handleFileSelected(files[0]);
    },
    [handleFileSelected]
  );

  const handleBrowseClick = () => {
    fileInputRef.current?.click();
  };

  const handleWidthChange = (raw: string) => {
    setWidthInput(raw);
    setErrorMessage(null);
    setSuccessMessage(null);
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) return;

    const clampedW = Math.min(MAX_DIMENSION_PX, Math.max(MIN_DIMENSION_PX, parsed));

    setSettings((prev) => {
      let nextH = prev.height;
      let nextScale = prev.scalePercent;

      if (source) {
        if (prev.lockAspectRatio) {
          nextH = Math.max(
            MIN_DIMENSION_PX,
            Math.min(MAX_DIMENSION_PX, Math.round((clampedW * source.height) / source.width))
          );
          setHeightInput(String(nextH));
        }
        nextScale = Math.max(1, Math.round((clampedW / source.width) * 100));
      }

      return {
        ...prev,
        width: clampedW,
        height: nextH,
        scalePercent: nextScale,
      };
    });
    if (result) setIsDirty(true);
  };

  const handleHeightChange = (raw: string) => {
    setHeightInput(raw);
    setErrorMessage(null);
    setSuccessMessage(null);
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) return;

    const clampedH = Math.min(MAX_DIMENSION_PX, Math.max(MIN_DIMENSION_PX, parsed));

    setSettings((prev) => {
      let nextW = prev.width;
      let nextScale = prev.scalePercent;

      if (source) {
        if (prev.lockAspectRatio) {
          nextW = Math.max(
            MIN_DIMENSION_PX,
            Math.min(MAX_DIMENSION_PX, Math.round((clampedH * source.width) / source.height))
          );
          setWidthInput(String(nextW));
        }
        nextScale = Math.max(1, Math.round((clampedH / source.height) * 100));
      }

      return {
        ...prev,
        width: nextW,
        height: clampedH,
        scalePercent: nextScale,
      };
    });
    if (result) setIsDirty(true);
  };

  const handleScalePercentChange = (percent: number) => {
    if (!source) return;
    const clampedPct = Math.min(300, Math.max(1, Math.round(percent)));
    const nextW = Math.max(
      MIN_DIMENSION_PX,
      Math.min(MAX_DIMENSION_PX, Math.round((source.width * clampedPct) / 100))
    );
    const nextH = Math.max(
      MIN_DIMENSION_PX,
      Math.min(MAX_DIMENSION_PX, Math.round((source.height * clampedPct) / 100))
    );

    setErrorMessage(null);
    setSuccessMessage(null);
    setWidthInput(String(nextW));
    setHeightInput(String(nextH));
    setSettings((prev) => ({
      ...prev,
      width: nextW,
      height: nextH,
      scalePercent: clampedPct,
      lockAspectRatio: true,
    }));
    if (result) setIsDirty(true);
  };

  const toggleAspectLock = () => {
    setSettings((prev) => {
      const nextLocked = !prev.lockAspectRatio;
      let nextH = prev.height;
      if (nextLocked && source) {
        nextH = Math.max(
          MIN_DIMENSION_PX,
          Math.min(MAX_DIMENSION_PX, Math.round((prev.width * source.height) / source.width))
        );
        setHeightInput(String(nextH));
      }
      return {
        ...prev,
        lockAspectRatio: nextLocked,
        height: nextH,
      };
    });
    if (result) setIsDirty(true);
  };

  const applyPreset = (preset: PresetSize) => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setWidthInput(String(preset.width));
    setHeightInput(String(preset.height));

    setSettings((prev) => {
      const sourceAspect = source ? source.width / source.height : 1;
      const presetAspect = preset.width / preset.height;
      const aspectDiffers = source ? Math.abs(sourceAspect - presetAspect) > 0.01 : true;

      return {
        ...prev,
        width: preset.width,
        height: preset.height,
        lockAspectRatio: !aspectDiffers,
        scalePercent: source ? Math.max(1, Math.round((preset.width / source.width) * 100)) : 100,
      };
    });
    if (result) setIsDirty(true);
  };

  const handleFitModeChange = (fitMode: FitMode) => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setSettings((prev) => ({ ...prev, fitMode }));
    if (result) setIsDirty(true);
  };

  const handleFormatChange = (format: OutputFormat) => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setSettings((prev) => ({
      ...prev,
      format,
      backgroundColor:
        format === 'image/jpeg' && prev.backgroundColor === 'transparent'
          ? '#ffffff'
          : prev.backgroundColor,
    }));
    if (result) setIsDirty(true);
  };

  const handleQualityChange = (quality: number) => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setSettings((prev) => ({ ...prev, quality }));
    if (result) setIsDirty(true);
  };

  const handleBackgroundChange = (backgroundColor: string) => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setSettings((prev) => ({ ...prev, backgroundColor }));
    if (result) setIsDirty(true);
  };

  const handleResetSettings = () => {
    if (!source) return;
    clearResult();
    setErrorMessage(null);
    setSuccessMessage(null);

    const initialFormat = inferInitialFormat(source.mimeType);
    setSettings({
      width: source.width,
      height: source.height,
      lockAspectRatio: true,
      scalePercent: 100,
      fitMode: 'contain',
      format: initialFormat,
      quality: 88,
      backgroundColor: initialFormat === 'image/jpeg' ? '#ffffff' : 'transparent',
    });
    setWidthInput(String(source.width));
    setHeightInput(String(source.height));
  };

  const handleRemoveImage = () => {
    clearResult();
    if (sourceUrlRef.current) {
      URL.revokeObjectURL(sourceUrlRef.current);
      sourceUrlRef.current = null;
    }
    setSource(null);
    setSettings(DEFAULT_SETTINGS);
    setWidthInput('1200');
    setHeightInput('800');
    setErrorMessage(null);
    setSuccessMessage(null);
  };

  const dimensionValidationError = useMemo(() => {
    const w = Number.parseInt(widthInput, 10);
    const h = Number.parseInt(heightInput, 10);
    if (!widthInput.trim() || !heightInput.trim() || Number.isNaN(w) || Number.isNaN(h)) {
      return 'Enter valid numeric pixel dimensions.';
    }
    return validateTargetDimensions(w, h);
  }, [widthInput, heightInput]);

  const handleResizeSubmit = async () => {
    if (!source) return;
    setErrorMessage(null);
    setSuccessMessage(null);

    const parsedW = Number.parseInt(widthInput, 10);
    const parsedH = Number.parseInt(heightInput, 10);
    const dimError = validateTargetDimensions(parsedW, parsedH);
    if (dimError) {
      setErrorMessage(dimError);
      return;
    }

    const activeSettings: ResizeSettings = {
      ...settings,
      width: parsedW,
      height: parsedH,
    };

    setIsProcessing(true);
    let executionId: string | null = null;

    try {
      // 1. Pre-flight centralized token authorization (strict when connected to Netronomic Tool Store)
      const auth = await netronomicBridge.authorizeResizeExecution();
      if (!auth.authorized) {
        throw new Error(
          auth.reason ||
            'Token authorization declined by the Netronomic Tool Store backend. Please verify your token balance.'
        );
      }
      executionId = auth.executionId;

      // 2. Process image strictly in the browser
      const output = await processImageResize(source, activeSettings);

      // 3. Commit token deduction ONLY after browser processing produced a valid non-empty image
      try {
        await netronomicBridge.commitResizeExecution(executionId, {
          inputWidth: source.width,
          inputHeight: source.height,
          outputWidth: output.width,
          outputHeight: output.height,
          format: output.format,
        });
      } catch (commitErr) {
        URL.revokeObjectURL(output.objectUrl);
        throw commitErr;
      }

      if (resultUrlRef.current) {
        URL.revokeObjectURL(resultUrlRef.current);
      }
      resultUrlRef.current = output.objectUrl;
      setResult(output);
      setIsDirty(false);

      const sizeDiffPct = Math.round(
        ((output.sizeBytes - source.sizeBytes) / source.sizeBytes) * 100
      );
      const deltaText =
        sizeDiffPct < 0
          ? `${Math.abs(sizeDiffPct)}% smaller than original`
          : sizeDiffPct > 0
            ? `${sizeDiffPct}% larger than original`
            : 'same file size as original';

      setSuccessMessage(
        `Image resized to ${output.width} × ${output.height} px (${formatBytes(output.sizeBytes)}, ${deltaText}).`
      );
    } catch (err) {
      if (executionId) {
        netronomicBridge.abortResizeExecution(
          executionId,
          err instanceof Error ? err.message : 'Image processing failed'
        );
      }
      setErrorMessage(
        err instanceof Error ? err.message : 'Image resizing failed. No tokens were deducted.'
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDownload = () => {
    if (!result) return;
    const anchor = document.createElement('a');
    anchor.href = result.objectUrl;
    anchor.download = result.filename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  const selectedFormatMeta = FORMAT_OPTIONS.find((f) => f.value === settings.format);
  const sizeChangePercent =
    source && result
      ? Math.round(((result.sizeBytes - source.sizeBytes) / source.sizeBytes) * 100)
      : null;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,image/bmp,image/avif,.jpg,.jpeg,.png,.webp,.gif,.bmp,.avif"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void handleFileSelected(file);
          }
        }}
        className="sr-only"
        aria-label="Choose an image file to resize"
      />

      {/* Top Bar Contract: Clean 1-row, 3-zone header */}
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              Image Resizer
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <span className="text-slate-900 whitespace-nowrap shrink-0">Workspace</span>
            <button
              type="button"
              onClick={() => setIsContractOpen(true)}
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Integration Contract
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            {source ? (
              <button
                type="button"
                onClick={handleBrowseClick}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                Replace Image
              </button>
            ) : (
              <button
                type="button"
                onClick={handleBrowseClick}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                Browse Files
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Centralized Netronomic Tool Store Connection Strip */}
      <div className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          {bridgeState.status === 'connected' ? (
            <div className="flex flex-wrap items-center gap-2 text-slate-700">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
              <span className="font-medium text-slate-900">Netronomic Tool Store Connected</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular text-slate-600">
                UID: {bridgeState.firebaseUid ? `${bridgeState.firebaseUid.slice(0, 10)}…` : 'Authenticated'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular text-slate-900 font-medium">
                {bridgeState.tokenBalance !== null
                  ? `Balance: ${bridgeState.tokenBalance} tokens`
                  : 'Server-verified balance'}
              </span>
              {bridgeState.tokenPolicy && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-600">
                    {bridgeState.tokenPolicy.tokenRequired
                      ? `Policy: ${bridgeState.tokenPolicy.tokensPerOperation} token per ${bridgeState.tokenPolicy.usesPerToken} resize`
                      : 'Policy: No token required (admin configured)'}
                  </span>
                </>
              )}
            </div>
          ) : bridgeState.status === 'connecting' ? (
            <div className="flex items-center gap-2 text-slate-600">
              <span>Checking Netronomic Tool Store host connection...</span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-amber-800">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
              <span>
                Netronomic Tool Store backend not connected — running local browser preview (token billing inactive).
              </span>
            </div>
          )}

          <div className="flex items-center gap-3 text-slate-500">
            <span>Image Tools</span>
            <span aria-hidden="true">·</span>
            <span>Non-AI Tool</span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => setIsContractOpen(true)}
              className="text-blue-600 hover:text-blue-700 font-medium underline-offset-2 hover:underline cursor-pointer md:hidden"
            >
              Contract
            </button>
            <span className="hidden md:inline">Processed locally in browser</span>
          </div>
        </div>
      </div>

      {/* Main Studio Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 lg:py-8">
        {/* Global Error / Success Alerts */}
        {errorMessage && (
          <div
            role="alert"
            className="mb-6 flex items-start gap-3 p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-900"
          >
            <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex-1">{errorMessage}</div>
          </div>
        )}

        {successMessage && (
          <div
            role="status"
            className="mb-6 flex items-start gap-3 p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-900"
          >
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex-1">{successMessage}</div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_390px] gap-6 items-start">
          {/* Left Column: Upload Dropzone or Before/After Preview + Metrics */}
          <div className="space-y-4 min-w-0">
            {!source ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragOver(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  setIsDragOver(false);
                }}
                onDrop={handleDrop}
                className={`min-h-[460px] flex flex-col items-center justify-center p-8 text-center bg-white border-2 border-dashed rounded-xl transition-colors ${
                  isDragOver
                    ? 'border-blue-600 bg-blue-50/40'
                    : 'border-slate-300 hover:border-slate-400'
                }`}
              >
                <div className="w-14 h-14 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700 mb-5">
                  <ImageIcon className="w-7 h-7" aria-hidden="true" />
                </div>

                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 max-w-md text-balance">
                  Resize and export images in your browser
                </h1>
                <p className="mt-2.5 text-sm text-slate-600 max-w-md leading-relaxed">
                  Drag and drop an image here, or browse your device. Set exact pixel dimensions, scale by percentage, and export in JPG, PNG, or WebP without uploading private files.
                </p>

                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={handleBrowseClick}
                    disabled={isLoadingFile}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                  >
                    <Upload className="w-4 h-4" aria-hidden="true" />
                    {isLoadingFile ? 'Loading Image...' : 'Browse Files'}
                  </button>
                </div>

                <div className="mt-6 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-500">
                  <span>Supports JPG, PNG, WebP, GIF, BMP, AVIF</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">Max {formatBytes(MAX_FILE_SIZE_BYTES)}</span>
                  <span aria-hidden="true">·</span>
                  <span>Zero server upload</span>
                </div>
              </div>
            ) : (
              <>
                {/* Source Metadata Header Row */}
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-white border border-slate-200 rounded-xl">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 min-w-0">
                    <span className="font-semibold text-slate-900 truncate max-w-[240px]" title={source.name}>
                      {source.name}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">
                      {source.width} × {source.height} px
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">{formatBytes(source.sizeBytes)}</span>
                  </div>

                  <button
                    type="button"
                    onClick={handleRemoveImage}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-red-600 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Remove
                  </button>
                </div>

                {/* Before/After & Live Framing Canvas */}
                <BeforeAfterPreview
                  source={source}
                  settings={settings}
                  result={result}
                  isDirty={isDirty}
                  isProcessing={isProcessing}
                  viewMode={viewMode}
                  onViewModeChange={setViewMode}
                />

                {/* Original vs Resized Comparison Summary Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
                  <div className="p-4">
                    <div className="text-xs text-slate-500">Original Dimensions</div>
                    <div className="mt-1 text-sm font-semibold font-mono-tabular text-slate-900">
                      {source.width} × {source.height}
                    </div>
                  </div>
                  <div className="p-4">
                    <div className="text-xs text-slate-500">Target Dimensions</div>
                    <div className="mt-1 text-sm font-semibold font-mono-tabular text-slate-900">
                      {result ? `${result.width} × ${result.height}` : `${settings.width} × ${settings.height}`}
                    </div>
                  </div>
                  <div className="p-4">
                    <div className="text-xs text-slate-500">Original Size</div>
                    <div className="mt-1 text-sm font-semibold font-mono-tabular text-slate-900">
                      {formatBytes(source.sizeBytes)}
                    </div>
                  </div>
                  <div className="p-4">
                    <div className="text-xs text-slate-500">Resized Size</div>
                    <div className="mt-1 text-sm font-semibold font-mono-tabular text-slate-900">
                      {result ? (
                        <span>
                          {formatBytes(result.sizeBytes)}
                          {sizeChangePercent !== null && (
                            <span
                              className={`ml-1.5 text-xs font-medium ${
                                sizeChangePercent <= 0 ? 'text-emerald-700' : 'text-slate-600'
                              }`}
                            >
                              ({sizeChangePercent > 0 ? `+${sizeChangePercent}%` : `${sizeChangePercent}%`})
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="text-slate-400 font-normal">Pending resize</span>
                      )}
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Right Column: Controls Rail */}
          <aside className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
            {/* Section 1: Custom Dimensions & Percentage Scale */}
            <div className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">Dimensions</h2>
                <button
                  type="button"
                  onClick={toggleAspectLock}
                  disabled={!source}
                  aria-pressed={settings.lockAspectRatio}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer disabled:opacity-50 ${
                    settings.lockAspectRatio
                      ? 'bg-blue-50 border-blue-200 text-blue-700'
                      : 'bg-white border-slate-200 text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {settings.lockAspectRatio ? (
                    <>
                      <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Aspect Locked
                    </>
                  ) : (
                    <>
                      <Link2Off className="w-3.5 h-3.5" aria-hidden="true" />
                      Unlocked
                    </>
                  )}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="width-input" className="block text-xs font-medium text-slate-600 mb-1.5">
                    Width (px)
                  </label>
                  <input
                    id="width-input"
                    type="number"
                    min={MIN_DIMENSION_PX}
                    max={MAX_DIMENSION_PX}
                    step={1}
                    disabled={!source}
                    value={widthInput}
                    onChange={(e) => handleWidthChange(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 disabled:bg-slate-50 disabled:text-slate-400"
                  />
                </div>
                <div>
                  <label htmlFor="height-input" className="block text-xs font-medium text-slate-600 mb-1.5">
                    Height (px)
                  </label>
                  <input
                    id="height-input"
                    type="number"
                    min={MIN_DIMENSION_PX}
                    max={MAX_DIMENSION_PX}
                    step={1}
                    disabled={!source}
                    value={heightInput}
                    onChange={(e) => handleHeightChange(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 disabled:bg-slate-50 disabled:text-slate-400"
                  />
                </div>
              </div>

              {source && dimensionValidationError && (
                <p className="text-xs text-red-600">{dimensionValidationError}</p>
              )}

              {/* Percentage Scale */}
              <div className="pt-1 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="scale-slider" className="font-medium text-slate-600">
                    Scale by Percentage
                  </label>
                  <span className="font-mono-tabular font-semibold text-slate-900">
                    {settings.scalePercent}%
                  </span>
                </div>
                <input
                  id="scale-slider"
                  type="range"
                  min={10}
                  max={200}
                  step={1}
                  disabled={!source}
                  value={Math.min(200, Math.max(10, settings.scalePercent))}
                  onChange={(e) => handleScalePercentChange(Number(e.target.value))}
                  className="w-full accent-blue-600 cursor-pointer disabled:opacity-50"
                />
                <div className="grid grid-cols-5 gap-1.5">
                  {SCALE_PRESETS.map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      disabled={!source}
                      onClick={() => handleScalePercentChange(pct)}
                      className={`py-1.5 text-xs font-mono-tabular font-medium rounded-md border transition-colors cursor-pointer disabled:opacity-50 ${
                        settings.scalePercent === pct
                          ? 'bg-slate-900 border-slate-900 text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {pct}%
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Section 2: Fit Mode */}
            <div className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">Fit &amp; Framing</h2>
              </div>

              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                {(['contain', 'cover', 'fill'] as FitMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    disabled={!source}
                    onClick={() => handleFitModeChange(mode)}
                    className={`py-1.5 text-xs font-medium capitalize rounded-md transition-colors cursor-pointer disabled:opacity-50 ${
                      settings.fitMode === mode
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
              <p className="text-xs text-slate-500">
                {settings.fitMode === 'contain' &&
                  'Fits the entire image inside target dimensions without cropping.'}
                {settings.fitMode === 'cover' &&
                  'Fills target dimensions completely and crops overflow from the center.'}
                {settings.fitMode === 'fill' &&
                  'Stretches image to match exact width and height regardless of aspect.'}
              </p>

              {/* Background Fill when Contain or JPG */}
              {(settings.fitMode === 'contain' || settings.format === 'image/jpeg') && (
                <div className="pt-1 flex items-center justify-between gap-3">
                  <span className="text-xs font-medium text-slate-600">Canvas Fill</span>
                  <div className="flex items-center gap-1.5">
                    {settings.format !== 'image/jpeg' && (
                      <button
                        type="button"
                        disabled={!source}
                        onClick={() => handleBackgroundChange('transparent')}
                        className={`px-2 py-1 text-xs rounded border transition-colors cursor-pointer disabled:opacity-50 ${
                          settings.backgroundColor === 'transparent'
                            ? 'bg-slate-900 border-slate-900 text-white'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        Transparent
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!source}
                      onClick={() => handleBackgroundChange('#ffffff')}
                      className={`px-2 py-1 text-xs rounded border transition-colors cursor-pointer disabled:opacity-50 ${
                        settings.backgroundColor === '#ffffff'
                          ? 'bg-slate-900 border-slate-900 text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      White
                    </button>
                    <button
                      type="button"
                      disabled={!source}
                      onClick={() => handleBackgroundChange('#0f172a')}
                      className={`px-2 py-1 text-xs rounded border transition-colors cursor-pointer disabled:opacity-50 ${
                        settings.backgroundColor === '#0f172a'
                          ? 'bg-slate-900 border-slate-900 text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      Dark
                    </button>
                    <input
                      type="color"
                      disabled={!source}
                      aria-label="Custom canvas background color"
                      value={
                        settings.backgroundColor === 'transparent'
                          ? '#ffffff'
                          : settings.backgroundColor
                      }
                      onChange={(e) => handleBackgroundChange(e.target.value)}
                      className="w-7 h-7 p-0.5 rounded border border-slate-200 bg-white cursor-pointer disabled:opacity-50"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Section 3: Preset Sizes */}
            <div className="p-5 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">Preset Sizes</h2>
              <div className="grid grid-cols-2 gap-2">
                {PRESET_SIZES.map((preset) => {
                  const isActive =
                    source !== null &&
                    settings.width === preset.width &&
                    settings.height === preset.height;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={!source}
                      onClick={() => applyPreset(preset)}
                      className={`px-3 py-2 text-left rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
                        isActive
                          ? 'border-blue-600 bg-blue-50/70 text-blue-900'
                          : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-800'
                      }`}
                    >
                      <div className="text-xs font-semibold truncate">{preset.label}</div>
                      <div className="text-[11px] font-mono-tabular text-slate-500">
                        {preset.width} × {preset.height}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Section 4: Format & Quality */}
            <div className="p-5 space-y-4">
              <h2 className="text-sm font-semibold text-slate-900">Output Format &amp; Quality</h2>

              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                {FORMAT_OPTIONS.map((fmt) => (
                  <button
                    key={fmt.value}
                    type="button"
                    disabled={!source}
                    onClick={() => handleFormatChange(fmt.value)}
                    className={`py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer disabled:opacity-50 ${
                      settings.format === fmt.value
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {fmt.label}
                  </button>
                ))}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="quality-slider" className="font-medium text-slate-600">
                    Compression Quality
                  </label>
                  <span className="font-mono-tabular font-semibold text-slate-900">
                    {selectedFormatMeta?.supportsQuality ? `${settings.quality}%` : 'Lossless'}
                  </span>
                </div>
                <input
                  id="quality-slider"
                  type="range"
                  min={10}
                  max={100}
                  step={1}
                  disabled={!source || !selectedFormatMeta?.supportsQuality}
                  value={settings.quality}
                  onChange={(e) => handleQualityChange(Number(e.target.value))}
                  className="w-full accent-blue-600 cursor-pointer disabled:opacity-40"
                />
                {!selectedFormatMeta?.supportsQuality && (
                  <p className="text-xs text-slate-500">
                    PNG exports use lossless compression; quality slider applies to JPG and WebP.
                  </p>
                )}
              </div>
            </div>

            {/* Section 5: Primary Actions */}
            <div className="p-5 space-y-2.5 bg-slate-50/50 rounded-b-xl">
              <button
                type="button"
                disabled={!source || isProcessing || Boolean(dimensionValidationError)}
                onClick={() => void handleResizeSubmit()}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-500 rounded-lg transition-colors cursor-pointer"
              >
                {isProcessing ? 'Processing Image...' : 'Resize Image'}
              </button>

              <button
                type="button"
                disabled={!result || isProcessing}
                onClick={handleDownload}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-slate-900 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 disabled:hover:bg-white rounded-lg transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                Download Resized Image
              </button>

              <button
                type="button"
                disabled={!source || isProcessing}
                onClick={handleResetSettings}
                className="w-full inline-flex items-center justify-center gap-2 py-2 px-4 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Reset to Original Dimensions
              </button>
            </div>
          </aside>
        </div>
      </main>

      {/* Integration Contract Modal */}
      <IntegrationContractModal
        isOpen={isContractOpen}
        onClose={() => setIsContractOpen(false)}
        bridgeState={bridgeState}
      />
    </div>
  );
}
