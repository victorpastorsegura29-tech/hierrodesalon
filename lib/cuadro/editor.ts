// Estado de la pantalla del cuadro y todo lo que se puede hacer en ella:
// poner y quitar cables, mover palancas, pulsar, añadir aparatos...
//
// Es un reductor puro (la hora llega en cada acción) para poder probarlo sin
// navegador y para que la simulación quede siempre al día después de cada cambio.

import { DEVICES, EXTRA_NAMES, isFieldKind, WIRE_COLORS, type ExtraKind, type WireColor } from "./aparatos";
import { addKit, autoWire, incompleteKits, terminalCapacity, KITS, type KitKind } from "./cablear";
import { runChecks } from "./comprobar";
import { clampDesign, LIMITS, setupOf, type CuadroDesign } from "./diseno";
import type { Focus } from "./disposicion";
import { planGuide } from "./guia";
import { buildPanel, findDevice, itemName, type Panel } from "./modelo";
import { isOn, type DeviceStates, type Wire } from "./red";
import { isLive, isPowered, settle, type Simulation, type TripEvent } from "./simular";

export interface EditorMessage {
  tone: "ok" | "err" | "info";
  text: string;
}

export interface EditorState {
  design: CuadroDesign;
  /** Borna cogida para empezar un cable. */
  selected: string | null;
  selectedWire: number;
  focus: Focus | null;
  message: EditorMessage | null;
  /** Cables que parpadean (los que provocan un fallo). */
  flash: Wire[];
  /**
   * Estados anteriores para «Deshacer». Cada uno guarda lo que cambió: el banco
   * (cables, aparatos añadidos y estado) o, si el cambio fue de la instalación
   * y se llevó cables por delante, el diseño entero.
   */
  undo: string[];
  /** Lo deshecho, para «Rehacer». Se vacía al hacer algo nuevo. */
  redo: string[];
  /** Guía de cableado a la vista: el cable que toca y cuántos faltan. */
  guide: { wire: Wire; left: number } | null;
  /** Posición del primer cable de la última tanda puesta de golpe (se dibujan uno tras otro). */
  burst: number;
  now: number;
}

export type EditorAction =
  | { type: "terminal"; id: string; now: number }
  | { type: "wire"; index: number; now: number }
  | { type: "removeWire"; now: number }
  | { type: "lever"; id: string; now: number }
  | { type: "test"; id: string; now: number }
  | { type: "press"; id: string; pressed: boolean; now: number }
  | { type: "autoWire"; now: number }
  | { type: "clearWires"; now: number }
  | { type: "undo"; now: number }
  | { type: "redo"; now: number }
  | { type: "nextWire"; now: number }
  | { type: "completeWires"; now: number }
  | { type: "load"; design: CuadroDesign; now: number; message?: EditorMessage }
  | { type: "focus"; focus: Focus }
  | { type: "background" }
  | { type: "color"; color: "auto" | WireColor }
  | { type: "design"; change: (design: CuadroDesign) => CuadroDesign; now: number; message?: EditorMessage }
  | { type: "addExtra"; kind: ExtraKind; now: number }
  | { type: "addKit"; kind: KitKind; now: number }
  | { type: "removeExtra"; id: string; now: number }
  | { type: "changeExtra"; id: string; ratingA?: number; seconds?: number; now: number }
  | { type: "tick"; now: number };

const UNDO_LIMIT = 60;

export function initialEditor(design: CuadroDesign, now: number): EditorState {
  const fitted = clampDesign(design).design;
  // Al abrir no hay ningún cable recién puesto: los que ya estaban no se vuelven a dibujar
  return settleState({ design: fitted, selected: null, selectedWire: -1, focus: null, message: null, flash: [], undo: [], redo: [], guide: null, burst: fitted.wires.length, now }, fitted, now, null).state;
}

/**
 * Apunta el estado de ahora para poder deshacer lo que viene. `full` guarda el
 * diseño entero (cambios de la instalación); si no, solo el banco.
 */
