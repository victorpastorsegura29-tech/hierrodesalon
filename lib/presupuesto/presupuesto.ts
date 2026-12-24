// Presupuesto de una instalación a partir de lo medido en /planos: metros de
// conductor y de tubo, mecanismos, cuadro y mano de obra. También se puede
// hacer a mano, sin plano: entonces solo tiene las partidas que se escriban.
//
// Las cantidades salen del plano. Los precios NO son datos normativos ni de
// ningún catálogo: son precios de partida de la herramienta para que el
// presupuesto no salga vacío, y cada instalador pone los suyos (se guardan en
// su navegador). Todos los importes son sin IVA hasta el total.

import { STANDARD_BREAKER_RATINGS_A, NOMINAL_VOLTAGE } from "@/lib/normativa/rebt";
import { usualRcdRating } from "@/lib/calc/reparto-diferenciales";
import type { PlanExtract } from "@/lib/planos/extracto";
import { DWELLING_RCD } from "@/lib/normativa/rebt";
import { parseWithdrawalDays, type WithdrawalDays } from "./desistimiento";
import { roundCents } from "./redondeo";

export type BudgetChapter = "wiring" | "mechanisms" | "board" | "link" | "labour" | "other";

export const BUDGET_CHAPTER_NAMES: Record<BudgetChapter, string> = {
  wiring: "Conductores y tubos de los circuitos",
  link: "Derivación individual",
  mechanisms: "Mecanismos y cajas",
  board: "Cuadro general de mando y protección",
  labour: "Mano de obra",
  other: "Otros",
};

export const BUDGET_CHAPTER_ORDER: BudgetChapter[] = ["wiring", "link", "mechanisms", "board", "labour", "other"];

/** Nombre del capítulo. En un presupuesto hecho a mano solo hay partidas escritas: se llaman «Partidas», no «Otros». */
export function budgetChapterName(chapter: BudgetChapter, manual: boolean): string {
  return manual && chapter === "other" ? "Partidas" : BUDGET_CHAPTER_NAMES[chapter];
}

/** Unidades de una partida: metros, unidades u horas; m² y kilos, en las del catálogo o escritas a mano. */
export type BudgetUnit = "m" | "ud" | "h" | "m2" | "kg";
export const BUDGET_UNITS: BudgetUnit[] = ["ud", "m", "h", "m2", "kg"];

/** Cómo se escribe la unidad en el presupuesto y en el PDF. */
export function unitLabel(unit: BudgetUnit): string {
  return unit === "m2" ? "m²" : unit;
}

export interface BudgetLine {
  /** Clave estable de la partida: con ella se guarda el precio de cada usuario. */
  id: string;
  chapter: BudgetChapter;
  description: string;
  unit: BudgetUnit;
  quantity: number;
  /** Precio por unidad, sin IVA, en €. */
  price: number;
  /** Cantidad por precio, redondeado a céntimos. */
  amount: number;
  /** De dónde sale la cantidad, en pocas palabras. */
  origin: string;
  /** Artículo del catálogo del que sale (las del plano, si se les eligió material). */
  catalogId?: string;
  /** Referencia del fabricante o del almacén (no sale en el PDF). */
  code?: string;
}

/** Partida añadida a mano por el usuario, escrita o elegida de su catálogo. */
export interface ExtraLine {
  id: string;
  description: string;
  unit: BudgetUnit;
  quantity: number;
  price: number;
  /** Capítulo en el que sale (las escritas a mano, en «Otros» o «Partidas»). */
  chapter?: BudgetChapter;
  /** Artículo del catálogo del que sale, para poder ponerle otra vez su precio. */
  catalogId?: string;
  /** Referencia del fabricante o del almacén (no sale en el PDF). */
  code?: string;
}

const isChapter = (value: unknown): value is BudgetChapter => typeof value === "string" && (BUDGET_CHAPTER_ORDER as string[]).includes(value);

/** Material elegido del catálogo para una partida del plano. */
export interface BudgetMaterial {
  catalogId: string;
  description: string;
  code?: string;
}

