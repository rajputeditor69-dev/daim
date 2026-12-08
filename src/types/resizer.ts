export type OutputFormat = 'image/jpeg' | 'image/png' | 'image/webp';

export type FitMode = 'contain' | 'cover' | 'fill';

export type PreviewViewMode = 'split' | 'side-by-side' | 'resized';

export interface ImageSourceInfo {
  file: File;
  name: string;
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  objectUrl: string;
}

export interface ResizeSettings {
  width: number;
  height: number;
  lockAspectRatio: boolean;
  scalePercent: number;
  fitMode: FitMode;
  format: OutputFormat;
  quality: number; // 1 to 100
  backgroundColor: string; // 'transparent' or hex like '#ffffff'
}

export interface ResizeResult {
  blob: Blob;
  objectUrl: string;
  width: number;
  height: number;
  sizeBytes: number;
  format: OutputFormat;
  durationMs: number;
  filename: string;
}

export interface PresetSize {
  id: string;
  label: string;
  category: string;
  width: number;
  height: number;
}