function remember(state: EditorState, full = false): Pick<EditorState, "undo" | "redo"> {
  const { wires, states, extras, seq } = state.design;
  return { undo: [...state.undo, JSON.stringify(full ? state.design : { wires, states, extras, seq })].slice(-UNDO_LIMIT), redo: [] };
}

/** Vuelve a un estado apuntado y devuelve el de ahora con la misma forma, para poder volver. */
function restore(design: CuadroDesign, saved: string): { design: CuadroDesign; mirror: string } {
  const past = JSON.parse(saved) as Partial<CuadroDesign>;
  const present = Object.fromEntries(Object.keys(past).map((key) => [key, design[key as keyof CuadroDesign]]));
  return { design: { ...design, ...past }, mirror: JSON.stringify(present) };
}

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many.replace("%", String(count)));

/** Quita los cables a bornas que ya no existen y el estado de aparatos que ya no están. */
function tidy(panel: Panel, design: CuadroDesign): CuadroDesign {
  const wires = design.wires.filter((wire) => wire.a !== wire.b && panel.terminals[wire.a] && panel.terminals[wire.b]);
  const states: DeviceStates = {};
  for (const [id, value] of Object.entries(design.states)) if (findDevice(panel, id) || panel.field.some((item) => item.id === id)) states[id] = value;
  return { ...design, wires, states };
}

function eventText(event: TripEvent): string {
  const name = event.device.name;
  switch (event.cause) {
    case "LN":
      return `Cortocircuito entre fase y neutro: ha saltado ${name}. Quita el cable que parpadea y sube la palanca.`;
    case "LPE":
      // Sin diferencial por encima, la corriente a tierra de una red TT puede no llegar para que salte un magnetotérmico
      if (event.device.kind !== "id")
        return `Fase unida a tierra sin pasar por un diferencial. Aquí se baja ${name}, pero en una instalación de verdad puede que no salte nada y que las partes metálicas se queden con tensión. Quita el cable que parpadea y sube la palanca.`;
      return `Fase unida a tierra: ha saltado ${name}. Quita el cable que parpadea y sube la palanca.`;
    case "NPE":
      return `Ha saltado ${name}: hay un neutro unido a tierra después de él.`;
    default:
      return `Ha saltado ${name}: la fase y el neutro de ${event.leaf?.name ?? "una salida"} no pasan los dos por él.`;
  }
}

/** Simula el diseño nuevo y deja el mensaje de lo que haya saltado. */
function settleState(state: EditorState, design: CuadroDesign, now: number, message: EditorMessage | null) {
  const panel = buildPanel(setupOf(design), design.extras);
  const clean = tidy(panel, design);
  const result = settle(panel, clean.wires, clean.states, now);
  let next: EditorState = { ...state, design: { ...clean, states: result.states }, now, message, flash: [] };
  if (next.burst > clean.wires.length) next = { ...next, burst: clean.wires.length };
  if (result.events.length) {
    const last = result.events[result.events.length - 1];
    next = { ...next, flash: result.events.flatMap((event) => event.culprits), message: { tone: "err", text: eventText(last) } };
  }
  if (result.sim.fatal) {
    next = {
      ...next,
      flash: result.sim.fatal.culprits,
      message: {
        tone: "err",
        text:
          result.sim.fatal.fault === "LPE"
            ? "Fase unida a tierra antes de cualquier protección: no la corta nada del cuadro. Puede que tampoco salten los fusibles de la caja general de protección y que las partes metálicas se queden con tensión. Quita el cable que parpadea."
            : "Cortocircuito antes de cualquier protección: saltarían los fusibles de la caja general de protección. Quita el cable que parpadea.",
      },
    };
  }
  if (next.selected && !panel.terminals[next.selected]) next = { ...next, selected: null };
  if (next.selectedWire >= next.design.wires.length) next = { ...next, selectedWire: -1 };
  // Con la guía a la vista, el cable que toca se vuelve a calcular con cada cambio
  if (next.guide) {
    const plan = planGuide(panel, next.design.wires, next.design.extras);
    next = { ...next, guide: plan.wires.length ? { wire: plan.wires[0], left: plan.wires.length } : null };
  }
  return { state: next, panel, result, dropped: design.wires.length - clean.wires.length };
}

