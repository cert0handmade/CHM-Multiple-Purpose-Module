import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Box, Layers, Pause, Play, RotateCcw, ShieldAlert, Sun } from 'lucide-react';
import { MPM_RESOURCE_BUDGET } from '../core/resourceBudget';
import type { SniffedMediaInfo } from '../core/types';

interface Model3DViewerProps {
  file: Blob;
  sniffed: SniffedMediaInfo;
  lowPowerMode: boolean;
}

interface ModelStats {
  meshes: number;
  triangles: number;
  vertices: number;
  materials: string[];
  textures: number;
  dimensions: [number, number, number];
  animations: string[];
}

const REMOTE_URI_PATTERN = /^(https?:|\/\/|ftp:|file:|ws:|wss:)/i;

/**
 * Pre-flight GLB / glTF JSON structural & remote-URI validator
 * executed BEFORE uploading anything to WebGL.
 */
export function preflightValidateGltfJson(
  json: Record<string, unknown>,
): { ok: boolean; error?: string; blockedUris: string[] } {
  const blockedUris: string[] = [];

  const checkUriList = (arr: unknown) => {
    if (!Array.isArray(arr)) return;
    for (const item of arr) {
      if (item && typeof item === 'object' && typeof (item as { uri?: unknown }).uri === 'string') {
        const uri = (item as { uri: string }).uri.trim();
        if (REMOTE_URI_PATTERN.test(uri)) {
          blockedUris.push(uri);
        }
      }
    }
  };

  checkUriList(json.buffers);
  checkUriList(json.images);

  if (blockedUris.length > 0) {
    return {
      ok: false,
      blockedUris,
      error: `Blocked ${blockedUris.length} external remote URI(s) for privacy and security. Export a self-contained .glb file instead.`,
    };
  }

  const nodes = Array.isArray(json.nodes) ? json.nodes.length : 0;
  const meshes = Array.isArray(json.meshes) ? json.meshes.length : 0;
  const images = Array.isArray(json.images) ? json.images.length : 0;

  if (nodes > MPM_RESOURCE_BUDGET.model3dMaxNodes) {
    return { ok: false, blockedUris, error: `glTF node count (${nodes}) exceeds safe limit (${MPM_RESOURCE_BUDGET.model3dMaxNodes}).` };
  }
  if (meshes > MPM_RESOURCE_BUDGET.model3dMaxMeshes) {
    return { ok: false, blockedUris, error: `glTF mesh count (${meshes}) exceeds safe limit (${MPM_RESOURCE_BUDGET.model3dMaxMeshes}).` };
  }
  if (images > MPM_RESOURCE_BUDGET.model3dMaxTextures) {
    return { ok: false, blockedUris, error: `glTF texture count (${images}) exceeds safe limit (${MPM_RESOURCE_BUDGET.model3dMaxTextures}).` };
  }

  return { ok: true, blockedUris };
}

