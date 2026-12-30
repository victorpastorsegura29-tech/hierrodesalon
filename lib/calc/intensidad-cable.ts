// Comprobación rápida de intensidad para las calculadoras que no preguntan cómo
// va instalado el cable (recarga y autoconsumo). No sustituye a la de sección:
// solo evita dar por bueno un cable que no aguanta.
//
// Las tablas son las de lib/normativa/intensidades.ts. La referencia es el
// montaje más corriente, cable aislado en tubo empotrado en obra o en
// superficie (B1); el máximo, el del montaje que más admite de todas ellas.

import { AMPACITY_TABLES, type AmpacityRow, type ConductorMaterial, type Insulation, type LoadedConductors } from "@/lib/normativa/intensidades";
import { STANDARD_SECTIONS_MM2 } from "@/lib/normativa/rebt";

export interface CableCapacity {
  /** Lo que admite en tubo (B1), en A. `null`: no hay tabla para ese cable. */
  conduitA: number | null;
  /** Lo que admite en el mejor montaje de las tablas, en A. `null`: la sección se sale de ellas. */
  maxA: number | null;
}

/**
 * "ok": lo aguanta en tubo. "not-in-conduit": en tubo no, aunque otro montaje
 * admite más. "too-small": en ninguno. "unknown": no hay tabla para saberlo.
 */
export type CableCurrentVerdict = "ok" | "not-in-conduit" | "too-small" | "unknown";

/** Valor de la mayor sección de la tabla que no pasa de esta. */
const atOrBelow = (rows: AmpacityRow[], sectionMm2: number) => rows.filter((row) => row.sectionMm2 <= sectionMm2).at(-1)?.ampacityA ?? null;
/** Valor de la menor sección de la tabla que llega a esta. */
const atOrAbove = (rows: AmpacityRow[], sectionMm2: number) => rows.find((row) => row.sectionMm2 >= sectionMm2)?.ampacityA ?? null;

export function cableCapacity(
  material: ConductorMaterial,
  insulation: Insulation,
  loadedConductors: LoadedConductors,
  sectionMm2: number,
): CableCapacity {
  // El aluminio al aire no está en el reglamento. El cobre de la misma sección
  // siempre admite más: sirve de tope, pero no para darlo por bueno.
  const tables = AMPACITY_TABLES.filter(
    (table) => table.material === "copper" && table.insulation === insulation && table.loadedConductors === loadedConductors,
  );
  const conduit = tables.find((table) => table.method === "B1");
  const best = tables.map((table) => atOrAbove(table.rows, sectionMm2)).filter((value) => value !== null);
  return {
    conduitA: material === "copper" && conduit ? atOrBelow(conduit.rows, sectionMm2) : null,
    maxA: best.length > 0 ? Math.max(...best) : null,
  };
}

export function cableCurrentVerdict(requiredA: number, { conduitA, maxA }: CableCapacity): CableCurrentVerdict {
  // Tolerancia de redondeo: 1,25 · 28,8 A no debe suspender por la última cifra decimal
  const fits = (ampacityA: number) => requiredA <= ampacityA * (1 + 1e-9);
  if (maxA !== null && !fits(maxA)) return "too-small";
  if (conduitA === null) return "unknown";
  return fits(conduitA) ? "ok" : "not-in-conduit";
}

/** La menor sección normalizada de cobre que aguanta esa intensidad en tubo (B1), o `null` si ninguna. */
export function minimumSectionInConduit(requiredA: number, insulation: Insulation, loadedConductors: LoadedConductors): number | null {
  return (
    STANDARD_SECTIONS_MM2.find((sectionMm2) => {
      const { conduitA } = cableCapacity("copper", insulation, loadedConductors, sectionMm2);
      return conduitA !== null && requiredA <= conduitA * (1 + 1e-9);
    }) ?? null
  );
}
