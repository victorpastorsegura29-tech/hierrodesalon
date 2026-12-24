// Estado de las vistas del visor 3D (vista, modo, corte) y el enlace entre la
// vista en planta del 3D y la pestaña «Planta». No usa three.js: la barra de
// herramientas lo lee sin cargar el visor.
//
// Se guarda mientras la página está abierta: cambiar de plantas, de modelo o
// de pestaña (3D o Planta) no lo pierde.

export type ViewName = "perspective" | "top" | "front" | "back" | "left" | "right" | "iso";

export const VIEW_NAMES: Record<ViewName, string> = {
  perspective: "Perspectiva",
  top: "Planta",
  front: "Alzado frontal",
  back: "Alzado posterior",
  left: "Alzado izquierdo",
  right: "Alzado derecho",
  iso: "Isométrica",
};

/** Orden de las vistas (y tecla que las elige: 1 a 7). */
export const VIEW_ORDER: readonly ViewName[] = ["perspective", "top", "front", "back", "left", "right", "iso"];

/** Cómo se dibuja: todo, con las paredes casi transparentes o solo la instalación. */
export type DisplayMode = "normal" | "xray" | "install";

export const DISPLAY_NAMES: Record<DisplayMode, string> = {
  normal: "Normal",
  xray: "Rayos X",
  install: "Solo instalación",
};

export const DISPLAY_ORDER: readonly DisplayMode[] = ["normal", "xray", "install"];

/** Corte por defecto: a 1,2 m se ven los mecanismos y las bajadas. */
export const DEFAULT_CUT_M = 1.2;

export interface ViewState {
  view: ViewName;
  display: DisplayMode;
  /** Altura del corte desde el suelo de su planta, o `null` sin corte. */
  cut: number | null;
  /** Planta en la que corta y hasta dónde se puede subir el corte. */
  cutFloor: string;
  cutMax: number;
  /** `true` de noche, con las lámparas encendidas. Mientras no se elija, sigue al tema de la web. */
  night: boolean;
  /** Muebles y aparatos de ejemplo (no salen del plano). Se recuerda en el dispositivo. */
  furniture: boolean;
  /** Edificio cerrado, con sus fachadas y su cubierta. */
  facade: boolean;
  /** `true` si se ven a la vez varias plantas de un edificio: entonces se puede cerrar (y no lleva muebles). */
  block: boolean;
  /** Midiendo: los toques ponen los puntos de una cota en vez de elegir. */
  measuring: boolean;
  measure: MeasureReadout;
  /** Planta (clave) que se recorre por dentro, o `null` si se mira desde fuera. */
  walkFloor: string | null;
  /** Estancia en la que se está al recorrer (0 en un paso de puerta). */
  walkRoom: number;
}

/** Lo que se cuenta de las cotas en la ficha de «Medir». */
export interface MeasureReadout {
  /** Primer punto ya puesto (y su altura), a falta del segundo. */
  pending: { name: string; heightM: number } | null;
  /** Última cota puesta. */
  last: { from: string; to: string; straight: number; horizontal: number; vertical: number } | null;
  count: number;
}

export const NO_MEASURE: MeasureReadout = { pending: null, last: null, count: 0 };

/** Órdenes que entiende el visor 3D montado. */
export interface ViewCommands {
  setView: (view: ViewName) => void;
  setDisplay: (display: DisplayMode) => void;
  setCut: (height: number | null) => void;
  setNight: (night: boolean) => void;
  setFurniture: (furniture: boolean) => void;
  setFacade: (facade: boolean) => void;
  setMeasuring: (measuring: boolean) => void;
  undoMeasure: () => void;
}

/**
 * Zona que se ve en planta, para abrir la otra vista (planta del 3D o
 * pestaña «Planta») en el mismo sitio y con el mismo zoom. Coordenadas del
 * plano de la planta `floorKey`.
 */
export interface PlanLink {
  floorKey: string;
  x: number;
  y: number;
  metersPerPixel: number;
}

type Listener = () => void;

const listeners = new Set<Listener>();
let state: ViewState = { view: "perspective", display: "normal", cut: null, cutFloor: "", cutMax: 2.5, night: false, furniture: true, facade: false, block: false, measuring: false, measure: NO_MEASURE, walkFloor: null, walkRoom: 0 };
let commands: ViewCommands | null = null;
let cube: HTMLElement | null = null;
let here: SVGGElement | null = null;
let planLink: PlanLink | null = null;
let nightChosen = false;
let furnitureRead = false;
/** Donde se recuerda si se han quitado los muebles. */
const FURNITURE_KEY = "instalacalc-visor-muebles";

export const viewStore = {
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  get(): ViewState {
    return state;
  },
  /** Solo para el visor: apunta lo que ha cambiado y avisa a la barra. */
  set(patch: Partial<ViewState>) {
    const next = { ...state, ...patch };
    const changed = (Object.keys(patch) as Array<keyof ViewState>).some((key) => next[key] !== state[key]);
    if (!changed) return;
    state = next;
    for (const listener of listeners) listener();
  },
  /** El visor 3D se conecta al montarse y se desconecta al desmontarse. */
  connect(next: ViewCommands | null) {
    commands = next;
    if (next && !furnitureRead) {
      furnitureRead = true;
      try {
        if (window.localStorage.getItem(FURNITURE_KEY) === "no") viewStore.set({ furniture: false });
      } catch {
        // Sin acceso a lo guardado: con muebles.
      }
    }
  },
  setView(view: ViewName) {
    if (commands) commands.setView(view);
    else viewStore.set({ view });
  },
  setDisplay(display: DisplayMode) {
    if (commands) commands.setDisplay(display);
    else viewStore.set({ display });
  },
  setCut(height: number | null) {
    if (commands) commands.setCut(height);
    else viewStore.set({ cut: height });
  },
  setNight(night: boolean) {
    nightChosen = true;
    if (commands) commands.setNight(night);
    else viewStore.set({ night });
  },
  setFurniture(furniture: boolean) {
    try {
      window.localStorage.setItem(FURNITURE_KEY, furniture ? "si" : "no");
    } catch {
      // Sin sitio o sin permiso para guardar: vale mientras la página está abierta.
    }
    if (commands) commands.setFurniture(furniture);
    else viewStore.set({ furniture });
  },
  setFacade(facade: boolean) {
    if (commands) commands.setFacade(facade);
    else viewStore.set({ facade });
  },
  /** Medir (los toques ponen cotas) o dejar de medir (se quitan). */
  setMeasuring(measuring: boolean) {
    commands?.setMeasuring(measuring);
  },
  /** Quita el último punto o la última cota. */
  undoMeasure() {
    commands?.undoMeasure();
  },
  /** Si se ha elegido a mano entre día y noche (si no, manda el tema de la web). */
  nightChosen(): boolean {
    return nightChosen;
  },
  /** Cubo de orientación: el visor lo gira en cada imagen sin pasar por React. */
  setCube(element: HTMLElement | null) {
    cube = element;
  },
  cube(): HTMLElement | null {
    return cube;
  },
  /** «Estás aquí» del plano de situación: también lo mueve el visor en cada imagen. */
  setHere(element: SVGGElement | null) {
    here = element;
  },
  here(): SVGGElement | null {
    return here;
  },
  /** La vista que se cierra deja apuntado dónde estaba; la que se abre lo recoge. */
  leavePlanLink(link: PlanLink | null) {
    planLink = link;
  },
  takePlanLink(): PlanLink | null {
    const link = planLink;
    planLink = null;
    return link;
  },
};
