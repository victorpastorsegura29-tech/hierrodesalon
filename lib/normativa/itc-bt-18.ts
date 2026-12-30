// ITC-BT-18 · Instalaciones de puesta a tierra, y los valores que la completan.
//
// Leído el 23/12/2026 en el texto consolidado del REBT publicado en el BOE
// (https://boe.es/buscar/act.php?id=BOE-A-2002-18099) y en las guías técnicas del
// Ministerio GUÍA-BT-18 (octubre de 2005, revisión 1) y GUÍA-BT-26 (septiembre de
// 2003, revisión 1), en industria.gob.es.

/** Un terreno con su resistividad, en Ω·m. */
export interface TerrainResistivity {
  id: string;
  name: string;
  /** Extremos de la horquilla de la tabla 3 (iguales si la tabla da un solo valor). */
  minOhmM: number;
  maxOhmM: number;
}

/** Valores medios para una primera aproximación. ITC-BT-18, apdo. 9, tabla 4. */
export const TERRAIN_MEANS: ReadonlyArray<TerrainResistivity> = [
  { id: "fertile", name: "Cultivable y fértil, terraplén compacto y húmedo", minOhmM: 50, maxOhmM: 50 },
  { id: "poor", name: "Terraplén cultivable poco fértil y otros terraplenes", minOhmM: 500, maxOhmM: 500 },
  { id: "bare", name: "Pedregoso desnudo, arena seca permeable", minOhmM: 3000, maxOhmM: 3000 },
];

/**
 * Valores orientativos según la naturaleza del terreno. ITC-BT-18, apdo. 9,
 * tabla 3. En los terrenos pantanosos la tabla dice «de algunas unidades a 30».
 */
export const TERRAIN_RANGES: ReadonlyArray<TerrainResistivity> = [
  { id: "marsh", name: "Pantanoso", minOhmM: 1, maxOhmM: 30 },
  { id: "silt", name: "Limo", minOhmM: 20, maxOhmM: 100 },
  { id: "humus", name: "Humus", minOhmM: 10, maxOhmM: 150 },
  { id: "peat", name: "Turba húmeda", minOhmM: 5, maxOhmM: 100 },
  { id: "plasticClay", name: "Arcilla plástica", minOhmM: 50, maxOhmM: 50 },
  { id: "compactClay", name: "Margas y arcillas compactas", minOhmM: 100, maxOhmM: 200 },
  { id: "jurassicMarl", name: "Margas del Jurásico", minOhmM: 30, maxOhmM: 40 },
  { id: "clayeySand", name: "Arena arcillosa", minOhmM: 50, maxOhmM: 500 },
  { id: "siliceousSand", name: "Arena silícea", minOhmM: 200, maxOhmM: 3000 },
  // VERIFICAR: el BOE dice «300 a 5.00», una errata evidente; se lee 500, como en el reglamento de 1973
  { id: "stonyGrass", name: "Pedregoso cubierto de césped", minOhmM: 300, maxOhmM: 500 },
  { id: "stonyBare", name: "Pedregoso desnudo", minOhmM: 1500, maxOhmM: 3000 },
  { id: "softLimestone", name: "Calizas blandas", minOhmM: 100, maxOhmM: 300 },
  { id: "compactLimestone", name: "Calizas compactas", minOhmM: 1000, maxOhmM: 5000 },
  { id: "crackedLimestone", name: "Calizas agrietadas", minOhmM: 500, maxOhmM: 1000 },
  { id: "slate", name: "Pizarras", minOhmM: 50, maxOhmM: 300 },
  { id: "micaQuartz", name: "Roca de mica y cuarzo", minOhmM: 800, maxOhmM: 800 },
  { id: "granite", name: "Granitos y gres procedentes de alteración", minOhmM: 1500, maxOhmM: 10000 },
  { id: "alteredGranite", name: "Granito y gres muy alterado", minOhmM: 100, maxOhmM: 600 },
];