export interface BudgetSettings {
  /** Precios propios del usuario, por clave de partida. Lo que no está aquí usa el precio de partida. */
  prices: Record<string, number>;
  /** Material elegido para las partidas del plano, por clave de partida: cambia su descripción. */
  materials: Record<string, BudgetMaterial>;
  /** Cantidades cambiadas a mano, por clave de partida. Valen solo para el plano de `quantitiesFor`. */
  quantities: Record<string, number>;
  /** Fecha del resumen del plano al que pertenecen las cantidades cambiadas. */
  quantitiesFor: string;
  extras: ExtraLine[];
  /** IVA en %. */
  vatPercent: number;
  client: string;
  /** Datos del cliente para el PDF: NIF, domicilio en una línea, teléfono y correo. */
  clientIdNumber: string;
  clientAddress: string;
  clientPhone: string;
  clientEmail: string;
  site: string;
  /** Número o referencia del presupuesto. */
  reference: string;
  /** Validez de la oferta, en días. */
  validityDays: number;
  /** Condiciones que salen en el PDF (forma de pago, plazo, garantía...). Vacío: solo la validez y lo que no incluye. */
  conditions: string;
  /**
   * Días que tiene el cliente para desistir (ver desistimiento.ts): 14 o 30 si es un
   * particular que firma fuera del local, 0 si no le toca; null si no se ha contestado.
   */
  withdrawalDays: WithdrawalDays | 0 | null;
  /** Lo que le cuesta al instalador. Solo para él: nunca sale en el PDF ni en la hoja de cálculo. */
  costs: BudgetCosts;
}

/** Costes de este presupuesto (ver margen.ts). Solo para el instalador. */
export interface BudgetCosts {
  /** Coste por unidad de cada partida, escrito a mano; lo que no está aquí sale del precio de compra del catálogo. */
  lines: Record<string, number>;
  /** Horas de trabajo previstas entre todos; null si no se han escrito. */
  hours: number | null;
  /** Lo que cuesta cada hora de trabajo, en €; null si no se ha escrito. */
  hourCost: number | null;
  /** Otros gastos: desplazamiento, tasas, alquiler de maquinaria... */
  other: number | null;
}

export const EMPTY_BUDGET_COSTS: BudgetCosts = { lines: {}, hours: null, hourCost: null, other: null };

/** Lo más largas que pueden ser las condiciones. */
export const MAX_CONDITIONS = 3000;

/** Punto de partida para quien no tiene escritas sus condiciones. Son un ejemplo: cada instalador pone las suyas. */
export const EXAMPLE_CONDITIONS = [
  "Forma de pago: 50 % al aceptar el presupuesto y 50 % al terminar, por transferencia.",
  "Plazo: empezamos en los 15 días siguientes a la aceptación.",
  "Garantía: la que marca la ley para el trabajo y el material, además de la del fabricante.",
  "Lo que no figure en este presupuesto se presupuesta aparte antes de hacerlo.",
  "No incluye ayudas de albañilería ni pintura.",
].join("\n");

export interface Budget {
  lines: BudgetLine[];
  /** Subtotal de cada capítulo, sin IVA. */
  chapters: Array<{ chapter: BudgetChapter; amount: number }>;
  subtotal: number;
  vatPercent: number;
  vat: number;
  total: number;
}

export const DEFAULT_BUDGET_SETTINGS: BudgetSettings = {
  prices: {},
  materials: {},
  quantities: {},
  quantitiesFor: "",
  extras: [],
  vatPercent: 21,
  client: "",
  clientIdNumber: "",
  clientAddress: "",
  clientPhone: "",
  clientEmail: "",
  site: "",
  reference: "",
  validityDays: 30,
  conditions: "",
  withdrawalDays: null,
  costs: EMPTY_BUDGET_COSTS,
};

// ---------------------------------------------------------------------------
// Precios de partida (criterio de la herramienta, sin IVA). Cada usuario los cambia.
// ---------------------------------------------------------------------------

