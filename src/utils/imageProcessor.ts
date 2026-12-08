import type {
  FitMode,
  ImageSourceInfo,
  OutputFormat,
  PresetSize,
  ResizeResult,
  ResizeSettings,
} from '../types/resizer';
import type { WorkerResizeRequest, WorkerResizeResponse } from '../workers/resizeWorker';

export const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB
export const MIN_DIMENSION_PX = 1;
export const MAX_DIMENSION_PX = 10000;
export const MAX_TOTAL_PIXELS = 64_000_000; // 64 MP safety limit for browser Canvas memory

export const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/bmp',
  'image/avif',
]);

const ALLOWED_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.bmp',
  '.avif',
]);

export const FORMAT_OPTIONS: Array<{
  value: OutputFormat;
  label: string;
  extension: string;
  supportsQuality: boolean;
  supportsTransparency: boolean;
}> = [
  {
    value: 'image/jpeg',
    label: 'JPG',
    extension: 'jpg',
    supportsQuality: true,
    supportsTransparency: false,
  },
  {
    value: 'image/png',
    label: 'PNG',
    extension: 'png',
    supportsQuality: false,
    supportsTransparency: true,
  },
  {
    value: 'image/webp',
    label: 'WebP',
    extension: 'webp',
    supportsQuality: true,
    supportsTransparency: true,
  },
];

