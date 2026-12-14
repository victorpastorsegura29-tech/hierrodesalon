"use client";

// Visor 3D de la planta: muros levantados hasta el techo, los puntos a su
// altura de montaje y el tubo de cada circuito por el techo (o por el suelo)
// con sus bajadas. Se dibuja con three.js y solo se vuelve a pintar cuando
// cambia algo o se mueve la cámara, para no gastar batería en el móvil.

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import type { PlanAnalysis } from "@/lib/planos/analizar";
import { formatNumber } from "@/lib/formato";
import { circuitColor, pointColor } from "./colores";

interface PlanViewer3DProps {
  analysis: PlanAnalysis;
  /** Circuitos que no se dibujan. */
  hidden: ReadonlySet<string>;
  /** Cambia cada vez que se pide volver a la vista inicial. */
  resetKey: number;
  /** Se llama si el navegador no puede dibujar en 3D. */
  onUnavailable: () => void;
}

/** Lee un color de la hoja de estilos (para seguir el tema claro u oscuro). */
function themeColor(name: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

/** Rótulo de una estancia: un cartel que siempre mira a la cámara. */
function makeLabel(title: string, subtitle: string, color: string, muted: string): THREE.Sprite {
  const canvas = document.createElement("canvas");
  const scale = 2;
  canvas.width = 512 * scale;
  canvas.height = 128 * scale;
  const context = canvas.getContext("2d")!;
  context.scale(scale, scale);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.font = "600 40px system-ui, sans-serif";
  context.fillStyle = color;
  context.fillText(title, 256, 44, 500);
  context.font = "400 32px system-ui, sans-serif";
  context.fillStyle = muted;
  context.fillText(subtitle, 256, 96, 500);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true }));
  sprite.scale.set(2.4, 0.6, 1);
  sprite.renderOrder = 10;
  return sprite;
}

