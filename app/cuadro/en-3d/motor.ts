// Motor del cuadro en 3D: monta las mallas de las piezas, dibuja solo cuando
// algo cambia, mueve la cámara y dice qué se ha tocado.
//
// Las reglas del cuadro no están aquí: el motor recibe el mismo estado que el
// esquema (cables, palancas, tensión) y avisa de cada toque con las mismas
// acciones. Por eso los dos dan siempre el mismo resultado.

import * as THREE from "three";
import { isMouseWheelNotch, watchWheelGestures, wheelZoomFactor } from "@/app/planos/gesto-rueda";
import { chooseRenderQuality, type RenderQuality } from "@/app/planos/visor/calidad";
import { CameraRig, type Pose } from "@/app/planos/visor/camara";
import { eventTime, releaseSpeed, SAMPLE_WINDOW_MS, TOUCH_ORBIT_RAD_PER_PX, twistTurn, wrapAngle, type GestureSample } from "@/app/planos/visor/gestos";
import { WIRE_COLORS } from "@/lib/cuadro/aparatos";
import type { Focus } from "@/lib/cuadro/disposicion";
import { wireKey, type Point3 } from "@/lib/cuadro/encaminado";
import { MM, type Scene3D } from "@/lib/cuadro/escena3d";
import type { ExtraItem, Panel } from "@/lib/cuadro/modelo";
import { isOn, type DeviceStates, type Wire } from "@/lib/cuadro/red";
import { buildPanel3D, type Panel3D } from "@/lib/cuadro/recorrido3d";
import { isLive, isPowered, timerLeft, type Simulation } from "@/lib/cuadro/simular";
import { buildWires, strandOf, TIP_LENGTH, waitingStrand, type Strand } from "./cables";
import { ActionLayer, ChipLayer, type Action, type Chip } from "./capa";
import { applyLight, createShared, decalMaterial, ghostMaterial, glassMaterial, haloMaterial, KEY_DIRECTION, ringMaterial, solidDepth, solidMaterial, wallMaterial, wireDepth, wireHull, wireMaterial, BRAND } from "./materiales";
import {
  buildBody,
  buildCover,
  buildDoor,
  controlsOf,
  dialGeometry,
  FINISH,
  leverGeometry,
  loadGeometry,
  loadShape,
  pilotGeometry,
  PLATE,
  pushGeometry,
  screwGeometry,
  testGeometry,
  TUBE,
  TUBE_Z,
  UNIT,
  type Controls,
  type LeverSpot,
} from "./piezas";
import { buildPrints, type Prints } from "./rotulos";
import { actionLabel, hoverText } from "./textos";
import { MOUSE_REACH, pickTarget, TOUCH_REACH, type PanelView, type PickInput, type Projected, type Target } from "./tocar";

export type { PanelView } from "./tocar";

export interface PanelProps {
  panel: Panel;
  extras: readonly ExtraItem[];
  /** Módulos que ocupa cada PIA de fase y neutro. */
  breakerModules: 1 | 2;
  name: string;
  wires: readonly Wire[];
  sim: Simulation;
  states: DeviceStates;
  now: number;
  selected: string | null;
  selectedWire: number;
  lit: ReadonlySet<number> | null;
  flash: ReadonlySet<Wire>;
  /** Posición del primer cable de la última tanda: de ahí en adelante se dibujan al entrar. */
  burst: number;
  /** Cable que propone la guía. */
  guide: Wire | null;
  view: PanelView;
}

export interface PanelEvents {
  onTerminal: (id: string) => void;
  onWire: (index: number) => void;
  onFocus: (focus: Focus) => void;
  onLever: (id: string) => void;
  onTest: (id: string) => void;
  onPush: (id: string) => void;
  onBackground: () => void;
  onView: (view: PanelView) => void;
  /** La cámara mira de frente (arrastrar mueve) o en perspectiva (arrastrar gira). */
  onCamera: (camera: { front: boolean; whole: boolean }) => void;
  onLost: () => void;
}

export interface PanelDom {
  root: HTMLElement;
  /** Donde va el lienzo. */
  host: HTMLElement;
  chips: HTMLElement;
  actions: HTMLElement;
  tip: HTMLElement;
  classes: { chip: string; chipTitle: string; chipSubtitle: string };
}

/** Lo que se ve ahora, para guardarlo como imagen. */
export interface PanelShot {
  picture: HTMLCanvasElement;
  scale: number;
  width: number;
  height: number;
  night: boolean;
  chips: ReturnType<ChipLayer["shown"]>;
}

const FOV = 26;
/** Pose de entrada: un poco desde arriba y desde la derecha, para que se vea el relieve. */
const HOME = { wide: { yaw: 0.36, pitch: 0.2 }, narrow: { yaw: 0.24, pitch: 0.13 } } as const;
const NARROW_PX = 640;
/** Hasta dónde se gira: el cuadro va en una pared. */
const LIMITS = { yaw: 1.12, pitchMin: -0.45, pitchMax: 0.98 } as const;
/** Con el dedo, por debajo de estos píxeles por milímetro el primer toque acerca. */
const TOUCH_SCALE = 2;
/** Escala a la que se acerca ese toque. */
const CLOSE_SCALE = 3;
const TAP_MOVE_PX = 7;
const TAP_TIME_MS = 450;
const ORBIT_SPEED = 0.62;
const KEY_ZOOM = 1.35;
const FLY_MS = 620;

/** Giro de la palanca: subida, bajada y a medias cuando ha saltado. */
const LEVER = { up: -0.55, down: 0.6, tripped: 0.2 } as const;
/** Eje de la palanca, algo por detrás del frontal. */
const LEVER_AXIS_Z = MM.nose - 4;
/** Lo que tardan en abrirse la puerta y la tapa. */
const STAGE_S = 0.52;
/** Cable nuevo: lo que tarda en dibujarse y lo que espera cada uno al anterior. */
const DRAW_S = 0.34;
/** Lo que laten un fallo o el cable de la guía si nadie toca nada: después se quedan fijos y no gastan batería. */
const PULSE_MS = 30_000;
/** Lo que se espera a que el navegador devuelva el 3D: en el móvil lo quita al cambiar de aplicación. */
const LOST_MS = 4_000;
const DRAW_STEP_S = 0.016;
const DRAW_MAX_DELAY_S = 0.64;
/** Cuánto se apaga un cable: sin servicio, y cuando se resaltan otros. */
const DIM = { idle: 0.5, others: 0.86 } as const;

const STAGE_OF: Record<PanelView, number> = { puerta: 0, tapa: 1, abierto: 2 };

/** Pared, fondo e interior de la caja, de día y de noche. Hacia el último se apagan los cables. */
const WALL = {
  day: { near: new THREE.Color("#eff1eb"), far: new THREE.Color("#dadcd5"), inside: new THREE.Color("#e3e6df") },
  night: { near: new THREE.Color("#2a312d"), far: new THREE.Color("#0b0e0d"), inside: new THREE.Color("#c6cac3") },
} as const;

const clamp = THREE.MathUtils.clamp;
const unitPoint = (point: Point3) => new THREE.Vector3(point[0] * UNIT, point[1] * UNIT, point[2] * UNIT);

interface LeverGroup {
  mesh: THREE.InstancedMesh;
  shadow: THREE.InstancedMesh;
  spots: LeverSpot[];
}

/** Cómo se ve un cable ahora y hacia dónde va. */
interface WireLook {
  key: string;
  progress: number;
  delay: number;
  dim: number;
  high: number;
  flash: boolean;
}

/** Todo lo que se monta para un cuadro concreto. */
interface Content {
  built: Panel3D;
  scene: Scene3D;
  controls: Controls;
  group: THREE.Group;
  shadow: THREE.Group;
  prints: Prints;
  cover: { group: THREE.Group; materials: THREE.ShaderMaterial[]; shadow: THREE.Mesh };
  door: { group: THREE.Group; materials: THREE.ShaderMaterial[]; shadow: THREE.Mesh };
  levers: LeverGroup[];
  tests: THREE.InstancedMesh | null;
  pushes: { mesh: THREE.InstancedMesh; ids: string[] } | null;
  screws: { mesh: THREE.InstancedMesh; ids: string[]; live: THREE.InstancedBufferAttribute };
  pilots: { mesh: THREE.InstancedMesh; ids: string[]; glow: THREE.InstancedBufferAttribute } | null;
  loads: Array<{ mesh: THREE.InstancedMesh; ids: string[]; glow: THREE.InstancedBufferAttribute }>;
  halos: { mesh: THREE.Mesh; ids: string[]; glow: THREE.InstancedBufferAttribute };
  dispose: Array<{ dispose(): void }>;
}

interface Drag {
  id: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  time: number;
  mode: "orbit" | "pan";
  pivot: THREE.Vector3;
  rate: number;
  samples: GestureSample[];
}

interface TwoFinger {
  gap: number;
  angle: number;
  cx: number;
  cy: number;
  pivot: THREE.Vector3;
  twist: number;
  turned: number;
  twisting: boolean;
}

const QUAD = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];

/** Rectángulos sueltos que siempre miran a la cámara, uno por cada punto. */
function spotGeometry(count: number, attributes: Record<string, number>): { geometry: THREE.InstancedBufferGeometry; attributes: Record<string, THREE.InstancedBufferAttribute> } {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(QUAD, 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const made: Record<string, THREE.InstancedBufferAttribute> = {};
  for (const [name, size] of Object.entries(attributes)) {
    made[name] = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, count) * size), size);
    made[name].setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, made[name]);
  }
  geometry.instanceCount = count;
  return { geometry, attributes: made };
}

const MAX_RINGS = 12;

export class PanelEngine {
  private renderer: THREE.WebGLRenderer | null = null;
  private quality: RenderQuality | null = null;
  private readonly rig = new CameraRig();
  private readonly shared = createShared();
  private readonly world = new THREE.Scene();
  private readonly shadowWorld = new THREE.Scene();
  private readonly shadowCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  private shadowTarget: THREE.WebGLRenderTarget | null = null;
  private shadowDirty = true;

  private dom: PanelDom | null = null;
  private props: PanelProps | null = null;
  private events: PanelEvents | null = null;
  private content: Content | null = null;
  private chips: ChipLayer | null = null;
  private actions: ActionLayer | null = null;
  private detach: () => void = () => {};

