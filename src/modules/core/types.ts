export type ViewerKind = 'photo' | 'animation' | 'video' | '3d' | 'source-only';

export interface SniffedMediaInfo {
  detectedMime: string;
  declaredMime: string;
  mimeMismatch: boolean;
  extension: string;
  sanitizedFilename: string;
  viewerKind: ViewerKind;
  isAnimated: boolean;
  byteLength: number;
  warnings: string[];
}

export interface IntegrityDigestState {
  status: 'idle' | 'hashing' | 'ready' | 'error' | 'aborted';
  progressBytes: number;
  totalBytes: number;
  sha256Hex?: string;
  error?: string;
}

export type ViewerErrorCode =
  | 'UNSUPPORTED_FORMAT'
  | 'BUDGET_EXCEEDED'
  | 'MALFORMED_MEDIA'
  | 'SECURITY_BLOCKED'
  | 'DECODE_TIMEOUT'
  | 'WEBGL_UNAVAILABLE'
  | 'CODEC_UNSUPPORTED';

export interface ViewerError {
  code: ViewerErrorCode;
  message: string;
  recoverable: boolean;
}
