import type { FitMode, OutputFormat } from '../types/resizer';

export interface WorkerResizeRequest {
  id: string;
  file: File;
  targetWidth: number;
  targetHeight: number;
  fitMode: FitMode;
  format: OutputFormat;
  quality: number;
  backgroundColor: string;
}

export interface WorkerResizeResponse {
  id: string;
  ok: boolean;
  blob?: Blob;
  width?: number;
  height?: number;
  error?: string;
}

function computePlacement(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  fitMode: FitMode
) {
  if (fitMode === 'fill') {
    return {
      sx: 0,
      sy: 0,
      sw: srcW,
      sh: srcH,
      dx: 0,
      dy: 0,
      dw: dstW,
      dh: dstH,
    };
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

  // contain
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

async function progressiveStepDown(
  bitmap: ImageBitmap,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dw: number,
  dh: number
): Promise<OffscreenCanvas> {
  // First extract the exact source crop region
  let currentWidth = sw;
  let currentHeight = sh;

  let currentCanvas = new OffscreenCanvas(currentWidth, currentHeight);
  const initialCtx = currentCanvas.getContext('2d');
  if (!initialCtx) {
    throw new Error('Unable to initialize offscreen 2D canvas context.');
  }
  initialCtx.imageSmoothingEnabled = true;
  initialCtx.imageSmoothingQuality = 'high';
  initialCtx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, currentWidth, currentHeight);

  // Progressive halving for sharp downscaling when shrinking more than 2x
  while (currentWidth * 0.5 > dw && currentHeight * 0.5 > dh) {
    const nextWidth = Math.max(dw, Math.floor(currentWidth * 0.5));
    const nextHeight = Math.max(dh, Math.floor(currentHeight * 0.5));
    const nextCanvas = new OffscreenCanvas(nextWidth, nextHeight);
    const nextCtx = nextCanvas.getContext('2d');
    if (!nextCtx) {
      throw new Error('Unable to allocate intermediate resampling canvas.');
    }
    nextCtx.imageSmoothingEnabled = true;
    nextCtx.imageSmoothingQuality = 'high';
    nextCtx.drawImage(currentCanvas, 0, 0, currentWidth, currentHeight, 0, 0, nextWidth, nextHeight);
    currentCanvas = nextCanvas;
    currentWidth = nextWidth;
    currentHeight = nextHeight;
  }

  return currentCanvas;
}

self.onmessage = async (event: MessageEvent<WorkerResizeRequest>) => {
  const payload = event.data;
  const { id, file, targetWidth, targetHeight, fitMode, format, quality, backgroundColor } = payload;

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const placement = computePlacement(
      bitmap.width,
      bitmap.height,
      targetWidth,
      targetHeight,
      fitMode
    );

    const resampledSource = await progressiveStepDown(
      bitmap,
      placement.sx,
      placement.sy,
      placement.sw,
      placement.sh,
      placement.dw,
      placement.dh
    );

    const outputCanvas = new OffscreenCanvas(targetWidth, targetHeight);
    const ctx = outputCanvas.getContext('2d');
    if (!ctx) {
      throw new Error('Unable to initialize output 2D canvas context.');
    }

    // JPEG does not support alpha transparency; default to white if transparent is set
    const effectiveBg =
      format === 'image/jpeg' && backgroundColor === 'transparent'
        ? '#ffffff'
        : backgroundColor;

    if (effectiveBg && effectiveBg !== 'transparent') {
      ctx.fillStyle = effectiveBg;
      ctx.fillRect(0, 0, targetWidth, targetHeight);
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      resampledSource,
      0,
      0,
      resampledSource.width,
      resampledSource.height,
      placement.dx,
      placement.dy,
      placement.dw,
      placement.dh
    );

    const qualityNormalized = Math.min(1, Math.max(0.01, quality / 100));
    const blob = await outputCanvas.convertToBlob({
      type: format,
      quality: format === 'image/png' ? undefined : qualityNormalized,
    });

    if (!blob || blob.size === 0) {
      throw new Error('Generated output image was empty.');
    }

    const response: WorkerResizeResponse = {
      id,
      ok: true,
      blob,
      width: targetWidth,
      height: targetHeight,
    };
    self.postMessage(response);
  } catch (err) {
    const response: WorkerResizeResponse = {
      id,
      ok: false,
      error: err instanceof Error ? err.message : 'Offscreen image processing failed.',
    };
    self.postMessage(response);
  } finally {
    if (bitmap) {
      bitmap.close();
    }
  }
};
