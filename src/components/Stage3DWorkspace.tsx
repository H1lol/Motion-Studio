import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Box, Download, RotateCcw } from 'lucide-react';
import type {
  Layer3DProps,
  MotionProject,
  StudioLayer,
  ViewportShadingMode,
} from '../engine/types';
import { isLayerActiveAtTime, resolveLayerTransformWithHierarchy } from '../engine/interpolator';
import { exportProjectToObj } from '../engine/interchange';

interface Stage3DWorkspaceProps {
  project: MotionProject;
  currentTime: number;
  selectedLayerId: string | null;
  onSelectLayer: (id: string) => void;
  onUpdateLayer3D: (
    id: string,
    patch: Partial<StudioLayer['transform']>,
    is3D?: boolean,
    threeDPatch?: Partial<Layer3DProps>,
  ) => void;
  onUpdateCameraFov?: (fov: number) => void;
}

function detectSoftwareWebGL(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      const str = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
      return /SwiftShader|llvmpipe|Softpipe|Apple Software/i.test(str);
    }
  } catch {
    return true;
  }
  return false;
}

function disposeObject3D(obj: THREE.Object3D) {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments || child instanceof THREE.Points) {
      child.geometry.dispose();
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      mats.forEach((m) => {
        if ('map' in m && m.map instanceof THREE.Texture) m.map.dispose();
        m.dispose();
      });
    }
  });
}

