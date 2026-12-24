// Intensidades admisibles que usa la calculadora E2 (Sección de cable).
//
// Fuentes, todas oficiales y gratuitas:
//   · Al aire (métodos A1 a G): tabla 1 de la ITC-BT-19 del REBT, publicada en
//     el BOE (cobre, aire a 40 °C, un solo circuito). Decisión del titular
//     (15/12/2026): la calculadora usa esta tabla tal cual.
//   · Enterrados directamente (D2): tablas 4 y 5 de la ITC-BT-07, en el BOE.
//   · Enterrados bajo tubo (D1): tabla D de la Guía Técnica del Ministerio
//     (GUÍA-BT-19), que es la que la propia guía recomienda para este caso.
//   · Factores: ITC-BT-07 (temperatura, terreno, profundidad y agrupamiento
//     bajo tierra) y tablas E y H de la GUÍA-BT-19 (circuitos juntos).
// Los valores viven en itc-bt-19.ts, itc-bt-07.ts y guia-bt-19.ts, cotejados con
// el original; este archivo solo los ordena como los necesita la calculadora.
//
// Lo que queda fuera es el aluminio al aire: ni el REBT ni la guía lo traen (la
// guía remite a la tabla A.52-1 bis de la norma UNE, que es de pago).

import {
  GUIDE_BURIED_CONDUIT_AMPACITY_A,
  GUIDE_BURIED_CONDUIT_GROUPING,
  GUIDE_BURIED_CONDUIT_REFERENCE,
  GUIDE_GROUPING_FACTORS,
  GUIDE_SOIL_RESISTIVITY,
} from "@/lib/normativa/guia-bt-19";
import {
  BT07_AIR_TEMPERATURE_FACTORS,
  BT07_AMPACITY_A,
  BT07_COLUMNS,
  BT07_DEPTH_FACTORS,
  BT07_GROUND_TEMPERATURE_FACTORS,
  BT07_GROUPING_COUNTS,
  BT07_GROUPING_FACTORS,
  BT07_REFERENCE,
  BT07_RESISTIVITY_FACTORS,
  BT07_TWO_LOADED_FACTOR,
  type BuriedCable,
} from "@/lib/normativa/itc-bt-07";
import {
  BT19_AMBIENT_TEMPERATURE_C,
  BT19_AMPACITY_COPPER_A,
  BT19_COLUMN,
  BT19_TABLE_NOTES,
  bt19Ampacity,
  type Bt19Method,
} from "@/lib/normativa/itc-bt-19";

/**
 * Métodos de instalación con el nombre que les da la norma UNE. La tabla 1 de
 * la ITC-BT-19 llama "A" al A1 y "B" al B1; el resto se llaman igual.
 */
export type InstallationMethod = "A1" | "A2" | "B1" | "B2" | "C" | "D1" | "D2" | "E" | "F" | "G";

/**
 * Descripción corta de cada método, para el desplegable de la calculadora.
 * De A1 a G, comprobadas con las filas de la tabla 1 de la ITC-BT-19 y sus
 * notas 2, 3 y 4 (canales, bandeja no perforada y bandeja perforada).
 */
export const INSTALLATION_METHOD_NAMES: Record<InstallationMethod, string> = {
  A1: "Conductores aislados en tubo empotrado en pared aislante",
  A2: "Cable multiconductor en tubo empotrado en pared aislante",
  B1: "Conductores aislados en tubo, en superficie o empotrado en obra (o en canal)",
  B2: "Cable multiconductor en tubo, en superficie o empotrado en obra (o en canal)",
  C: "Cable multiconductor sobre la pared o en bandeja no perforada",
  // D1 y D2 son los nombres de la UNE; los valores, de la GUÍA-BT-19 (D1) y de la ITC-BT-07 (D2)
  D1: "Cable enterrado bajo tubo",
  D2: "Cable enterrado directamente en el terreno",
  E: "Cable multiconductor al aire libre o en bandeja perforada",
  F: "Cables unipolares en contacto, al aire libre o en bandeja perforada",
  G: "Cables unipolares separados al aire libre",
};

export type { BuriedCable };

export type ConductorMaterial = "copper" | "aluminium";

/** Aislamiento y temperatura máxima de servicio del conductor. */
export type Insulation = "PVC" | "XLPE";

/** Número de conductores cargados del circuito (2 = monofásico, 3 = trifásico). */
export type LoadedConductors = 2 | 3;

