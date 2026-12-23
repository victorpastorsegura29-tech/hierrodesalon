// Motor del visor 3D: uno solo para la vivienda y para el edificio (una
// vivienda es un edificio de una planta), con un único contexto WebGL y una
// única escena mientras la página está abierta.
//
// Cambiar de plantas, de modelo, de tema o de selección cambia tablas y
// colores, nunca vuelve a montar nada. Las piezas de cada planta y modelo se
// piden al trabajador la primera vez que hacen falta y se guardan. La cámara
// se queda donde está salvo que se pida otra cosa.

import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { formatNumber } from "@/lib/formato";
import type { BuildingAnalysis, BuildingFloor } from "@/lib/planos/edificio";
import { POINT_KIND_NAMES } from "@/lib/planos/clasificar";
import { cellIndexAt, roomIdAt } from "@/lib/planos/escena";
import { TELECOM_CABLE_NAMES } from "@/lib/planos/teleco";
import { UNIT_TYPE_COLORS } from "../colores";
import { isMouseWheelNotch, watchWheelGestures, wheelPixels, wheelZoomFactor } from "../gesto-rueda";
import type { ModelSelection, ViewMode } from "../visor-tipos";
import type { FloorFurniture } from "./amueblar";
import { onStreet, STREET_FRAME_M, type FloorFacade } from "./fachada";
import { CameraRig, isFlatView, ORTHO_MAX_SHARE, VIEW_ANGLES, type Pose } from "./camara";
import { InstanceBatch, MergedLayer } from "./capas";
import { buildingFrame, FLAT_PIECE, FLAT_PIECE_STRIDE, POINT_OUT_M, SEGMENT_STRIDE, type BuildingFrame, type ChannelInfo, type FloorBase, type FloorData, type FloorInstall, type InstanceKind, type ModelKind, type PointPick, type SurfaceData } from "./datos";
import { DISPLAY_NAMES, NO_MEASURE, VIEW_NAMES, VIEW_ORDER, viewStore, type DisplayMode, type PlanLink, type ViewName, type ViewState } from "./estado";
import { requestFloorData } from "./fuente";
import { drawSymbolAtlas, SYMBOL_KEYS } from "../simbolos-mecanismos";
import { TOUCH_ORBIT_RAD_PER_PX, twistTurn, wrapAngle } from "./gestos";
import { bevelBox, bevelCylinder, lampDome, socketFace } from "./geometrias";
import { BuildingShell, createShellMaterials } from "./fachada-vista";
import type { ViewerSnapshot } from "./imagen";
import {
  applySurfaceTheme,
  BAKE_INSIDE,
  BAKE_OUTSIDE,
  CHANNEL_TABLE_WIDTH,
  CONDUIT_MIN_RADIUS_PX,
  createChannelTable,
  createConduitMaterial,
  createDotsMaterial,
  createFurnitureMaterials,
  createSymbolAtlas,
  createGlassMaterial,
  createGroundShadowMaterial,
  createHaloMaterial,
  createInstanceMaterials,
  createLineMaterial,
  createSharedUniforms,
  createSurfaceMaterial,
  createSurfaceTheme,
  createWallMaterials,
  createWireMaterial,
  DOOR_GHOST_OPACITY,
  FLOOR_TABLE_SIZE,
  paletteAt,
  setGlassInside,
  SYMBOL_LIFT_M,
  type FlowUniforms,
  type LineStyles,
  type SkyColors,
  type SurfaceFloor,
} from "./materiales";
import { cornersOf, flatten, measureOf, MIN_MEASURE_M, MOUSE_REACH, snapAt, TOUCH_REACH, type Measure, type MeasurePoint, type NamedPoint, type SurfacePoint, type Vec3, type WallCorner } from "./medir";
import { layoutMeasures, MARK_PX, MeasureLayer, metersText, type MeasureDrawing } from "./medir-vista";
import { bestViewpoint, type Viewpoint } from "./mirador";
import { FurnitureView, NO_FURNITURE_SHADE } from "./muebles-vista";
import { ROOM_TABLE_WIDTH, roomSlot, type FurnitureInstance } from "./piezas";
import { floorPlanMap, SIGHT_CONE_M, type FloorPlanMap } from "./plano-situacion";
import { hiddenByWalls, SymbolSight } from "./simbolos-vista";
import { floorLabelText, LabelLayer, roomLabelText, unitFloorAreaM2, unitLabelRoom, unitLabelText, type Box, type LabelSpec } from "./rotulos";

// ---------------------------------------------------------------------------
// Criterios del visor (solo dibujo)
// ---------------------------------------------------------------------------

const ORBIT_FOV = 42;
const WALK_FOV = 64;
const WALK_FOV_MIN = 12;
const WALK_FOV_MAX = 78;
const EYE_HEIGHT_M = 1.6;
const BODY_RADIUS_M = 0.16;
const WALK_SPEED_M_S = 2.4;
const TURN_SPEED_RAD_S = 1.7;
const WALK_PIVOT_M = 0.01;
/** Desde dónde se mira al empezar: una vivienda desde arriba y un poco de lado; un edificio, más bajo. */
const HOME = { dwelling: { direction: new THREE.Vector3(-0.32, 1, 0.8), fill: 0.86 }, building: { direction: new THREE.Vector3(-0.5, 0.72, 0.9), fill: 0.88 } };
/**
 * Luces que dan forma a las piezas, desde fuera (maqueta), por dentro y de
 * noche. La claridad de cada sitio no sale de aquí: la trae calculada cada
 * planta (`luz.ts`).
 */
const LIGHTING = {
  outside: { sky: 1.6, sun: 1.75, bounce: 0.6 },
  inside: { sky: 2.55, sun: 0.6, bounce: 0.65 },
  night: { sky: 2.3, sun: 0.75, bounce: 0.75 },
  environment: 0.12,
  /** Sombra del sol en la maqueta y mancha de sol de las ventanas por dentro. */
  sunShadow: 0.36,
  sunPatch: 0.42,
};
/** Lo que tarda la cámara en encuadrar el edificio al cerrarlo o abrirlo. */
const RESHAPE_MS = 800;
/** Lo que sube la cubierta por encima de la última planta, con su peto (para encuadrar el edificio cerrado). */
const ROOF_TOP_M = 0.9;
/** Lo que tardan en cambiar el día y la noche, el encendido de una lámpara y la luz al entrar en la casa. */
const NIGHT_MS = 700;
const LAMP_MS = 220;
const BAKE_MS = 260;
const CLOSE_UP_TUBE_PX = 92;
/** Una imagen que tarda más que esto mientras se mueve es lenta (no da para ir suave). */
const SLOW_FRAME_MS = 40;

/** Calidad de dibujo del visor, decidida una vez según el equipo. */
interface RenderQuality {
  /** Resolución máxima (píxeles del lienzo por píxel CSS). */
  maxPixelRatio: number;
  /** Suavizado de bordes (MSAA): solo cuando la resolución es baja y hace falta. */
  antialias: boolean;
  /** Reflejos de un entorno en tubos, conductores y mecanismos. */
  environment: boolean;
  /** Nombre para las pruebas (`data-quality` en el visor). */
  name: "normal" | "movil" | "ligera";
}

/**
 * Elige la calidad según el equipo:
 * - Ordenador (ratón o panel táctil): como siempre (resolución hasta 2, MSAA y reflejos).
 * - Móvil o tableta: sin MSAA a partir de resolución 1,5 (los dientes casi no se
 *   ven y es lo que más le cuesta a su tarjeta gráfica).
 * - Móvil o tableta con pocos núcleos o poca memoria: además, resolución como
 *   mucho 1,5 y sin reflejos.
 */
function chooseRenderQuality(): RenderQuality {
  // Para probar en un equipo concreto: localStorage «instalacalc-visor-calidad» = normal, movil o ligera.
  let forced: string | null = null;
  try {
    forced = window.localStorage.getItem("instalacalc-visor-calidad");
  } catch {
    forced = null;
  }
  if (forced === "ligera") return { maxPixelRatio: 1.5, antialias: window.devicePixelRatio < 1.5, environment: false, name: "ligera" };
  if (forced === "movil") return { maxPixelRatio: 2, antialias: window.devicePixelRatio < 1.5, environment: true, name: "movil" };
  if (forced === "normal") return { maxPixelRatio: 2, antialias: true, environment: true, name: "normal" };
  const touchOnly = window.matchMedia("(pointer: coarse)").matches && !window.matchMedia("(any-pointer: fine)").matches;
  if (!touchOnly) return { maxPixelRatio: 2, antialias: true, environment: true, name: "normal" };
  const cores = navigator.hardwareConcurrency || 8;
  const memoryGb = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  const weak = cores <= 4 || memoryGb <= 4;
  const maxPixelRatio = weak ? 1.5 : 2;
  const pixelRatio = Math.min(window.devicePixelRatio, maxPixelRatio);
  return { maxPixelRatio, antialias: pixelRatio < 1.5, environment: !weak, name: weak ? "ligera" : "movil" };
}
/** Ancho del tubo en pantalla a partir del cual se aclara y se ven los conductores. */
const WIRE_REVEAL_PX = 16;
/** Ancho del tubo en pantalla a partir del cual se dibuja con todo su detalle. */
const NEAR_CONDUIT_PX = 7;
/** Margen de las dos distancias anteriores (antes de tiempo mejor que tarde). */
const DETAIL_MARGIN = 1.4;
/**
 * Piezas pequeñas de los mecanismos (tapas redondas, pilotos, bombillas): de
 * lejos no llegan a estos píxeles de ancho y el símbolo ya dice qué son, así
 * que no se dibujan. En el edificio entero son casi la mitad de los vértices.
 */
const MECHANISM_PART_RADIUS_M = 0.04;
const MECHANISM_PART_PX = 3;
/** Al cambiar de vista se sigue en la zona mirada si se ve menos de esta parte de lo que se vería entero. */
const KEEP_FOCUS_SHARE = 0.6;
const DOOR_GHOST_RANGE_M = 2.5;
/** Al recorrer por dentro se mira un poco hacia abajo: así entran el suelo y los enchufes. */
const WALK_PITCH = 0.07;
/** Medio ángulo a lo ancho con el que se busca la mejor vista de una estancia: más allá, los bordes salen estirados. */
const WALK_VIEW_HALF_MAX = 0.95;
/** Lo que cuenta que en esa vista salga una ventana, el cuadro u otro mecanismo. */
const SIGHT_WEIGHT = { window: 0.4, panel: 0.35, point: 0.06 };
/** Un punto a menos de esto de lo que hay delante no está tapado. */
const HIDDEN_BY_M = 0.04;
/** Cada cuánto se mira un tubo para saber si algo suyo sale en la imagen. */
const SIGHT_STEP_M = 0.25;
/** Cotas que se guardan a la vez. */
const MAX_MEASURES = 20;
/** Lo que se aparta el ratón de un punto recién puesto para volver a enseñar la ficha del cursor. */
const REST_PX = 10;
/** Imagen que se guarda: ancho de la vista en la que se compone, aire alrededor del modelo y formas que puede tener. */
const PICTURE = { viewPx: 760, airPx: 28, airShare: 0.06, minAspect: 0.8, maxAspect: 2.2 } as const;
/** Altura del corte cuando no hay corte (más que cualquier edificio). */
const NO_CUT = 1e6;
const HOVER_TOLERANCE_PX = 7;
const TOUCH_TOLERANCE_PX = 20;
const TAP_MOVE_PX = 7;
const TAP_TIME_MS = 450;
const DOUBLE_TAP_MS = 320;
/** Pulso del circuito elegido: metros de tubo por segundo y cuánto dura. */
const FLOW_SPEED_M = 3.4;
const FLOW_TIME_S = 7;
/** Velocidad de giro al arrastrar con el ratón: una pantalla de alto son 0,9 vueltas. */
const ORBIT_SPEED = 0.9;
const KEY_ZOOM = 1.5;
/** Separación entre plantas al separarlas. */
const separationGap = (span: number, heightM: number) => THREE.MathUtils.clamp(span * 0.22, heightM * 0.9, heightM * 2.4);
/** Cuánto del color de la unidad lleva el suelo en un edificio: normal, elegida y las demás si hay una elegida. */
const UNIT_TINT = { normal: 0.5, chosen: 0.72, others: 0.08 };
/** Al tocar la fachada, cuánto se entra para saber qué vivienda o local hay detrás del muro. */
const BEHIND_FACADE_M = [0.4, 0.7, 1.1, 1.6];
/** Muestras del gesto que cuentan para la velocidad al soltar. */
const SAMPLE_WINDOW_MS = 100;
/** Si el dedo lleva quieto más que esto al soltar, no hay inercia. */
const STILL_BEFORE_RELEASE_MS = 60;

interface GestureSample {
  t: number;
  x: number;
  y: number;
}

/**
 * Hora del gesto en milisegundos (como `performance.now()`). Es la del
 * propio evento: con imágenes lentas, los movimientos llegan juntos y la hora
 * a la que se atienden no dice lo rápido que iba el dedo.
 */
function eventTime(event: Event): number {
  return event.timeStamp > 0 ? event.timeStamp : performance.now();
}

/** Velocidad al soltar (píxeles por segundo): de la última muestra a la más vieja de la última décima. */
export function releaseSpeed(samples: GestureSample[], end: number): { vx: number; vy: number } | null {
  if (samples.length < 2) return null;
  const last = samples[samples.length - 1];
  if (end - last.t > STILL_BEFORE_RELEASE_MS) return null;
  let first = samples.length - 2;
  while (first > 0 && last.t - samples[first - 1].t <= SAMPLE_WINDOW_MS) first--;
  const from = samples[first];
  const span = Math.max(16, last.t - from.t) / 1000;
  return { vx: (last.x - from.x) / span, vy: (last.y - from.y) / span };
}

export interface VisorProps {
  preview?: boolean;
  building: BuildingAnalysis;
  floorKeys: readonly string[];
  model: ModelKind;
  separated: boolean;
  /** Filtros ocultos: circuitos (vivienda), códigos de circuito (edificio) o redes (telecomunicaciones). */
  hidden: ReadonlySet<string>;
  filterBy: "circuit" | "code" | "network";
  /** Filtro resaltado desde la leyenda. */
  highlight: string | null;
  /** Tipos de mecanismo (claves de `SYMBOLS`) que se han ocultado en la leyenda. */
  hiddenSymbols: ReadonlySet<string>;
  selection: ModelSelection | null;
  selectedUnit: string | null;
  mode: ViewMode;
  coverLeft: number;
}

export interface VisorEvents {
  onSelect: (selection: ModelSelection | null) => void;
  onSelectUnit: (key: string | null) => void;
  onModeChange: (mode: ViewMode) => void;
  onIsolateFloor: (key: string) => void;
  onUnavailable: () => void;
}

export interface VisorDom {
  root: HTMLDivElement;
  host: HTMLDivElement;
  scaleBar: HTMLDivElement | null;
  scaleText: HTMLSpanElement | null;
  place: HTMLDivElement | null;
  tip: HTMLDivElement | null;
  /** Aviso de que los muebles no salen del plano. */
  furnitureNote: HTMLElement | null;
}

interface Pick {
  kind: "circuit" | "point";
  channel: number;
  circuitId: string | null;
  pointId: number | null;
  floorIndex: number;
  at: THREE.Vector3;
  depth: number;
}

interface SolidHit {
  at: THREE.Vector3;
  depth: number;
  floorIndex: number;
  onFloor: boolean;
  /** Hacia dónde mira la pared, o `null` en el suelo y el techo. */
  normal: { x: number; z: number } | null;
}

interface SurfaceHit extends SolidHit {
  pick: Pick | null;
}

const WHITE = new THREE.Color(0xffffff);

/** Lo que no es un circuito: qué es y de dónde a dónde va. */
const CHANNEL_NAMES: Record<string, [string, string]> = {
  "link:individual": ["Derivación individual", "Del contador al cuadro de cada unidad"],
  "link:shaft": ["Canaladura de las derivaciones", "Sube entre plantas"],
  "link:general": ["Línea general de alimentación", "De la caja general a los contadores"],
  "tel:secondary": ["Canalización secundaria", "Del registro secundario al PAU"],
  "tel:principal": ["Canalización principal", "Une los recintos de telecomunicaciones"],
};

const easeInOut = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function lengthLabel(meters: number): string {
  if (meters >= 1) return `${formatNumber(meters, 0)} m`;
  if (meters >= 0.01) return `${formatNumber(meters * 100, 0)} cm`;
  return `${formatNumber(meters * 1000, 0)} mm`;
}

// ---------------------------------------------------------------------------
// Contenido de un edificio
// ---------------------------------------------------------------------------

interface FloorSlot {
  floor: BuildingFloor;
  base: FloorBase | null;
  /** Caja de la planta (aproximada hasta que llega su base). */
  bounds: THREE.Box3;
  surface: { mesh: THREE.Mesh; shadow: THREE.Mesh; uniforms: SurfaceFloor; tints: THREE.DataTexture } | null;
  installs: Partial<Record<ModelKind, { segments: Float32Array; points: FloorInstall["points"] }>>;
  doors: number[];
  requested: Set<string>;
  /** Esquinas de sus muros (para medir) y su plano de situación: se calculan la primera vez que hacen falta. */
  corners: WallCorner[] | null;
  planMap: FloorPlanMap | null;
}

interface DoorState {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  toM: number;
  floorIndex: number;
  opacity: number;
  /** Copias que forman la hoja (tableros, manetas y bisagras). */
  pieces: number[];
}

/** Copias que se juntan en un solo lote para todo el edificio (los muebles van por plantas). */
type BatchKind = Exclude<InstanceKind, FurnitureInstance>;

/** Lo que se ha preparado de un edificio: piezas, tablas y datos para apuntar. */
class Content {
  readonly group = new THREE.Group();
  /** Lo que tapa la fachada cuando el edificio está cerrado: todo menos la envolvente y la sombra del suelo. */
  readonly inside = new THREE.Group();
  readonly shell: BuildingShell;
  readonly frame: BuildingFrame;
  readonly slots: FloorSlot[];
  /** Símbolos que tapan las paredes. */
  readonly symbols: SymbolSight;
  readonly layers: Record<"walls" | "lines" | "glass" | "conduits" | "conduitsFar" | "wires" | "dots" | "halos", MergedLayer>;
  readonly batches: Record<BatchKind, InstanceBatch>;
  readonly furniture: FurnitureView;
  readonly channels: ChannelInfo[] = [];
  readonly channelIndex = new Map<string, number>();
  readonly doors: DoorState[] = [];
  readonly labels: LabelSpec[] = [];
  readonly circuitCode = new Map<string, string>();
  readonly span: number;
  readonly lowest: number;
  /** Radio del tubo más gordo que lleva conductores dibujados (para saber cuándo hace falta dibujarlos). */
  maxWireRadius = 0;
  /** Radio del tubo más gordo (para saber cuándo hace falta el tubo con todo su detalle). */
  maxConduitRadius = 0;

  constructor(
    readonly building: BuildingAnalysis,
    private engine: Engine,
  ) {
    this.frame = buildingFrame(building);
    for (const circuit of building.circuits) this.circuitCode.set(circuit.id, circuit.code);
    this.lowest = Math.min(...building.floors.map((floor) => floor.elevationM));
    this.slots = building.floors.map((floor) => ({ floor, base: null, bounds: footprintOf(floor, this.frame), surface: null, installs: {}, doors: [], requested: new Set(), corners: null, planMap: null }));
    const whole = new THREE.Box3();
    for (const slot of this.slots) whole.union(slot.bounds);
    const size = whole.getSize(new THREE.Vector3());
    this.span = Math.max(size.x, size.z, 6);
    const m = engine.materials;
    // Orden: lo macizo (muros y, encima, mecanismos), suelo, tubos (los resaltados
    // primero), muebles, lo translúcido de delante y, al final, los símbolos.
    // Quién tapa a quién lo deciden las marcas de `materiales.ts`.
    // Cada pieza lleva su material en una lista: así se dibuja por tramos (las plantas que se ven).
    const mesh = (material: THREE.Material, order: number) => {
      const object = new THREE.Mesh(new THREE.BufferGeometry(), [material]);
      object.frustumCulled = false;
      object.renderOrder = order;
      return object;
    };
    const wallSolid = mesh(m.wallSolid, 0);
    const wallVeil = mesh(m.wallVeil, 5.65);
    const lines = new THREE.LineSegments(new THREE.BufferGeometry(), [m.lines]);
    lines.frustumCulled = false;
    lines.renderOrder = 1;
    const conduitA = mesh(m.conduitA, 5);
    const conduitB = mesh(m.conduitB, 4.9);
    const conduitFarA = mesh(m.conduitFarA, 5);
    const conduitFarB = mesh(m.conduitFarB, 4.9);
    const points = (material: THREE.Material, order: number) => {
      const object = new THREE.Points(new THREE.BufferGeometry(), [material]);
      object.frustumCulled = false;
      object.renderOrder = order;
      return object;
    };
    this.layers = {
      walls: new MergedLayer({ position: 3, normal: 3, aWall: 4, aLight: 4, aFloor: 1 }, true, [wallSolid, wallVeil]),
      lines: new MergedLayer({ position: 3, aRole: 1, aFloor: 1 }, false, [lines]),
      glass: new MergedLayer({ position: 3, aPane: 1, aFloor: 1 }, true, [mesh(m.glass, 5.7)]),
      conduits: new MergedLayer({ position: 3, normal: 3, aAxis: 3, aAlong: 1, aChannel: 1, aFloors: 1 }, true, [conduitA, conduitB]),
      conduitsFar: new MergedLayer({ position: 3, normal: 3, aAxis: 3, aAlong: 1, aChannel: 1, aFloors: 1 }, true, [conduitFarA, conduitFarB]),
      wires: new MergedLayer({ position: 3, normal: 3, aChannel: 1, aFloors: 1, aWire: 1 }, true, [mesh(m.wire, 0)]),
      dots: new MergedLayer({ position: 3, aSymbol: 1, aSize: 1, aSeen: 1, aChannel: 1, aFloor: 1 }, false, [points(m.dots.paint, 6), points(m.dots.hold, 5.3)]),
      halos: new MergedLayer({ position: 3, aRoom: 1, aChannel: 1, aFloor: 1 }, false, [points(m.halos, 5.8)]),
    };
    this.symbols = new SymbolSight(this.layers.dots);
    const g = engine.unitGeometries;
    this.batches = {
      litBox: new InstanceBatch(g.box, [m.instances.lit], [0.5]),
      litCylinder: new InstanceBatch(g.cylinder, [m.instances.lit], [0.5]),
      socketFace: new InstanceBatch(g.socket, [m.instances.lit], [0.5]),
      unlitBox: new InstanceBatch(g.box, [m.instances.unlit], [0.5]),
      lampDome: new InstanceBatch(g.dome, [m.instances.lamp], [0.5]),
      glassBox: new InstanceBatch(g.box, [m.instances.glass], [3]),
      joinery: new InstanceBatch(g.box, [m.instances.joinery, m.instances.joineryGhost], [0, 5.66]),
    };
    this.furniture = new FurnitureView(g, m.furniture, engine.furnitureFade);
    this.shell = new BuildingShell(m.shell);
    this.inside.add(this.furniture.group);
    for (const layer of Object.values(this.layers)) for (const object of layer.objects) this.inside.add(object);
    for (const batch of Object.values(this.batches)) for (const item of batch.meshes) this.inside.add(item);
    this.group.add(this.shell.group, this.inside);
    this.buildLabels();
  }

