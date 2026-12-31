// Expediente vacío, expedientes de ejemplo y piezas para crear circuitos y
// diferenciales con los valores habituales. También valida los borradores que
// se guardan en el navegador.

import { z } from "zod";
import {
  DWELLING_CIRCUITS,
  DWELLING_RCD,
  ELECTRIFICATION_MIN_POWER_W,
  NOMINAL_VOLTAGE,
  type DwellingCircuitCode,
  type ElectrificationGrade,
  type LineType,
} from "@/lib/normativa/rebt";
import { assignDwellingRcds, CONFLICTIVE_DWELLING_CODES, usualRcdRating } from "@/lib/calc/reparto-diferenciales";
import { MAX_UNIT_SKETCHES, planSketchSchema } from "@/lib/planos/lamina/boceto";
import { dwellingCircuitPower, isDwelling } from "./calculo";
import { LINE_METHOD_IDS } from "./metodos";
import type { Bathroom, Circuit, Dossier, Line, LinkLine, Rcd, RegionCode, Verification } from "./tipos";

export { assignDwellingRcds, CONFLICTIVE_DWELLING_CODES };

/** Identificador corto para circuitos y diferenciales nuevos. */
export function makeId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

function baseLine(lineType: LineType): Line {
  return {
    lineType,
    powerW: null,
    powerFactor: 1,
    lengthM: null,
    sectionMm2: null,
    material: "copper",
    insulation: "PVC",
    method: "B",
    manualAmpacityA: null,
    correctionFactor: 1,
    protectionA: null,
    cable: "",
  };
}

function linkLine(lineType: LineType): LinkLine {
  return { ...baseLine(lineType), system: "", conduitMm: null };
}

/**
 * Textos de partida de los volúmenes de un baño. Resumen de la tabla 1 de la
 * ITC-BT-27 (mecanismos y otros aparatos fijos); el usuario puede cambiarlos.
 */
export const BATHROOM_DEFAULT_VOLUMES: Bathroom["volumes"] = [
  { mechanisms: "No permitidos", devices: "Solo los previstos para el volumen 0 (IPX7)" },
  { mechanisms: "No permitidos, salvo interruptores de MBTS a 12 V", devices: "A MBTS de 12 V; calentador de agua con diferencial de 30 mA (IPX4)" },
  {
    mechanisms: "No permitidos, salvo MBTS o bloque para afeitadora",
    devices: "Luminarias, ventiladores y calefactores con diferencial de 30 mA (IPX4)",
  },
  { mechanisms: "Bases protegidas con diferencial de 30 mA", devices: "Aparatos protegidos con diferencial de 30 mA" },
];

const EMPTY_POOL_VOLUMES = [
  { mechanisms: "", devices: "" },
  { mechanisms: "", devices: "" },
  { mechanisms: "", devices: "" },
];

/** Clave del borrador de /documentos en el almacenamiento del navegador. */
export const DOSSIER_DRAFT_KEY = "instalacalc:documentos:borrador:v1";

