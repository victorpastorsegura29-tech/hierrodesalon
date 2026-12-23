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
}

/** Órdenes que entiende el visor 3D montado. */
export interface ViewCommands {
  setView: (view: ViewName) => void;
  setDisplay: (display: DisplayMode) => void;
  setCut: (height: number | null) => void;
  setNight: (night: boolean) => void;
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
let state: ViewState = { view: "perspective", display: "normal", cut: null, cutFloor: "", cutMax: 2.5, night: false };
let commands: ViewCommands | null = null;
let cube: HTMLElement | null = null;
let planLink: PlanLink | null = null;
let nightChosen = false;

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