  /** Índice de un canal en las tablas del visor (lo registra si es nuevo). */
  channel(info: ChannelInfo): number {
    let index = this.channelIndex.get(info.key);
    if (index === undefined) {
      index = this.channels.length;
      this.channels.push(info);
      this.channelIndex.set(info.key, index);
    }
    return index;
  }

  addBase(base: FloorBase) {
    const slot = this.slots[base.floorIndex];
    if (slot.base) return;
    slot.base = base;
    slot.bounds.set(new THREE.Vector3(base.bounds.minX, base.elevation, base.bounds.minZ), new THREE.Vector3(base.bounds.maxX, base.elevation + Math.max(base.ceilingM, slot.floor.clearHeightM), base.bounds.maxZ));
    this.layers.walls.append(base.walls, base.floorIndex, null);
    this.layers.lines.append(base.lines, base.floorIndex, null);
    this.layers.glass.append(base.glass, base.floorIndex, null);
    // Puertas: cada hoja con sus copias para poder aclararlas (los marcos y las ventanas no se aclaran).
    const doorStart = this.doors.length;
    for (let i = 0; i < base.doors.length / 5; i++) {
      this.doors.push({ ax: base.doors[i * 5], az: base.doors[i * 5 + 1], bx: base.doors[i * 5 + 2], bz: base.doors[i * 5 + 3], toM: base.doors[i * 5 + 4], floorIndex: base.floorIndex, opacity: 1, pieces: [] });
      slot.doors.push(doorStart + i);
    }
    const joinery = base.instances.joinery;
    if (joinery) {
      const start = this.batches.joinery.append(joinery);
      for (let j = 0; j < joinery.count; j++) if (joinery.channels[j] >= 0) this.doors[doorStart + joinery.channels[j]]?.pieces.push(start + j);
    }
    if (base.shell) this.shell.addSlab(base.floorIndex, base.shell);
    // Suelo, techo y remates de esta planta, con sus imágenes de datos.
    const surface = base.surface;
    const places = new THREE.DataTexture(surface.places, surface.width, surface.height, THREE.RGBAFormat);
    const tints = new THREE.DataTexture(new Uint8Array(256 * 4), 256, 1, THREE.RGBAFormat);
    const shades = new THREE.DataTexture(surface.shades, surface.width, surface.height, THREE.RGBAFormat);
    const sun = new THREE.DataTexture(surface.sun, surface.width, surface.height, THREE.RedFormat);
    const light = new THREE.DataTexture(base.light.data, base.light.width, base.light.height, THREE.RGBAFormat);
    for (const texture of [places, tints, shades, sun, light]) {
      const filter = texture === places || texture === tints ? THREE.NearestFilter : THREE.LinearFilter;
      texture.magFilter = filter;
      texture.minFilter = filter;
      texture.generateMipmaps = false;
      texture.needsUpdate = true;
    }
    const sizeX = surface.width * surface.texel;
    const sizeZ = surface.height * surface.texel;
    const uniforms: SurfaceFloor = {
      uLight: { value: light },
      uLightScale: { value: new THREE.Vector2(sizeX / (base.light.width * base.light.texel), sizeZ / (base.light.height * base.light.texel)) },
      uPlaces: { value: places },
      uShades: { value: shades },
      uSun: { value: sun },
      uUnitTints: { value: tints },
      uSurfaceSize: { value: new THREE.Vector2(sizeX, sizeZ) },
      uFurnitureShade: { value: NO_FURNITURE_SHADE },
      uFurnished: { value: 0 },
      uSectionY: { value: -1e6 },
      uSectionH: { value: 0 },
      uLintelH: { value: surface.lintelM },
    };
    const geometry = surfaceGeometry(surface, base.elevation, base.ceilingM, base.floorIndex);
    const meshObject = new THREE.Mesh(geometry, createSurfaceMaterial(this.engine.shared, this.engine.surfaceTheme, uniforms));
    meshObject.frustumCulled = false;
    const shadowGeometry = surfaceGeometry(surface, base.elevation - 0.03, 0, base.floorIndex, true);
    const shadow = new THREE.Mesh(shadowGeometry, createGroundShadowMaterial(this.engine.shared, this.engine.surfaceTheme, uniforms));
    shadow.frustumCulled = false;
    shadow.renderOrder = -1;
    shadow.visible = false;
    this.inside.add(meshObject);
    this.group.add(shadow);
    slot.surface = { mesh: meshObject, shadow, uniforms, tints };
  }

  addInstall(install: FloorInstall) {
    const slot = this.slots[install.floorIndex];
    if (slot.installs[install.model]) return;
    const map = install.channels.map((info) => this.channel(info));
    for (const info of install.channels) {
      this.maxConduitRadius = Math.max(this.maxConduitRadius, info.radiusM);
      if (info.key.startsWith("c:")) this.maxWireRadius = Math.max(this.maxWireRadius, info.radiusM);
    }
    const remap = (local: number) => map[local] ?? local;
    for (const [layer, chunk] of [
      [this.layers.conduits, install.conduits],
      [this.layers.conduitsFar, install.conduitsFar],
      [this.layers.wires, install.wires],
      [this.layers.halos, install.halos],
    ] as const) {
      layer.append(chunk, install.floorIndex, install.model, remap);
    }
    this.symbols.add(install.dots, install.floorIndex, install.model, remap);
    for (const [kind, chunk] of Object.entries(install.instances) as Array<[BatchKind, NonNullable<FloorInstall["instances"][BatchKind]>]>) this.batches[kind].append(chunk, remap);
    // Datos para apuntar, ya con los canales del visor.
    const segments = install.segments;
    for (let i = 0; i < segments.length; i += SEGMENT_STRIDE) segments[i + 6] = remap(segments[i + 6]);
    const points = install.points.map((point) => ({ ...point, channel: point.channel < 0 ? point.channel : remap(point.channel) }));
    slot.installs[install.model] = { segments, points };
  }

  private buildLabels() {
    const { building } = this;
    const unitByKey = new Map(building.units.map((unit) => [unit.key, unit]));
    building.floors.forEach((floor, floorIndex) => {
      const x = (planX: number) => planX + floor.offset.x - this.frame.originX;
      const z = (planY: number) => -(planY + floor.offset.y - this.frame.originY);
      const y = floor.elevationM - this.frame.baseM;
      for (const room of floor.analysis.rooms) {
        this.labels.push({ id: `room:${floor.key}:${room.id}`, kind: "room", ...roomLabelText(room), x: x(room.center.x), y: y + 0.05, z: z(room.center.y), floorIndex });
      }
      if (building.single) return;
      for (const unitKey of floor.unitKeys) {
        const unit = unitByKey.get(unitKey);
        const biggest = unit ? unitLabelRoom(unit, floor) : undefined;
        if (!unit || !biggest) continue;
        const shared = new Set(unit.parts.map((part) => part.floorKey)).size > 1 ? { unit: unit.key, areaM2: unitFloorAreaM2(unit, floor) } : undefined;
        this.labels.push({ id: `unit:${floor.key}:${unit.key}`, kind: "unit", ...unitLabelText(unit, floor), shared, x: x(biggest.center.x), y: y + 0.12, z: z(biggest.center.y), floorIndex });
      }
      const slot = this.slots[floorIndex];
      this.labels.push({
        id: `floor:${floor.key}`,
        kind: "floor",
        ...floorLabelText(floor),
        x: slot.bounds.min.x - 1.2,
        y: y + floor.clearHeightM / 2,
        z: (slot.bounds.min.z + slot.bounds.max.z) / 2,
        floorIndex,
        onClick: () => this.engine.isolateFloor(floor.key),
        actionLabel: `Ver solo ${floor.name}`,
      });
    });
    for (const enclosure of building.telecom.enclosures) {
      const floorIndex = building.floors.findIndex((floor) => floor.key === enclosure.floorKey);
      if (floorIndex < 0) continue;
      const floor = building.floors[floorIndex];
      this.labels.push({
        id: `enclosure:${enclosure.kind}:${enclosure.floorKey}`,
        kind: "enclosure",
        title: enclosure.kind.toUpperCase(),
        subtitle: "Recinto de telecomunicaciones",
        x: enclosure.position.x + floor.offset.x - this.frame.originX,
        y: floor.elevationM - this.frame.baseM + 2.2,
        z: -(enclosure.position.y + floor.offset.y - this.frame.originY),
        floorIndex,
        priority: 70,
      });
    }
  }

  dispose() {
    for (const layer of Object.values(this.layers)) layer.dispose();
    for (const batch of Object.values(this.batches)) batch.dispose();
    this.furniture.dispose();
    this.shell.dispose();
    for (const slot of this.slots) {
      if (!slot.surface) continue;
      slot.surface.mesh.geometry.dispose();
      (slot.surface.mesh.material as THREE.Material).dispose();
      slot.surface.shadow.geometry.dispose();
      (slot.surface.shadow.material as THREE.Material).dispose();
      const { uLight, uPlaces, uShades, uSun } = slot.surface.uniforms;
      for (const image of [uLight, uPlaces, uShades, uSun]) image.value.dispose();
      slot.surface.tints.dispose();
    }
    this.group.removeFromParent();
  }
}

/** Caja aproximada de una planta (por su cuadrícula), antes de tener su base. */
function footprintOf(floor: BuildingFloor, frame: BuildingFrame): THREE.Box3 {
  const { grid, inside } = floor.analysis.floor;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let iy = 0; iy < grid.ny; iy += 4) {
    for (let ix = 0; ix < grid.nx; ix += 4) {
      if (inside[iy * grid.nx + ix] !== 1) continue;
      minX = Math.min(minX, ix);
      maxX = Math.max(maxX, ix);
      minY = Math.min(minY, iy);
      maxY = Math.max(maxY, iy);
    }
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = grid.nx;
    maxY = grid.ny;
  }
  const x = (cell: number) => grid.originX + cell * grid.cell + floor.offset.x - frame.originX;
  const z = (cell: number) => -(grid.originY + cell * grid.cell + floor.offset.y - frame.originY);
  const y = floor.elevationM - frame.baseM;
  return new THREE.Box3(new THREE.Vector3(x(minX), y, z(maxY + 4)), new THREE.Vector3(x(maxX + 4), y + floor.clearHeightM, z(minY)));
}