/**
 * Coeficientes para estimar la resistencia de tierra. ITC-BT-18, apdo. 9, tabla 5:
 * placa R = 0,8 · ρ / P (en vertical), pica R = ρ / L y conductor enterrado
 * R = 2 · ρ / L. La placa en horizontal, R = 1,6 · ρ / P, es de la GUÍA-BT-18.
 */
export const EARTH_ELECTRODE_FACTORS = {
  rod: 1,
  conductor: 2,
  plateVertical: 0.8,
  plateHorizontal: 1.6,
} as const;

/** Separación mínima entre picas en paralelo: veces su longitud. GUÍA-BT-18, apdo. 9, y GUÍA-BT-26, apdo. 3.1. */
export const EARTH_ROD_MIN_SPACING_RATIO = 2;

/** Profundidad de la parte superior del electrodo, en metros. ITC-BT-18, apdo. 3.1; la recomendada, de la GUÍA-BT-18. */
export const EARTH_ELECTRODE_DEPTH_M = { min: 0.5, recommended: 0.8 } as const;

/**
 * Medidas mínimas de los electrodos recomendadas por la GUÍA-BT-18, apdo. 3.1:
 * diámetro de la pica en milímetros, placa en metros y conductor en mm².
 */
export const EARTH_ELECTRODE_MIN_SIZES = {
  rodCopperSteelMm: 14.2,
  rodGalvanisedMm: 20,
  plateRectangleM: [1, 0.5],
  plateSquareM: [1, 1],
  plateThicknessMm: { copper: 2, steel: 3 },
  bareCopperMm2: 35,
} as const;

/** Valores de resistencia de tierra con los que se compara, en ohmios, con su procedencia. */
export const EARTH_TARGETS = {
  building: {
    ohm: 37,
    name: "Edificio sin pararrayos",
    label: "Recomendado sin pararrayos",
    reference: "GUÍA-BT-26, apdo. 3.1",
  },
  lightningBuilding: {
    ohm: 15,
    name: "Edificio con pararrayos",
    label: "Recomendado con pararrayos",
    reference: "GUÍA-BT-26, apdo. 3.1",
  },
  ict: {
    ohm: 10,
    name: "Edificio con telecomunicaciones (ICT)",
    label: "Máximo con ICT",
    reference: "RD 346/2011, Anexo III, apdo. 7.1",
  },
  // Con diferenciales de 500 mA se admiten 5 Ω, y con 1 A, 1 Ω (mismo apartado)
  outdoorLighting: {
    ohm: 30,
    name: "Alumbrado exterior con diferenciales de 300 mA",
    label: "Máximo en alumbrado exterior",
    reference: "ITC-BT-09, apdo. 4",
  },
} as const;

/**
 * Revisión de las tomas de tierra. ITC-BT-18, apdo. 12: la hace personal
 * técnicamente competente al menos una vez al año, con el terreno más seco; en
 * terrenos poco favorables a la conservación de los electrodos se destapan para
 * verlos al menos cada cinco años.
 */
export const EARTH_REVIEW = {
  everyYears: 1,
  uncoverElectrodesYears: 5,
  reference: "ITC-BT-18, apdo. 12",
} as const;

/**
 * Separación entre la tierra de las masas de la instalación y la del centro de
 * transformación. ITC-BT-18, apdo. 11: 15 m con menos de 100 Ω·m; si el terreno
 * conduce peor, D = ρ · Id / (2π · U), con U = 1.200 V si el defecto en alta
 * tensión se elimina en 5 segundos o menos y 250 V si no (redes TT).
 */
export const TRANSFORMER_EARTH_SEPARATION = {
  lowResistivityOhmM: 100,
  minDistanceM: 15,
  fastClearingV: 1200,
  slowClearingV: 250,
  fastClearingS: 5,
  reference: "ITC-BT-18, apdo. 11",
} as const;