/** €/m de conductor unipolar de cobre por sección (mm²). */
const CABLE_PRICE: Record<string, number> = { "1.5": 0.3, "2.5": 0.45, "4": 0.75, "6": 1.1, "10": 1.9, "16": 3, "25": 4.6, "35": 6.4, "50": 9 };
/** €/m de conductor ES07Z1-K (AS), libre de halógenos, por sección (mm²). */
const LOW_SMOKE_CABLE_PRICE: Record<string, number> = { "1.5": 0.4, "2.5": 0.65, "4": 1.05, "6": 1.55, "10": 2.65, "16": 4.2, "25": 6.4, "35": 9, "50": 12.6 };
/** €/m de tubo corrugado por diámetro (mm). */
const CONDUIT_PRICE: Record<string, number> = { "16": 0.25, "20": 0.3, "25": 0.45, "32": 0.65, "40": 0.95, "50": 1.4, "63": 2 };
/** € por automático (1P+N) según su intensidad (A). */
const BREAKER_PRICE: Record<string, number> = { "6": 12, "10": 12, "16": 12, "20": 13, "25": 15, "32": 18, "40": 25, "50": 32, "63": 40 };
/** € por diferencial de más de 40 A (el de 40 A es el de siempre: «rcd»). Los de más de 63 A no tienen precio de partida. */
const RCD_PRICE: Record<string, number> = { "63": 95 };

const FIXED_PRICE: Record<string, number> = {
  "mech-light": 3,
  "mech-switch": 8,
  "mech-socket": 8,
  "mech-cooker": 14,
  "mech-hvac": 10,
  "mech-automation": 15,
  "mech-telecom": 12,
  "box-mechanism": 0.4,
  "box-junction": 1.5,
  "rcd": 70,
  "board-box": 30,
  "labour-point": 18,
  "labour-conduit": 1.2,
  "labour-board": 60,
  "labour-board-circuit": 8,
  "labour-link": 3,
  "paperwork": 150,
};

/** Precio de partida de una partida, en €. 0 si no hay ninguno. */
export function defaultPrice(id: string): number {
  const [kind, size] = splitId(id);
  if (kind === "cable") return CABLE_PRICE[size] ?? 0;
  if (kind === "di-cable" || kind === "di-protection") return LOW_SMOKE_CABLE_PRICE[size] ?? 0;
  if (kind === "di-control") return 0.4;
  if (kind === "conduit" || kind === "di-conduit") return CONDUIT_PRICE[size] ?? 0;
  if (kind === "breaker") return BREAKER_PRICE[size] ?? 0;
  // Los de más de 63 A son interruptores de otra clase: sin precio de partida, para no dar uno que se quede muy corto
  if (kind === "main") return BREAKER_PRICE[size] ? BREAKER_PRICE[size] + 10 : 0;
  if (kind === "rcd" && size) return RCD_PRICE[size] ?? 0;
  if (kind === "board-box") return { "12": 20, "24": 30, "36": 45, "48": 60, "72": 90 }[size] ?? FIXED_PRICE["board-box"];
  return FIXED_PRICE[id] ?? 0;
}

function splitId(id: string): [string, string] {
  const at = id.lastIndexOf(":");
  return at < 0 ? [id, ""] : [id.slice(0, at), id.slice(at + 1)];
}

// ---------------------------------------------------------------------------
// Cantidades
// ---------------------------------------------------------------------------

const mm2 = (value: number) => `${String(value).replace(".", ",")} mm²`;
const ceil1 = (value: number) => Math.ceil(value * 10) / 10;

/** Intensidad normalizada más pequeña que no baja de `current`. */
export function nextBreaker(current: number): number {
  return STANDARD_BREAKER_RATINGS_A.find((rating) => rating >= current) ?? STANDARD_BREAKER_RATINGS_A[STANDARD_BREAKER_RATINGS_A.length - 1];
}

/** Módulos de carril que ocupa cada aparato (criterio: 2 por aparato de dos polos, 4 por el de cuatro). */
const MODULES = { breaker: 2, rcd: 2, main: 2, main4: 4 };
/** Cajas de cuadro de empotrar que se ofrecen, en módulos, y reserva que se deja libre (criterio). */
const BOARD_SIZES = [12, 24, 36, 48, 72];
const BOARD_SPARE = 0.2;