const clearSelection = { selected: null, selectedWire: -1, focus: null } as const;

const limitMessage = (text: string): EditorMessage => ({ tone: "err", text });

/** Lo que se dice cuando la guía no encuentra nada más que poner. */
function guideDone(blocked: number): EditorMessage {
  if (blocked > 0) {
    return { tone: "info", text: `${plural(blocked, "Falta 1 cable que no cabe", "Faltan % cables que no caben")}: sus bornas ya llevan dos. Quita alguno o pulsa «Cablear todo» para rehacerlo entero.` };
  }
  return { tone: "ok", text: "No falta ningún cable: el cuadro está cableado entero." };
}

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  const { design } = state;
  switch (action.type) {
    case "terminal": {
      const panel = buildPanel(setupOf(design), design.extras);
      const id = action.id;
      if (!state.selected) return { ...state, selected: id, selectedWire: -1, focus: null, message: null };
      if (state.selected === id) return { ...state, selected: null };
      const a = state.selected;
      const base = { ...state, ...clearSelection };
      if (design.wires.some((wire) => (wire.a === a && wire.b === id) || (wire.a === id && wire.b === a))) return { ...base, message: { tone: "info", text: "Ese cable ya está puesto." } };
      const count = (terminal: string) => design.wires.filter((wire) => wire.a === terminal || wire.b === terminal).length;
      for (const terminal of [a, id]) {
        if (count(terminal) >= terminalCapacity(panel, terminal)) {
          const text = panel.terminals[terminal]?.bar
            ? "En cada agujero de la borna de tierra va un solo cable. Usa otro agujero."
            : `En «${panel.terminals[terminal]?.long}» ya hay dos cables. Con puntera doble caben dos, no más.`;
          return { ...base, message: { tone: "err", text } };
        }
      }
      if (design.wires.length >= LIMITS.wires) return { ...base, message: limitMessage(`Un cuadro admite ${LIMITS.wires} cables como mucho.`) };
      const role = panel.terminals[a]?.role ?? "L";
      const color: WireColor = design.color === "auto" ? role : design.color;
      const next = { ...design, wires: [...design.wires, { a, b: id, color }] };
      return settleState({ ...base, ...remember(state), burst: design.wires.length }, next, action.now, null).state;
    }
    case "wire": {
      if (state.selectedWire === action.index) return removeWire(state, action.now);
      const wire = design.wires[action.index];
      if (!wire) return state;
      const panel = buildPanel(setupOf(design), design.extras);
      return {
        ...state,
        selected: null,
        focus: null,
        selectedWire: action.index,
        message: { tone: "info", text: `Cable de ${panel.terminals[wire.a]?.short} a ${panel.terminals[wire.b]?.short}. Tócalo otra vez o pulsa «Quitar cable» para quitarlo.` },
      };
    }
    case "removeWire":
      return state.selectedWire >= 0 ? removeWire(state, action.now) : state;
    case "lever": {
      const panel = buildPanel(setupOf(design), design.extras);
      const device = findDevice(panel, action.id);
      if (!device) return state;
      if (!DEVICES[device.kind].protective && device.kind !== "tele") return { ...state, selected: null, selectedWire: -1, focus: { type: "device", id: device.id } };
      const states: DeviceStates = { ...design.states };
      let text: string;
      let tone: EditorMessage["tone"] = "info";
      if (device.kind === "tele") {
        states[device.id] = { ...states[device.id], on: !states[device.id]?.on };
        text = `Has movido a mano la palanca de ${device.name}.`;
      } else if (isOn(device, states[device.id])) {
        states[device.id] = { on: false };
        text = `Has bajado ${device.name}.`;
      } else {
        delete states[device.id];
        text = `Has subido ${device.name}.`;
        tone = "ok";
      }
      const settled = settleState({ ...state, flash: [], ...remember(state) }, { ...design, states }, action.now, { tone, text });
      const tripped = settled.result.events.some((event) => event.device.id === device.id) && !isOn(device, settled.state.design.states[device.id]);
      if (DEVICES[device.kind].protective && tripped && settled.state.message) {
        return { ...settled.state, message: { tone: "err", text: `Vuelve a saltar: el fallo sigue ahí. ${settled.state.message.text}` } };
      }
      return settled.state;
    }
    case "test": {
      const panel = buildPanel(setupOf(design), design.extras);
      const device = findDevice(panel, action.id);
      if (!device) return state;
      if (!isOn(device, design.states[device.id])) return { ...state, message: { tone: "info", text: `${device.name} ya está bajado.` } };
      const before = settle(panel, design.wires, design.states, action.now).sim;
      // El botón de prueba une la fase y el neutro por una resistencia: necesita los dos, en el orden que sea
      if (!isPowered(before, { L: `${device.id}.Lt`, N: `${device.id}.Nt` })) {
        const half = isLive(before, `${device.id}.Lt`) || isLive(before, `${device.id}.Nt`);
        const text = half
          ? `A ${device.name} le llega la fase, pero no el neutro: sin los dos el botón de prueba no hace nada.`
          : `${device.name} no tiene tensión: sin tensión el botón de prueba no hace nada.`;
        return { ...state, message: { tone: "info", text } };
      }
      const settled = settleState({ ...state, ...remember(state) }, { ...design, states: { ...design.states, [device.id]: { on: false, trip: "TEST" } } }, action.now, null);
      const dead = panel.setup.circuits.filter((circuit) => !isPowered(settled.result.sim, { L: `O-${circuit.id}.L`, N: `O-${circuit.id}.N` })).map((circuit) => circuit.name);
      return { ...settled.state, message: { tone: "ok", text: `Botón de prueba: ${device.name} ha saltado.${dead.length ? ` Sin tensión: ${dead.join(", ")}.` : ""} Sube la palanca para rearmarlo.` } };
    }
    case "press": {
      const states = { ...design.states, [action.id]: { ...design.states[action.id], pressed: action.pressed } };
      const settled = settleState(state, { ...design, states }, action.now, state.message);
      if (action.pressed) return settled.state;
      const lit = settled.panel.field.filter((item) => item.kind === "lamp" && isPowered(settled.result.sim, { L: `${item.id}.L`, N: `${item.id}.N` })).map((item) => item.name);
      const name = itemName(settled.panel, action.id);
      return { ...settled.state, message: { tone: "ok", text: `Has pulsado ${name}. ${lit.length ? `Encendido: ${lit.join(", ")}.` : "Todo apagado."}` } };
    }
    case "autoWire": {
      const panel = buildPanel(setupOf(design), design.extras);
      const manual = panel.devices.some((device) => device.extra && !device.kit) || panel.field.some((item) => !item.kit);
      const wires = autoWire(panel, design.extras, design.wires);
      const broken = incompleteKits(design.extras).map((kit) => `«${KITS[kit].name}»`);
      const text = broken.length
        ? `Cuadro cableado, menos ${broken.join(" y ")}: le${broken.length > 1 ? "s" : ""} falta alguna pieza y se queda${broken.length > 1 ? "n" : ""} con los cables que tenía${broken.length > 1 ? "n" : ""}. Quita lo que sobra o vuelve a añadir el ejemplo.`
        : `Cuadro cableado entero.${manual ? " Los aparatos que añadiste sueltos los cableas tú." : " Toca un circuito para ver su recorrido."}`;
      return settleState({ ...state, ...clearSelection, guide: null, ...remember(state), burst: 0 }, { ...design, wires, states: {} }, action.now, { tone: broken.length ? "info" : "ok", text }).state;
    }
    case "clearWires":
      return settleState({ ...state, ...clearSelection, guide: null, ...remember(state) }, { ...design, wires: [], states: {} }, action.now, { tone: "info", text: "Cables quitados. «Deshacer» los vuelve a poner." }).state;
    case "undo": {
      const last = state.undo[state.undo.length - 1];
      if (!last) return state;
      const back = restore(design, last);
      const base = { ...state, ...clearSelection, undo: state.undo.slice(0, -1), redo: [...state.redo, back.mirror].slice(-UNDO_LIMIT), burst: back.design.wires.length };
      return settleState(base, back.design, action.now, { tone: "info", text: "Deshecho." }).state;
    }
    case "redo": {
      const last = state.redo[state.redo.length - 1];
      if (!last) return state;
      const forward = restore(design, last);
      const base = { ...state, ...clearSelection, redo: state.redo.slice(0, -1), undo: [...state.undo, forward.mirror].slice(-UNDO_LIMIT), burst: design.wires.length };
      return settleState(base, forward.design, action.now, { tone: "info", text: "Rehecho." }).state;
    }
    case "nextWire": {
      const panel = buildPanel(setupOf(design), design.extras);
      const plan = planGuide(panel, design.wires, design.extras);
      const next = plan.wires[0];
      if (!next) return { ...state, ...clearSelection, guide: null, message: guideDone(plan.blocked) };
      const shown = state.guide?.wire;
      if (!shown || shown.a !== next.a || shown.b !== next.b) return { ...state, ...clearSelection, guide: { wire: next, left: plan.wires.length }, message: null };
      if (design.wires.length >= LIMITS.wires) return { ...state, message: limitMessage(`Un cuadro admite ${LIMITS.wires} cables como mucho.`) };
      const settled = settleState({ ...state, ...clearSelection, ...remember(state), burst: design.wires.length }, { ...design, wires: [...design.wires, next] }, action.now, null);
      if (settled.state.guide || settled.state.message) return settled.state;
      return { ...settled.state, message: guideDone(plan.blocked) };
    }
    case "completeWires": {
      const panel = buildPanel(setupOf(design), design.extras);
      const plan = planGuide(panel, design.wires, design.extras);
      const added = plan.wires.slice(0, Math.max(0, LIMITS.wires - design.wires.length));
      if (added.length === 0) return { ...state, ...clearSelection, guide: null, message: plan.wires.length ? limitMessage(`Un cuadro admite ${LIMITS.wires} cables como mucho.`) : guideDone(plan.blocked) };
      const settled = settleState({ ...state, ...clearSelection, guide: null, ...remember(state), burst: design.wires.length }, { ...design, wires: [...design.wires, ...added] }, action.now, null);
      const failures = runChecks(settled.panel, settled.state.design.wires).filter((check) => check.level === "err").length;
      const parts = [
        `${plural(added.length, "Puesto el cable que faltaba", "Puestos los % cables que faltaban")}; los tuyos siguen donde estaban.`,
        plan.blocked ? `${plural(plan.blocked, "Uno no cabe: sus bornas", "% no caben: sus bornas")} ya llevan dos cables.` : "",
        settled.state.message?.text ?? "",
        !settled.state.message && failures ? `${plural(failures, "Queda 1 fallo", "Quedan % fallos")}: mira la comprobación.` : "",
      ];
      const tone: EditorMessage["tone"] = settled.state.message ? "err" : failures || plan.blocked ? "info" : "ok";
      return { ...settled.state, message: { tone, text: parts.filter(Boolean).join(" ") } };
    }
    case "load":
      return { ...initialEditor(action.design, action.now), message: action.message ?? null };
    case "focus":
      return { ...state, selected: null, selectedWire: -1, focus: state.focus && state.focus.type === action.focus.type && state.focus.id === action.focus.id ? null : action.focus };
    case "background":
      return state.selected || state.selectedWire >= 0 || state.focus || state.guide ? { ...state, ...clearSelection, guide: null } : state;
    case "color":
      return { ...state, design: { ...design, color: action.color } };
    case "design": {
      const changed = action.change(design);
      if (changed === design && !action.message) return state;
      const { design: next, notes } = clampDesign(changed);
      const settled = settleState({ ...state, selected: null, selectedWire: -1 }, next, action.now, action.message ?? null);
      // Cambiar de origen o perder cables se puede deshacer entero
      const undoable = next.source !== design.source || settled.dropped > 0;
      const tripped = settled.state.flash.length > 0;
      const extra = [
        settled.dropped > 0 ? `${plural(settled.dropped, "Se ha quitado 1 cable que iba", "Se han quitado % cables que iban")} a bornas que ya no están. «Deshacer» lo deja como estaba.` : "",
        ...notes,
      ].filter(Boolean);
      let message = settled.state.message;
      if (extra.length) message = { tone: tripped ? "err" : notes.length ? "err" : (message?.tone ?? "info"), text: [message?.text ?? "", ...extra].filter(Boolean).join(" ") };
      return { ...settled.state, message, ...(undoable ? remember(state, true) : {}) };
    }
    case "addExtra": {
      if (design.extras.length >= LIMITS.extras || design.seq >= LIMITS.seq) return { ...state, message: limitMessage(`Se pueden añadir ${LIMITS.extras} aparatos como mucho. Quita alguno que no uses.`) };
      const id = `X${design.seq + 1}`;
      const extra = { id, kind: action.kind, ...(action.kind === "pia" ? { ratingA: 10 } : action.kind === "mint" ? { seconds: 20 } : {}) };
      const next = { ...design, seq: design.seq + 1, extras: [...design.extras, extra] };
      const settled = settleState({ ...state, ...clearSelection, ...remember(state) }, next, action.now, null);
      const name = itemName(settled.panel, id);
      const how = isFieldKind(action.kind) ? "Está en la obra, abajo." : DEVICES[action.kind].howTo;
      return {
        ...settled.state,
        focus: isFieldKind(action.kind) ? null : { type: "device", id },
        message: { tone: "ok", text: `Añadido ${name} (${EXTRA_NAMES[action.kind].toLowerCase()}). ${how}` },
      };
    }
    case "addKit": {
      // Un ejemplo trae sus aparatos y, si no hay hueco, un diferencial propio
      if (design.extras.length + KITS[action.kind].items.length + 1 > LIMITS.extras || design.seq + KITS[action.kind].items.length + 1 > LIMITS.seq) {
        return { ...state, message: limitMessage(`Se pueden añadir ${LIMITS.extras} aparatos como mucho y este ejemplo ya no cabe. Quita alguno que no uses.`) };
      }
      const panel = buildPanel(setupOf(design), design.extras);
      const result = addKit(panel, design.extras, design.wires, action.kind, design.seq);
      const kit = KITS[action.kind];
      const own = result.ownRcd ? itemName(result.panel, result.ownRcd) : null;
      const others = result.panel.devices.filter((device) => device.kind === "id" && device.id !== "IDVE" && device.id !== result.ownRcd && (!device.extra || device.kit));
      const full = own
        ? `, con su propio diferencial ${own}: ${others.length === 1 ? `${others[0].name} ya tiene 5 circuitos` : "los demás ya tienen 5 circuitos o llevan los de lavadora, calefacción, aire o secadora"}`
        : "";
      const text = result.hung
        ? `Añadido «${kit.name}» ya cableado${full}. Toca un pulsador de abajo para probarlo.`
        : `Añadido «${kit.name}». No había hueco para colgarlo de un diferencial: cabléalo tú o pulsa «Cablear todo».`;
      const next = { ...design, extras: result.extras, seq: result.seq, wires: result.wires.slice(0, LIMITS.wires) };
      return settleState({ ...state, ...clearSelection, ...remember(state), burst: design.wires.length }, next, action.now, { tone: result.hung ? "ok" : "info", text }).state;
    }
    case "removeExtra": {
      const next = { ...design, extras: design.extras.filter((item) => item.id !== action.id) };
      return settleState({ ...state, ...clearSelection, ...remember(state) }, next, action.now, { tone: "info", text: "Quitado. «Deshacer» lo vuelve a poner." }).state;
    }
    case "changeExtra": {
      const extras = design.extras.map((item) =>
        item.id === action.id ? { ...item, ...(action.ratingA !== undefined ? { ratingA: action.ratingA } : {}), ...(action.seconds !== undefined ? { seconds: action.seconds } : {}) } : item,
      );
      return settleState(state, { ...design, extras }, action.now, state.message).state;
    }
    case "tick": {
      const settled = settleState(state, design, action.now, state.message);
      // Si ningún aparato cambia solo avanza el reloj: el diseño es el mismo y no se vuelve a guardar
      if (JSON.stringify(settled.state.design.states) === JSON.stringify(design.states)) return { ...state, now: action.now };
      return { ...settled.state, flash: state.flash };
    }
  }
}

