// Variantes «difíciles» de un plano de prueba: el mismo plano girado,
// reflejado, desplazado o metido entero dentro de un bloque (como llegan los
// planos con referencias externas enlazadas). La verdad del plano no cambia:
// solo hay que saber pasar de las coordenadas del análisis a las originales.

import type { Point2 } from "@/lib/planos/dxf";
import type { DrawItem, Drawing } from "@/lib/planos/escribir-dxf";

/** Transformación afín: x' = a·x + c·y + e ; y' = b·x + d·y + f. */
export interface Affine {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export const IDENTITY: Affine = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

export function apply(m: Affine, point: Point2): Point2 {
  return { x: m.a * point.x + m.c * point.y + m.e, y: m.b * point.x + m.d * point.y + m.f };
}

/** Primero `second`, luego `first`: (first ∘ second)(p) = first(second(p)). */
export function compose(first: Affine, second: Affine): Affine {
  return {
    a: first.a * second.a + first.c * second.b,
    b: first.b * second.a + first.d * second.b,
    c: first.a * second.c + first.c * second.d,
    d: first.b * second.c + first.d * second.d,
    e: first.a * second.e + first.c * second.f + first.e,
    f: first.b * second.e + first.d * second.f + first.f,
  };
}

export function invert(m: Affine): Affine {
  const det = m.a * m.d - m.b * m.c;
  const a = m.d / det;
  const b = -m.b / det;
  const c = -m.c / det;
  const d = m.a / det;
  return { a, b, c, d, e: -(a * m.e + c * m.f), f: -(b * m.e + d * m.f) };
}

export interface Placement {
  /** Giro en grados, sentido antihorario. */
  rotationDeg: number;
  /** Reflejar en X antes de girar (como una simetría de AutoCAD). */
  mirror: boolean;
  /** Desplazamiento, en unidades del dibujo. */
  offset: Point2;
}

/** Matriz de una colocación: desplazar ∘ girar ∘ reflejar. */
export function placementMatrix(placement: Placement, scale = 1): Affine {
  const angle = (placement.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const flip = placement.mirror ? -1 : 1;
  return { a: cos * flip * scale, b: sin * flip * scale, c: -sin * scale, d: cos * scale, e: placement.offset.x, f: placement.offset.y };
}

/** Número de letras de un texto, sin los códigos de formato de un MTEXT. */
function plainLength(text: string): number {
  return text
    .replace(/\\P.*/, "")
    .replace(/\\[A-Za-z][^;]*;/g, "")
    .replace(/[{}]/g, "").length;
}

/** El mismo dibujo, con todas sus piezas giradas, reflejadas y desplazadas. */
export function transformDrawing(drawing: Drawing, placement: Placement): Drawing {
  const matrix = placementMatrix(placement);
  const move = (point: Point2): Point2 => apply(matrix, point);
  const items = drawing.items.map((item): DrawItem => {
    switch (item.type) {
      case "line":
        return { ...item, a: move(item.a), b: move(item.b) };
      case "polyline":
        return {
          ...item,
          points: item.points.map((point) => ({ ...move(point), ...(point.bulge ? { bulge: placement.mirror ? -point.bulge : point.bulge } : {}) })),
        };
      case "arc": {
        // Reflejado, el arco se recorre al revés: se cambian los extremos.
        const start = placement.mirror ? 180 - item.endDeg : item.startDeg;
        const end = placement.mirror ? 180 - item.startDeg : item.endDeg;
        return { ...item, center: move(item.center), startDeg: start + placement.rotationDeg, endDeg: end + placement.rotationDeg };
      }
      case "circle":
        return { ...item, center: move(item.center) };
      case "insert": {
        const rotation = item.rotationDeg ?? 0;
        return {
          ...item,
          position: move(item.position),
          rotationDeg: placement.rotationDeg + (placement.mirror ? -rotation : rotation),
          scaleX: (item.scaleX ?? 1) * (placement.mirror ? -1 : 1),
        };
      }
      case "text": {
        if (!placement.mirror) return { ...item, position: move(item.position), rotationDeg: (item.rotationDeg ?? 0) + placement.rotationDeg };
        // Al reflejar un plano, AutoCAD deja los textos legibles y en su sitio:
        // aquí se centra el texto donde estaba y se refleja ese centro.
        const width = item.centered ? 0 : plainLength(item.text) * item.height * 0.6;
        const center = item.centered ? item.position : { x: item.position.x + width / 2, y: item.position.y + ((item.mtext ? -1 : 1) * item.height) / 2 };
        return { ...item, centered: true, position: move(center), rotationDeg: placement.rotationDeg };
      }
      case "point":
        return { ...item, position: move(item.position) };
    }
  });
  return { ...drawing, items };
}

/**
 * Mete todo el dibujo en un bloque y deja en el plano una sola inserción de ese
 * bloque, colocada con el giro, el reflejo y la escala que se pidan.
 */
export function wrapInBlock(drawing: Drawing, name: string, placement: Placement, scale = 1, insUnits: number | null = drawing.insUnits): Drawing {
  return {
    insUnits,
    layers: drawing.layers,
    blocks: [...drawing.blocks, { name, base: { x: 0, y: 0 }, items: drawing.items }],
    items: [
      {
        type: "insert",
        layer: "0",
        name,
        position: placement.offset,
        rotationDeg: placement.rotationDeg,
        scaleX: placement.mirror ? -scale : scale,
        scaleY: scale,
      },
    ],
  };
}

export interface Frame {
  /** De coordenadas del análisis (metros, plano enderezado) a las de la verdad del plano. */
  toTruth(point: Point2): Point2;
  fromTruth(point: Point2): Point2;
}

/**
 * Relación entre las coordenadas del análisis y las de la verdad del plano.
 * `drawnM` lleva de la verdad (en metros) a lo dibujado (en metros) y
 * `alignment` es el giro que deshizo el análisis para enderezar el plano.
 */
export function frameOf(drawnM: Affine, alignment: { angleDeg: number; pivot: Point2 }): Frame {
  const angle = (-alignment.angleDeg * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const { pivot } = alignment;
  const straighten: Affine = { a: cos, b: sin, c: -sin, d: cos, e: pivot.x - pivot.x * cos + pivot.y * sin, f: pivot.y - pivot.x * sin - pivot.y * cos };
  const forward = compose(straighten, drawnM);
  const backward = invert(forward);
  return { toTruth: (point) => apply(backward, point), fromTruth: (point) => apply(forward, point) };
}