type Quantity = Omit<BudgetLine, "price" | "amount">;

/** Partidas con su cantidad sacadas del plano (sin precios). */
export function budgetQuantities(extract: PlanExtract): Quantity[] {
  const lines: Quantity[] = [];
  const margin = 1 + extract.marginPercent / 100;

  // ----- Conductores y tubos de los circuitos -----
  const cable = new Map<number, number>();
  const conduit = new Map<number, number>();
  for (const circuit of extract.circuits) {
    cable.set(circuit.sectionMm2, (cable.get(circuit.sectionMm2) ?? 0) + circuit.cableOrderM);
    conduit.set(circuit.conduitMm, (conduit.get(circuit.conduitMm) ?? 0) + circuit.conduitOrderM);
  }
  for (const [section, meters] of [...cable].sort((a, b) => a[0] - b[0])) {
    lines.push({ id: `cable:${section}`, chapter: "wiring", description: `Conductor H07V-K de ${mm2(section)}`, unit: "m", quantity: Math.ceil(meters), origin: "Fase, neutro y protección, con el margen" });
  }
  for (const [diameter, meters] of [...conduit].sort((a, b) => a[0] - b[0])) {
    lines.push({ id: `conduit:${diameter}`, chapter: "wiring", description: `Tubo corrugado de ${diameter} mm`, unit: "m", quantity: Math.ceil(meters), origin: "Medido en el plano, con el margen" });
  }

  // ----- Derivación individual -----
  const di = extract.individualLine;
  if (di) {
    const length = di.lengthM * margin;
    const polar = di.phases === 3 ? 4 : 2;
    lines.push({ id: `di-cable:${di.sectionMm2}`, chapter: "link", description: `Conductor ES07Z1-K (AS) de ${mm2(di.sectionMm2)} (fase y neutro)`, unit: "m", quantity: Math.ceil(length * polar), origin: `${polar} hilos de ${String(ceil1(di.lengthM)).replace(".", ",")} m` });
    lines.push({ id: `di-protection:${di.protectionMm2}`, chapter: "link", description: `Conductor de protección de ${mm2(di.protectionMm2)}`, unit: "m", quantity: Math.ceil(length), origin: "ITC-BT-18, tabla 2" });
    lines.push({ id: `di-control:${di.controlWireMm2}`, chapter: "link", description: `Hilo de mando de ${mm2(di.controlWireMm2)}`, unit: "m", quantity: Math.ceil(length), origin: "ITC-BT-15" });
    lines.push({ id: `di-conduit:${di.conduitMm}`, chapter: "link", description: `Tubo de ${di.conduitMm} mm de la derivación`, unit: "m", quantity: Math.ceil(length * di.conduits), origin: di.conduits > 1 ? `${di.conduits} tubos` : "ITC-BT-15" });
    lines.push({ id: "labour-link", chapter: "labour", description: "Tendido de la derivación individual", unit: "m", quantity: Math.ceil(length), origin: "Metros de derivación" });
  }

  // ----- Mecanismos y cajas -----
  const count = (...kinds: Array<keyof PlanExtract["counts"]>) => kinds.reduce((sum, kind) => sum + (extract.counts[kind] ?? 0), 0);
  const mechanisms: Array<[string, string, number]> = [
    ["mech-light", "Punto de luz (caja, borne y portalámparas)", count("light")],
    ["mech-switch", "Interruptor o conmutador", count("switch")],
    ["mech-socket", "Base de enchufe 16 A 2P+T", count("socket", "wetSocket", "washer", "dryer")],
    ["mech-cooker", "Base de enchufe 25 A 2P+T (cocina y horno)", count("cooker")],
    ["mech-hvac", "Caja de conexión de calefacción o aire acondicionado", count("heating", "airConditioning")],
    ["mech-automation", "Punto de domótica o seguridad", count("automation")],
    ["mech-telecom", "Toma de telecomunicaciones (TV, teléfono o datos)", count("telecom")],
  ];
  for (const [id, description, quantity] of mechanisms) {
    if (quantity > 0) lines.push({ id, chapter: "mechanisms", description, unit: "ud", quantity, origin: "Símbolos del plano" });
  }
  const mechanismBoxes = count("switch", "socket", "wetSocket", "washer", "dryer", "cooker", "heating", "airConditioning", "automation", "telecom");
  if (mechanismBoxes > 0) lines.push({ id: "box-mechanism", chapter: "mechanisms", description: "Caja de mecanismo empotrada", unit: "ud", quantity: mechanismBoxes, origin: "Una por mecanismo" });
  const rooms = Math.max(1, extract.rooms.length);
  lines.push({ id: "box-junction", chapter: "mechanisms", description: "Caja de registro", unit: "ud", quantity: rooms, origin: "Una por estancia (criterio)" });

  // ----- Cuadro -----
  const breakers = new Map<number, number>();
  for (const circuit of extract.circuits) breakers.set(circuit.breakerA, (breakers.get(circuit.breakerA) ?? 0) + 1);
  const threePhase = di?.phases === 3;
  const mainA =
    extract.dwelling?.mainBreakerA ??
    (extract.plannedPowerW !== null
      ? nextBreaker(extract.plannedPowerW / (threePhase ? Math.sqrt(3) * NOMINAL_VOLTAGE.threePhase : NOMINAL_VOLTAGE.singlePhase))
      : 25);
  const rcds = Math.max(1, extract.dwelling?.rcdCount ?? Math.ceil(extract.circuits.length / DWELLING_RCD.circuitsPerRcd));
  lines.push({ id: `main:${mainA}`, chapter: "board", description: `Interruptor general automático ${threePhase ? "4P" : "2P"} de ${mainA} A`, unit: "ud", quantity: 1, origin: extract.dwelling ? "Grado de electrificación" : "Potencia prevista" });
  const rcdA = usualRcdRating(mainA);
  lines.push({ id: rcdA === 40 ? "rcd" : `rcd:${rcdA}`, chapter: "board", description: `Interruptor diferencial 2P ${rcdA} A 30 mA`, unit: "ud", quantity: rcds, origin: extract.dwelling ? "ITC-BT-25" : "Uno por cada cinco circuitos (criterio)" });
  for (const [rating, quantity] of [...breakers].sort((a, b) => a[0] - b[0])) {
    lines.push({ id: `breaker:${rating}`, chapter: "board", description: `Interruptor automático 1P+N de ${rating} A`, unit: "ud", quantity, origin: "Uno por circuito" });
  }
  const modules = (threePhase ? MODULES.main4 : MODULES.main) + rcds * MODULES.rcd + extract.circuits.length * MODULES.breaker;
  const needed = modules * (1 + BOARD_SPARE);
  const size = BOARD_SIZES.find((option) => option >= needed) ?? BOARD_SIZES[BOARD_SIZES.length - 1];
  // Un cuadro que no cabe en la mayor va en varias
  const boxes = Math.max(1, Math.ceil(needed / size));
  lines.push({ id: `board-box:${size}`, chapter: "board", description: `Caja de cuadro de empotrar de ${size} módulos`, unit: "ud", quantity: boxes, origin: `${modules} módulos ocupados y un 20 % libre` });

  // ----- Mano de obra -----
  const points = count("light", "switch", "socket", "wetSocket", "washer", "dryer", "cooker", "heating", "airConditioning", "automation");
  const conduitTotal = [...conduit.values()].reduce((sum, value) => sum + value, 0);
  lines.push({ id: "labour-conduit", chapter: "labour", description: "Tendido de tubo y cableado de los circuitos", unit: "m", quantity: Math.ceil(conduitTotal), origin: "Metros de tubo" });
  lines.push({ id: "labour-point", chapter: "labour", description: "Montaje y conexión de mecanismos y puntos de luz", unit: "ud", quantity: points, origin: "Puntos del plano" });
  lines.push({ id: "labour-board", chapter: "labour", description: "Montaje del cuadro", unit: "ud", quantity: 1, origin: "" });
  lines.push({ id: "labour-board-circuit", chapter: "labour", description: "Conexión de cada circuito en el cuadro", unit: "ud", quantity: extract.circuits.length, origin: "Uno por circuito" });

  // ----- Otros -----
  lines.push({ id: "paperwork", chapter: "other", description: "Memoria técnica, certificado y tramitación", unit: "ud", quantity: 1, origin: "" });

  return lines;
}