function removeWire(state: EditorState, now: number): EditorState {
  const wires = state.design.wires.filter((_, index) => index !== state.selectedWire);
  return settleState({ ...state, ...clearSelection, ...remember(state) }, { ...state.design, wires }, now, { tone: "info", text: "Cable quitado." }).state;
}

/** Algún automático de escalera está contando (para refrescar la cuenta atrás). */
export function timersRunning(panel: Panel, states: DeviceStates): boolean {
  return panel.devices.some((device) => device.kind === "mint" && states[device.id]?.run === true);
}

/** Qué hacer ahora, en una línea. */
export function hintText(panel: Panel, state: EditorState, sim: Simulation, untouched = false): string {
  const { design } = state;
  if (sim.fatal?.fault === "LPE") return "La fase está unida a tierra antes de cualquier protección. Quita el cable que parpadea.";
  if (sim.fatal) return "Hay un cortocircuito antes de cualquier protección. Quita el cable que parpadea.";
  if (state.selected) return `Has cogido «${panel.terminals[state.selected]?.long}». Toca ahora la otra borna del cable, o la misma para soltarla.`;
  if (state.selectedWire >= 0) return "Cable resaltado: las etiquetas dicen adónde va cada punta. Tócalo otra vez para quitarlo, o toca el fondo para soltarlo.";
  if (state.focus) return "Recorrido resaltado. Toca el fondo para ver todos los cables.";
  if (state.guide) {
    const { wire, left } = state.guide;
    const rest = left > 1 ? ` Después quedan ${left - 1}.` : " Es el último.";
    return `Siguiente cable: de «${panel.terminals[wire.a]?.long}» a «${panel.terminals[wire.b]?.long}», ${WIRE_COLORS[wire.color].name}. Pulsa «Poner este cable» o toca tú las dos bornas.${rest}`;
  }
  if (!sim.nets.same("IGA.Lt", "S.L")) return "Empieza por la llegada: toca su borna L y luego la L de arriba del IGA.";
  if (untouched) return "Empieza por «Siguiente cable»: te dice qué dos bornas unir, una pareja cada vez. Si prefieres verlo ya montado, pulsa «Cablear todo».";
  const off = panel.devices.filter((device) => DEVICES[device.kind].protective && !isOn(device, design.states[device.id]));
  if (off.length) return `Palanca bajada en ${off.map((device) => device.name).join(", ")}. Tócala para subirla.`;
  const dead = panel.setup.circuits.filter((circuit) => !isPowered(sim, { L: `O-${circuit.id}.L`, N: `O-${circuit.id}.N` }));
  if (dead.length) return `Sin tensión todavía: ${dead.map((circuit) => circuit.name).join(", ")}. Sigue cableando, pide el «Siguiente cable» o pulsa «Cablear todo».`;
  if (panel.field.some((item) => item.kind === "push")) return "Todo tiene tensión. Toca un pulsador de abajo para encender las luces del telerruptor o del automático de escalera.";
  return "Todo tiene tensión. Toca un circuito o un aparato para ver su recorrido, o pulsa la T de un diferencial.";
}