/** Suelo, techo y remates de una planta, y sus piezas planas (antepechos y pletinas). `aKind` dice qué es cada cara. */
function surfaceGeometry(surface: SurfaceData, elevation: number, ceiling: number, floorIndex: number, single = false): THREE.BufferGeometry {
  const { x0, z0, pieces } = surface;
  const sizeX = surface.width * surface.texel;
  const sizeZ = surface.height * surface.texel;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const kinds: number[] = [];
  const index: number[] = [];
  // Esquinas en el mundo (x, z), en el orden de la imagen: la V crece hacia la Y del plano (−Z).
  const quad = (corners: ReadonlyArray<readonly [number, number]>, y: number, kind: number, down: boolean) => {
    const first = positions.length / 3;
    for (const [x, z] of corners) {
      positions.push(x, y, z);
      normals.push(0, down ? -1 : 1, 0);
      uvs.push((x - x0) / sizeX, (z0 - z) / sizeZ);
      kinds.push(kind);
    }
    if (down) index.push(first, first + 2, first + 1, first, first + 3, first + 2);
    else index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  };
  const whole = [
    [x0, z0],
    [x0 + sizeX, z0],
    [x0 + sizeX, z0 - sizeZ],
    [x0, z0 - sizeZ],
  ] as const;
  quad(whole, elevation, 0, false);
  if (!single) {
    quad(whole, elevation + ceiling, 1, true);
    quad(whole, elevation + ceiling + 0.003, 2, false);
    quad(whole, elevation, 3, false);
    for (let i = 0; i < pieces.length; i += FLAT_PIECE_STRIDE) {
      let corners: Array<[number, number]> = [0, 2, 4, 6].map((k) => [pieces[i + k], pieces[i + k + 1]]);
      // Vista desde arriba, siempre en el mismo sentido.
      const turn = (corners[1][0] - corners[0][0]) * (corners[2][1] - corners[0][1]) - (corners[1][1] - corners[0][1]) * (corners[2][0] - corners[0][0]);
      if (turn > 0) corners = corners.reverse();
      const kind = pieces[i + 8];
      quad(corners, elevation + (kind === FLAT_PIECE.strip ? 0.003 : 0.0015), kind + (kind === FLAT_PIECE.sillCap ? pieces[i + 9] / 10 : 0), false);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("aKind", new THREE.Float32BufferAttribute(kinds, 1));
  geometry.setAttribute("aFloor", new THREE.Float32BufferAttribute(new Array(kinds.length).fill(floorIndex), 1));
  geometry.setIndex(index);
  return geometry;
}

// ---------------------------------------------------------------------------
// Motor
// ---------------------------------------------------------------------------


export class Engine {
  renderer: THREE.WebGLRenderer | null = null;
  available = true;
  readonly scene = new THREE.Scene();
  readonly shared = createSharedUniforms();
  readonly surfaceTheme = createSurfaceTheme();
  readonly lineStyles: LineStyles = { uEdgeStyle: { value: new THREE.Vector4() }, uMarkStyle: { value: new THREE.Vector4() } };
  readonly sky: SkyColors = { uSkyLow: { value: new THREE.Color() }, uSkyHigh: { value: new THREE.Color() } };
  readonly flow: FlowUniforms = { uFlow: { value: 0 }, uFlowOn: { value: 0 } };
  /** Cuánto se ven los muebles (0–1). */
  readonly furnitureFade = { value: 0 };
  readonly materials;
  readonly unitGeometries = {
    box: bevelBox(),
    cylinder: bevelCylinder(24),
    socket: socketFace(),
    dome: lampDome(),
  };
  readonly rig = new CameraRig();
  private content: Content | null = null;
  private props: VisorProps | null = null;
  private events: VisorEvents | null = null;
  private dom: VisorDom | null = null;
  private labels = new LabelLayer();
  private lights = { sky: new THREE.HemisphereLight(0xf4f7ff, 0xe9edf3, 1), sun: new THREE.DirectionalLight(0xfff3e0, 1), bounce: new THREE.DirectionalLight(0xffffff, 1) };
  // Estado de la escena.
  private lifts: number[] = [];
  private liftGoal: number[] = [];
  private liftAnimation: { from: number[]; elapsed: number } | null = null;
  private visibleFloors = new Set<number>();
  /** Con el edificio cerrado, la planta que pisa la calle: las de debajo no se ven (ver `stepFacade`). */
  private groundFloor = 0;
  /** El edificio está cerrado del todo: dentro no se pinta ni se toca nada. */
  private sealed = false;
  private interior = false;
  /** Cámara y plantas con las que se miró por última vez qué símbolos tapan las paredes. */
  private sightKey = "";
  /** 0 de día y 1 de noche; entre medias mientras cambia. */
  private nightNow = 0;
  /** Lámparas apagadas a mano: planta (clave) y estancia. */
  private lampsOff = new Set<string>();
  /** Circuito por el que corre (o ha corrido) el pulso. */
  private flowChannel: string | null = null;
  private viewMode: ViewMode = "orbit";
  private walkFloor = 0;
  private moved = false;
  private homePending = true;
  private hover: Pick | null = null;
  private cover = { goal: 0, shown: 0 };
  // Pintado bajo demanda.
  private frame = 0;
  private lastTime = 0;
  private needsRender = true;
  // Sombreadores preparándose en segundo plano (ver `warmUp`).
  private warming = false;
  private warmAgain = false;
  private animations = new Set<(dt: number) => boolean>();
  private resizeObserver: ResizeObserver | null = null;
  private themeObserver: MutationObserver | null = null;
  private reducedMotion = false;
  private pixelRatio = 1;
  private quality: RenderQuality | null = null;
  /** Lo último que se ha escrito en el visor (escala, cubo, atributos): solo se escribe lo que cambia. */
  private hud = new Map<string, string>();
  private lowRes = false;
  private slowFrames = 0;
  private lastFrameAt = 0;
  // Detalle que se ve ahora (`null`: aún sin decidir para este edificio).
  private wiresShown: boolean | null = null;
  private nearConduits: boolean | null = null;
  /** Planta en la que está la cámara, o -1 si mira desde fuera. */
  private cameraFloor = -1;
  /** Única planta con tubos y conductores completos (la de la cámara), o -1 si los llevan todas. */
  private detailFloor = -1;
  private mechanismParts: boolean | null = null;
  /** Piezas del trabajador que esperan su imagen para entrar en la escena. */
  private arrivals: Array<{ content: Content; data: FloorData }> = [];
  private arrivalFrame = 0;
  private settleTimer = 0;
  private interactionUntil = 0;
  private detachEvents: (() => void) | null = null;
  // Recorrido interior.
  private keys = new Set<string>();
  private walkGoal: THREE.Vector3 | null = null;
  // Cotas.
  private measureLayer = new MeasureLayer();
  private measures: Measure[] = [];
  private pendingMeasure: MeasurePoint | null = null;
  private previewMeasure: MeasurePoint | null = null;
  /** Dónde se ha puesto el último punto con el ratón, mientras siga encima. */
  private justMeasured: { x: number; y: number } | null = null;
  // Gestos.
  private pointers = new Map<number, { x: number; y: number; type: string }>();
  private drag: {
    id: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    time: number;
    mode: "orbit" | "pan" | "look";
    pivot: THREE.Vector3;
    depth: number;
    samples: GestureSample[];
    /** Radianes de giro por píxel de arrastre. */
    rate: number;
  } | null = null;
  private twoFinger: {
    gap: number;
    angle: number;
    cx: number;
    cy: number;
    pivot: THREE.Vector3;
    depth: number;
    fov: number;
    /** Lo que se han torcido los dedos desde que se pusieron y lo que ya se ha girado la vista. */
    twist: number;
    turned: number;
    twisting: boolean;
    /** Dónde estaba el centro de los dedos y cuándo (para la inercia al levantarlos). */
    samples: GestureSample[];
  } | null = null;
  private lastTap: { x: number; y: number; time: number } | null = null;
  /** Elegir algo con un toque espera a ver si es un doble toque. */
  private tapTimer = 0;
  private wheelZoom: { factor: number; point: THREE.Vector3; left: number } | null = null;
  private hoverFrame = 0;

  constructor() {
    const instances = createInstanceMaterials(this.shared);
    const walls = createWallMaterials(this.shared, this.surfaceTheme);
    this.materials = {
      wallSolid: walls.solid,
      wallVeil: walls.veil,
      lines: createLineMaterial(this.shared, this.lineStyles),
      glass: createGlassMaterial(this.shared, this.sky),
      instances,
      conduitA: createConduitMaterial(this.shared, this.flow, 0),
      conduitB: createConduitMaterial(this.shared, this.flow, 1),
      conduitFarA: createConduitMaterial(this.shared, this.flow, 0, true),
      conduitFarB: createConduitMaterial(this.shared, this.flow, 1, true),
      wire: createWireMaterial(this.shared),
      dots: createDotsMaterial(this.shared, createSymbolAtlas(drawSymbolAtlas)),
      halos: createHaloMaterial(this.shared),
      furniture: createFurnitureMaterials(this.shared, this.furnitureFade),
      shell: createShellMaterials(this.shared, this.sky),
    };
    this.lights.bounce.position.set(0.3, -1, -0.25);
    this.scene.add(this.lights.sky, this.lights.sun, this.lights.bounce);
    this.lifts = new Array(FLOOR_TABLE_SIZE).fill(0);
    this.liftGoal = new Array(FLOOR_TABLE_SIZE).fill(0);
  }

  // ----- Estado de las vistas (lo guarda `viewStore`, que lee la barra de herramientas) -----

  private get viewState(): ViewState {
    return viewStore.get();
  }

  private setViewState(patch: Partial<ViewState>) {
    const view = this.viewState.view;
    viewStore.set(patch);
    // En planta y en alzados no se pinta la sombra del sol: se leen como un plano.
    if (patch.view !== undefined && patch.view !== view) this.applyLighting();
  }

  // ----- Montar y desmontar -----

  /** Pone el lienzo dentro de la página. Devuelve `false` si el navegador no puede dibujar en 3D. */
  mount(dom: VisorDom, props: VisorProps, events: VisorEvents): boolean {
    if (!this.available) return false;
    if (!this.renderer) {
      this.quality = chooseRenderQuality();
      try {
        this.renderer = new THREE.WebGLRenderer({ antialias: this.quality.antialias, alpha: true, stencil: true });
      } catch {
        this.available = false;
        return false;
      }
      // Leer los registros de cada sombreador frena la primera imagen: solo al programar.
      this.renderer.debug.checkShaderErrors = process.env.NODE_ENV !== "production";
      this.renderer.setClearColor(0x000000, 0);
      this.renderer.domElement.style.display = "block";
      this.renderer.domElement.style.touchAction = "none";
      this.renderer.domElement.style.width = "100%";
      this.renderer.domElement.style.height = "100%";
      // Reflejos suaves para tubos, conductores y mecanismos (una sola vez). En
      // equipos lentos no: cuesta al arrancar y en cada imagen, y casi no se nota.
      if (this.quality.environment) {
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        const room = new RoomEnvironment();
        this.scene.environment = pmrem.fromScene(room, 0.04).texture;
        room.dispose();
        pmrem.dispose();
      }
    }
    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.dom = dom;
    this.events = events;
    dom.host.appendChild(this.renderer.domElement);
    dom.root.append(this.labels.element, this.measureLayer.element);
    this.pixelRatio = Math.min(window.devicePixelRatio, this.quality?.maxPixelRatio ?? 2);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.lowRes = false;
    this.slowFrames = 0;
    this.lastFrameAt = 0;
    this.hud.clear();
    dom.root.dataset.quality = this.quality?.name ?? "normal";
    dom.root.dataset.resolution = "normal";
    this.followTheme(true);
    this.themeObserver = new MutationObserver(() => this.followTheme(false));
    this.themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(dom.host);
    this.attachEvents();
    viewStore.connect({
      setView: (view) => this.setView(view),
      setDisplay: (display) => this.setDisplay(display),
      setCut: (height) => this.setCut(height),
      setNight: (night) => this.setNight(night),
      setFurniture: (furniture) => this.setFurniture(furniture),
      setFacade: (facade) => this.setFacade(facade),
      setMeasuring: (measuring) => this.setMeasuring(measuring),
      undoMeasure: () => this.undoMeasure(),
    });
    this.update(props, events);
    // Al volver de otra pestaña siguen las cotas que hubiera.
    this.tellMeasure();
    // Al volver a montarse con lo mismo, `update` no pide nada: aquí se dice si ya está todo.
    this.requestVisible();
    this.applyDisplay();
    this.resize();
    // Al volver de la pestaña «Planta» con la vista en planta puesta: la misma zona y el mismo zoom.
    const link = viewStore.takePlanLink();
    if (link && this.viewState.view === "top") this.showPlanLink(link);
    return true;
  }

  unmount(dom: VisorDom) {
    if (this.dom !== dom) return;
    viewStore.leavePlanLink(this.planLinkNow());
    viewStore.connect(null);
    this.detachEvents?.();
    this.detachEvents = null;
    this.resizeObserver?.disconnect();
    this.themeObserver?.disconnect();
    if (this.frame) cancelAnimationFrame(this.frame);
    if (this.hoverFrame) cancelAnimationFrame(this.hoverFrame);
    if (this.settleTimer) window.clearTimeout(this.settleTimer);
    this.settleTimer = 0;
    this.cancelPendingTap();
    this.frame = 0;
    this.keys.clear();
    this.pointers.clear();
    this.drag = null;
    this.twoFinger = null;
    this.rig.stopFlight();
    this.rig.stopInertia();
    this.renderer?.domElement.remove();
    this.labels.element.remove();
    this.measureLayer.element.remove();
    dom.root.dataset.ready = "false";
    this.dom = null;
    this.events = null;
  }

  // ----- Propiedades de la página -----

  update(props: VisorProps, events: VisorEvents) {
    const previous = this.props;
    this.props = props;
    this.events = events;
    if (!previous || previous.building !== props.building) this.setBuilding(props.building);
    const floorsChanged = !previous || previous.building !== props.building || previous.floorKeys.join("|") !== props.floorKeys.join("|");
    if (floorsChanged || previous.separated !== props.separated) this.updateFloors(!previous || previous.building !== props.building);
    if (!previous || previous.model !== props.model || floorsChanged) {
      this.refreshLayerFilter();
      this.requestVisible();
    }
    this.refreshChannels();
    this.updateFlow();
    if (!previous || previous.hiddenSymbols !== props.hiddenSymbols) this.refreshSymbols();
    if (!previous || previous.selectedUnit !== props.selectedUnit || previous.building !== props.building) this.refreshUnitTints();
    if (!previous || previous.coverLeft !== props.coverLeft) this.setCover(props.coverLeft);
    if (previous && previous.mode !== props.mode) this.setMode(props.mode);
    else if (!previous && props.mode === "walk") this.setMode("walk");
    // Lo que se elige está dentro: el edificio se abre.
    if (props.selection || props.selectedUnit || props.highlight !== null) this.openFacade();
    if (this.dom) {
      const selection = props.selection;
      this.dom.root.dataset.selected = selection ? (selection.kind === "circuit" ? selection.id : `punto-${selection.id}`) : (props.selectedUnit ?? "");
      this.dom.root.dataset.floors = String(this.visibleFloors.size);
      this.dom.root.dataset.model = props.model;
    }
    this.updateCutState();
    this.invalidate();
  }

  private setBuilding(building: BuildingAnalysis) {
    this.content?.dispose();
    this.content = new Content(building, this);
    this.scene.add(this.content.group);
    // Las capas nuevas empiezan con todo: el detalle se decide otra vez en la primera imagen.
    this.wiresShown = null;
    this.nearConduits = null;
    this.detailFloor = -1;
    this.mechanismParts = null;
    this.labels.setLabels(this.content.labels);
    this.resetLamps();
    this.flowChannel = null;
    this.flow.uFlowOn.value = 0;
    this.sealed = false;
    this.groundFloor = 0;
    this.lifts.fill(0);
    this.liftGoal.fill(0);
    this.liftAnimation = null;
    this.homePending = true;
    this.moved = false;
    this.hover = null;
    this.cancelPendingTap();
    this.doorsChanged = true;
    this.forgetMeasures();
    if (this.viewMode === "walk") this.leaveWalk(false);
    const sizes = this.content.slots.map((slot) => slot.bounds.getSize(new THREE.Vector3()).length());
    this.rig.sceneRadius = Math.max(4, ...sizes);
  }

  // ----- Plantas visibles y separación -----

  private updateFloors(fresh: boolean) {
    const content = this.content!;
    const props = this.props!;
    const keys = new Set(props.floorKeys);
    this.visibleFloors = new Set(content.slots.map((slot, index) => (keys.has(slot.floor.key) ? index : -1)).filter((index) => index >= 0));
    if (this.visibleFloors.size === 0) this.visibleFloors.add(0);
    // Al separar, cada planta sube tantos huecos como plantas visibles tiene debajo.
    const gap = separationGap(content.span, content.slots[0]?.floor.heightM ?? 3);
    let below = 0;
    content.slots.forEach((_slot, index) => {
      this.liftGoal[index] = props.separated ? below * gap : 0;
      if (this.visibleFloors.has(index)) below++;
    });
    const lifting = content.slots.some((_slot, index) => this.lifts[index] !== this.liftGoal[index]);
    if (fresh || this.reducedMotion) {
      for (let i = 0; i < content.slots.length; i++) this.lifts[i] = this.liftGoal[i];
      this.liftAnimation = null;
    } else if (lifting) {
      this.liftAnimation = { from: this.lifts.slice(), elapsed: 0 };
      if (!this.moved) this.homePending = true;
    }
    this.writeFloorTable();
    this.refreshLayerFilter();
    this.tellBlock();
    // Separadas ocupan más: si nadie ha movido la cámara, se encuadran otra vez (con animación, al terminar: ver `stepLifts`).
    // Y si lo que se ve queda del todo fuera de la pantalla, la cámara va a buscarlo.
    if (fresh || this.homePending || !this.dom) return;
    if ((lifting && this.reducedMotion && !this.moved) || this.contentOffScreen()) this.goHome(650);
  }

  /**
   * Qué trozos de cada pieza se dibujan: los de las plantas entre la más baja
   * y la más alta que se ven (por ellas pasan los montantes) y, de la
   * instalación, solo los del modelo puesto.
   */
  private refreshLayerFilter() {
    const content = this.content;
    const props = this.props;
    if (!content || !props) return;
    const visible = this.shownFloors();
    const low = Math.min(...visible);
    const high = Math.max(...visible);
    const model = props.model;
    const filter = (floorIndex: number, chunkModel: string | null) => floorIndex >= low && floorIndex <= high && (chunkModel === null || chunkModel === model);
    for (const layer of Object.values(content.layers)) layer.setFilter(filter);
    const own = this.detailFloor;
    if (own >= 0) {
      // Los montantes que llegan desde abajo son del trozo de la planta anterior.
      const detailed = (floorIndex: number, chunkModel: string | null) =>
        filter(floorIndex, chunkModel) && (floorIndex === own || (floorIndex === own - 1 && "links"));
      const simple = (floorIndex: number, chunkModel: string | null) =>
        filter(floorIndex, chunkModel) && floorIndex !== own && (floorIndex !== own - 1 || "rest");
      content.layers.conduits.setFilter(detailed);
      content.layers.wires.setFilter(detailed);
      content.layers.conduitsFar.setFilter(simple);
    }
    this.showStructure();
  }

  /** Plantas a la vista: las elegidas menos, con el edificio cerrado, las que quedan bajo la acera. */
  private shownFloors(): number[] {
    return [...this.visibleFloors].filter((index) => index >= this.groundFloor);
  }

  private showStructure() {
    const content = this.content;
    if (!content) return;
    const structure = this.viewState.display !== "install";
    const shown = this.shownFloors();
    const lowest = Math.min(...shown);
    content.slots.forEach((slot, index) => {
      if (!slot.surface) return;
      slot.surface.mesh.visible = structure && shown.includes(index);
      // Sombra de apoyo: solo bajo la más baja.
      slot.surface.shadow.visible = structure && index === lowest;
    });
  }

  private writeFloorTable() {
    const content = this.content;
    if (!content) return;
    const table = this.shared.uFloorTable.value;
    const data = table.image.data as Float32Array;
    data.fill(0);
    const visible = this.shownFloors();
    const low = Math.min(...visible);
    const high = Math.max(...visible);
    content.slots.forEach((_slot, index) => {
      if (index >= FLOOR_TABLE_SIZE) return;
      data[index * 4] = this.lifts[index];
      data[index * 4 + 1] = visible.includes(index) ? 1 : 0;
      // Entre la más baja y la más alta que se ven: los montantes pasan por ellas.
      data[index * 4 + 2] = index >= low && index <= high ? 1 : 0;
      data[index * 4 + 3] = this.cutWorldAt(index);
    });
    table.needsUpdate = true;
  }

  /**
   * Las piezas que llegan del trabajador entran de una en una, cada una en su
   * imagen: si llegan varias a la vez no se juntan en una sola tarea larga y la
   * página sigue respondiendo mientras aparece el modelo.
   */
  private queueArrival(content: Content, data: FloorData) {
    this.arrivals.push({ content, data });
    if (!this.arrivalFrame) this.arrivalFrame = requestAnimationFrame(this.takeArrival);
  }

  private takeArrival = () => {
    this.arrivalFrame = 0;
    const next = this.arrivals.shift();
    const content = this.content;
    if (next && content && next.content === content) {
      if ("furniture" in next.data) this.furnish(content, next.data.furniture);
      else if ("facade" in next.data) this.placeFacade(content, next.data.facade);
      else this.place(content, next.data);
    }
    // Las de un edificio que ya no se ve se tiran.
    this.arrivals = this.arrivals.filter((item) => item.content === this.content);
    if (this.arrivals.length > 0) this.arrivalFrame = requestAnimationFrame(this.takeArrival);
  };

  /** Mete en la escena la base de una planta o su instalación. */
  private place(content: Content, data: Exclude<FloorData, { part: "furniture" | "facade" }>) {
    if ("base" in data) {
      content.addBase(data.base);
      this.applyNight(this.nightNow);
    } else content.addInstall(data.install);
    this.refreshChannels();
    this.refreshUnitTints();
    this.updateFloors(false);
    this.updateCutState();
    this.applyDisplay();
    this.warmUp();
    this.requestVisible();
    this.invalidate();
  }

  /** Pide las piezas que faltan de las plantas que se ven (primero las bases). */
  private requestVisible() {
    const content = this.content;
    const props = this.props;
    if (!content || !props) return;
    const wanted: Array<{ index: number; part: "base" | ModelKind }> = [];
    for (const index of [...this.visibleFloors].sort((a, b) => a - b)) wanted.push({ index, part: "base" });
    for (const index of [...this.visibleFloors].sort((a, b) => a - b)) wanted.push({ index, part: props.model });
    let pending = 0;
    for (const { index, part } of wanted) {
      const slot = content.slots[index];
      const loaded = part === "base" ? slot.base !== null : slot.installs[part] !== undefined;
      if (loaded) continue;
      pending++;
      if (slot.requested.has(part)) continue;
      slot.requested.add(part);
      requestFloorData(content.building, part === "base" ? { floorIndex: index, part: "base" } : { floorIndex: index, part })
        .then((data) => {
          if (this.content !== content) return;
          this.queueArrival(content, data);
        })
        .catch(() => {
          slot.requested.delete(part);
        });
    }
    if (this.dom) this.dom.root.dataset.ready = pending === 0 && !this.warming ? "true" : "false";
    if (pending === 0 && this.homePending && this.rig.width > 1) {
      this.homePending = false;
      this.goHome(0);
    }
  }

  // ----- Canales: color, oculto y resaltado -----

  private channelFilter(key: string): string | null {
    const props = this.props!;
    if (key.startsWith("c:")) {
      const id = key.slice(2);
      return props.filterBy === "circuit" ? id : (this.content?.circuitCode.get(id) ?? id);
    }
    if (key === "link:individual" || key === "link:shaft") return "di";
    if (key === "link:general") return "lga";
    if (key === "tel:secondary" || key === "tel:principal") return "canalizaciones";
    if (key.startsWith("tel:")) return key.slice(4);
    return null;
  }

  private channelModel(key: string): ModelKind {
    return key.startsWith("tel:") || key === "none:telecom" ? "telecom" : "electric";
  }

  /** Circuito (canal) que lleva lo elegido. */
  private chosenChannel(): string | null {
    const selection = this.props?.selection;
    if (!selection) return null;
    if (selection.kind === "circuit") return `c:${selection.id}`;
    const point = this.findPoint(selection.id, selection.floorKey);
    return point?.circuitId ? `c:${point.circuitId}` : null;
  }

  private refreshChannels() {
    const content = this.content;
    const props = this.props;
    if (!content || !props) return;
    const rows = Math.ceil(Math.max(1, content.channels.length) / CHANNEL_TABLE_WIDTH) * 2;
    let table = this.shared.uChannelTable.value;
    if (table.image.height < rows) {
      table.dispose();
      table = createChannelTable(rows);
      this.shared.uChannelTable.value = table;
    }
    const data = table.image.data as Float32Array;
    const chosen = this.chosenChannel();
    const hoverKey = this.hover ? (content.channels[this.hover.channel]?.key ?? null) : null;
    const highlight = props.highlight;
    let emphasis = false;
    const color = new THREE.Color();
    content.channels.forEach((info, index) => {
      const column = index % CHANNEL_TABLE_WIDTH;
      const block = Math.floor(index / CHANNEL_TABLE_WIDTH);
      const row0 = (block * 2 * CHANNEL_TABLE_WIDTH + column) * 4;
      const row1 = ((block * 2 + 1) * CHANNEL_TABLE_WIDTH + column) * 4;
      color.set(info.color);
      data[row0] = color.r;
      data[row0 + 1] = color.g;
      data[row0 + 2] = color.b;
      data[row0 + 3] = info.radiusM;
      const filter = this.channelFilter(info.key);
      const hidden = this.channelModel(info.key) !== props.model || (filter !== null && props.hidden.has(filter));
      const strong = !hidden && chosen === info.key;
      const soft = !hidden && !strong && (hoverKey === info.key || (highlight !== null && filter === highlight));
      if (strong || soft) emphasis = true;
      data[row1] = hidden ? 1 : 0;
      data[row1 + 1] = strong ? 2 : soft ? 1 : 0;
      data[row1 + 2] = 1;
      data[row1 + 3] = info.wireRadiusM;
    });
    // Atenuar los demás: más si hay uno elegido que si solo se pasa por encima.
    const anySoft = hoverKey !== null || highlight !== null;
    content.channels.forEach((info, index) => {
      const column = index % CHANNEL_TABLE_WIDTH;
      const block = Math.floor(index / CHANNEL_TABLE_WIDTH);
      const row1 = ((block * 2 + 1) * CHANNEL_TABLE_WIDTH + column) * 4;
      if (data[row1 + 1] > 0.5) return;
      data[row1 + 2] = chosen ? 0.2 : anySoft && emphasis ? 0.45 : 1;
    });
    table.needsUpdate = true;
    this.shared.uEmphasisActive.value = emphasis ? 1 : 0;
    this.shared.uChosenActive.value = chosen ? 1 : 0;
    // La pasada de lo resaltado solo hace falta si hay algo resaltado.
    content.layers.conduits.setObjectWanted(1, emphasis);
    content.layers.conduitsFar.setObjectWanted(1, emphasis);
    this.invalidate();
  }

  /** Tipos de mecanismo que se ven (los ocultos en la leyenda no se pintan ni se pueden tocar). */
  private refreshSymbols() {
    const shown = this.shared.uSymbolShown.value;
    const hidden = this.props?.hiddenSymbols;
    SYMBOL_KEYS.forEach((key, index) => {
      shown[index] = hidden?.has(key) ? 0 : 1;
    });
    // Si lo que se ocultó estaba bajo el cursor, se suelta.
    if (this.hover?.kind === "point" && this.hover.pointId !== null) this.setHover(null);
    this.invalidate();
  }

  private symbolHidden(symbol: number): boolean {
    return symbol >= 0 && this.shared.uSymbolShown.value[symbol] < 0.5;
  }

  /** Color de cada unidad en el suelo (edificios). */
  private refreshUnitTints() {
    const content = this.content;
    const props = this.props;
    if (!content || !props) return;
    const unitType = new Map(content.building.units.map((unit) => [unit.key, unit.type]));
    const color = new THREE.Color();
    for (const slot of content.slots) {
      if (!slot.surface) continue;
      const data = slot.surface.tints.image.data as Uint8Array;
      data.fill(0);
      if (!content.building.single) {
        slot.floor.unitKeys.forEach((key, index) => {
          const share = props.selectedUnit === null ? UNIT_TINT.normal : key === props.selectedUnit ? UNIT_TINT.chosen : UNIT_TINT.others;
          color.set(UNIT_TYPE_COLORS[unitType.get(key) ?? "common"]);
          data.set([Math.round(color.r * 255), Math.round(color.g * 255), Math.round(color.b * 255), Math.round(share * 255)], (index + 1) * 4);
        });
      }
      slot.surface.tints.needsUpdate = true;
    }
    this.invalidate();
  }

  // ----- Día y noche -----

  /** Mientras no se elija a mano, de noche con el tema oscuro y de día con el claro. */
  private followTheme(now: boolean) {
    if (viewStore.nightChosen()) {
      if (now) this.applyNight(this.viewState.night ? 1 : 0);
    } else this.setNight(document.documentElement.dataset.theme === "dark", now);
    this.labels.remeasure();
    this.invalidate();
  }

  /** Cambia poco a poco entre el día y la noche. */
  setNight(night: boolean, now = false) {
    this.setViewState({ night });
    const goal = night ? 1 : 0;
    if (now || this.reducedMotion || !this.dom) {
      this.applyNight(goal);
      return;
    }
    const from = this.nightNow;
    if (from === goal) return;
    let elapsed = 0;
    this.animations.add((dt) => {
      if (this.viewState.night !== night) return false;
      elapsed += dt * 1000;
      const t = Math.min(1, elapsed / NIGHT_MS);
      this.applyNight(from + (goal - from) * easeInOut(t));
      this.needsRender = true;
      return t < 1;
    });
    this.invalidate();
  }

  private applyNight(night: number) {
    this.nightNow = night;
    this.shared.uNight.value = night;
    const palette = paletteAt(night);
    applySurfaceTheme(this.surfaceTheme, palette);
    this.materials.wallSolid.color.copy(palette.wall);
    this.materials.wallVeil.color.copy(palette.veil);
    this.materials.wallVeil.opacity = palette.veilAlpha;
    this.materials.glass.color.copy(palette.glass);
    this.sky.uSkyLow.value.copy(palette.skyLow);
    this.sky.uSkyHigh.value.copy(palette.skyHigh);
    this.lineStyles.uEdgeStyle.value.set(palette.edge.r, palette.edge.g, palette.edge.b, palette.edgeAlpha);
    this.lineStyles.uMarkStyle.value.set(palette.mark.r, palette.mark.g, palette.mark.b, 0.5);
    this.materials.halos.uniforms.uOpacity.value = palette.haloAlpha;
    this.applyLighting();
    // De noche el lienzo se oscurece aunque la página esté en claro (los rótulos de dentro toman los colores del tema oscuro).
    const root = this.dom?.root;
    if (root) {
      root.dataset.night = this.viewState.night ? "true" : "false";
      if (this.viewState.night) root.dataset.theme = "dark";
      else delete root.dataset.theme;
    }
  }

  private applyLighting() {
    const night = this.nightNow;
    const day = this.interior ? LIGHTING.inside : LIGHTING.outside;
    const mix = (from: number, to: number) => from + (to - from) * night;
    this.lights.sky.intensity = mix(day.sky, LIGHTING.night.sky);
    this.lights.sun.intensity = mix(day.sun, LIGHTING.night.sun);
    this.lights.bounce.intensity = mix(day.bounce, LIGHTING.night.bounce);
    this.lights.sky.color.set(0xf4f7ff);
    this.lights.sky.groundColor.set(0xe9edf3);
    this.lights.sun.color.set(0xfff3e0).lerp(WHITE, night);
    this.lights.sun.position.set(-0.38, 1, 0.3).normalize();
    this.scene.environmentIntensity = LIGHTING.environment;
    const flat = isFlatView(this.viewState.view);
    this.surfaceTheme.uSunShadow.value = this.interior || flat ? 0 : LIGHTING.sunShadow * (1 - night);
    this.surfaceTheme.uSunPatch.value = this.interior ? LIGHTING.sunPatch * (1 - night) : 0;
  }

  // ----- Muebles -----

  setFurniture(furniture: boolean) {
    this.setViewState({ furniture });
    this.invalidate();
  }

  /** Planta cuyos muebles se ven: la única que hay a la vista o, por dentro, la de la cámara. */
  private furnishedFloor(): number {
    if (!this.viewState.furniture || this.viewState.display !== "normal" || this.props?.preview) return -1;
    if (this.visibleFloors.size === 1) return Math.min(...this.visibleFloors);
    return this.interior || this.viewMode === "walk" ? this.cameraFloor : -1;
  }

  /** Enseña o quita los muebles, y los pide la primera vez que hacen falta (nunca antes que el resto del modelo). */
  private stepFurniture(dt: number): boolean {
    const content = this.content;
    const dom = this.dom;
    if (!content || !dom) return false;
    const floorIndex = this.furnishedFloor();
    const slot = content.slots[floorIndex];
    if (slot?.base && !content.furniture.has(floorIndex) && !slot.requested.has("furniture") && dom.root.dataset.ready === "true") {
      slot.requested.add("furniture");
      requestFloorData(content.building, { floorIndex, part: "furniture" })
        .then((data) => {
          if (this.content === content) this.queueArrival(content, data);
        })
        // Sin muebles el modelo sigue valiendo: no se vuelve a intentar.
        .catch(() => undefined);
    }
    const faint = this.props?.selection != null;
    const changing = content.furniture.update(floorIndex, faint, dt, this.reducedMotion);
    const shown = content.furniture.floorIndex >= 0 && floorIndex >= 0;
    // Los símbolos solo tienen que guardar su sitio si hay muebles que los puedan tapar.
    content.layers.dots.setObjectWanted(1, content.furniture.floorIndex >= 0);
    this.setData(dom.root, "furniture", !shown ? "" : faint ? "faint" : "on");
    const note = dom.furnitureNote;
    if (note && this.changed("furniture-note", shown ? "" : "none")) note.style.display = shown ? "" : "none";
    return changing;
  }

  /** Guarda los muebles que han llegado y los enseña en cuanto la tarjeta gráfica los tiene listos (sin parar lo demás). */
  private furnish(content: Content, furniture: FloorFurniture) {
    const surface = content.slots[furniture.floorIndex].surface;
    if (!surface || !this.renderer || content.furniture.has(furniture.floorIndex)) return;
    const group = content.furniture.add(furniture, surface.uniforms);
    const show = () => {
      content.furniture.release(furniture.floorIndex);
      this.invalidate();
    };
    this.renderer.compileAsync(group, this.rig.camera, this.scene).then(show, show);
  }

  // ----- Fachada -----

  /** Cierra el edificio con sus fachadas (y deja de elegir, medir o mirar por dentro) o lo abre. */
  setFacade(facade: boolean) {
    if (facade) {
      if (this.measuring) this.setMeasuring(false);
      if (this.viewMode === "walk") this.leaveWalk(true);
      if (this.viewState.display !== "normal") this.setDisplay("normal");
      if (this.props?.selection) this.events?.onSelect(null);
      if (this.props?.selectedUnit) this.events?.onSelectUnit(null);
      if (this.viewState.view === "top") this.setView("perspective");
      this.setHover(null);
    }
    this.setViewState({ facade });
    // El edificio cerrado es algo más alto: si nadie ha movido la cámara, se encuadra otra vez.
    if (!this.moved && this.dom) this.goHome(RESHAPE_MS);
    this.invalidate();
  }

  /** Lo que se pide ver está dentro: el edificio no puede seguir cerrado. */
  private openFacade() {
    if (this.viewState.facade) this.setFacade(false);
  }

  /** La barra enseña «Fachada» o «Muebles» según haya a la vista un edificio o una sola planta. */
  private tellBlock() {
    this.setViewState({ block: this.visibleFloors.size > 1 && this.viewMode === "orbit" });
  }

  /** Por arriba se cierra con la cubierta: están puestas todas las plantas hasta la última, sin separar ni cortar. */
  private roofed(): boolean {
    const visible = [...this.visibleFloors];
    const [low, high] = [Math.min(...visible), Math.max(...visible)];
    return this.content !== null && high === this.content.slots.length - 1 && visible.length === high - low + 1 && this.viewState.cut === null && this.props?.separated !== true;
  }

  private facadeWanted(): boolean {
    return this.viewState.facade && this.visibleFloors.size > 1 && this.viewMode === "orbit" && !this.props?.preview;
  }

  /** Primera planta que se ve: con el edificio cerrado, la que pisa la calle. */
  private lowestShown(): number {
    if (!this.content || !this.facadeWanted() || !this.roofed()) return 0;
    const street = this.content.slots.findIndex((slot) => onStreet(slot.floor));
    return this.visibleFloors.has(street) ? street : 0;
  }

  /** Si una planta tiene otra apoyada encima. */
  private coveredByNext(index: number): boolean {
    return this.visibleFloors.has(index + 1) && Math.abs(this.lifts[index + 1] - this.lifts[index]) < 0.01;
  }

  /** Sube o baja la fachada, y la pide la primera vez que hace falta. Cerrado del todo, lo de dentro deja de pintarse. */
  private stepFacade(dt: number): boolean {
    const content = this.content;
    const dom = this.dom;
    if (!content || !dom || content.building.single) return false;
    const wanted = this.facadeWanted();
    const lowest = this.lowestShown();
    if (lowest !== this.groundFloor) {
      this.groundFloor = lowest;
      this.writeFloorTable();
      this.refreshLayerFilter();
    }
    const visible = this.shownFloors();
    if (wanted && dom.root.dataset.ready === "true") {
      for (const floorIndex of visible) {
        const slot = content.slots[floorIndex];
        if (content.shell.has(floorIndex) || slot.requested.has("facade")) continue;
        slot.requested.add("facade");
        requestFloorData(content.building, { floorIndex, part: "facade" })
          .then((data) => {
            if (this.content === content) this.queueArrival(content, data);
          })
          .catch(() => slot.requested.delete("facade"));
      }
    }
    const roofed = this.roofed();
    content.shell.setRange(Math.min(...visible), Math.max(...visible), roofed ? Math.max(...visible) : -1, visible.filter((index) => this.coveredByNext(index)));
    const box = this.visibleBox();
    const changing = content.shell.update(wanted && visible.every((index) => content.shell.has(index)), box.min.y - 0.35, box.max.y + 0.35, dt, this.reducedMotion);
    const sealed = wanted && roofed && content.shell.raised;
    if (sealed !== this.sealed) {
      this.sealed = sealed;
      content.inside.visible = !sealed;
      content.shell.setSealed(sealed);
      this.needsRender = true;
    }
    this.setData(dom.root, "facade", !wanted && !content.shell.shown ? "" : sealed ? "closed" : content.shell.raised && wanted ? "open" : "moving");
    return changing;
  }

  private placeFacade(content: Content, facade: FloorFacade) {
    content.shell.addFacade(facade);
    this.warmUp();
    this.invalidate();
  }

  // ----- Pulso del circuito elegido -----

  /**
   * Al elegir un circuito (o uno de sus puntos), unos pulsos salen del cuadro y
   * lo recorren unos segundos: así se ve de dónde viene y hasta dónde llega. No
   * se queda en marcha para no gastar batería, y no sale si en el dispositivo
   * se ha pedido menos movimiento.
   */
  private updateFlow() {
    const chosen = this.chosenChannel();
    if (chosen === this.flowChannel) return;
    this.flowChannel = chosen;
    this.flow.uFlowOn.value = 0;
    if (!chosen || this.reducedMotion || !this.dom) return;
    let elapsed = 0;
    this.animations.add((dt) => {
      if (this.flowChannel !== chosen) return false;
      elapsed += dt;
      this.flow.uFlow.value = elapsed * FLOW_SPEED_M;
      this.flow.uFlowOn.value = Math.min(1, elapsed / 0.3, Math.max(0, (FLOW_TIME_S - elapsed) / 0.8));
      this.needsRender = true;
      return elapsed < FLOW_TIME_S;
    });
  }

  // ----- Lámparas -----

  /** Estancia a la que mira un mecanismo. */
  private roomOf(point: PointPick): number {
    const content = this.content;
    const floor = content?.slots[point.floorIndex]?.floor;
    if (!content || !floor) return 0;
    const x = point.x + point.fx * 0.12 - floor.offset.x + content.frame.originX;
    const y = -(point.z + point.fz * 0.12) - floor.offset.y + content.frame.originY;
    return roomIdAt(floor.analysis.floor, x, y);
  }

  private lampKey(floorIndex: number, room: number): string {
    return `${this.content?.slots[floorIndex]?.floor.key ?? floorIndex}|${room}`;
  }

  /** Enciende o apaga las lámparas de una estancia. */
  private toggleLamps(floorIndex: number, room: number) {
    if (room <= 0) return;
    const key = this.lampKey(floorIndex, room);
    const off = !this.lampsOff.has(key);
    if (off) this.lampsOff.add(key);
    else this.lampsOff.delete(key);
    const table = this.shared.uRoomTable.value;
    const data = table.image.data as Uint8Array;
    const at = floorIndex * ROOM_TABLE_WIDTH + roomSlot(room);
    const from = data[at];
    const goal = off ? 0 : 255;
    let elapsed = 0;
    this.animations.add((dt) => {
      if (this.lampsOff.has(key) !== off) return false;
      elapsed += dt * 1000;
      const t = this.reducedMotion ? 1 : Math.min(1, elapsed / LAMP_MS);
      data[at] = Math.round(from + (goal - from) * t);
      table.needsUpdate = true;
      this.needsRender = true;
      return t < 1;
    });
    if (this.dom) this.setData(this.dom.root, "apagadas", String(this.lampsOff.size));
    this.invalidate();
  }

  /** Todas las lámparas encendidas (al abrir otro plano). */
  private resetLamps() {
    this.lampsOff.clear();
    const table = this.shared.uRoomTable.value;
    (table.image.data as Uint8Array).fill(255);
    table.needsUpdate = true;
    if (this.dom) this.setData(this.dom.root, "apagadas", "0");
  }

  // ----- Vistas, modos y corte -----

  setView(view: ViewName, animate = true) {
    if (this.viewMode === "walk") this.leaveWalk(true);
    // En planta solo se vería la cubierta.
    if (view === "top") this.openFacade();
    this.setViewState({ view });
    this.moved = true;
    this.flyToView(view, animate ? 750 : 0);
  }

  setDisplay(display: DisplayMode) {
    if (display !== "normal") this.openFacade();
    this.setViewState({ display });
    this.applyDisplay();
    this.invalidate();
  }

  private applyDisplay() {
    const display = this.viewState.display;
    this.shared.uXray.value = display === "xray" ? 1 : 0;
    this.shared.uStructure.value = display === "install" ? 0 : 1;
    const content = this.content;
    if (!content) return;
    const structure = display !== "install";
    content.layers.walls.setWanted(structure);
    content.layers.lines.setWanted(structure);
    content.layers.glass.setWanted(structure);
    content.batches.joinery.setWanted(structure);
    this.showStructure();
    this.refreshGlass();
    this.doorsChanged = true;
  }

  private refreshGlass() {
    setGlassInside(this.materials.glass, this.interior && this.viewState.display !== "xray");
  }

  /** Planta que se está mirando: la única que se ve o la que tiene el centro de la cámara. */
  private lookedFloorIndex(): number {
    const content = this.content;
    if (!content) return 0;
    const visible = [...this.visibleFloors].sort((a, b) => a - b);
    if (visible.length === 1) return visible[0];
    const target = this.rig.target();
    for (const index of visible) {
      const slot = content.slots[index];
      const base = slot.bounds.min.y + this.lifts[index];
      if (target.y >= base - 0.2 && target.y <= base + slot.floor.heightM) return index;
    }
    return visible[visible.length - 1];
  }

  /**
   * Planta en la que corta el corte (y la que se ve desde arriba): la única
   * que se ve o, con varias apiladas, la de más arriba. Para cortar otra, se
   * toca su rótulo y se queda sola.
   */
  private cutFloorIndex(): number {
    return this.visibleFloors.size === 0 ? 0 : Math.max(...this.visibleFloors);
  }

  /** Plantas separadas: el corte se hace en cada una a su altura. */
  private cutsEveryFloor(): boolean {
    return this.props?.separated === true && this.visibleFloors.size > 1;
  }

  /** Altura libre de una planta (hasta el techo). */
  private clearOf(slot: FloorSlot): number {
    return slot.base?.ceilingM ?? slot.floor.clearHeightM;
  }

  /**
   * Altura del corte en el mundo para lo de una planta. Con las plantas
   * apiladas, todo se corta a la altura del corte en la planta elegida (lo de
   * encima se quita y lo de debajo queda bajo su forjado); separadas, cada
   * planta a su altura.
   */
  private cutWorldAt(index: number): number {
    const content = this.content;
    const cut = this.viewState.cut;
    if (!content || cut === null) return NO_CUT;
    const at = this.cutsEveryFloor() ? index : this.cutFloorIndex();
    const slot = content.slots[at];
    if (!slot) return NO_CUT;
    return slot.bounds.min.y + this.lifts[at] + Math.min(cut, this.clearOf(slot));
  }

  setCut(height: number | null) {
    this.setViewState({ cut: height });
    this.updateCutState();
    this.invalidate();
  }

  private updateCutState() {
    const content = this.content;
    if (!content) return;
    const cut = this.viewState.cut;
    const every = this.cutsEveryFloor();
    const index = this.cutFloorIndex();
    const cutMax = every ? Math.max(...[...this.visibleFloors].map((i) => this.clearOf(content.slots[i]))) : this.clearOf(content.slots[index]);
    // El nombre de la planta solo hace falta si se ven varias.
    const cutFloor = this.visibleFloors.size < 2 ? "" : every ? "cada planta" : content.slots[index].floor.name;
    this.setViewState({ cutFloor, cutMax: Math.round(cutMax * 100) / 100 });
    for (const [i, other] of content.slots.entries()) {
      if (!other.surface) continue;
      const cutsHere = cut !== null && (every ? this.visibleFloors.has(i) : i === index);
      other.surface.uniforms.uSectionY.value = cutsHere ? other.bounds.min.y + Math.min(cut, this.clearOf(other)) - 0.003 : -1e6;
      other.surface.uniforms.uSectionH.value = cutsHere ? cut : 0;
    }
    this.writeFloorTable();
  }

  /** Enseña solo una planta (al tocar su rótulo). */
  isolateFloor(key: string) {
    this.events?.onIsolateFloor(key);
  }

  private setMode(mode: ViewMode) {
    if (mode === this.viewMode) return;
    if (mode === "walk") this.enterWalk();
    else this.leaveWalk(true);
  }

  // ----- Encuadres -----

  /** Caja de lo que se ve ahora (plantas visibles, ya separadas). */
  private visibleBox(): THREE.Box3 {
    const box = new THREE.Box3();
    const content = this.content;
    if (!content) return box.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(8, 3, 8));
    const lowest = this.lowestShown();
    for (const index of this.visibleFloors) {
      if (index < lowest) continue;
      const slot = content.slots[index];
      const piece = slot.bounds.clone();
      piece.max.y += (slot.floor.repeat - 1) * slot.floor.heightM;
      piece.translate(new THREE.Vector3(0, this.liftGoal[index], 0));
      box.union(piece);
    }
    if (this.facadeWanted() && this.roofed()) {
      const { bounds, floor } = content.slots[content.slots.length - 1];
      box.max.y = bounds.min.y + floor.repeat * floor.heightM + ROOF_TOP_M;
    }
    if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(8, 3, 8));
    return box;
  }

  private homePose(view: ViewName): Pose {
    const box = this.visibleBox();
    const single = this.content?.building.single ?? true;
    const home = single ? HOME.dwelling : HOME.building;
    if (view === "perspective") {
      const direction = home.direction.clone().normalize().negate();
      return this.rig.frame(box, Math.atan2(-direction.x, -direction.z), Math.asin(-direction.y), false, home.fill, ORBIT_FOV, this.pavement(box));
    }
    const angles = VIEW_ANGLES[view];
    return this.rig.frame(box, angles.yaw, angles.pitch, true, 0.9);
  }

  /** Esquinas de la acera, si se ve: que tampoco se salga del encuadre. */
  private pavement(box: THREE.Box3): THREE.Vector3[] {
    const content = this.content;
    if (!content || content.building.single) return [];
    const lowest = Math.max(Math.min(...this.visibleFloors), this.lowestShown());
    if (!onStreet(content.slots[lowest].floor)) return [];
    const m = STREET_FRAME_M;
    return [box.min.x - m, box.max.x + m].flatMap((x) => [box.min.z - m, box.max.z + m].map((z) => new THREE.Vector3(x, box.min.y, z)));
  }

  private goHome(duration: number, onDone?: () => void) {
    const pose = this.homePose(this.viewState.view);
    this.rig.flyTo(pose, this.reducedMotion ? 0 : duration, onDone);
    this.invalidate();
  }

  /**
   * Vuelo a una vista. Si se estaba mirando de cerca una zona (bastante más
   * cerca que el encuadre de todo), la vista nueva sigue en esa zona y con el
   * mismo zoom; si no, enseña todo lo que se ve.
   */
  private flyToView(view: ViewName, duration: number) {
    const pose = this.homePose(view);
    const current = this.rig.target();
    const currentHalf = this.rig.visibleHalf();
    const homeHalf = pose.ortho ? pose.orthoHalf : pose.distance * Math.tan(THREE.MathUtils.degToRad(pose.fov) / 2);
    const box = this.visibleBox().expandByScalar(0.5);
    if (this.moved && box.containsPoint(current) && currentHalf < homeHalf * KEEP_FOCUS_SHARE) {
      const forward = new THREE.Vector3(-Math.sin(pose.yaw) * Math.cos(pose.pitch), -Math.sin(pose.pitch), -Math.cos(pose.yaw) * Math.cos(pose.pitch));
      pose.target.copy(current);
      if (pose.ortho) {
        // Lo mirado se queda en el centro; en altura (o en fondo), en mitad de lo que se ve.
        pose.target.addScaledVector(forward, box.getCenter(new THREE.Vector3()).sub(current).dot(forward));
        pose.orthoHalf = currentHalf;
      } else pose.distance = Math.max(this.rig.minDistance, currentHalf / Math.tan(THREE.MathUtils.degToRad(pose.fov) / 2));
    }
    this.rig.flyTo(pose, this.reducedMotion ? 0 : duration);
    this.invalidate();
  }

  private contentOffScreen(): boolean {
    const box = this.visibleBox();
    this.rig.apply();
    const corners: THREE.Vector3[] = [];
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) corners.push(new THREE.Vector3(x, y, z));
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(this.rig.camera.projectionMatrix, this.rig.camera.matrixWorldInverse));
    return !frustum.intersectsBox(box);
  }

  // ----- Tamaño y ficha -----

  private resize() {
    const dom = this.dom;
    const renderer = this.renderer;
    if (!dom || !renderer) return;
    const width = dom.host.clientWidth;
    const height = dom.host.clientHeight;
    if (width === 0 || height === 0) return;
    this.rig.width = width;
    this.rig.height = height;
    this.shared.uViewportHeight.value = height;
    renderer.setSize(width, height, false);
    this.shared.uPixelRatio.value = renderer.getPixelRatio();
    if (this.homePending && this.allVisibleLoaded()) {
      this.homePending = false;
      this.goHome(0);
    } else if (!this.moved && !this.rig.flying && this.viewMode === "orbit") {
      this.goHome(0);
    }
    this.renderNow();
  }

  private allVisibleLoaded(): boolean {
    const content = this.content;
    const props = this.props;
    if (!content || !props) return false;
    return [...this.visibleFloors].every((index) => content.slots[index].base !== null && content.slots[index].installs[props.model] !== undefined);
  }

  private setCover(px: number) {
    if (px === this.cover.goal) return;
    this.cover.goal = px;
    const from = this.cover.shown;
    const duration = this.reducedMotion ? 0 : 420;
    let elapsed = 0;
    this.animations.add((dt) => {
      if (this.cover.goal !== px) return false;
      elapsed += dt * 1000;
      const t = duration <= 0 ? 1 : Math.min(1, elapsed / duration);
      this.cover.shown = from + (px - from) * easeInOut(t);
      this.rig.cover = this.cover.shown;
      this.needsRender = true;
      return t < 1;
    });
    if (!this.moved) {
      this.rig.cover = px;
      const pose = this.homePose(this.viewState.view);
      this.rig.cover = this.cover.shown;
      this.rig.flyTo(pose, this.reducedMotion ? 0 : 420);
    }
    this.invalidate();
  }

  // ----- Pintado -----

  /**
   * Prepara los sombreadores de las piezas nuevas antes de dibujarlas. Donde el
   * navegador los compila en paralelo (KHR_parallel_shader_compile, casi todos
   * los móviles y ordenadores con tarjeta gráfica) la página no se queda parada
   * mientras tanto; donde no, se compilan como siempre en la primera imagen.
   * Mientras se preparan no se dibuja (el lienzo sigue con lo de antes).
   */
  private warmUp() {
    const renderer = this.renderer;
    if (!renderer || !this.dom) return;
    if (this.warming) {
      this.warmAgain = true;
      return;
    }
    this.warming = true;
    this.warmAgain = false;
    this.rig.apply();
    this.updateDetail();
    const done = () => {
      this.warming = false;
      if (this.warmAgain && this.dom) {
        this.warmUp();
        return;
      }
      this.requestVisible();
      this.invalidate();
    };
    renderer.compileAsync(this.scene, this.rig.camera).then(done, done);
  }

  invalidate() {
    this.needsRender = true;
    if (!this.frame && this.dom) this.frame = requestAnimationFrame(this.tick);
  }

  private renderNow() {
    this.needsRender = true;
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.tick(performance.now());
  }

  private tick = (now: number) => {
    this.frame = 0;
    const dom = this.dom;
    const renderer = this.renderer;
    if (!dom || !renderer) return;
    const elapsedMs = this.lastTime ? now - this.lastTime : 16;
    const dt = Math.min(0.05, elapsedMs / 1000);
    this.lastTime = now;
    let active = false;
    for (const animation of [...this.animations]) {
      if (animation(dt)) active = true;
      else this.animations.delete(animation);
    }
    if (this.rig.step(dt)) active = true;
    if (this.stepWheelZoom(dt)) active = true;
    if (this.walkStep(dt)) active = true;
    if (this.stepLifts(dt)) active = true;
    this.keepAboveGround();
    this.updateSurroundings();
    if (this.fadeDoors(dt)) active = true;
    if (this.fadeSymbols(dt)) active = true;
    if (this.stepFurniture(dt)) active = true;
    if (this.stepFacade(dt)) active = true;
    if ((this.needsRender || active) && !this.warming) {
      this.needsRender = false;
      this.adaptResolution(now, active || this.drag !== null || this.twoFinger !== null || this.keys.size > 0);
      this.rig.apply();
      this.updateDetail();
      renderer.render(this.scene, this.rig.camera);
      this.drawMeasures();
      this.layoutLabels();
      this.updateHud();
    }
    if (active && !this.frame) this.frame = requestAnimationFrame(this.tick);
    if (!active) this.lastTime = 0;
  };

  /**
   * En móviles se empieza el movimiento con menos píxeles para que el dedo
   * no tenga que esperar a una primera imagen lenta. En ordenadores se baja
   * la resolución si una imagen tarda. Al terminar el gesto se recupera.
   */
  private adaptResolution(now: number, moving: boolean) {
    const renderer = this.renderer!;
    const interval = this.lastFrameAt ? now - this.lastFrameAt : 0;
    this.lastFrameAt = now;
    if (!moving) return;
    this.interactionUntil = now + 180;
    // Solo cuentan las imágenes seguidas de un mismo movimiento.
    if (interval < 400) {
      if (interval > SLOW_FRAME_MS) this.slowFrames++;
      else this.slowFrames = Math.max(0, this.slowFrames - 1);
    }
    const mobile = this.quality?.name === "movil" || this.quality?.name === "ligera";
    if (!this.lowRes && (mobile || this.slowFrames >= 2)) {
      this.lowRes = true;
      if (this.dom) this.dom.root.dataset.resolution = "baja";
    }
    if (!this.lowRes) return;
    // Conserva al menos un píxel por píxel CSS para las líneas finas.
    // Si hay varios fotogramas lentos, baja un escalón más hasta soltar.
    const scale = this.slowFrames >= 4 ? 0.6 : 0.75;
    // En el lienzo pequeño de portada conservamos el muestreo de las líneas
    // finas. El visor grande mantiene su presupuesto de píxeles habitual.
    const compact = mobile && this.props?.preview && this.rig.width * this.rig.height <= 160_000;
    const target = compact && this.slowFrames < 2
      ? Math.min(1.5, this.pixelRatio)
      : Math.max(1, this.pixelRatio * scale);
    if (target < renderer.getPixelRatio()) {
      renderer.setPixelRatio(target);
      this.shared.uPixelRatio.value = target;
    }
    if (this.settleTimer) window.clearTimeout(this.settleTimer);
    const restore = () => {
      this.settleTimer = 0;
      if (!this.lowRes || !this.dom) return;
      if (performance.now() < this.interactionUntil || this.drag || this.twoFinger || (mobile && this.frame)) {
        if (mobile) {
          // Puede haber un dedo quieto durante varios segundos. No hay que
          // repintar el edificio hasta que se vuelva a mover o se suelte.
          this.settleTimer = window.setTimeout(restore, 220);
        } else {
          this.invalidate();
        }
        return;
      }
      this.lowRes = false;
      this.slowFrames = 0;
      if (mobile) this.lastFrameAt = 0;
      if (renderer.getPixelRatio() !== this.pixelRatio) renderer.setPixelRatio(this.pixelRatio);
      this.shared.uPixelRatio.value = this.pixelRatio;
      if (this.dom) this.dom.root.dataset.resolution = "normal";
      this.invalidate();
    };
    this.settleTimer = window.setTimeout(restore, 220);
  }

  /**
   * Detalle según lo cerca que está la cámara: de lejos los tubos van con
   * menos caras y sin los conductores de dentro (que solo se ven cuando el tubo
   * se aclara, de cerca).
   */
  private updateDetail() {
    const content = this.content;
    if (!content) return;
    // En móviles, el detalle sigue la resolución del movimiento y se
    // recupera al volver a la imagen nítida. En escritorio se conserva.
    const ratio = this.quality?.name === "normal" ? this.pixelRatio : (this.renderer?.getPixelRatio() ?? this.pixelRatio);
    const heightPx = Math.max(1, this.rig.height) * ratio;
    const tan = Math.tan(THREE.MathUtils.degToRad(this.rig.fov) / 2);
    const inside = this.viewMode === "walk" || this.interior;
    const distance = this.rig.ortho || inside ? 0 : this.visibleBox().distanceToPoint(this.rig.position);
    // ¿Se ve algún tubo de radio `radius` con al menos `px` píxeles de ancho?
    const reaches = (radius: number, px: number) => {
      if (radius <= 0) return false;
      if (inside) return true;
      if (this.rig.ortho) return (this.rig.orthoHalf * 2) / heightPx <= ((2 * radius) / px) * DETAIL_MARGIN;
      return distance <= ((radius * heightPx) / (px * tan)) * DETAIL_MARGIN;
    };
    // Al acercar un bloque, la cámara roza su caja antes de llegar a los
    // tubos. Evita activar de golpe el detalle de todas las plantas durante
    // todo el movimiento: el gesto, la inercia al soltar, los botones y la
    // separación de plantas. Al recuperar resolución se evalúa la distancia real.
    const movingBlock = this.lowRes && this.quality?.name !== "normal" &&
      this.visibleFloors.size > 1 && !inside && !this.rig.ortho;
    const near = !movingBlock && reaches(content.maxConduitRadius, NEAR_CONDUIT_PX);
    // Dentro de una planta, suelo, techo y muros tapan las demás: basta con que
    // la de la cámara lleve el detalle completo. No vale si algo deja ver a
    // través (rayos X, solo instalación, corte o un circuito resaltado).
    const enclosed = near && inside && !this.rig.ortho && this.visibleFloors.size > 1 && this.viewState.display === "normal" &&
      this.viewState.cut === null && this.shared.uEmphasisActive.value < 0.5;
    const detailFloor = enclosed ? this.cameraFloor : -1;
    if (near !== this.nearConduits || detailFloor !== this.detailFloor) {
      this.nearConduits = near;
      if (detailFloor !== this.detailFloor) {
        this.detailFloor = detailFloor;
        this.refreshLayerFilter();
      }
      content.layers.conduits.setWanted(near);
      content.layers.conduitsFar.setWanted(!near || detailFloor >= 0);
    }
    const wires = !movingBlock && reaches(content.maxWireRadius, WIRE_REVEAL_PX);
    if (wires !== this.wiresShown) {
      this.wiresShown = wires;
      content.layers.wires.setWanted(wires);
    }
    const parts = !movingBlock && reaches(MECHANISM_PART_RADIUS_M, MECHANISM_PART_PX);
    if (parts !== this.mechanismParts) {
      this.mechanismParts = parts;
      content.batches.litCylinder.setWanted(parts);
      content.batches.socketFace.setWanted(parts);
      content.batches.unlitBox.setWanted(parts);
      content.batches.lampDome.setWanted(parts);
    }
    if (this.dom) this.setData(this.dom.root, "detalle", `${near ? "cerca" : "lejos"}${wires ? "+conductores" : ""}${parts ? "" : "+sin-piezas"}`);
  }

  private stepLifts(dt: number): boolean {
    const animation = this.liftAnimation;
    const content = this.content;
    if (!animation || !content) return false;
    animation.elapsed += dt * 1000;
    const t = Math.min(1, animation.elapsed / 650);
    const k = easeInOut(t);
    for (let i = 0; i < content.slots.length; i++) this.lifts[i] = animation.from[i] + (this.liftGoal[i] - animation.from[i]) * k;
    this.updateCutState();
    if (t < 1) return true;
    this.liftAnimation = null;
    if (this.homePending && !this.moved) {
      this.homePending = false;
      this.goHome(600);
    }
    return true;
  }

  private keepAboveGround() {
    if (this.rig.ortho || this.viewMode === "walk") return;
    if (this.rig.position.y < 0.04) {
      const target = this.rig.target();
      this.rig.position.y = 0.04;
      const direction = target.sub(this.rig.position);
      const length = direction.length();
      if (length > 1e-6) {
        this.rig.yaw = Math.atan2(-direction.x, -direction.z);
        this.rig.pitch = Math.asin(THREE.MathUtils.clamp(-direction.y / length, -1, 1));
        this.rig.distance = length;
      }
    }
  }

  private updateSurroundings() {
    const content = this.content;
    const dom = this.dom;
    if (!content || !dom) return;
    // Con la cámara dentro de una planta, los muros se pintan macizos.
    let inside = false;
    this.cameraFloor = this.viewMode === "walk" ? this.walkFloor : -1;
    if (!this.rig.ortho) {
      const position = this.rig.position;
      for (const index of this.visibleFloors) {
        const slot = content.slots[index];
        const base = slot.bounds.min.y + this.lifts[index];
        const ceiling = base + (slot.base?.ceilingM ?? slot.floor.clearHeightM);
        if (position.y < base || position.y > ceiling) continue;
        const cell = cellIndexAt(slot.floor.analysis.floor, this.planX(slot.floor, position.x), this.planY(slot.floor, position.z));
        if (cell >= 0 && slot.floor.analysis.floor.inside[cell] === 1) {
          inside = true;
          this.cameraFloor = index;
          break;
        }
      }
    }
    if (inside !== this.interior) {
      this.interior = inside;
      this.shared.uInterior.value = inside ? 1 : 0;
      this.applyLighting();
      this.settleBake(inside);
      this.refreshGlass();
      dom.root.dataset.interior = String(inside);
    }
    this.rig.walkNear = this.viewMode === "walk";
  }

  /** Al entrar o salir de la casa, la luz de cada sitio pasa a notarse más o menos, sin saltos. */
  private settleBake(inside: boolean) {
    const from = this.shared.uBake.value;
    const goal = inside ? BAKE_INSIDE : BAKE_OUTSIDE;
    let elapsed = 0;
    this.animations.add((dt) => {
      if (this.interior !== inside) return false;
      elapsed += dt * 1000;
      const t = this.reducedMotion ? 1 : Math.min(1, elapsed / BAKE_MS);
      this.shared.uBake.value = from + (goal - from) * t;
      this.needsRender = true;
      return t < 1;
    });
    this.invalidate();
  }

  private planX(floor: BuildingFloor, worldX: number): number {
    return worldX + this.content!.frame.originX - floor.offset.x;
  }

  private planY(floor: BuildingFloor, worldZ: number): number {
    return -worldZ + this.content!.frame.originY - floor.offset.y;
  }

  // ----- Rótulos y marcadores -----

  /** Desde dónde se mira ese punto (en las vistas sin perspectiva, desde muy lejos). */
  private eyeOn(point: THREE.Vector3): THREE.Vector3 {
    return this.rig.ortho ? point.clone().addScaledVector(this.rig.forward(), -1000) : this.rig.position;
  }

  /** Si lo tapan los paños de la fachada, de su planta o de otra que quede delante. */
  private behindFacade(point: THREE.Vector3): boolean {
    const content = this.content;
    if (!content?.shell.raised) return false;
    const eye = this.eyeOn(point);
    for (const index of this.visibleFloors) {
      const front = content.shell.facesOf(index);
      const base = content.slots[index].bounds.min.y + this.lifts[index];
      if (front && hiddenByWalls(front, base, this.cutWorldAt(index), false, eye.x, eye.y, eye.z, point.x, point.y, point.z)) return true;
    }
    return false;
  }

  /** Si un forjado o la fachada tapan lo que señala un rótulo: puesto encima parecería de otra planta. */
  private outOfSight(content: Content, { x, y, z, floorIndex }: LabelSpec): boolean {
    if (this.viewState.display === "install") return false;
    const height = y + this.lifts[floorIndex];
    const point = new THREE.Vector3(x, height, z);
    if (this.behindFacade(point)) return true;
    const eye = this.eyeOn(point);
    for (const index of this.visibleFloors) {
      // Dónde cruza ese forjado lo que se mira, también desde abajo.
      const { bounds } = content.slots[index];
      const share = (bounds.min.y + this.lifts[index] - height) / (eye.y - height);
      if (!(share > 0 && share < 1)) continue;
      const [atX, atZ] = [x + (eye.x - x) * share, z + (eye.z - z) * share];
      if (atX > bounds.min.x && atX < bounds.max.x && atZ > bounds.min.z && atZ < bounds.max.z) return true;
    }
    return false;
  }

  private layoutLabels() {
    const content = this.content;
    const props = this.props;
    if (!content || !props) return;
    const previewBlock = props.preview && !content.building.single;
    if (this.interior || this.viewMode === "walk" || (previewBlock && !props.separated)) {
      this.labels.hideAll();
      return;
    }
    const scratch = new THREE.Vector3();
    const point = new THREE.Vector3();
    const single = content.building.single;
    const oneFloor = this.visibleFloors.size === 1;
    const topView = this.viewState.view === "top";
    // Apiladas y vistas desde arriba (o cortadas), solo se ve por dentro la de más arriba.
    const onlyFloor = !this.cutsEveryFloor() && !oneFloor && (topView || this.viewState.cut !== null) ? this.cutFloorIndex() : -1;
    const chosen = (spec: LabelSpec) => spec.kind === "unit" && props.selectedUnit !== null && spec.id.endsWith(`:${props.selectedUnit}`);
    // Una unidad en varias plantas (las zonas comunes están en todas) lleva un solo rótulo: donde sea más grande, de lo que se ve.
    const largest = new Map<string, LabelSpec>();
    for (const spec of content.labels) {
      if (!spec.shared || oneFloor || !this.visibleFloors.has(spec.floorIndex) || (onlyFloor >= 0 && spec.floorIndex !== onlyFloor)) continue;
      const best = largest.get(spec.shared.unit)?.shared;
      if ((!best || spec.shared.areaM2 > best.areaM2) && !this.outOfSight(content, spec)) largest.set(spec.shared.unit, spec);
    }
    this.labels.layout(
      {
        width: this.rig.width,
        height: this.rig.height,
        project: (x, y, z, floorIndex) => {
          point.set(x, y + this.lifts[floorIndex], z);
          return this.rig.project(point, scratch);
        },
      },
      (spec) => {
        if (!this.visibleFloors.has(spec.floorIndex) || spec.floorIndex < this.groundFloor || (this.sealed && spec.kind !== "floor")) return false;
        if (spec.y + this.lifts[spec.floorIndex] > this.cutWorldAt(spec.floorIndex) + 0.1) return false;
        // Desde arriba, los rótulos de las plantas caerían uno encima de otro.
        if (spec.kind === "floor") return !single && !oneFloor && !topView;
        if (previewBlock) return false;
        if (onlyFloor >= 0 && spec.floorIndex !== onlyFloor) return false;
        if (spec.kind === "room") return single || oneFloor;
        if (spec.kind === "enclosure") return props.model === "telecom";
        if (chosen(spec) || oneFloor) return true;
        return spec.shared ? largest.get(spec.shared.unit) === spec : !this.outOfSight(content, spec);
      },
      (spec) => (chosen(spec) ? 200 : 0),
    );
    // Aro del mecanismo elegido.
    const selection = props.selection;
    if (selection?.kind === "point") {
      const found = this.findPoint(selection.id, selection.floorKey);
      if (found && this.visibleFloors.has(found.floorIndex)) {
        point.set(found.x, found.y + this.lifts[found.floorIndex], found.z);
        this.labels.setMarker(this.rig.project(point, scratch));
      } else this.labels.setMarker(null);
    } else this.labels.setMarker(null);
  }

  /**
   * Escribe en el visor solo si cambia: en cada imagen se recalculan la escala,
   * el cubo y los atributos que leen las pruebas, pero tocar el DOM cuesta
   * (sobre todo en móviles lentos) y casi siempre son iguales.
   */
  private changed(key: string, value: string): boolean {
    if (this.hud.get(key) === value) return false;
    this.hud.set(key, value);
    return true;
  }

  private setData(root: HTMLElement, key: string, value: string) {
    if (this.changed(`data:${key}`, value)) root.dataset[key] = value;
  }

  private updateHud() {
    const dom = this.dom;
    if (!dom) return;
    const rig = this.rig;
    const root = dom.root;
    this.setData(root, "distance", rig.distance.toFixed(3));
    this.setData(root, "fov", rig.fov.toFixed(1));
    this.setData(root, "camera", `${rig.position.x.toFixed(2)},${rig.position.y.toFixed(2)},${rig.position.z.toFixed(2)},${rig.yaw.toFixed(3)},${rig.pitch.toFixed(3)},${rig.ortho ? rig.orthoHalf.toFixed(2) : "p"}`);
    this.setData(root, "view", this.viewState.view);
    this.setData(root, "cut", this.viewState.cut === null ? "" : this.viewState.cut.toFixed(2));
    this.setData(root, "display", this.viewState.display);
    this.setData(root, "projection", rig.ortho ? "ortho" : "perspective");
    this.setData(root, "labels", String(this.labels.shownCount()));
    // Cubo de orientación: gira como el edificio visto desde la cámara.
    const cube = viewStore.cube();
    if (cube) {
      const transform = `rotateX(${(-rig.pitch).toFixed(4)}rad) rotateY(${(-rig.yaw).toFixed(4)}rad)`;
      // Si el cubo es otro (se ha vuelto a montar), se escribe aunque el giro sea el mismo.
      if (this.changed("cube", transform) || cube.style.transform === "") cube.style.transform = transform;
    }
    this.moveHere();
    const bar = dom.scaleBar;
    const text = dom.scaleText;
    if (bar && text) {
      const walking = this.viewMode === "walk";
      if (this.changed("bar-display", walking ? "none" : "")) bar.style.display = walking ? "none" : "";
      let label: string;
      if (walking) {
        label = `Zoom ×${formatNumber(Math.tan(THREE.MathUtils.degToRad(WALK_FOV) / 2) / Math.tan(THREE.MathUtils.degToRad(rig.fov) / 2), 1)}`;
      } else {
        const scale = this.scaleBar();
        const width = `${scale.widthPx}px`;
        if (this.changed("bar-width", width)) bar.style.width = width;
        label = scale.text;
      }
      if (text.textContent !== label) text.textContent = label;
    }
    const where = dom.place;
    if (where) {
      let name = "";
      if (this.viewMode === "walk" && this.content) {
        const room = this.roomHere();
        // En el paso de una puerta sigue marcada la estancia de la que se sale.
        if (room) this.setViewState({ walkRoom: room.id });
        name = room ? `${room.name} · ${formatNumber(room.areaM2, 1)} m²` : "";
        this.setData(root, "room", room ? room.name : "");
      }
      if (where.textContent !== name) where.textContent = name;
      if (this.changed("place-display", name ? "" : "none")) where.style.display = name ? "" : "none";
    }
  }

  /** Estancia en la que se está al recorrer por dentro. */
  private roomHere() {
    const slot = this.content?.slots[this.walkFloor];
    if (!slot) return undefined;
    const id = roomIdAt(slot.floor.analysis.floor, this.planX(slot.floor, this.rig.position.x), this.planY(slot.floor, this.rig.position.z));
    return id > 0 ? slot.floor.analysis.rooms.find((item) => item.id === id) : undefined;
  }

  // ----- Datos para apuntar -----

  private findPoint(id: number, floorKey?: string): (FloorInstall["points"][number] & { floorIndex: number }) | null {
    const content = this.content;
    if (!content) return null;
    for (const slot of content.slots) {
      if (floorKey && slot.floor.key !== floorKey) continue;
      if (!floorKey && slot !== content.slots[0] && !content.building.single) continue;
      for (const install of Object.values(slot.installs)) {
        const found = install?.points.find((point) => point.id === id);
        if (found) return found;
      }
    }
    return null;
  }

  private channelHidden(channel: number): boolean {
    if (channel < 0) return false;
    const table = this.shared.uChannelTable.value.image.data as Float32Array;
    const column = channel % CHANNEL_TABLE_WIDTH;
    const block = Math.floor(channel / CHANNEL_TABLE_WIDTH);
    return table[((block * 2 + 1) * CHANNEL_TABLE_WIDTH + column) * 4] > 0.5;
  }

  /** Tubo o mecanismo bajo el cursor (los tubos son finos: se busca con margen). */
  private pickAt(x: number, y: number, tolerancePx: number): Pick | null {
    const content = this.content;
    const props = this.props;
    if (!content || !props || this.sealed) return null;
    const ray = this.rig.ray(x, y);
    let best: (Pick & { gap: number }) | null = null;
    const consider = (candidate: Pick & { gap: number }) => {
      const better = !best || candidate.gap < best.gap - 0.5 || (Math.abs(candidate.gap - best.gap) <= 0.5 && candidate.depth < best.depth);
      if (better && !this.behindFacade(candidate.at)) best = candidate;
    };
    const scratch = new THREE.Vector3();
    const position = new THREE.Vector3();
    for (const index of this.visibleFloors) {
      const install = content.slots[index].installs[props.model];
      if (!install) continue;
      const lift = this.lifts[index];
      const cutY = this.cutWorldAt(index);
      for (const point of install.points) {
        if (this.channelHidden(point.channel) || this.symbolHidden(point.symbol)) continue;
        position.set(point.x, point.y + lift, point.z);
        if (position.y > cutY) continue;
        const screen = this.rig.project(position, scratch);
        if (!screen) continue;
        const gap = Math.hypot(screen.x - x, screen.y - y);
        const depth = position.distanceTo(ray.origin);
        const sizePx = (point.kind === "panel" ? 0.2 : 0.05) / this.rig.metersPerPixel(depth);
        if (gap <= Math.max(tolerancePx + 3, sizePx)) {
          consider({ kind: "point", channel: point.channel, circuitId: point.circuitId, pointId: point.id, floorIndex: index, at: position.clone(), depth, gap: Math.max(0, gap - sizePx) - 1 });
        }
      }
      const segments = install.segments;
      const a = new THREE.Vector3();
      const b = new THREE.Vector3();
      const along = new THREE.Vector3();
      const between = new THREE.Vector3();
      const closest = new THREE.Vector3();
      for (let i = 0; i < segments.length; i += SEGMENT_STRIDE) {
        const channel = segments[i + 6];
        if (this.channelHidden(channel)) continue;
        const floorB = segments[i + 9];
        a.set(segments[i], segments[i + 1] + lift, segments[i + 2]);
        b.set(segments[i + 3], segments[i + 4] + this.lifts[floorB] , segments[i + 5]);
        along.subVectors(b, a);
        between.subVectors(a, ray.origin);
        const aa = along.dot(along);
        const ab = along.dot(ray.direction);
        const ac = along.dot(between);
        const e = ray.direction.dot(between);
        const denominator = aa - ab * ab;
        const s = denominator < 1e-12 ? 0 : THREE.MathUtils.clamp((ab * e - ac) / denominator, 0, 1);
        closest.copy(a).addScaledVector(along, s);
        if (closest.y > cutY) continue;
        const screen = this.rig.project(closest, scratch);
        if (!screen) continue;
        const gap = Math.hypot(screen.x - x, screen.y - y);
        const depth = closest.distanceTo(ray.origin);
        const radius = content.channels[channel]?.radiusM ?? 0.01;
        const radiusPx = Math.max(CONDUIT_MIN_RADIUS_PX, radius / this.rig.metersPerPixel(depth));
        if (gap <= radiusPx + tolerancePx) {
          const key = content.channels[channel]?.key ?? "";
          const pointId = segments[i + 7];
          consider({ kind: "circuit", channel, circuitId: key.startsWith("c:") ? key.slice(2) : null, pointId: pointId >= 0 ? pointId : null, floorIndex: index, at: closest.clone(), depth, gap: Math.max(0, gap - radiusPx) });
        }
      }
    }
    return best;
  }

  /** Lo primero que encuentra un rayo: muro, suelo o, si se pide, techo. */
  private solidHit(ray: THREE.Ray, withCeiling = false): SolidHit | null {
    const content = this.content;
    if (!content || this.viewState.display === "install") return null;
    const xray = this.viewState.display === "xray";
    // Con la fachada puesta, los muros de fuera también son macizos vistos desde la calle.
    const closed = content.shell.shown;
    let hit: SolidHit | null = null;
    const point = new THREE.Vector3();
    for (const index of this.visibleFloors) {
      const slot = content.slots[index];
      const map = slot.floor.analysis.floor;
      const base = slot.bounds.min.y + this.lifts[index];
      const cutY = this.cutWorldAt(index);
      // Suelo de la planta y, mirando hacia arriba desde dentro, su techo.
      const level = (height: number, onFloor: boolean) => {
        const t = (height - ray.origin.y) / ray.direction.y;
        if (t <= 0 || (hit && t >= hit.depth)) return;
        point.copy(ray.origin).addScaledVector(ray.direction, t);
        const cell = cellIndexAt(map, this.planX(slot.floor, point.x), this.planY(slot.floor, point.z));
        if (cell >= 0 && map.inside[cell] === 1 && point.y <= cutY) hit = { at: point.clone(), depth: t, floorIndex: index, onFloor, normal: null };
      };
      // Muros: solo las caras macizas (desde fuera, la cara que da a su estancia).
      const walls = (faces: Float32Array, tall: number | null) => {
        for (let i = 0; i < faces.length; i += 9) {
          const kind = faces[i + 6];
          const nx = faces[i + 7];
          const nz = faces[i + 8];
          if (!this.interior && !closed && kind > 1.5) continue;
          if (!this.interior && kind < 0.5 && ray.direction.x * nx + ray.direction.z * nz > 0) continue;
          const ax = faces[i];
          const az = faces[i + 1];
          const sx = faces[i + 2] - ax;
          const sz = faces[i + 3] - az;
          const denominator = ray.direction.x * sz - ray.direction.z * sx;
          if (Math.abs(denominator) < 1e-12) continue;
          const t = ((ax - ray.origin.x) * sz - (az - ray.origin.z) * sx) / denominator;
          const u = ((ax - ray.origin.x) * ray.direction.z - (az - ray.origin.z) * ray.direction.x) / denominator;
          if (t <= 0 || u < 0 || u > 1 || (hit && t >= hit.depth)) continue;
          const h = ray.origin.y + ray.direction.y * t;
          if (h < base + faces[i + 4] || h > base + (tall ?? faces[i + 5]) || h > cutY) continue;
          hit = { at: ray.origin.clone().addScaledVector(ray.direction, t), depth: t, floorIndex: index, onFloor: false, normal: { x: nx, z: nz } };
        }
      };
      const sloped = Math.abs(ray.direction.y) > 1e-6;
      // Los paños de la fachada tapan con sus ventanas y todo. Con el edificio cerrado no hay más que ellos y las cubiertas.
      const front = content.shell.facesOf(index);
      const storeys = slot.floor.repeat * slot.floor.heightM;
      if (front) walls(front, this.sealed ? storeys : null);
      if (this.sealed) {
        if (sloped) level(base + storeys, false);
        continue;
      }
      if (sloped) {
        level(base, true);
        if (withCeiling && ray.direction.y > 0) level(base + this.clearOf(slot), false);
      }
      if (slot.base?.faces && !xray) walls(slot.base.faces, null);
    }
    return hit;
  }

  /** Lo que hay bajo el cursor: tubo, mecanismo, muro o suelo. */
  private surfaceAt(x: number, y: number): SurfaceHit | null {
    if (!this.content) return null;
    const pick = this.pickAt(x, y, HOVER_TOLERANCE_PX);
    const hit = this.solidHit(this.rig.ray(x, y));
    if (pick && (!hit || pick.depth <= hit.depth + 0.05)) return { at: pick.at, depth: pick.depth, floorIndex: pick.floorIndex, onFloor: false, normal: null, pick };
    return hit ? { ...hit, pick: null } : null;
  }

  /** Vivienda, local o zona común de lo tocado: la de ese suelo o, en la fachada, la que hay detrás. */
  private unitAt(hit: SurfaceHit): string | null {
    const content = this.content;
    if (!content || (!hit.onFloor && !(this.sealed && hit.normal))) return null;
    const { floor } = content.slots[hit.floorIndex];
    for (const depth of hit.onFloor || !hit.normal ? [0] : BEHIND_FACADE_M) {
      const [x, z] = [hit.at.x - (hit.normal?.x ?? 0) * depth, hit.at.z - (hit.normal?.z ?? 0) * depth];
      const cell = cellIndexAt(floor.analysis.floor, this.planX(floor, x), this.planY(floor, z));
      const unit = cell >= 0 ? floor.roomUnits[floor.analysis.floor.roomIds[cell]] : undefined;
      if (unit) return unit;
    }
    return null;
  }

  private describe(pick: Pick): [string, string] {
    const content = this.content!;
    const slot = content.slots[pick.floorIndex];
    if (pick.kind === "point" && pick.pointId !== null) {
      const point = slot.floor.analysis.points.find((item) => item.id === pick.pointId);
      if (point) return [POINT_KIND_NAMES[point.kind], [point.roomName, point.circuitId].filter(Boolean).join(" · ")];
    }
    const key = content.channels[pick.channel]?.key ?? "";
    if (pick.circuitId) {
      const circuit = content.building.circuits.find((item) => item.id === pick.circuitId) ?? slot.floor.analysis.circuits.find((item) => item.id === pick.circuitId);
      if (circuit) return [`${circuit.id} · ${circuit.name}`, `Tubo de ${circuit.conduitMm} mm · ${circuit.conductors} × ${formatNumber(circuit.sectionMm2, circuit.sectionMm2 % 1 === 0 ? 0 : 1)} mm²`];
    }
    if (CHANNEL_NAMES[key]) return CHANNEL_NAMES[key];
    if (key.startsWith("tel:")) {
      const cable = key.slice(4) as keyof typeof TELECOM_CABLE_NAMES;
      return [TELECOM_CABLE_NAMES[cable] ?? "Red interior", "Red interior de la unidad"];
    }
    return ["", ""];
  }

  private setHover(pick: Pick | null, x = 0, y = 0) {
    const dom = this.dom;
    if (!dom) return;
    const before = this.hover;
    const same = before?.kind === pick?.kind && before?.channel === pick?.channel && before?.pointId === pick?.pointId;
    this.hover = pick;
    if (this.renderer) this.renderer.domElement.style.cursor = this.measuring ? "crosshair" : pick ? "pointer" : "";
    dom.root.dataset.hover = pick ? (pick.kind === "circuit" ? (pick.circuitId ?? this.content?.channels[pick.channel]?.key ?? "") : `punto-${pick.pointId}`) : "";
    this.showTip(pick ? this.describe(pick) : null, x, y);
    if (!same) this.refreshChannels();
  }

  /** Ficha breve junto al cursor (`null`: quitarla). */
  private showTip(lines: [string, string] | null, x: number, y: number) {
    const tip = this.dom?.tip;
    if (!tip) return;
    if (!lines) {
      tip.style.display = "none";
      return;
    }
    [tip.firstElementChild, tip.lastElementChild].forEach((line, i) => {
      if (line && line.textContent !== lines[i]) line.textContent = lines[i];
    });
    tip.style.display = "";
    const px = Math.min(this.rig.width - tip.offsetWidth - 8, Math.max(8, x + 14));
    const py = Math.min(this.rig.height - tip.offsetHeight - 8, Math.max(8, y + 16));
    tip.style.transform = `translate(${Math.round(px)}px, ${Math.round(py)}px)`;
  }

  // ----- Medir -----

  /** Si los toques ponen cotas (en la portada, nunca). */
  private get measuring(): boolean {
    return this.viewState.measuring && !this.props?.preview;
  }

  setMeasuring(measuring: boolean) {
    if (measuring === this.viewState.measuring) return;
    this.setHover(null);
    if (measuring) this.openFacade();
    this.setViewState({ measuring });
    if (this.renderer) this.renderer.domElement.style.cursor = this.measuring ? "crosshair" : "";
    if (measuring && this.props?.selection) this.events?.onSelect(null);
    this.forgetMeasures();
  }

  /** Quita el punto que se acaba de poner o, si no hay, la última cota. */
  undoMeasure() {
    if (this.pendingMeasure) this.pendingMeasure = null;
    else this.measures.pop();
    this.tellMeasure();
  }

  private forgetMeasures() {
    this.measures = [];
    this.pendingMeasure = null;
    this.tellMeasure();
  }

  /** Cuenta en la ficha (y en los atributos que leen las pruebas) cómo van las cotas. */
  private tellMeasure() {
    this.previewMeasure = null;
    const pending = this.pendingMeasure;
    const last = this.measures[this.measures.length - 1];
    this.setViewState({
      measure:
        !pending && !last
          ? NO_MEASURE
          : {
              pending: pending && { name: pending.name, heightM: this.heightOf(pending) },
              last: last ? { from: last.a.name, to: last.b.name, ...measureOf(last) } : null,
              count: this.measures.length,
            },
    });
    const root = this.dom?.root;
    if (root) {
      this.setData(root, "measuring", !this.measuring ? "" : pending ? "second" : "first");
      this.setData(root, "measures", this.measures.map((measure) => Object.values(measureOf(measure)).map((value) => value.toFixed(4)).join("/")).join(" "));
    }
    this.invalidate();
  }

  /** Altura de un punto sobre el suelo de su planta. */
  private heightOf(point: MeasurePoint): number {
    return Math.max(0, point.y - (this.content?.slots[point.floorIndex]?.bounds.min.y ?? 0));
  }

  /** A qué se pega un toque para medir. */
  private snapAtCursor(x: number, y: number, touch: boolean): MeasurePoint | null {
    const content = this.content;
    const props = this.props;
    if (!content || !props) return null;
    const { display, view } = this.viewState;
    const ray = this.rig.ray(x, y);
    const solid = this.solidHit(ray, this.interior);
    let hit: SurfacePoint | null = null;
    if (solid) {
      const [kind, name] = solid.normal ? (["wall", "Pared"] as const) : solid.onFloor ? (["floor", "Suelo"] as const) : (["ceiling", "Techo"] as const);
      hit = { x: solid.at.x, y: solid.at.y - this.lifts[solid.floorIndex], z: solid.at.z, kind, name, floorIndex: solid.floorIndex, normal: solid.normal };
    } else if (display === "install") {
      // Sin paredes ni suelo se mide entre mecanismos y tubos.
      const tube = this.pickAt(x, y, touch ? TOUCH_TOLERANCE_PX : HOVER_TOLERANCE_PX);
      if (tube?.kind === "circuit") hit = { x: tube.at.x, y: tube.at.y - this.lifts[tube.floorIndex], z: tube.at.z, kind: "tube", name: tube.circuitId ? `Tubo de ${tube.circuitId}` : "Tubo", floorIndex: tube.floorIndex, normal: null };
    }
    const floors = [];
    const mechanisms: NamedPoint[] = [];
    const eye = new THREE.Vector3();
    for (const index of this.visibleFloors) {
      const slot = content.slots[index];
      const base = slot.bounds.min.y;
      const lift = this.lifts[index];
      const cutY = this.cutWorldAt(index);
      if (slot.base && display !== "install") {
        slot.corners ??= cornersOf(slot.base.faces);
        floors.push({ floorIndex: index, base, lift, cut: cutY - base - lift, ceiling: this.clearOf(slot), faces: slot.base.faces, corners: slot.corners });
      }
      for (const point of slot.installs[props.model]?.points ?? []) {
        if (this.channelHidden(point.channel) || this.symbolHidden(point.symbol) || point.y + lift > cutY) continue;
        // El sitio de la pared en el que va, no el de su tapa.
        const at = { x: point.x - point.fx * POINT_OUT_M, y: point.y, z: point.z - point.fz * POINT_OUT_M };
        const depth = eye.set(at.x, at.y + lift, at.z).distanceTo(ray.origin);
        const radiusPx = Math.max(7, (point.kind === "panel" ? 0.2 : 0.05) / this.rig.metersPerPixel(depth));
        mechanisms.push({ ...at, name: POINT_KIND_NAMES[point.kind as keyof typeof POINT_KIND_NAMES] ?? "Mecanismo", floorIndex: index, radiusPx });
      }
    }
    const found = snapAt(
      {
        origin: ray.origin,
        direction: ray.direction,
        project: (point, floorIndex) => this.projectOn(point, floorIndex),
        visible: (point, floorIndex) => display !== "normal" || !this.hidden(point, floorIndex),
      },
      { x, y },
      touch ? TOUCH_REACH : MOUSE_REACH,
      hit,
      floors,
      mechanisms,
      this.pendingMeasure,
    );
    if (!found || !this.rig.ortho || !isFlatView(view)) return found;
    if (view !== "top") return flatten(found, this.pendingMeasure, { depth: this.rig.forward() });
    // En planta, un canto de muro es la pared.
    const name = found.name.replace(/^(Encuentro con el (suelo|techo)|Canto)/, "Pared");
    return { ...flatten(found, this.pendingMeasure, { plan: content.slots[found.floorIndex].bounds.min.y }), name };
  }

  /** Punto de una planta en píxeles de la vista. */
  private projectOn(point: Vec3, floorIndex: number): { x: number; y: number } | null {
    return this.rig.project(new THREE.Vector3(point.x, point.y + this.lifts[floorIndex], point.z));
  }

  /** Tramo entre dos puntos en píxeles, sin lo que queda detrás de la cámara. */
  private projectSegment(a: Vec3, b: Vec3, floorA: number, floorB: number): [{ x: number; y: number }, { x: number; y: number }] | null {
    const camera = this.rig.camera;
    const [p, q] = ([[a, floorA], [b, floorB]] as const).map(([point, floorIndex]) => new THREE.Vector3(point.x, point.y + this.lifts[floorIndex], point.z).applyMatrix4(camera.matrixWorldInverse));
    const near = -camera.near - 0.001;
    if (p.z > near && q.z > near) return null;
    if (p.z > near) p.lerp(q, (p.z - near) / (p.z - q.z));
    else if (q.z > near) q.lerp(p, (q.z - near) / (q.z - p.z));
    const pixel = (point: THREE.Vector3) => {
      point.applyMatrix4(camera.projectionMatrix);
      return { x: ((point.x + 1) / 2) * this.rig.width, y: ((1 - point.y) / 2) * this.rig.height };
    };
    return [pixel(p), pixel(q)];
  }

  /** `true` si una pared, el suelo o el techo tapan ese punto. */
  private hidden(point: Vec3, floorIndex: number): boolean {
    const screen = this.projectOn(point, floorIndex);
    if (!screen) return true;
    const ray = this.rig.ray(screen.x, screen.y);
    const depth = new THREE.Vector3(point.x, point.y + this.lifts[floorIndex], point.z).sub(ray.origin).dot(ray.direction);
    const hit = this.solidHit(ray, this.interior);
    return hit !== null && hit.depth < depth - HIDDEN_BY_M;
  }

  /** Con el ratón se ve dónde caería el punto antes de ponerlo. */
  private previewAt(x: number, y: number) {
    // Recién puesto un punto, la ficha del cursor no lo tapa hasta que el ratón se aparta.
    if (this.justMeasured && Math.hypot(x - this.justMeasured.x, y - this.justMeasured.y) < REST_PX) return;
    this.justMeasured = null;
    const point = this.snapAtCursor(x, y, false);
    this.previewMeasure = point;
    const pending = this.pendingMeasure;
    let lines: [string, string] | null = null;
    if (point && pending) lines = [metersText(measureOf({ a: pending, b: point }).straight), point.name];
    else if (point) {
      const height = this.heightOf(point);
      lines = [point.name, height >= MIN_MEASURE_M ? `A ${metersText(height)} del suelo` : ""];
    }
    this.showTip(lines, x, y);
    this.invalidate();
  }

  private measureTap(x: number, y: number, touch: boolean) {
    const point = this.snapAtCursor(x, y, touch);
    if (!point) return;
    if (!this.pendingMeasure) this.pendingMeasure = point;
    else {
      const measure = { a: this.pendingMeasure, b: point };
      if (measureOf(measure).straight < MIN_MEASURE_M) return;
      this.measures.push(measure);
      if (this.measures.length > MAX_MEASURES) this.measures.shift();
      this.pendingMeasure = null;
    }
    this.justMeasured = touch ? null : { x, y };
    this.showTip(null, 0, 0);
    this.tellMeasure();
  }

  /** Pinta las cotas encima del modelo (y aparta de ellas los rótulos). */
  private drawMeasures(): MeasureDrawing {
    const shown = (point: MeasurePoint | null) => (point && this.visibleFloors.has(point.floorIndex) ? point : null);
    const drawing = layoutMeasures(
      {
        width: this.rig.width,
        height: this.rig.height,
        point: (point, floorIndex) => this.projectOn(point, floorIndex),
        segment: (a, b, floorA, floorB) => this.projectSegment(a, b, floorA, floorB),
      },
      this.measuring ? { measures: this.measures.filter(({ a, b }) => shown(a) && shown(b)), pending: shown(this.pendingMeasure), preview: shown(this.previewMeasure) } : { measures: [], pending: null, preview: null },
    );
    this.measureLayer.draw(drawing);
    this.labels.reserved = [
      ...drawing.labels.map(({ x, y, width, height }) => ({ left: x - width / 2, top: y - height / 2, right: x + width / 2, bottom: y + height / 2 })),
      ...drawing.marks.filter((mark) => !mark.ghost).map(({ x, y }) => ({ left: x - MARK_PX.set, top: y - MARK_PX.set, right: x + MARK_PX.set, bottom: y + MARK_PX.set })),
    ];
    return drawing;
  }

  private toSelection(pick: Pick): ModelSelection | null {
    const content = this.content!;
    const slot = content.slots[pick.floorIndex];
    const floorKey = content.building.single ? undefined : slot.floor.key;
    if (pick.kind === "point" && pick.pointId !== null) return { kind: "point", id: pick.pointId, floorKey };
    if (!pick.circuitId) return null;
    return { kind: "circuit", id: pick.circuitId, at: { x: this.planX(slot.floor, pick.at.x), y: this.planY(slot.floor, pick.at.z), h: pick.at.y - slot.bounds.min.y - this.lifts[pick.floorIndex] }, floorKey };
  }

  // ----- Hojas de puerta que tapan lo que se mira -----

  private doorsChanged = true;

  /** Dice si la línea del ojo a lo que se mira cruza una pieza vertical (en el mundo). */
  private sightCrosses(eye: THREE.Vector3, focus: THREE.Vector3, ax: number, az: number, bx: number, bz: number, fromY: number, toY: number): boolean {
    const rx = focus.x - eye.x;
    const rz = focus.z - eye.z;
    const sx = bx - ax;
    const sz = bz - az;
    const denominator = rx * sz - rz * sx;
    if (Math.abs(denominator) < 1e-12) return false;
    const t = ((ax - eye.x) * sz - (az - eye.z) * sx) / denominator;
    const u = ((ax - eye.x) * rz - (az - eye.z) * rx) / denominator;
    if (t < 0 || t > 1 || u < 0 || u > 1) return false;
    const height = eye.y + (focus.y - eye.y) * t;
    return height >= fromY && height <= toY;
  }

  private fadeDoors(dt: number): boolean {
    const content = this.content;
    if (!content) return false;
    const target = this.rig.target();
    const near = this.viewMode !== "walk" && !this.rig.ortho && this.rig.distance <= DOOR_GHOST_RANGE_M;
    let changing = false;
    for (const door of content.doors) {
      const base = content.slots[door.floorIndex].bounds.min.y + this.lifts[door.floorIndex];
      const wanted = near && this.visibleFloors.has(door.floorIndex) && this.sightCrosses(this.rig.position, target, door.ax, door.az, door.bx, door.bz, base, base + door.toM) ? DOOR_GHOST_OPACITY : 1;
      if (door.opacity === wanted && !this.doorsChanged) continue;
      const next = door.opacity + (wanted - door.opacity) * (this.reducedMotion ? 1 : Math.min(1, dt * 9));
      door.opacity = Math.abs(next - wanted) < 0.01 ? wanted : next;
      for (const piece of door.pieces) content.batches.joinery.setOpacity(piece, door.opacity);
      if (door.opacity !== wanted) changing = true;
    }
    // La pasada translúcida de las puertas solo se pinta si hay alguna aclarada.
    const anyGhost = this.viewState.display === "xray" || content.doors.some((door) => door.opacity <= 0.98);
    const structure = this.viewState.display !== "install";
    const joinery = content.batches.joinery;
    joinery.meshes[0].visible = structure && joinery.count > 0 && this.viewState.display !== "xray";
    joinery.meshes[1].visible = structure && joinery.count > 0 && anyGhost;
    this.doorsChanged = false;
    return changing;
  }

  /** Los símbolos que tapa una pared se apagan enteros. */
  private fadeSymbols(dt: number): boolean {
    const content = this.content;
    if (!content) return false;
    const rig = this.rig;
    const walls = this.viewState.display === "normal";
    const key = [rig.position.x, rig.position.y, rig.position.z, rig.yaw, rig.pitch, rig.ortho, this.interior, walls, content.shell.raised, this.viewState.cut, ...this.visibleFloors, ...content.slots.map((slot, index) => `${this.lifts[index]}${slot.base ? "b" : ""}`)].join();
    const moved = key !== this.sightKey;
    this.sightKey = key;
    // Con una sola planta a la vista no hay forjado que tape: el símbolo puede adelantarse más y no lo muerde ningún canto.
    this.materials.dots.paint.uniforms.uLift.value = this.visibleFloors.size > 1 ? SYMBOL_LIFT_M.building : SYMBOL_LIFT_M.floor;
    return content.symbols.update(
      {
        eye: rig.position,
        forward: rig.forward(),
        ortho: rig.ortho,
        interior: this.interior,
        floors: content.slots.map((slot, index) => {
          // Con la fachada puesta, una planta con otra encima no se ve por ningún lado.
          const front = content.shell.facesOf(index);
          return { faces: walls && slot.base && this.visibleFloors.has(index) ? slot.base.faces : null, base: slot.bounds.min.y + this.lifts[index], lift: this.lifts[index], cutY: this.cutWorldAt(index), front, closed: front !== null && this.coveredByNext(index) };
        }),
      },
      moved,
      dt,
      this.reducedMotion,
    );
  }

  // ----- Recorrido interior -----

  private canStand(x: number, z: number, floorIndex = this.walkFloor): boolean {
    const content = this.content;
    if (!content) return false;
    const slot = content.slots[floorIndex];
    const walkable = slot.base?.walkable;
    if (!walkable) return false;
    for (let i = 0; i < 9; i++) {
      const angle = (i / 8) * Math.PI * 2;
      const reach = i === 8 ? 0 : BODY_RADIUS_M;
      const cell = cellIndexAt(slot.floor.analysis.floor, this.planX(slot.floor, x + Math.cos(angle) * reach), this.planY(slot.floor, z + Math.sin(angle) * reach));
      if (cell < 0 || walkable[cell] !== 1) return false;
    }
    return true;
  }

  private eyeHeight(floorIndex: number): number {
    const slot = this.content!.slots[floorIndex];
    return slot.bounds.min.y + this.lifts[floorIndex] + Math.min(EYE_HEIGHT_M, this.clearOf(slot) - 0.35);
  }

  /** Desde dónde se ve mejor una estancia (ver `mirador.ts`). */
  private viewpointOf(floorIndex: number, roomId: number): Viewpoint | null {
    const content = this.content;
    const slot = content?.slots[floorIndex];
    const room = slot?.floor.analysis.rooms.find((item) => item.id === roomId);
    if (!content || !slot?.base || !room) return null;
    const { floor, base } = slot;
    const toX = floor.offset.x - content.frame.originX;
    const toZ = content.frame.originY - floor.offset.y;
    const sights: Array<{ x: number; z: number; weight: number }> = [];
    for (let i = 0; i < base.windows.length; i += 3) if (base.windows[i + 2] === roomId) sights.push({ x: base.windows[i], z: base.windows[i + 1], weight: SIGHT_WEIGHT.window });
    for (const point of slot.installs[this.props?.model ?? "electric"]?.points ?? []) {
      if (this.roomOf(point) === roomId) sights.push({ x: point.x, z: point.z, weight: point.kind === "panel" ? SIGHT_WEIGHT.panel : SIGHT_WEIGHT.point });
    }
    return bestViewpoint({
      minX: room.min.x + toX,
      maxX: room.max.x + toX,
      minZ: toZ - room.max.y,
      maxZ: toZ - room.min.y,
      areaM2: room.areaM2,
      inRoom: (x, z) => roomIdAt(floor.analysis.floor, this.planX(floor, x), this.planY(floor, z)) === roomId,
      canStand: (x, z) => this.canStand(x, z, floorIndex),
      furniture: (x, z, margin, tall) => content.furniture.covers(floorIndex, x, z, margin, !tall),
      leaves: content.doors.filter((door) => door.floorIndex === floorIndex).map(({ ax, az, bx, bz }) => [ax, az, bx, bz] as const),
      sights,
      halfAngle: Math.min(WALK_VIEW_HALF_MAX, Math.atan(Math.tan(THREE.MathUtils.degToRad(WALK_FOV) / 2) * (this.rig.width / Math.max(1, this.rig.height)))),
    });
  }

  /** De pie en ese sitio, mirando hacia ese lado. */
  private standingPose(floorIndex: number, { x, z, angle }: Viewpoint): Pose {
    const yaw = Math.atan2(-Math.cos(angle), -Math.sin(angle));
    const flat = Math.cos(WALK_PITCH) * WALK_PIVOT_M;
    const target = new THREE.Vector3(x + Math.cos(angle) * flat, this.eyeHeight(floorIndex) - Math.sin(WALK_PITCH) * WALK_PIVOT_M, z + Math.sin(angle) * flat);
    return { target, yaw, pitch: WALK_PITCH, distance: WALK_PIVOT_M, fov: WALK_FOV, ortho: false, orthoHalf: 1 };
  }

  /** Por dónde se empieza a recorrer: la estancia a la que se había acercado la vista o, si se veía todo, el salón más grande. */
  private walkStart(): { floorIndex: number; pose: Pose } | null {
    const content = this.content;
    if (!content) return null;
    const walking = this.viewMode === "walk";
    // La única planta que se ve o la que se está mirando.
    const floorIndex = walking ? this.walkFloor : this.lookedFloorIndex();
    const { floor } = content.slots[floorIndex];
    const at = walking ? this.rig.position : this.rig.target();
    const home = this.homePose("perspective");
    const close = walking || (this.moved && this.rig.visibleHalf() < home.distance * Math.tan(THREE.MathUtils.degToRad(home.fov) / 2) * KEEP_FOCUS_SHARE);
    const looked = close ? roomIdAt(floor.analysis.floor, this.planX(floor, at.x), this.planY(floor, at.z)) : 0;
    // Después, un salón: en un edificio, lo más grande suele ser el pasillo común.
    const rank = (room: (typeof floor.analysis.rooms)[number]) => (room.id === looked ? 0 : room.type === "living" ? 1 : 2);
    const rooms = [...floor.analysis.rooms].sort((first, second) => rank(first) - rank(second) || second.areaM2 - first.areaM2);
    for (const room of rooms) {
      const view = this.viewpointOf(floorIndex, room.id);
      if (view) return { floorIndex, pose: this.standingPose(floorIndex, view) };
    }
    return null;
  }

  /** Recorriendo por dentro: lleva a una estancia de una de las plantas que se ven. */
  goToRoom(floorKey: string, roomId: number): boolean {
    const content = this.content;
    const floorIndex = content?.slots.findIndex((slot) => slot.floor.key === floorKey) ?? -1;
    if (!content || this.viewMode !== "walk" || !this.visibleFloors.has(floorIndex)) return false;
    const view = this.viewpointOf(floorIndex, roomId);
    if (!view) return false;
    this.keys.clear();
    this.walkGoal = null;
    this.standOn(floorIndex);
    this.rig.flyTo(this.standingPose(floorIndex, view), this.reducedMotion ? 0 : 900);
    this.invalidate();
    return true;
  }

  private standOn(floorIndex: number) {
    this.walkFloor = floorIndex;
    this.setViewState({ walkFloor: this.content?.slots[floorIndex]?.floor.key ?? null });
  }

  /** Plano de situación de una planta (`null` si todavía no han llegado sus piezas). */
  planMapOf(floorKey: string): FloorPlanMap | null {
    const slot = this.content?.slots.find((item) => item.floor.key === floorKey);
    if (!slot?.base) return null;
    slot.planMap ??= floorPlanMap(slot.floor.analysis.floor, slot.base.walkable);
    return slot.planMap;
  }

  /** «Estás aquí»: dónde se está y hacia dónde se mira, en el plano de situación. */
  private moveHere() {
    const here = viewStore.here();
    const slot = this.content?.slots[this.walkFloor];
    if (!here || !slot || this.viewMode !== "walk") return;
    const { position, yaw, fov, width, height } = this.rig;
    const degrees = THREE.MathUtils.radToDeg(Math.atan2(-Math.cos(yaw), -Math.sin(yaw)));
    const transform = `translate(${this.planX(slot.floor, position.x).toFixed(3)} ${(-this.planY(slot.floor, position.z)).toFixed(3)}) rotate(${degrees.toFixed(2)})`;
    if (here.getAttribute("transform") !== transform) here.setAttribute("transform", transform);
    const half = Math.min(1.3, Math.atan(Math.tan(THREE.MathUtils.degToRad(fov) / 2) * (width / Math.max(1, height))));
    const [x, y] = [(Math.cos(half) * SIGHT_CONE_M).toFixed(2), (Math.sin(half) * SIGHT_CONE_M).toFixed(2)];
    const cone = `M0 0L${x} -${y}A${SIGHT_CONE_M} ${SIGHT_CONE_M} 0 0 1 ${x} ${y}Z`;
    const path = here.firstElementChild;
    if (path && path.getAttribute("d") !== cone) path.setAttribute("d", cone);
  }

  private enterWalk() {
    const start = this.walkStart();
    if (!start) {
      this.events?.onModeChange("orbit");
      return;
    }
    this.openFacade();
    this.viewMode = "walk";
    this.tellBlock();
    this.setViewState({ view: "perspective" });
    this.standOn(start.floorIndex);
    if (this.dom) this.dom.root.dataset.mode = "walk";
    this.moved = true;
    this.rig.minDistance = WALK_PIVOT_M;
    this.rig.flyTo(start.pose, this.reducedMotion ? 0 : 950);
    this.invalidate();
  }

  private leaveWalk(fly: boolean) {
    if (this.viewMode !== "walk") return;
    this.viewMode = "orbit";
    this.tellBlock();
    this.setViewState({ walkFloor: null });
    this.keys.clear();
    this.walkGoal = null;
    this.rig.minDistance = 0.045;
    if (this.dom) this.dom.root.dataset.mode = "orbit";
    this.events?.onModeChange("orbit");
    if (fly) {
      const pose = this.homePose("perspective");
      this.rig.flyTo(pose, this.reducedMotion ? 0 : 950);
    }
    this.invalidate();
  }

  /** Si ahí hay un armario, un frigorífico u otro mueble alto (de los que se ven). */
  private furnitureAt(x: number, z: number): boolean {
    return this.content?.furniture.covers(this.walkFloor, x, z, BODY_RADIUS_M) ?? false;
  }

  private tryMove(dx: number, dz: number): boolean {
    // Si los muebles aparecen con uno encima, se puede salir de él.
    const stuck = this.furnitureAt(this.rig.position.x, this.rig.position.z);
    for (const [mx, mz] of [
      [dx, dz],
      [dx, 0],
      [0, dz],
    ]) {
      const x = this.rig.position.x + mx;
      const z = this.rig.position.z + mz;
      if ((mx === 0 && mz === 0) || !this.canStand(x, z) || (!stuck && this.furnitureAt(x, z))) continue;
      this.rig.position.x += mx;
      this.rig.position.z += mz;
      return true;
    }
    return false;
  }

  private walkStep(dt: number): boolean {
    if (this.viewMode !== "walk" || this.rig.flying) return false;
    const forward = this.rig.forward();
    forward.y = 0;
    if (forward.lengthSq() < 1e-8) forward.set(0, 0, -1);
    forward.normalize();
    const ahead = (this.keys.has("forward") ? 1 : 0) - (this.keys.has("back") ? 1 : 0);
    const aside = (this.keys.has("right") ? 1 : 0) - (this.keys.has("left") ? 1 : 0);
    const turning = (this.keys.has("turnRight") ? 1 : 0) - (this.keys.has("turnLeft") ? 1 : 0);
    if (turning !== 0) this.rig.look(-turning * TURN_SPEED_RAD_S * dt, 0);
    if (ahead !== 0 || aside !== 0) {
      this.walkGoal = null;
      const length = Math.hypot(ahead, aside);
      const pace = (WALK_SPEED_M_S * dt) / length;
      this.tryMove((forward.x * ahead - forward.z * aside) * pace, (forward.z * ahead + forward.x * aside) * pace);
    } else if (this.walkGoal) {
      const dx = this.walkGoal.x - this.rig.position.x;
      const dz = this.walkGoal.z - this.rig.position.z;
      const gap = Math.hypot(dx, dz);
      const pace = Math.min(gap, WALK_SPEED_M_S * dt);
      if (gap < 0.03 || !this.tryMove((dx / gap) * pace, (dz / gap) * pace)) this.walkGoal = null;
    }
    this.needsRender = true;
    return this.keys.size > 0 || this.walkGoal !== null;
  }

  // ----- Ver de cerca -----

  private standableAt(spot: THREE.Vector3, floorIndex: number): boolean {
    const slot = this.content!.slots[floorIndex];
    const walkable = slot.base?.walkable;
    if (!walkable) return false;
    const cell = cellIndexAt(slot.floor.analysis.floor, this.planX(slot.floor, spot.x), this.planY(slot.floor, spot.z));
    return cell >= 0 && walkable[cell] === 1;
  }

  private clearOfWalls(eye: THREE.Vector3, focus: THREE.Vector3, floorIndex: number): boolean {
    const slot = this.content!.slots[floorIndex];
    const faces = slot.base?.faces;
    if (!faces) return true;
    const base = slot.bounds.min.y + this.lifts[floorIndex];
    for (let i = 0; i < faces.length; i += 9) {
      if (this.sightCrosses(eye, focus, faces[i], faces[i + 1], faces[i + 2], faces[i + 3], base + faces[i + 4], base + faces[i + 5])) return false;
    }
    return true;
  }

  private clearSight(eye: THREE.Vector3, focus: THREE.Vector3, floorIndex: number): boolean {
    if (!this.clearOfWalls(eye, focus, floorIndex)) return false;
    const content = this.content!;
    const base = content.slots[floorIndex].bounds.min.y + this.lifts[floorIndex];
    return !content.doors.some((door) => door.floorIndex === floorIndex && this.sightCrosses(eye, focus, door.ax, door.az, door.bx, door.bz, base, base + door.toM));
  }

  private leaveFlatViews() {
    if (this.viewMode === "walk") {
      this.viewMode = "orbit";
      this.setViewState({ walkFloor: null });
      this.keys.clear();
      this.walkGoal = null;
      this.rig.minDistance = 0.045;
      if (this.dom) this.dom.root.dataset.mode = "orbit";
      this.events?.onModeChange("orbit");
    }
    if (this.viewState.view !== "perspective") this.setViewState({ view: "perspective" });
  }

  private closeUpCircuit(circuitId: string, at: THREE.Vector3 | null) {
    const content = this.content;
    const props = this.props;
    if (!content || !props) return;
    const channel = content.channelIndex.get(`c:${circuitId}`);
    if (channel === undefined) return;
    let chosen: { a: THREE.Vector3; b: THREE.Vector3; part: number; pointId: number; floorIndex: number } | null = null;
    let focus = new THREE.Vector3();
    let bestScore = Infinity;
    for (const index of this.visibleFloors) {
      const install = content.slots[index].installs[props.model];
      if (!install) continue;
      const segments = install.segments;
      for (let i = 0; i < segments.length; i += SEGMENT_STRIDE) {
        if (segments[i + 6] !== channel) continue;
        const a = new THREE.Vector3(segments[i], segments[i + 1] + this.lifts[index], segments[i + 2]);
        const b = new THREE.Vector3(segments[i + 3], segments[i + 4] + this.lifts[segments[i + 9]], segments[i + 5]);
        if (at) {
          const nearest = new THREE.Line3(a, b).closestPointToPoint(at, true, new THREE.Vector3());
          const score = nearest.distanceTo(at);
          if (score < bestScore) {
            bestScore = score;
            chosen = { a, b, part: segments[i + 8], pointId: segments[i + 7], floorIndex: index };
            focus = nearest;
          }
        } else {
          const score = -a.distanceTo(b) * (segments[i + 8] === 1 ? 1 : 0.25);
          if (score < bestScore) {
            bestScore = score;
            chosen = { a, b, part: segments[i + 8], pointId: segments[i + 7], floorIndex: index };
            focus = a.clone().lerp(b, 0.5);
          }
        }
      }
    }
    if (!chosen) return;
    const axis = chosen.b.clone().sub(chosen.a).normalize();
    const radius = content.channels[channel]?.radiusM ?? 0.01;
    const distance = THREE.MathUtils.clamp((2 * radius * this.rig.height) / (CLOSE_UP_TUBE_PX * 2 * Math.tan(THREE.MathUtils.degToRad(ORBIT_FOV) / 2)), 0.07, 0.4);
    const options: THREE.Vector3[] = [];
    if (Math.abs(axis.y) > 0.9) {
      const point = chosen.pointId >= 0 ? content.slots[chosen.floorIndex].installs[props.model]?.points.find((item) => item.id === chosen!.pointId) : undefined;
      const out = point && (point.fx !== 0 || point.fz !== 0) ? new THREE.Vector3(point.fx, 0, point.fz) : this.rig.position.clone().sub(focus).setY(0).normalize();
      const aside = new THREE.Vector3(-out.z, 0, out.x);
      for (const sign of [1, -1]) options.push(out.clone().addScaledVector(aside, 0.45 * sign).normalize());
    } else {
      const aside = new THREE.Vector3(-axis.z, 0, axis.x);
      const lift = content.slots[chosen.floorIndex].base?.routeLevel === "ceiling" ? -0.42 : 0.5;
      for (const sign of [1, -1]) options.push(aside.clone().multiplyScalar(sign).addScaledVector(axis, 0.4).setY(lift).normalize());
    }
    const spotOf = (direction: THREE.Vector3) => focus.clone().addScaledVector(direction, distance);
    const floorIndex = chosen.floorIndex;
    const direction =
      options.find((option) => this.standableAt(spotOf(option), floorIndex) && this.clearSight(spotOf(option), focus, floorIndex)) ??
      options.find((option) => this.standableAt(spotOf(option), floorIndex) && this.clearOfWalls(spotOf(option), focus, floorIndex)) ??
      options.find((option) => this.standableAt(spotOf(option), floorIndex)) ??
      options[0];
    this.leaveFlatViews();
    this.moved = true;
    this.flyToLook(spotOf(direction), focus, 1100);
  }

  private closeUpPoint(id: number, floorKey?: string) {
    const point = this.findPoint(id, floorKey);
    if (!point) return;
    const position = new THREE.Vector3(point.x, point.y + this.lifts[point.floorIndex], point.z);
    const reach = point.kind === "panel" ? 1.1 : 0.55;
    const options: Array<{ direction: THREE.Vector3; distance: number }> = [];
    if (point.fx !== 0 || point.fz !== 0) {
      const out = new THREE.Vector3(point.fx, 0, point.fz).normalize();
      const aside = new THREE.Vector3(-out.z, 0, out.x);
      for (const scale of [1, 0.7, 0.5]) for (const side of [0.35, -0.35, 0.9, -0.9, 0]) options.push({ direction: out.clone().addScaledVector(aside, side).setY(0.18).normalize(), distance: reach * scale });
    } else if (point.kind === "light") {
      for (const scale of [1, 0.7]) for (let turn = 0; turn < 4; turn++) options.push({ direction: new THREE.Vector3(0.5, -0.75, 0.45).applyAxisAngle(new THREE.Vector3(0, 1, 0), (turn * Math.PI) / 2).normalize(), distance: reach * scale });
    } else {
      options.push({ direction: this.rig.position.clone().sub(position).setY(0).normalize(), distance: reach });
    }
    const eyeOf = (option: { direction: THREE.Vector3; distance: number }) => position.clone().addScaledVector(option.direction, option.distance);
    const view =
      options.find((option) => this.standableAt(eyeOf(option), point.floorIndex) && this.clearSight(eyeOf(option), position, point.floorIndex)) ??
      options.find((option) => this.standableAt(eyeOf(option), point.floorIndex) && this.clearOfWalls(eyeOf(option), position, point.floorIndex)) ??
      options[0];
    this.leaveFlatViews();
    this.moved = true;
    this.flyToLook(eyeOf(view), position, 1000);
  }

  /** Vuela para mirar un punto desde otro (en perspectiva). */
  private flyToLook(eye: THREE.Vector3, focus: THREE.Vector3, duration: number) {
    const direction = focus.clone().sub(eye);
    const distance = Math.max(0.01, direction.length());
    direction.divideScalar(distance);
    this.rig.flyTo({ target: focus.clone(), yaw: Math.atan2(-direction.x, -direction.z), pitch: Math.asin(THREE.MathUtils.clamp(-direction.y, -1, 1)), distance, fov: ORBIT_FOV, ortho: false, orthoHalf: 1 }, this.reducedMotion ? 0 : duration);
    this.invalidate();
  }

  // ----- Órdenes de la página -----

  zoomBy(factor: number) {
    this.moved = true;
    if (this.viewMode === "walk") {
      const from = this.rig.fov;
      const to = THREE.MathUtils.clamp(from / factor, WALK_FOV_MIN, WALK_FOV_MAX);
      let elapsed = 0;
      this.animations.add((dt) => {
        elapsed += dt;
        const t = this.reducedMotion ? 1 : Math.min(1, elapsed / 0.22);
        this.rig.fov = from + (to - from) * easeInOut(t);
        this.needsRender = true;
        return t < 1;
      });
      this.invalidate();
      return;
    }
    this.wheelZoom = { factor, point: this.rig.target(), left: this.reducedMotion ? 0 : 0.26 };
    if (this.reducedMotion) this.rig.dolly(factor, this.rig.target(), this.maxDistance());
    this.invalidate();
  }

  reset() {
    if (this.viewMode === "walk") {
      // La mejor vista de la estancia en la que se está.
      const start = this.walkStart();
      if (start) this.rig.flyTo(start.pose, this.reducedMotion ? 0 : 700);
      this.invalidate();
      return;
    }
    this.goHome(800, () => (this.moved = false));
  }

  closeUp(selection: ModelSelection) {
    if (selection.kind === "point") this.closeUpPoint(selection.id, selection.floorKey);
    else {
      let at: THREE.Vector3 | null = null;
      const content = this.content;
      if (selection.at && content) {
        const index = selection.floorKey ? content.slots.findIndex((slot) => slot.floor.key === selection.floorKey) : 0;
        const slot = content.slots[Math.max(0, index)];
        at = new THREE.Vector3(selection.at.x + slot.floor.offset.x - content.frame.originX, slot.bounds.min.y + this.lifts[Math.max(0, index)] + selection.at.h, -(selection.at.y + slot.floor.offset.y - content.frame.originY));
      }
      this.closeUpCircuit(selection.id, at);
    }
  }

  /** Zona y zoom de la vista en planta 3D (si es la que hay puesta). */
  /** Zona que se ve en la planta 3D, en el plano de la planta en la que corta (para abrir la pestaña «Planta» igual). */
  private planLinkNow(): PlanLink | null {
    const content = this.content;
    if (!content || this.viewState.view !== "top" || !this.rig.ortho || this.viewMode === "walk" || this.rig.height < 1) return null;
    const slot = content.slots[this.cutFloorIndex()];
    const target = this.rig.target();
    return { floorKey: slot.floor.key, x: this.planX(slot.floor, target.x), y: this.planY(slot.floor, target.z), metersPerPixel: this.rig.metersPerPixel(1) };
  }

  /** Pone la planta 3D en la zona y con el zoom con los que se ha dejado la pestaña «Planta». */
  private showPlanLink(link: PlanLink) {
    const content = this.content;
    if (!content || this.rig.height < 1) return;
    const index = content.slots.findIndex((slot) => slot.floor.key === link.floorKey);
    if (index < 0 || !this.visibleFloors.has(index)) return;
    const slot = content.slots[index];
    const target = new THREE.Vector3(
      link.x + slot.floor.offset.x - content.frame.originX,
      slot.bounds.min.y + this.lifts[index] + slot.floor.clearHeightM / 2,
      -(link.y + slot.floor.offset.y - content.frame.originY),
    );
    this.setViewState({ view: "top" });
    const half = (link.metersPerPixel * this.rig.height) / 2;
    this.rig.flyTo({ target, yaw: 0, pitch: Math.PI / 2, distance: Math.max(1, this.rig.sceneRadius * 1.5), fov: 5, ortho: true, orthoHalf: half }, 0);
    this.moved = true;
    this.homePending = false;
    this.invalidate();
  }

  /** Mundo → plano de una planta (para la vista en planta). */
  worldToPlan(floorKey: string, x: number, z: number): { x: number; y: number } | null {
    const content = this.content;
    const slot = content?.slots.find((item) => item.floor.key === floorKey);
    if (!content || !slot) return null;
    return { x: this.planX(slot.floor, x), y: this.planY(slot.floor, z) };
  }

  planToWorld(floorKey: string, x: number, y: number): { x: number; z: number } | null {
    const content = this.content;
    const slot = content?.slots.find((item) => item.floor.key === floorKey);
    if (!content || !slot) return null;
    return { x: x + slot.floor.offset.x - content.frame.originX, z: -(y + slot.floor.offset.y - content.frame.originY) };
  }

  /** Cajas de los rótulos que se ven (para las pruebas en el navegador). */
  labelBoxes() {
    return this.labels.shownBoxes();
  }

  // ----- Imagen para guardar -----

  /**
   * Lo que se ve ahora, para guardarlo: `longSide` píxeles de lado largo, sin
   * el fondo vacío de alrededor. En una pantalla pequeña se dibuja como si
   * fuera más grande: la misma vista, con símbolos y rótulos más finos.
   */
  snapshot(longSide: number): ViewerSnapshot | null {
    const renderer = this.renderer;
    const content = this.content;
    const props = this.props;
    const rig = this.rig;
    if (!this.dom || !renderer || !content || !props || rig.width < 2) return null;
    const { width, height, cover } = rig;
    const before = renderer.getPixelRatio();
    const picture = document.createElement("canvas");
    // La cota que está a medias no sale en la imagen.
    this.previewMeasure = null;
    rig.apply();
    const grow = Math.min(3, Math.max(1, PICTURE.viewPx / this.pictureArea([]).width));
    const sized = (scale: number) => {
      rig.width = width * scale;
      rig.height = height * scale;
      rig.cover = cover * scale;
      rig.apply();
    };
    try {
      sized(grow);
      this.labels.underButtons = true;
      const measures = this.drawMeasures();
      this.layoutLabels();
      const labels = this.labels.shownLabels();
      const area = this.pictureArea([...labels.map(({ x, y, width: wide, height: tall }) => ({ left: x, top: y, right: x + wide, bottom: y + tall })), ...this.labels.reserved]);
      const limit = Math.min(4096, renderer.capabilities.maxTextureSize) / Math.max(area.width, area.height);
      const scale = Math.min(limit, Math.max(2, longSide / Math.max(area.width, area.height)));
      renderer.setDrawingBufferSize(area.width, area.height, scale);
      this.shared.uPixelRatio.value = scale;
      this.shared.uViewportHeight.value = area.height;
      this.updateDetail();
      rig.window(area);
      renderer.render(this.scene, rig.camera);
      picture.width = Math.round(area.width * scale);
      picture.height = Math.round(area.height * scale);
      const context = picture.getContext("2d");
      if (!context) return null;
      context.drawImage(renderer.domElement, 0, 0, picture.width, picture.height);
      const moved = <T extends { x: number; y: number }>(item: T): T => ({ ...item, x: item.x - area.x, y: item.y - area.y });
      const marker = this.labels.markerAt();
      return {
        picture,
        scale,
        width: area.width,
        height: area.height,
        night: this.viewState.night,
        labels: labels.map(moved),
        marker: marker && moved(marker),
        measures: {
          lines: measures.lines.map((line) => ({ ...line, x1: line.x1 - area.x, x2: line.x2 - area.x, y1: line.y1 - area.y, y2: line.y2 - area.y })),
          marks: measures.marks.map(moved),
          labels: measures.labels.map(moved),
        },
        scaleBar: rig.ortho ? this.scaleBar() : null,
        caption: this.caption(),
        furniture: this.dom.root.dataset.furniture === "on" || this.dom.root.dataset.furniture === "faint",
        legend: this.legend(),
      };
    } finally {
      this.labels.underButtons = false;
      sized(1);
      renderer.setDrawingBufferSize(width, height, before);
      this.shared.uPixelRatio.value = before;
      this.shared.uViewportHeight.value = height;
      this.renderNow();
    }
  }

  /** Zona de la vista con algo dibujado y un poco de aire alrededor. `boxes`: lo que va encima del modelo. */
  private pictureArea(boxes: readonly Box[]): { x: number; y: number; width: number; height: number } {
    const content = this.content!;
    const { width, height } = this.rig;
    const full = { x: 0, y: 0, width, height };
    if (this.viewMode === "walk" || this.interior) return full;
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
    const reach = (x: number, y: number) => {
      [left, right] = [Math.min(left, x), Math.max(right, x)];
      [top, bottom] = [Math.min(top, y), Math.max(bottom, y)];
    };
    const whole = this.visibleBox();
    const corners = this.pavement(whole);
    const last = content.slots.length - 1;
    for (const index of this.shownFloors()) {
      const { bounds, floor } = content.slots[index];
      const lift = this.lifts[index];
      const roof = this.sealed && index === last ? whole.max.y : Math.min(bounds.max.y + lift + (floor.repeat - 1) * floor.heightM, this.cutWorldAt(index));
      for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y + lift, roof]) for (const z of [bounds.min.z, bounds.max.z]) corners.push(new THREE.Vector3(x, y, z));
    }
    for (const corner of corners) {
      const at = this.rig.project(corner);
      if (!at) return full;
      reach(at.x, at.y);
    }
    for (const box of boxes) {
      reach(box.left, box.top);
      reach(box.right, box.bottom);
    }
    const air = Math.max(PICTURE.airPx, PICTURE.airShare * Math.max(right - left, bottom - top));
    // Ni una tira ni una columna: la forma se queda entre las de una foto apaisada y una de pie.
    const wide = right - left + 2 * air;
    const tall = bottom - top + 2 * air;
    const [moreWide, moreTall] = [Math.max(0, tall * PICTURE.minAspect - wide) / 2, Math.max(0, wide / PICTURE.maxAspect - tall) / 2];
    const x = Math.max(0, Math.floor(left - air - moreWide));
    const y = Math.max(0, Math.floor(top - air - moreTall));
    const area = { x, y, width: Math.min(width, Math.ceil(right + air + moreWide)) - x, height: Math.min(height, Math.ceil(bottom + air + moreTall)) - y };
    return area.width > 40 && area.height > 40 ? area : full;
  }

  /** Regla redonda para lo que se ve: su medida y los píxeles que ocupa. */
  private scaleBar(): { text: string; widthPx: number } {
    const scale = this.rig.metersPerPixel(this.rig.distance);
    const limit = scale * 120;
    const power = Math.pow(10, Math.floor(Math.log10(limit)));
    const nice = [5, 2, 1].map((digit) => digit * power).find((value) => value <= limit) ?? power;
    return { text: lengthLabel(nice), widthPx: Math.round(nice / scale) };
  }

  /** Qué se está viendo, con palabras: la planta (en un edificio), la estancia o la vista, y el corte. */
  private caption(): string {
    const content = this.content!;
    const parts: string[] = [];
    if (!content.building.single) parts.push(this.viewMode === "walk" ? content.slots[this.walkFloor].floor.name : this.visibleFloors.size === 1 ? content.slots[Math.min(...this.visibleFloors)].floor.name : "Edificio");
    if (this.viewMode === "walk") parts.push(this.roomHere()?.name ?? "Recorrido interior");
    else parts.push(VIEW_NAMES[this.viewState.view]);
    if (this.sealed) parts.push("Fachada");
    if (this.viewState.cut !== null) parts.push(`Corte a ${metersText(this.viewState.cut)}`);
    if (this.viewState.display !== "normal") parts.push(DISPLAY_NAMES[this.viewState.display]);
    return parts.join(" · ");
  }

  /** Recorriendo por dentro, los canales con algún tramo a la vista desde donde se está. */
  private channelsInSight(): Set<number> {
    const content = this.content!;
    const seen = new Set<number>();
    for (const index of this.visibleFloors) {
      const segments = content.slots[index].installs[this.props!.model]?.segments ?? [];
      for (let i = 0; i < segments.length; i += SEGMENT_STRIDE) {
        const channel = segments[i + 6];
        if (seen.has(channel) || this.channelHidden(channel)) continue;
        const [dx, dy, dz] = [segments[i + 3] - segments[i], segments[i + 4] - segments[i + 1], segments[i + 5] - segments[i + 2]];
        const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy, dz) / SIGHT_STEP_M));
        for (let k = 0; k <= steps; k++) {
          const at = { x: segments[i] + (dx * k) / steps, y: segments[i + 1] + (dy * k) / steps, z: segments[i + 2] + (dz * k) / steps };
          const screen = this.projectOn(at, index);
          if (!screen || screen.x < 0 || screen.y < 0 || screen.x > this.rig.width || screen.y > this.rig.height || this.hidden(at, index)) continue;
          seen.add(channel);
          break;
        }
      }
    }
    return seen;
  }

  /** Circuitos (o redes) que se ven, una vez cada uno y por orden. */
  private legend(): ViewerSnapshot["legend"] {
    if (this.sealed) return [];
    const content = this.content!;
    const { building, channels } = content;
    const shown = new Set([...this.visibleFloors].map((index) => content.slots[index].floor.key));
    const inSight = this.interior ? this.channelsInSight() : null;
    const found = new Map<string, { label: string; color: string }>();
    channels.forEach((info, index) => {
      if (this.channelHidden(index) || (inSight && !inSight.has(index))) return;
      if (info.key.startsWith("c:")) {
        const circuit = building.circuits.find((item) => item.id === info.key.slice(2));
        if (circuit?.floorKeys.some((key) => shown.has(key))) found.set(circuit.code, { label: `${circuit.code} ${circuit.name}`, color: info.color });
        return;
      }
      const name = CHANNEL_NAMES[info.key]?.[0] ?? (info.key.startsWith("tel:") ? TELECOM_CABLE_NAMES[info.key.slice(4) as keyof typeof TELECOM_CABLE_NAMES] : undefined);
      if (name && (building.single || shown.size > 0)) found.set(`~${name}`, { label: name, color: info.color });
    });
    return [...found].sort(([a], [b]) => a.localeCompare(b, "es", { numeric: true })).map(([, item]) => item);
  }

  private maxDistance(): number {
    return Math.max(this.content ? this.content.span * 5 : 50, this.homePose("perspective").distance * 2);
  }

  // ----- Rueda, dedos, ratón y teclado -----

  private local(event: { clientX: number; clientY: number }): { x: number; y: number } {
    const bounds = this.dom!.host.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  }

  /** Al levantar los dedos tras moverse con dos, la vista sigue un poco por inercia (como con uno). */
  private throwTwoFinger(samples: GestureSample[], depth: number, end: number) {
    if (this.reducedMotion || this.viewMode === "walk") return;
    const speed = releaseSpeed(samples, end);
    if (!speed || Math.hypot(speed.vx, speed.vy) < 60) return;
    const mpp = this.rig.metersPerPixel(depth);
    this.rig.throwPan(this.rig.right().multiplyScalar(-speed.vx * mpp).add(this.rig.up().multiplyScalar(speed.vy * mpp)));
    this.invalidate();
  }

  /** Lo que hay en el centro de la imagen (con una ficha encima, el centro se corre a la derecha). */
  private centerAnchor(): { point: THREE.Vector3; depth: number } {
    const shift = Math.min(this.rig.cover, this.rig.width / 2) / 2;
    return this.anchorAt(this.rig.width / 2 + shift, this.rig.height / 2);
  }

  /** Punto hacia el que se acerca la rueda o los dedos: lo que hay bajo el cursor, o a la distancia de lo que se mira. */
  private anchorAt(x: number, y: number): { point: THREE.Vector3; depth: number } {
    const hit = this.surfaceAt(x, y);
    if (hit) return { point: hit.at.clone(), depth: hit.depth };
    const ray = this.rig.ray(x, y);
    // Sin nada debajo: el punto a la distancia de lo que se mira.
    const depth = this.rig.distance;
    return { point: ray.origin.clone().addScaledVector(ray.direction, depth), depth };
  }

  private stepWheelZoom(dt: number): boolean {
    const zoom = this.wheelZoom;
    if (!zoom) return false;
    if (zoom.left <= 0) {
      this.rig.dolly(zoom.factor, zoom.point, this.maxDistance());
      this.wheelZoom = null;
      return true;
    }
    // Se reparte el acercamiento en unas pocas imágenes: suave y sin retraso.
    const share = Math.min(1, dt / zoom.left);
    const part = Math.pow(zoom.factor, share);
    this.rig.dolly(part, zoom.point, this.maxDistance());
    zoom.factor /= part;
    zoom.left -= dt;
    if (zoom.left <= 1e-4 || Math.abs(zoom.factor - 1) < 1e-4) this.wheelZoom = null;
    return true;
  }

  private attachEvents() {
    const dom = this.dom!;
    const root = dom.root;
    const wheelGestures = watchWheelGestures(root);
    /** Botones, plano de situación y fichas que van encima del modelo: lo que pasa en ellos no es para la cámara. */
    const ownsPointer = (event: Event) => event.target instanceof Element && event.target.closest("button, [data-visor-ui]") !== null;
    const onWheel = (event: WheelEvent) => {
      if (wheelGestures.belongsToPage()) {
        event.stopPropagation();
        return;
      }
      // Ya del todo lejos: seguir alejando es bajar por la página.
      const atMax =
        this.viewMode === "orbit" &&
        event.deltaY > 0 &&
        (this.rig.ortho ? this.rig.orthoHalf >= this.maxDistance() * ORTHO_MAX_SHARE * 0.999 : this.rig.position.distanceTo(this.rig.target()) >= this.maxDistance() * 0.999);
      if (atMax) {
        wheelGestures.handToPage();
        event.stopPropagation();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      this.rig.stopFlight();
      this.rig.stopInertia();
      this.moved = true;
      if (this.viewMode === "walk") {
        this.rig.fov = THREE.MathUtils.clamp(this.rig.fov * Math.exp(wheelPixels(event) * 0.0012), WALK_FOV_MIN, WALK_FOV_MAX);
        this.invalidate();
        return;
      }
      const factor = wheelZoomFactor(event);
      const { x, y } = this.local(event);
      const anchor = this.anchorAt(x, y);
      if (this.wheelZoom && this.wheelZoom.point.distanceTo(anchor.point) < 1e-3) this.wheelZoom.factor *= factor;
      else {
        if (this.wheelZoom) this.rig.dolly(this.wheelZoom.factor, this.wheelZoom.point, this.maxDistance());
        // Los golpes de rueda se reparten en unas centésimas; el trackpad va directo.
        this.wheelZoom = { factor, point: anchor.point, left: isMouseWheelNotch(event) && !this.reducedMotion ? 0.12 : 0 };
      }
      this.invalidate();
    };

    const onPointerDown = (event: PointerEvent) => {
      // Los rótulos que se pueden tocar (plantas) y lo que va encima del modelo se encargan ellos.
      if (ownsPointer(event)) return;
      this.rig.stopFlight();
      this.rig.stopInertia();
      this.wheelZoom = null;
      this.moved = true;
      root.focus({ preventScroll: true });
      this.setHover(null);
      this.previewMeasure = null;
      const { x, y } = this.local(event);
      this.pointers.set(event.pointerId, { x, y, type: event.pointerType });
      (event.target as Element).setPointerCapture?.(event.pointerId);
      if (this.pointers.size === 2) {
        this.drag = null;
        root.dataset.gesture = "two";
        const [first, second] = [...this.pointers.values()];
        const cx = (first.x + second.x) / 2;
        const cy = (first.y + second.y) / 2;
        const anchor = this.anchorAt(cx, cy);
        this.twoFinger = {
          gap: Math.hypot(first.x - second.x, first.y - second.y),
          angle: Math.atan2(second.y - first.y, second.x - first.x),
          cx,
          cy,
          pivot: anchor.point,
          depth: anchor.depth,
          fov: this.rig.fov,
          twist: 0,
          turned: 0,
          twisting: false,
          samples: [{ t: eventTime(event), x: cx, y: cy }],
        };
        return;
      }
      if (this.pointers.size > 2) return;
      const touch = event.pointerType === "touch";
      const panButton = event.button === 2 || event.button === 1 || (event.button === 0 && event.shiftKey);
      const flat = isFlatView(this.viewState.view) && this.rig.ortho;
      let mode: "orbit" | "pan" | "look" = this.viewMode === "walk" ? "look" : panButton || flat ? "pan" : "orbit";
      if (event.button !== 0 && !panButton) mode = "pan";
      // Con el ratón se gira alrededor de lo que hay bajo el cursor. Con el
      // dedo, alrededor de lo que hay en el centro: el modelo no se sale de la
      // pantalla vuelta tras vuelta y no hace falta ir recolocándolo.
      const anchor = mode === "look" ? { point: this.rig.position.clone(), depth: 1 } : mode === "orbit" && touch ? this.centerAnchor() : this.anchorAt(x, y);
      const rate = touch ? TOUCH_ORBIT_RAD_PER_PX : (2 * Math.PI * ORBIT_SPEED) / this.rig.height;
      this.drag = { id: event.pointerId, startX: x, startY: y, lastX: x, lastY: y, time: eventTime(event), mode, pivot: anchor.point, depth: anchor.depth, samples: [{ t: eventTime(event), x, y }], rate };
      root.dataset.gesture = mode;
    };

    const onPointerMove = (event: PointerEvent) => {
      const { x, y } = this.local(event);
      const known = this.pointers.get(event.pointerId);
      if (!known) {
        // Sin botón pulsado: lo que hay bajo el cursor (como mucho una búsqueda por imagen).
        if (event.pointerType === "touch" || event.buttons !== 0 || this.rig.flying) return;
        if (this.hoverFrame) cancelAnimationFrame(this.hoverFrame);
        if (ownsPointer(event)) {
          onPointerLeave();
          return;
        }
        this.hoverFrame = requestAnimationFrame(() => {
          this.hoverFrame = 0;
          if (!this.dom) return;
          if (this.measuring) this.previewAt(x, y);
          else this.setHover(this.pickAt(x, y, HOVER_TOLERANCE_PX), x, y);
        });
        return;
      }
      known.x = x;
      known.y = y;
      if (this.twoFinger && this.pointers.size === 2) {
        const [first, second] = [...this.pointers.values()];
        const gap = Math.max(1, Math.hypot(first.x - second.x, first.y - second.y));
        const angle = Math.atan2(second.y - first.y, second.x - first.x);
        const cx = (first.x + second.x) / 2;
        const cy = (first.y + second.y) / 2;
        const finger = this.twoFinger;
        if (this.viewMode === "walk") {
          this.rig.fov = THREE.MathUtils.clamp(finger.fov * ((finger.gap / gap) * (this.rig.fov / finger.fov)), WALK_FOV_MIN, WALK_FOV_MAX);
          finger.gap = gap;
          finger.fov = this.rig.fov;
        } else {
          // Dos dedos: arrastrar mueve, pellizcar acerca y torcer los dedos gira la vista.
          const mpp = this.rig.metersPerPixel(finger.depth);
          this.rig.pan(-(cx - finger.cx) * mpp, (cy - finger.cy) * mpp);
          this.rig.dolly(gap / finger.gap, finger.pivot, this.maxDistance());
          const turn = twistTurn(finger, wrapAngle(angle - finger.angle));
          if (Math.abs(turn) > 1e-4 && (!this.rig.ortho || this.viewState.view === "top" || this.viewState.view === "iso")) this.rig.orbit(-turn, 0, finger.pivot);
          finger.gap = gap;
          finger.angle = angle;
          finger.cx = cx;
          finger.cy = cy;
          const now = eventTime(event);
          finger.samples.push({ t: now, x: cx, y: cy });
          while (finger.samples.length > 2 && now - finger.samples[1].t > SAMPLE_WINDOW_MS) finger.samples.shift();
          finger.depth = this.rig.ortho ? finger.depth : Math.max(this.rig.minDistance, finger.pivot.clone().sub(this.rig.position).dot(this.rig.forward()));
        }
        this.invalidate();
        return;
      }
      const drag = this.drag;
      if (!drag || drag.id !== event.pointerId) return;
      const dx = x - drag.lastX;
      const dy = y - drag.lastY;
      drag.lastX = x;
      drag.lastY = y;
      // Para la inercia: dónde estaba el dedo y cuándo (la hora del gesto, no la de la imagen).
      const now = eventTime(event);
      drag.samples.push({ t: now, x, y });
      while (drag.samples.length > 2 && now - drag.samples[1].t > SAMPLE_WINDOW_MS) drag.samples.shift();
      const height = this.rig.height;
      if (drag.mode === "orbit") {
        this.rig.orbit(-dx * drag.rate, dy * drag.rate, drag.pivot);
      } else if (drag.mode === "look") {
        const speed = 0.55 * (this.rig.fov / WALK_FOV);
        this.rig.look((2 * Math.PI * dx * speed) / height, (-2 * Math.PI * dy * speed) / height);
      } else {
        const mpp = this.rig.metersPerPixel(drag.depth);
        this.rig.pan(-dx * mpp, dy * mpp);
      }
      this.invalidate();
    };

    const onPointerUp = (event: PointerEvent) => {
      const known = this.pointers.get(event.pointerId);
      this.pointers.delete(event.pointerId);
      if (this.pointers.size === 0) delete root.dataset.gesture;
      if (this.pointers.size < 2 && this.twoFinger) {
        const finger = this.twoFinger;
        this.twoFinger = null;
        if (event.type !== "pointercancel") this.throwTwoFinger(finger.samples, finger.depth, eventTime(event));
      }
      const drag = this.drag;
      if (!known || !drag || drag.id !== event.pointerId) {
        if (this.pointers.size === 0) this.drag = null;
        return;
      }
      this.drag = null;
      delete root.dataset.gesture;
      if (event.type === "pointercancel") return;
      const { x, y } = this.local(event);
      const tap = Math.hypot(x - drag.startX, y - drag.startY) <= TAP_MOVE_PX && eventTime(event) - drag.time <= TAP_TIME_MS;
      if (tap) {
        this.onTap(x, y, known.type === "touch", eventTime(event));
        return;
      }
      // Inercia corta con la velocidad de las últimas décimas de segundo.
      if (this.reducedMotion) return;
      const speed = releaseSpeed(drag.samples, eventTime(event));
      if (!speed) return;
      const { vx, vy } = speed;
      if (Math.hypot(vx, vy) < 60) return;
      if (drag.mode === "orbit") this.rig.throwOrbit(-vx * drag.rate, vy * drag.rate, drag.pivot);
      else if (drag.mode === "pan") {
        const mpp = this.rig.metersPerPixel(drag.depth);
        this.rig.throwPan(this.rig.right().multiplyScalar(-vx * mpp).add(this.rig.up().multiplyScalar(vy * mpp)));
      }
      this.invalidate();
    };

    const onPointerLeave = () => {
      this.setHover(null);
      if (!this.previewMeasure) return;
      this.previewMeasure = null;
      this.invalidate();
    };
    const onContextMenu = (event: Event) => event.preventDefault();

    const KEY_ACTIONS: Record<string, string> = { ArrowUp: "forward", ArrowDown: "back", ArrowLeft: "turnLeft", ArrowRight: "turnRight", w: "forward", s: "back", a: "left", d: "right", q: "turnLeft", e: "turnRight" };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      if (key === "+" || key === "=" || key === "-") {
        event.preventDefault();
        this.zoomBy(key === "-" ? 1 / KEY_ZOOM : KEY_ZOOM);
        return;
      }
      if (key === "Home") {
        event.preventDefault();
        this.reset();
        return;
      }
      if (/^[1-7]$/.test(key) && this.viewMode !== "walk") {
        event.preventDefault();
        this.setView(VIEW_ORDER[Number(key) - 1]);
        return;
      }
      if (key === "Escape" && this.measuring) {
        // Primero se suelta el punto a medias; sin él, se deja de medir.
        event.stopPropagation();
        if (this.pendingMeasure) this.undoMeasure();
        else this.setMeasuring(false);
        return;
      }
      if (key === "Escape" && (this.props?.selection || this.props?.selectedUnit)) {
        event.stopPropagation();
        if (this.props.selection) this.events?.onSelect(null);
        else this.events?.onSelectUnit(null);
        return;
      }
      const action = KEY_ACTIONS[key];
      if (!action) return;
      event.preventDefault();
      this.rig.stopFlight();
      this.moved = true;
      if (this.viewMode === "walk") {
        this.keys.add(action);
        this.invalidate();
        return;
      }
      if (!key.startsWith("Arrow")) return;
      const stride = 0.12;
      if (event.shiftKey || (isFlatView(this.viewState.view) && this.rig.ortho)) {
        const step = this.rig.visibleHalf() * 0.2;
        const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
        const [px, py] = moves[key];
        this.rig.pan(px, py);
      } else {
        const turns: Record<string, [number, number]> = { ArrowLeft: [stride, 0], ArrowRight: [-stride, 0], ArrowUp: [0, -stride], ArrowDown: [0, stride] };
        const [yaw, pitch] = turns[key];
        this.rig.orbit(yaw, pitch, this.rig.target());
      }
      this.invalidate();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      const action = KEY_ACTIONS[key];
      if (action) this.keys.delete(action);
    };
    const onBlur = () => this.keys.clear();

    root.addEventListener("wheel", onWheel, { capture: true, passive: false });
    root.addEventListener("pointerdown", onPointerDown, { capture: true });
    root.addEventListener("pointermove", onPointerMove);
    root.addEventListener("pointerup", onPointerUp);
    root.addEventListener("pointercancel", onPointerUp);
    root.addEventListener("pointerleave", onPointerLeave);
    root.addEventListener("contextmenu", onContextMenu);
    root.addEventListener("keydown", onKeyDown);
    root.addEventListener("keyup", onKeyUp);
    root.addEventListener("blur", onBlur);
    this.detachEvents = () => {
      root.removeEventListener("wheel", onWheel, { capture: true });
      root.removeEventListener("pointerdown", onPointerDown, { capture: true });
      root.removeEventListener("pointermove", onPointerMove);
      root.removeEventListener("pointerup", onPointerUp);
      root.removeEventListener("pointercancel", onPointerUp);
      root.removeEventListener("pointerleave", onPointerLeave);
      root.removeEventListener("contextmenu", onContextMenu);
      root.removeEventListener("keydown", onKeyDown);
      root.removeEventListener("keyup", onKeyUp);
      root.removeEventListener("blur", onBlur);
      wheelGestures.dispose();
    };
  }

  private onTap(x: number, y: number, touch: boolean, now: number) {
    const double = this.lastTap !== null && now - this.lastTap.time < DOUBLE_TAP_MS && Math.hypot(this.lastTap.x - x, this.lastTap.y - y) < 28;
    this.lastTap = double ? null : { x, y, time: now };
    this.cancelPendingTap();
    const events = this.events;
    const props = this.props;
    const content = this.content;
    if (!events || !props || !content) return;
    if (this.measuring) {
      if (!double) this.measureTap(x, y, touch);
      return;
    }
    const pick = this.pickAt(x, y, touch ? TOUCH_TOLERANCE_PX : HOVER_TOLERANCE_PX);
    // Un interruptor hace lo suyo: apaga o enciende las lámparas de su estancia (con un doble toque, las deja como estaban).
    if (pick?.kind === "point" && pick.pointId !== null) {
      const point = this.findPoint(pick.pointId, content.slots[pick.floorIndex].floor.key);
      if (point?.kind === "switch") this.toggleLamps(point.floorIndex, this.roomOf(point));
    }
    if (double && this.viewMode === "orbit") {
      // Doble toque: acercarse a lo tocado y centrarlo; en el vacío, volver al inicio.
      if (pick) {
        const selection = this.toSelection(pick);
        if (selection) events.onSelect(selection);
        if (pick.kind === "point" && pick.pointId !== null) this.closeUpPoint(pick.pointId, content.building.single ? undefined : content.slots[pick.floorIndex].floor.key);
        else if (pick.circuitId) this.closeUpCircuit(pick.circuitId, pick.at);
        return;
      }
      const surface = this.surfaceAt(x, y);
      if (!surface) {
        this.goHome(700, () => (this.moved = false));
        return;
      }
      if (this.rig.ortho) {
        const pose = this.rig.pose();
        pose.target.copy(surface.at);
        pose.orthoHalf = Math.max(0.3, pose.orthoHalf * 0.5);
        this.rig.flyTo(pose, this.reducedMotion ? 0 : 600);
      } else {
        const back = this.rig.position.clone().sub(surface.at);
        const distance = Math.max(0.5, back.length() * 0.4);
        this.flyToLook(surface.at.clone().addScaledVector(back.normalize(), distance), surface.at, 650);
      }
      this.invalidate();
      return;
    }
    // Lo que abre una ficha espera un momento por si llega el segundo toque:
    // la ficha aparece encima del modelo y se lo llevaría.
    if (pick) {
      const selection = this.toSelection(pick);
      if (selection) {
        this.afterDoubleTapWindow(() => this.events?.onSelect(selection));
        return;
      }
    }
    const surface = pick ? null : this.surfaceAt(x, y);
    if (this.viewMode === "walk" && surface?.onFloor && surface.floorIndex === this.walkFloor) {
      this.walkGoal = surface.at.clone();
      this.invalidate();
      return;
    }
    if (!content.building.single && surface) {
      const unit = this.unitAt(surface);
      if (unit && unit !== props.selectedUnit) {
        this.afterDoubleTapWindow(() => {
          if (this.props?.selection) this.events?.onSelect(null);
          this.events?.onSelectUnit(unit);
        });
        return;
      }
      if (props.selection) events.onSelect(null);
      events.onSelectUnit(null);
      return;
    }
    if (props.selection) events.onSelect(null);
    else if (props.selectedUnit) events.onSelectUnit(null);
  }

  private afterDoubleTapWindow(action: () => void) {
    this.tapTimer = window.setTimeout(() => {
      this.tapTimer = 0;
      action();
    }, DOUBLE_TAP_MS);
  }

  private cancelPendingTap() {
    if (this.tapTimer) window.clearTimeout(this.tapTimer);
    this.tapTimer = 0;
  }
}

let engine: Engine | null = null;

/** El motor de la página (uno solo, se crea la primera vez que hace falta). */
export function getEngine(): Engine {
  engine ??= new Engine();
  return engine;
}