/**
 * Lo que está dibujado en el plano y no sale en las partidas, porque /planos no
 * mide su cable: quien presupuesta tiene que añadirlo.
 */
export function budgetGaps(extract: PlanExtract): string[] {
  const gaps: string[] = [];
  const ev = extract.counts.ev ?? 0;
  if (ev > 0) gaps.push(`${ev === 1 ? "el punto" : `los ${ev} puntos`} de recarga de vehículo eléctrico, con su circuito y su diferencial`);
  if ((extract.counts.telecom ?? 0) > 0) gaps.push("el cable y el tubo de las tomas de telecomunicaciones (las tomas sí están)");
  if (!extract.individualLine) gaps.push("la derivación individual");
  return gaps;
}

/**
 * Presupuesto completo con los precios del usuario (o los de partida). Sin
 * plano (`extract` null) solo lleva las partidas escritas a mano.
 */
export function buildBudget(extract: PlanExtract | null, settings: BudgetSettings): Budget {
  const lines: BudgetLine[] = (extract ? budgetQuantities(extract) : []).map((line) => {
    const quantity = (settings.quantitiesFor === extract?.createdAt ? settings.quantities[line.id] : undefined) ?? line.quantity;
    const price = settings.prices[line.id] ?? defaultPrice(line.id);
    const material = settings.materials[line.id];
    const chosen: Partial<BudgetLine> = material ? { description: material.description, catalogId: material.catalogId, ...(material.code ? { code: material.code } : {}) } : {};
    return { ...line, ...chosen, quantity, price, amount: roundCents(quantity * price) };
  });
  for (const extra of settings.extras) {
    lines.push({
      id: extra.id,
      chapter: extra.chapter ?? "other",
      description: extra.description,
      unit: extra.unit,
      quantity: extra.quantity,
      price: extra.price,
      amount: roundCents(extra.quantity * extra.price),
      origin: extra.catalogId ? "De tu catálogo" : "Añadida a mano",
      ...(extra.catalogId ? { catalogId: extra.catalogId } : {}),
      ...(extra.code ? { code: extra.code } : {}),
    });
  }
  const chapters = BUDGET_CHAPTER_ORDER.map((chapter) => ({ chapter, amount: roundCents(lines.filter((line) => line.chapter === chapter).reduce((sum, line) => sum + line.amount, 0)) })).filter(
    (item) => lines.some((line) => line.chapter === item.chapter),
  );
  const subtotal = roundCents(chapters.reduce((sum, item) => sum + item.amount, 0));
  const vat = roundCents((subtotal * settings.vatPercent) / 100);
  return { lines, chapters, subtotal, vatPercent: settings.vatPercent, vat, total: roundCents(subtotal + vat) };
}