  // ----- Materiales y piezas que valen para cualquier cuadro -----
  private readonly wireData: THREE.IUniform<THREE.DataTexture | null> = { value: null };
  private readonly backdrop: THREE.IUniform<THREE.Color> = { value: new THREE.Color() };
  private readonly grow: THREE.IUniform<number> = { value: 0.001 };
  private wall: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> | null = null;
  private wireMeshes: { main: THREE.Mesh; ink: THREE.Mesh; fluor: THREE.Mesh; shadow: THREE.Mesh } | null = null;
  private ghost: { edge: THREE.Mesh; core: THREE.Mesh; key: string } | null = null;
  /** Los cables y el que se propone: con la tapa puesta no se ven, y no se dibujan. */
  private readonly wiring = new THREE.Group();
  private rings: { mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>; spot: THREE.InstancedBufferAttribute; look: THREE.InstancedBufferAttribute } | null = null;

  // ----- Estado de lo que se mueve -----
  private wireLooks: WireLook[] = [];
  private strands: Strand[] = [];
  /** Por cada cable puesto, su eje; `null` si no se ha podido trazar. */
  private wirePaths: Array<{ points: readonly Point3[]; radius: number; strand: number } | null> = [];
  private leverAngles = new Map<string, number>();
  private pressedTests = new Map<string, number>();
  private pushDepth = new Map<string, number>();
  private glows = new Map<string, number>();
  private stage = 2;
  private night = 0;
  private nightTarget = 0;
  private hovered: Target | null = null;
  private hoverAt = { x: 0, y: 0 };
  private focused: string | null = null;

  // ----- Cámara y gestos -----
  private front = false;
  private whole = true;
  private reported = "";
  private pointers = new Map<number, { x: number; y: number; type: string }>();
  private drag: Drag | null = null;
  private twoFinger: TwoFinger | null = null;
  private wheelZoom: { factor: number; point: THREE.Vector3; left: number } | null = null;
  private pivot = new THREE.Vector3();
  private hoverFrame = 0;

  // ----- Dibujo -----
  private frame = 0;
  private lastTime = 0;
  private visible = true;
  private slow = 0;
  private coarse = false;
  private actionsStale = true;
  private draws = 0;
  private reducedMotion = false;

  // -------------------------------------------------------------------------
  // Montar y desmontar
  // -------------------------------------------------------------------------

  /** Engancha el motor a la página. Lanza un error si el navegador no puede dibujar en 3D. */
  mount(dom: PanelDom, props: PanelProps, events: PanelEvents) {
    if (!this.renderer) this.createRenderer();
    const renderer = this.renderer!;
    this.dom = dom;
    this.events = events;
    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    dom.host.append(renderer.domElement);
    dom.root.dataset.quality = this.quality!.name;
    this.chips = new ChipLayer(dom.chips, { chip: dom.classes.chip, title: dom.classes.chipTitle, subtitle: dom.classes.chipSubtitle });
    this.actions = new ActionLayer(dom.actions, (key) => {
      this.focused = key;
      this.updateRings();
      this.invalidate();
    });
    this.nightTarget = document.documentElement.dataset.theme === "dark" ? 1 : 0;
    this.night = this.nightTarget;
    this.stage = STAGE_OF[props.view];
    this.measure();
    this.props = null;
    this.update(props);
    this.home(false, 0);

    const resize = new ResizeObserver(() => {
      if (!this.measure()) return;
      if (this.whole) this.home(this.front, 0);
      this.renderNow();
    });
    resize.observe(dom.host);
    const theme = new MutationObserver(() => {
      this.nightTarget = document.documentElement.dataset.theme === "dark" ? 1 : 0;
      this.invalidate();
    });
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const seen = new IntersectionObserver((entries) => {
      this.visible = entries[entries.length - 1].isIntersecting;
      if (this.visible) this.invalidate();
    });
    seen.observe(dom.root);
    // Los rótulos se pintan con la letra de la web: si aún no estaba, se repiten
    let alive = true;
    if (document.fonts && document.fonts.status !== "loaded")
      void document.fonts.ready.then(() => {
        if (alive && this.dom === dom && this.props) this.rebuildPrints();
      });
    const detachEvents = this.attachEvents();
    this.detach = () => {
      alive = false;
      resize.disconnect();
      theme.disconnect();
      seen.disconnect();
      detachEvents();
    };
    this.renderNow();
    dom.root.dataset.ready = "true";
  }

  unmount(dom: PanelDom) {
    if (this.dom !== dom) return;
    this.detach();
    this.detach = () => {};
    if (this.frame) cancelAnimationFrame(this.frame);
    if (this.hoverFrame) cancelAnimationFrame(this.hoverFrame);
    window.clearTimeout(this.pulseTimer);
    this.pulseKey = "";
    this.frame = 0;
    this.hoverFrame = 0;
    this.rig.stopFlight();
    this.rig.stopInertia();
    this.pointers.clear();
    this.drag = null;
    this.twoFinger = null;
    this.wheelZoom = null;
    this.hovered = null;
    this.focused = null;
    this.chips?.clear();
    this.actions?.clear();
    this.chips = null;
    this.actions = null;
    this.renderer?.domElement.remove();
    this.dom = null;
    this.events = null;
    this.reported = "";
  }

