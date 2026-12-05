import { encodeQrCode, renderQrToSvg } from './qrEncoder';
import type { QrMatrix } from './qrEncoder';

export interface AuthCardData {
  projectId: string;
  assetId: string;
  filename: string;
  fileFormat: string;
  sha256Hex: string;
  byteLength: number;
  creatorDisplayName?: string;
  creatorDeclaration: string;
  publicKeyFingerprint?: string;
  signatureState: 'signature-valid' | 'signature-invalid' | 'manifest-unsigned' | 'manifest-missing';
  previewDataUrl?: string;
  verificationInstructions?: string;
}

export interface GeneratedAuthCard {
  qrPayload: string;
  qrMatrix: QrMatrix;
  qrSvg: string;
  verificationInstructions: string;
}

export const CHM_MPM_VERIFIER_BASE_URL = 'https://multiple-purpose-modules.certified-handmade.com/';

export interface ParsedQrVerificationHash {
  version: string;
  projectId: string;
  assetId: string;
  /** Full 64-char SHA-256 hex (preferred) or legacy 32-char prefix */
  sha256: string;
  /** Backward-compatible alias for the digest prefix */
  sha256Prefix: string;
  isFullDigest: boolean;
  byteLength: number;
  publicKeyFingerprint?: string;
}

export type QrMatchOutcome = 'match-confirmed' | 'mismatch-detected' | 'not-yet-verified';

export interface QrEvaluationResult {
  outcome: QrMatchOutcome;
  digestMatched: boolean;
  byteLengthMatched: boolean;
  usedFullDigest: boolean;
  signatureVerified: false;
  publicKeyAuthenticated: false;
  reason: string;
}

/**
 * Builds a compact, self-contained, 100% local-first URL-fragment payload for the QR code.
 * Smartphones open the verifier directly, while the `#ucap=...` fragment is NEVER sent to any server.
 * Encodes the full 64-character SHA-256 digest whenever available.
 */
export function buildLocalVerificationQrPayload(data: AuthCardData): string {
  const params = new URLSearchParams();
  params.set('ucap', '1');
  params.set('p', data.projectId.slice(0, 24));
  params.set('a', data.assetId.slice(0, 24));
  params.set('h', data.sha256Hex.trim().toLowerCase().slice(0, 64));
  params.set('b', String(data.byteLength));
  if (data.publicKeyFingerprint) {
    params.set('k', data.publicKeyFingerprint.slice(0, 20));
  }
  return `${CHM_MPM_VERIFIER_BASE_URL}#${params.toString()}`;
}

/**
 * Parses and validates a `#ucap=1&p=...&a=...&h=...&b=...` URL fragment locally in the browser.
 * Supports both full 64-hex SHA-256 digests and legacy 32-hex prefixes.
 */
export function parseLocalVerificationUrlHash(hash: string): ParsedQrVerificationHash | null {
  const cleaned = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!cleaned || !cleaned.includes('ucap=')) return null;
  const params = new URLSearchParams(cleaned);
  const version = params.get('ucap')?.trim();
  const projectId = params.get('p')?.trim();
  const assetId = params.get('a')?.trim();
  const rawHash = params.get('h')?.trim().toLowerCase();
  const rawBytes = params.get('b')?.trim();
  if (!version || version !== '1' || !projectId || !assetId || !rawHash) return null;
  // Require valid hex of at least 16 chars (legacy 32 or full 64) and at most 64 chars
  if (!/^[0-9a-f]{16,64}$/.test(rawHash)) return null;
  const byteLength = rawBytes ? Number(rawBytes) : 0;
  if (!Number.isFinite(byteLength) || byteLength < 0 || !Number.isInteger(byteLength)) return null;
  const keyFp = params.get('k')?.trim() || undefined;
  return {
    version,
    projectId,
    assetId,
    sha256: rawHash,
    sha256Prefix: rawHash.slice(0, 32),
    isFullDigest: rawHash.length === 64,
    byteLength,
    publicKeyFingerprint: keyFp,
  };
}

/**
 * Evaluates a parsed QR payload against a locally hashed file.
 * Epistemic guarantee: a QR match only confirms file hash & byte-length equality —
 * it is NOT a verified digital signature and does NOT authenticate creator identity.
 */
export function evaluateQrAgainstLocalFile(
  qr: ParsedQrVerificationHash,
  localFile?: { sha256Hex?: string; byteLength: number } | null,
): QrEvaluationResult {
  if (!localFile || !localFile.sha256Hex) {
    return {
      outcome: 'not-yet-verified',
      digestMatched: false,
      byteLengthMatched: false,
      usedFullDigest: qr.isFullDigest,
      signatureVerified: false,
      publicKeyAuthenticated: false,
      reason: 'Load the original file locally to compare its SHA-256 digest and byte size against this QR record.',
    };
  }

  const localHex = localFile.sha256Hex.trim().toLowerCase();
  const digestMatched = qr.isFullDigest
    ? localHex === qr.sha256
    : localHex.startsWith(qr.sha256);
  const byteLengthMatched = qr.byteLength === 0 || localFile.byteLength === qr.byteLength;

  if (digestMatched && byteLengthMatched) {
    return {
      outcome: 'match-confirmed',
      digestMatched: true,
      byteLengthMatched: true,
      usedFullDigest: qr.isFullDigest,
      signatureVerified: false,
      publicKeyAuthenticated: false,
      reason: qr.isFullDigest
        ? 'Full SHA-256 digest and file size match the QR record. Note: QR matching checks file integrity only — it is not a digital signature.'
        : 'Legacy 32-character SHA-256 prefix and file size match the QR record. For full cryptographic verification, load the signed .chmproj.json manifest.',
    };
  }

  return {
    outcome: 'mismatch-detected',
    digestMatched,
    byteLengthMatched,
    usedFullDigest: qr.isFullDigest,
    signatureVerified: false,
    publicKeyAuthenticated: false,
    reason: !digestMatched
      ? 'The local file SHA-256 digest does not match this QR record (file may have been modified or is a different file).'
      : 'The local file size does not match the byte length recorded in this QR payload.',
  };
}

