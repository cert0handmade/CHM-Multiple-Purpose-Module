/**
 * CHM Core Signer Bridge (postMessage v1.0.0)
 *
 * Allows CHM-MPM to request Ed25519 manifest signatures from CHM Core
 * (https://www.certified-handmade.com/sign-request) WITHOUT ever exposing
 * private keys or uploading heavy media files.
 *
 * Security invariants:
 * - Strict event.origin validation against allowed Core origin
 * - Mandatory domain separation prefix: "CHM-MPM-MANIFEST1\0"
 * - Per-request UUIDv4 correlation (requestId)
 * - Automatic timeout & popup cleanup
 */

export const CHM_MPM_SIGNING_DOMAIN_PREFIX = 'CHM-MPM-MANIFEST1\0' as const;
export const DEFAULT_CHM_CORE_ORIGIN = 'https://www.certified-handmade.com';
export const DEFAULT_CHM_CORE_SIGN_PATH = '/sign-request';

export interface ChmSignDisplaySummary {
  projectTitle: string;
  assetCount: number;
  mediaTypes: Array<'art' | 'gif' | 'audio' | 'video' | '3d' | 'other'>;
  rootAssetSha256Short: string;
}

export interface ChmSignRequestMessage {
  type: 'CHM_SIGN_REQUEST';
  contractVersion: '1.0.0';
  requestId: string;
  domainPrefix: typeof CHM_MPM_SIGNING_DOMAIN_PREFIX;
  payloadSha256Hex: string;
  signingBytesBase64Url: string;
  displaySummary: ChmSignDisplaySummary;
}

export interface ChmSignResponseMessage {
  type: 'CHM_SIGN_RESPONSE';
  requestId: string;
  status: 'approved' | 'rejected' | 'error';
  publicKeyHex?: string;
  fingerprintShort?: string;
  signatureHex?: string;
  errorDetail?: string;
}

export interface CoreSignerBridgeOptions {
  coreOrigin?: string;
  signPath?: string;
  timeoutMs?: number;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/**
 * Prepends the mandatory domain separation prefix ("CHM-MPM-MANIFEST1\0")
 * to canonical JCS manifest bytes to prevent cross-protocol signature reuse.
 */
export function buildMpmSigningBytes(canonicalManifestBytes: Uint8Array): Uint8Array {
  const prefixBytes = new TextEncoder().encode(CHM_MPM_SIGNING_DOMAIN_PREFIX);
  const combined = new Uint8Array(prefixBytes.length + canonicalManifestBytes.length);
  combined.set(prefixBytes, 0);
  combined.set(canonicalManifestBytes, prefixBytes.length);
  return combined;
}

/**
 * Validates that an incoming postMessage event is a legitimate response
 * from the expected CHM Core origin with a matching requestId.
 */
export function validateSignResponseEvent(
  eventOrigin: string,
  data: unknown,
  expectedCoreOrigin: string,
  expectedRequestId: string,
): ChmSignResponseMessage | null {
  if (eventOrigin !== expectedCoreOrigin) return null;
  if (!data || typeof data !== 'object') return null;

  const msg = data as Record<string, unknown>;
  if (msg.type !== 'CHM_SIGN_RESPONSE') return null;
  if (msg.requestId !== expectedRequestId) return null;
  if (msg.status !== 'approved' && msg.status !== 'rejected' && msg.status !== 'error') {
    return null;
  }

  if (msg.status === 'approved') {
    if (
      typeof msg.publicKeyHex !== 'string' ||
      !/^[0-9a-f]{64}$/i.test(msg.publicKeyHex) ||
      typeof msg.signatureHex !== 'string' ||
      !/^[0-9a-f]{128}$/i.test(msg.signatureHex)
    ) {
      return null;
    }
  }

  return msg as unknown as ChmSignResponseMessage;
}

/**
 * Opens CHM Core's lightweight /sign-request popup and requests an Ed25519
 * signature for the given canonical manifest payload.
 */
export function requestCoreManifestSignature(
  params: {
    canonicalManifestBytes: Uint8Array;
    payloadSha256Hex: string;
    displaySummary: ChmSignDisplaySummary;
  },
  options: CoreSignerBridgeOptions = {},
): Promise<ChmSignResponseMessage> {
  const coreOrigin = options.coreOrigin ?? DEFAULT_CHM_CORE_ORIGIN;
  const signPath = options.signPath ?? DEFAULT_CHM_CORE_SIGN_PATH;
  const timeoutMs = options.timeoutMs ?? 120_000;

  return new Promise((resolve) => {
    const requestId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

    const popupUrl = `${coreOrigin}${signPath}`;
    const popup = window.open(
      popupUrl,
      'chm-core-signer',
      'popup,width=480,height=640,noopener=no',
    );

    if (!popup) {
      resolve({
        type: 'CHM_SIGN_RESPONSE',
        requestId,
        status: 'error',
        errorDetail:
          'ポップアップがブロックされました。ブラウザのポップアップ許可をオンにするか、オフライン証明書ファイルを手動でCoreに渡してください。',
      });
      return;
    }

    const signingBytes = buildMpmSigningBytes(params.canonicalManifestBytes);
    const requestPayload: ChmSignRequestMessage = {
      type: 'CHM_SIGN_REQUEST',
      contractVersion: '1.0.0',
      requestId,
      domainPrefix: CHM_MPM_SIGNING_DOMAIN_PREFIX,
      payloadSha256Hex: params.payloadSha256Hex,
      signingBytesBase64Url: bytesToBase64Url(signingBytes),
      displaySummary: params.displaySummary,
    };

    let settled = false;
    let requestSent = false;

    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      window.clearTimeout(timer);
      window.clearInterval(closedWatcher);
    };

    const finish = (response: ChmSignResponseMessage) => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        if (!popup.closed) popup.close();
      } catch {
        // Ignore cross-origin close errors
      }
      resolve(response);
    };

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== coreOrigin) return;
      const data = event.data as Record<string, unknown> | null;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'CHM_SIGNER_READY' && !requestSent) {
        requestSent = true;
        popup.postMessage(requestPayload, coreOrigin);
        return;
      }

      const validated = validateSignResponseEvent(
        event.origin,
        data,
        coreOrigin,
        requestId,
      );
      if (validated) {
        finish(validated);
      }
    };

    window.addEventListener('message', onMessage);

    const timer = window.setTimeout(() => {
      finish({
        type: 'CHM_SIGN_RESPONSE',
        requestId,
        status: 'error',
        errorDetail: '本人確認ウィンドウがタイムアウトしました。もう一度お試しください。',
      });
    }, timeoutMs);

    const closedWatcher = window.setInterval(() => {
      if (popup.closed) {
        finish({
          type: 'CHM_SIGN_RESPONSE',
          requestId,
          status: 'rejected',
          errorDetail: '本人確認ウィンドウが閉じられました。',
        });
      }
    }, 500);
  });
}