/**
 * El presupuesto tal como se entrega (PDF y hoja de cálculo): sin las partidas
 * añadidas que se quedaron vacías (sin descripción y sin importe), que en el
 * papel serían una fila en blanco. Los importes no cambian.
 */
export function deliverableBudget(budget: Budget): Budget {
  const lines = budget.lines.filter((line) => line.description.trim() !== "" || line.amount !== 0);
  if (lines.length === budget.lines.length) return budget;
  return { ...budget, lines, chapters: budget.chapters.filter((item) => lines.some((line) => line.chapter === item.chapter)) };
}

// ---------------------------------------------------------------------------
// Ajustes guardados
// ---------------------------------------------------------------------------

export const BUDGET_STORAGE_KEY = "instalacalc:presupuesto:ajustes:v1";

const isNumberRecord = (value: unknown): value is Record<string, number> =>
  typeof value === "object" && value !== null && Object.values(value).every((item) => typeof item === "number" && Number.isFinite(item) && item >= 0);

const amount = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value >= 0 && value < 1e7 ? value : null);

/** Lee los costes guardados; lo que falte o esté mal se queda sin escribir. */
export function parseBudgetCosts(raw: unknown): BudgetCosts {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return structuredClone(EMPTY_BUDGET_COSTS);
  const value = raw as Partial<Record<keyof BudgetCosts, unknown>>;
  const lines: Record<string, number> = {};
  if (value.lines !== null && typeof value.lines === "object" && !Array.isArray(value.lines)) {
    for (const [id, cost] of Object.entries(value.lines as Record<string, unknown>).slice(0, 400)) {
      const parsed = amount(cost);
      if (id.length > 0 && id.length <= 80 && parsed !== null) lines[id] = parsed;
    }
  }
  return { lines, hours: amount(value.hours), hourCost: amount(value.hourCost), other: amount(value.other) };
}