function createLayerCardTexture(layer: StudioLayer): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, c.width, c.height);
  if (layer.type === 'shape') {
    ctx.fillStyle = layer.fillColor && layer.fillColor !== 'transparent' ? layer.fillColor : 'rgba(139,92,246,0.18)';
    ctx.fillRect(10, 10, c.width - 20, c.height - 20);
    ctx.strokeStyle = layer.strokeColor || '#a78bfa';
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 10, c.width - 20, c.height - 20);
  } else {
    ctx.fillStyle = 'rgba(20, 18, 34, 0.86)';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = '#6d28d9';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, c.width - 8, c.height - 8);
    ctx.fillStyle = layer.fillColor || '#f5f4ff';
    ctx.font = `700 ${layer.name === 'Main Title' ? 46 : 24}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((layer.text || layer.name).slice(0, 32), c.width / 2, c.height / 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export const Stage3DWorkspace: React.FC<Stage3DWorkspaceProps> = ({
  project,
  currentTime,
  selectedLayerId,
  onSelectLayer,
  onUpdateLayer3D,
  onUpdateCameraFov,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const onSelectLayerRef = useRef(onSelectLayer);
  onSelectLayerRef.current = onSelectLayer;

  const [shadingMode, setShadingMode] = useState<ViewportShadingMode>('rendered');
  const [orbitYaw, setOrbitYaw] = useState(28);
  const [orbitPitch, setOrbitPitch] = useState(18);
  const [cameraFov, setCameraFov] = useState(project.cameraFov ?? 45);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  const selectedLayer = project.layers.find((l) => l.id === selectedLayerId) ?? project.layers[0] ?? null;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'default' });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const isSw = detectSoftwareWebGL(renderer);
    const width = Math.max(320, el.clientWidth);
    const height = Math.max(240, el.clientHeight);
    renderer.setPixelRatio(isSw ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = !isSw;

    el.innerHTML = '';
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0c0c12');

    const camera = new THREE.PerspectiveCamera(cameraFov, width / height, 0.1, 100);
    camera.position.set(3.2, 2.2, 5.2);
    camera.lookAt(0, 0.4, 0);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = false;
    controls.target.set(0, 0.4, 0);
    controls.addEventListener('change', () => {
      if (rendererRef.current && sceneRef.current && cameraRef.current) {
        rendererRef.current.render(sceneRef.current, cameraRef.current);
      }
    });

    const grid = new THREE.GridHelper(12, 12, 0x4c1d95, 0x262634);
    scene.add(grid);

    // Three-point studio lighting
    const hemi = new THREE.HemisphereLight(0xd8b4fe, 0x1e1b4b, 0.7);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xf5f3ff, 1.5);
    keyLight.position.set(4, 6, 4);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.8);
    rimLight.position.set(-4, 3, -4);
    scene.add(rimLight);

    rendererRef.current = renderer;
    sceneRef.current = scene;
    cameraRef.current = camera;
    controlsRef.current = controls;

    // Raycast click-to-select
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const onPointerDown = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(
        scene.children.filter((c) => c.userData.isLayerMesh),
        true,
      );
      const firstWithLayer = hits.find((h) => {
        let cur: THREE.Object3D | null = h.object;
        while (cur) {
          if (cur.userData.layerId) return true;
          cur = cur.parent;
        }
        return false;
      });
      if (firstWithLayer) {
        let cur: THREE.Object3D | null = firstWithLayer.object;
        while (cur && !cur.userData.layerId) cur = cur.parent;
        if (cur?.userData.layerId) {
          onSelectLayerRef.current(String(cur.userData.layerId));
        }
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);

    const onResize = () => {
      if (!el || !rendererRef.current || !cameraRef.current) return;
      const w = Math.max(320, el.clientWidth);
      const h = Math.max(240, el.clientHeight);
      cameraRef.current.aspect = w / h;
      cameraRef.current.updateProjectionMatrix();
      rendererRef.current.setSize(w, h);
      if (sceneRef.current) {
        rendererRef.current.render(sceneRef.current, cameraRef.current);
      }
    };
    window.addEventListener('resize', onResize);

    return () => {
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      controls.dispose();
      scene.children.forEach((c) => {
        if (c.userData.isLayerMesh) disposeObject3D(c);
      });
      renderer.dispose();
      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
    };
  }, []);

  // Sync camera FOV slider
  useEffect(() => {
    const cam = cameraRef.current;
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    if (!cam || !renderer || !scene) return;
    cam.fov = cameraFov;
    cam.updateProjectionMatrix();
    renderer.render(scene, cam);
  }, [cameraFov]);

  // Update orbit slider position
  useEffect(() => {
    const cam = cameraRef.current;
    const controls = controlsRef.current;
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    if (!cam || !controls || !renderer || !scene) return;
    const yawRad = (orbitYaw * Math.PI) / 180;
    const pitchRad = (orbitPitch * Math.PI) / 180;
    const dist = 6;
    cam.position.set(
      dist * Math.sin(yawRad) * Math.cos(pitchRad),
      dist * Math.sin(pitchRad) + 0.8,
      dist * Math.cos(yawRad) * Math.cos(pitchRad),
    );
    controls.target.set(0, 0.5, 0);
    controls.update();
    renderer.render(scene, cam);
  }, [orbitYaw, orbitPitch]);

  // On-demand render whenever layers, time, or shadingMode change
  useEffect(() => {
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    if (!renderer || !scene || !camera) return;

    const dynamicObjs = scene.children.filter((c) => c.userData.isLayerMesh);
    for (const obj of dynamicObjs) {
      scene.remove(obj);
      disposeObject3D(obj);
    }

    const activeLayers = project.layers.filter(
      (l) =>
        l.type !== 'audio' &&
        l.type !== 'camera' &&
        l.type !== 'light' &&
        l.type !== 'null' &&
        isLayerActiveAtTime(l, currentTime),
    );

    activeLayers.forEach((layer, idx) => {
      const t = resolveLayerTransformWithHierarchy(layer, currentTime, project.layers, project);
      const isSelected = layer.id === selectedLayer?.id;
      const td: Layer3DProps = layer.threeD ?? {
        geometryKind: layer.type === '3d' ? 'studio-rig' : 'plane',
        roughness: 0.42,
        metalness: 0.25,
        wireframe: false,
      };
      const useWireframe = shadingMode === 'wireframe' || td.wireframe;
      const baseColor = new THREE.Color(
        layer.fillColor && layer.fillColor !== 'transparent'
          ? layer.fillColor
          : layer.type === 'text'
            ? '#a78bfa'
            : '#4c1d95',
      );

      const makeMaterial = (overrideColor?: THREE.Color, cardTex?: THREE.CanvasTexture | null) => {
        if (shadingMode === 'solid') {
          return new THREE.MeshLambertMaterial({
            color: 0x94a3b8,
            wireframe: useWireframe,
            side: THREE.DoubleSide,
          });
        }
        return new THREE.MeshStandardMaterial({
          color: cardTex ? new THREE.Color('#ffffff') : (overrideColor ?? baseColor),
          map: cardTex ?? null,
          roughness: td.roughness,
          metalness: td.metalness,
          emissive: shadingMode === 'rendered' && isSelected ? new THREE.Color('#2e1065') : new THREE.Color('#000000'),
          wireframe: useWireframe,
          transparent: t.opacity < 99 || Boolean(cardTex),
          opacity: Math.max(0.25, t.opacity / 100),
          side: THREE.DoubleSide,
        });
      };

      const group = new THREE.Group();
      group.userData.isLayerMesh = true;
      group.userData.layerId = layer.id;

      if (td.geometryKind === 'studio-rig') {
        const torus = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.08, 14, 48), makeMaterial());
        const core = new THREE.Mesh(
          new THREE.IcosahedronGeometry(0.42, 1),
          makeMaterial(new THREE.Color('#38bdf8')),
        );
        group.add(torus, core);
      } else if (td.geometryKind === 'torus-knot') {
        group.add(new THREE.Mesh(new THREE.TorusKnotGeometry(0.58, 0.16, 72, 12), makeMaterial()));
      } else if (td.geometryKind === 'terrain') {
        const geo = new THREE.PlaneGeometry(3.2, 2.2, 24, 18);
        const pos = geo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i);
          const y = pos.getY(i);
          pos.setZ(i, Math.sin(x * 2.1 + currentTime * 0.8) * Math.cos(y * 1.9) * 0.35);
        }
        geo.computeVertexNormals();
        group.add(new THREE.Mesh(geo, makeMaterial()));
      } else if (td.geometryKind === 'particles') {
        const count = td.particleCount ?? 360;
        const positions = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) {
          const a = i * 0.37 + currentTime * 0.8;
          const r = 0.4 + ((i % 29) / 29) * 1.2;
          positions[i * 3] = Math.cos(a) * r;
          positions[i * 3 + 1] = Math.sin(a * 0.7) * 0.65;
          positions[i * 3 + 2] = Math.sin(a) * r;
        }
        const pGeo = new THREE.BufferGeometry();
        pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        const pMat = new THREE.PointsMaterial({ color: baseColor, size: 0.06 });
        group.add(new THREE.Points(pGeo, pMat));
      } else {
        const w = Math.max(0.95, (layer.width ?? 420) / 220);
        const h = Math.max(0.55, (layer.height ?? 240) / 220);
        const cardTex = shadingMode !== 'wireframe' && shadingMode !== 'solid'
          ? createLayerCardTexture(layer)
          : null;
        group.add(new THREE.Mesh(new THREE.PlaneGeometry(w, h), makeMaterial(undefined, cardTex)));
      }

      group.position.set(t.x / 240, -t.y / 240 + 0.7, t.z / 120 - idx * 0.25);
      group.rotation.set(
        (t.rotationX * Math.PI) / 180,
        (t.rotationY * Math.PI) / 180,
        (-t.rotation * Math.PI) / 180,
      );
      const s = t.scale / 100;
      group.scale.set(s, s, s);
      scene.add(group);

      if (isSelected) {
        const box = new THREE.Box3().setFromObject(group);
        const helper = new THREE.Box3Helper(box, new THREE.Color('#c4b5fd'));
        helper.userData.isLayerMesh = true;
        scene.add(helper);
      }
    });

    renderer.render(scene, camera);
  }, [project, currentTime, selectedLayer, shadingMode]);

  const activeThreeD: Layer3DProps = selectedLayer?.threeD ?? {
    geometryKind: selectedLayer?.type === '3d' ? 'studio-rig' : 'plane',
    roughness: 0.42,
    metalness: 0.25,
    wireframe: false,
  };

  return (
    <div className="ms-3d-root flex-1 min-h-0 min-w-0 flex flex-col md:flex-row" style={{ backgroundColor: 'var(--ms-viewer-bg)' }}>
      <div className="ms-3d-stage flex-1 min-h-0 min-w-0 flex flex-col">
        <div
          className="ms-3d-bar flex items-center justify-between gap-2 px-2.5 h-8 border-b shrink-0 text-[11px] overflow-x-auto"
          style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
        >
          <div className="flex items-center gap-2 font-semibold whitespace-nowrap shrink-0">
            <Box className="w-4 h-4" style={{ color: 'var(--ms-accent)' }} />
            <span>3D Stage Viewport</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="ms-seg flex items-center p-0.5 rounded-[2px] border" style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}>
              {(['wireframe', 'solid', 'material', 'rendered'] as ViewportShadingMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setShadingMode(mode)}
                  aria-pressed={shadingMode === mode}
                  className={`ms-seg-btn px-2 py-0.5 rounded-[2px] text-[11px] capitalize cursor-pointer ${shadingMode === mode ? 'is-active' : ''}`}
                  style={{
                    backgroundColor: shadingMode === mode ? 'var(--ms-surface)' : 'transparent',
                    color: shadingMode === mode ? 'var(--ms-accent)' : 'var(--ms-text-muted)',
                  }}
                >
                  {mode}
                </button>
              ))}
            </div>
            <label className="hidden sm:flex items-center gap-1.5 whitespace-nowrap">
              <span style={{ color: 'var(--ms-text-muted)' }}>Orbit Y</span>
              <input
                type="range"
                aria-label="Camera Orbit Yaw"
                min={-90}
                max={90}
                value={orbitYaw}
                onChange={(e) => setOrbitYaw(Number(e.target.value))}
                className="w-16 accent-violet-500"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                setOrbitYaw(28);
                setOrbitPitch(18);
              }}
              aria-label="Reset 3D camera"
              className="p-1.5 rounded-[2px] border cursor-pointer"
              style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 relative" data-testid="stage-3d-viewport">
          {webglUnavailable ? (
            <div className="w-full h-full flex items-center justify-center text-[11px]" style={{ color: 'var(--ms-text-muted)' }}>
              3D WebGL preview unavailable in this browser context. Edit XYZ coordinates on the right.
            </div>
          ) : (
            <div ref={containerRef} className="w-full h-full" />
          )}
        </div>
      </div>

      <div
        className="ms-3d-panel w-full md:w-64 border-t md:border-t-0 md:border-l p-4 flex flex-col gap-3 overflow-y-auto shrink-0"
        style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
      >
        <div className="ms-label" style={{ color: 'var(--ms-text-muted)' }}>
          3D Stage & Material
        </div>
        <select
          aria-label="3D target layer"
          value={selectedLayer?.id ?? ''}
          onChange={(e) => onSelectLayer(e.target.value)}
          className="w-full px-2.5 py-1.5 rounded-[2px] border text-[11px]"
          style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
        >
          {project.layers.filter((l) => l.type !== 'audio').map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>

        {selectedLayer && (
          <>
            <label className="flex flex-col gap-1 text-[11px]">
              <span style={{ color: 'var(--ms-text-muted)' }}>3D Geometry Mesh</span>
              <select
                aria-label="3D geometry mesh"
                value={activeThreeD.geometryKind}
                onChange={(e) =>
                  onUpdateLayer3D(selectedLayer.id, {}, true, {
                    ...activeThreeD,
                    geometryKind: e.target.value as Layer3DProps['geometryKind'],
                  })
                }
                className="px-2 py-1.5 rounded-[2px] border text-[11px]"
                style={{ backgroundColor: 'var(--ms-panel-alt)', borderColor: 'var(--ms-border)' }}
              >
                <option value="plane">Plane Card</option>
                <option value="studio-rig">Procedural Ring + Core</option>
                <option value="torus-knot">Torus Knot</option>
                <option value="terrain">Displaced Heightfield</option>
                <option value="particles">Particle Cloud</option>
              </select>
            </label>

            {(
              [
                ['z', 'Z Depth', -400, 400, 'px'],
                ['rotationX', 'Rotate X', -90, 90, '°'],
                ['rotationY', 'Rotate Y', -90, 90, '°'],
              ] as const
            ).map(([prop, label, min, max, unit]) => (
              <div key={prop} className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span>{label}</span>
                  <span className="font-mono tabular-nums" style={{ color: 'var(--ms-accent)' }}>
                    {selectedLayer.transform[prop]}{unit}
                  </span>
                </div>
                <input
                  type="range"
                  aria-label={label}
                  min={min}
                  max={max}
                  value={selectedLayer.transform[prop]}
                  onChange={(e) =>
                    onUpdateLayer3D(selectedLayer.id, { [prop]: Number(e.target.value) }, true)
                  }
                  className="accent-violet-500 cursor-pointer"
                />
              </div>
            ))}

            <div className="flex flex-col gap-1 pt-2 border-t text-[11px]" style={{ borderColor: 'var(--ms-border)' }}>
              <div className="flex justify-between">
                <span style={{ color: 'var(--ms-text-muted)' }}>Roughness</span>
                <span className="font-mono tabular-nums">{activeThreeD.roughness.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={activeThreeD.roughness}
                onChange={(e) =>
                  onUpdateLayer3D(selectedLayer.id, {}, true, {
                    ...activeThreeD,
                    roughness: Number(e.target.value),
                  })
                }
                className="accent-violet-500 cursor-pointer"
              />
              <div className="flex justify-between mt-1">
                <span style={{ color: 'var(--ms-text-muted)' }}>Metalness</span>
                <span className="font-mono tabular-nums">{activeThreeD.metalness.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={activeThreeD.metalness}
                onChange={(e) =>
                  onUpdateLayer3D(selectedLayer.id, {}, true, {
                    ...activeThreeD,
                    metalness: Number(e.target.value),
                  })
                }
                className="accent-violet-500 cursor-pointer"
              />
              <div className="flex justify-between mt-1">
                <span style={{ color: 'var(--ms-text-muted)' }}>Camera FOV</span>
                <span className="font-mono tabular-nums">{cameraFov}°</span>
              </div>
              <input
                type="range"
                aria-label="Camera FOV"
                min={20}
                max={90}
                value={cameraFov}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setCameraFov(val);
                  onUpdateCameraFov?.(val);
                }}
                className="accent-violet-500 cursor-pointer"
              />
            </div>
          </>
        )}

        <button
          type="button"
          onClick={() => {
            const obj = exportProjectToObj(project);
            const blob = new Blob([obj], { type: 'text/plain' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${project.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.obj`;
            a.click();
            URL.revokeObjectURL(url);
          }}
          className="mt-auto inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-[2px] border text-[11px] font-medium cursor-pointer"
          style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export 3D (.obj)</span>
        </button>
      </div>
    </div>
  );
};
