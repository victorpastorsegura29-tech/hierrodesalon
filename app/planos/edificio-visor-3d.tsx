"use client";

// Visor 3D de un edificio: las plantas elegidas, una encima de otra en su
// cota (o separadas, para ver cada una), con el suelo de cada vivienda, local u
// oficina de su color. Enseña uno de los dos modelos, nunca los dos a la vez:
//  - eléctrico: los tubos de cada circuito, sus subidas entre plantas, las
//    derivaciones individuales y la línea general de alimentación;
//  - telecomunicaciones: la red interior de cada unidad desde su PAU, la
//    canalización secundaria, la principal y los recintos.
//
// Como el visor de una planta, solo se vuelve a pintar cuando cambia algo o se
// mueve la cámara. Todo lo que enseña sale de la medición: aquí no se calcula
// ningún metro.

import { useEffect, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { formatNumber } from "@/lib/formato";
import type { PlanAnalysis } from "@/lib/planos/analizar";
import type { Segment } from "@/lib/planos/aplanar";
import type { Point2 } from "@/lib/planos/dxf";
import type { BuildingAnalysis, BuildingFloor } from "@/lib/planos/edificio";
import { buildPlanScene, cellIndexAt, type PlanScene } from "@/lib/planos/escena";
import type { TelecomCable } from "@/lib/planos/teleco";
import { UNIT_TYPE_NAMES } from "@/lib/planos/unidades";
import { circuitColor, LINK_COLORS, TELECOM_COLORS, UNIT_TYPE_COLORS } from "./colores";
import { watchWheelGestures } from "./gesto-rueda";
import { buildFarDots, buildRoomLabel, buildWallPieces, readPalette, type Palette, type Placer, type Tracker } from "./visor-piezas";
import { buildTubeGeometry, createConduitMaterial, type ConduitShared } from "./visor-tubos";

export type BuildingModelKind = "electric" | "telecom";

/** Órdenes que la página puede dar al visor del edificio. */
export interface BuildingViewerApi {
  zoomBy: (factor: number) => void;
  reset: () => void;
}

interface BuildingViewer3DProps {
  building: BuildingAnalysis;
  /** Plantas que se enseñan (claves), en cualquier combinación. */
  floorKeys: ReadonlyArray<string>;
  /** Plantas separadas en altura, para ver cada una por dentro. */
  separated: boolean;
  model: BuildingModelKind;
  /** Unidad resaltada (clave), o `null`. */
  selectedUnit: string | null;
  onSelectUnit: (key: string | null) => void;
  apiRef: RefObject<BuildingViewerApi | null>;
  /** Píxeles que tapa por la izquierda la ficha de la unidad elegida (0 si no tapa nada). */
  coverLeft?: number;
  /** Se llama si el navegador no puede dibujar en 3D. */
  onUnavailable: () => void;
}

// Criterios del visor (solo dibujo, no son datos de la medición).
const FOV = 40;
/** Desde dónde se mira el edificio al empezar: algo más bajo que en una planta, para ver las plantas apiladas. */
const HOME_DIRECTION = new THREE.Vector3(-0.5, 0.72, 0.9);
const HOME_FILL = 0.88;
const SUN_DIRECTION = new THREE.Vector3(-0.4, 1, 0.35);
/** Píxeles de la imagen del suelo de cada planta en su lado más largo. */
const SLAB_TEXTURE_PX = 384;
/** Cuánto del color de la unidad lleva el suelo: normal, elegida y las demás cuando hay una elegida. */
const SLAB_TINT = { normal: 0.42, chosen: 0.85, others: 0.12 };
/** Grosor con el que se dibuja el forjado bajo cada planta, en metros. */
const SLAB_DRAW_M = 0.18;
/** A qué distancia del techo (o del suelo) se dibujan las líneas de la parte común. */
const LINK_INSET_M = 0.12;
/** Radio con el que se dibujan: derivación individual (tubo de 32 mm), LGA y canalización principal. */
const INDIVIDUAL_RADIUS_M = 0.016;
const GENERAL_RADIUS_M = 0.045;
const PRINCIPAL_RADIUS_M = 0.04;
const TELECOM_RADIUS_M = 0.01;
const SECONDARY_RADIUS_M = 0.02;
const TAP_MOVE_PX = 7;
const TAP_TIME_MS = 450;
const WHEEL_ZOOM_SPEED = 2.4;

/** Cable de cada servicio de telecomunicaciones (como en el cálculo). */
const CABLE_OF_SERVICE: Record<string, TelecomCable | null> = { data: "utp", rtv: "coax", tba: "coax", fiber: "fiber", configurable: null, generic: null };

/** Escenas de cada planta ya preparadas: no cambian al elegir plantas ni al cambiar de modelo. */
const sceneCache = new WeakMap<PlanAnalysis, PlanScene>();
function sceneOf(analysis: PlanAnalysis): PlanScene {
  let scene = sceneCache.get(analysis);
  if (!scene) {
    scene = buildPlanScene(analysis);
    sceneCache.set(analysis, scene);
  }
  return scene;
}

const easeInOut = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Separación extra entre plantas cuando se separan, en metros. */
function separationGap(span: number, heightM: number): number {
  return THREE.MathUtils.clamp(span * 0.22, heightM * 0.9, heightM * 2.4);
}

/** Suelo de una planta pintado por unidades, en una imagen que se puede repintar al elegir otra unidad. */
function createSlab(floor: BuildingFloor, building: BuildingAnalysis, palette: Palette, track: Tracker) {
  const { grid, roomIds, inside } = floor.analysis.floor;
  const step = Math.max(1, Math.ceil(Math.max(grid.nx, grid.ny) / SLAB_TEXTURE_PX));
  const width = Math.ceil(grid.nx / step);
  const height = Math.ceil(grid.ny / step);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  const image = context.createImageData(width, height);
  const texture = track(new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;
  // Tipo de la unidad de cada estancia.
  const typeOf = new Map(building.units.map((unit) => [unit.key, unit.type]));
  const srgb = (color: THREE.Color) => color.clone().convertLinearToSRGB();
  const base = srgb(palette.floor);
  const footprint = srgb(palette.footprint);
  const tints = new Map(Object.entries(UNIT_TYPE_COLORS).map(([type, color]) => [type, new THREE.Color(color)]));
  const working = new THREE.Color();
  const paint = (selected: string | null) => {
    for (let py = 0; py < height; py++) {
      for (let px = 0; px < width; px++) {
        const cell = Math.min(grid.ny - 1, py * step) * grid.nx + Math.min(grid.nx - 1, px * step);
        const offset = ((height - 1 - py) * width + px) * 4;
        const room = roomIds[cell];
        if (room > 0) {
          const unit = floor.roomUnits[room];
          const tint = tints.get(typeOf.get(unit) ?? "common") ?? tints.get("common")!;
          const share = selected === null ? SLAB_TINT.normal : unit === selected ? SLAB_TINT.chosen : SLAB_TINT.others;
          working.copy(base).lerp(tint, share);
        } else if (inside[cell] === 1) {
          working.copy(footprint);
        } else {
          image.data[offset + 3] = 0;
          continue;
        }
        image.data[offset] = Math.round(working.r * 255);
        image.data[offset + 1] = Math.round(working.g * 255);
        image.data[offset + 2] = Math.round(working.b * 255);
        image.data[offset + 3] = 255;
      }
    }
    context.putImageData(image, 0, 0);
    texture.needsUpdate = true;
  };
  return { texture, paint, size: { width: grid.nx * grid.cell, height: grid.ny * grid.cell }, origin: { x: grid.originX, y: grid.originY } };
}

/** Tubo hecho de tramos con su material (grosor mínimo en pantalla, como los circuitos). */
function tubeMesh(segments: Array<{ a: THREE.Vector3; b: THREE.Vector3 }>, color: string, radiusM: number, shared: ConduitShared, track: Tracker): THREE.Mesh | null {
  const useful = segments.filter((segment) => segment.a.distanceToSquared(segment.b) > 1e-10);
  if (useful.length === 0) return null;
  const mesh = new THREE.Mesh(track(buildTubeGeometry(useful, { radialSegments: 10 })), track(createConduitMaterial(color, radiusM, shared)));
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return mesh;
}

/** Caja sencilla (cuadro de contadores, PAU, recinto...), apoyada en su altura de montaje. */
function boxMesh(size: [number, number, number], color: string, track: Tracker): THREE.Mesh {
  const mesh = new THREE.Mesh(track(new THREE.BoxGeometry(...size)), track(new THREE.MeshStandardMaterial({ color, roughness: 0.6 })));
  return mesh;
}

interface FloorView {
  floor: BuildingFloor;
  group: THREE.Group;
  /** Cota de la planta sin separar y lo que sube al separarla. */
  baseY: number;
  liftY: number;
  slab: THREE.Mesh;
  paint: (selected: string | null) => void;
  place: Placer;
  /** Rótulos de las unidades (para escalarlos con la distancia). */
  labels: THREE.Sprite[];
}

/** Lo que el visor necesita que le digan cuando cambian las propiedades. */
interface Engine {
  setSeparated: (separated: boolean) => void;
  setSelected: (key: string | null) => void;
  setCover: (px: number) => void;
}

export default function BuildingViewer3D({ building, floorKeys, separated, model, selectedUnit, onSelectUnit, apiRef, coverLeft = 0, onUnavailable }: BuildingViewer3DProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const [themeKey, setThemeKey] = useState(0);
  const latest = useRef({ separated, selectedUnit, onSelectUnit, coverLeft, onUnavailable });
  useEffect(() => {
    latest.current = { separated, selectedUnit, onSelectUnit, coverLeft, onUnavailable };
  });
  const keysText = floorKeys.join("|");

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

    // ----- Plantas que se enseñan -----
    const chosen = new Set(keysText.split("|"));
    const floors = building.floors.filter((floor) => chosen.has(floor.key));
    const palette = readPalette();
    const scenes = new Map(floors.map((floor) => [floor.key, sceneOf(floor.analysis)]));
    // Encuadre en planta de todas las plantas elegidas (coordenadas del edificio).
    const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const floor of floors) {
      const b = scenes.get(floor.key)!.bounds;
      bounds.minX = Math.min(bounds.minX, b.minX + floor.offset.x);
      bounds.maxX = Math.max(bounds.maxX, b.maxX + floor.offset.x);
      bounds.minY = Math.min(bounds.minY, b.minY + floor.offset.y);
      bounds.maxY = Math.max(bounds.maxY, b.maxY + floor.offset.y);
    }
    if (!Number.isFinite(bounds.minX)) Object.assign(bounds, { minX: 0, minY: 0, maxX: 1, maxY: 1 });
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerY = (bounds.minY + bounds.maxY) / 2;
    const span = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, 6);
    const typicalHeight = floors[0]?.heightM ?? 3;
    const gap = separationGap(span, typicalHeight);
    const lowest = floors.length > 0 ? Math.min(...floors.map((floor) => floor.elevationM)) : 0;
    const unitByKey = new Map(building.units.map((unit) => [unit.key, unit]));
    const routeLevel = building.options.plan.routeLevel;
    /** Altura a la que van las líneas de la parte común en una planta (bajo el techo o sobre el suelo). */
    const linkLevel = (floor: BuildingFloor) => (routeLevel === "ceiling" ? floor.clearHeightM - LINK_INSET_M : LINK_INSET_M);

    const scene = new THREE.Scene();
    const sky = new THREE.HemisphereLight(palette.dark ? 0xe6ecff : 0xf4f7ff, palette.dark ? 0x8793ad : 0xe9edf3, palette.dark ? 1.4 : 1.6);
    const sun = new THREE.DirectionalLight(palette.dark ? 0xffffff : 0xfff3e0, palette.dark ? 1.4 : 1.7);
    sun.position.copy(SUN_DIRECTION).normalize().multiplyScalar(span * 3);
    const bounce = new THREE.DirectionalLight(0xffffff, 0.5);
    bounce.position.set(0.3, -1, -0.25);
    scene.add(sky, sun, bounce);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    const environment = track(pmrem.fromScene(room, 0.04));
    room.dispose();
    pmrem.dispose();
    scene.environment = environment.texture;
    scene.environmentIntensity = 0.12;

    const shared = { viewportHeight: { value: 1 }, pixelRatio: { value: pixelRatio } };
    const slabSideMaterial = track(new THREE.MeshLambertMaterial({ color: palette.cap }));
    const ghostMaterial = track(new THREE.MeshBasicMaterial({ color: palette.mutedForeground, transparent: true, opacity: palette.dark ? 0.16 : 0.12, depthWrite: false, side: THREE.DoubleSide }));

    // ----- Cada planta, en su grupo (separar plantas es subir los grupos) -----
    const views: FloorView[] = [];
    floors.forEach((floor, index) => {
      const planScene = scenes.get(floor.key)!;
      const group = new THREE.Group();
      const place: Placer = (x, y, h) => new THREE.Vector3(x + floor.offset.x - centerX, h, -(y + floor.offset.y - centerY));
      // Suelo pintado por unidades.
      const slabData = createSlab(floor, building, palette, track);
      const plane = track(new THREE.PlaneGeometry(slabData.size.width, slabData.size.height));
      const slab = new THREE.Mesh(plane, track(new THREE.MeshLambertMaterial({ map: slabData.texture, alphaTest: 0.5 })));
      slab.rotation.x = -Math.PI / 2;
      slab.position.copy(place(slabData.origin.x + slabData.size.width / 2, slabData.origin.y + slabData.size.height / 2, 0.004));
      group.add(slab);
      // Forjado: el canto de la planta, para que se lea como un piso de verdad.
      {
        const width = planScene.bounds.maxX - planScene.bounds.minX;
        const depth = planScene.bounds.maxY - planScene.bounds.minY;
        const box = new THREE.Mesh(track(new THREE.BoxGeometry(width, SLAB_DRAW_M, depth)), slabSideMaterial);
        box.position.copy(place((planScene.bounds.minX + planScene.bounds.maxX) / 2, (planScene.bounds.minY + planScene.bounds.maxY) / 2, -SLAB_DRAW_M / 2 - 0.002));
        group.add(box);
        // Copias de una planta tipo: solo su huella, en su cota.
        for (let copy = 1; copy < floor.repeat; copy++) {
          const ghost = new THREE.Mesh(track(new THREE.BoxGeometry(width, floor.clearHeightM, depth)), ghostMaterial);
          ghost.position.copy(place((planScene.bounds.minX + planScene.bounds.maxX) / 2, (planScene.bounds.minY + planScene.bounds.maxY) / 2, copy * floor.heightM + floor.clearHeightM / 2));
          group.add(ghost);
        }
      }
      // Muros.
      group.add(buildWallPieces(planScene, place, palette, track).group);

      // Mecanismos como puntos de color (los de su modelo).
      const points = planScene.points.filter((point) => point.kind !== "ignored" && (model === "telecom" ? point.kind === "telecom" : point.kind !== "telecom"));
      if (points.length > 0) group.add(buildFarDots({ ...planScene, points }, place, palette, track, shared).object);

      if (model === "electric") {
        for (const circuit of planScene.circuits) {
          const segments = circuit.runs.map((run) => ({ a: place(run.a.x, run.a.y, run.a.h), b: place(run.b.x, run.b.y, run.b.h) }));
          const mesh = tubeMesh(segments, circuitColor(circuit.code), circuit.conduitRadiusM, shared, track);
          if (mesh) group.add(mesh);
        }
        // Derivaciones individuales y LGA por esta planta.
        const level = linkLevel(floor);
        const flat = (segments: Segment[]) => segments.map((segment) => ({ a: place(segment.a.x, segment.a.y, level), b: place(segment.b.x, segment.b.y, level) }));
        const individual = building.links.lines.flatMap((line) => line.parts.filter((part) => part.floorKey === floor.key).flatMap((part) => flat(part.segments)));
        const individualMesh = tubeMesh(individual, LINK_COLORS.individual, INDIVIDUAL_RADIUS_M, shared, track);
        if (individualMesh) group.add(individualMesh);
        const general = building.links.general?.parts.filter((part) => part.floorKey === floor.key).flatMap((part) => flat(part.segments)) ?? [];
        const generalMesh = tubeMesh(general, LINK_COLORS.general, GENERAL_RADIUS_M, shared, track);
        if (generalMesh) group.add(generalMesh);
        // Centralización de contadores y caja general de protección.
        for (const meters of building.links.meters) {
          if (meters.floorKey !== floor.key) continue;
          const box = boxMesh([1.2, 1.5, 0.3], palette.dark ? "#94a3b8" : "#475569", track);
          box.position.copy(place(meters.position.x, meters.position.y, building.options.link.heightsM.meters));
          group.add(box);
        }
        if (building.links.cgp?.floorKey === floor.key) {
          const box = boxMesh([0.45, 0.6, 0.2], LINK_COLORS.general, track);
          box.position.copy(place(building.links.cgp.position.x, building.links.cgp.position.y, building.options.link.heightsM.cgp));
          group.add(box);
        }
      } else {
        const level = routeLevel === "ceiling" ? floor.clearHeightM - 0.2 : 0.08;
        const byCable = new Map<TelecomCable | "other", Array<{ a: THREE.Vector3; b: THREE.Vector3 }>>();
        const secondary: Array<{ a: THREE.Vector3; b: THREE.Vector3 }> = [];
        for (const unit of building.telecom.units) {
          for (const outlet of unit.outlets) {
            if (outlet.floorKey !== floor.key) continue;
            const cable = outlet.services.map((service) => CABLE_OF_SERVICE[service]).find((value) => value) ?? "other";
            const list = byCable.get(cable) ?? [];
            for (const segment of outlet.segments) list.push({ a: place(segment.a.x, segment.a.y, level), b: place(segment.b.x, segment.b.y, level) });
            // Bajada hasta la toma.
            const last = outlet.segments.at(-1)?.b ?? outlet.position;
            list.push({ a: place(last.x, last.y, level), b: place(outlet.position.x, outlet.position.y, outlet.heightM) });
            byCable.set(cable, list);
          }
          if (unit.secondary?.floorKey === floor.key) {
            for (const segment of unit.secondary.segments) secondary.push({ a: place(segment.a.x, segment.a.y, level), b: place(segment.b.x, segment.b.y, level) });
          }
          if (unit.pau?.floorKey === floor.key) {
            const box = boxMesh([0.3, 0.4, 0.1], TELECOM_COLORS.pau, track);
            box.position.copy(place(unit.pau.position.x, unit.pau.position.y, building.options.telecomHeightsM.pau));
            group.add(box);
          }
        }
        for (const [cable, segments] of byCable) {
          const mesh = tubeMesh(segments, TELECOM_COLORS[cable], TELECOM_RADIUS_M, shared, track);
          if (mesh) group.add(mesh);
        }
        const secondaryMesh = tubeMesh(secondary, TELECOM_COLORS.secondary, SECONDARY_RADIUS_M, shared, track);
        if (secondaryMesh) group.add(secondaryMesh);
        for (const register of building.telecom.secondaryRegisters) {
          if (register.floorKey !== floor.key) continue;
          const box = boxMesh([0.45, 0.45, 0.15], TELECOM_COLORS.secondary, track);
          box.position.copy(place(register.position.x, register.position.y, Math.min(2, floor.clearHeightM - 0.4)));
          group.add(box);
        }
        for (const enclosure of building.telecom.enclosures) {
          if (enclosure.floorKey !== floor.key) continue;
          const box = boxMesh([0.8, 1.8, 0.45], TELECOM_COLORS.principal, track);
          box.position.copy(place(enclosure.position.x, enclosure.position.y, 0.9));
          group.add(box);
          const label = buildRoomLabel(enclosure.kind.toUpperCase(), "Recinto de telecomunicaciones", palette, track);
          label.position.copy(place(enclosure.position.x, enclosure.position.y, 2.2));
          group.add(label);
        }
      }

      // Rótulos de las unidades: en la estancia más grande que tengan en la planta.
      const labels: THREE.Sprite[] = [];
      for (const unitKey of floor.unitKeys) {
        const unit = unitByKey.get(unitKey);
        if (!unit) continue;
        const rooms = unit.parts.filter((part) => part.floorKey === floor.key).flatMap((part) => part.rooms);
        const biggest = rooms.map((id) => floor.analysis.floor.rooms[id - 1]).sort((a, b) => b.areaM2 - a.areaM2)[0];
        if (!biggest) continue;
        const sprite = buildRoomLabel(unit.name, unit.type === "common" ? UNIT_TYPE_NAMES.common : `${UNIT_TYPE_NAMES[unit.type]} · ${formatNumber(unit.areaM2, 0)} m²`, palette, track);
        sprite.position.copy(place(biggest.center.x, biggest.center.y, 0.12));
        sprite.userData.unitKey = unit.key;
        labels.push(sprite);
        group.add(sprite);
      }
      // Rótulo de la planta, a su izquierda.
      const floorLabel = buildRoomLabel(floor.repeat > 1 ? `${floor.name} ×${floor.repeat}` : floor.name, `Cota ${formatNumber(floor.elevationM, 2)} m`, palette, track);
      floorLabel.position.copy(place(planScene.bounds.minX - 1.2, (planScene.bounds.minY + planScene.bounds.maxY) / 2, floor.clearHeightM / 2));
      labels.push(floorLabel);
      group.add(floorLabel);

      const baseY = floor.elevationM - lowest;
      const liftY = index * gap;
      group.position.y = baseY + (latest.current.separated ? liftY : 0);
      scene.add(group);
      views.push({ floor, group, baseY, liftY, slab, paint: slabData.paint, place, labels });
    });

    // ----- Lo que va de una planta a otra (se rehace al separar las plantas) -----
    const between = new THREE.Group();
    scene.add(between);
    /** Posición en el mundo de un punto de una planta, con la planta donde está ahora. */
    const worldAt = (view: FloorView, point: Point2, h: number): THREE.Vector3 => view.place(point.x, point.y, h).add(new THREE.Vector3(0, view.group.position.y, 0));
    const rebuildBetween = () => {
      for (const child of [...between.children]) {
        between.remove(child);
        const mesh = child as THREE.Mesh;
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
      const local = <T extends { dispose: () => void }>(item: T): T => item;
      const add = (segments: Array<{ a: THREE.Vector3; b: THREE.Vector3 }>, color: string, radius: number) => {
        const mesh = tubeMesh(segments, color, radius, shared, local);
        if (mesh) between.add(mesh);
      };
      // Pares de plantas elegidas, de abajo arriba.
      const pairsOf = (keys: string[]) => {
        const present = views.filter((view) => keys.includes(view.floor.key));
        return present.slice(1).map((upper, index) => [present[index], upper] as const);
      };
      if (model === "electric") {
        // Montantes de los circuitos que pasan por varias plantas: del techo de una al suelo de la otra.
        for (const circuit of building.circuits) {
          if (circuit.floorKeys.length < 2) continue;
          const segments: Array<{ a: THREE.Vector3; b: THREE.Vector3 }> = [];
          for (const [lower, upper] of pairsOf(circuit.floorKeys)) {
            const from = scenes.get(lower.floor.key)!.circuits.find((item) => item.id === circuit.id)?.runs.find((run) => run.part === "riser" && run.pointId === null && run.b.h > run.a.h);
            const to = scenes.get(upper.floor.key)!.circuits.find((item) => item.id === circuit.id)?.runs.find((run) => run.part === "riser" && run.pointId === null && run.b.h < run.a.h);
            if (!from || !to) continue;
            segments.push({ a: worldAt(lower, from.b, from.b.h), b: worldAt(upper, to.b, to.b.h) });
          }
          add(segments, circuitColor(circuit.code), circuit.conduitMm / 2000);
        }
        // Canaladura de las derivaciones individuales.
        const shaft = building.links.shaft;
        if (shaft && building.links.lines.length > 0) {
          const positions = new Map(shaft.floors.map((item) => [item.floorKey, item.position]));
          const segments: Array<{ a: THREE.Vector3; b: THREE.Vector3 }> = [];
          for (const [lower, upper] of pairsOf(shaft.floors.map((item) => item.floorKey))) {
            segments.push({ a: worldAt(lower, positions.get(lower.floor.key)!, linkLevel(lower.floor)), b: worldAt(upper, positions.get(upper.floor.key)!, linkLevel(upper.floor)) });
          }
          add(segments, LINK_COLORS.individual, INDIVIDUAL_RADIUS_M * 2.5);
        }
      } else {
        const riser = building.telecom.riser;
        if (riser) {
          const positions = new Map(riser.floors.map((item) => [item.floorKey, item.position]));
          const segments: Array<{ a: THREE.Vector3; b: THREE.Vector3 }> = [];
          for (const [lower, upper] of pairsOf(riser.floors.map((item) => item.floorKey))) {
            const level = (floor: BuildingFloor) => (routeLevel === "ceiling" ? floor.clearHeightM - 0.2 : 0.08);
            segments.push({ a: worldAt(lower, positions.get(lower.floor.key)!, level(lower.floor)), b: worldAt(upper, positions.get(upper.floor.key)!, level(upper.floor)) });
          }
          add(segments, TELECOM_COLORS.principal, PRINCIPAL_RADIUS_M);
        }
      }
    };
    rebuildBetween();

    // ----- Cámara -----
    const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, span * 40);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = !reducedMotion;
    controls.dampingFactor = 0.16;
    controls.zoomToCursor = true;
    controls.zoomSpeed = WHEEL_ZOOM_SPEED;
    controls.minDistance = 0.3;
    controls.maxPolarAngle = Math.PI * 0.62;
    let viewportWidth = 1;
    let viewportHeight = 1;
    /**
     * Ficha de la unidad encima del modelo, a la izquierda: el centro de la
     * imagen se corre a la derecha (sin mover la cámara) para que el edificio
     * quede en lo que se ve. `coverGoal` es lo que tapa la ficha y `coverShown`
     * lo que se está aplicando ahora (va de uno a otro poco a poco).
     */
    let coverGoal = latest.current.coverLeft;
    let coverShown = coverGoal;
    const applyCover = () => {
      const shift = Math.min(coverShown, viewportWidth / 2) / 2;
      if (shift < 0.5) camera.clearViewOffset();
      else camera.setViewOffset(viewportWidth, viewportHeight, -shift, 0, viewportWidth, viewportHeight);
    };
    /** Caja que ocupan las plantas elegidas, tal como están colocadas ahora. */
    const corners = (): THREE.Vector3[] => {
      const list: THREE.Vector3[] = [];
      const halfWidth = (bounds.maxX - bounds.minX) / 2;
      const halfDepth = (bounds.maxY - bounds.minY) / 2;
      const top = Math.max(0, ...views.map((view) => view.group.position.y + view.floor.clearHeightM + (view.floor.repeat - 1) * view.floor.heightM));
      const bottom = Math.min(0, ...views.map((view) => view.group.position.y));
      for (const x of [-halfWidth, halfWidth]) for (const y of [bottom, top]) for (const z of [-halfDepth, halfDepth]) list.push(new THREE.Vector3(x, y, z));
      return list;
    };
    const homeView = (): { position: THREE.Vector3; target: THREE.Vector3 } => {
      const points = corners();
      const toCamera = HOME_DIRECTION.clone().normalize();
      const forward = toCamera.clone().negate();
      const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
      const up = new THREE.Vector3().crossVectors(right, forward);
      const tanVertical = Math.tan(THREE.MathUtils.degToRad(FOV) / 2);
      // Se encuadra en lo que deja libre la ficha, si está abierta.
      const tanHorizontal = tanVertical * Math.max(0.25, (viewportWidth - Math.min(coverGoal, viewportWidth / 2)) / viewportHeight);
      const target = points.reduce((sum, point) => sum.add(point), new THREE.Vector3()).divideScalar(points.length);
      const relative = new THREE.Vector3();
      let distance = span * 2;
      for (let round = 0; round < 6; round++) {
        let left = Infinity;
        let rightmost = -Infinity;
        let bottom = Infinity;
        let top = -Infinity;
        for (const corner of points) {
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
      controls.maxDistance = Math.max(span * 5, distance * 2);
      return { position: target.clone().addScaledVector(toCamera, distance), target };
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
    const forward = new THREE.Vector3();
    const offset = new THREE.Vector3();
    const worldPosition = new THREE.Vector3();
    /** Los rótulos se leen igual de lejos que de cerca: su tamaño sigue a la distancia, con un tope. */
    const layoutLabels = () => {
      const widthPx = THREE.MathUtils.clamp(viewportWidth * 0.16, 96, 150);
      const metersPerPixelAtOne = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / viewportHeight;
      camera.getWorldDirection(forward);
      for (const view of views) {
        for (const sprite of view.labels) {
          sprite.getWorldPosition(worldPosition);
          const depth = Math.max(0.1, offset.subVectors(worldPosition, camera.position).dot(forward));
          const width = Math.min(span * 0.3, widthPx * depth * metersPerPixelAtOne);
          sprite.scale.set(width, width / 4, 1);
        }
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
      if (needsRender || active) {
        needsRender = false;
        layoutLabels();
        renderer.render(scene, camera);
        root!.dataset.distance = camera.position.distanceTo(controls.target).toFixed(2);
      }
      if (active && !frame) frame = requestAnimationFrame(tick);
      if (!active) lastTime = 0;
    }
    controls.addEventListener("change", invalidate);

    let flight: { cancel: () => void } | null = null;
    const flyTo = (position: THREE.Vector3, target: THREE.Vector3, duration = 700) => {
      flight?.cancel();
      const fromPosition = camera.position.clone();
      const fromTarget = controls.target.clone();
      const length = reducedMotion ? 0 : duration;
      let elapsed = 0;
      controls.enabled = false;
      const step = (dt: number): boolean => {
        elapsed += dt * 1000;
        const t = length <= 0 ? 1 : Math.min(1, elapsed / length);
        const k = easeInOut(t);
        camera.position.lerpVectors(fromPosition, position, k);
        controls.target.lerpVectors(fromTarget, target, k);
        camera.lookAt(controls.target);
        needsRender = true;
        if (t < 1) return true;
        flight = null;
        controls.enabled = true;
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
    let moved = false;
    const jumpHome = () => {
      const home = homeView();
      camera.position.copy(home.position);
      controls.target.copy(home.target);
      camera.lookAt(home.target);
      controls.update();
      moved = false;
    };

    // ----- Separar plantas -----
    let separatedNow = latest.current.separated;
    const setSeparated = (next: boolean) => {
      if (next === separatedNow) return;
      separatedNow = next;
      between.visible = false;
      const starts = views.map((view) => view.group.position.y);
      let elapsed = 0;
      const duration = reducedMotion ? 0 : 650;
      animations.add((dt) => {
        elapsed += dt * 1000;
        const t = duration <= 0 ? 1 : Math.min(1, elapsed / duration);
        const k = easeInOut(t);
        views.forEach((view, index) => {
          view.group.position.y = starts[index] + (view.baseY + (next ? view.liftY : 0) - starts[index]) * k;
        });
        needsRender = true;
        if (t < 1) return true;
        rebuildBetween();
        between.visible = true;
        if (!moved) {
          const home = homeView();
          flyTo(home.position, home.target, 600);
        }
        return false;
      });
      invalidate();
    };

    // ----- Ficha abierta encima del modelo -----
    let coverToken = 0;
    const setCover = (px: number) => {
      if (px === coverGoal) return;
      coverGoal = px;
      const token = ++coverToken;
      const from = coverShown;
      const duration = reducedMotion ? 0 : 420;
      let elapsed = 0;
      animations.add((dt) => {
        if (token !== coverToken) return false;
        elapsed += dt * 1000;
        const t = duration <= 0 ? 1 : Math.min(1, elapsed / duration);
        coverShown = from + (px - from) * easeInOut(t);
        applyCover();
        needsRender = true;
        return t < 1;
      });
      // Si nadie ha movido la vista, el edificio se vuelve a encuadrar en lo que queda libre.
      if (!moved) {
        const home = homeView();
        flyTo(home.position, home.target, 420);
      }
      invalidate();
    };

    // ----- Unidad elegida -----
    let selectedNow = latest.current.selectedUnit;
    const setSelected = (key: string | null) => {
      selectedNow = key;
      for (const view of views) view.paint(key);
      root.dataset.selected = key ?? "";
      invalidate();
    };
    for (const view of views) view.paint(selectedNow);
    root.dataset.selected = selectedNow ?? "";

    // ----- Apuntar con el cursor o con el dedo -----
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    /** Unidad que hay bajo el cursor (por el suelo de cada planta). */
    const unitAt = (clientX: number, clientY: number): { unitKey: string; floor: BuildingFloor } | null => {
      const box = canvas.getBoundingClientRect();
      pointer.set(((clientX - box.left) / box.width) * 2 - 1, -((clientY - box.top) / box.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(
        views.map((view) => view.slab),
        false,
      );
      for (const hit of hits) {
        const view = views.find((item) => item.slab === hit.object);
        if (!view) continue;
        const x = hit.point.x + centerX - view.floor.offset.x;
        const y = centerY - hit.point.z - view.floor.offset.y;
        const cell = cellIndexAt(view.floor.analysis.floor, x, y);
        const roomId = cell >= 0 ? view.floor.analysis.floor.roomIds[cell] : 0;
        if (roomId > 0 && view.floor.roomUnits[roomId]) return { unitKey: view.floor.roomUnits[roomId], floor: view.floor };
      }
      return null;
    };
    const showTip = (found: { unitKey: string; floor: BuildingFloor } | null, clientX: number, clientY: number) => {
      const tip = tipRef.current;
      if (!tip) return;
      const unit = found ? unitByKey.get(found.unitKey) : undefined;
      canvas.style.cursor = unit ? "pointer" : "";
      root.dataset.hover = unit?.key ?? "";
      if (!unit || !found) {
        tip.style.display = "none";
        return;
      }
      (tip.firstElementChild as HTMLElement).textContent = unit.name;
      (tip.lastElementChild as HTMLElement).textContent = `${unit.type === "common" ? UNIT_TYPE_NAMES.common : UNIT_TYPE_NAMES[unit.type]} · ${found.floor.name}${unit.type === "common" ? "" : ` · ${formatNumber(unit.areaM2, 1)} m²`}`;
      tip.style.display = "";
      const box = root.getBoundingClientRect();
      const x = Math.min(box.width - tip.offsetWidth - 8, Math.max(8, clientX - box.left + 14));
      const y = Math.min(box.height - tip.offsetHeight - 8, Math.max(8, clientY - box.top + 16));
      tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    };

    const wheelGestures = watchWheelGestures(root);
    const onWheel = (event: WheelEvent) => {
      if (wheelGestures.belongsToPage()) {
        event.stopPropagation();
        return;
      }
      if (event.deltaY > 0 && camera.position.distanceTo(controls.target) >= controls.maxDistance * 0.999) {
        wheelGestures.handToPage();
        event.stopPropagation();
        return;
      }
      flight?.cancel();
      moved = true;
    };
    let press: { id: number; x: number; y: number; time: number } | null = null;
    const onPointerDown = (event: PointerEvent) => {
      flight?.cancel();
      moved = true;
      root.focus({ preventScroll: true });
      press = event.isPrimary && event.button === 0 ? { id: event.pointerId, x: event.clientX, y: event.clientY, time: performance.now() } : null;
    };
    let hoverFrame = 0;
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === "touch" || event.buttons !== 0) return;
      const { clientX, clientY } = event;
      if (hoverFrame) cancelAnimationFrame(hoverFrame);
      hoverFrame = requestAnimationFrame(() => {
        hoverFrame = 0;
        if (!disposed) showTip(unitAt(clientX, clientY), clientX, clientY);
      });
    };
    const onPointerUp = (event: PointerEvent) => {
      const started = press;
      press = null;
      if (!started || started.id !== event.pointerId || event.type === "pointercancel") return;
      if (Math.hypot(event.clientX - started.x, event.clientY - started.y) > TAP_MOVE_PX || performance.now() - started.time > TAP_TIME_MS) return;
      const found = unitAt(event.clientX, event.clientY);
      latest.current.onSelectUnit(found && found.unitKey !== selectedNow ? found.unitKey : null);
    };
    const onPointerLeave = () => showTip(null, 0, 0);
    const orbitBy = (azimuth: number, polar: number) => {
      const offsetVector = camera.position.clone().sub(controls.target);
      const spherical = new THREE.Spherical().setFromVector3(offsetVector);
      spherical.theta += azimuth;
      spherical.phi = THREE.MathUtils.clamp(spherical.phi + polar, controls.minPolarAngle + 0.01, controls.maxPolarAngle - 0.01);
      camera.position.copy(controls.target).add(offsetVector.setFromSpherical(spherical));
      camera.lookAt(controls.target);
      moved = true;
      invalidate();
    };
    const zoomBy = (factor: number) => {
      moved = true;
      const direction = camera.position.clone().sub(controls.target);
      const next = THREE.MathUtils.clamp(direction.length() / factor, controls.minDistance, controls.maxDistance);
      flyTo(controls.target.clone().addScaledVector(direction.normalize(), next), controls.target.clone(), 260);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      if (key === "+" || key === "=" || key === "-") {
        event.preventDefault();
        zoomBy(key === "-" ? 1 / 1.5 : 1.5);
        return;
      }
      if (key === "Escape" && selectedNow) {
        event.stopPropagation();
        latest.current.onSelectUnit(null);
        return;
      }
      const stride = 0.12;
      const moves: Record<string, [number, number]> = { ArrowLeft: [-stride, 0], a: [-stride, 0], ArrowRight: [stride, 0], d: [stride, 0], ArrowUp: [0, -stride], w: [0, -stride], ArrowDown: [0, stride], s: [0, stride] };
      const move = moves[key];
      if (!move) return;
      event.preventDefault();
      flight?.cancel();
      orbitBy(move[0], move[1]);
    };
    root.addEventListener("wheel", onWheel, { capture: true, passive: true });
    root.addEventListener("pointerdown", onPointerDown, { capture: true });
    root.addEventListener("pointermove", onPointerMove);
    root.addEventListener("pointerup", onPointerUp);
    root.addEventListener("pointercancel", onPointerUp);
    root.addEventListener("pointerleave", onPointerLeave);
    root.addEventListener("keydown", onKeyDown);

    apiRef.current = {
      zoomBy,
      reset: () => {
        const home = homeView();
        flyTo(home.position, home.target, 700);
        moved = false;
      },
    };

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
      applyCover();
      if (!moved && !flight) jumpHome();
      invalidate();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();

    engineRef.current = { setSeparated, setSelected, setCover };
    root.dataset.ready = "true";
    root.dataset.floors = String(views.length);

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
      wheelGestures.dispose();
      controls.removeEventListener("change", invalidate);
      controls.dispose();
      for (const child of between.children) {
        const mesh = child as THREE.Mesh;
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
      for (const item of disposables) item.dispose();
      renderer.dispose();
      canvas.remove();
    };
  }, [building, keysText, model, themeKey, apiRef]);

  useEffect(() => {
    engineRef.current?.setSeparated(separated);
  }, [separated]);

  useEffect(() => {
    engineRef.current?.setSelected(selectedUnit);
  }, [selectedUnit]);

  useEffect(() => {
    engineRef.current?.setCover(coverLeft);
  }, [coverLeft]);

  return (
    <div
      ref={rootRef}
      className="relative h-full w-full touch-none overflow-hidden outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      data-ready="false"
      tabIndex={0}
      role="application"
      aria-label="Modelo 3D del edificio por plantas. Flechas para girar, más y menos para acercar o alejar. Toca una vivienda o un local para ver sus datos."
    >
      <div ref={hostRef} className="absolute inset-0 cursor-grab active:cursor-grabbing" />
      <div ref={tipRef} className="pointer-events-none absolute top-0 left-0 max-w-64 rounded-control bg-foreground px-2.5 py-1.5 text-background shadow-raised" style={{ display: "none" }}>
        <p className="text-sm leading-snug font-semibold" />
        <p className="text-xs leading-snug opacity-80" />
      </div>
    </div>
  );
}
