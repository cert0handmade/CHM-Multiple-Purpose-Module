import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  AlertTriangle,
  Box,
  Camera,
  Layers,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  Sun,
} from 'lucide-react';
import {
  inspectGltfBytes,
  inspectGltfJson,
  REMOTE_URI_PATTERN,
} from '../3d/gltfInspector';
import type { GltfInspectionReport } from '../3d/gltfInspector';
import { MPM_RESOURCE_BUDGET } from '../core/resourceBudget';
import {
  detectBrowserDevicePolicy,
  shouldCullSubMesh,
  type PerformanceTier,
} from '../core/deviceProfiler';
import type { SniffedMediaInfo } from '../core/types';

export interface ModelStats {
  meshes: number;
  triangles: number;
  vertices: number;
  materials: string[];
  textures: number;
  dimensions: [number, number, number];
  animations: string[];
  gltfVersion: string;
  byteLength: number;
  culledMeshes?: number;
  performanceTier?: PerformanceTier;
}

interface Model3DViewerProps {
  file: Blob;
  sniffed: SniffedMediaInfo;
  lowPowerMode: boolean;
  lang?: 'ja' | 'en';
  onInspected?: (report: GltfInspectionReport, runtimeStats?: ModelStats) => void;
  onCapturePreview?: (pngDataUrl: string) => void;
}

/**
 * Pre-flight GLB / glTF JSON structural & remote-URI validator
 * executed BEFORE uploading anything to WebGL.
 * Retained as a backward-compatible wrapper around inspectGltfJson.
 */
export function preflightValidateGltfJson(
  json: Record<string, unknown>,
): { ok: boolean; error?: string; blockedUris: string[] } {
  const report = inspectGltfJson(json, { format: 'GLTF', byteLength: 0 });
  return {
    ok: report.ok,
    error: report.error,
    blockedUris: report.blockedRemoteUris,
  };
}