/** Una fila de la tabla: sección en mm² e intensidad admisible en amperios. */
export interface AmpacityRow {
  sectionMm2: number;
  ampacityA: number;
}

/** Clave de cada tabla: método + material + aislamiento + conductores cargados. */
export interface AmpacityTable {
  method: InstallationMethod;
  material: ConductorMaterial;
  insulation: Insulation;
  loadedConductors: LoadedConductors;
  /** Solo en el método D2, que distingue la terna de unipolares del cable multiconductor. */
  cable?: BuriedCable;
  /** De dónde salen los valores (p. ej. "ITC-BT-19, tabla 1, columna 5"). */
  reference: string;
  rows: AmpacityRow[];
  /** Avisos propios de la tabla, que la calculadora enseña con el resultado. */
  notes?: string[];
}

/** Factor de corrección por temperatura ambiente distinta de la de referencia. */
export interface TemperatureFactorRow {
  ambientC: number;
  factor: number;
}

/** Factor de corrección por agrupamiento de circuitos. */
export interface GroupingFactorRow {
  circuits: number;
  factor: number;
}

/** Una forma de colocar juntos varios circuitos, con sus factores. */
export interface GroupingArrangement {
  /** Identificador corto, para guardar el cálculo. */
  id: string;
  name: string;
  reference: string;
  rows: GroupingFactorRow[];
  /** `true` si a partir de la última fila el factor ya no baja más. */
  openEnded?: boolean;
}

/** Condiciones de cálculo de un grupo de métodos: de referencia y factores para las demás. */
export interface MethodConditions {
  methods: InstallationMethod[];
  medium: "air" | "ground";
  /** Temperatura del aire o del terreno para la que valen las tablas, en °C (si se sabe). */
  referenceC?: number;
  temperatureFactors: Record<Insulation, TemperatureFactorRow[]>;
  temperatureReference?: string;
  /** Formas de agrupar circuitos. Vacío: solo se puede calcular un circuito. */
  groupings: GroupingArrangement[];
  /** Resistividad térmica del terreno, en K·m/W (solo cables enterrados directamente). */
  resistivity?: { referenceKmW: number; reference: string; factors: Record<BuriedCable, Array<{ kmW: number; factor: number; name?: string }>> };
  /** Profundidad de la zanja, en metros (solo cables enterrados directamente). */
  depth?: { referenceM: number; reference: string; factors: Array<{ depthM: number; factor: number }> };
}

/** Todo lo que necesita la calculadora de sección de cable, en un solo objeto. */
export interface AmpacityData {
  tables: AmpacityTable[];
  conditions: MethodConditions[];
}

/** Condiciones que corresponden a un método (o `undefined` si no hay ninguna cargada). */
export function conditionsFor(data: AmpacityData, method: InstallationMethod): MethodConditions | undefined {
  return data.conditions.find((conditions) => conditions.methods.includes(method));
}

/** Nombre UNE de cada fila de la tabla 1 de la ITC-BT-19. */
const BT19_TO_METHOD: Record<Bt19Method, InstallationMethod> = {
  A: "A1",
  A2: "A2",
  B: "B1",
  B2: "B2",
  C: "C",
  E: "E",
  F: "F",
  G: "G",
};

const SINGLE_CORE_IN_AIR_NOTE = `La tabla 1 de la ITC-BT-19 solo da cables unipolares al aire a partir de ${BT19_TABLE_NOTES.minSectionForSingleCoreInAirMm2} mm²: por debajo hay que consultar la UNE-HD 60364-5-52.`;

/** Pasa la tabla 1 de la ITC-BT-19 a una tabla por método, aislamiento y conductores cargados. */
function tablesFromItcBt19(): AmpacityTable[] {
  const tables: AmpacityTable[] = [];
  for (const bt19Method of Object.keys(BT19_COLUMN) as Bt19Method[]) {
    for (const insulation of ["PVC", "XLPE"] as const) {
      for (const loadedConductors of [2, 3] as const) {
        const column = BT19_COLUMN[bt19Method][insulation][loadedConductors];
        if (column === null) continue;
        const rows = BT19_AMPACITY_COPPER_A.flatMap((row) => {
          const ampacityA = bt19Ampacity(bt19Method, insulation, loadedConductors, row.sectionMm2);
          return ampacityA === null ? [] : [{ sectionMm2: row.sectionMm2, ampacityA }];
        });
        tables.push({
          method: BT19_TO_METHOD[bt19Method],
          material: "copper",
          insulation,
          loadedConductors,
          reference: `ITC-BT-19, tabla 1, columna ${column} (cobre, ${BT19_AMBIENT_TEMPERATURE_C} °C)`,
          rows,
          notes: bt19Method === "F" || bt19Method === "G" ? [SINGLE_CORE_IN_AIR_NOTE] : undefined,
        });
      }
    }
  }
  return tables;
}

