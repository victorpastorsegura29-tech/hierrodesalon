// Planos de prueba escritos con ezdxf (ver generar.py). Cada uno sale del
// generador con la semilla indicada, con un estilo de nombres distinto, y se
// guarda en una versión distinta del formato DXF.

export interface FixturePlan {
  file: string;
  seed: number;
  /** Índice del estilo de nombres en NAMING_STYLES. */
  naming: number;
  /** Versión del formato con la que lo escribe ezdxf. */
  version: "R12" | "R2000" | "R2004" | "R2007" | "R2010" | "R2013" | "R2018";
  /** Grosor de muro forzado (0 = una sola línea). Sin indicar, el que salga. */
  wallM?: number;
  /** Guardar los arcos «del revés», como quedan en AutoCAD tras una simetría. */
  mirrorArcs?: boolean;
}

export const FIXTURES: FixturePlan[] = [
  { file: "castellano-r12.dxf", seed: 101, naming: 0, version: "R12" },
  { file: "abreviado-r2000.dxf", seed: 102, naming: 1, version: "R2000" },
  { file: "ingles-r2004.dxf", seed: 103, naming: 2, version: "R2004" },
  { file: "con-acentos-r2007.dxf", seed: 104, naming: 3, version: "R2007" },
  { file: "con-acentos-r2000.dxf", seed: 104, naming: 3, version: "R2000" },
  { file: "una-capa-r2010.dxf", seed: 105, naming: 4, version: "R2010", mirrorArcs: true },
  { file: "por-capas-r2013.dxf", seed: 106, naming: 5, version: "R2013" },
  { file: "por-atributos-r2018.dxf", seed: 107, naming: 6, version: "R2018" },
  { file: "una-linea-r2018.dxf", seed: 108, naming: 0, version: "R2018", wallM: 0 },
  { file: "muros-gruesos-r12.dxf", seed: 109, naming: 1, version: "R12", wallM: 0.3, mirrorArcs: true },
];
