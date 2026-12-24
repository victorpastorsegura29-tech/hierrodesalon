// Reparto de los circuitos de una vivienda entre sus diferenciales. Es el mismo
// en la memoria (/documentos), en el cuadro (/cuadro) y en las etiquetas: así
// los tres dicen lo mismo de la misma vivienda.

import { DWELLING_RCD, type DwellingCircuitCode } from "@/lib/normativa/rebt";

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

/** Intensidades asignadas de los diferenciales que se venden, en A (comerciales, no normativas). */
const RCD_RATINGS_A = [25, 40, 63, 80, 100, 125] as const;

/**
 * Intensidad asignada de los diferenciales de un cuadro cuando no se ha
 * elegido otra: 40 A, que es lo corriente, o la primera que no baje de la del
 * interruptor general, para que este los proteja contra sobrecargas.
 */
export function usualRcdRating(mainBreakerA: number | null): number {
  const target = Math.max(40, mainBreakerA ?? 40);
  return RCD_RATINGS_A.find((rating) => rating >= target) ?? RCD_RATINGS_A[RCD_RATINGS_A.length - 1];
}