/** Cables enterrados directamente (método D2): tablas 4 y 5 de la ITC-BT-07. */
function tablesFromItcBt07(): AmpacityTable[] {
  const tables: AmpacityTable[] = [];
  for (const material of ["copper", "aluminium"] as const) {
    const tableName = material === "copper" ? "tabla 5 (cobre)" : "tabla 4 (aluminio)";
    for (const cable of ["singleCore", "multiCore"] as const) {
      for (const insulation of ["PVC", "XLPE"] as const) {
        const column = BT07_COLUMNS[cable][insulation];
        for (const loadedConductors of [2, 3] as const) {
          const factor = loadedConductors === 2 ? BT07_TWO_LOADED_FACTOR : 1;
          tables.push({
            method: "D2",
            material,
            insulation,
            loadedConductors,
            cable,
            reference: `ITC-BT-07, ${tableName}${loadedConductors === 2 ? ", con el factor 1,225 de sus notas" : ""}`,
            rows: BT07_AMPACITY_A[material].flatMap((row) => {
              const ampacityA = row.columns[column];
              return ampacityA === null ? [] : [{ sectionMm2: row.sectionMm2, ampacityA: ampacityA * factor }];
            }),
            notes: insulation === "XLPE" ? ["Las intensidades son las del XLPE. Con aislamiento EPR la tabla da hasta un 7 % menos: si vas justo, compruébalo."] : undefined,
          });
        }
      }
    }
  }
  return tables;
}

/** Cables enterrados bajo tubo (método D1): tabla D de la GUÍA-BT-19, solo con aislamiento XLPE. */
function tablesFromGuideConduit(): AmpacityTable[] {
  return (["copper", "aluminium"] as const).flatMap((material) =>
    ([2, 3] as const).map((loadedConductors): AmpacityTable => ({
      method: "D1",
      material,
      insulation: "XLPE",
      loadedConductors,
      reference: "Guía Técnica del Ministerio, GUÍA-BT-19, tabla D",
      rows: GUIDE_BURIED_CONDUIT_AMPACITY_A.flatMap((row) => {
        const ampacityA = (loadedConductors === 2 ? row.two : row.three)[material];
        return ampacityA === null ? [] : [{ sectionMm2: row.sectionMm2, ampacityA }];
      }),
      notes: [
        `La tabla vale para un terreno de ${String(GUIDE_BURIED_CONDUIT_REFERENCE.resistivityKmW).replace(".", ",")} K·m/W y tubos a ${GUIDE_BURIED_CONDUIT_REFERENCE.depthM * 100} cm de profundidad, con un solo circuito por tubo. En roca o en terreno más seco el cable admite menos.`,
      ],
    })),
  );
}

/** Tablas de intensidades admisibles de la web. */
export const AMPACITY_TABLES: AmpacityTable[] = [...tablesFromItcBt19(), ...tablesFromGuideConduit(), ...tablesFromItcBt07()];

const GUIDE_TABLE_E = "GUÍA-BT-19, tabla E";

/** Una de las disposiciones de la tabla E de la GUÍA-BT-19. */
function guideGrouping(id: keyof typeof GUIDE_GROUPING_FACTORS): GroupingArrangement {
  const { name, counts, factors } = GUIDE_GROUPING_FACTORS[id];
  return {
    id,
    name,
    reference: GUIDE_TABLE_E,
    rows: counts.map((circuits, index) => ({ circuits, factor: factors[index] })),
    // Las disposiciones 2 a 5 no llevan más reducción a partir de 9 circuitos
    openEnded: id !== "embedded",
  };
}

const airConditions = (methods: InstallationMethod[], groupings: Array<keyof typeof GUIDE_GROUPING_FACTORS>): MethodConditions => ({
  methods,
  medium: "air",
  referenceC: BT19_AMBIENT_TEMPERATURE_C,
  temperatureFactors: BT07_AIR_FACTORS,
  temperatureReference: "ITC-BT-07, tabla 13",
  groupings: groupings.map(guideGrouping),
});