export function Model3DViewer({
  file,
  sniffed,
  lowPowerMode,
  lang = 'en',
  onInspected,
  onCapturePreview,
}: Model3DViewerProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [stats, setStats] = useState<ModelStats | null>(null);
  const [inspection, setInspection] = useState<GltfInspectionReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [wireframe, setWireframe] = useState(false);
  const [lightPreset, setLightPreset] = useState<'studio' | 'daylight' | 'flat'>('studio');
  const [bgPreset, setBgPreset] = useState<'dark' | 'light' | 'slate'>('slate');
  const [animPlaying, setAnimPlaying] = useState(false);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const renderOnceRef = useRef<(() => void) | null>(null);
  const resetCamRef = useRef<(() => void) | null>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const captureRef = useRef<(() => string | null) | null>(null);

  useEffect(() => {
    if (!sceneRef.current) return;
    sceneRef.current.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if ('wireframe' in m) {
            (m as THREE.MeshStandardMaterial).wireframe = wireframe;
          }
        }
      }
    });
    renderOnceRef.current?.();
  }, [wireframe]);

  useEffect(() => {
    if (!sceneRef.current) return;
    const hex = bgPreset === 'dark' ? 0x0b1220 : bgPreset === 'light' ? 0xf1f5f9 : 0x1e293b;
    sceneRef.current.background = new THREE.Color(hex);
    renderOnceRef.current?.();
  }, [bgPreset]);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setStats(null);
    setAnimPlaying(false);

    const mount = mountRef.current;
    if (!mount) return;

    const maxBytes = lowPowerMode
      ? MPM_RESOURCE_BUDGET.model3dMaxFileBytesMobile
      : MPM_RESOURCE_BUDGET.model3dMaxFileBytesDesktop;

    if (file.size > maxBytes) {
      setError(`3D model exceeds safe limit (${Math.round(maxBytes / 1048576)} MiB). SHA-256 hashing remains available.`);
      return;
    }

    let renderer: THREE.WebGLRenderer | null = null;
    let controls: OrbitControls | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let onResizeRef: (() => void) | null = null;
    let onContextLostRef: ((e: Event) => void) | null = null;
    let rafId = 0;

    async function init() {
      const arrayBuffer = await file.arrayBuffer();
      if (cancelled) return;

      // Defensive pre-flight GLB / glTF structural, size, and URI validation
      const report = inspectGltfBytes(arrayBuffer, {
        mimeType: sniffed.detectedMime,
        lowPowerMode,
      });
      setInspection(report);
      onInspected?.(report);

      if (!report.ok) {
        setError(report.error ?? '3D model failed security or resource validation.');
        return;
      }

      if (report.missingExternalResources.length > 0) {
        setError(
          `This standalone .gltf references external local files (${report.missingExternalResources.slice(0, 3).join(', ')}). External resource loading is disabled for local-only security. Export a self-contained .glb file for 3D preview; SHA-256 verification and metadata inspection remain available.`,
        );
        return;
      }

      if (!mount || cancelled) return;

      const devicePolicy = detectBrowserDevicePolicy();
      const effectiveLowPower = lowPowerMode || devicePolicy.tier >= 2;

      if (!devicePolicy.enableWebGL) {
        setError(
          lang === 'ja'
            ? '超軽量モード（Tier 3）を自動適用しました。WebGLを起動せず静的情報のみ表示します（SHA-256検証は引き続き利用できます）。'
            : 'Ultra-Safe Static Mode (Tier 3) auto-enabled to protect low-spec GPU. SHA-256 verification remains available.',
        );
        return;
      }

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x1e293b);
      sceneRef.current = scene;

      const camera = new THREE.PerspectiveCamera(
        45,
        Math.max(1, mount.clientWidth) / Math.max(1, mount.clientHeight),
        0.01,
        1000,
      );

      try {
        renderer = new THREE.WebGLRenderer({
          antialias: devicePolicy.enableAntialias && !effectiveLowPower,
          powerPreference: effectiveLowPower ? 'low-power' : 'default',
        });
      } catch {
        setError('WebGL is unavailable in this browser/device.');
        return;
      }

      renderer.setPixelRatio(
        Math.min(window.devicePixelRatio || 1, effectiveLowPower ? 1 : devicePolicy.maxDpr),
      );
      renderer.setSize(mount.clientWidth, mount.clientHeight);
      mount.innerHTML = '';
      mount.appendChild(renderer.domElement);

      const onContextLost = (e: Event) => {
        e.preventDefault();
        setError('WebGL context lost (GPU memory limit reached). Reload or enable Low-Power Mode.');
      };
      renderer.domElement.addEventListener('webglcontextlost', onContextLost);

      // Procedural local lights only (ZERO remote HDRI fetches)
      const amb = new THREE.AmbientLight(0xffffff, lightPreset === 'flat' ? 2.0 : 0.75);
      const dir1 = new THREE.DirectionalLight(0xffffff, lightPreset === 'daylight' ? 1.8 : 1.2);
      dir1.position.set(4, 8, 6);
      const dir2 = new THREE.DirectionalLight(0x93c5fd, 0.55);
      dir2.position.set(-5, -3, -4);
      scene.add(amb, dir1, dir2);

      controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = !lowPowerMode;

      const renderOnce = () => {
        if (!renderer) return;
        renderer.render(scene, camera);
      };
      renderOnceRef.current = renderOnce;
      captureRef.current = () => {
        if (!renderer) return null;
        renderer.render(scene, camera);
        try {
          return renderer.domElement.toDataURL('image/png');
        } catch {
          return null;
        }
      };
      controls.addEventListener('change', renderOnce);

      // Hard-block ANY external network or relative file URI in THREE.LoadingManager
      const manager = new THREE.LoadingManager();
      manager.setURLModifier((url) => {
        const trimmed = url.trim();
        if (REMOTE_URI_PATTERN.test(trimmed)) {
          throw new Error(`SECURITY_BLOCKED: Remote 3D resource fetch blocked (${trimmed})`);
        }
        if (!/^data:/i.test(trimmed) && !/^blob:/i.test(trimmed)) {
          throw new Error(`SECURITY_BLOCKED: External local 3D resource fetch disabled (${trimmed})`);
        }
        return trimmed;
      });

      const loader = new GLTFLoader(manager);
      loader.parse(
        arrayBuffer,
        '',
        (gltf) => {
          if (cancelled) return;
          let meshes = 0;
          let triangles = 0;
          let vertices = 0;
          const matNames = new Set<string>();
          const texSet = new Set<THREE.Texture>();

          gltf.scene.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh) {
              meshes++;
              const mesh = obj as THREE.Mesh;
              const geom = mesh.geometry;
              if (geom.index) {
                triangles += Math.floor(geom.index.count / 3);
              } else if (geom.attributes.position) {
                triangles += Math.floor(geom.attributes.position.count / 3);
              }
              if (geom.attributes.position) {
                vertices += geom.attributes.position.count;
              }
              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              for (const m of mats) {
                matNames.add(m.name || m.type);
                const std = m as THREE.MeshStandardMaterial;
                if (std.map) texSet.add(std.map);
                if (std.normalMap) texSet.add(std.normalMap);
                if (std.roughnessMap) texSet.add(std.roughnessMap);
              }
            }
          });

          if (triangles > MPM_RESOURCE_BUDGET.model3dMaxTriangles) {
            setError(
              `Model triangle count (${triangles.toLocaleString()}) exceeds safe GPU limit (${MPM_RESOURCE_BUDGET.model3dMaxTriangles.toLocaleString()}).`,
            );
            return;
          }

          scene.add(gltf.scene);

          // Fit camera to bounding box
          const box = new THREE.Box3().setFromObject(gltf.scene);
          const size = box.getSize(new THREE.Vector3());
          const center = box.getCenter(new THREE.Vector3());
          const maxDim = Math.max(size.x, size.y, size.z, 0.001);
          const rootSphere = box.getBoundingSphere(new THREE.Sphere());
          const rootRadius = Math.max(rootSphere.radius, 0.001);

          // Auto-culling & material downgrade for low-spec tiers
          let culledMeshes = 0;
          const runtimePolicy = detectBrowserDevicePolicy(triangles);
          if (
            runtimePolicy.smallMeshCullRatio > 0 ||
            runtimePolicy.forceBackfaceCulling ||
            runtimePolicy.downgradeToLambert
          ) {
            const meshBox = new THREE.Box3();
            const meshSphere = new THREE.Sphere();
            gltf.scene.traverse((obj) => {
              if (!(obj as THREE.Mesh).isMesh) return;
              const mesh = obj as THREE.Mesh;
              mesh.frustumCulled = true;

              if (runtimePolicy.smallMeshCullRatio > 0) {
                meshBox.setFromObject(mesh);
                meshBox.getBoundingSphere(meshSphere);
                if (shouldCullSubMesh(meshSphere.radius, rootRadius, runtimePolicy)) {
                  mesh.visible = false;
                  culledMeshes++;
                  return;
                }
              }

              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              const nextMats = mats.map((m) => {
                if (runtimePolicy.forceBackfaceCulling) {
                  m.side = THREE.FrontSide;
                }
                if (
                  runtimePolicy.downgradeToLambert &&
                  m instanceof THREE.MeshStandardMaterial
                ) {
                  const lambert = new THREE.MeshLambertMaterial({
                    color: m.color.clone(),
                    map: m.map,
                    transparent: m.transparent,
                    opacity: m.opacity,
                    side: runtimePolicy.forceBackfaceCulling ? THREE.FrontSide : m.side,
                  });
                  m.dispose();
                  return lambert;
                }
                return m;
              });
              mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
            });
          }

          const fitCamera = () => {
            camera.position.set(center.x + maxDim * 1.4, center.y + maxDim * 0.9, center.z + maxDim * 1.6);
            controls?.target.copy(center);
            controls?.update();
            renderOnce();
          };
          resetCamRef.current = fitCamera;
          fitCamera();

          if (gltf.animations.length > 0) {
            const mixer = new THREE.AnimationMixer(gltf.scene);
            mixer.clipAction(gltf.animations[0]).play();
            mixerRef.current = mixer;
          }

          const nextStats: ModelStats = {
            meshes,
            triangles,
            vertices,
            materials: Array.from(matNames).slice(0, 12),
            textures: texSet.size,
            dimensions: [
              Number(size.x.toFixed(2)),
              Number(size.y.toFixed(2)),
              Number(size.z.toFixed(2)),
            ],
            animations: gltf.animations.map((a, idx) => a.name || `Clip ${idx + 1}`),
            gltfVersion: report.gltfVersion,
            byteLength: file.size,
            culledMeshes,
            performanceTier: runtimePolicy.tier,
          };
          setStats(nextStats);
          onInspected?.(report, nextStats);
          const snap = captureRef.current?.();
          if (snap) {
            onCapturePreview?.(snap);
          }
        },
        (err) => {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : 'Failed to parse 3D glTF/GLB model.');
          }
        },
      );

      const onResize = () => {
        if (!mount || !renderer || cancelled) return;
        camera.aspect = Math.max(1, mount.clientWidth) / Math.max(1, mount.clientHeight);
        camera.updateProjectionMatrix();
        renderer.setSize(mount.clientWidth, mount.clientHeight);
        renderOnce();
      };
      onResizeRef = onResize;
      onContextLostRef = onContextLost;
      window.addEventListener('resize', onResize);
      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => onResize());
        resizeObserver.observe(mount);
      }
    }

    void init();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (onResizeRef) {
        window.removeEventListener('resize', onResizeRef);
      }
      if (onContextLostRef && renderer) {
        renderer.domElement.removeEventListener('webglcontextlost', onContextLostRef);
      }
      resizeObserver?.disconnect();
      controls?.dispose();
      if (sceneRef.current) {
        sceneRef.current.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            mesh.geometry?.dispose();
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of mats) {
              if (!m) continue;
              const std = m as unknown as Record<string, unknown>;
              for (const texKey of [
                'map',
                'normalMap',
                'roughnessMap',
                'metalnessMap',
                'emissiveMap',
                'aoMap',
                'alphaMap',
                'bumpMap',
              ]) {
                const tex = std[texKey];
                if (tex && typeof (tex as THREE.Texture).dispose === 'function') {
                  (tex as THREE.Texture).dispose();
                }
              }
              m.dispose();
            }
          }
        });
      }
      renderer?.dispose();
      renderer?.forceContextLoss();
      if (renderer && renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
      sceneRef.current = null;
      mixerRef.current = null;
    };
  }, [file, sniffed.detectedMime, lowPowerMode, lightPreset]);

  // Animation loop runs ONLY when user explicitly plays an animation clip (on-demand rendering otherwise)
  useEffect(() => {
    if (!animPlaying || !mixerRef.current) return;
    let rafId = 0;
    const clock = new THREE.Clock();
    const tick = () => {
      mixerRef.current?.update(clock.getDelta());
      renderOnceRef.current?.();
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [animPlaying]);

  if (error) {
    return (
      <div
        role="alert"
        className="flex flex-col items-center justify-center gap-3 rounded-2xl border p-8 text-center"
        style={{
          background: 'var(--ga-error-bg)',
          borderColor: 'var(--ga-error-border)',
          color: 'var(--ga-error-text)',
        }}
      >
        <ShieldAlert className="h-8 w-8" />
        <p className="text-sm font-semibold">
          {lang === 'ja'
            ? '3Dモデルビューアー セキュリティ / リソースガード'
            : '3D Model Viewer Security / Resource Guard'}
        </p>
        <p className="max-w-md text-xs opacity-90">{error}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 ga-surface">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setWireframe((w) => !w)}
            className={`ga-btn-chip ${wireframe ? 'ga-btn-chip-active' : ''}`}
          >
            <Layers className="h-3.5 w-3.5" /> {lang === 'ja' ? 'ワイヤーフレーム' : 'Wireframe'}
          </button>
          <button
            type="button"
            onClick={() => resetCamRef.current?.()}
            className="ga-btn-chip"
          >
            <RotateCcw className="h-3.5 w-3.5" /> {lang === 'ja' ? '視点リセット' : 'Reset Camera'}
          </button>
          <label className="inline-flex items-center gap-1 text-xs ga-text-muted">
            <Sun className="h-3.5 w-3.5" />
            <select
              value={lightPreset}
              onChange={(e) => setLightPreset(e.target.value as 'studio' | 'daylight' | 'flat')}
              className="rounded-lg border px-1.5 py-1 text-xs ga-input"
              aria-label={lang === 'ja' ? '照明プリセット' : 'Lighting preset'}
            >
              <option value="studio">{lang === 'ja' ? 'スタジオ' : 'Studio'}</option>
              <option value="daylight">{lang === 'ja' ? '昼光' : 'Daylight'}</option>
              <option value="flat">{lang === 'ja' ? 'フラット' : 'Flat'}</option>
            </select>
          </label>
          <select
            value={bgPreset}
            onChange={(e) => setBgPreset(e.target.value as 'dark' | 'light' | 'slate')}
            className="rounded-lg border px-1.5 py-1 text-xs ga-input"
            aria-label={lang === 'ja' ? '背景プリセット' : 'Background preset'}
          >
            <option value="slate">{lang === 'ja' ? 'スレート背景' : 'Slate BG'}</option>
            <option value="dark">{lang === 'ja' ? 'ダーク背景' : 'Dark BG'}</option>
            <option value="light">{lang === 'ja' ? 'ライト背景' : 'Light BG'}</option>
          </select>
          {stats && stats.animations.length > 0 && (
            <button
              type="button"
              onClick={() => setAnimPlaying((p) => !p)}
              className="ga-btn-chip ga-btn-chip-active"
            >
              {animPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {animPlaying ? 'Pause Anim' : 'Play Anim'}
            </button>
          )}
          {onCapturePreview && stats && (
            <button
              type="button"
              onClick={() => {
                const snap = captureRef.current?.();
                if (snap) onCapturePreview(snap);
              }}
              className="ga-btn-chip"
            >
              <Camera className="h-3.5 w-3.5" /> Capture Preview
            </button>
          )}
        </div>
        <span className="inline-flex items-center gap-1 text-xs font-mono ga-text-muted">
          <Box className="h-3.5 w-3.5" /> Local-Only • External URIs Blocked
        </span>
      </div>

      <div
        ref={mountRef}
        className="h-[360px] w-full overflow-hidden rounded-2xl border sm:h-[440px]"
        style={{ borderColor: 'var(--ga-border)' }}
        aria-label={`Interactive 3D viewport for ${sniffed.sanitizedFilename}`}
      />

      {stats && (
        <div className="grid grid-cols-2 gap-2 rounded-xl border p-3 text-xs sm:grid-cols-4 lg:grid-cols-8 ga-surface">
          <div>
            <div className="ga-text-muted">Meshes</div>
            <div className="font-mono font-semibold">{stats.meshes}</div>
          </div>
          <div>
            <div className="ga-text-muted">Triangles</div>
            <div className="font-mono font-semibold">{stats.triangles.toLocaleString()}</div>
          </div>
          <div>
            <div className="ga-text-muted">Materials</div>
            <div className="font-mono font-semibold">{stats.materials.length}</div>
          </div>
          <div>
            <div className="ga-text-muted">Textures</div>
            <div className="font-mono font-semibold">{stats.textures}</div>
          </div>
          <div>
            <div className="ga-text-muted">Animations</div>
            <div className="font-mono font-semibold">{stats.animations.length}</div>
          </div>
          <div>
            <div className="ga-text-muted">Bounds (m)</div>
            <div className="font-mono">{stats.dimensions.join(' × ')}</div>
          </div>
          <div>
            <div className="ga-text-muted">glTF Ver</div>
            <div className="font-mono font-semibold">{stats.gltfVersion}</div>
          </div>
          <div>
            <div className="ga-text-muted">File Size</div>
            <div className="font-mono">{(stats.byteLength / 1048576).toFixed(2)} MiB</div>
          </div>
        </div>
      )}

      {inspection &&
        (inspection.untrustedEmbeddedMetadata.generator ||
          inspection.untrustedEmbeddedMetadata.copyright) && (
          <div
            className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border px-3 py-2 text-xs"
            style={{
              background: 'var(--ga-warning-bg)',
              borderColor: 'var(--ga-warning-border)',
              color: 'var(--ga-warning-text)',
            }}
          >
            <span className="inline-flex items-center gap-1 font-semibold">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              Untrusted Embedded Metadata (never proof of authorship):
            </span>
            {inspection.untrustedEmbeddedMetadata.generator && (
              <span className="font-mono">
                Generator: {inspection.untrustedEmbeddedMetadata.generator}
              </span>
            )}
            {inspection.untrustedEmbeddedMetadata.copyright && (
              <span className="font-mono">
                Copyright: {inspection.untrustedEmbeddedMetadata.copyright}
              </span>
            )}
          </div>
        )}
    </div>
  );
}
