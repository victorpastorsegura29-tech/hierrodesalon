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
import { dwellingCircuitPower } from "./calculo";
import { LINE_METHOD_IDS } from "./metodos";
import type { Bathroom, Circuit, Dossier, Line, LinkLine, Rcd, RegionCode } from "./tipos";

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
    ev: { present: false, powerKw: null, schemes: [], outdoor: false, mode4: false },
    layoutNote: "",
    locationNote: "",
    verification: { insulationMohm: null, earthResistanceOhm: null, rcdTripOk: false, continuityOk: false, inspectionReference: "", notes: "" },
    signature: { place: "", date },
    plan: null,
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
 * Circuitos que se separan del alumbrado y las tomas generales en otro
 * diferencial: lavadora y lavavajillas (C4), calefacción (C8), aire
 * acondicionado (C9) y secadora (C10). Llevan motores, resistencias o
 * electrónica con fugas y son los que suelen hacer saltar el diferencial; así,
 * si salta, la vivienda no se queda sin luz ni sin el frigorífico.
 */
export const CONFLICTIVE_DWELLING_CODES: ReadonlyArray<DwellingCircuitCode> = ["C4", "C8", "C9", "C10"];

/**
 * Reparte los circuitos de una vivienda entre sus diferenciales: alumbrado,
 * tomas, cocina, baño y el resto en los primeros, y los conflictivos
 * (CONFLICTIVE_DWELLING_CODES) juntos detrás del último. Ningún diferencial
 * lleva más de cinco circuitos si caben (ITC-BT-25, apdo. 2.3). Con un solo
 * diferencial van todos en él. Devuelve el id del diferencial de cada circuito,
 * en el mismo orden.
 */
export function assignDwellingRcds(codes: ReadonlyArray<DwellingCircuitCode | null>, rcdIds: ReadonlyArray<string>): string[] {
  if (rcdIds.length === 0) return codes.map(() => "");
  if (rcdIds.length === 1) return codes.map(() => rcdIds[0]);
  const per = DWELLING_RCD.circuitsPerRcd;
  const isConflictive = (code: DwellingCircuitCode | null) => code !== null && CONFLICTIVE_DWELLING_CODES.includes(code);
  const conflictive = codes.flatMap((code, index) => (isConflictive(code) ? [index] : []));
  const general = codes.flatMap((code, index) => (isConflictive(code) ? [] : [index]));
  // Diferenciales para los conflictivos: los últimos, los justos para que quepan, y siempre queda al menos uno para el resto
  const forConflictive = conflictive.length === 0 ? 0 : general.length === 0 ? rcdIds.length : Math.min(rcdIds.length - 1, Math.ceil(conflictive.length / per));
  const generalRcds = rcdIds.slice(0, rcdIds.length - forConflictive);
  const conflictiveRcds = rcdIds.slice(rcdIds.length - forConflictive);
  const load = new Map<string, number>(rcdIds.map((id) => [id, 0]));
  const result: string[] = codes.map(() => "");
  const place = (indexes: number[], preferred: ReadonlyArray<string>) => {
    indexes.forEach((circuit, order) => {
      // Por turnos entre los suyos; si están llenos, en el que tenga sitio (o el menos cargado)
      const own = preferred.length > 0 ? preferred[order % preferred.length] : undefined;
      const free = [...preferred, ...rcdIds].find((id) => (load.get(id) ?? 0) < per);
      const fallback = [...rcdIds].sort((a, b) => (load.get(a) ?? 0) - (load.get(b) ?? 0))[0];
      const id = own !== undefined && (load.get(own) ?? 0) < per ? own : (free ?? fallback);
      result[circuit] = id;
      load.set(id, (load.get(id) ?? 0) + 1);
    });
  };
  place(general, generalRcds);
  place(conflictive, conflictiveRcds);
  return result;
}

/**
 * Circuitos y diferenciales de partida de una vivienda: los cinco de la
 * electrificación básica más los equipos indicados, con un diferencial por
 * cada cinco circuitos (ITC-BT-25, apdo. 2.3) y los circuitos conflictivos
 * (lavadora, calefacción, aire y secadora) separados en el último.
 */
export function dwellingStarter(extra: ReadonlyArray<DwellingCircuitCode>, mainBreakerA: number | null, ids?: (index: number) => string): { circuits: Circuit[]; rcds: Rcd[] } {
  const codes = [...BASIC_DWELLING_CODES, ...extra.filter((code) => !BASIC_DWELLING_CODES.includes(code))];
  const rcdCount = Math.max(1, Math.ceil(codes.length / DWELLING_RCD.circuitsPerRcd));
  const rcds = Array.from({ length: rcdCount }, (_, index) => newRcd(ids ? `id${index + 1}` : makeId("id"), Math.max(40, mainBreakerA ?? 40)));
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
  galicia: { town: "A Coruña", province: "A Coruña", postalCode: "15000" },
  "la-rioja": { town: "Logroño", province: "La Rioja", postalCode: "26000" },
  madrid: { town: "Madrid", province: "Madrid", postalCode: "28000" },
  murcia: { town: "Murcia", province: "Murcia", postalCode: "30000" },
  navarra: { town: "Pamplona", province: "Navarra", postalCode: "31000" },
  // Sin impreso propio: Castilla y León, Extremadura, Ceuta y Melilla
  general: { town: "Badajoz", province: "Badajoz", postalCode: "06000" },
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
    dossier.verification = { insulationMohm: 150, earthResistanceOhm: 18, rcdTripOk: true, continuityOk: true, inspectionReference: "", notes: "" };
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
  dossier.verification = { insulationMohm: 200, earthResistanceOhm: 22, rcdTripOk: true, continuityOk: true, inspectionReference: "", notes: "" };
  return dossier;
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
  region: z.enum(["valencia", "andalucia", "madrid", "cataluna", "baleares", "aragon", "asturias", "galicia", "canarias", "castilla-la-mancha", "euskadi", "navarra", "cantabria", "murcia", "la-rioja", "general"]),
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
  }),
  signature: z.object({ place: z.string(), date: z.string() }),
  plan: z.object({ createdAt: z.string().max(40), unitName: z.string().max(200), files: z.string().max(400).default("") }).nullable(),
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
 * Lee un borrador guardado (texto JSON). Si le faltan campos nuevos se
 * completan con los de un expediente vacío; si no se puede aprovechar,
 * devuelve `null`.
 */
export function parseDossier(json: string): Dossier | null {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  const parsed = dossierSchema.safeParse(fillMissing(emptyDossier(), raw));
  return parsed.success ? parsed.data : null;
}