const copyRows = <T,>(rows: ReadonlyArray<T>): T[] => rows.map((row) => ({ ...row }));
const BT07_AIR_FACTORS = { PVC: copyRows(BT07_AIR_TEMPERATURE_FACTORS.PVC), XLPE: copyRows(BT07_AIR_TEMPERATURE_FACTORS.XLPE) };
const BT07_GROUND_FACTORS = { PVC: copyRows(BT07_GROUND_TEMPERATURE_FACTORS.PVC), XLPE: copyRows(BT07_GROUND_TEMPERATURE_FACTORS.XLPE) };

const separationName = (what: string, metres: number) =>
  metres === 0 ? `${what} en contacto` : `${what} separados ${metres < 1 ? `${Math.round(metres * 100)} cm` : "1 m"}`;

/** Nombre del terreno de la tabla C de la guía que tiene justo esa resistividad. */
const soilName = (kmW: number) => GUIDE_SOIL_RESISTIVITY.find((soil) => soil.kmW === kmW)?.name;

/** Condiciones de cada grupo de métodos. */
export const METHOD_CONDITIONS: MethodConditions[] = [
  airConditions(["A1", "A2", "B1", "B2"], ["embedded"]),
  airConditions(["C"], ["surface", "ceiling"]),
  airConditions(["E", "F"], ["perforatedTray", "ladder"]),
  // G: cables separados. La tabla E es para cables contiguos, así que no se ofrece agrupamiento
  airConditions(["G"], []),
  {
    methods: ["D1"],
    medium: "ground",
    referenceC: GUIDE_BURIED_CONDUIT_REFERENCE.groundC,
    temperatureFactors: BT07_GROUND_FACTORS,
    temperatureReference: "ITC-BT-07, tabla 6",
    groupings: GUIDE_BURIED_CONDUIT_GROUPING.distances.map(({ distanceM, factors }) => ({
      id: `tubos-${distanceM}`,
      name: separationName("Tubos", distanceM),
      reference: "GUÍA-BT-19, tabla H",
      rows: GUIDE_BURIED_CONDUIT_GROUPING.counts.map((circuits, index) => ({ circuits, factor: factors[index] })),
    })),
  },
  {
    methods: ["D2"],
    medium: "ground",
    referenceC: BT07_REFERENCE.groundC,
    temperatureFactors: BT07_GROUND_FACTORS,
    temperatureReference: "ITC-BT-07, tabla 6",
    groupings: BT07_GROUPING_FACTORS.map(({ separationM, factors }) => ({
      id: `zanja-${separationM}`,
      name: separationName("Cables", separationM),
      reference: "ITC-BT-07, tabla 8",
      rows: BT07_GROUPING_COUNTS.map((circuits, index) => ({ circuits, factor: factors[index] })),
    })),
    resistivity: {
      referenceKmW: BT07_REFERENCE.resistivityKmW,
      reference: "ITC-BT-07, tabla 7",
      factors: {
        singleCore: BT07_RESISTIVITY_FACTORS.singleCore.map((row) => ({ ...row, name: soilName(row.kmW) })),
        multiCore: BT07_RESISTIVITY_FACTORS.multiCore.map((row) => ({ ...row, name: soilName(row.kmW) })),
      },
    },
    depth: { referenceM: BT07_REFERENCE.depthM, reference: "ITC-BT-07, tabla 9", factors: copyRows(BT07_DEPTH_FACTORS) },
  },
];

/** Los datos que usa la web. */
export const NORMATIVE_AMPACITY_DATA: AmpacityData = {
  tables: AMPACITY_TABLES,
  conditions: METHOD_CONDITIONS,
};

/** Frase para la web: de dónde sale cada intensidad. */
export const AMPACITY_SCOPE_NOTE =
  "Al aire, la tabla 1 de la ITC-BT-19 (cobre y aire a 40 °C). Enterrados directamente, las tablas 4 y 5 de la ITC-BT-07 (cobre y aluminio, terreno a 25 °C). Enterrados bajo tubo, la tabla D de la Guía Técnica del Ministerio para la ITC-BT-19 (cobre y aluminio con XLPE). Los factores de temperatura, terreno y circuitos juntos son los de esos mismos documentos. El aluminio al aire no está: el reglamento lo deja en la norma UNE-HD 60364-5-52, que es de pago.";