/** Fecha de hoy en formato AAAA-MM-DD (hora local). */
export function todayIso(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/** Expediente en blanco: una vivienda monofásica sin datos. */
export function emptyDossier(date: string = todayIso()): Dossier {
  const party = { name: "", idNumber: "", address: "", postalCode: "", town: "", province: "", email: "", phone: "" };
  return {
    version: 1,
    region: "valencia",
    kind: "dwelling",
    work: "new",
    existing: { hadProject: null, projectKw: null, majorModification: null },
    fireRisk: false,
    holder: { ...party },
    representative: { name: "", idNumber: "" },
    site: { address: "", postalCode: "", town: "", province: "", phone: "", cadastralRef: "", use: "Vivienda", surfaceM2: null, capacity: "", parkingSpaces: null },
    supply: { lineType: "singlePhase", distributor: "", cups: "", plannedPowerW: ELECTRIFICATION_MIN_POWER_W.basic, grade: "basic", inverterKw: null, solarModules: "" },
    installer: {
      company: "",
      companyId: "",
      registration: "",
      installerName: "",
      installerId: "",
      category: "IBTB",
      specialities: [],
      address: "",
      town: "",
      phone: "",
      email: "",
    },
    designer: { signs: false, name: "", collegiateNumber: "", college: "" },
    link: {
      cgp: { present: false, location: "", feed: null, mounting: null, scheme: "", ratedA: null, fuseA: null },
      lga: { ...linkLine("threePhase"), present: false },
      meters: { inScope: false, placement: "cpm", otherPlace: "", centralisations: null, totalMeters: null, mainSwitchA: null, extinguisher: "" },
      di: linkLine("singlePhase"),
      earth: { electrode: "", bondConductor: "", resistanceOhm: null, conductiveLocation: false },
    },
    board: {
      location: "",
      mainBreakerA: 25,
      mainBreakingKa: 6,
      mainRcd: { present: false, ratedA: null, sensitivityMa: null },
      rcds: [],
      surge: "",
      surgeOtherLevels: "",
    },
    circuits: [],
    bathroom: { present: false, volumes: BATHROOM_DEFAULT_VOLUMES.map((volume) => ({ ...volume })), equipotential: true, accessibleParts: "" },
    specialPremises: [],
    otherInstallations: [],
    pool: { present: false, kind: "pool", volumes: EMPTY_POOL_VOLUMES.map((volume) => ({ ...volume })), equipotential: "", accessibleParts: "", powerKw: null },
    ev: { present: false, powerKw: null, schemes: [], outdoor: false, mode4: false, existingResidentialGarage: false },
    layoutNote: "",
    locationNote: "",
    verification: { insulationMohm: null, earthResistanceOhm: null, rcdTripOk: false, continuityOk: false, inspectionReference: "", notes: "", reportLimits: null },
    signature: { place: "", date },
    plan: null,
    sketches: [],
    agenda: null,
  };
}

// ---------------------------------------------------------------------------
// Circuitos y diferenciales
// ---------------------------------------------------------------------------

export function newRcd(id: string = makeId("id"), ratedA: number | null = 40): Rcd {
  return { id, ratedA, sensitivityMa: DWELLING_RCD.sensitivityMa, type: "A" };
}

/** Circuito en blanco de la clase de línea indicada. */
export function newCircuit(lineType: LineType, id: string = makeId("c")): Circuit {
  return { ...baseLine(lineType), id, code: "", name: "", use: "power", dwellingCode: null, points: null, rcdId: "", conduitMm: null, cable: "H07V-K" };
}

/** Puntos de utilización con los que se rellena cada circuito de vivienda si el usuario no dice otra cosa. */
const DEFAULT_POINTS: Partial<Record<DwellingCircuitCode, number>> = { C1: 20, C2: 18, C3: 2, C4: 3, C5: 6, C10: 1 };

/** Potencia de partida de los circuitos sin potencia por toma (calefacción, aire acondicionado y domótica), en W. */
const DEFAULT_FIXED_POWER_W: Partial<Record<DwellingCircuitCode, number>> = { C8: 5750, C9: 3500, C11: 1000 };

/**
 * Circuito de vivienda con las características mínimas de la tabla 1 de la
 * ITC-BT-25: automático, sección, tubo y potencia prevista según sus puntos.
 */
export function dwellingCircuit(code: DwellingCircuitCode, options: { id?: string; label?: string; points?: number; lengthM?: number | null; rcdId?: string } = {}): Circuit {
  const spec = DWELLING_CIRCUITS[code];
  const points = options.points ?? DEFAULT_POINTS[code] ?? null;
  const powerW = points !== null ? dwellingCircuitPower(code, points) : null;
  return {
    ...baseLine("singlePhase"),
    id: options.id ?? makeId("c"),
    code: options.label ?? code,
    name: spec.name,
    use: code === "C1" ? "lighting" : "power",
    dwellingCode: code,
    points,
    powerW: powerW ?? DEFAULT_FIXED_POWER_W[code] ?? null,
    lengthM: options.lengthM ?? null,
    sectionMm2: spec.sectionMm2,
    protectionA: spec.breakerA,
    conduitMm: spec.conduitMm,
    rcdId: options.rcdId ?? "",
    cable: "H07V-K",
  };
}

/** Circuitos mínimos de la electrificación básica (C1 a C5). ITC-BT-25, apdo. 2.3.1. */
export const BASIC_DWELLING_CODES: ReadonlyArray<DwellingCircuitCode> = ["C1", "C2", "C3", "C4", "C5"];

/**
 * Circuitos y diferenciales de partida de una vivienda: los cinco de la
 * electrificación básica más los equipos indicados, con un diferencial por
 * cada cinco circuitos (ITC-BT-25, apdo. 2.3) y los circuitos conflictivos
 * (lavadora, calefacción, aire y secadora) separados en el último.
 */
export function dwellingStarter(extra: ReadonlyArray<DwellingCircuitCode>, mainBreakerA: number | null, ids?: (index: number) => string): { circuits: Circuit[]; rcds: Rcd[] } {
  const codes = [...BASIC_DWELLING_CODES, ...extra.filter((code) => !BASIC_DWELLING_CODES.includes(code))];
  const rcdCount = Math.max(1, Math.ceil(codes.length / DWELLING_RCD.circuitsPerRcd));
  const rcds = Array.from({ length: rcdCount }, (_, index) => newRcd(ids ? `id${index + 1}` : makeId("id"), usualRcdRating(mainBreakerA)));
  const rcdOf = assignDwellingRcds(codes, rcds.map((rcd) => rcd.id));
  const circuits = codes.map((code, index) => dwellingCircuit(code, { id: ids ? ids(index) : undefined, rcdId: rcdOf[index] }));
  return { circuits, rcds };
}

/** Potencia prevista e interruptor general habituales de cada grado de electrificación. */
export function gradeDefaults(grade: ElectrificationGrade): { plannedPowerW: number; mainBreakerA: number } {
  const plannedPowerW = ELECTRIFICATION_MIN_POWER_W[grade];
  return { plannedPowerW, mainBreakerA: plannedPowerW / NOMINAL_VOLTAGE.singlePhase };
}

// ---------------------------------------------------------------------------
// Ejemplos (datos inventados, para probar la herramienta)
// ---------------------------------------------------------------------------

export type ExampleName = "dwelling" | "premises";

/** Expediente de ejemplo con datos inventados. Todos los nombres dicen «ejemplo». */
/** Localidad de cada comunidad para el ejemplo. Los códigos postales acabados en 000 no son de ninguna calle. */
const EXAMPLE_PLACES: Record<RegionCode, { town: string; province: string; postalCode: string }> = {
  valencia: { town: "València", province: "Valencia", postalCode: "46000" },
  andalucia: { town: "Sevilla", province: "Sevilla", postalCode: "41000" },
  aragon: { town: "Zaragoza", province: "Zaragoza", postalCode: "50000" },
  asturias: { town: "Oviedo", province: "Asturias", postalCode: "33000" },
  baleares: { town: "Palma", province: "Illes Balears", postalCode: "07000" },
  canarias: { town: "Las Palmas de Gran Canaria", province: "Las Palmas", postalCode: "35000" },
  cantabria: { town: "Santander", province: "Cantabria", postalCode: "39000" },
  "castilla-la-mancha": { town: "Toledo", province: "Toledo", postalCode: "45000" },
  cataluna: { town: "Barcelona", province: "Barcelona", postalCode: "08000" },
  euskadi: { town: "Bilbao", province: "Bizkaia", postalCode: "48000" },
  extremadura: { town: "Badajoz", province: "Badajoz", postalCode: "06000" },
  galicia: { town: "A Coruña", province: "A Coruña", postalCode: "15000" },
  "la-rioja": { town: "Logroño", province: "La Rioja", postalCode: "26000" },
  madrid: { town: "Madrid", province: "Madrid", postalCode: "28000" },
  murcia: { town: "Murcia", province: "Murcia", postalCode: "30000" },
  navarra: { town: "Pamplona", province: "Navarra", postalCode: "31000" },
  ceuta: { town: "Ceuta", province: "Ceuta", postalCode: "51000" },
  melilla: { town: "Melilla", province: "Melilla", postalCode: "52000" },
  // Sin impreso propio: Castilla y León
  general: { town: "Valladolid", province: "Valladolid", postalCode: "47000" },
};

/** La vivienda de ejemplo como si estuviera en esa comunidad: solo para enseñar cómo sale su impreso. */
export function regionExample(region: RegionCode, date: string = todayIso()): Dossier {
  const dossier = { ...exampleDossier("dwelling", date), region };
  const place = EXAMPLE_PLACES[region];
  dossier.holder = { ...dossier.holder, ...place };
  dossier.site = { ...dossier.site, ...place };
  dossier.installer = { ...dossier.installer, town: place.town, phone: "900 000 000" };
  dossier.signature = { place: place.town, date };
  return dossier;
}

/** Fecha del plano del piso de ejemplo (lib/documentos/ejemplo-plano.json): con ella se reconoce su dibujo. */
export const EXAMPLE_PLAN_DATE = "2026-12-24T09:00:00.000Z";

export function exampleDossier(name: ExampleName = "dwelling", date: string = todayIso()): Dossier {
  const dossier = emptyDossier(date);
  dossier.holder = {
    name: "María Ejemplo García",
    idNumber: "00000000T",
    address: "Calle de la Prueba, 1, 2.º A",
    postalCode: "46000",
    town: "València",
    province: "Valencia",
    email: "titular@ejemplo.es",
    phone: "600 000 000",
  };
  dossier.installer = {
    company: "Instalaciones Eléctricas Ejemplo, S.L.",
    companyId: "B00000000",
    registration: "00000",
    installerName: "Pedro Ejemplo Martí",
    installerId: "00000001R",
    category: "IBTB",
    specialities: [],
    address: "Polígono de la Prueba, nave 3",
    town: "València",
    phone: "960 000 000",
    email: "instalador@ejemplo.es",
  };
  dossier.signature = { place: "València", date };
  dossier.supply.distributor = "Distribuidora de la zona (ejemplo)";

  if (name === "dwelling") {
    dossier.kind = "dwelling";
    dossier.site = {
      address: "Calle de la Prueba, 1, 2.º A",
      postalCode: "46000",
      town: "València",
      province: "Valencia",
      phone: "",
      cadastralRef: "0000000AA0000A0001AA",
      use: "Vivienda",
      surfaceM2: 95,
      capacity: "",
      parkingSpaces: null,
    };
    dossier.supply = { ...dossier.supply, lineType: "singlePhase", grade: "high", plannedPowerW: ELECTRIFICATION_MIN_POWER_W.high };
    dossier.link.meters = { ...dossier.link.meters, inScope: false, placement: "concentratedRoom", centralisations: 1 };
    dossier.link.di = {
      ...linkLine("singlePhase"),
      cable: "ES07Z1-K (AS)",
      system: "Tubo empotrado en obra",
      conduitMm: 40,
      lengthM: 14,
      sectionMm2: 16,
      protectionA: 63,
    };
    dossier.link.earth = {
      electrode: "Toma de tierra del edificio (anillo de cobre desnudo de 35 mm²)",
      bondConductor: "Línea principal de tierra de cobre de 16 mm²",
      resistanceOhm: 18,
      conductiveLocation: false,
    };
    dossier.board = {
      location: "Recibidor, junto a la puerta de entrada",
      mainBreakerA: 40,
      mainBreakingKa: 6,
      mainRcd: { present: false, ratedA: null, sensitivityMa: null },
      rcds: [newRcd("id1", 40), newRcd("id2", 40)],
      surge: "Tipo 2, In 20 kA, Up 1,5 kV",
      surgeOtherLevels: "",
    };
    const lengths: Record<string, number> = { C1: 22, C2: 20, C3: 10, C4: 12, C5: 14, C9: 15, C10: 9 };
    // Como en la obra: alumbrado, tomas, cocina y baño en el primero; lavadora, aire y secadora juntos detrás del segundo
    const rcdOf: Record<string, string> = { C1: "id1", C2: "id1", C3: "id1", C5: "id1", C4: "id2", C9: "id2", C10: "id2" };
    dossier.circuits = (["C1", "C2", "C3", "C4", "C5", "C9", "C10"] as DwellingCircuitCode[]).map((code) =>
      dwellingCircuit(code, { id: code.toLowerCase(), points: code === "C1" ? 22 : undefined, lengthM: lengths[code], rcdId: rcdOf[code] }),
    );
    dossier.bathroom.present = true;
    dossier.bathroom.accessibleParts = "Tuberías metálicas y marco de la mampara";
    dossier.layoutNote = "Cuadro general en el recibidor, a 1,6 m del suelo. Canalizaciones empotradas en tabiques y falso techo.";
    dossier.locationNote = "Edificio de viviendas con acceso por la calle de la Prueba, portal 1. Vivienda en la segunda planta, puerta A.";
    dossier.verification = { insulationMohm: 150, earthResistanceOhm: 18, rcdTripOk: true, continuityOk: true, inspectionReference: "", notes: "", reportLimits: null };
    return dossier;
  }

  // Local comercial pequeño, trifásico
  dossier.kind = "premises";
  dossier.site = {
    address: "Avenida del Ejemplo, 12, bajo",
    postalCode: "46000",
    town: "València",
    province: "Valencia",
    phone: "",
    cadastralRef: "0000000AA0000A0002BB",
    use: "Tienda de ropa",
    surfaceM2: 38,
    capacity: "",
    parkingSpaces: null,
  };
  dossier.supply = { ...dossier.supply, lineType: "threePhase", plannedPowerW: 15000 };
  dossier.link.cgp = { present: false, location: "", feed: null, mounting: null, scheme: "", ratedA: null, fuseA: null };
  dossier.link.meters = { ...dossier.link.meters, inScope: true, placement: "cpm" };
  dossier.link.di = {
    ...linkLine("threePhase"),
    cable: "RZ1-K (AS) 0,6/1 kV",
    system: "Tubo empotrado en obra",
    insulation: "XLPE",
    conduitMm: 40,
    lengthM: 12,
    sectionMm2: 10,
    protectionA: 63,
  };
  dossier.link.earth = {
    electrode: "Dos picas de acero cobreado de 2 m",
    bondConductor: "Cobre desnudo de 35 mm²",
    resistanceOhm: 22,
    conductiveLocation: false,
  };
  dossier.board = {
    location: "Trastienda, a 1,5 m del suelo",
    mainBreakerA: 25,
    mainBreakingKa: 6,
    mainRcd: { present: false, ratedA: null, sensitivityMa: null },
    rcds: [newRcd("id1", 40), newRcd("id2", 40), newRcd("id3", 40)],
    surge: "Tipo 2, In 20 kA, Up 1,5 kV",
    surgeOtherLevels: "",
  };
  const circuit = (id: string, code: string, label: string, values: Partial<Circuit>): Circuit => ({
    ...newCircuit("singlePhase", id),
    code,
    name: label,
    cable: "ES07Z1-K (AS)",
    ...values,
  });
  dossier.circuits = [
    circuit("a1", "A1", "Alumbrado de la sala", { use: "lighting", powerW: 900, lengthM: 18, sectionMm2: 1.5, protectionA: 10, conduitMm: 16, points: 14, rcdId: "id1" }),
    circuit("a2", "A2", "Alumbrado del escaparate y rótulo", { use: "lighting", powerW: 700, lengthM: 15, sectionMm2: 1.5, protectionA: 10, conduitMm: 16, points: 8, rcdId: "id2" }),
    circuit("a3", "A3", "Alumbrado de emergencia", { use: "lighting", powerW: 60, lengthM: 20, sectionMm2: 1.5, protectionA: 10, conduitMm: 16, points: 5, rcdId: "id3" }),
    circuit("f1", "F1", "Tomas de la sala y caja", { powerW: 2500, lengthM: 20, sectionMm2: 2.5, protectionA: 16, conduitMm: 20, points: 8, rcdId: "id1" }),
    circuit("f2", "F2", "Tomas de la trastienda", { powerW: 2000, lengthM: 14, sectionMm2: 2.5, protectionA: 16, conduitMm: 20, points: 4, rcdId: "id2" }),
    circuit("f3", "F3", "Climatización", {
      lineType: "threePhase",
      powerW: 6000,
      powerFactor: 0.85,
      lengthM: 16,
      sectionMm2: 2.5,
      protectionA: 16,
      conduitMm: 20,
      points: 1,
      rcdId: "id3",
    }),
    circuit("f4", "F4", "Termo eléctrico", { powerW: 1500, lengthM: 10, sectionMm2: 2.5, protectionA: 16, conduitMm: 20, points: 1, rcdId: "id2" }),
  ];
  dossier.layoutNote = "Cuadro general en la trastienda. Canalizaciones empotradas y por falso techo registrable.";
  dossier.locationNote = "Local en planta baja con acceso directo desde la avenida del Ejemplo.";
  dossier.verification = { insulationMohm: 200, earthResistanceOhm: 22, rcdTripOk: true, continuityOk: true, inspectionReference: "", notes: "", reportLimits: null };
  return dossier;
}

/** Aislamiento escrito a mano. Si había uno del acta, se sigue comparando con su mínimo hasta que se borre la casilla. */
export function setInsulation(verification: Verification, value: number | null): void {
  verification.insulationMohm = value;
  // Quien escribe la medida responde de haber medido todos los circuitos
  if (verification.reportLimits) verification.reportLimits.unmeasuredCircuits = 0;
  dropUnusedLimits(verification);
}

/** Tierra medida escrita a mano. Al borrar la casilla se olvida el límite del acta. */
export function setMeasuredEarth(verification: Verification, value: number | null): void {
  verification.earthResistanceOhm = value;
  if (value === null && verification.reportLimits) verification.reportLimits.earthOhm = null;
  dropUnusedLimits(verification);
}

function dropUnusedLimits(verification: Verification): void {
  if (verification.insulationMohm === null && (verification.reportLimits?.earthOhm ?? null) === null) verification.reportLimits = null;
}

// ---------------------------------------------------------------------------
// Borradores guardados
// ---------------------------------------------------------------------------

const nullableNumber = z.number().finite().nullable();
const lineTypeSchema = z.enum(["singlePhase", "threePhase"]);

const lineShape = {
  lineType: lineTypeSchema,
  powerW: nullableNumber,
  powerFactor: z.number().gt(0).lte(1),
  lengthM: nullableNumber,
  sectionMm2: nullableNumber,
  material: z.enum(["copper", "aluminium"]),
  insulation: z.enum(["PVC", "XLPE"]),
  method: z.enum(LINE_METHOD_IDS),
  manualAmpacityA: nullableNumber,
  correctionFactor: z.number().gt(0).lte(2),
  protectionA: nullableNumber,
  cable: z.string(),
};

const linkLineShape = { ...lineShape, system: z.string(), conduitMm: nullableNumber };
const partySchema = z.object({
  name: z.string(),
  idNumber: z.string(),
  address: z.string(),
  postalCode: z.string(),
  town: z.string(),
  province: z.string(),
  email: z.string(),
  phone: z.string(),
});
const volumeSchema = z.object({ mechanisms: z.string(), devices: z.string() });

/** Forma de un expediente guardado. Tiene que coincidir con el tipo `Dossier`. */
export const dossierSchema = z.object({
  version: z.literal(1),
  region: z.enum(["valencia", "andalucia", "madrid", "cataluna", "baleares", "aragon", "asturias", "galicia", "canarias", "castilla-la-mancha", "euskadi", "navarra", "cantabria", "murcia", "la-rioja", "extremadura", "ceuta", "melilla", "general"]),
  kind: z.enum([
    "dwelling",
    "detachedDwelling",
    "premises",
    "publicPremises",
    "industry",
    "commonServices",
    "garageNatural",
    "garageForced",
    "outdoorLighting",
    "temporaryWorks",
    "other",
  ]),
  work: z.enum(["new", "extension", "modification"]),
  existing: z.object({ hadProject: z.boolean().nullable(), projectKw: nullableNumber, majorModification: z.boolean().nullable() }),
  fireRisk: z.boolean(),
  holder: partySchema,
  representative: z.object({ name: z.string(), idNumber: z.string() }),
  site: z.object({
    address: z.string(),
    postalCode: z.string(),
    town: z.string(),
    province: z.string(),
    phone: z.string(),
    cadastralRef: z.string(),
    use: z.string(),
    surfaceM2: nullableNumber,
    capacity: z.string(),
    parkingSpaces: nullableNumber,
  }),
  supply: z.object({
    lineType: lineTypeSchema,
    distributor: z.string(),
    cups: z.string(),
    plannedPowerW: nullableNumber,
    grade: z.enum(["basic", "high"]),
    inverterKw: nullableNumber,
    solarModules: z.string(),
  }),
  installer: z.object({
    company: z.string(),
    companyId: z.string(),
    registration: z.string(),
    installerName: z.string(),
    installerId: z.string(),
    category: z.enum(["IBTB", "IBTE"]),
    specialities: z.array(z.number().int().min(1).max(9)),
    address: z.string(),
    town: z.string(),
    phone: z.string(),
    email: z.string(),
  }),
  designer: z.object({ signs: z.boolean(), name: z.string(), collegiateNumber: z.string(), college: z.string() }),
  link: z.object({
    cgp: z.object({
      present: z.boolean(),
      location: z.string(),
      feed: z.enum(["overhead", "underground"]).nullable(),
      mounting: z.enum(["surface", "niche"]).nullable(),
      scheme: z.string(),
      ratedA: nullableNumber,
      fuseA: nullableNumber,
    }),
    lga: z.object({ ...linkLineShape, present: z.boolean() }),
    meters: z.object({
      inScope: z.boolean(),
      placement: z.enum(["individual", "cpm", "concentratedRoom", "concentratedCabinet", "other"]),
      otherPlace: z.string(),
      centralisations: nullableNumber,
      totalMeters: nullableNumber,
      mainSwitchA: nullableNumber,
      extinguisher: z.string(),
    }),
    di: z.object(linkLineShape),
    earth: z.object({ electrode: z.string(), bondConductor: z.string(), resistanceOhm: nullableNumber, conductiveLocation: z.boolean() }),
  }),
  board: z.object({
    location: z.string(),
    mainBreakerA: nullableNumber,
    mainBreakingKa: nullableNumber,
    mainRcd: z.object({ present: z.boolean(), ratedA: nullableNumber, sensitivityMa: nullableNumber }),
    rcds: z.array(z.object({ id: z.string(), ratedA: nullableNumber, sensitivityMa: nullableNumber, type: z.enum(["AC", "A", "F", "B"]) })).max(40),
    surge: z.string(),
    surgeOtherLevels: z.string(),
  }),
  circuits: z
    .array(
      z.object({
        ...lineShape,
        id: z.string(),
        code: z.string(),
        name: z.string(),
        use: z.enum(["lighting", "power"]),
        dwellingCode: z.enum(["C1", "C2", "C3", "C4", "C5", "C8", "C9", "C10", "C11"]).nullable(),
        points: nullableNumber,
        rcdId: z.string(),
        conduitMm: nullableNumber,
        load: z.enum(["motor", "ev", "other"]).optional(),
      }),
    )
    .max(200),
  bathroom: z.object({ present: z.boolean(), volumes: z.array(volumeSchema).length(4), equipotential: z.boolean(), accessibleParts: z.string() }),
  specialPremises: z.array(
    z.object({
      type: z.enum(["humid", "wet", "highTemperature", "lowTemperature", "corrosion", "dusty", "batteries", "electricService"]),
      description: z.string(),
    }),
  ),
  otherInstallations: z.array(
    z.object({
      type: z.enum([
        "outdoorLighting",
        "extraLowVoltage",
        "luminousSigns",
        "fairs",
        "agricultural",
        "generating",
        "caravans",
        "marinas",
        "heatingCables",
        "waterPumps",
        "saunas",
        "homeAutomation",
        "evCharging",
      ]),
      description: z.string(),
      powerKw: nullableNumber,
    }),
  ),
  pool: z.object({
    present: z.boolean(),
    kind: z.enum(["pool", "fountain"]),
    volumes: z.array(volumeSchema).length(3),
    equipotential: z.string(),
    accessibleParts: z.string(),
    powerKw: nullableNumber,
  }),
  ev: z.object({
    present: z.boolean(),
    powerKw: nullableNumber,
    schemes: z.array(z.enum(["1a", "1b", "1c", "2", "3a", "3b", "4a", "4b"])),
    outdoor: z.boolean(),
    mode4: z.boolean(),
    existingResidentialGarage: z.boolean(),
  }),
  layoutNote: z.string(),
  locationNote: z.string(),
  verification: z.object({
    insulationMohm: nullableNumber,
    earthResistanceOhm: nullableNumber,
    rcdTripOk: z.boolean(),
    continuityOk: z.boolean(),
    inspectionReference: z.string(),
    notes: z.string(),
    reportLimits: z.object({ insulationMohm: z.number().finite(), earthOhm: nullableNumber, unmeasuredCircuits: z.number() }).nullable(),
  }),
  signature: z.object({ place: z.string(), date: z.string() }),
  plan: z.object({ createdAt: z.string().max(40), unitName: z.string().max(200), files: z.string().max(400).default("") }).nullable(),
  // Un croquis estropeado no puede llevarse por delante el expediente entero.
  sketches: z.array(planSketchSchema).max(MAX_UNIT_SKETCHES).catch([]),
  agenda: z.object({ clientId: z.string().min(1).max(80), installationId: z.string().min(1).max(80).nullable() }).nullable().catch(null),
}) satisfies z.ZodType<Dossier>;

/** Completa con los valores de `base` lo que le falte a `value` (solo objetos; las listas se dejan como están). */
function fillMissing(base: unknown, value: unknown): unknown {
  if (Array.isArray(base) || base === null || typeof base !== "object") return value === undefined ? base : value;
  if (value === null || typeof value !== "object" || Array.isArray(value)) return base;
  const out: Record<string, unknown> = {};
  const source = value as Record<string, unknown>;
  for (const [key, baseValue] of Object.entries(base as Record<string, unknown>)) out[key] = fillMissing(baseValue, source[key]);
  return out;
}

/**
 * Los fusibles de la CGP son los que protegen la LGA. Antes se podían escribir
 * también en la LGA: si solo están ahí, pasan a la CGP.
 */
function moveLgaFuse(raw: unknown): unknown {
  const link = (raw as Partial<Dossier> | null)?.link;
  if (!link?.lga || !link.cgp || typeof link.lga.protectionA !== "number") return raw;
  link.cgp.fuseA ??= link.lga.protectionA;
  link.lga.protectionA = null;
  return raw;
}

/**
 * Lee un borrador guardado (texto JSON). Si le faltan campos nuevos se
 * completan con los de un expediente vacío; si no se puede aprovechar,
 * devuelve `null`.
 */
export function parseDossier(json: string): Dossier | null {
  let raw: unknown;
  try {
    raw = moveLgaFuse(JSON.parse(json));
  } catch {
    return null;
  }
  const parsed = dossierSchema.safeParse(fillMissing(emptyDossier(), raw));
  if (!parsed.success) return null;
  // En una vivienda no se enseña la casilla: un borrador de antes podía traerla marcada
  if (isDwelling(parsed.data.kind)) parsed.data.fireRisk = false;
  return parsed.data;
}
