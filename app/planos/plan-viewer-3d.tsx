"use client";

// Visor 3D de la planta. Desde fuera se ve como una maqueta abierta: muros con
// volumen, cada mecanismo en su pared y el tubo de cada circuito con su
// diámetro y sus tres conductores dentro. Se puede acercar la cámara hasta
// quedarse a unos centímetros de un tubo, y también entrar a recorrer la
// vivienda a la altura de los ojos.
//
// Se dibuja con three.js y solo se vuelve a pintar cuando cambia algo o se
// mueve la cámara, para no gastar batería en el móvil. Todo lo que se enseña
// sale de la medición (/lib/planos): aquí no se calcula ningún metro.

import { useEffect, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { PlanAnalysis } from "@/lib/planos/analizar";
import { POINT_KIND_NAMES } from "@/lib/planos/clasificar";
import { buildPlanScene, cellIndexAt, roomIdAt, type RunPart } from "@/lib/planos/escena";
import { formatNumber } from "@/lib/formato";
import { circuitColor, CONDUCTOR_DRAW_COLORS } from "./colores";
import {
  buildFarDots,
  buildFloorPieces,
  buildLightHalos,
  buildOpeningPieces,
  buildRoomLabels,
  buildWallPieces,
  createMechanismKit,
  readPalette,
  sceneCircuitColor,
  type Placer,
} from "./visor-piezas";
import { watchWheelGestures } from "./gesto-rueda";
import type { ModelSelection, ViewerApi, ViewMode } from "./visor-tipos";
import {
  buildTubeGeometry,
  conductorOffsets,
  CONDUIT_HIGHLIGHT_RADIUS_PX,
  CONDUIT_MIN_RADIUS_PX,
  createConduitMaterial,
  createProtectionTexture,
  type ConduitMaterial,
} from "./visor-tubos";

interface PlanViewer3DProps {
  analysis: PlanAnalysis;
  /** Circuitos que no se dibujan. */
  hidden: ReadonlySet<string>;
  /** Desde fuera (maqueta) o caminando por dentro. */
  mode: ViewMode;
  onModeChange: (mode: ViewMode) => void;
  /** Circuito o mecanismo elegido. */
  selection: ModelSelection | null;
  onSelect: (selection: ModelSelection | null) => void;
  /** Circuito que se resalta desde la leyenda, sin elegirlo. */
  highlight: string | null;
  /** Aquí deja el visor sus órdenes (acercar, recolocar, ver de cerca). */
  apiRef: RefObject<ViewerApi | null>;
  /** Se llama si el navegador no puede dibujar en 3D. */
  onUnavailable: () => void;
}

/** Lo que el visor necesita que le digan cuando cambian las propiedades. */
interface Engine {
  setHidden: (hidden: ReadonlySet<string>) => void;
  setEmphasis: (selection: ModelSelection | null, highlight: string | null) => void;
  setMode: (mode: ViewMode) => void;
}

interface Pick {
  kind: "circuit" | "point";
  circuitId: string | null;
  pointId: number | null;
  /** Punto del modelo que se ha tocado. */
  at: THREE.Vector3;
  /** Distancia a la cámara. */
  depth: number;
}

// Criterios del visor (no son datos de la medición).
const ORBIT_FOV = 42;
const WALK_FOV = 64;
const WALK_FOV_MIN = 12;
const WALK_FOV_MAX = 78;
/** Lo más cerca que llega la cámara de lo que se mira, en metros. */
const MIN_DISTANCE_M = 0.045;
/** Altura de los ojos en el recorrido interior. */
const EYE_HEIGHT_M = 1.6;
/** Radio del cuerpo al caminar: no se atraviesan paredes. */
const BODY_RADIUS_M = 0.16;
const WALK_SPEED_M_S = 2.4;
const TURN_SPEED_RAD_S = 1.7;
/** Distancia de la cámara a su punto de giro cuando se mira desde dentro. */
const WALK_PIVOT_M = 0.01;
/** Velocidad del zoom con la rueda y con los dedos. */
const WHEEL_ZOOM_SPEED = 3.2;
const TOUCH_ZOOM_SPEED = 1.5;
/** Desde dónde se mira la maqueta al empezar. */
const HOME_DIRECTION = new THREE.Vector3(-0.32, 1, 0.8);
/** Parte de la vista que ocupa la planta en el encuadre inicial. */
const HOME_FILL = 0.86;
/** De dónde viene el sol (hacia dónde hay que mirar para verlo). Alto, para que las sombras sean cortas. */
const SUN_DIRECTION = new THREE.Vector3(-0.38, 1, 0.3);
/** Intensidad de cada luz según se mire la maqueta desde fuera o se esté dentro. */
const LIGHTING = {
  outside: { sky: 1.6, sun: 1.75, bounce: 0.6, shadow: 1 },
  inside: { sky: 1.75, sun: 1.3, bounce: 0.9, shadow: 0 },
  /** Luz que llega del entorno (reflejos y algo de luz ambiente). */
  environment: 0.12,
  /** En el tema oscuro todo va un poco más bajo. */
  darkFactor: 0.86,
};
/** Tamaño en pantalla del tubo al que se llega con «Ver de cerca», en píxeles. */
const CLOSE_UP_TUBE_PX = 92;
/** Luz propia de los conductores, como parte de su color (0 = ninguna). */
const WIRE_GLOW = 0.22;
/** Mirando algo a menos de esta distancia, una hoja de puerta que lo tape se aclara. */
const DOOR_GHOST_RANGE_M = 2.5;
/** Cuánto se ve una hoja de puerta aclarada (1 = maciza). */
const DOOR_GHOST_OPACITY = 0.14;
/** Margen para acertar con el cursor o con el dedo, en píxeles. */
const HOVER_TOLERANCE_PX = 7;
const TOUCH_TOLERANCE_PX = 20;
/** Un toque es un clic si no se mueve más de esto ni dura más de esto. */
const TAP_MOVE_PX = 7;
const TAP_TIME_MS = 450;
const DOUBLE_TAP_MS = 320;

const easeInOut = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Texto corto de una longitud: metros, centímetros o milímetros. */
function lengthLabel(meters: number): string {
  if (meters >= 1) return `${formatNumber(meters, 0)} m`;
  if (meters >= 0.01) return `${formatNumber(meters * 100, 0)} cm`;
  return `${formatNumber(meters * 1000, 0)} mm`;
}

export default function PlanViewer3D({ analysis, hidden, mode, onModeChange, selection, onSelect, highlight, apiRef, onUnavailable }: PlanViewer3DProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const scaleBarRef = useRef<HTMLDivElement>(null);
  const scaleTextRef = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const placeRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Engine | null>(null);
  // Cambia cuando la web pasa de tema claro a oscuro: la escena se vuelve a montar con sus colores.
  const [themeKey, setThemeKey] = useState(0);

  // Lo último que ha pedido la página se guarda aparte, para que la escena no
  // se vuelva a montar cada vez que cambia.
  const latest = useRef({ hidden, mode, selection, highlight, onModeChange, onSelect, onUnavailable });
  useEffect(() => {
    latest.current = { hidden, mode, selection, highlight, onModeChange, onSelect, onUnavailable };
  });

  useEffect(() => {
    const observer = new MutationObserver(() => setThemeKey((key) => key + 1));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    const host = hostRef.current;
    if (!root || !host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      latest.current.onUnavailable();
      return;
    }
    const pixelRatio = Math.min(window.devicePixelRatio, 2);
    renderer.setPixelRatio(pixelRatio);
    // Las sombras solo cambian si cambia la escena: se calculan una vez.
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    const canvas = renderer.domElement;
    host.appendChild(canvas);
    canvas.style.display = "block";
    canvas.style.touchAction = "none";

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const disposables: Array<{ dispose: () => void }> = [];
    const track = <T extends { dispose: () => void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    // ----- Escena -----
    const palette = readPalette();
    const model = buildPlanScene(analysis);
    const { floor: floorMap } = analysis;
    const ceiling = model.ceilingM;
    const centerX = (model.bounds.minX + model.bounds.maxX) / 2;
    const centerY = (model.bounds.minY + model.bounds.maxY) / 2;
    const span = Math.max(model.bounds.maxX - model.bounds.minX, model.bounds.maxY - model.bounds.minY, 4);
    /** Del plano (x, y) y una altura al espacio 3D: la Y del plano pasa a ser la profundidad. */
    const place: Placer = (x, y, h) => new THREE.Vector3(x - centerX, h, -(y - centerY));
    const planX = (position: THREE.Vector3): number => position.x + centerX;
    const planY = (position: THREE.Vector3): number => centerY - position.z;

    const scene = new THREE.Scene();
    // Luz de ambiente, un sol alto que da sombra y un rebote desde abajo para
    // que el techo no quede apagado visto desde dentro.
    const sky = new THREE.HemisphereLight(palette.dark ? 0xe6ecff : 0xf4f7ff, palette.dark ? 0x8793ad : 0xe9edf3, 1);
    const sun = new THREE.DirectionalLight(palette.dark ? 0xffffff : 0xfff3e0, 1);
    const sunReach = Math.hypot(model.bounds.maxX - model.bounds.minX, model.bounds.maxY - model.bounds.minY) / 2 + 1.5;
    sun.position.copy(SUN_DIRECTION).normalize().multiplyScalar(sunReach * 2 + ceiling);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -sunReach;
    sun.shadow.camera.right = sunReach;
    sun.shadow.camera.top = sunReach;
    sun.shadow.camera.bottom = -sunReach;
    sun.shadow.camera.near = 0.5;
    sun.shadow.camera.far = sunReach * 4 + ceiling * 2;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    // Borde de la sombra algo difuminado.
    sun.shadow.radius = 2.5;
    const bounce = new THREE.DirectionalLight(0xffffff, 1);
    bounce.position.set(0.3, -1, -0.25);
    scene.add(sky, sun, bounce);
    /** Reparto de la luz: desde fuera manda el sol; por dentro, una luz pareja y sin sombras de sol. */
    const applyLighting = (inside: boolean) => {
      const mood = inside ? LIGHTING.inside : LIGHTING.outside;
      const dim = palette.dark ? LIGHTING.darkFactor : 1;
      sky.intensity = mood.sky * dim;
      sun.intensity = mood.sun * dim;
      bounce.intensity = mood.bounce * dim;
      sun.shadow.intensity = mood.shadow;
    };
    applyLighting(false);
    // Reflejos suaves para los tubos, los conductores y los mecanismos.
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    const environment = track(pmrem.fromScene(room, 0.04));
    room.dispose();
    pmrem.dispose();
    scene.environment = environment.texture;
    // En esta versión de three.js el entorno ilumina también suelos y paredes: por eso va bajo.
    scene.environmentIntensity = LIGHTING.environment * (palette.dark ? LIGHTING.darkFactor : 1);

    const pieces = buildFloorPieces(analysis, model, place, palette, track, renderer.capabilities.getMaxAnisotropy());
    scene.add(pieces.shadow, pieces.floor, pieces.ceiling, pieces.cap);
    const walls = buildWallPieces(model, place, palette, track);
    scene.add(walls.group);
    const openings = buildOpeningPieces(model, place, palette, track);
    scene.add(openings.group);
    const labels = buildRoomLabels(analysis, place, palette, track);
    scene.add(labels.group);
    const halos = buildLightHalos(model, place, palette, track);
    scene.add(halos.group);

    // Carpintería dibujada en el plano (arcos de puerta, líneas de ventana): una traza en el suelo.
    {
      const marks: number[] = [];
      for (const segment of analysis.geometry.openings) {
        const a = place(segment.a.x, segment.a.y, 0.012);
        const b = place(segment.b.x, segment.b.y, 0.012);
        marks.push(a.x, a.y, a.z, b.x, b.y, b.z);
      }
      if (marks.length > 0) {
        const geometry = track(new THREE.BufferGeometry());
        geometry.setAttribute("position", new THREE.Float32BufferAttribute(marks, 3));
        scene.add(new THREE.LineSegments(geometry, track(new THREE.LineBasicMaterial({ color: palette.mutedForeground, transparent: true, opacity: 0.55 }))));
      }
    }

    // ----- Tubos y conductores -----
    const shared = { viewportHeight: { value: 1 }, pixelRatio: { value: pixelRatio } };
    // Los conductores llevan un poco de luz propia: dentro del tubo, y con el
    // tema oscuro, tienen que seguir viéndose de su color.
    const protectionTexture = track(createProtectionTexture());
    const wireMaterials = [
      track(new THREE.MeshStandardMaterial({ color: CONDUCTOR_DRAW_COLORS.phase, roughness: 0.5, emissive: CONDUCTOR_DRAW_COLORS.phase, emissiveIntensity: WIRE_GLOW })),
      track(new THREE.MeshStandardMaterial({ color: CONDUCTOR_DRAW_COLORS.neutral, roughness: 0.5, emissive: CONDUCTOR_DRAW_COLORS.neutral, emissiveIntensity: WIRE_GLOW })),
      track(new THREE.MeshStandardMaterial({ color: 0xffffff, map: protectionTexture, roughness: 0.5, emissive: 0xffffff, emissiveMap: protectionTexture, emissiveIntensity: WIRE_GLOW })),
    ];
    interface CircuitView {
      id: string;
      radiusM: number;
      conduit: THREE.Mesh;
      material: ConduitMaterial;
      color: THREE.Color;
      wires: THREE.Mesh[];
      segments: Array<{ a: THREE.Vector3; b: THREE.Vector3; part: RunPart; pointId: number | null }>;
    }
    const circuitViews = new Map<string, CircuitView>();
    for (const circuit of model.circuits) {
      const segments = circuit.runs
        .map((run) => ({ a: place(run.a.x, run.a.y, run.a.h), b: place(run.b.x, run.b.y, run.b.h), part: run.part, pointId: run.pointId }))
        .filter((segment) => segment.a.distanceToSquared(segment.b) > 1e-10);
      const color = new THREE.Color(circuitColor(circuit.code));
      const material = track(createConduitMaterial(color, circuit.conduitRadiusM, shared));
      const conduit = new THREE.Mesh(track(buildTubeGeometry(segments, { radialSegments: 14 })), material);
      // El grosor lo pone el material: la caja que calcula three.js se queda corta.
      conduit.frustumCulled = false;
      conduit.renderOrder = 5;
      scene.add(conduit);
      const wires = conductorOffsets(circuit.wireRadiusM).map((offset, index) => {
        const wire = new THREE.Mesh(track(buildTubeGeometry(segments, { radialSegments: 8, bakedRadius: circuit.wireRadiusM, offset })), wireMaterials[index]);
        scene.add(wire);
        return wire;
      });
      circuitViews.set(circuit.id, { id: circuit.id, radiusM: circuit.conduitRadiusM, conduit, material, color, wires, segments });
    }

    // ----- Mecanismos -----
    const kit = createMechanismKit(place, palette, track, (id) => sceneCircuitColor(model, id));
    const mechanisms = new Map<number, THREE.Group>();
    const mechanismPositions = new Map<number, THREE.Vector3>();
    for (const point of model.points) {
      const group = kit.build(point);
      scene.add(group);
      mechanisms.set(point.id, group);
      const out = point.facing ? 0.03 : 0;
      mechanismPositions.set(point.id, place(point.position.x + (point.facing?.x ?? 0) * out, point.position.y + (point.facing?.y ?? 0) * out, point.position.h));
    }
    const dots = buildFarDots(model, place, palette, track, shared);
    scene.add(dots.object);
    const scenePointById = new Map(model.points.map((point) => [point.id, point]));
    const sourcePointById = new Map(analysis.points.map((point) => [point.id, point]));
    const circuitById = new Map(analysis.circuits.map((circuit) => [circuit.id, circuit]));

    // Aro que marca el mecanismo elegido.
    const marker = (() => {
      const drawing = document.createElement("canvas");
      drawing.width = 128;
      drawing.height = 128;
      const context = drawing.getContext("2d")!;
      context.strokeStyle = `#${palette.primary.clone().convertLinearToSRGB().getHexString()}`;
      context.lineWidth = 9;
      context.beginPath();
      context.arc(64, 64, 52, 0, Math.PI * 2);
      context.stroke();
      const texture = track(new THREE.CanvasTexture(drawing));
      texture.colorSpace = THREE.SRGBColorSpace;
      const sprite = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true, sizeAttenuation: false })));
      sprite.scale.set(0.085, 0.085, 1);
      sprite.renderOrder = 12;
      sprite.visible = false;
      scene.add(sprite);
      return sprite;
    })();

    // ----- Cámara -----
    const camera = new THREE.PerspectiveCamera(ORBIT_FOV, 1, 0.05, span * 20);
    const controls = new OrbitControls(camera, canvas);
    const eyeHeight = Math.min(EYE_HEIGHT_M, ceiling - 0.35);
    let viewMode: ViewMode = "orbit";
    let viewportWidth = 1;
    let viewportHeight = 1;

    const applyOrbitSetup = () => {
      controls.enableZoom = true;
      controls.enablePan = true;
      controls.enableDamping = !reducedMotion;
      controls.dampingFactor = 0.16;
      controls.rotateSpeed = 0.9;
      controls.zoomSpeed = WHEEL_ZOOM_SPEED;
      controls.zoomToCursor = true;
      controls.minDistance = MIN_DISTANCE_M;
      controls.maxDistance = span * 4;
      controls.minPolarAngle = 0.02;
      // Se puede mirar desde debajo de un tubo, pero la cámara no baja del suelo (ver `tick`).
      controls.maxPolarAngle = Math.PI * 0.94;
      controls.cursor.set(0, ceiling / 2, 0);
      controls.maxTargetRadius = span * 1.1;
    };
    const applyWalkSetup = () => {
      controls.enableZoom = false;
      controls.enablePan = false;
      controls.enableDamping = !reducedMotion;
      controls.dampingFactor = 0.2;
      // La cámara gira alrededor de un punto que tiene un centímetro delante:
      // con la velocidad en negativo, arrastrar mueve la vista como si se
      // agarrara la habitación.
      controls.rotateSpeed = -0.55 * (camera.fov / WALK_FOV);
      controls.zoomToCursor = false;
      controls.minDistance = WALK_PIVOT_M;
      controls.maxDistance = WALK_PIVOT_M;
      controls.minPolarAngle = 0.12;
      controls.maxPolarAngle = Math.PI - 0.12;
      controls.maxTargetRadius = Infinity;
    };
    applyOrbitSetup();

    /** Metros que ocupa un píxel a una distancia de la cámara. */
    const metersPerPixel = (depth: number): number => (depth * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / viewportHeight;

    // Esquinas de la caja que ocupa la planta, para calcular desde dónde se ve entera.
    const halfWidth = Math.max(model.bounds.maxX - model.bounds.minX, 4) / 2;
    const halfDepth = Math.max(model.bounds.maxY - model.bounds.minY, 4) / 2;
    const corners: THREE.Vector3[] = [];
    for (const cx of [-halfWidth, halfWidth]) for (const cy of [0, ceiling]) for (const cz of [-halfDepth, halfDepth]) corners.push(new THREE.Vector3(cx, cy, cz));
    /** Encuadre inicial: la planta entera, vista desde arriba y un poco de lado. */
    const homeView = (): { position: THREE.Vector3; target: THREE.Vector3 } => {
      const toCamera = HOME_DIRECTION.clone().normalize();
      const forward = toCamera.clone().negate();
      const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
      const up = new THREE.Vector3().crossVectors(right, forward);
      const tanVertical = Math.tan(THREE.MathUtils.degToRad(ORBIT_FOV) / 2);
      const tanHorizontal = tanVertical * camera.aspect;
      const target = new THREE.Vector3(0, ceiling / 2, 0);
      const relative = new THREE.Vector3();
      let distance = span * 2;
      // En unas pocas vueltas: centrar lo que se ve y acercarse hasta que llene la vista.
      for (let round = 0; round < 6; round++) {
        let left = Infinity;
        let rightmost = -Infinity;
        let bottom = Infinity;
        let top = -Infinity;
        for (const corner of corners) {
          relative.subVectors(corner, target);
          const depth = Math.max(0.01, relative.dot(forward) + distance);
          const x = relative.dot(right) / (depth * tanHorizontal);
          const y = relative.dot(up) / (depth * tanVertical);
          left = Math.min(left, x);
          rightmost = Math.max(rightmost, x);
          bottom = Math.min(bottom, y);
          top = Math.max(top, y);
        }
        target.addScaledVector(right, ((left + rightmost) / 2) * distance * tanHorizontal).addScaledVector(up, ((bottom + top) / 2) * distance * tanVertical);
        distance *= Math.max((rightmost - left) / 2, (top - bottom) / 2) / HOME_FILL;
      }
      controls.maxDistance = Math.max(span * 4, distance * 1.6);
      return { position: target.clone().addScaledVector(toCamera, distance), target };
    };

    /**
     * Dice si la línea que va del ojo a lo que se mira cruza una pieza vertical
     * de la planta (un muro o una hoja de puerta), entre dos alturas.
     */
    const sightCrosses = (eye: THREE.Vector3, focus: THREE.Vector3, a: { x: number; y: number }, b: { x: number; y: number }, fromM: number, toM: number): boolean => {
      const ex = planX(eye);
      const ey = planY(eye);
      const rx = planX(focus) - ex;
      const ry = planY(focus) - ey;
      const sx = b.x - a.x;
      const sy = b.y - a.y;
      const denominator = rx * sy - ry * sx;
      if (Math.abs(denominator) < 1e-12) return false;
      // En qué parte de la línea de visión (t) y de la pieza (u) se cruzan.
      const t = ((a.x - ex) * sy - (a.y - ey) * sx) / denominator;
      const u = ((a.x - ex) * ry - (a.y - ey) * rx) / denominator;
      if (t < 0 || t > 1 || u < 0 || u > 1) return false;
      const height = eye.y + (focus.y - eye.y) * t;
      return height >= fromM && height <= toM;
    };

    /**
     * Una hoja de puerta que queda entre la cámara y lo que se mira de cerca
     * se aclara (un cuadro detrás de la puerta de entrada es muy habitual).
     * Devuelve true mientras alguna esté cambiando.
     */
    const fadeDoors = (dt: number): boolean => {
      const near = viewMode !== "walk" && camera.position.distanceTo(controls.target) <= DOOR_GHOST_RANGE_M;
      let changing = false;
      for (const door of openings.doors) {
        const wanted = near && sightCrosses(camera.position, controls.target, door.a, door.b, 0, door.toM) ? DOOR_GHOST_OPACITY : 1;
        if (door.opacity === wanted) continue;
        const next = door.opacity + (wanted - door.opacity) * (reducedMotion ? 1 : Math.min(1, dt * 9));
        door.setOpacity(Math.abs(next - wanted) < 0.01 ? wanted : next);
        changing = true;
      }
      return changing;
    };

    // ----- Pintado bajo demanda -----
    let frame = 0;
    let lastTime = 0;
    let needsRender = true;
    let disposed = false;
    const animations = new Set<(dt: number) => boolean>();
    const invalidate = () => {
      needsRender = true;
      if (!frame && !disposed) frame = requestAnimationFrame(tick);
    };

    let interior = false;
    const scratch = new THREE.Vector3();
    const updateSurroundings = () => {
      // La cámara no baja del suelo.
      if (camera.position.y < 0.04) {
        camera.position.y = 0.04;
        camera.lookAt(controls.target);
      }
      // Cuanto más cerca se mira, más cerca empieza a verse.
      const distance = camera.position.distanceTo(controls.target);
      const near = viewMode === "walk" ? 0.03 : THREE.MathUtils.clamp(distance * 0.05, 0.004, 0.08);
      if (Math.abs(near - camera.near) > camera.near * 0.02) {
        camera.near = near;
        camera.updateProjectionMatrix();
      }
      // Con la cámara dentro de la vivienda, los muros se pintan macizos.
      const index = cellIndexAt(floorMap, planX(camera.position), planY(camera.position));
      const inside = camera.position.y < ceiling && index >= 0 && floorMap.inside[index] === 1;
      if (inside !== interior) {
        interior = inside;
        walls.setInterior(inside);
        applyLighting(inside);
        labels.group.visible = !inside;
        root.dataset.interior = String(inside);
      }
    };

    const updateHud = () => {
      const distance = camera.position.distanceTo(controls.target);
      root.dataset.distance = distance.toFixed(3);
      root.dataset.fov = camera.fov.toFixed(1);
      const bar = scaleBarRef.current;
      const text = scaleTextRef.current;
      if (bar && text) {
        bar.style.display = viewMode === "walk" ? "none" : "";
        if (viewMode === "walk") {
          text.textContent = `Zoom ×${formatNumber(Math.tan(THREE.MathUtils.degToRad(WALK_FOV) / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2), 1)}`;
        } else {
          // La mayor medida «redonda» que cabe en unos 120 px.
          const scale = metersPerPixel(distance);
          const limit = scale * 120;
          const power = Math.pow(10, Math.floor(Math.log10(limit)));
          const nice = [5, 2, 1].map((digit) => digit * power).find((value) => value <= limit) ?? power;
          bar.style.width = `${Math.round(nice / scale)}px`;
          text.textContent = lengthLabel(nice);
        }
      }
      const where = placeRef.current;
      if (where) {
        const id = viewMode === "walk" ? roomIdAt(floorMap, planX(camera.position), planY(camera.position)) : 0;
        const room = id > 0 ? analysis.rooms.find((item) => item.id === id) : undefined;
        const name = room ? `${room.name} · ${formatNumber(room.areaM2, 1)} m²` : "";
        if (where.textContent !== name) where.textContent = name;
        where.style.display = name ? "" : "none";
        root.dataset.room = room ? room.name : "";
      }
    };

    function tick(now: number) {
      frame = 0;
      if (disposed) return;
      const dt = lastTime ? Math.min(0.05, (now - lastTime) / 1000) : 0.016;
      lastTime = now;
      let active = false;
      for (const animation of [...animations]) {
        if (animation(dt)) active = true;
        else animations.delete(animation);
      }
      if (controls.enabled && controls.update()) active = true;
      updateSurroundings();
      if (fadeDoors(dt)) active = true;
      if (needsRender || active) {
        needsRender = false;
        if (labels.group.visible) labels.layout(camera, viewportWidth, viewportHeight);
        renderer.render(scene, camera);
        updateHud();
      }
      if (active && !frame) frame = requestAnimationFrame(tick);
      if (!active) lastTime = 0;
    }
    controls.addEventListener("change", invalidate);

    // ----- Movimientos de cámara -----
    let flight: { cancel: () => void } | null = null;
    /** Lleva la cámara a otro sitio con un movimiento suave. */
    const flyTo = (position: THREE.Vector3, target: THREE.Vector3, options: { fov?: number; duration?: number; onDone?: () => void } = {}) => {
      flight?.cancel();
      const fromPosition = camera.position.clone();
      const fromOffset = controls.target.clone().sub(camera.position);
      const toOffset = target.clone().sub(position);
      const fromDistance = Math.max(1e-4, fromOffset.length());
      const toDistance = Math.max(1e-4, toOffset.length());
      const fromDirection = fromOffset.clone().divideScalar(fromDistance);
      const turn = new THREE.Quaternion().setFromUnitVectors(fromDirection, toOffset.clone().divideScalar(toDistance));
      const identity = new THREE.Quaternion();
      const partial = new THREE.Quaternion();
      const fromFov = camera.fov;
      const duration = reducedMotion ? 0 : (options.duration ?? 750);
      let elapsed = 0;
      controls.enabled = false;
      const step = (dt: number): boolean => {
        elapsed += dt * 1000;
        const t = duration <= 0 ? 1 : Math.min(1, elapsed / duration);
        const k = easeInOut(t);
        camera.position.lerpVectors(fromPosition, position, k);
        // La dirección gira poco a poco y la distancia al punto de giro cambia en proporción.
        partial.slerpQuaternions(identity, turn, k);
        const distance = fromDistance * Math.pow(toDistance / fromDistance, k);
        controls.target.copy(fromDirection).applyQuaternion(partial).multiplyScalar(distance).add(camera.position);
        if (options.fov !== undefined) {
          camera.fov = fromFov + (options.fov - fromFov) * k;
          camera.updateProjectionMatrix();
        }
        camera.lookAt(controls.target);
        needsRender = true;
        if (t < 1) return true;
        camera.position.copy(position);
        controls.target.copy(target);
        camera.lookAt(target);
        flight = null;
        controls.enabled = true;
        options.onDone?.();
        return false;
      };
      flight = {
        cancel: () => {
          animations.delete(step);
          flight = null;
          controls.enabled = true;
        },
      };
      animations.add(step);
      invalidate();
    };

    /** `true` desde que el usuario mueve la cámara: a partir de ahí no se le recoloca al cambiar el tamaño. */
    let moved = false;
    const jumpHome = () => {
      const home = homeView();
      camera.position.copy(home.position);
      controls.target.copy(home.target);
      camera.fov = ORBIT_FOV;
      camera.updateProjectionMatrix();
      camera.lookAt(home.target);
      controls.update();
      moved = false;
    };

    // ----- Recorrido interior -----
    const canStand = (x: number, z: number): boolean => {
      for (let i = 0; i < 9; i++) {
        const angle = (i / 8) * Math.PI * 2;
        const reach = i === 8 ? 0 : BODY_RADIUS_M;
        const index = cellIndexAt(floorMap, x + Math.cos(angle) * reach + centerX, centerY - (z + Math.sin(angle) * reach));
        if (index < 0 || model.walkable[index] !== 1) return false;
      }
      return true;
    };
    /** Metros libres para caminar desde un sitio en una dirección. */
    const freeRun = (x: number, z: number, angle: number): number => {
      const dx = Math.cos(angle);
      const dz = Math.sin(angle);
      let reach = 0;
      while (reach < 14 && canStand(x + dx * (reach + 0.1), z + dz * (reach + 0.1))) reach += 0.1;
      return reach;
    };
    /**
     * Sitio por el que se entra y hacia dónde se mira: la estancia que se está
     * mirando (o la mayor, si no se ha movido la cámara), de cara a donde hay
     * más espacio por delante.
     */
    const walkPose = (): { position: THREE.Vector3; target: THREE.Vector3 } | null => {
      const looked = moved ? roomIdAt(floorMap, planX(controls.target), planY(controls.target)) : 0;
      const rooms = [...analysis.rooms].sort((first, second) => (first.id === looked ? -1 : second.id === looked ? 1 : second.areaM2 - first.areaM2));
      let start: THREE.Vector3 | null = null;
      search: for (const room of rooms) {
        const center = place(room.center.x, room.center.y, eyeHeight);
        // El centro puede caer junto a un pilar: se prueba alrededor.
        for (const reach of [0, 0.3, 0.6, 1]) {
          for (let i = 0; i < 8; i++) {
            const angle = (i / 8) * Math.PI * 2;
            const x = center.x + Math.cos(angle) * reach;
            const z = center.z + Math.sin(angle) * reach;
            if (canStand(x, z) && roomIdAt(floorMap, x + centerX, centerY - z) === room.id) {
              start = new THREE.Vector3(x, eyeHeight, z);
              break search;
            }
          }
        }
      }
      if (!start) return null;
      const forward = camera.getWorldDirection(new THREE.Vector3());
      let bestAngle = 0;
      let bestScore = -Infinity;
      for (let i = 0; i < 24; i++) {
        const angle = (i / 24) * Math.PI * 2;
        // A igualdad de espacio libre, mejor hacia donde ya se miraba.
        const score = freeRun(start.x, start.z, angle) + 0.4 * (Math.cos(angle) * forward.x + Math.sin(angle) * forward.z);
        if (score > bestScore) {
          bestScore = score;
          bestAngle = angle;
        }
      }
      return { position: start, target: new THREE.Vector3(start.x + Math.cos(bestAngle) * WALK_PIVOT_M, eyeHeight, start.z + Math.sin(bestAngle) * WALK_PIVOT_M) };
    };
    const keys = new Set<string>();
    let walkGoal: THREE.Vector3 | null = null;
    const tryMove = (dx: number, dz: number): boolean => {
      for (const [mx, mz] of [
        [dx, dz],
        [dx, 0],
        [0, dz],
      ]) {
        if ((mx === 0 && mz === 0) || !canStand(camera.position.x + mx, camera.position.z + mz)) continue;
        camera.position.x += mx;
        camera.position.z += mz;
        controls.target.x += mx;
        controls.target.z += mz;
        return true;
      }
      return false;
    };
    const walkStep = (dt: number): boolean => {
      if (viewMode !== "walk" || flight) return false;
      const forward = camera.getWorldDirection(scratch);
      forward.y = 0;
      if (forward.lengthSq() < 1e-8) forward.set(0, 0, -1);
      forward.normalize();
      const fx = forward.x;
      const fz = forward.z;
      const ahead = (keys.has("forward") ? 1 : 0) - (keys.has("back") ? 1 : 0);
      const aside = (keys.has("right") ? 1 : 0) - (keys.has("left") ? 1 : 0);
      const turning = (keys.has("turnRight") ? 1 : 0) - (keys.has("turnLeft") ? 1 : 0);
      if (turning !== 0) {
        // Girar es mover el punto que se mira alrededor de la cámara.
        const offset = controls.target.clone().sub(camera.position).applyAxisAngle(new THREE.Vector3(0, 1, 0), -turning * TURN_SPEED_RAD_S * dt);
        controls.target.copy(camera.position).add(offset);
        camera.lookAt(controls.target);
      }
      if (ahead !== 0 || aside !== 0) {
        walkGoal = null;
        const length = Math.hypot(ahead, aside);
        const pace = (WALK_SPEED_M_S * dt) / length;
        // A la derecha de quien mira hacia (fx, fz) queda (−fz, fx).
        tryMove((fx * ahead - fz * aside) * pace, (fz * ahead + fx * aside) * pace);
      } else if (walkGoal) {
        const dx = walkGoal.x - camera.position.x;
        const dz = walkGoal.z - camera.position.z;
        const gap = Math.hypot(dx, dz);
        const pace = Math.min(gap, WALK_SPEED_M_S * dt);
        if (gap < 0.03 || !tryMove((dx / gap) * pace, (dz / gap) * pace)) walkGoal = null;
      }
      needsRender = true;
      return keys.size > 0 || walkGoal !== null;
    };
    const startWalking = () => {
      animations.add(walkStep);
      invalidate();
    };

    const setViewMode = (next: ViewMode) => {
      if (next === viewMode) return;
      if (next === "walk") {
        const pose = walkPose();
        if (!pose) {
          // Sin estancias no hay por dónde caminar.
          latest.current.onModeChange("orbit");
          return;
        }
        viewMode = "walk";
        root.dataset.mode = "walk";
        moved = true;
        flyTo(pose.position, pose.target, { fov: WALK_FOV, duration: 950, onDone: applyWalkSetup });
      } else {
        viewMode = "orbit";
        root.dataset.mode = "orbit";
        keys.clear();
        walkGoal = null;
        applyOrbitSetup();
        const home = homeView();
        flyTo(home.position, home.target, { fov: ORBIT_FOV, duration: 950 });
      }
      invalidate();
    };

    // ----- Apuntar con el cursor o con el dedo -----
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const setRay = (clientX: number, clientY: number) => {
      const bounds = canvas.getBoundingClientRect();
      pointerNdc.set(((clientX - bounds.left) / bounds.width) * 2 - 1, -((clientY - bounds.top) / bounds.height) * 2 + 1);
      raycaster.setFromCamera(pointerNdc, camera);
      return bounds;
    };
    const projected = new THREE.Vector3();
    /** Distancia en píxeles de un punto del modelo al cursor, o `null` si queda detrás de la cámara. */
    const screenGap = (point: THREE.Vector3, bounds: DOMRect, clientX: number, clientY: number): number | null => {
      projected.copy(point).project(camera);
      if (projected.z < -1 || projected.z > 1) return null;
      const x = bounds.left + ((projected.x + 1) / 2) * bounds.width;
      const y = bounds.top + ((1 - projected.y) / 2) * bounds.height;
      return Math.hypot(x - clientX, y - clientY);
    };
    const hiddenNow = (): ReadonlySet<string> => state.hidden;
    /** Tubo o mecanismo que hay bajo el cursor (los tubos son finos: se busca con margen). */
    const pickAt = (clientX: number, clientY: number, tolerancePx: number): Pick | null => {
      const bounds = setRay(clientX, clientY);
      const { origin, direction } = raycaster.ray;
      let best: (Pick & { gap: number }) | null = null;
      const consider = (candidate: Pick & { gap: number }) => {
        if (!best || candidate.gap < best.gap - 0.5 || (Math.abs(candidate.gap - best.gap) <= 0.5 && candidate.depth < best.depth)) best = candidate;
      };
      // Mecanismos: mandan sobre el tubo que llega hasta ellos.
      for (const point of model.points) {
        if (point.circuitId && hiddenNow().has(point.circuitId)) continue;
        const position = mechanismPositions.get(point.id)!;
        const gap = screenGap(position, bounds, clientX, clientY);
        if (gap === null) continue;
        const depth = position.distanceTo(origin);
        const sizePx = (point.kind === "panel" ? 0.2 : 0.05) / metersPerPixel(depth);
        const reach = Math.max(tolerancePx + 3, sizePx);
        if (gap <= reach) consider({ kind: "point", circuitId: point.circuitId, pointId: point.id, at: position.clone(), depth, gap: Math.max(0, gap - sizePx) - 1 });
      }
      // Tubos: el punto de cada tramo que pasa más cerca del rayo del cursor.
      const along = new THREE.Vector3();
      const between = new THREE.Vector3();
      const closest = new THREE.Vector3();
      for (const view of circuitViews.values()) {
        if (hiddenNow().has(view.id)) continue;
        for (const segment of view.segments) {
          along.subVectors(segment.b, segment.a);
          between.subVectors(segment.a, origin);
          const a = along.dot(along);
          const b = along.dot(direction);
          const c = along.dot(between);
          const e = direction.dot(between);
          const denominator = a - b * b;
          const s = denominator < 1e-12 ? 0 : THREE.MathUtils.clamp((b * e - c) / denominator, 0, 1);
          closest.copy(segment.a).addScaledVector(along, s);
          const gap = screenGap(closest, bounds, clientX, clientY);
          if (gap === null) continue;
          const depth = closest.distanceTo(origin);
          const radiusPx = Math.max(CONDUIT_MIN_RADIUS_PX, view.radiusM / metersPerPixel(depth));
          if (gap <= radiusPx + tolerancePx) consider({ kind: "circuit", circuitId: view.id, pointId: segment.pointId, at: closest.clone(), depth, gap: Math.max(0, gap - radiusPx) });
        }
      }
      return best;
    };
    /** Punto del modelo (tubo, mecanismo, muro o suelo) que hay bajo el cursor. */
    const surfaceAt = (clientX: number, clientY: number): { at: THREE.Vector3; depth: number; onFloor: boolean; pick: Pick | null } | null => {
      const pick = pickAt(clientX, clientY, HOVER_TOLERANCE_PX);
      setRay(clientX, clientY);
      const hit = raycaster.intersectObjects([pieces.floor, ...walls.solids()], false)[0];
      // El suelo es una imagen con huecos: fuera de la planta no cuenta.
      const solid = hit && (hit.object !== pieces.floor || (cellIndexAt(floorMap, planX(hit.point), planY(hit.point)) >= 0 && floorMap.inside[cellIndexAt(floorMap, planX(hit.point), planY(hit.point))] === 1)) ? hit : undefined;
      if (pick && (!solid || pick.depth <= solid.distance + 0.05)) return { at: pick.at, depth: pick.depth, onFloor: false, pick };
      if (solid) return { at: solid.point.clone(), depth: solid.distance, onFloor: solid.object === pieces.floor, pick: null };
      return null;
    };

    // ----- Lo elegido y lo resaltado -----
    const state: { hidden: ReadonlySet<string>; selection: ModelSelection | null; highlight: string | null; hover: Pick | null } = {
      hidden: latest.current.hidden,
      selection: latest.current.selection,
      highlight: latest.current.highlight,
      hover: null,
    };
    const refresh = () => {
      const { selection: chosen, hover } = state;
      const chosenCircuit = chosen?.kind === "circuit" ? chosen.id : chosen?.kind === "point" ? (scenePointById.get(chosen.id)?.circuitId ?? null) : null;
      const soft = hover?.circuitId ?? state.highlight;
      for (const view of circuitViews.values()) {
        const shown = !state.hidden.has(view.id);
        view.conduit.visible = shown;
        for (const wire of view.wires) wire.visible = shown;
        const strong = chosenCircuit === view.id;
        const light = soft === view.id;
        const { minRadiusPx, fade } = view.material.userData.controls;
        minRadiusPx.value = strong || light ? CONDUIT_HIGHLIGHT_RADIUS_PX : CONDUIT_MIN_RADIUS_PX;
        fade.value = strong || light ? 1 : chosenCircuit ? 0.2 : soft ? 0.45 : 1;
        view.material.depthWrite = fade.value > 0.9;
        view.material.emissive.copy(view.color).multiplyScalar(strong || light ? 0.34 : 0.16);
        view.conduit.renderOrder = strong ? 7 : light ? 6 : 5;
      }
      for (const point of model.points) {
        const shown = !(point.circuitId && state.hidden.has(point.circuitId));
        mechanisms.get(point.id)!.visible = shown;
        const halo = halos.byPoint.get(point.id);
        if (halo) halo.visible = shown;
      }
      dots.setVisibility((point) => {
        if (point.circuitId && state.hidden.has(point.circuitId)) return 0;
        return chosenCircuit && point.kind !== "panel" && point.circuitId !== chosenCircuit ? 0.3 : 1;
      });
      const markedId = chosen?.kind === "point" ? chosen.id : null;
      const marked = markedId !== null ? mechanismPositions.get(markedId) : undefined;
      marker.visible = marked !== undefined;
      if (marked) marker.position.copy(marked);
      root.dataset.selected = chosen ? (chosen.kind === "circuit" ? chosen.id : `punto-${chosen.id}`) : "";
      invalidate();
    };

    const setHover = (pick: Pick | null, clientX = 0, clientY = 0) => {
      const before = state.hover;
      const same = before?.kind === pick?.kind && before?.circuitId === pick?.circuitId && before?.pointId === pick?.pointId;
      state.hover = pick;
      canvas.style.cursor = pick ? "pointer" : "";
      root.dataset.hover = pick ? (pick.kind === "circuit" ? (pick.circuitId ?? "") : `punto-${pick.pointId}`) : "";
      const tip = tipRef.current;
      if (tip) {
        if (!pick) tip.style.display = "none";
        else {
          const bounds = root.getBoundingClientRect();
          if (!same || tip.style.display === "none") {
            const [title, detail] = describe(pick);
            (tip.firstElementChild as HTMLElement).textContent = title;
            (tip.lastElementChild as HTMLElement).textContent = detail;
          }
          tip.style.display = "";
          const x = Math.min(bounds.width - tip.offsetWidth - 8, Math.max(8, clientX - bounds.left + 14));
          const y = Math.min(bounds.height - tip.offsetHeight - 8, Math.max(8, clientY - bounds.top + 16));
          tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
        }
      }
      if (!same) refresh();
    };
    /** Dos líneas que dicen qué es lo que hay bajo el cursor. */
    const describe = (pick: Pick): [string, string] => {
      if (pick.kind === "point" && pick.pointId !== null) {
        const point = sourcePointById.get(pick.pointId);
        if (point) return [POINT_KIND_NAMES[point.kind], [point.roomName, point.circuitId].filter(Boolean).join(" · ")];
      }
      const circuit = pick.circuitId ? circuitById.get(pick.circuitId) : undefined;
      if (!circuit) return ["", ""];
      return [`${circuit.id} · ${circuit.name}`, `Tubo de ${circuit.conduitMm} mm · ${circuit.conductors} × ${formatNumber(circuit.sectionMm2, circuit.sectionMm2 % 1 === 0 ? 0 : 1)} mm²`];
    };
    const toSelection = (pick: Pick): ModelSelection =>
      pick.kind === "point" && pick.pointId !== null
        ? { kind: "point", id: pick.pointId }
        : { kind: "circuit", id: pick.circuitId ?? "", at: { x: planX(pick.at), y: planY(pick.at), h: pick.at.y } };

    // ----- Ver de cerca -----
    /** Lleva la cámara junto a un tubo, a la distancia a la que se ven sus conductores. */
    /** Dice si desde un sitio se ve un punto sin un muro por medio. */
    const clearOfWalls = (eye: THREE.Vector3, focus: THREE.Vector3): boolean => !model.faces.some((face) => sightCrosses(eye, focus, face.a, face.b, face.fromM, face.toM));
    /** Lo mismo, y además sin una hoja de puerta por medio. */
    const clearSight = (eye: THREE.Vector3, focus: THREE.Vector3): boolean => clearOfWalls(eye, focus) && !model.leaves.some((leaf) => sightCrosses(eye, focus, leaf.a, leaf.b, 0, leaf.toM));
    /** Dice si un sitio está dentro de una estancia o en el paso de un hueco. */
    const standableAt = (spot: THREE.Vector3): boolean => {
      const index = cellIndexAt(floorMap, planX(spot), planY(spot));
      return index >= 0 && model.walkable[index] === 1;
    };
    const closeUpCircuit = (id: string, at: THREE.Vector3 | null) => {
      const view = circuitViews.get(id);
      if (!view || view.segments.length === 0) return;
      // Tramo: el más cercano al punto tocado o, si no hay, el recorrido horizontal más largo.
      let chosen = view.segments[0];
      let focus = new THREE.Vector3();
      if (at) {
        let bestGap = Infinity;
        for (const segment of view.segments) {
          const nearest = new THREE.Line3(segment.a, segment.b).closestPointToPoint(at, true, new THREE.Vector3());
          const gap = nearest.distanceTo(at);
          if (gap < bestGap) {
            bestGap = gap;
            chosen = segment;
            focus = nearest;
          }
        }
      } else {
        let bestLength = -1;
        for (const segment of view.segments) {
          const length = segment.a.distanceTo(segment.b) * (segment.part === "route" ? 1 : 0.25);
          if (length > bestLength) {
            bestLength = length;
            chosen = segment;
          }
        }
        focus.lerpVectors(chosen.a, chosen.b, 0.5);
      }
      const axis = chosen.b.clone().sub(chosen.a).normalize();
      const distance = THREE.MathUtils.clamp((2 * view.radiusM * viewportHeight) / (CLOSE_UP_TUBE_PX * 2 * Math.tan(THREE.MathUtils.degToRad(ORBIT_FOV) / 2)), 0.07, 0.4);
      const options: THREE.Vector3[] = [];
      if (Math.abs(axis.y) > 0.9) {
        // Bajada: se mira de frente a la pared, un poco de lado.
        const point = chosen.pointId !== null ? scenePointById.get(chosen.pointId) : undefined;
        const out = point?.facing ? new THREE.Vector3(point.facing.x, 0, -point.facing.y) : camera.position.clone().sub(focus).setY(0).normalize();
        const aside = new THREE.Vector3(-out.z, 0, out.x);
        for (const sign of [1, -1]) options.push(out.clone().addScaledVector(aside, 0.45 * sign).normalize());
      } else {
        // Tramo horizontal: de lado y desde el lado libre (por debajo si va por el techo).
        const aside = new THREE.Vector3(-axis.z, 0, axis.x);
        const lift = model.routeLevel === "ceiling" ? -0.42 : 0.5;
        for (const sign of [1, -1]) options.push(aside.clone().multiplyScalar(sign).addScaledVector(axis, 0.4).setY(lift).normalize());
      }
      // Mejor desde dentro de una estancia y sin nada por medio. Si no se puede,
      // al menos sin un muro: la hoja de puerta que tape se aclara sola.
      const spotOf = (direction: THREE.Vector3) => focus.clone().addScaledVector(direction, distance);
      const direction =
        options.find((option) => standableAt(spotOf(option)) && clearSight(spotOf(option), focus)) ??
        options.find((option) => standableAt(spotOf(option)) && clearOfWalls(spotOf(option), focus)) ??
        options.find((option) => standableAt(spotOf(option))) ??
        options[0];
      if (viewMode === "walk") {
        viewMode = "orbit";
        root.dataset.mode = "orbit";
        keys.clear();
        walkGoal = null;
        latest.current.onModeChange("orbit");
      }
      applyOrbitSetup();
      moved = true;
      flyTo(focus.clone().addScaledVector(direction, distance), focus, { fov: ORBIT_FOV, duration: 1100 });
    };
    const closeUpPoint = (id: number) => {
      const point = scenePointById.get(id);
      const position = mechanismPositions.get(id);
      if (!point || !position) return;
      // Vistas posibles, de la mejor a la peor: se usa la primera desde la que
      // el mecanismo se ve sin nada por medio. Si en todas hay una hoja de
      // puerta, vale la primera sin muro: la hoja que tape se aclara sola.
      const reach = point.kind === "panel" ? 1.1 : 0.55;
      const options: Array<{ direction: THREE.Vector3; distance: number }> = [];
      if (point.facing) {
        // En una pared: de frente, un poco de lado y algo por encima.
        const out = new THREE.Vector3(point.facing.x, 0, -point.facing.y);
        const aside = new THREE.Vector3(-out.z, 0, out.x);
        for (const scale of [1, 0.7, 0.5]) {
          for (const side of [0.35, -0.35, 0.9, -0.9, 0]) options.push({ direction: out.clone().addScaledVector(aside, side).setY(0.18).normalize(), distance: reach * scale });
        }
      } else if (point.kind === "light") {
        // En el techo: desde abajo, por cualquiera de los cuatro lados.
        for (const scale of [1, 0.7]) {
          for (let turn = 0; turn < 4; turn++) {
            options.push({ direction: new THREE.Vector3(0.5, -0.75, 0.45).applyAxisAngle(new THREE.Vector3(0, 1, 0), (turn * Math.PI) / 2).normalize(), distance: reach * scale });
          }
        }
      } else {
        options.push({ direction: camera.position.clone().sub(position).setY(0).normalize(), distance: reach });
      }
      const eyeOf = (option: { direction: THREE.Vector3; distance: number }) => position.clone().addScaledVector(option.direction, option.distance);
      const view =
        options.find((option) => standableAt(eyeOf(option)) && clearSight(eyeOf(option), position)) ??
        options.find((option) => standableAt(eyeOf(option)) && clearOfWalls(eyeOf(option), position)) ??
        options[0];
      if (viewMode === "walk") {
        viewMode = "orbit";
        root.dataset.mode = "orbit";
        keys.clear();
        walkGoal = null;
        latest.current.onModeChange("orbit");
      }
      applyOrbitSetup();
      moved = true;
      flyTo(eyeOf(view), position, { fov: ORBIT_FOV, duration: 1000 });
    };

    // ----- Órdenes de la página -----
    const zoomBy = (factor: number) => {
      moved = true;
      if (viewMode === "walk") {
        const from = camera.fov;
        const to = THREE.MathUtils.clamp(from / factor, WALK_FOV_MIN, WALK_FOV_MAX);
        let elapsed = 0;
        animations.add((dt) => {
          elapsed += dt;
          const t = reducedMotion ? 1 : Math.min(1, elapsed / 0.22);
          camera.fov = from + (to - from) * easeInOut(t);
          camera.updateProjectionMatrix();
          controls.rotateSpeed = -0.55 * (camera.fov / WALK_FOV);
          needsRender = true;
          return t < 1;
        });
        invalidate();
        return;
      }
      const direction = camera.position.clone().sub(controls.target);
      const distance = direction.length();
      const next = THREE.MathUtils.clamp(distance / factor, controls.minDistance, controls.maxDistance);
      flyTo(controls.target.clone().addScaledVector(direction.normalize(), next), controls.target.clone(), { duration: 260 });
    };
    apiRef.current = {
      zoomBy,
      reset: () => {
        if (viewMode === "walk") {
          moved = false;
          const pose = walkPose();
          moved = true;
          if (pose) flyTo(pose.position, pose.target, { fov: WALK_FOV, duration: 700 });
          return;
        }
        const home = homeView();
        flyTo(home.position, home.target, { fov: ORBIT_FOV, duration: 800, onDone: () => (moved = false) });
      },
      closeUp: (target) => {
        if (target.kind === "point") closeUpPoint(target.id);
        else closeUpCircuit(target.id, target.at ? place(target.at.x, target.at.y, target.at.h) : null);
      },
    };

    // ----- Ratón, dedos y teclado -----
    const touches = new Map<number, { x: number; y: number }>();
    let press: { id: number; x: number; y: number; time: number } | null = null;
    let lastTap: { x: number; y: number; time: number } | null = null;
    let pinch: { gap: number; fov: number } | null = null;
    const wheelGestures = watchWheelGestures(root);
    /** Deja el punto de giro a la distancia de lo que hay bajo el cursor: así el zoom va hacia ahí y no lo atraviesa. */
    const anchorZoom = (clientX: number, clientY: number) => {
      const surface = surfaceAt(clientX, clientY);
      if (!surface) return;
      const forward = camera.getWorldDirection(scratch);
      controls.target.copy(camera.position).addScaledVector(forward, Math.max(controls.minDistance, surface.depth));
    };
    const onWheel = (event: WheelEvent) => {
      // Si el giro de rueda empezó bajando por la página, sigue siendo de la página.
      if (wheelGestures.belongsToPage()) {
        event.stopPropagation();
        return;
      }
      // Con la maqueta ya lejos del todo, alejar más es seguir bajando por la página.
      if (viewMode === "orbit" && event.deltaY > 0 && camera.position.distanceTo(controls.target) >= controls.maxDistance * 0.999) {
        wheelGestures.handToPage();
        event.stopPropagation();
        return;
      }
      flight?.cancel();
      moved = true;
      if (viewMode === "walk") {
        event.preventDefault();
        event.stopPropagation();
        camera.fov = THREE.MathUtils.clamp(camera.fov * Math.exp(event.deltaY * (event.deltaMode === 1 ? 0.04 : 0.0012)), WALK_FOV_MIN, WALK_FOV_MAX);
        camera.updateProjectionMatrix();
        controls.rotateSpeed = -0.55 * (camera.fov / WALK_FOV);
        invalidate();
        return;
      }
      controls.zoomSpeed = WHEEL_ZOOM_SPEED;
      anchorZoom(event.clientX, event.clientY);
    };
    const onPointerDown = (event: PointerEvent) => {
      flight?.cancel();
      moved = true;
      root.focus({ preventScroll: true });
      setHover(null);
      if (event.pointerType === "touch") {
        touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
        controls.zoomSpeed = TOUCH_ZOOM_SPEED;
        if (touches.size === 2) {
          const [first, second] = [...touches.values()];
          press = null;
          if (viewMode === "walk") pinch = { gap: Math.hypot(first.x - second.x, first.y - second.y), fov: camera.fov };
          else anchorZoom((first.x + second.x) / 2, (first.y + second.y) / 2);
          return;
        }
      }
      press = event.isPrimary && event.button === 0 ? { id: event.pointerId, x: event.clientX, y: event.clientY, time: performance.now() } : null;
    };
    let hoverFrame = 0;
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") {
        if (!touches.has(event.pointerId)) return;
        touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (pinch && touches.size === 2) {
          const [first, second] = [...touches.values()];
          const gap = Math.hypot(first.x - second.x, first.y - second.y);
          camera.fov = THREE.MathUtils.clamp(pinch.fov * (pinch.gap / Math.max(1, gap)), WALK_FOV_MIN, WALK_FOV_MAX);
          camera.updateProjectionMatrix();
          controls.rotateSpeed = -0.55 * (camera.fov / WALK_FOV);
          invalidate();
        }
        return;
      }
      if (event.buttons !== 0 || flight) return;
      // Como mucho una búsqueda por fotograma.
      const { clientX, clientY } = event;
      if (hoverFrame) cancelAnimationFrame(hoverFrame);
      hoverFrame = requestAnimationFrame(() => {
        hoverFrame = 0;
        if (!disposed) setHover(pickAt(clientX, clientY, HOVER_TOLERANCE_PX), clientX, clientY);
      });
    };
    const onTap = (clientX: number, clientY: number, touch: boolean) => {
      const now = performance.now();
      const double = lastTap !== null && now - lastTap.time < DOUBLE_TAP_MS && Math.hypot(lastTap.x - clientX, lastTap.y - clientY) < 28;
      lastTap = double ? null : { x: clientX, y: clientY, time: now };
      const pick = pickAt(clientX, clientY, touch ? TOUCH_TOLERANCE_PX : HOVER_TOLERANCE_PX);
      if (double && viewMode === "orbit") {
        // Doble clic: acercarse a lo que se ha tocado.
        if (pick) {
          latest.current.onSelect(toSelection(pick));
          if (pick.kind === "point" && pick.pointId !== null) closeUpPoint(pick.pointId);
          else if (pick.circuitId) closeUpCircuit(pick.circuitId, pick.at);
          return;
        }
        const surface = surfaceAt(clientX, clientY);
        if (!surface) return;
        const back = camera.position.clone().sub(surface.at);
        const distance = Math.max(0.5, back.length() * 0.4);
        flyTo(surface.at.clone().addScaledVector(back.normalize(), distance), surface.at, { duration: 650 });
        return;
      }
      if (pick) {
        latest.current.onSelect(toSelection(pick));
        return;
      }
      if (viewMode === "walk") {
        const surface = surfaceAt(clientX, clientY);
        if (surface?.onFloor) {
          walkGoal = surface.at.clone();
          startWalking();
          return;
        }
      }
      if (state.selection) latest.current.onSelect(null);
    };
    const onPointerUp = (event: PointerEvent) => {
      const wasTouch = touches.delete(event.pointerId);
      if (touches.size < 2) pinch = null;
      const started = press;
      if (!started || started.id !== event.pointerId) return;
      press = null;
      if (event.type === "pointercancel") return;
      if (Math.hypot(event.clientX - started.x, event.clientY - started.y) > TAP_MOVE_PX || performance.now() - started.time > TAP_TIME_MS) return;
      onTap(event.clientX, event.clientY, wasTouch);
    };
    const onPointerLeave = () => setHover(null);

    const KEY_ACTIONS: Record<string, string> = {
      ArrowUp: "forward",
      ArrowDown: "back",
      ArrowLeft: "turnLeft",
      ArrowRight: "turnRight",
      w: "forward",
      s: "back",
      a: "left",
      d: "right",
      q: "turnLeft",
      e: "turnRight",
    };
    const orbitBy = (azimuth: number, polar: number) => {
      const offset = camera.position.clone().sub(controls.target);
      const spherical = new THREE.Spherical().setFromVector3(offset);
      spherical.theta += azimuth;
      spherical.phi = THREE.MathUtils.clamp(spherical.phi + polar, controls.minPolarAngle + 0.01, controls.maxPolarAngle - 0.01);
      camera.position.copy(controls.target).add(offset.setFromSpherical(spherical));
      camera.lookAt(controls.target);
      moved = true;
      invalidate();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      if (key === "+" || key === "=" || key === "-") {
        event.preventDefault();
        zoomBy(key === "-" ? 1 / 1.5 : 1.5);
        return;
      }
      if (key === "Escape" && state.selection) {
        // La tecla ya ha servido: que no cierre además la pantalla completa.
        event.stopPropagation();
        latest.current.onSelect(null);
        return;
      }
      const action = KEY_ACTIONS[key];
      if (!action) return;
      event.preventDefault();
      flight?.cancel();
      if (viewMode === "walk") {
        keys.add(action);
        startWalking();
        return;
      }
      const stride = 0.12;
      if (action === "turnLeft" || action === "left") orbitBy(-stride, 0);
      else if (action === "turnRight" || action === "right") orbitBy(stride, 0);
      else if (action === "forward") orbitBy(0, -stride);
      else orbitBy(0, stride);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      const action = KEY_ACTIONS[key];
      if (action) keys.delete(action);
    };
    const onBlur = () => keys.clear();

    // En la fase de captura: van antes que los controles de three.js.
    root.addEventListener("wheel", onWheel, { capture: true, passive: false });
    root.addEventListener("pointerdown", onPointerDown, { capture: true });
    root.addEventListener("pointermove", onPointerMove);
    root.addEventListener("pointerup", onPointerUp);
    root.addEventListener("pointercancel", onPointerUp);
    root.addEventListener("pointerleave", onPointerLeave);
    root.addEventListener("keydown", onKeyDown);
    root.addEventListener("keyup", onKeyUp);
    root.addEventListener("blur", onBlur);

    // ----- Tamaño -----
    const resize = () => {
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (width === 0 || height === 0) return;
      viewportWidth = width;
      viewportHeight = height;
      shared.viewportHeight.value = height;
      renderer.setSize(width, height, false);
      canvas.style.width = "100%";
      canvas.style.height = "100%";
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      if (!moved && viewMode === "orbit" && !flight) jumpHome();
      invalidate();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();

    engineRef.current = {
      setHidden: (next) => {
        state.hidden = next;
        refresh();
      },
      setEmphasis: (nextSelection, nextHighlight) => {
        state.selection = nextSelection;
        state.highlight = nextHighlight;
        refresh();
      },
      setMode: setViewMode,
    };
    refresh();
    renderer.shadowMap.needsUpdate = true;
    root.dataset.mode = "orbit";
    root.dataset.interior = "false";
    if (latest.current.mode === "walk") setViewMode("walk");
    // Marca para las pruebas: la escena ya está montada.
    root.dataset.ready = "true";

    return () => {
      disposed = true;
      engineRef.current = null;
      apiRef.current = null;
      root.dataset.ready = "false";
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
      if (hoverFrame) cancelAnimationFrame(hoverFrame);
      root.removeEventListener("wheel", onWheel, { capture: true });
      root.removeEventListener("pointerdown", onPointerDown, { capture: true });
      root.removeEventListener("pointermove", onPointerMove);
      root.removeEventListener("pointerup", onPointerUp);
      root.removeEventListener("pointercancel", onPointerUp);
      root.removeEventListener("pointerleave", onPointerLeave);
      root.removeEventListener("keydown", onKeyDown);
      root.removeEventListener("keyup", onKeyUp);
      root.removeEventListener("blur", onBlur);
      wheelGestures.dispose();
      controls.removeEventListener("change", invalidate);
      controls.dispose();
      for (const item of disposables) item.dispose();
      renderer.dispose();
      canvas.remove();
    };
  }, [analysis, themeKey, apiRef]);

  useEffect(() => {
    engineRef.current?.setHidden(hidden);
  }, [hidden]);

  useEffect(() => {
    engineRef.current?.setEmphasis(selection, highlight);
  }, [selection, highlight]);

  useEffect(() => {
    engineRef.current?.setMode(mode);
  }, [mode]);

  return (
    <div
      ref={rootRef}
      className="relative h-full w-full touch-none overflow-hidden outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      data-ready="false"
      tabIndex={0}
      role="application"
      aria-label="Modelo 3D de la planta con el recorrido de los circuitos. Flechas para girar o caminar, más y menos para acercar o alejar."
    >
      <div ref={hostRef} className="absolute inset-0 cursor-grab active:cursor-grabbing" />
      {/* Escala: cuánto mide en la realidad lo que se está viendo. */}
      <div className="pointer-events-none absolute bottom-3 left-3 flex flex-col items-start gap-1">
        <div ref={placeRef} className="rounded-control bg-card/90 px-2.5 py-1 text-sm font-medium text-foreground shadow-card" style={{ display: "none" }} />
        <div className="flex items-end gap-2 rounded-control bg-card/85 px-2 py-1 shadow-card">
          <div ref={scaleBarRef} className="h-1.5 border-x-2 border-b-2 border-foreground" style={{ width: 0 }} />
          <span ref={scaleTextRef} className="font-mono text-xs leading-none font-medium text-foreground" />
        </div>
      </div>
      {/* Ficha breve de lo que hay bajo el cursor. */}
      <div ref={tipRef} className="pointer-events-none absolute top-0 left-0 max-w-64 rounded-control bg-foreground px-2.5 py-1.5 text-background shadow-raised" style={{ display: "none" }}>
        <p className="text-sm leading-snug font-semibold" />
        <p className="text-xs leading-snug opacity-80" />
      </div>
    </div>
  );
}
