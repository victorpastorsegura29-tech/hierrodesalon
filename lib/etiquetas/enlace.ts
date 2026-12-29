// Enlace de E5 (circuitos de una vivienda) a las etiquetas del cuadro.
// Los datos de la vivienda viajan en la dirección para que la página de
// etiquetas salga ya rellena: /electricidad/etiquetas-cuadro?sup=90&luz=20...

import {
  dwellingCircuitsInputSchema,
  type DwellingCircuitsInput,
} from "@/lib/calc/circuitos-vivienda";
import { validGroupSizes, type LabelCircuit } from "./cuadro";

/** Vivienda de partida si la dirección no trae datos: la misma que abre E5. */
export const DEFAULT_DWELLING: DwellingCircuitsInput = {
  surfaceM2: 90,
  lightPoints: 20,
  generalSockets: 18,
  wetSockets: 5,
  electricHeating: false,
  airConditioning: false,
  dryer: false,
  automation: false,
  evCharging: false,
};

/** Equipos y su abreviatura en la dirección. */
const EQUIPMENT_KEYS = {
  electricHeating: "cal",
  airConditioning: "aa",
  dryer: "sec",
  automation: "dom",
  evCharging: "ve",
} as const;

type EquipmentField = keyof typeof EQUIPMENT_KEYS;

/** Parte de la dirección (sin "?") con los datos de la vivienda. */
export function dwellingToQuery(input: DwellingCircuitsInput): string {
  const params = new URLSearchParams({
    sup: String(input.surfaceM2),
    luz: String(input.lightPoints),
    tg: String(input.generalSockets),
    tbc: String(input.wetSockets),
  });
  const equipment = (Object.keys(EQUIPMENT_KEYS) as EquipmentField[])
    .filter((field) => input[field])
    .map((field) => EQUIPMENT_KEYS[field]);
  if (equipment.length > 0) params.set("eq", equipment.join(","));
  return params.toString();
}

/**
 * Lee los datos de la vivienda de la dirección. Si falta alguno o no es
 * válido, devuelve `null` y la página usa la vivienda de partida.
 */