export function generateAuthCardArtifacts(data: AuthCardData): GeneratedAuthCard {
  const qrPayload = buildLocalVerificationQrPayload(data);
  const qrMatrix = encodeQrCode(qrPayload);
  const qrSvg = renderQrToSvg(qrMatrix, 180);
  const verificationInstructions =
    data.verificationInstructions ??
    'Verify locally in CHM-MPM: open the original unmodified file and its .chmproj.json manifest. Compare the SHA-256 digest and Ed25519 signature offline. No upload or central server required.';
  return {
    qrPayload,
    qrMatrix,
    qrSvg,
    verificationInstructions,
  };
}

/**
 * Renders an optional downloadable PNG Authentication Card on an offscreen HTMLCanvasElement.
 * Original 3D model / media files are NEVER modified.
 */
export async function renderAuthCardToPngDataUrl(
  data: AuthCardData,
  artifacts: GeneratedAuthCard,
): Promise<string> {
  const width = 960;
  const height = 540;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  // Background
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, '#07142b');
  grad.addColorStop(1, '#0f2347');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Outer border
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(16, 16, width - 32, height - 32);

  // Header
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 14px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText('CERTIFIED HANDMADE • UCAP ASSET AUTHENTICATION CARD', 40, 52);

  ctx.fillStyle = '#ebf4ff';
  ctx.font = 'bold 24px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText(data.filename.slice(0, 42), 40, 86);

  // Preview image box (left side)
  const previewX = 40;
  const previewY = 110;
  const previewW = 360;
  const previewH = 270;
  ctx.fillStyle = '#0b1936';
  ctx.fillRect(previewX, previewY, previewW, previewH);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.3)';
  ctx.strokeRect(previewX, previewY, previewW, previewH);

  if (data.previewDataUrl) {
    await new Promise<void>((resolve) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(previewW / img.width, previewH / img.height);
        const dw = img.width * scale;
        const dh = img.height * scale;
        ctx.drawImage(
          img,
          previewX + (previewW - dw) / 2,
          previewY + (previewH - dh) / 2,
          dw,
          dh,
        );
        resolve();
      };
      img.onerror = () => resolve();
      img.src = data.previewDataUrl!;
    });
  } else {
    ctx.fillStyle = '#7da0d4';
    ctx.font = '14px ui-monospace, monospace';
    ctx.fillText(`[${data.fileFormat} Preview Not Captured]`, previewX + 48, previewY + 140);
  }

  // Right column metadata
  const colX = 428;
  let y = 128;
  const drawField = (label: string, value: string, mono = false) => {
    ctx.fillStyle = '#7da0d4';
    ctx.font = 'bold 11px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(label.toUpperCase(), colX, y);
    y += 18;
    ctx.fillStyle = '#ebf4ff';
    ctx.font = mono ? '12px ui-monospace, monospace' : '14px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(value.slice(0, 48), colX, y);
    y += 26;
  };

  drawField('Project ID', data.projectId, true);
  drawField('Asset ID', data.assetId, true);
  drawField('SHA-256 Digest (prefix)', `${data.sha256Hex.slice(0, 32)}…`, true);
  drawField(
    'Creator Declaration (Self-Declared)',
    `${data.creatorDisplayName ? `${data.creatorDisplayName} — ` : ''}${data.creatorDeclaration}`,
  );
  drawField(
    'Manifest Signature State',
    data.signatureState === 'signature-valid'
      ? `Ed25519 Valid (${data.publicKeyFingerprint ?? 'Key Unverified'})`
      : data.signatureState,
    true,
  );

  // QR code (bottom right)
  const qrSize = 152;
  const qrX = width - qrSize - 44;
  const qrY = height - qrSize - 44;
  const { qrMatrix } = artifacts;
  const quiet = 2;
  const modCount = qrMatrix.size + quiet * 2;
  const cell = qrSize / modCount;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(qrX, qrY, qrSize, qrSize);
  ctx.fillStyle = '#0b1d3a';
  for (let r = 0; r < qrMatrix.size; r++) {
    for (let c = 0; c < qrMatrix.size; c++) {
      if (qrMatrix.modules[r * qrMatrix.size + c]) {
        ctx.fillRect(qrX + (c + quiet) * cell, qrY + (r + quiet) * cell, Math.ceil(cell), Math.ceil(cell));
      }
    }
  }

  // Verification instructions & epistemic disclaimer (bottom left)
  ctx.fillStyle = '#b7d0f5';
  ctx.font = '12px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText(
    'Local-First Verification: Open original file + .chmproj.json offline in CHM-MPM.',
    40,
    430,
  );
  ctx.fillStyle = '#94a3b8';
  ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText(
    'Note: Cryptographic hashes & signatures verify file integrity and key-holder declarations —',
    40,
    458,
  );
  ctx.fillText(
    'they do NOT mathematically prove human authorship or that AI was never used.',
    40,
    475,
  );
  ctx.fillText('Original asset file is unmodified. No blockchain • No upload required.', 40, 502);

  return canvas.toDataURL('image/png');
}
