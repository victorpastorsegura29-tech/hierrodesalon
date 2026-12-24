// Encuadre del lienzo: del plano en metros a la pantalla en píxeles y al revés.

import type { Box, Vec } from "@/lib/planos/dibujo/geometria";

export interface View {
  /** Píxeles por metro. */
  k: number;
  /** Punto del plano, en metros, que cae en la esquina de arriba a la izquierda. */
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** De un edificio entero en un móvil a un enchufe en grande. */
export const MIN_K = 5;
export const MAX_K = 420;
/** Al encuadrar una planta pequeña no se acerca más que esto. */
const FIT_K = 130;
/** Lo que siempre queda a la vista del dibujo al desplazarlo, en píxeles. */
const KEEP_PX = 72;

export const toScreen = (view: View, p: Vec): Vec => ({ x: (p.x - view.x) * view.k, y: (p.y - view.y) * view.k });
export const toWorld = (view: View, s: Vec): Vec => ({ x: s.x / view.k + view.x, y: s.y / view.k + view.y });

const bound = (k: number): number => Math.min(MAX_K, Math.max(MIN_K, k));

/** Encuadre con toda la caja a la vista, dejando libres los márgenes. */
export function fitView(box: Box, size: Size, insets: Insets): View {
  const width = Math.max(40, size.width - insets.left - insets.right);
  const height = Math.max(40, size.height - insets.top - insets.bottom);
  const k = Math.min(bound(Math.min(width / Math.max(0.5, box.maxX - box.minX), height / Math.max(0.5, box.maxY - box.minY))), FIT_K);
  return {
    k,
    x: (box.minX + box.maxX) / 2 - (insets.left + width / 2) / k,
    y: (box.minY + box.maxY) / 2 - (insets.top + height / 2) / k,
  };
}

/** Acerca o aleja dejando quieto el punto de la pantalla `at`. */
export function zoomAt(view: View, at: Vec, factor: number): View {
  const k = bound(view.k * factor);
  const still = toWorld(view, at);
  return { k, x: still.x - at.x / k, y: still.y - at.y / k };
}

export const panBy = (view: View, dx: number, dy: number): View => ({ k: view.k, x: view.x - dx / view.k, y: view.y - dy / view.k });

/** Al cambiar el tamaño del lienzo (sale el teclado, se gira el móvil), el centro sigue en el centro. */
export function resizeView(view: View, from: Size, to: Size): View {
  return { k: view.k, x: view.x + (from.width - to.width) / 2 / view.k, y: view.y + (from.height - to.height) / 2 / view.k };
}

/** Para no perder el dibujo de vista al desplazarlo. */
export function keepInSight(view: View, box: Box, size: Size): View {
  const keep = KEEP_PX / view.k;
  const [w, h] = [size.width / view.k, size.height / view.k];
  return {
    k: view.k,
    x: Math.min(box.maxX - keep, Math.max(box.minX - w + keep, view.x)),
    y: Math.min(box.maxY - keep, Math.max(box.minY - h + keep, view.y)),
  };
}

/** Mueve lo justo para que una caja del plano quede dentro de la vista. */
export function bringIntoView(view: View, box: Box, size: Size, insets: Insets): View {
  const a = toScreen(view, { x: box.minX, y: box.minY });
  const b = toScreen(view, { x: box.maxX, y: box.maxY });
  const width = size.width - insets.left - insets.right;
  const height = size.height - insets.top - insets.bottom;
  if (b.x - a.x > width || b.y - a.y > height) return fitView(box, size, insets);
  const dx = a.x < insets.left ? insets.left - a.x : b.x > size.width - insets.right ? size.width - insets.right - b.x : 0;
  const dy = a.y < insets.top ? insets.top - a.y : b.y > size.height - insets.bottom ? size.height - insets.bottom - b.y : 0;
  return dx === 0 && dy === 0 ? view : panBy(view, dx, dy);
}

/** Medida redonda para la barra de escala que ocupe entre 56 y 140 píxeles. */
export function scaleBar(k: number): { metres: number; pixels: number } {
  const steps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20];
  const metres = steps.find((step) => step * k >= 56) ?? steps[steps.length - 1];
  return { metres, pixels: metres * k };
}
