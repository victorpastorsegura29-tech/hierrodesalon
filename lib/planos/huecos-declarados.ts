// Huecos que el propio archivo declara.
//
// En el plano de un delineante hay que averiguar dónde están las puertas y las
// ventanas (`huecos.ts`) y qué es cada una (`carpinteria.ts`). En un plano
// dibujado en la web («Dibuja tu plano») se sabe de sobra: el archivo que se le
// pasa al motor lleva un punto en la capa `DRAWN_PLAN_LAYER` y, por cada hueco,
// una línea en cada cara del muro, en la capa de lo que es. Con esa marca
// mandan los huecos declarados (no se busca ninguno más) y solo son estancias
// las zonas con rótulo, porque en esos planos lo llevan todas.

import type { Segment } from "./aplanar";

/**
 * `balcony` es una puerta acristalada a una terraza o a la calle; `passage`, un
 * paso sin hoja o con una corredera; `open`, dos estancias sin tabique en medio.
 */
export type DeclaredOpeningKind = "door" | "window" | "balcony" | "garage" | "passage" | "open";

export const DECLARED_OPENING_LAYERS: Record<DeclaredOpeningKind, string> = {
  door: "IC_HUECO_PUERTA",
  window: "IC_HUECO_VENTANA",
  balcony: "IC_HUECO_BALCONERA",
  garage: "IC_HUECO_GARAJE",
  passage: "IC_HUECO_PASO",
  open: "IC_HUECO_ABIERTO",
};

/** Capa de la marca de un plano dibujado en la web. */
export const DRAWN_PLAN_LAYER = "IC_PLANO_DIBUJADO";

const KIND_BY_LAYER = new Map(Object.entries(DECLARED_OPENING_LAYERS).map(([kind, layer]) => [layer, kind as DeclaredOpeningKind]));

/** Qué hueco declara una capa, o `null` si es una capa corriente. */
export const declaredOpeningOf = (layer: string): DeclaredOpeningKind | null => KIND_BY_LAYER.get(layer) ?? null;

/** Capas que solo le hablan al motor: no son del dibujo y no se enseñan. */
export const isDeclaringLayer = (layer: string): boolean => layer === DRAWN_PLAN_LAYER || KIND_BY_LAYER.has(layer);

/** Cierre de un hueco. Si lo declara el archivo, dice también qué es y de cuál (las dos caras del muro llevan el mismo número). */
export interface Closure extends Segment {
  declared?: { kind: DeclaredOpeningKind; opening: number };
}

/** Huecos que dan fuera aunque enfrente, a poca distancia, haya otra estancia (los de un patinillo). */
export const isDeclaredOutside = (kind: DeclaredOpeningKind | undefined): boolean => kind === "window" || kind === "balcony" || kind === "garage";