export default function PlanViewer3D({ analysis, hidden, resetKey, onUnavailable }: PlanViewer3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<{
    showCircuits: (hidden: ReadonlySet<string>) => void;
    resetView: () => void;
  } | null>(null);
  // El aviso y los circuitos ocultos se guardan aparte para que la escena no
  // se vuelva a montar cada vez que cambian.
  const unavailableRef = useRef(onUnavailable);
  const hiddenRef = useRef(hidden);
  useEffect(() => {
    unavailableRef.current = onUnavailable;
  }, [onUnavailable]);
  useEffect(() => {
    hiddenRef.current = hidden;
  }, [hidden]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    } catch {
      unavailableRef.current();
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(renderer.domElement);
    renderer.domElement.style.display = "block";
    renderer.domElement.style.touchAction = "none";

    const foreground = themeColor("--foreground", "#0f172a");
    const muted = themeColor("--muted-foreground", "#475569");
    const wallColor = themeColor("--muted-foreground", "#475569");
    const floorColor = themeColor("--muted", "#f1f5f9");

    const scene = new THREE.Scene();
    const disposables: Array<{ dispose: () => void }> = [];
    const track = <T extends { dispose: () => void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    // ----- Encuadre -----
    const { walls, openings } = analysis.geometry;
    const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    const grow = (px: number, py: number) => {
      box.minX = Math.min(box.minX, px);
      box.maxX = Math.max(box.maxX, px);
      box.minY = Math.min(box.minY, py);
      box.maxY = Math.max(box.maxY, py);
    };
    for (const segment of walls) {
      grow(segment.a.x, segment.a.y);
      grow(segment.b.x, segment.b.y);
    }
    for (const point of analysis.points) grow(point.position.x, point.position.y);
    if (!Number.isFinite(box.minX)) grow(0, 0);
    const centerX = (box.minX + box.maxX) / 2;
    const centerY = (box.minY + box.maxY) / 2;
    const span = Math.max(box.maxX - box.minX, box.maxY - box.minY, 4);
    const ceiling = analysis.options.ceilingHeightM;
    /** Del plano (x, y) y una altura al espacio 3D: la Y del plano pasa a ser la profundidad. */
    const at = (px: number, py: number, h: number): [number, number, number] => [px - centerX, h, -(py - centerY)];

    // ----- Suelo: cada estancia de un tono, sacado de la misma cuadrícula con la que se mide -----
    {
      const { grid, roomIds } = analysis.floor;
      const step = Math.max(1, Math.ceil(Math.max(grid.nx, grid.ny) / 1024));
      const w = Math.ceil(grid.nx / step);
      const h = Math.ceil(grid.ny / step);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const context = canvas.getContext("2d")!;
      const image = context.createImageData(w, h);
      const base = new THREE.Color(floorColor);
      const tint = new THREE.Color(themeColor("--primary", "#1d4ed8"));
      for (let py = 0; py < h; py++) {
        for (let px = 0; px < w; px++) {
          const id = roomIds[Math.min(grid.ny - 1, py * step) * grid.nx + Math.min(grid.nx - 1, px * step)];
          const offset = ((h - 1 - py) * w + px) * 4;
          if (id === 0) continue;
          const mixed = base.clone().lerp(tint, 0.06 + (id % 4) * 0.035);
          image.data[offset] = Math.round(mixed.r * 255);
          image.data[offset + 1] = Math.round(mixed.g * 255);
          image.data[offset + 2] = Math.round(mixed.b * 255);
          image.data[offset + 3] = 255;
        }
      }
      context.putImageData(image, 0, 0);
      const texture = track(new THREE.CanvasTexture(canvas));
      texture.magFilter = THREE.NearestFilter;
      const planeWidth = grid.nx * grid.cell;
      const planeHeight = grid.ny * grid.cell;
      const floor = new THREE.Mesh(
        track(new THREE.PlaneGeometry(planeWidth, planeHeight)),
        track(new THREE.MeshBasicMaterial({ map: texture, transparent: true })),
      );
      floor.rotation.x = -Math.PI / 2;
      const [fx, , fz] = at(grid.originX + planeWidth / 2, grid.originY + planeHeight / 2, 0);
      floor.position.set(fx, 0, fz);
      scene.add(floor);
    }

    // ----- Muros: una lámina translúcida por cada línea de muro, y su traza en el suelo y en el techo -----
    {
      const positions: number[] = [];
      const edges: number[] = [];
      for (const segment of walls) {
        const a0 = at(segment.a.x, segment.a.y, 0);
        const b0 = at(segment.b.x, segment.b.y, 0);
        const a1 = at(segment.a.x, segment.a.y, ceiling);
        const b1 = at(segment.b.x, segment.b.y, ceiling);
        positions.push(...a0, ...b0, ...b1, ...a0, ...b1, ...a1);
        edges.push(...a0, ...b0, ...a1, ...b1);
      }
      const geometry = track(new THREE.BufferGeometry());
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      scene.add(
        new THREE.Mesh(
          geometry,
          track(new THREE.MeshBasicMaterial({ color: wallColor, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false })),
        ),
      );
      const edgeGeometry = track(new THREE.BufferGeometry());
      edgeGeometry.setAttribute("position", new THREE.Float32BufferAttribute(edges, 3));
      scene.add(new THREE.LineSegments(edgeGeometry, track(new THREE.LineBasicMaterial({ color: foreground, transparent: true, opacity: 0.55 }))));

      const marks: number[] = [];
      for (const segment of openings) marks.push(...at(segment.a.x, segment.a.y, 0.01), ...at(segment.b.x, segment.b.y, 0.01));
      if (marks.length > 0) {
        const markGeometry = track(new THREE.BufferGeometry());
        markGeometry.setAttribute("position", new THREE.Float32BufferAttribute(marks, 3));
        scene.add(new THREE.LineSegments(markGeometry, track(new THREE.LineBasicMaterial({ color: muted, transparent: true, opacity: 0.6 }))));
      }
    }

    // ----- Rótulos de las estancias -----
    for (const room of analysis.rooms) {
      const label = makeLabel(room.name, `${formatNumber(room.areaM2, 2)} m²`, foreground, muted);
      const [lx, , lz] = at(room.center.x, room.center.y, 0);
      label.position.set(lx, 0.05, lz);
      const size = Math.min(2.6, Math.max(1.5, Math.min(room.max.x - room.min.x, room.max.y - room.min.y) * 0.9));
      label.scale.set(size, size / 4, 1);
      scene.add(label);
      disposables.push({ dispose: () => (label.material.map?.dispose(), label.material.dispose()) });
    }

    // ----- Circuitos: tubo horizontal a su nivel y bajadas hasta cada punto -----
    const level = analysis.options.routeLevel === "ceiling" ? ceiling : 0;
    const lineMaterials: LineMaterial[] = [];
    const circuits = new Map<string, THREE.Object3D[]>();
    const pointById = new Map(analysis.points.map((point) => [point.id, point]));
    analysis.circuits.forEach((circuit, index) => {
      // Cada circuito va unos centímetros más abajo que el anterior para que no se tapen.
      const own = level === 0 ? 0.03 + index * 0.025 : ceiling - 0.03 - index * 0.025;
      const positions: number[] = [];
      for (const segment of circuit.segments) positions.push(...at(segment.a.x, segment.a.y, own), ...at(segment.b.x, segment.b.y, own));
      for (const id of [circuit.panelId, ...circuit.pointIds]) {
        const point = pointById.get(id);
        if (!point) continue;
        const height = point.kind === "light" ? ceiling : point.heightM;
        positions.push(...at(point.position.x, point.position.y, own), ...at(point.position.x, point.position.y, height));
      }
      const objects: THREE.Object3D[] = [];
      if (positions.length > 0) {
        const geometry = track(new LineSegmentsGeometry());
        geometry.setPositions(positions);
        const material = track(new LineMaterial({ color: circuitColor(circuit.code), linewidth: 3.2 }));
        lineMaterials.push(material);
        const lines = new LineSegments2(geometry, material);
        scene.add(lines);
        objects.push(lines);
      }
      circuits.set(circuit.id, objects);
    });

    // ----- Puntos -----
    const sphere = track(new THREE.SphereGeometry(0.07, 16, 12));
    const panelBox = track(new THREE.BoxGeometry(0.32, 0.42, 0.32));
    const materials = new Map<string, THREE.MeshBasicMaterial>();
    const materialFor = (color: string) => {
      let material = materials.get(color);
      if (!material) {
        material = track(new THREE.MeshBasicMaterial({ color }));
        materials.set(color, material);
      }
      return material;
    };
    for (const point of analysis.points) {
      const height = point.kind === "light" ? ceiling : point.kind === "telecom" ? 0.3 : point.heightM;
      const mesh = new THREE.Mesh(point.kind === "panel" ? panelBox : sphere, materialFor(pointColor(point.kind)));
      mesh.position.set(...at(point.position.x, point.position.y, height));
      scene.add(mesh);
      if (point.circuitId) circuits.get(point.circuitId)?.push(mesh);
    }

    // ----- Cámara -----
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, span * 20);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.maxPolarAngle = Math.PI / 2 - 0.02;
    controls.minDistance = 1.5;
    controls.maxDistance = span * 4;
    // Esquinas de la caja que ocupa la planta, para calcular desde dónde se ve entera.
    const halfWidth = Math.max(box.maxX - box.minX, 4) / 2;
    const halfDepth = Math.max(box.maxY - box.minY, 4) / 2;
    const corners: THREE.Vector3[] = [];
    for (const cx of [-halfWidth, halfWidth]) for (const cy of [0, ceiling]) for (const cz of [-halfDepth, halfDepth]) corners.push(new THREE.Vector3(cx, cy, cz));
    /** `true` desde que el usuario mueve la cámara: a partir de ahí no se le recoloca al cambiar el tamaño. */
    let moved = false;
    const resetView = () => {
      controls.target.set(0, ceiling / 3, 0);
      // Dirección desde la que se mira y distancia mínima a la que caben todas
      // las esquinas, a lo ancho y a lo alto (en el móvil manda el ancho).
      const toCamera = new THREE.Vector3(-0.3, 0.9, 0.85).normalize();
      const forward = toCamera.clone().negate();
      const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
      const up = new THREE.Vector3().crossVectors(right, forward);
      const tanVertical = Math.tan((camera.fov * Math.PI) / 360);
      const tanHorizontal = tanVertical * camera.aspect;
      let distance = 1.5;
      for (const corner of corners) {
        const relative = corner.clone().sub(controls.target);
        const along = relative.dot(forward);
        distance = Math.max(distance, Math.abs(relative.dot(right)) / tanHorizontal - along, Math.abs(relative.dot(up)) / tanVertical - along);
      }
      distance *= 1.08;
      controls.maxDistance = Math.max(span * 4, distance * 1.6);
      camera.position.copy(toCamera.multiplyScalar(distance)).add(controls.target);
      controls.update();
      moved = false;
    };
    const markMoved = () => {
      moved = true;
    };
    controls.addEventListener("start", markMoved);

    let frame = 0;
    const render = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        renderer.render(scene, camera);
      });
    };
    controls.addEventListener("change", render);

    const resize = () => {
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (width === 0 || height === 0) return;
      renderer.setSize(width, height, false);
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      for (const material of lineMaterials) material.resolution.set(width, height);
      if (!moved) resetView();
      render();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();

    // Mostrar u ocultar circuitos sin volver a montar la escena.
    const showCircuits = (hiddenIds: ReadonlySet<string>) => {
      for (const [id, objects] of circuits) for (const object of objects) object.visible = !hiddenIds.has(id);
      render();
    };
    showCircuits(hiddenRef.current);

    stateRef.current = { showCircuits, resetView };
    // Marca para las pruebas: la escena ya está montada.
    container.dataset.ready = "true";

    return () => {
      stateRef.current = null;
      container.dataset.ready = "false";
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
      controls.removeEventListener("change", render);
      controls.removeEventListener("start", markMoved);
      controls.dispose();
      for (const item of disposables) item.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [analysis]);

  useEffect(() => {
    stateRef.current?.showCircuits(hidden);
  }, [hidden]);

  useEffect(() => {
    stateRef.current?.resetView();
  }, [resetKey]);

  return <div ref={containerRef} className="h-full w-full cursor-grab active:cursor-grabbing" data-ready="false" aria-label="Modelo 3D de la planta con el recorrido de los circuitos" role="img" />;
}