  private createRenderer() {
    const quality = chooseRenderQuality();
    const renderer = new THREE.WebGLRenderer({ antialias: quality.antialias, alpha: false, stencil: false, powerPreference: "high-performance" });
    renderer.autoClear = true;
    renderer.info.autoReset = true;
    const canvas = renderer.domElement;
    canvas.style.display = "block";
    canvas.setAttribute("aria-hidden", "true");
    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      this.waitForContext();
    });
    canvas.addEventListener("webglcontextrestored", () => {
      window.clearTimeout(this.lostTimer);
      this.shadowDirty = true;
      this.renderNow();
    });
    this.renderer = renderer;
    this.quality = quality;
    const fewTaps = quality.name === "ligera";

    this.wall = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), wallMaterial(this.shared, { fewTaps }));
    this.wall.frustumCulled = false;
    this.wall.renderOrder = -1;
    this.world.add(this.wall);

    const empty = new THREE.BufferGeometry();
    const wires = (material: THREE.Material, order = 0) => {
      const mesh = new THREE.Mesh(empty, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      return mesh;
    };
    this.wireMeshes = {
      main: wires(wireMaterial(this.shared, this.wireData, this.backdrop, TIP_LENGTH, { fewTaps })),
      ink: wires(wireHull(this.wireData, BRAND.ink, this.grow, 0.032)),
      fluor: wires(wireHull(this.wireData, BRAND.fluor, this.grow, 0.021)),
      shadow: wires(wireDepth(this.wireData)),
    };
    this.wiring.add(this.wireMeshes.ink, this.wireMeshes.fluor, this.wireMeshes.main);
    this.shadowWorld.add(this.wireMeshes.shadow);
    this.ghost = { edge: wires(ghostMaterial(this.shared, true)), core: wires(ghostMaterial(this.shared, false)), key: "" };
    this.ghost.edge.visible = this.ghost.core.visible = false;
    this.wiring.add(this.ghost.edge, this.ghost.core);
    this.world.add(this.wiring);

    const { geometry, attributes } = spotGeometry(MAX_RINGS, { aSpot: 4, aLook: 4 });
    const mesh = new THREE.Mesh(geometry, ringMaterial(this.shared));
    mesh.frustumCulled = false;
    mesh.renderOrder = 30;
    this.world.add(mesh);
    this.rings = { mesh, spot: attributes.aSpot, look: attributes.aLook };
  }

  /** Si el 3D no vuelve solo, se sigue en el esquema; al pedirlo otra vez se empieza de cero. */
  private waitForContext() {
    window.clearTimeout(this.lostTimer);
    this.lostTimer = window.setTimeout(() => {
      if (document.hidden) {
        this.waitForContext();
        return;
      }
      if (engine === this) engine = null;
      this.events?.onLost();
    }, LOST_MS);
  }
  private lostTimer = 0;

  /** Mide el hueco. Devuelve si ha cambiado. */
  private measure(): boolean {
    const { dom, renderer, rig, quality } = this;
    if (!dom || !renderer || !quality) return false;
    const width = Math.max(1, dom.host.clientWidth);
    const height = Math.max(1, dom.host.clientHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, quality.maxPixelRatio) * (this.coarse ? 0.66 : 1);
    const changed = rig.width !== width || rig.height !== height || Math.abs(renderer.getPixelRatio() - ratio) > 1e-3;
    if (!changed) return false;
    rig.width = width;
    rig.height = height;
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    renderer.domElement.style.width = `${width}px`;
    renderer.domElement.style.height = `${height}px`;
    this.actionsStale = true;
    return true;
  }

  // -------------------------------------------------------------------------
  // Cambios que llegan de la página
  // -------------------------------------------------------------------------

  update(next: PanelProps) {
    const before = this.props;
    this.props = next;
    const rebuilt = !before || before.panel !== next.panel || before.extras !== next.extras || before.breakerModules !== next.breakerModules;
    if (rebuilt) {
      const size = this.content && [this.content.scene.box.width, this.content.scene.box.height].join();
      this.rebuild();
      const { width, height } = this.content!.scene.box;
      if (before && size !== [width, height].join()) this.home(this.front, this.reducedMotion ? 0 : FLY_MS);
    } else if (before.name !== next.name) this.rebuildPrints();
    if (rebuilt || before.wires !== next.wires) this.rebuildWires(before && !rebuilt ? before : null);
    if (rebuilt || before.states !== next.states || before.sim !== next.sim) this.updateState(rebuilt);
    if (rebuilt || before.guide !== next.guide || before.selected !== next.selected || before.wires !== next.wires) this.updateGhost();
    const pulse = [[...next.flash].map(wireKey).join(), next.guide && wireKey(next.guide), next.selected].join("|");
    if (pulse !== this.pulseKey) {
      this.pulseKey = pulse;
      this.wake();
    }
    this.updateActions();
    this.updateRings();
    if (this.dom) {
      const { dataset } = this.dom.root;
      dataset.view = next.view;
      dataset.wires = String(this.wirePaths.filter(Boolean).length);
      dataset.selected = next.selected ?? "";
      dataset.devices = String(this.content!.scene.devices.length);
    }
    this.invalidate();
  }

  private rebuild() {
    const { props, renderer, quality } = this;
    if (!props || !renderer || !quality) return;
    if (this.content) {
      this.world.remove(this.content.group);
      this.shadowWorld.remove(this.content.shadow);
      for (const item of this.content.dispose) item.dispose();
    }
    this.hovered = null;
    const built = buildPanel3D(props.panel, props.extras, props.breakerModules);
    const { scene } = built;
    const controls = controlsOf(scene);
    const fewTaps = quality.name === "ligera";
    const group = new THREE.Group();
    const shadow = new THREE.Group();
    const dispose: Content["dispose"] = [];
    const keep = <T extends { dispose(): void }>(item: T): T => {
      dispose.push(item);
      return item;
    };
    const plain = keep(solidMaterial(this.shared, { fewTaps }));
    const depth = keep(solidDepth());
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, order = 0, casts = false) => {
      const mesh = new THREE.Mesh(keep(geometry), material);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      group.add(mesh);
      if (casts) {
        const twin = new THREE.Mesh(geometry, depth);
        twin.frustumCulled = false;
        shadow.add(twin);
      }
      return mesh;
    };
    const instanced = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number) => {
      const mesh = new THREE.InstancedMesh(keep(geometry), material, count);
      mesh.frustumCulled = false;
      keep(mesh);
      group.add(mesh);
      return mesh;
    };
    const at = new THREE.Matrix4();
    const place = (mesh: THREE.InstancedMesh, spots: ReadonlyArray<readonly [number, number, number]>) => {
      spots.forEach(([x, y, z], index) => mesh.setMatrixAt(index, at.makeTranslation(x * UNIT, y * UNIT, z * UNIT)));
      mesh.instanceMatrix.needsUpdate = true;
    };

    const large = scene.box.width > 420 || scene.rows.length > 2;
    add(buildBody(scene, quality.name === "normal" ? 20 : 14), plain, 0, true);

    // Palancas, una malla por forma
    const levers: LeverGroup[] = [];
    for (const shape of ["single", "double", "small"] as const) {
      const spots = controls.levers.filter((spot) => spot.shape === shape);
      if (spots.length === 0) continue;
      const geometry = leverGeometry(shape);
      const mesh = instanced(geometry, plain, spots.length);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(spots.length * 3), 3);
      const twin = new THREE.InstancedMesh(geometry, depth, spots.length);
      twin.frustumCulled = false;
      twin.instanceMatrix = mesh.instanceMatrix;
      shadow.add(twin);
      levers.push({ mesh, shadow: twin, spots });
    }
    let tests: Content["tests"] = null;
    if (controls.tests.length) {
      tests = instanced(testGeometry(), plain, controls.tests.length);
      tests.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }
    if (controls.dials.length) {
      const dials = instanced(dialGeometry(), plain, controls.dials.length);
      place(dials, controls.dials.map(({ x, y }) => [x, y, MM.nose] as const));
    }

    // Tornillos de los aparatos y de la pletina
    const screwed = Object.values(scene.terminals).filter((terminal) => terminal.kind === "device" || terminal.kind === "bar");
    const screwShape = screwGeometry();
    const live = new THREE.InstancedBufferAttribute(new Float32Array(screwed.length), 1);
    screwShape.setAttribute("aLive", live);
    const screws = { mesh: instanced(screwShape, keep(solidMaterial(this.shared, { screws: true, fewTaps })), screwed.length), ids: screwed.map((terminal) => terminal.id), live };
    place(screws.mesh, screwed.map((terminal) => terminal.face));

    const glowing = keep(solidMaterial(this.shared, { glows: true, fewTaps }));
    const glowGroup = (geometry: THREE.BufferGeometry, ids: string[], spots: ReadonlyArray<readonly [number, number, number]>) => {
      const glow = new THREE.InstancedBufferAttribute(new Float32Array(ids.length), 1);
      glow.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute("aGlow", glow);
      const mesh = instanced(geometry, glowing, ids.length);
      place(mesh, spots);
      return { mesh, ids, glow };
    };
    const pilots = controls.pilots.length
      ? glowGroup(
          pilotGeometry(),
          controls.pilots.map((spot) => spot.device.device.id),
          controls.pilots.map(({ x, y }) => [x, y, MM.nose] as const),
        )
      : null;
    const plateFront = TUBE_Z + PLATE.depth / 2;
    const loads: Content["loads"] = [];
    for (const shape of ["light", "socket"] as const) {
      const mine = scene.outlets.filter((outlet) => loadShape(outlet) === shape);
      if (mine.length)
        loads.push(
          glowGroup(
            loadGeometry(shape),
            mine.map((outlet) => outlet.id),
            mine.map((outlet) => [outlet.x, PLATE.y, plateFront] as const),
          ),
        );
    }
    const pushed = scene.outlets.filter((outlet) => outlet.kind === "push");
    const pushes = pushed.length ? { mesh: instanced(pushGeometry(), plain, pushed.length), ids: pushed.map((outlet) => outlet.id) } : null;
    pushes?.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    // Resplandor de lo que tiene tensión
    const shining = scene.outlets.filter((outlet) => outlet.kind !== "push");
    const spots = spotGeometry(shining.length, { aSpot: 4, aGlow: 1 });
    shining.forEach((outlet, index) => spots.attributes.aSpot.setXYZW(index, outlet.x * UNIT, PLATE.y * UNIT, (plateFront + 4) * UNIT, 0.2));
    const haloMesh = add(spots.geometry, keep(haloMaterial()), 2);

    // Rótulos
    const prints = this.makePrints(scene);
    keep(prints.texture);
    const decals = keep(decalMaterial(this.shared, prints.texture, { fewTaps }));
    add(prints.devices, decals, 3);

    // Tapa
    const coverGroup = new THREE.Group();
    const coverMaterials = [keep(solidMaterial(this.shared, { fewTaps, fades: true })), keep(decalMaterial(this.shared, prints.texture, { fewTaps }))];
    const coverShape = keep(buildCover(scene));
    [coverShape, keep(prints.cover)].forEach((geometry, index) => {
      const mesh = new THREE.Mesh(geometry, coverMaterials[index]);
      mesh.frustumCulled = false;
      mesh.renderOrder = 6 + index;
      coverGroup.add(mesh);
    });
    group.add(coverGroup);
    const coverShadow = new THREE.Mesh(coverShape, depth);
    coverShadow.frustumCulled = false;
    shadow.add(coverShadow);

    // Puerta, con la bisagra a la izquierda
    const door = buildDoor(scene);
    const doorGroup = new THREE.Group();
    const doorMaterials = [keep(solidMaterial(this.shared, { fewTaps, fades: true })), keep(glassMaterial(this.shared))];
    [keep(door.frame), keep(door.glass)].forEach((geometry, index) => {
      const mesh = new THREE.Mesh(geometry, doorMaterials[index]);
      mesh.frustumCulled = false;
      mesh.renderOrder = 9 - index;
      doorGroup.add(mesh);
    });
    doorGroup.position.x = door.hinge * UNIT;
    group.add(doorGroup);
    const doorShadow = new THREE.Mesh(door.frame, depth);
    doorShadow.frustumCulled = false;
    doorShadow.position.x = door.hinge * UNIT;
    shadow.add(doorShadow);

    this.world.add(group);
    this.shadowWorld.add(shadow);
    this.content = {
      built,
      scene,
      controls,
      group,
      shadow,
      prints,
      cover: { group: coverGroup, materials: coverMaterials, shadow: coverShadow },
      door: { group: doorGroup, materials: doorMaterials, shadow: doorShadow },
      levers,
      tests,
      pushes,
      screws,
      pilots,
      loads,
      halos: { mesh: haloMesh, ids: shining.map((outlet) => outlet.id), glow: spots.attributes.aGlow },
      dispose,
    };
    this.frameWorld(large);
    this.placeStage();
  }

  /** Pared, sombra y topes de la cámara, a la medida de la caja. */
  private frameWorld(large: boolean) {
    const { scene } = this.content!;
    const { box } = scene;
    const { wall } = MM;
    const center = new THREE.Vector3(0, ((box.top + box.bottom) / 2) * UNIT, 0.45);
    this.rig.sceneCenter.copy(center);
    this.rig.sceneRadius = (Math.hypot(box.width, box.height) / 2 + 60) * UNIT;
    this.rig.minDistance = 0.9;
    this.pivot.copy(center);

    const mesh = this.wall!;
    mesh.geometry.dispose();
    mesh.geometry = new THREE.PlaneGeometry(120, 120);
    mesh.geometry.translate(center.x, center.y, 0);
    mesh.material.uniforms.uCenter.value.set(0, center.y);
    mesh.material.uniforms.uHalf.value.set(((box.right - box.left) / 2 + wall) * UNIT, ((box.top - box.bottom) / 2 + wall) * UNIT);

    this.shared.uSpot.value.set(-0.2 * box.width * UNIT, (box.bottom + (box.top - box.bottom) * 0.78) * UNIT, 1 / (Math.hypot(box.width, box.height) * 0.72 * UNIT));

    // La luz ve la caja entera, con sus tubos y la tapa a medio quitar
    const size = large && this.quality!.name !== "ligera" ? 2048 : 1024;
    if (this.shadowTarget?.width !== size) {
      this.shadowTarget?.depthTexture?.dispose();
      this.shadowTarget?.dispose();
      const map = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
      map.compareFunction = THREE.LessEqualCompare;
      map.magFilter = THREE.LinearFilter;
      map.minFilter = THREE.LinearFilter;
      this.shadowTarget = new THREE.WebGLRenderTarget(size, size, { depthBuffer: true, stencilBuffer: false, generateMipmaps: false, format: THREE.RedFormat, depthTexture: map });
      this.shared.uShadowMap.value = map;
      this.shared.uShadowTexel.value.set(1 / size, 1 / size);
    }
    const camera = this.shadowCamera;
    camera.position.copy(center).addScaledVector(KEY_DIRECTION, 20);
    camera.up.set(0, 1, 0);
    camera.lookAt(center);
    camera.updateMatrixWorld(true);
    const toLight = camera.matrixWorldInverse;
    const seen = new THREE.Box3();
    for (const x of [box.left - 24, box.right + 24]) for (const y of [PLATE.y - 14, box.top + 60]) for (const z of [0, 130]) seen.expandByPoint(new THREE.Vector3(x * UNIT, y * UNIT, z * UNIT).applyMatrix4(toLight));
    camera.left = seen.min.x;
    camera.right = seen.max.x;
    camera.bottom = seen.min.y;
    camera.top = seen.max.y;
    camera.near = -seen.max.z - 0.5;
    camera.far = -seen.min.z + 0.5;
    camera.updateProjectionMatrix();
    this.shared.uShadowMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(camera.projectionMatrix).multiply(toLight);
    this.shadowDirty = true;
  }

  private makePrints(scene: Scene3D): Prints {
    const renderer = this.renderer!;
    const normal = this.quality!.name !== "ligera";
    return buildPrints(scene, this.props!.panel, this.props!.name, normal ? 5_200_000 : 2_600_000, Math.min(normal ? 8 : 2, renderer.capabilities.getMaxAnisotropy()));
  }

  /** Vuelve a pintar los rótulos (otro nombre, o la letra de la web ya cargada). */
  private rebuildPrints() {
    const { content } = this;
    if (!content) return;
    const prints = this.makePrints(content.scene);
    content.group.traverse((item) => {
      if (!(item instanceof THREE.Mesh)) return;
      const material = item.material as THREE.ShaderMaterial;
      if (material.uniforms?.uMap?.value === content.prints.texture) material.uniforms.uMap.value = prints.texture;
      if (item.geometry === content.prints.devices) item.geometry = prints.devices;
      if (item.geometry === content.prints.cover) item.geometry = prints.cover;
    });
    content.prints.texture.dispose();
    content.prints.devices.dispose();
    content.prints.cover.dispose();
    content.prints = prints;
    content.dispose.push(prints.texture, prints.devices, prints.cover);
    this.invalidate();
  }

  // ----- Cables -----

  private rebuildWires(before: PanelProps | null) {
    const { content, props, wireMeshes } = this;
    if (!content || !props || !wireMeshes) return;
    const { scene, built } = content;
    const routes = built.route(props.wires);
    const known = new Map(this.wireLooks.map((look) => [look.key, look]));
    const strands: Strand[] = [];
    const looks: WireLook[] = [];
    const used = new Set<string>();
    const steps = this.quality!.name === "normal" ? 7 : 5;
    this.wirePaths = props.wires.map((wire, index) => {
      const route = routes[index];
      if (!route) return null;
      const strand = strandOf(scene, wire, route, steps);
      used.add(wire.a).add(wire.b);
      strands.push(strand);
      const key = wireKey(wire);
      const old = known.get(key);
      const fresh = before !== null && !old && index >= props.burst && !this.reducedMotion;
      looks.push(old ? { ...old, flash: false } : { key, progress: fresh ? 0 : 1, delay: fresh ? Math.min((index - props.burst) * DRAW_STEP_S, DRAW_MAX_DELAY_S) : 0, dim: 0, high: 0, flash: false });
      return { points: strand.points, radius: strand.radius, strand: strands.length - 1 };
    });
    // Los conductores que esperan en los tubos: los de las bornas sin cable
    for (const terminal of Object.values(scene.terminals)) {
      if ((terminal.kind !== "outlet" && terminal.kind !== "arrival") || used.has(terminal.id)) continue;
      strands.push(waitingStrand(scene, terminal, terminal.kind === "arrival" && terminal.role !== "PE" ? 2.8 : 1.75));
      looks.push({ key: `~${terminal.id}`, progress: 1, delay: 0, dim: 0, high: 0, flash: false });
    }
    const { geometry, looks: data } = buildWires(strands, this.quality!.name === "normal" ? 10 : 8);
    for (const mesh of [wireMeshes.main, wireMeshes.ink, wireMeshes.fluor, wireMeshes.shadow]) {
      if (mesh === wireMeshes.main) mesh.geometry.dispose();
      mesh.geometry = geometry;
    }
    const count = Math.max(1, strands.length);
    const pixels = new Float32Array(count * 8);
    pixels.set(data, count * 4);
    this.wireData.value?.dispose();
    const texture = new THREE.DataTexture(pixels, count, 2, THREE.RGBAFormat, THREE.FloatType);
    texture.needsUpdate = true;
    this.wireData.value = texture;
    this.strands = strands;
    this.wireLooks = looks;
    this.stepWires(0, true);
    this.shadowDirty = true;
    this.actionsStale = true;
  }

  /** Cómo tiene que acabar cada cable: lo apagado y lo resaltado. */
  private wireGoal(index: number): { dim: number; high: number } {
    const { props } = this;
    const { sim, wires, lit, selectedWire } = props!;
    const wire = wires[index];
    const net = sim.nets.find(wire.a);
    const inService = (sim.L !== null && net === sim.L) || (sim.N !== null && net === sim.N) || (sim.PE !== null && net === sim.PE);
    const high = selectedWire === index || lit?.has(index) ? 1 : this.hovered?.kind === "wire" && this.hovered.index === index ? 0.75 : 0;
    if (high) return { dim: inService ? 0 : DIM.idle * 0.5, high };
    return { dim: lit ? DIM.others : inService ? 0 : DIM.idle, high: 0 };
  }

  /** Avanza el dibujo de los cables. Devuelve si queda algo por mover. */
  private stepWires(dt: number, jump = false): boolean {
    const texture = this.wireData.value;
    const { props } = this;
    if (!texture || !props) return false;
    const pixels = texture.image.data as Float32Array;
    const ease = jump || this.reducedMotion ? 1 : 1 - Math.exp(-dt / 0.07);
    let moving = false;
    let changed = jump;
    const blink = props.flash.size > 0 ? (!this.pulsing() ? 1 : Math.round((Math.sin(this.shared.uTime.value * Math.PI * 4) + 1) / 2)) : 0;
    const apply = (look: WireLook, strand: number, goal: { dim: number; high: number }, flash: boolean) => {
      if (look.progress < 1) {
        if (look.delay > 0) look.delay -= dt;
        else {
          look.progress = Math.min(1, look.progress + dt / DRAW_S);
          this.shadowDirty = true;
        }
        moving = true;
      }
      for (const name of ["dim", "high"] as const) {
        const gap = goal[name] - look[name];
        look[name] = Math.abs(gap) < 0.01 ? goal[name] : look[name] + gap * ease;
        if (look[name] !== goal[name]) moving = true;
      }
      // Sale deprisa y llega despacio
      const drawn = 1 - Math.pow(1 - look.progress, 2.2);
      const values = [drawn, look.dim, look.high, flash ? blink : 0];
      values.forEach((value, channel) => {
        const at = strand * 4 + channel;
        if (pixels[at] === value) return;
        pixels[at] = value;
        changed = true;
      });
    };
    let strand = 0;
    this.wirePaths.forEach((path, index) => {
      if (!path) return;
      apply(this.wireLooks[path.strand], path.strand, this.wireGoal(index), props.flash.has(props.wires[index]));
      strand = path.strand + 1;
    });
    // Los que esperan, a medio tono: están sin conectar
    const waiting = { dim: props.lit ? DIM.others : 0, high: 0 };
    for (; strand < this.wireLooks.length; strand++) apply(this.wireLooks[strand], strand, waiting, false);
    if (changed) texture.needsUpdate = true;
    const anyHigh = this.wireLooks.some((look) => look.high > 0.01);
    this.wireMeshes!.ink.visible = this.wireMeshes!.fluor.visible = anyHigh;
    return moving;
  }

  // ----- Palancas, tensión y mandos -----

  private updateState(jump: boolean) {
    const { content, props } = this;
    if (!content || !props) return;
    const { sim, states } = props;
    let live = 0;
    content.screws.ids.forEach((id, index) => {
      const on = isLive(sim, id) ? 1 : 0;
      live += on;
      content.screws.live.setX(index, on);
    });
    content.screws.live.needsUpdate = true;
    if (this.dom) this.dom.root.dataset.live = String(live);
    if (jump) {
      this.leverAngles.clear();
      this.glows.clear();
      this.pushDepth.clear();
    }
    this.stepState(0, jump);
    void states;
  }

  private leverGoal(spot: LeverSpot): number {
    const { states } = this.props!;
    const state = states[spot.device.device.id];
    if (isOn(spot.device.device, state)) return LEVER.up;
    return state?.trip ? LEVER.tripped : LEVER.down;
  }

  /** Avanza palancas, botones y luces. Devuelve si queda algo por mover. */
  private stepState(dt: number, jump = false): boolean {
    const { content, props } = this;
    if (!content || !props) return false;
    const { sim, states } = props;
    const snap = jump || this.reducedMotion;
    let moving = false;
    const matrix = new THREE.Matrix4();
    const turn = new THREE.Matrix4();
    const [black, orange] = [new THREE.Color(FINISH.lever.color), new THREE.Color(FINISH.trip.color)];
    for (const { mesh, spots } of content.levers) {
      let changed = false;
      spots.forEach((spot, index) => {
        const { id } = spot.device.device;
        const goal = this.leverGoal(spot);
        const now = this.leverAngles.get(id);
        let angle = now ?? goal;
        if (snap || now === undefined) angle = goal;
        else if (angle !== goal) {
          // Un golpe seco, como el muelle de verdad
          const step = dt / 0.045;
          angle = Math.abs(goal - angle) < 0.02 ? goal : angle + (goal - angle) * (1 - Math.exp(-step));
          moving = true;
        }
        if (now === angle && !jump) return;
        this.leverAngles.set(id, angle);
        matrix.makeTranslation(spot.x * UNIT, spot.y * UNIT, LEVER_AXIS_Z * UNIT).multiply(turn.makeRotationX(angle));
        mesh.setMatrixAt(index, matrix);
        mesh.setColorAt(index, states[id]?.trip && !isOn(spot.device.device, states[id]) ? orange : black);
        changed = true;
      });
      if (!changed) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this.shadowDirty = true;
    }
    // El botón T se hunde un momento
    if (content.tests) {
      content.controls.tests.forEach((spot, index) => {
        const { id } = spot.device.device;
        const left = Math.max(0, (this.pressedTests.get(id) ?? 0) - dt);
        if (left > 0) {
          this.pressedTests.set(id, left);
          moving = true;
        } else this.pressedTests.delete(id);
        content.tests!.setMatrixAt(index, matrix.makeTranslation(spot.x * UNIT, spot.y * UNIT, (MM.nose - (left > 0 ? 1.9 : 0)) * UNIT));
      });
      content.tests.instanceMatrix.needsUpdate = true;
    }
    if (content.pushes) {
      content.pushes.ids.forEach((id, index) => {
        const goal = states[id]?.pressed ? 1 : 0;
        const now = this.pushDepth.get(id) ?? 0;
        const depth = snap || Math.abs(goal - now) < 0.03 ? goal : now + (goal - now) * (1 - Math.exp(-dt / 0.03));
        if (depth !== goal) moving = true;
        this.pushDepth.set(id, depth);
        const outlet = content.scene.outlets.find((item) => item.id === id)!;
        content.pushes!.mesh.setMatrixAt(index, matrix.makeTranslation(outlet.x * UNIT, PLATE.y * UNIT, (TUBE_Z + PLATE.depth / 2 - depth * 1.3) * UNIT));
      });
      content.pushes.mesh.instanceMatrix.needsUpdate = true;
    }
    // Lo que luce
    const shine = (id: string, on: boolean): number => {
      const goal = on ? 1 : 0;
      const now = this.glows.get(id) ?? (snap ? goal : 0);
      const glow = snap || Math.abs(goal - now) < 0.02 ? goal : now + (goal - now) * (1 - Math.exp(-dt / 0.06));
      if (glow !== goal) moving = true;
      this.glows.set(id, glow);
      return glow;
    };
    if (content.pilots) {
      content.pilots.ids.forEach((id, index) => {
        const device = props.panel.devices.find((item) => item.id === id)!;
        const on = device.kind === "mint" ? states[id]?.run === true : device.kind === "tele" ? isOn(device, states[id]) : states[id]?.coil === true;
        content.pilots!.glow.setX(index, shine(id, on));
      });
      content.pilots.glow.needsUpdate = true;
    }
    for (const id of content.halos.ids) shine(id, isPowered(sim, { L: `${id}.L`, N: `${id}.N` }));
    for (const group of [...content.loads, content.halos]) {
      group.ids.forEach((id, index) => group.glow.setX(index, this.glows.get(id) ?? 0));
      group.glow.needsUpdate = true;
    }
    return moving;
  }

  // ----- Puerta y tapa -----

  private stepStage(dt: number): boolean {
    const goal = STAGE_OF[this.props!.view];
    if (this.stage === goal) return false;
    const step = this.reducedMotion ? 2 : dt / STAGE_S;
    this.stage = goal > this.stage ? Math.min(goal, this.stage + step) : Math.max(goal, this.stage - step);
    this.placeStage();
    return this.stage !== goal;
  }

  /** Pone la puerta y la tapa como toca: 0 cerrado, 1 sin puerta y 2 sin tapa. */
  private placeStage() {
    const { content } = this;
    if (!content) return;
    const ease = (t: number) => t * t * (3 - 2 * t);
    const { door, cover } = content;
    const opened = ease(clamp(this.stage, 0, 1));
    const angle = -opened * 1.9;
    door.group.rotation.y = angle;
    door.shadow.rotation.y = angle;
    const doorLook = 1 - clamp((opened - 0.35) / 0.65, 0, 1);
    door.group.visible = doorLook > 0.004;
    door.shadow.visible = doorLook > 0.5;
    for (const material of door.materials) material.uniforms.uOpacity.value = doorLook;
    const lifted = ease(clamp(this.stage - 1, 0, 1));
    cover.group.position.z = lifted * 0.7;
    cover.shadow.position.z = lifted * 0.7;
    const coverLook = 1 - clamp((lifted - 0.2) / 0.8, 0, 1);
    cover.group.visible = coverLook > 0.004;
    cover.shadow.visible = coverLook > 0.5;
    for (const material of cover.materials) material.uniforms.uOpacity.value = coverLook;
    // Con la tapa puesta, los cables y los tornillos no se ven. Si se dibujaran, alguno asomaría como un punto suelto.
    this.wiring.visible = this.wireMeshes!.shadow.visible = content.screws.mesh.visible = lifted > 0;
    this.shadowDirty = true;
    this.actionsStale = true;
  }

  // ----- Cable que se propone y aros -----

  /** El cable de la guía o, con una borna cogida, el que quedaría al soltar en la que hay bajo el ratón. */
  private proposed(): Wire | null {
    const { props, hovered } = this;
    if (!props) return null;
    if (props.selected && hovered?.kind === "terminal" && hovered.id !== props.selected) return { a: props.selected, b: hovered.id, color: "L" };
    return props.guide;
  }

  private updateGhost() {
    const { content, props, ghost } = this;
    if (!content || !props || !ghost) return;
    const wire = this.proposed();
    const key = wire ? wireKey(wire) : "";
    if (key === ghost.key && key) {
      // El mismo de antes: solo cambia si han cambiado los demás cables
      if (this.ghostWires === props.wires) return;
    }
    ghost.key = key;
    this.ghostWires = props.wires;
    const taken = wire && props.wires.some((other) => wireKey(other) === key);
    const route = wire && !taken ? content.built.route([...props.wires, wire]).at(-1) : null;
    ghost.edge.visible = ghost.core.visible = !!route;
    if (!route || !wire) return;
    const strand = strandOf(content.scene, wire, route, 7);
    const { geometry } = buildWires([{ ...strand, start: "none", end: "none" }], 8);
    ghost.core.geometry.dispose();
    ghost.edge.geometry = geometry;
    ghost.core.geometry = geometry;
  }
  private ghostWires: readonly Wire[] | null = null;

  private updateRings() {
    const { content, props, rings } = this;
    if (!content || !props || !rings) return;
    const spots: Array<{ at: Point3; radius: number; min: number; fill: number; pulse: number; bad?: boolean }> = [];
    const terminal = (id: string, look: { fill: number; pulse: number; min?: number; bad?: boolean }) => {
      const found = content.scene.terminals[id];
      if (found) spots.push({ at: found.face, radius: 5.2, min: look.min ?? 9, fill: look.fill, pulse: look.pulse, bad: look.bad });
    };
    if (props.view === "abierto") {
      // Dónde está el fallo: un cable corto entre dos bornas vecinas casi no se ve
      const faulty = new Set([...props.flash].slice(0, 3).flatMap((wire) => [wire.a, wire.b]));
      for (const id of faulty) terminal(id, { fill: 0.3, pulse: 1, min: 8, bad: true });
      if (props.guide) for (const id of [props.guide.a, props.guide.b]) terminal(id, { fill: 0.2, pulse: 1, min: 8 });
      if (props.selected) terminal(props.selected, { fill: 0.55, pulse: 1, min: 9 });
      if (this.hovered?.kind === "terminal" && this.hovered.id !== props.selected) terminal(this.hovered.id, { fill: 0.3, pulse: 0 });
    }
    if (this.focused) {
      const place = this.pieceAt(this.focused);
      if (place) spots.push({ at: place.point, radius: place.radius, min: 10, fill: 0.15, pulse: 0 });
    }
    for (let index = 0; index < MAX_RINGS; index++) {
      const spot = spots[index];
      if (!spot) {
        rings.look.setXYZW(index, 0, 0, 0, 0);
        continue;
      }
      rings.spot.setXYZW(index, spot.at[0] * UNIT, spot.at[1] * UNIT, (spot.at[2] + 1) * UNIT, spot.radius * UNIT);
      rings.look.setXYZW(index, spot.min, spot.fill, this.reducedMotion ? 0 : spot.pulse, spot.bad ? 2 : 1);
    }
    rings.spot.needsUpdate = true;
    rings.look.needsUpdate = true;
    rings.mesh.visible = spots.length > 0;
  }

  /** Hay algo latiendo: se sigue dibujando aunque nada se mueva. */
  private pulsing(): boolean {
    const { props } = this;
    if (!props || this.reducedMotion || performance.now() > this.pulseUntil) return false;
    return props.flash.size > 0 || this.ghost?.core.visible === true || (props.view === "abierto" && (props.guide !== null || props.selected !== null));
  }

  /** Alguien sigue ahí: los latidos vuelven a contar desde ahora. */
  private wake() {
    this.pulseUntil = performance.now() + PULSE_MS;
    window.clearTimeout(this.pulseTimer);
    // Una imagen más al terminar, con lo que parpadea a la vista
    this.pulseTimer = window.setTimeout(() => this.invalidate(), PULSE_MS + 40);
  }
  private pulseUntil = 0;
  private pulseTimer = 0;
  private pulseKey = "";

  // -------------------------------------------------------------------------
  // Botones y rótulos
  // -------------------------------------------------------------------------

  /** Dónde está y cuánto mide lo que se puede tocar. */
  private pieceAt(key: string): { point: Point3; radius: number } | null {
    const { content } = this;
    if (!content) return null;
    const [kind, id] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
    const { scene, controls } = content;
    if (kind === "terminal") {
      const terminal = scene.terminals[id];
      return terminal ? { point: terminal.face, radius: 5.2 } : null;
    }
    if (kind === "lever") {
      const spot = controls.levers.find((item) => item.device.device.id === id);
      return spot ? { point: [spot.x, spot.y, MM.lever - 4], radius: spot.shape === "double" ? 16 : 11 } : null;
    }
    if (kind === "test") {
      const spot = controls.tests.find((item) => item.device.device.id === id);
      return spot ? { point: [spot.x, spot.y, MM.nose + 3], radius: 6.5 } : null;
    }
    if (kind === "device") {
      const item = scene.devices.find((device) => device.device.id === id);
      return item ? { point: [(item.x0 + item.x1) / 2, item.y + 15.8, MM.nose], radius: 10 } : null;
    }
    const outlet = scene.outlets.find((item) => item.id === id || item.circuit?.id === id);
    return outlet ? { point: [outlet.x, PLATE.y, TUBE_Z + PLATE.depth / 2], radius: 10 } : null;
  }

  private updateActions() {
    const { actions, content, props } = this;
    if (!actions || !content || !props) return;
    const { scene, controls } = content;
    const text = { panel: props.panel, wires: props.wires, states: props.states, sim: props.sim, now: props.now };
    const list: Action[] = [];
    const add = (target: Exclude<Target, { kind: "wire" } | { kind: "door" }>, size: readonly [number, number], pressed?: boolean) =>
      list.push({ key: `${target.kind}:${target.id}`, label: actionLabel(target, text), size, pressed, run: () => this.act(target) });
    const terminals = Object.values(scene.terminals);
    for (const terminal of terminals.filter((item) => item.kind === "arrival")) add({ kind: "terminal", id: terminal.id }, [8, 8], props.selected === terminal.id);
    for (const item of scene.devices) {
      const { id } = item.device;
      add({ kind: "device", id }, [item.x1 - item.x0 - 2, 9]);
      for (const terminal of terminals.filter((other) => other.kind === "device" && other.id.startsWith(`${id}.`))) add({ kind: "terminal", id: terminal.id }, [8, 8], props.selected === terminal.id);
      if (controls.levers.some((spot) => spot.device === item)) add({ kind: "lever", id }, [item.x1 - item.x0 - 2, 20]);
      if (controls.tests.some((spot) => spot.device === item)) add({ kind: "test", id }, [11, 11]);
    }
    for (const terminal of terminals.filter((item) => item.kind === "bar")) add({ kind: "terminal", id: terminal.id }, [8, 8], props.selected === terminal.id);
    for (const outlet of scene.outlets) {
      for (const terminal of terminals.filter((other) => other.kind === "outlet" && other.id.startsWith(`${outlet.id}.`))) add({ kind: "terminal", id: terminal.id }, [6, 6], props.selected === terminal.id);
      if (outlet.kind === "push") add({ kind: "push", id: outlet.id }, [14, 14]);
      else if (outlet.circuit) add({ kind: "outlet", id: outlet.circuit.id }, [16, 16]);
      else add({ kind: "lamp", id: outlet.id }, [16, 16]);
    }
    actions.set(list);
    this.actionsStale = true;
  }

  private placeActions() {
    const { actions, props } = this;
    if (!actions || !props) return;
    this.actionsStale = false;
    actions.place((key) => {
      const kind = key.slice(0, key.indexOf(":"));
      if (kind === "terminal" && props.view !== "abierto") return null;
      if ((kind === "lever" || kind === "test" || kind === "device") && props.view === "puerta") return null;
      const piece = this.pieceAt(key);
      const at = piece && this.project(piece.point);
      return at && at.x > 0 && at.y > 0 && at.x < this.rig.width && at.y < this.rig.height ? at : null;
    });
  }

  private chipList(): Chip[] {
    const { content, props, rig } = this;
    if (!content || !props) return [];
    const { scene, controls } = content;
    const out: Chip[] = [];
    const spot = (point: Point3) => {
      const at = this.project(point);
      return at && at.x > -40 && at.y > -40 && at.x < rig.width + 40 && at.y < rig.height + 40 ? at : null;
    };
    const plates = scene.outlets.map((outlet) => spot([outlet.x, PLATE.y - PLATE.half - 2.5, TUBE_Z]));
    // Sitio de un circuito al siguiente, y lo que baja la fila si el cuadro se ve ladeado
    let [room, lean] = [Infinity, 0];
    plates.forEach((at, index) => {
      const before = plates[index - 1];
      if (!at || !before) return;
      const gap = Math.abs(at.x - before.x);
      if (gap >= room) return;
      room = gap;
      lean = at.y - before.y;
    });
    scene.outlets.forEach((outlet, index) => {
      // Con holgura, también para qué es
      out.push({ key: `o:${outlet.id}`, at: plates[index], title: outlet.name, subtitle: room > 62 ? outlet.use : undefined, side: "below", priority: 10 - index * 0.01, size: room < 26 ? "tight" : undefined, line: { order: index, room, lean } });
    });
    const arrivalTop = spot([scene.arrival.x + TUBE.arrivalRadius + 2, scene.box.top + 24, TUBE_Z]);
    out.push({ key: "llegada", at: arrivalTop, title: "Llegada", subtitle: rig.width > 480 ? "Derivación individual · 230 V" : undefined, side: "right", priority: 9, size: "wide" });
    for (const pilot of controls.pilots) {
      const { id, kind } = pilot.device.device;
      const left = kind === "mint" ? timerLeft(props.states, id, props.now) : null;
      if (left !== null && props.view !== "puerta") out.push({ key: `t:${id}`, at: spot([pilot.x, pilot.device.y + MM.deviceHeight / 2 + 3, MM.shoulder]), title: `${left} s`, tone: "alert", side: "above", priority: 30 });
    }
    const chosen = props.selectedWire >= 0 ? props.wires[props.selectedWire] : undefined;
    if (chosen && props.view === "abierto")
      for (const [mine, other] of [
        [chosen.a, chosen.b],
        [chosen.b, chosen.a],
      ] as const) {
        const terminal = scene.terminals[mine];
        if (!terminal) continue;
        out.push({ key: `w:${mine}`, at: spot([terminal.face[0], terminal.face[1] - terminal.dir * 7, terminal.face[2]]), title: `a ${props.panel.terminals[other]?.short ?? other}`, tone: "tag", side: terminal.dir > 0 ? "below" : "above", priority: 40 });
      }
    return out;
  }

  private updateTip() {
    const { dom, hovered, props } = this;
    if (!dom || !props) return;
    const text = hovered ? hoverText(hovered, { panel: props.panel, wires: props.wires, states: props.states, sim: props.sim, now: props.now }) : "";
    if (dom.tip.textContent !== text) dom.tip.textContent = text;
    dom.tip.dataset.shown = text ? "true" : "false";
    if (!text) return;
    const width = dom.tip.offsetWidth;
    const x = clamp(this.hoverAt.x + 14, 4, Math.max(4, this.rig.width - width - 4));
    const y = this.hoverAt.y + 20 + dom.tip.offsetHeight > this.rig.height ? this.hoverAt.y - dom.tip.offsetHeight - 10 : this.hoverAt.y + 18;
    dom.tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  // -------------------------------------------------------------------------
  // Dibujo
  // -------------------------------------------------------------------------

  invalidate() {
    if (this.frame || !this.dom || !this.visible) return;
    this.frame = requestAnimationFrame(this.tick);
  }

  private tick = (time: number) => {
    this.frame = 0;
    if (!this.dom || !this.props || !this.content) return;
    // Tras un descanso, el primer paso es corto; en un aparato muy lento, lo que haya tardado la imagen, con un tope
    const gap = this.lastTime ? (time - this.lastTime) / 1000 : 0;
    const dt = gap > 0 ? Math.min(gap, 0.25) : 1 / 60;
    this.lastTime = time;
    this.shared.uTime.value = (this.shared.uTime.value + dt) % 3600;
    let moving = this.stepStage(dt);
    moving = this.stepState(dt) || moving;
    moving = this.stepWires(dt) || moving;
    moving = this.stepNight(dt) || moving;
    const camera = this.stepCamera(dt);
    // Si las imágenes van lentas mientras se gira, con menos píxeles hasta que se para
    if (camera && gap > 0.04) this.slow++;
    else if (!camera) this.slow = 0;
    const coarse = camera && this.slow >= 4;
    if (coarse !== this.coarse && (coarse || !this.pointers.size)) {
      this.coarse = coarse;
      this.measure();
    }
    this.draw();
    const again = moving || camera || this.rig.flying || this.rig.coasting || this.wheelZoom !== null || this.pulsing();
    if (again) this.invalidate();
    else {
      this.lastTime = 0;
      if (this.actionsStale) this.placeActions();
    }
  };

  renderNow() {
    if (!this.dom || !this.content) return;
    this.stepWires(0, true);
    this.stepNight(10);
    this.draw();
    this.placeActions();
    this.invalidate();
  }

  private stepNight(dt: number): boolean {
    const gap = this.nightTarget - this.night;
    const before = this.night;
    this.night = Math.abs(gap) < 0.01 || this.reducedMotion ? this.nightTarget : this.night + gap * (1 - Math.exp(-dt / 0.12));
    const { uNear: near, uFar: far } = this.wall!.material.uniforms;
    if (before === this.night && this.lightReady) return false;
    this.lightReady = true;
    applyLight(this.shared, this.night);
    near.value.lerpColors(WALL.day.near, WALL.night.near, this.night);
    far.value.lerpColors(WALL.day.far, WALL.night.far, this.night);
    this.renderer!.setClearColor(far.value, 1);
    this.backdrop.value.lerpColors(WALL.day.inside, WALL.night.inside, this.night);
    return this.night !== this.nightTarget;
  }
  private lightReady = false;

  private draw() {
    const { renderer, rig, content } = this;
    if (!renderer || !content) return;
    if (this.shadowDirty) this.renderShadow(renderer);
    rig.apply();
    const reach = 2 * Math.tan(THREE.MathUtils.degToRad(rig.fov) / 2);
    this.grow.value = reach / rig.height;
    this.rings!.mesh.material.uniforms.uView.value.set(rig.width, rig.height);
    renderer.render(this.world, rig.camera);
    this.draws++;
    this.chips?.layout(this.chipList(), rig.width, rig.height, []);
    this.report();
  }

  private renderShadow(renderer: THREE.WebGLRenderer) {
    this.shadowDirty = false;
    const target = renderer.getRenderTarget();
    renderer.setRenderTarget(this.shadowTarget);
    renderer.render(this.shadowWorld, this.shadowCamera);
    renderer.setRenderTarget(target);
  }

  /** Cuenta a la página si se ve de frente y si se ve entero, y deja datos para las pruebas. */
  private report() {
    const { dom, rig } = this;
    if (!dom) return;
    const { dataset } = dom.root;
    dataset.draws = String(this.draws);
    dataset.scale = this.pixelsPerMm().toFixed(2);
    dataset.yaw = rig.yaw.toFixed(3);
    dataset.pitch = rig.pitch.toFixed(3);
    dataset.stage = this.stage.toFixed(2);
    const key = `${this.front}|${this.whole}`;
    if (key === this.reported) return;
    this.reported = key;
    this.events?.onCamera({ front: this.front, whole: this.whole });
  }

  // -------------------------------------------------------------------------
  // Cámara
  // -------------------------------------------------------------------------

  /** Píxeles que ocupa un milímetro a la altura de los frontales. */
  private pixelsPerMm(): number {
    const { rig } = this;
    const depth = Math.max(0.1, new THREE.Vector3(rig.target().x, rig.target().y, MM.shoulder * UNIT).sub(rig.position).dot(rig.forward()));
    return UNIT / rig.metersPerPixel(depth);
  }

  private project(point: Point3): Projected | null {
    const { rig } = this;
    const world = unitPoint(point);
    const depth = world.clone().sub(rig.position).dot(rig.forward());
    if (depth <= 0.05) return null;
    const at = rig.project(world);
    return at && { ...at, scale: UNIT / rig.metersPerPixel(depth) };
  }

  /** Cuadro entero, con sitio debajo para los nombres de los circuitos. */
  private homePose(front: boolean): Pose {
    const { rig, content } = this;
    const { box } = content!.scene;
    const { wall } = MM;
    const narrow = rig.width < NARROW_PX;
    const { yaw, pitch } = front ? { yaw: 0, pitch: 0 } : narrow ? HOME.narrow : HOME.wide;
    const bounds = new THREE.Box3(
      new THREE.Vector3((box.left - wall) * UNIT, (PLATE.y - PLATE.half) * UNIT, 0),
      new THREE.Vector3((box.right + wall) * UNIT, (box.top + wall + (narrow ? 30 : 38)) * UNIT, MM.nose * UNIT),
    );
    const pose = rig.frame(bounds, yaw, pitch, false, 0.96, FOV);
    const unitPx = rig.height / (2 * pose.distance * Math.tan(THREE.MathUtils.degToRad(FOV) / 2));
    bounds.min.y -= (narrow ? 34 : 40) / unitPx;
    return rig.frame(bounds, yaw, pitch, false, 0.96, FOV);
  }

  /** Ver el cuadro entero. */
  home(front = this.front, duration = this.reducedMotion ? 0 : FLY_MS) {
    if (!this.content) return;
    this.front = front;
    this.whole = true;
    this.wheelZoom = null;
    const pose = this.homePose(front);
    if (duration > 0) this.rig.flyTo(pose, duration);
    else {
      this.rig.stopFlight();
      this.rig.stopInertia();
      this.rig.setPose(pose);
    }
    this.actionsStale = true;
    this.invalidate();
  }

  /** De frente, con lo que se mira en el mismo sitio; otra vez, en perspectiva. */
  setFront(front: boolean) {
    if (this.front === front) return;
    if (this.whole) {
      this.home(front);
      return;
    }
    this.front = front;
    const { rig } = this;
    const { yaw, pitch } = front ? { yaw: 0, pitch: 0 } : rig.width < NARROW_PX ? HOME.narrow : HOME.wide;
    rig.flyTo({ ...rig.pose(), yaw, pitch }, this.reducedMotion ? 0 : FLY_MS * 0.7);
    this.actionsStale = true;
    this.invalidate();
  }

  zoomBy(factor: number) {
    const { rig } = this;
    this.whole = false;
    const pose = rig.pose();
    const distance = clamp(pose.distance / factor, rig.minDistance, this.maxDistance());
    rig.flyTo({ ...pose, distance }, this.reducedMotion ? 0 : 220);
    this.actionsStale = true;
    this.invalidate();
  }

  /** Acerca la vista, de frente, a un punto de la pantalla. */
  private flyCloser(x: number, y: number) {
    const { rig, content } = this;
    const at = this.planePoint(x, y);
    const { box } = content!.scene;
    const distance = (rig.height * UNIT) / (CLOSE_SCALE * 2 * Math.tan(THREE.MathUtils.degToRad(FOV) / 2)) + MM.shoulder * UNIT;
    // Que no quede media pantalla vacía al acercarse a una esquina
    const fit = (value: number, low: number, high: number, seen: number) => (high - low <= seen ? (low + high) / 2 : clamp(value, low + seen / 2, high - seen / 2));
    const target = new THREE.Vector3(
      fit(at.x, (box.left - 16) * UNIT, (box.right + 16) * UNIT, (rig.width / CLOSE_SCALE) * UNIT),
      fit(at.y, (PLATE.y - 26) * UNIT, (box.top + 34) * UNIT, (rig.height / CLOSE_SCALE) * UNIT),
      0,
    );
    this.front = true;
    this.whole = false;
    rig.flyTo({ target, yaw: 0, pitch: 0, distance, fov: FOV, ortho: false, orthoHalf: 1 }, this.reducedMotion ? 0 : FLY_MS * 0.75);
    this.actionsStale = true;
    this.invalidate();
  }

  /** Trae a la vista unas bornas si alguna queda fuera (el cable que propone la guía). */
  bringIntoView(ids: readonly string[]) {
    const { content, rig } = this;
    if (!content || this.whole) return;
    const faces = ids.map((id) => content.scene.terminals[id]?.face).filter((face) => face !== undefined);
    const inside = faces.every((face) => {
      const at = this.project(face);
      return at && at.x > 24 && at.y > 24 && at.x < rig.width - 24 && at.y < rig.height - 24;
    });
    if (inside || faces.length === 0) return;
    const box = new THREE.Box3().setFromPoints(faces.map(unitPoint)).expandByScalar(0.35);
    const pose = rig.frame(box, rig.yaw, rig.pitch, false, 0.9, FOV);
    // Nunca más cerca de lo que ya se estaba
    pose.distance = Math.max(pose.distance, rig.distance);
    rig.flyTo(pose, this.reducedMotion ? 0 : FLY_MS);
    this.actionsStale = true;
    this.invalidate();
  }

  private maxDistance(): number {
    return this.homePose(false).distance * 1.7;
  }

  /** Punto de la pantalla llevado al plano de los frontales. */
  private planePoint(x: number, y: number): THREE.Vector3 {
    const ray = this.rig.ray(x, y);
    const z = MM.shoulder * UNIT;
    const t = Math.abs(ray.direction.z) > 0.05 ? (z - ray.origin.z) / ray.direction.z : this.rig.distance;
    return ray.origin.clone().addScaledVector(ray.direction, clamp(t, 0.2, this.rig.distance * 3));
  }

  /** Mueve la cámara. Devuelve si se ha movido. */
  private stepCamera(dt: number): boolean {
    const { rig, wheelZoom } = this;
    let moved = rig.step(dt);
    if (wheelZoom) {
      const share = wheelZoom.left > 0 ? Math.min(1, dt / wheelZoom.left) : 1;
      const part = Math.pow(wheelZoom.factor, share);
      rig.dolly(part, wheelZoom.point, this.maxDistance());
      wheelZoom.factor /= part;
      wheelZoom.left -= dt;
      if (wheelZoom.left <= 1e-4 || Math.abs(wheelZoom.factor - 1) < 1e-4) this.wheelZoom = null;
      moved = true;
    }
    if (this.moved) {
      moved = true;
      this.moved = false;
    }
    if (moved) {
      if (!rig.flying) this.keepInside();
      this.actionsStale = true;
    }
    return moved;
  }
  private moved = false;

  /** El cuadro va en una pared: ni se ve por detrás ni se sale de la pantalla. */
  private keepInside() {
    const { rig, content } = this;
    const pivot = rig.target();
    const yaw = clamp(rig.yaw, -LIMITS.yaw, LIMITS.yaw);
    const pitch = clamp(rig.pitch, LIMITS.pitchMin, LIMITS.pitchMax);
    if (yaw !== rig.yaw || pitch !== rig.pitch) rig.orbit(yaw - rig.yaw, pitch - rig.pitch, this.drag?.mode === "orbit" ? this.drag.pivot : pivot);
    const { box } = content!.scene;
    const target = rig.target();
    const inside = target.clone();
    inside.x = clamp(inside.x, (box.left - 10) * UNIT, (box.right + 10) * UNIT);
    inside.y = clamp(inside.y, (PLATE.y - 10) * UNIT, (box.top + 40) * UNIT);
    if (!inside.equals(target)) rig.position.add(inside.sub(target));
  }

  // -------------------------------------------------------------------------
  // Tocar
  // -------------------------------------------------------------------------

  private pickInput(): PickInput {
    const { content, rig, props } = this;
    const { scene, controls } = content!;
    rig.apply();
    return {
      scene,
      levers: controls.levers.map((spot) => ({ id: spot.device.device.id, x: spot.x, y: spot.y, half: spot.shape === "double" ? 14 : spot.shape === "single" ? 5.5 : 4 })),
      tests: controls.tests.map((spot) => ({ id: spot.device.device.id, x: spot.x, y: spot.y })),
      plate: { y: PLATE.y, half: PLATE.half, z: TUBE_Z + PLATE.depth / 2 },
      wires: this.wirePaths,
      view: props!.view,
      wiring: props!.selected !== null,
      camera: [rig.position.x / UNIT, rig.position.y / UNIT, rig.position.z / UNIT],
      project: (point) => this.project(point),
    };
  }

  /** Lo que hay en un punto de la pantalla. */
  targetAt(x: number, y: number, touch = false): Target | null {
    if (!this.content || !this.props) return null;
    return pickTarget(this.pickInput(), x, y, touch ? TOUCH_REACH : MOUSE_REACH);
  }

  /** Dónde está en la pantalla algo que se puede tocar (para las pruebas). */
  spotOf(key: string): { x: number; y: number } | null {
    const piece = this.pieceAt(key);
    this.rig.apply();
    return piece && this.project(piece.point);
  }

  private act(target: Target | null) {
    const { events } = this;
    if (!events) return;
    if (!target) events.onBackground();
    else if (target.kind === "door") events.onView("tapa");
    else if (target.kind === "wire") events.onWire(target.index);
    else if (target.kind === "terminal") events.onTerminal(target.id);
    else if (target.kind === "lever") events.onLever(target.id);
    else if (target.kind === "push") events.onPush(target.id);
    else if (target.kind === "test") {
      this.pressedTests.set(target.id, 0.18);
      events.onTest(target.id);
      this.invalidate();
    } else events.onFocus({ type: target.kind, id: target.id });
  }

  private onTap(x: number, y: number, touch: boolean) {
    const target = this.targetAt(x, y, touch);
    const small = touch && this.pixelsPerMm() < TOUCH_SCALE;
    if (small && this.props!.view !== "puerta") {
      const at = this.planePoint(x, y);
      const { box } = this.content!.scene;
      const over = at.x > box.left * UNIT && at.x < box.right * UNIT && at.y > box.bottom * UNIT && at.y < box.top * UNIT;
      // Con todo tan pequeño no se acierta con el dedo: el primer toque acerca
      if (over && target?.kind !== "push") {
        this.flyCloser(x, y);
        return;
      }
    }
    this.act(target);
  }

  private setHover(target: Target | null, x = 0, y = 0) {
    this.hoverAt = { x, y };
    const same = JSON.stringify(target) === JSON.stringify(this.hovered);
    if (!same) {
      this.hovered = target;
      this.wake();
      if (this.dom) {
        if (target) this.dom.root.dataset.hover = target.kind;
        else delete this.dom.root.dataset.hover;
      }
      this.updateGhost();
      this.updateRings();
      this.invalidate();
    }
    this.updateTip();
  }

  private local(event: { clientX: number; clientY: number }): { x: number; y: number } {
    const bounds = this.dom!.host.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  }

  private attachEvents(): () => void {
    const { root } = this.dom!;
    const wheelGestures = watchWheelGestures(root);
    const { rig } = this;

    const grab = () => {
      rig.stopFlight();
      rig.stopInertia();
      this.wheelZoom = null;
    };
    const onWheel = (event: WheelEvent) => {
      if (wheelGestures.belongsToPage()) return;
      // Ya del todo lejos: seguir alejando es bajar por la página
      if (event.deltaY > 0 && rig.distance >= this.maxDistance() * 0.995) {
        wheelGestures.handToPage();
        return;
      }
      event.preventDefault();
      rig.stopFlight();
      rig.stopInertia();
      this.whole = false;
      const { x, y } = this.local(event);
      const factor = wheelZoomFactor(event);
      const point = this.planePoint(x, y);
      if (this.wheelZoom && this.wheelZoom.point.distanceTo(point) < 0.02) this.wheelZoom.factor *= factor;
      else {
        if (this.wheelZoom) rig.dolly(this.wheelZoom.factor, this.wheelZoom.point, this.maxDistance());
        this.wheelZoom = { factor, point, left: isMouseWheelNotch(event) && !this.reducedMotion ? 0.12 : 0 };
      }
      this.invalidate();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest("button, [data-encima]")) return;
      grab();
      this.wake();
      root.focus({ preventScroll: true });
      if (this.hoverFrame) cancelAnimationFrame(this.hoverFrame);
      this.hoverFrame = 0;
      this.setHover(null);
      const { x, y } = this.local(event);
      this.pointers.set(event.pointerId, { x, y, type: event.pointerType });
      (event.target as Element).setPointerCapture?.(event.pointerId);
      if (this.pointers.size === 2) {
        this.drag = null;
        const [first, second] = [...this.pointers.values()];
        const [cx, cy] = [(first.x + second.x) / 2, (first.y + second.y) / 2];
        this.twoFinger = { gap: Math.hypot(first.x - second.x, first.y - second.y), angle: Math.atan2(second.y - first.y, second.x - first.x), cx, cy, pivot: this.planePoint(cx, cy), twist: 0, turned: 0, twisting: false };
        return;
      }
      if (this.pointers.size > 2) return;
      const touch = event.pointerType === "touch";
      const pan = event.button !== 0 || event.shiftKey || this.front;
      // Se gira alrededor de lo que se mira: el cuadro no se va de la pantalla
      const pivot = pan || !touch ? this.planePoint(x, y) : rig.target();
      if (!pan && !touch) pivot.lerp(rig.target(), 0.5);
      this.drag = { id: event.pointerId, startX: x, startY: y, lastX: x, lastY: y, time: eventTime(event), mode: pan ? "pan" : "orbit", pivot, rate: touch ? TOUCH_ORBIT_RAD_PER_PX * 0.72 : (2 * Math.PI * ORBIT_SPEED) / rig.height, samples: [{ t: eventTime(event), x, y }] };
    };
    const depthOf = (point: THREE.Vector3) => Math.max(0.1, point.clone().sub(rig.position).dot(rig.forward()));
    const onPointerMove = (event: PointerEvent) => {
      const { x, y } = this.local(event);
      const known = this.pointers.get(event.pointerId);
      if (!known) {
        if (event.pointerType === "touch" || event.buttons !== 0 || rig.flying) return;
        if (this.hoverFrame) cancelAnimationFrame(this.hoverFrame);
        this.hoverFrame = requestAnimationFrame(() => {
          this.hoverFrame = 0;
          if (this.dom) this.setHover(this.targetAt(x, y), x, y);
        });
        return;
      }
      known.x = x;
      known.y = y;
      if (this.twoFinger && this.pointers.size === 2) {
        const [first, second] = [...this.pointers.values()];
        const finger = this.twoFinger;
        const gap = Math.max(1, Math.hypot(first.x - second.x, first.y - second.y));
        const angle = Math.atan2(second.y - first.y, second.x - first.x);
        const [cx, cy] = [(first.x + second.x) / 2, (first.y + second.y) / 2];
        const scale = rig.metersPerPixel(depthOf(finger.pivot));
        rig.pan(-(cx - finger.cx) * scale, (cy - finger.cy) * scale);
        rig.dolly(gap / finger.gap, finger.pivot, this.maxDistance());
        const turn = this.front ? 0 : twistTurn(finger, wrapAngle(angle - finger.angle));
        if (Math.abs(turn) > 1e-4) rig.orbit(-turn, 0, finger.pivot);
        Object.assign(finger, { gap, angle, cx, cy });
        this.whole = false;
        this.moved = true;
        this.invalidate();
        return;
      }
      const { drag } = this;
      if (!drag || drag.id !== event.pointerId) return;
      const [dx, dy] = [x - drag.lastX, y - drag.lastY];
      drag.lastX = x;
      drag.lastY = y;
      const now = eventTime(event);
      drag.samples.push({ t: now, x, y });
      while (drag.samples.length > 2 && now - drag.samples[1].t > SAMPLE_WINDOW_MS) drag.samples.shift();
      if (Math.hypot(x - drag.startX, y - drag.startY) > TAP_MOVE_PX) this.whole = false;
      if (drag.mode === "orbit") rig.orbit(-dx * drag.rate, dy * drag.rate, drag.pivot);
      else {
        const scale = rig.metersPerPixel(depthOf(drag.pivot));
        rig.pan(-dx * scale, dy * scale);
      }
      this.moved = true;
      this.invalidate();
    };
    const onPointerUp = (event: PointerEvent) => {
      const known = this.pointers.get(event.pointerId);
      this.pointers.delete(event.pointerId);
      if (this.pointers.size < 2) this.twoFinger = null;
      const { drag } = this;
      if (!known || !drag || drag.id !== event.pointerId) {
        if (this.pointers.size === 0) this.drag = null;
        return;
      }
      this.drag = null;
      if (event.type === "pointercancel") return;
      const { x, y } = this.local(event);
      if (Math.hypot(x - drag.startX, y - drag.startY) <= TAP_MOVE_PX && eventTime(event) - drag.time <= TAP_TIME_MS) {
        if (event.button === 0) this.onTap(x, y, known.type === "touch");
        return;
      }
      const speed = this.reducedMotion ? null : releaseSpeed(drag.samples, eventTime(event));
      if (!speed || Math.hypot(speed.vx, speed.vy) < 60) return;
      if (drag.mode === "orbit") rig.throwOrbit(-speed.vx * drag.rate, speed.vy * drag.rate, drag.pivot);
      else {
        const scale = rig.metersPerPixel(depthOf(drag.pivot));
        rig.throwPan(
          rig
            .right()
            .multiplyScalar(-speed.vx * scale)
            .add(rig.up().multiplyScalar(speed.vy * scale)),
        );
      }
      this.invalidate();
    };
    const onPointerLeave = () => this.setHover(null);
    const onContextMenu = (event: Event) => event.preventDefault();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "+" || event.key === "=" || event.key === "-") {
        event.preventDefault();
        this.zoomBy(event.key === "-" ? 1 / KEY_ZOOM : KEY_ZOOM);
        return;
      }
      if (event.key === "Home") {
        event.preventDefault();
        this.home();
        return;
      }
      const moves: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
      const move = moves[event.key];
      if (!move) return;
      event.preventDefault();
      grab();
      this.whole = false;
      if (this.front || event.shiftKey) rig.pan(move[0] * rig.visibleHalf() * 0.2, move[1] * rig.visibleHalf() * 0.2);
      else rig.orbit(-move[0] * 0.12, move[1] * 0.1, rig.target());
      this.moved = true;
      this.invalidate();
    };

    root.addEventListener("wheel", onWheel, { passive: false });
    root.addEventListener("pointerdown", onPointerDown);
    root.addEventListener("pointermove", onPointerMove);
    root.addEventListener("pointerup", onPointerUp);
    root.addEventListener("pointercancel", onPointerUp);
    root.addEventListener("pointerleave", onPointerLeave);
    root.addEventListener("contextmenu", onContextMenu);
    root.addEventListener("keydown", onKeyDown);
    return () => {
      root.removeEventListener("wheel", onWheel);
      root.removeEventListener("pointerdown", onPointerDown);
      root.removeEventListener("pointermove", onPointerMove);
      root.removeEventListener("pointerup", onPointerUp);
      root.removeEventListener("pointercancel", onPointerUp);
      root.removeEventListener("pointerleave", onPointerLeave);
      root.removeEventListener("contextmenu", onContextMenu);
      root.removeEventListener("keydown", onKeyDown);
      wheelGestures.dispose();
    };
  }

  /** Lo que se ve, con más píxeles, para guardarlo como imagen. */
  shot(longSide: number): PanelShot | null {
    const { renderer, rig, dom } = this;
    if (!renderer || !dom || !this.content || rig.width < 2) return null;
    const before = renderer.getPixelRatio();
    const { width, height } = rig;
    const scale = Math.min(4096 / Math.max(width, height), Math.max(2, longSide / Math.max(width, height)));
    const picture = document.createElement("canvas");
    try {
      renderer.setDrawingBufferSize(width, height, scale);
      rig.apply();
      renderer.render(this.world, rig.camera);
      picture.width = Math.round(width * scale);
      picture.height = Math.round(height * scale);
      const context = picture.getContext("2d");
      if (!context) return null;
      context.drawImage(renderer.domElement, 0, 0, picture.width, picture.height);
      return { picture, scale, width, height, night: this.night > 0.5, chips: this.chips?.shown() ?? [] };
    } finally {
      renderer.setDrawingBufferSize(width, height, before);
      this.renderNow();
    }
  }
}

/** Colores de los cables que lleva el cuadro, para el pie de la imagen. */
export function wireLegend(wires: readonly Wire[]): Array<{ label: string; color: string }> {
  const used = new Set(wires.map((wire) => wire.color));
  return (["L", "L2", "N", "PE"] as const).filter((color) => used.has(color)).map((color) => ({ label: WIRE_COLORS[color].name, color: WIRE_COLORS[color].hex }));
}

let engine: PanelEngine | null = null;

/** Un solo motor para toda la página: al volver al 3D no se montan otra vez los sombreadores. */
export function getPanelEngine(): PanelEngine {
  engine ??= new PanelEngine();
  return engine;
}
