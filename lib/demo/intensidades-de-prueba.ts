// ⚠ DATOS INVENTADOS. NO SON LOS DE LA NORMA UNE-HD 60364-5-52. ⚠
//
// Tablas de intensidades admisibles FICTICIAS, con números redondos puestos a
// propósito para que se note que no son reales. Sirven solo para dos cosas:
//   1. Los tests de la calculadora de sección de cable (tests/calc/seccion-cable.test.ts).
//   2. Poder ver y probar la calculadora en el ordenador (npm run dev) antes
//      de cargar las tablas reales en /lib/normativa/intensidades.ts.
//
// La web publicada NUNCA usa este archivo. Desde el 15/12/2026 la calculadora
// usa la tabla 1 de la ITC-BT-19 (/lib/normativa/intensidades.ts) también en
// el ordenador; esto solo se usaría si ese archivo se quedara sin tablas.

import type {
  AmpacityData,
  AmpacityTable,
  ConductorMaterial,
  InstallationMethod,
  Insulation,
  LoadedConductors,
} from "@/lib/normativa/intensidades";

/** Tabla base inventada: método B1, cobre, PVC, 2 conductores cargados. */
const BASE_ROWS: ReadonlyArray<readonly [sectionMm2: number, ampacityA: number]> = [
  [1.5, 10],
  [2.5, 20],
  [4, 30],
  [6, 40],
  [10, 50],
  [16, 60],
  [25, 80],
  [35, 100],
  [50, 120],
  [70, 150],
  [95, 180],
  [120, 200],
];

/** Multiplicadores inventados para sacar las demás tablas a partir de la base. */
const METHOD_FACTOR: Partial<Record<InstallationMethod, number>> = { A1: 0.8, B1: 1, C: 1.1, E: 1.2 };
const MATERIAL_FACTOR: Record<ConductorMaterial, number> = { copper: 1, aluminium: 0.8 };
const INSULATION_FACTOR: Record<Insulation, number> = { PVC: 1, XLPE: 1.2 };
const CONDUCTORS_FACTOR: Record<LoadedConductors, number> = { 2: 1, 3: 0.9 };

function fakeTable(
  method: InstallationMethod,
  material: ConductorMaterial,
  insulation: Insulation,
  loadedConductors: LoadedConductors,
): AmpacityTable {
  const factor =
    (METHOD_FACTOR[method] ?? 1) * MATERIAL_FACTOR[material] * INSULATION_FACTOR[insulation] * CONDUCTORS_FACTOR[loadedConductors];
  return {
    method,
    material,
    insulation,
    loadedConductors,
    reference: "DATOS DE PRUEBA INVENTADOS",
    rows: BASE_ROWS.map(([sectionMm2, ampacityA]) => ({ sectionMm2, ampacityA: Math.round(ampacityA * factor) })),
  };
}

const tables: AmpacityTable[] = [];
for (const method of Object.keys(METHOD_FACTOR) as InstallationMethod[]) {
  for (const material of ["copper", "aluminium"] as const) {
    for (const insulation of ["PVC", "XLPE"] as const) {
      for (const loadedConductors of [2, 3] as const) {
        tables.push(fakeTable(method, material, insulation, loadedConductors));
      }
    }
  }
}

/** Datos de prueba completos (tablas y factores), todos inventados. */
export const DEMO_AMPACITY_DATA: AmpacityData = {
  tables,
  conditions: [
    {
      methods: ["A1", "B1", "C", "E"],
      medium: "air",
      temperatureFactors: {
        PVC: [
          { ambientC: 35, factor: 0.9 },
          { ambientC: 40, factor: 0.8 },
          { ambientC: 45, factor: 0.7 },
        ],
        XLPE: [
          { ambientC: 35, factor: 0.95 },
          { ambientC: 40, factor: 0.9 },
          { ambientC: 45, factor: 0.85 },
        ],
      },
      groupings: [
        {
          id: "prueba",
          name: "Disposición inventada",
          reference: "DATOS DE PRUEBA INVENTADOS",
          rows: [
            { circuits: 2, factor: 0.8 },
            { circuits: 3, factor: 0.7 },
            { circuits: 4, factor: 0.6 },
          ],
        },
      ],
    },
  ],
};