export function dwellingFromQuery(
  search: string | URLSearchParams,
): DwellingCircuitsInput | null {
  const params =
    typeof search === "string" ? new URLSearchParams(search) : search;
  if (!params.has("sup")) return null;
  const equipment = new Set(
    (params.get("eq") ?? "").split(",").filter(Boolean),
  );
  const number = (key: string) => {
    const raw = params.get(key);
    return raw === null || raw.trim() === "" ? Number.NaN : Number(raw);
  };
  const candidate = {
    surfaceM2: number("sup"),
    lightPoints: number("luz"),
    generalSockets: number("tg"),
    wetSockets: number("tbc"),
    ...Object.fromEntries(
      (Object.keys(EQUIPMENT_KEYS) as EquipmentField[]).map((field) => [
        field,
        equipment.has(EQUIPMENT_KEYS[field]),
      ]),
    ),
  };
  const parsed = dwellingCircuitsInputSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

// ---------------------------------------------------------------------------
// Del simulador de cuadros (/cuadro) a las etiquetas
// ---------------------------------------------------------------------------

/** Cuadro que llega del simulador: sus circuitos ya repartidos por diferencial. */
export interface PanelLink {
  /** Circuitos en el orden del carril: los del primer diferencial, los del segundo... */
  circuits: LabelCircuit[];
  /** Cuántos circuitos lleva cada diferencial, en orden. */
  groupSizes: number[];
  mainBreakerA: number;
  rcdRatingA: number;
  /** Módulos de cada magnetotérmico. */
  breakerModules: 1 | 2;
}

/** Tamaños máximos de lo que viaja en la dirección. */
const PANEL_LINK_LIMITS = { circuits: 100, groups: 30, controls: 40, controlModules: 6, code: 12, label: 60 };
const SEPARATOR = "|";

/** Parte de la dirección (sin "?") con el cuadro del simulador. */
export function panelToQuery(link: PanelLink): string {
  const params = new URLSearchParams({
    cuadro: "1",
    iga: String(link.mainBreakerA),
    id: String(link.rcdRatingA),
    mod: String(link.breakerModules),
    g: link.groupSizes.join("."),
  });
  const clean = (text: string) => text.replaceAll(SEPARATOR, "/").trim();
  for (const circuit of link.circuits) {
    params.append(
      "c",
      [
        clean(circuit.code),
        clean(circuit.label),
        circuit.breakerA,
        circuit.sectionMm2,
      ].join(SEPARATOR),
    );
  }
  // Lo que solo llevan los añadidos: de qué diferencial de antes cuelgan y los aparatos de mando que van detrás
  for (const [index, circuit] of link.circuits.entries()) {
    if (circuit.hostRcd !== undefined) params.append("h", [index + 1, circuit.hostRcd].join(SEPARATOR));
    for (const control of circuit.controls ?? []) params.append("m", [index + 1, clean(control.code), clean(control.label), control.modules].join(SEPARATOR));
  }
  return params.toString();
}

/**
 * Lee el cuadro del simulador de la dirección. Si no viene o algún dato no
 * vale, devuelve `null` y la página sigue como si no hubiera enlace.
 */
export function panelFromQuery(
  search: string | URLSearchParams,
): PanelLink | null {
  const params =
    typeof search === "string" ? new URLSearchParams(search) : search;
  if (params.get("cuadro") !== "1") return null;
  const rating = (key: string) => {
    const value = Number(params.get(key));
    return Number.isFinite(value) && value > 0 && value <= 1000 ? value : null;
  };
  const mainBreakerA = rating("iga");
  const rcdRatingA = rating("id");
  const entries = params.getAll("c");
  if (
    mainBreakerA === null ||
    rcdRatingA === null ||
    entries.length === 0 ||
    entries.length > PANEL_LINK_LIMITS.circuits
  )
    return null;
  const circuits: LabelCircuit[] = [];
  for (const [index, entry] of entries.entries()) {
    const [code, label, breaker, section, ...rest] = entry.split(SEPARATOR);
    const breakerA = Number(breaker);
    const sectionMm2 = Number(section);
    if (
      rest.length > 0 ||
      !code ||
      code.length > PANEL_LINK_LIMITS.code ||
      label === undefined ||
      label.length > PANEL_LINK_LIMITS.label ||
      !(breakerA > 0 && breakerA <= 1000) ||
      !(sectionMm2 > 0 && sectionMm2 <= 1000)
    )
      return null;
    circuits.push({ id: `cuadro-${index + 1}`, code, label, breakerA, sectionMm2 });
  }
  const groupSizes = (params.get("g") ?? "")
    .split(".")
    .filter((part) => part !== "")
    .map(Number);
  if (
    groupSizes.length > PANEL_LINK_LIMITS.groups ||
    !validGroupSizes(groupSizes, circuits.length)
  )
    return null;
  const whole = (text: string | undefined, max: number) => (text !== undefined && /^\d{1,3}$/.test(text) && Number(text) <= max ? Number(text) : null);
  for (const entry of params.getAll("h")) {
    const [index, host, ...rest] = entry.split(SEPARATOR);
    const circuit = circuits[(whole(index, circuits.length) ?? 0) - 1];
    const hostRcd = whole(host, groupSizes.length);
    if (rest.length > 0 || !circuit || hostRcd === null) return null;
    circuit.hostRcd = hostRcd;
  }
  const controls = params.getAll("m");
  if (controls.length > PANEL_LINK_LIMITS.controls) return null;
  for (const entry of controls) {
    const [index, code, label, size, ...rest] = entry.split(SEPARATOR);
    const circuit = circuits[(whole(index, circuits.length) ?? 0) - 1];
    const modules = whole(size, PANEL_LINK_LIMITS.controlModules);
    if (rest.length > 0 || !circuit || !code || code.length > PANEL_LINK_LIMITS.code || label === undefined || label.length > PANEL_LINK_LIMITS.label || !modules) return null;
    circuit.controls = [...(circuit.controls ?? []), { code, label, modules }];
  }
  return {
    circuits,
    groupSizes,
    mainBreakerA,
    rcdRatingA,
    breakerModules: params.get("mod") === "2" ? 2 : 1,
  };
}