/** Lee los ajustes guardados; lo que falte o esté mal toma el valor de partida. */
export function parseBudgetSettings(raw: string | null): BudgetSettings {
  if (!raw) return structuredClone(DEFAULT_BUDGET_SETTINGS);
  try {
    const value = JSON.parse(raw) as Partial<BudgetSettings>;
    const text = (item: unknown) => (typeof item === "string" ? item : "");
    const materials: Record<string, BudgetMaterial> = {};
    if (value.materials !== null && typeof value.materials === "object" && !Array.isArray(value.materials)) {
      for (const [lineId, raw] of Object.entries(value.materials as Record<string, unknown>).slice(0, 200)) {
        const item = raw as Partial<BudgetMaterial> | null;
        if (lineId.length > 80 || typeof item?.catalogId !== "string" || item.catalogId.length > 80 || typeof item.description !== "string" || item.description.trim() === "") continue;
        materials[lineId] = { catalogId: item.catalogId, description: item.description.slice(0, 300) };
        if (typeof item.code === "string" && item.code.trim() !== "") materials[lineId].code = item.code.trim().slice(0, 40);
      }
    }
    return {
      prices: isNumberRecord(value.prices) ? value.prices : {},
      materials,
      quantities: isNumberRecord(value.quantities) ? value.quantities : {},
      quantitiesFor: text(value.quantitiesFor),
      extras: Array.isArray(value.extras)
        ? value.extras
            .filter(
              (item): item is ExtraLine =>
                typeof item?.id === "string" &&
                typeof item.description === "string" &&
                BUDGET_UNITS.includes(item.unit) &&
                Number.isFinite(item.quantity) &&
                item.quantity >= 0 &&
                Number.isFinite(item.price) &&
                item.price >= 0,
            )
            .map((item) => {
              const extra: ExtraLine = { id: item.id, description: item.description, unit: item.unit, quantity: item.quantity, price: item.price };
              if (isChapter(item.chapter) && item.chapter !== "other") extra.chapter = item.chapter;
              if (typeof item.catalogId === "string" && item.catalogId.length > 0 && item.catalogId.length <= 80) extra.catalogId = item.catalogId;
              if (typeof item.code === "string" && item.code.trim() !== "") extra.code = item.code.trim().slice(0, 40);
              return extra;
            })
        : [],
      vatPercent: typeof value.vatPercent === "number" && value.vatPercent >= 0 && value.vatPercent <= 100 ? value.vatPercent : DEFAULT_BUDGET_SETTINGS.vatPercent,
      client: text(value.client),
      clientIdNumber: text(value.clientIdNumber),
      clientAddress: text(value.clientAddress),
      clientPhone: text(value.clientPhone),
      clientEmail: text(value.clientEmail),
      site: text(value.site),
      reference: text(value.reference),
      validityDays: typeof value.validityDays === "number" && value.validityDays > 0 ? Math.round(value.validityDays) : DEFAULT_BUDGET_SETTINGS.validityDays,
      conditions: text(value.conditions).slice(0, MAX_CONDITIONS),
      withdrawalDays: parseWithdrawalDays(value.withdrawalDays),
      costs: parseBudgetCosts(value.costs),
    };
  } catch {
    return structuredClone(DEFAULT_BUDGET_SETTINGS);
  }
}
