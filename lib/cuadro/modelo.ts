// Modelo del cuadro: de la lista de circuitos (sacada del plano, de las
// estancias o escrita a mano) a los aparatos colocados en el carril, con sus
// bornas, y a las salidas que hay que alimentar.

import { DEVICES, FIELD, isFieldKind, RCD_CHOICES_A, type DeviceKind, type ExtraKind, type FieldKind, type Role } from "./aparatos";

/** Fila de la tabla 1 de la ITC-BT-25 de la que sale un circuito («C4d»: C4 desdoblado, uno por aparato). */
export type CircuitBase = "C1" | "C2" | "C3" | "C4" | "C4d" | "C5" | "C8" | "C9" | "C10" | "C11" | "C13";

export interface PanelCircuit {
  /** Identificador estable (sin espacios): «C1», «C7-2», «L3»... */
  id: string;
  /** Nombre en el cuadro: «C1», «C7.2», «A1»... */
  name: string;
  /** Para qué es: «Iluminación», «Tomas de uso general»... */
  use: string;
  base: CircuitBase | null;
  breakerA: number;
  sectionMm2: number;
  conduitMm: number | null;
  /** Lo que pide la tabla 1 (para comparar si se cambia a mano). `null` fuera de viviendas. */
  tableBreakerA: number | null;
  tableSectionMm2: number | null;
  /** Sección que calculó el plano, si el circuito viene de uno: para avisar si se baja a mano. */
  planSectionMm2?: number;
  /**
   * Circuito «de cuenta» para el reparto en diferenciales: los del C4
   * desdoblado comparten el del C4, porque la nota (8) de la tabla 1 dice que
   * desdoblarlo no obliga a un diferencial más.
   */
  unit: string;
  /** Lavadora, calefacción, aire o secadora: van juntos en el último diferencial. */
  conflictive: boolean;
  /** Recarga de vehículo eléctrico: diferencial propio de clase A (ITC-BT-52). */
  ev: boolean;
  /** Dibujo de la salida. */
  icon: "light" | "socket";
  /** Diferencial en el que va: 1, 2... o «VE». */
  rcd: number | "VE";
}

export interface PanelSetup {
  kind: "dwelling" | "premises";
  /** Título del cuadro: «Vivienda de 85 m² · electrificación básica». */
  title: string;
  circuits: PanelCircuit[];
  /** Diferenciales generales (sin contar el de la recarga). */
  rcdCount: number;
  rcdRatingA: number;
  mainBreakerA: number;
  /** Lo que pide la norma como mínimo (viviendas). `null` si no hay mínimo. */
  mainBreakerMinA: number | null;
  /** Electrificación elevada y por qué. */
  high: boolean;
  highReasons: string[];
  /** Puntos previstos y mínimos de la tabla 2 (solo viviendas por estancias). */
  points: { light: number; general: number; wet: number; min: { light: number; general: number; wet: number } } | null;
}

/** Aparato o elemento de obra añadido a mano. */
export interface ExtraItem {
  id: string;
  kind: ExtraKind;
  ratingA?: number;
  seconds?: number;
  /** Ejemplo del que forma parte («esc-3»), si se añadió con un ejemplo. */
  kit?: string;
  /** Diferencial del que cuelga el PIA de un ejemplo. */
  host?: string;
}

export interface Device {
  id: string;
  kind: DeviceKind;
  name: string;
  ratingA: number;
  /** Tiempo del automático de escalera, en s. */
  seconds: number;
  rcdClass: "A" | null;
  /** Grupo para dibujarlo: «main», «r1», «ve», «extra». */
  group: string;
  circuit: PanelCircuit | null;
  extra: boolean;
  kit: string | null;
}

export interface FieldItem {
  id: string;
  kind: FieldKind;
  name: string;
  kit: string | null;
}

export interface Terminal {
  id: string;
  role: Role;
  /** Nombre completo: «ID1, borna L de arriba». */
  long: string;
  /** Nombre corto para etiquetas: «ID1 L». */
  short: string;
  device?: string;
  side?: "top" | "bottom";
  /** Rótulo y posición en el aparato. */
  label?: string;
  x?: number;
  field?: string;
  outlet?: string;
  /** Agujero de la borna de tierra (un solo cable). */
  bar?: boolean;
}