export const PRESET_SIZES: PresetSize[] = [
  { id: 'hd-1080', label: 'Full HD', category: 'Video / Display', width: 1920, height: 1080 },
  { id: 'uhd-4k', label: '4K UHD', category: 'Video / Display', width: 3840, height: 2160 },
  { id: 'ig-square', label: 'Square Post', category: 'Social', width: 1080, height: 1080 },
  { id: 'ig-story', label: 'Vertical Story', category: 'Social', width: 1080, height: 1920 },
  { id: 'og-banner', label: 'Web Banner', category: 'Web / OG', width: 1200, height: 630 },
  { id: 'avatar-512', label: 'Avatar', category: 'Profile', width: 512, height: 512 },
];

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(mb >= 100 ? 1 : 2)} MB`;
}

export function getExtensionForFormat(format: OutputFormat): string {
  const match = FORMAT_OPTIONS.find((item) => item.value === format);
  return match ? match.extension : 'png';
}

export function buildOutputFilename(
  originalName: string,
  width: number,
  height: number,
  format: OutputFormat
): string {
  const base = originalName.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'image';
  const ext = getExtensionForFormat(format);
  return `${base}-${width}x${height}.${ext}`;
}

export function validateImageFile(file: File): string | null {
  if (!file) {
    return 'No file was provided.';
  }

  const lowerName = file.name.toLowerCase();
  const dotIndex = lowerName.lastIndexOf('.');
  const extension = dotIndex >= 0 ? lowerName.slice(dotIndex) : '';

  const mimeOk = file.type ? ALLOWED_MIME_TYPES.has(file.type.toLowerCase()) : false;
  const extOk = extension ? ALLOWED_EXTENSIONS.has(extension) : false;

  if (!mimeOk && !extOk) {
    return `Unsupported file format (${file.type || extension || 'unknown'}). Please upload a JPG, PNG, WebP, GIF, BMP, or AVIF image.`;
  }

  if (file.type && !ALLOWED_MIME_TYPES.has(file.type.toLowerCase())) {
    return `Unsupported MIME type "${file.type}". Only JPG, PNG, WebP, GIF, BMP, and AVIF images are accepted.`;
  }

  if (file.size === 0) {
    return 'The selected file is empty (0 bytes).';
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    return `File size (${formatBytes(file.size)}) exceeds the ${formatBytes(MAX_FILE_SIZE_BYTES)} maximum limit.`;
  }

  return null;
}

export function validateTargetDimensions(width: number, height: number): string | null {
  if (!Number.isInteger(width) || !Number.isInteger(height)) {
    return 'Width and height must be whole pixel integers.';
  }
  if (width < MIN_DIMENSION_PX || height < MIN_DIMENSION_PX) {
    return `Dimensions must be at least ${MIN_DIMENSION_PX} × ${MIN_DIMENSION_PX} px.`;
  }
  if (width > MAX_DIMENSION_PX || height > MAX_DIMENSION_PX) {
    return `Dimensions cannot exceed ${MAX_DIMENSION_PX.toLocaleString()} px per side.`;
  }
  if (width * height > MAX_TOTAL_PIXELS) {
    return `Output resolution (${(width * height).toLocaleString()} px) exceeds the safe browser canvas limit of ${MAX_TOTAL_PIXELS.toLocaleString()} pixels.`;
  }
  return null;
}

export async function loadImageSource(file: File): Promise<ImageSourceInfo> {
  const validationError = validateImageFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const objectUrl = URL.createObjectURL(file);

  try {
    const dimensions = await new Promise<{ width: number; height: number }>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        if (img.naturalWidth <= 0 || img.naturalHeight <= 0) {
          reject(new Error('Image has invalid zero dimensions.'));
          return;
        }
        resolve({ width: img.naturalWidth, height: img.naturalHeight });
      };
      img.onerror = () => {
        reject(new Error('Failed to decode image. The file may be corrupted or unsupported by this browser.'));
      };
      img.src = objectUrl;
    });

    return {
      file,
      name: file.name,
      mimeType: file.type || 'image/png',
      sizeBytes: file.size,
      width: dimensions.width,
      height: dimensions.height,
      objectUrl,
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

function computeMainThreadPlacement(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  fitMode: FitMode
) {
  if (fitMode === 'fill') {
    return { sx: 0, sy: 0, sw: srcW, sh: srcH, dx: 0, dy: 0, dw: dstW, dh: dstH };
  }

  const srcAspect = srcW / srcH;
  const dstAspect = dstW / dstH;

  if (fitMode === 'cover') {
    let sw = srcW;
    let sh = srcH;
    let sx = 0;
    let sy = 0;

    if (srcAspect > dstAspect) {
      sw = Math.max(1, Math.round(srcH * dstAspect));
      sx = Math.round((srcW - sw) / 2);
    } else {
      sh = Math.max(1, Math.round(srcW / dstAspect));
      sy = Math.round((srcH - sh) / 2);
    }

    return { sx, sy, sw, sh, dx: 0, dy: 0, dw: dstW, dh: dstH };
  }

  let dw = dstW;
  let dh = dstH;
  if (srcAspect > dstAspect) {
    dh = Math.max(1, Math.round(dstW / srcAspect));
  } else {
    dw = Math.max(1, Math.round(dstH * srcAspect));
  }
  const dx = Math.round((dstW - dw) / 2);
  const dy = Math.round((dstH - dh) / 2);

  return { sx: 0, sy: 0, sw: srcW, sh: srcH, dx, dy, dw, dh };
}

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

async function resizeOnMainThread(
  source: ImageSourceInfo,
  settings: ResizeSettings
): Promise<Blob> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Unable to load source image for canvas rendering.'));
    el.src = source.objectUrl;
  });

  const placement = computeMainThreadPlacement(
    source.width,
    source.height,
    settings.width,
    settings.height,
    settings.fitMode
  );

  let currentWidth = placement.sw;
  let currentHeight = placement.sh;

  let currentCanvas = document.createElement('canvas');
  currentCanvas.width = currentWidth;
  currentCanvas.height = currentHeight;
  const initCtx = currentCanvas.getContext('2d');
  if (!initCtx) {
    throw new Error('2D Canvas rendering is unavailable in this browser.');
  }
  initCtx.imageSmoothingEnabled = true;
  initCtx.imageSmoothingQuality = 'high';
  initCtx.drawImage(
    img,
    placement.sx,
    placement.sy,
    placement.sw,
    placement.sh,
    0,
    0,
    currentWidth,
    currentHeight
  );

  while (currentWidth * 0.5 > placement.dw && currentHeight * 0.5 > placement.dh) {
    await yieldFrame();
    const nextWidth = Math.max(placement.dw, Math.floor(currentWidth * 0.5));
    const nextHeight = Math.max(placement.dh, Math.floor(currentHeight * 0.5));
    const nextCanvas = document.createElement('canvas');
    nextCanvas.width = nextWidth;
    nextCanvas.height = nextHeight;
    const nextCtx = nextCanvas.getContext('2d');
    if (!nextCtx) {
      throw new Error('Unable to create intermediate resampling canvas.');
    }
    nextCtx.imageSmoothingEnabled = true;
    nextCtx.imageSmoothingQuality = 'high';
    nextCtx.drawImage(
      currentCanvas,
      0,
      0,
      currentWidth,
      currentHeight,
      0,
      0,
      nextWidth,
      nextHeight
    );
    currentCanvas = nextCanvas;
    currentWidth = nextWidth;
    currentHeight = nextHeight;
  }

  await yieldFrame();

  const outputCanvas = document.createElement('canvas');
  outputCanvas.width = settings.width;
  outputCanvas.height = settings.height;
  const outCtx = outputCanvas.getContext('2d');
  if (!outCtx) {
    throw new Error('Unable to create output 2D canvas.');
  }

  const effectiveBg =
    settings.format === 'image/jpeg' && settings.backgroundColor === 'transparent'
      ? '#ffffff'
      : settings.backgroundColor;

  if (effectiveBg && effectiveBg !== 'transparent') {
    outCtx.fillStyle = effectiveBg;
    outCtx.fillRect(0, 0, settings.width, settings.height);
  }

  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = 'high';
  outCtx.drawImage(
    currentCanvas,
    0,
    0,
    currentCanvas.width,
    currentCanvas.height,
    placement.dx,
    placement.dy,
    placement.dw,
    placement.dh
  );

  const qualityNormalized = Math.min(1, Math.max(0.01, settings.quality / 100));

  return new Promise<Blob>((resolve, reject) => {
    outputCanvas.toBlob(
      (blob) => {
        if (!blob || blob.size === 0) {
          reject(new Error('Canvas export failed to produce an image file.'));
          return;
        }
        resolve(blob);
      },
      settings.format,
      settings.format === 'image/png' ? undefined : qualityNormalized
    );
  });
}

function canUseOffscreenWorker(): boolean {
  return (
    typeof Worker !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined' &&
    typeof createImageBitmap !== 'undefined'
  );
}

function resizeViaWorker(
  source: ImageSourceInfo,
  settings: ResizeSettings
): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    const worker = new Worker(new URL('../workers/resizeWorker.ts', import.meta.url), {
      type: 'module',
    });

    const requestId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

    const cleanup = () => {
      worker.terminate();
    };

    worker.onmessage = (event: MessageEvent<WorkerResizeResponse>) => {
      const data = event.data;
      if (!data || data.id !== requestId) return;
      cleanup();
      if (data.ok && data.blob && data.blob.size > 0) {
        resolve(data.blob);
      } else {
        reject(new Error(data.error || 'Worker image processing failed.'));
      }
    };

    worker.onerror = (err) => {
      cleanup();
      reject(new Error(err.message || 'Image worker encountered an unexpected error.'));
    };

    const request: WorkerResizeRequest = {
      id: requestId,
      file: source.file,
      targetWidth: settings.width,
      targetHeight: settings.height,
      fitMode: settings.fitMode,
      format: settings.format,
      quality: settings.quality,
      backgroundColor: settings.backgroundColor,
    };

    worker.postMessage(request);
  });
}

export async function processImageResize(
  source: ImageSourceInfo,
  settings: ResizeSettings
): Promise<ResizeResult> {
  const dimError = validateTargetDimensions(settings.width, settings.height);
  if (dimError) {
    throw new Error(dimError);
  }

  const startTime = performance.now();

  let blob: Blob;
  if (canUseOffscreenWorker()) {
    try {
      blob = await resizeViaWorker(source, settings);
    } catch {
      // Fallback cleanly to main-thread progressive Canvas if worker encoding (e.g. WebP/OffscreenCanvas quirk) fails
      blob = await resizeOnMainThread(source, settings);
    }
  } else {
    blob = await resizeOnMainThread(source, settings);
  }

  if (!blob || blob.size === 0) {
    throw new Error('Resized output was empty. Processing did not succeed.');
  }

  const objectUrl = URL.createObjectURL(blob);
  const durationMs = Math.max(1, Math.round(performance.now() - startTime));

  return {
    blob,
    objectUrl,
    width: settings.width,
    height: settings.height,
    sizeBytes: blob.size,
    format: settings.format,
    durationMs,
    filename: buildOutputFilename(source.name, settings.width, settings.height, settings.format),
  };
}
