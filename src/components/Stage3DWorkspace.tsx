import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Box, RotateCcw } from 'lucide-react';
import type { MotionProject, StudioLayer } from '../engine/types';
import { evaluateLayerTransform, isLayerActiveAtTime } from '../engine/interpolator';

interface Stage3DWorkspaceProps {
  project: MotionProject;
  currentTime: number;
  selectedLayerId: string | null;
  onSelectLayer: (id: string) => void;
  onUpdateLayer3D: (id: string, patch: Partial<StudioLayer['transform']>, is3D?: boolean) => void;
}

export const Stage3DWorkspace: React.FC<Stage3DWorkspaceProps> = ({
  project,
  currentTime,
  selectedLayerId,
  onSelectLayer,
  onUpdateLayer3D,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const [orbitYaw, setOrbitYaw] = useState(28);
  const [orbitPitch, setOrbitPitch] = useState(18);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  const selectedLayer = project.layers.find((l) => l.id === selectedLayerId) ?? project.layers[0] ?? null;

  // Mount Three.js WebGLRenderer once with on-demand rendering
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'default' });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const width = Math.max(320, el.clientWidth);
    const height = Math.max(240, el.clientHeight);
    renderer.setPixelRatio(1);
    renderer.setSize(width, height);
    el.innerHTML = '';
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0c0c12');

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    camera.position.set(3, 2, 5);
    camera.lookAt(0, 0, 0);

    const grid = new THREE.GridHelper(10, 10, 0x4c1d95, 0x262634);
    scene.add(grid);

    const ambient = new THREE.AmbientLight(0xffffff, 0.75);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xb5a0ff, 1.4);
    keyLight.position.set(4, 6, 4);
    scene.add(keyLight);

    rendererRef.current = renderer;
    sceneRef.current = scene;
    cameraRef.current = camera;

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
      renderer.dispose();
      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
    };
  }, []);

  // On-demand render whenever layers, time, or orbit change
  useEffect(() => {
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    if (!renderer || !scene || !camera) return;

    // Remove previous dynamic layer meshes
    const dynamicObjs = scene.children.filter((c) => c.userData.isLayerMesh);
    for (const obj of dynamicObjs) {
      scene.remove(obj);
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    }

    const activeLayers = project.layers.filter(
      (l) => l.type !== 'audio' && isLayerActiveAtTime(l, currentTime),
    );

    activeLayers.forEach((layer, idx) => {
      const t = evaluateLayerTransform(layer, currentTime);
      const isSelected = layer.id === selectedLayer?.id;
      const geo = new THREE.PlaneGeometry(2.2, 1.25);
      const mat = new THREE.MeshStandardMaterial({
        color: layer.type === 'text' ? 0xa78bfa : 0x4c1d95,
        emissive: isSelected ? 0x3b0764 : 0x000000,
        transparent: true,
        opacity: Math.max(0.15, t.opacity / 100),
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.userData.isLayerMesh = true;
      mesh.position.set(t.x / 240, -t.y / 240 + 0.7, t.z / 120 - idx * 0.25);
      mesh.rotation.set(
        (t.rotationX * Math.PI) / 180,
        (t.rotationY * Math.PI) / 180,
        (-t.rotation * Math.PI) / 180,
      );
      const s = t.scale / 100;
      mesh.scale.set(s, s, s);
      scene.add(mesh);

      if (isSelected) {
        const edges = new THREE.EdgesGeometry(geo);
        const line = new THREE.LineSegments(
          edges,
          new THREE.LineBasicMaterial({ color: 0xc4b5fd }),
        );
        line.userData.isLayerMesh = true;
        line.position.copy(mesh.position);
        line.rotation.copy(mesh.rotation);
        line.scale.copy(mesh.scale);
        scene.add(line);
      }
    });

    const yawRad = (orbitYaw * Math.PI) / 180;
    const pitchRad = (orbitPitch * Math.PI) / 180;
    const dist = 6;
    camera.position.set(
      dist * Math.sin(yawRad) * Math.cos(pitchRad),
      dist * Math.sin(pitchRad) + 0.8,
      dist * Math.cos(yawRad) * Math.cos(pitchRad),
    );
    camera.lookAt(0, 0.5, 0);

    renderer.render(scene, camera);
  }, [project, currentTime, selectedLayer, orbitYaw, orbitPitch]);

  return (
    <div className="flex-1 min-h-0 flex flex-col md:flex-row" style={{ backgroundColor: 'var(--ms-viewer-bg)' }}>
      <div className="flex-1 min-h-0 flex flex-col">
        <div
          className="flex items-center justify-between px-4 h-10 border-b shrink-0 text-xs"
          style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
        >
          <div className="flex items-center gap-2 font-semibold">
            <Box className="w-4 h-4" style={{ color: 'var(--ms-accent)' }} />
            <span>3D Stage Viewport</span>
          </div>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5">
              <span style={{ color: 'var(--ms-text-muted)' }}>Orbit Y</span>
              <input
                type="range"
                aria-label="Camera Orbit Yaw"
                min={-90}
                max={90}
                value={orbitYaw}
                onChange={(e) => setOrbitYaw(Number(e.target.value))}
                className="w-20 accent-violet-500"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                setOrbitYaw(28);
                setOrbitPitch(18);
              }}
              aria-label="Reset 3D camera"
              className="p-1.5 rounded border cursor-pointer"
              style={{ borderColor: 'var(--ms-border)', backgroundColor: 'var(--ms-panel-alt)' }}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 relative" data-testid="stage-3d-viewport">
          {webglUnavailable ? (
            <div className="w-full h-full flex items-center justify-center text-xs" style={{ color: 'var(--ms-text-muted)' }}>
              3D WebGL preview unavailable in this browser context. Edit XYZ coordinates on the right.
            </div>
          ) : (
            <div ref={containerRef} className="w-full h-full" />
          )}
        </div>
      </div>

      <div
        className="w-full md:w-64 border-t md:border-t-0 md:border-l p-4 flex flex-col gap-3 overflow-y-auto shrink-0"
        style={{ backgroundColor: 'var(--ms-panel)', borderColor: 'var(--ms-border)' }}
      >
        <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--ms-text-muted)' }}>
          3D Layer Transforms
        </div>
        <select
          aria-label="3D target layer"
          value={selectedLayer?.id ?? ''}
          onChange={(e) => onSelectLayer(e.target.value)}
          className="w-full px-2.5 py-1.5 rounded border text-xs"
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
            {(
              [
                ['z', 'Z Depth', -400, 400, 'px'],
                ['rotationX', 'Rotate X', -90, 90, '°'],
                ['rotationY', 'Rotate Y', -90, 90, '°'],
              ] as const
            ).map(([prop, label, min, max, unit]) => (
              <div key={prop} className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-xs">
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
          </>
        )}
      </div>
    </div>
  );
};