export function Model3DViewer({ file, sniffed, lowPowerMode }: Model3DViewerProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [stats, setStats] = useState<ModelStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [wireframe, setWireframe] = useState(false);
  const [lightPreset, setLightPreset] = useState<'studio' | 'daylight' | 'flat'>('studio');
  const [bgPreset, setBgPreset] = useState<'dark' | 'light' | 'slate'>('slate');
  const [animPlaying, setAnimPlaying] = useState(false);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const renderOnceRef = useRef<(() => void) | null>(null);
  const resetCamRef = useRef<(() => void) | null>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);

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
    let rafId = 0;

    async function init() {
      const arrayBuffer = await file.arrayBuffer();
      if (cancelled) return;

      // Pre-flight GLB or glTF JSON validation
      if (sniffed.detectedMime === 'model/gltf-binary') {
        const view = new DataView(arrayBuffer);
        if (arrayBuffer.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) {
          setError('Invalid GLB binary header.');
          return;
        }
        const jsonLen = view.getUint32(12, true);
        const jsonType = view.getUint32(16, true);
        if (jsonType !== 0x4e4f534a || jsonLen > MPM_RESOURCE_BUDGET.model3dMaxJsonBytes) {
          setError('Invalid or oversized GLB JSON chunk.');
          return;
        }
        const jsonText = new TextDecoder().decode(new Uint8Array(arrayBuffer, 20, jsonLen));
        const parsed = JSON.parse(jsonText) as Record<string, unknown>;
        const check = preflightValidateGltfJson(parsed);
        if (!check.ok) {
          setError(check.error ?? 'GLB failed security validation.');
          return;
        }
      } else {
        const text = new TextDecoder().decode(arrayBuffer);
        const parsed = JSON.parse(text) as Record<string, unknown>;
        const check = preflightValidateGltfJson(parsed);
        if (!check.ok) {
          setError(check.error ?? 'glTF failed security validation.');
          return;
        }
      }

      if (!mount || cancelled) return;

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
          antialias: !lowPowerMode,
          powerPreference: lowPowerMode ? 'low-power' : 'default',
        });
      } catch {
        setError('WebGL is unavailable in this browser/device.');
        return;
      }

      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, lowPowerMode ? 1 : 2));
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
      controls.addEventListener('change', renderOnce);

      // Hard-block ANY external network URI in THREE.LoadingManager
      const manager = new THREE.LoadingManager();
      manager.setURLModifier((url) => {
        if (REMOTE_URI_PATTERN.test(url.trim())) {
          throw new Error(`SECURITY_BLOCKED: Remote 3D resource fetch blocked (${url})`);
        }
        return url;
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

          setStats({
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
          });
        },
        (err) => {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : 'Failed to parse 3D glTF/GLB model.');
          }
        },
      );

      const onResize = () => {
        if (!mount || !renderer) return;
        camera.aspect = Math.max(1, mount.clientWidth) / Math.max(1, mount.clientHeight);
        camera.updateProjectionMatrix();
        renderer.setSize(mount.clientWidth, mount.clientHeight);
        renderOnce();
      };
      window.addEventListener('resize', onResize);

      return () => {
        window.removeEventListener('resize', onResize);
        renderer?.domElement.removeEventListener('webglcontextlost', onContextLost);
      };
    }

    void init();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      controls?.dispose();
      if (sceneRef.current) {
        sceneRef.current.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            mesh.geometry.dispose();
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of mats) m.dispose();
          }
        });
      }
      renderer?.dispose();
      renderer?.forceContextLoss();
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
        <p className="text-sm font-semibold">3D Model Viewer Security / Resource Guard</p>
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
            <Layers className="h-3.5 w-3.5" /> Wireframe
          </button>
          <button
            type="button"
            onClick={() => resetCamRef.current?.()}
            className="ga-btn-chip"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset Camera
          </button>
          <label className="inline-flex items-center gap-1 text-xs ga-text-muted">
            <Sun className="h-3.5 w-3.5" />
            <select
              value={lightPreset}
              onChange={(e) => setLightPreset(e.target.value as 'studio' | 'daylight' | 'flat')}
              className="rounded-lg border px-1.5 py-1 text-xs ga-input"
              aria-label="Lighting preset"
            >
              <option value="studio">Studio</option>
              <option value="daylight">Daylight</option>
              <option value="flat">Flat</option>
            </select>
          </label>
          <select
            value={bgPreset}
            onChange={(e) => setBgPreset(e.target.value as 'dark' | 'light' | 'slate')}
            className="rounded-lg border px-1.5 py-1 text-xs ga-input"
            aria-label="Background preset"
          >
            <option value="slate">Slate BG</option>
            <option value="dark">Dark BG</option>
            <option value="light">Light BG</option>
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
        </div>
        <span className="inline-flex items-center gap-1 text-xs font-mono ga-text-muted">
          <Box className="h-3.5 w-3.5" /> Remote URIs Blocked
        </span>
      </div>

      <div
        ref={mountRef}
        className="h-[440px] w-full overflow-hidden rounded-2xl border"
        style={{ borderColor: 'var(--ga-border)' }}
        aria-label={`Interactive 3D viewport for ${sniffed.sanitizedFilename}`}
      />

      {stats && (
        <div className="grid grid-cols-2 gap-2 rounded-xl border p-3 text-xs sm:grid-cols-5 ga-surface">
          <div>
            <div className="ga-text-muted">Triangles</div>
            <div className="font-mono font-semibold">{stats.triangles.toLocaleString()}</div>
          </div>
          <div>
            <div className="ga-text-muted">Vertices</div>
            <div className="font-mono font-semibold">{stats.vertices.toLocaleString()}</div>
          </div>
          <div>
            <div className="ga-text-muted">Meshes / Tex</div>
            <div className="font-mono font-semibold">
              {stats.meshes} / {stats.textures}
            </div>
          </div>
          <div>
            <div className="ga-text-muted">Bounds (m)</div>
            <div className="font-mono">{stats.dimensions.join(' × ')}</div>
          </div>
          <div>
            <div className="ga-text-muted">Materials</div>
            <div className="truncate font-mono" title={stats.materials.join(', ')}>
              {stats.materials.length > 0 ? stats.materials.join(', ') : 'Default'}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