/** Lo que hay que alimentar: la salida de un circuito o un punto de luz de la obra. */
export interface Leaf {
  id: string;
  L: string;
  N: string;
  PE: string;
  name: string;
  use: string;
  circuit: PanelCircuit | null;
  field: FieldItem | null;
}

export interface Panel {
  setup: PanelSetup;
  devices: Device[];
  field: FieldItem[];
  terminals: Record<string, Terminal>;
  /** Agujeros de la borna de tierra, el primero el de la llegada. */
  bar: string[];
  leaves: Leaf[];
  /** Diferenciales generales que hay (por si se ha pasado algún circuito a uno nuevo). */
  rcdCount: number;
}

export const SOURCE_TERMINALS = { L: "S.L", N: "S.N", PE: "S.PE" } as const;

/** Intensidad de diferencial por defecto: la primera de las habituales que no es menor que el IGA. */
export function defaultRcdRating(mainBreakerA: number): number {
  return RCD_CHOICES_A.find((rating) => rating >= mainBreakerA) ?? RCD_CHOICES_A[RCD_CHOICES_A.length - 1];
}

/** Monta el cuadro: IGA, diferenciales con sus PIA, el de la recarga y lo añadido a mano. */
export function buildPanel(setup: PanelSetup, extras: readonly ExtraItem[]): Panel {
  const rcdCount = Math.max(
    1,
    setup.rcdCount,
    ...setup.circuits.flatMap((circuit) => (typeof circuit.rcd === "number" ? [circuit.rcd] : [])),
  );
  const devices: Device[] = [
    { id: "IGA", kind: "iga", name: "IGA", ratingA: setup.mainBreakerA, seconds: 0, rcdClass: null, group: "main", circuit: null, extra: false, kit: null },
  ];
  const breakerOf = (circuit: PanelCircuit, group: string): Device => ({
    id: `P-${circuit.id}`,
    kind: "pia",
    name: circuit.name,
    ratingA: circuit.breakerA,
    seconds: 0,
    rcdClass: null,
    group,
    circuit,
    extra: false,
    kit: null,
  });
  for (let rcd = 1; rcd <= rcdCount; rcd++) {
    devices.push({ id: `ID${rcd}`, kind: "id", name: `ID${rcd}`, ratingA: setup.rcdRatingA, seconds: 0, rcdClass: null, group: `r${rcd}`, circuit: null, extra: false, kit: null });
    for (const circuit of setup.circuits) if (circuit.rcd === rcd) devices.push(breakerOf(circuit, `r${rcd}`));
  }
  const ev = setup.circuits.find((circuit) => circuit.ev);
  if (ev) {
    devices.push({ id: "IDVE", kind: "id", name: "ID VE", ratingA: setup.rcdRatingA, seconds: 0, rcdClass: "A", group: "ve", circuit: null, extra: false, kit: null });
    devices.push(breakerOf(ev, "ve"));
  }
  const field: FieldItem[] = [];
  const counts = new Map<ExtraKind, number>();
  for (const item of extras) {
    const count = (counts.get(item.kind) ?? 0) + 1;
    counts.set(item.kind, count);
    if (isFieldKind(item.kind)) {
      field.push({ id: item.id, kind: item.kind, name: `${FIELD[item.kind].prefix}${count}`, kit: item.kit ?? null });
      continue;
    }
    const kind: DeviceKind = item.kind;
    devices.push({
      id: item.id,
      kind,
      name: kind === "id" ? `ID${rcdCount + count}` : `${DEVICES[kind].prefix}${count}`,
      ratingA: kind === "id" ? setup.rcdRatingA : (item.ratingA ?? 10),
      seconds: item.seconds ?? 20,
      rcdClass: null,
      group: "extra",
      circuit: null,
      extra: true,
      kit: item.kit ?? null,
    });
  }

  // ----- Bornas -----
  const terminals: Record<string, Terminal> = {
    "S.L": { id: "S.L", role: "L", long: "Llegada, fase", short: "Llegada L" },
    "S.N": { id: "S.N", role: "N", long: "Llegada, neutro", short: "Llegada N" },
    "S.PE": { id: "S.PE", role: "PE", long: "Llegada, tierra", short: "Llegada T" },
  };
  for (const device of devices) {
    const spec = DEVICES[device.kind];
    for (const [side, list] of [
      ["top", spec.top],
      ["bottom", spec.bottom],
    ] as const) {
      for (const terminal of list) {
        const id = `${device.id}.${terminal.key}`;
        terminals[id] = {
          id,
          role: terminal.role,
          device: device.id,
          side,
          label: terminal.label,
          x: terminal.x,
          long: `${device.name}, borna ${terminal.label} de ${side === "top" ? "arriba" : "abajo"}`,
          short: `${device.name} ${terminal.label}`,
        };
      }
    }
  }
  const roleText = (role: Role) => (role === "PE" ? "tierra" : role);
  const roleShort = (role: Role) => (role === "PE" ? "T" : role);
  for (const circuit of setup.circuits) {
    for (const role of ["L", "N", "PE"] as const) {
      const id = `O-${circuit.id}.${role}`;
      terminals[id] = { id, role, outlet: circuit.id, long: `Salida ${circuit.name} ${roleText(role)}`, short: `Salida ${circuit.name} ${roleShort(role)}` };
    }
  }
  for (const item of field) {
    if (item.kind === "push") {
      terminals[`${item.id}.a`] = { id: `${item.id}.a`, role: "L", field: item.id, label: "1", long: `${item.name}, borna 1`, short: `${item.name} 1` };
      terminals[`${item.id}.b`] = { id: `${item.id}.b`, role: "L", field: item.id, label: "2", long: `${item.name}, borna 2`, short: `${item.name} 2` };
    } else {
      for (const role of ["L", "N", "PE"] as const) {
        const id = `${item.id}.${role}`;
        terminals[id] = { id, role, field: item.id, label: roleShort(role), long: `${item.name} ${roleText(role)}`, short: `${item.name} ${roleShort(role)}` };
      }
    }
  }
  const lamps = field.filter((item) => item.kind === "lamp");
  const bar = ["TB.0", ...setup.circuits.map((circuit) => `TB.${circuit.id}`), ...lamps.map((lamp) => `TB.${lamp.id}`)];
  terminals["TB.0"] = { id: "TB.0", role: "PE", bar: true, long: "Borna de tierra, entrada de la llegada", short: "Borna de tierra" };
  for (const circuit of setup.circuits) terminals[`TB.${circuit.id}`] = { id: `TB.${circuit.id}`, role: "PE", bar: true, long: `Borna de tierra, salida de ${circuit.name}`, short: "Borna de tierra" };
  for (const lamp of lamps) terminals[`TB.${lamp.id}`] = { id: `TB.${lamp.id}`, role: "PE", bar: true, long: `Borna de tierra, salida de ${lamp.name}`, short: "Borna de tierra" };

  const leaves: Leaf[] = [
    ...setup.circuits.map((circuit) => ({
      id: `O-${circuit.id}`,
      L: `O-${circuit.id}.L`,
      N: `O-${circuit.id}.N`,
      PE: `O-${circuit.id}.PE`,
      name: circuit.name,
      use: circuit.use,
      circuit,
      field: null,
    })),
    ...lamps.map((lamp) => ({ id: lamp.id, L: `${lamp.id}.L`, N: `${lamp.id}.N`, PE: `${lamp.id}.PE`, name: lamp.name, use: "Punto de luz", circuit: null, field: lamp })),
  ];
  return { setup, devices, field, terminals, bar, leaves, rcdCount };
}

export function findDevice(panel: Panel, id: string): Device | undefined {
  return panel.devices.find((device) => device.id === id);
}

export function findField(panel: Panel, id: string): FieldItem | undefined {
  return panel.field.find((item) => item.id === id);
}

/** Nombre de un aparato o elemento de obra, o el id si ya no existe. */
export function itemName(panel: Panel, id: string): string {
  return findDevice(panel, id)?.name ?? findField(panel, id)?.name ?? id;
}
