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
/**
 * Lo menos que se enseña del papel mientras se ponen las estancias, en metros:
 * con una sola queda sitio para arrastrarla y para la de al lado, y la escala no
 * da un salto con cada una que se añade.
 */
const PAPER_M = { small: { width: 8, height: 6 }, large: { width: 12, height: 9 } };
/** Lo que ocupan los botones de acercar, en columna abajo a la derecha, con lo que los separa del borde. */
const CONTROLS_PX = { width: 60, button: 44, around: 16 };
/** Con esto entre una pieza y el borde del lienzo ya se ve entera. */
const SNUG_PX = 6;
/** Lo que ocupa la barra de arriba, cuando la hay, con sus márgenes. */
const BAR_PX = 80;
/** Alto de la barra de escala, abajo a la izquierda, con lo que la separa de los bordes. */
const RULER_PX = { height: 36, around: 18 };

/** Lienzo de móvil: menos margen y menos papel. */
const isSmall = (size: Size): boolean => size.width < 700;

export const toScreen = (view: View, p: Vec): Vec => ({ x: (p.x - view.x) * view.k, y: (p.y - view.y) * view.k });
export const toWorld = (view: View, s: Vec): Vec => ({ x: s.x / view.k + view.x, y: s.y / view.k + view.y });

const bound = (k: number): number => Math.min(MAX_K, Math.max(MIN_K, k));

/**
 * Lo que se deja libre alrededor del plano al encuadrarlo: en el móvil, lo justo.
 * `bar`: hay una barra arriba. `controls`: cuántos botones de acercar se ven.
 */
export function insetsOf(size: Size, bar: boolean, controls: number): Insets {
  const small = isSmall(size);
  const [side, edge] = small ? [18, 18] : [44, 40];
  return { top: bar ? BAR_PX : edge, right: controls === 0 ? side : small ? CONTROLS_PX.width : 72, bottom: small ? edge : 44, left: side };
}

/** `true` si lo que tiene ahí su esquina de abajo a la derecha queda tapado por los botones de acercar (medio píxel es redondeo). */
export const underControls = (corner: Vec, size: Size, controls: number): boolean =>
  controls > 0 && corner.x > size.width - CONTROLS_PX.width + 0.5 && corner.y > size.height - controls * CONTROLS_PX.button - CONTROLS_PX.around;

/** La caja de lo dibujado con papel alrededor, si es pequeña. */
export function onPaper(box: Box, size: Size): Box {
  const least = isSmall(size) ? PAPER_M.small : PAPER_M.large;
  const x = Math.max(0, (least.width - (box.maxX - box.minX)) / 2);
  const y = Math.max(0, (least.height - (box.maxY - box.minY)) / 2);
  return { minX: box.minX - x, minY: box.minY - y, maxX: box.maxX + x, maxY: box.maxY + y };
}

/** `true` si las dos vistas enseñan lo mismo, a falta de una décima de píxel. */
export const sameView = (a: View, b: View): boolean => Math.abs(a.k - b.k) < 1e-4 * a.k && Math.abs(a.x - b.x) * a.k < 0.1 && Math.abs(a.y - b.y) * a.k < 0.1;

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

/** Para no perder el dibujo de vista al desplazarlo. `keep`: lo que tiene que quedar a la vista, en píxeles. */
export function keepInSight(view: View, box: Box, size: Size, keep: Vec = { x: KEEP_PX, y: KEEP_PX }): View {
  const [x, y] = [keep.x / view.k, keep.y / view.k];
  const [w, h] = [size.width / view.k, size.height / view.k];
  return {
    k: view.k,
    x: Math.min(box.maxX - x, Math.max(box.minX - w + x, view.x)),
    y: Math.min(box.maxY - y, Math.max(box.minY - h + y, view.y)),
  };
}

/** Desplaza lo justo para que una caja del plano quede dentro de la vista, sin acercar ni alejar. `null`: a esa escala no cabe. */
export function panIntoView(view: View, box: Box, size: Size, insets: Insets): View | null {
  const a = toScreen(view, { x: box.minX, y: box.minY });
  const b = toScreen(view, { x: box.maxX, y: box.maxY });
  const width = size.width - insets.left - insets.right;
  const height = size.height - insets.top - insets.bottom;
  if (b.x - a.x > width || b.y - a.y > height) return null;
  const dx = a.x < insets.left ? insets.left - a.x : b.x > size.width - insets.right ? size.width - insets.right - b.x : 0;
  const dy = a.y < insets.top ? insets.top - a.y : b.y > size.height - insets.bottom ? size.height - insets.bottom - b.y : 0;
  return dx === 0 && dy === 0 ? view : panBy(view, dx, dy);
}

/** Lo mismo, y si no cabe se aleja hasta que quepa. */
export const bringIntoView = (view: View, box: Box, size: Size, insets: Insets): View => panIntoView(view, box, size, insets) ?? fitView(box, size, insets);

/** `true` si la caja se ve entera, sin meterse en los márgenes. */
export function isInView(view: View, box: Box, size: Size, insets: Insets): boolean {
  const a = toScreen(view, { x: box.minX, y: box.minY });
  const b = toScreen(view, { x: box.maxX, y: box.maxY });
  return a.x > insets.left - 1 && a.y > insets.top - 1 && b.x < size.width - insets.right + 1 && b.y < size.height - insets.bottom + 1;
}

/**
 * Vista en la que se ve una pieza recién puesta o cambiada. Si ya se ve, no se
 * mueve nada; si no, el plano entero (`whole`), salvo que se esté trabajando
 * muy de cerca: entonces, lo justo para que asome.
 */
export function viewToShow(view: View, piece: Box, whole: View, size: Size, insets: Insets): View {
  const far = view.k < whole.k * 0.45;
  if (!far && isInView(view, piece, size, insets)) return view;
  return whole.k > view.k * 0.5 ? whole : bringIntoView(view, piece, size, insets);
}

/** A esta distancia del borde empieza a correrse el papel, y lo más deprisa que va, en píxeles por segundo. */
const EDGE_PX = { touch: 34, mouse: 22 };
const EDGE_SPEED = 380;

/**
 * Lo que se corre el papel al llevar algo hasta el borde del lienzo, en píxeles
 * por segundo. Solo hacia el borde al que se ha ido el dedo: lo que se coge
 * pegado a un borde no echa a correr por eso.
 */
export function edgePull(at: Vec, from: Vec, size: Size, touch: boolean): Vec {
  const zone = touch ? EDGE_PX.touch : EDGE_PX.mouse;
  const pull = (p: number, start: number, long: number): number => {
    if (p < zone && p < start - 4) return Math.min(1, (zone - p) / zone) * EDGE_SPEED;
    if (p > long - zone && p > start + 4) return -Math.min(1, (p - long + zone) / zone) * EDGE_SPEED;
    return 0;
  };
  return { x: pull(at.x, from.x, size.width), y: pull(at.y, from.y, size.height) };
}

/** Los márgenes de lo que se ve entero aunque esté cerca del borde. */
const snug = (bar: boolean): Insets => ({ top: bar ? BAR_PX - SNUG_PX : SNUG_PX, right: SNUG_PX, bottom: SNUG_PX, left: SNUG_PX });

const isCovered = (view: View, piece: Box, size: Size, controls: number): boolean => underControls(toScreen(view, { x: piece.maxX, y: piece.maxY }), size, controls);

/** Vista en la que la pieza no queda tapada ni fuera. Si ya se ve entera, la misma. */
export function viewAround(view: View, piece: Box, size: Size, bar: boolean, controls: number): View {
  if (isInView(view, piece, size, snug(bar)) && !isCovered(view, piece, size, controls)) return view;
  return bringIntoView(view, piece, size, insetsOf(size, bar, controls));
}

/**
 * Vista después de soltar una pieza: se mueve lo justo para que se vea entera y
 * no quede debajo de los botones de acercar. `plan`: si antes se veía todo lo
 * dibujado, se sigue viendo todo; si ya no cabe, se aleja.
 */
export function viewAfterDrop(view: View, piece: Box, plan: Box | null, size: Size, controls: number): View {
  const target = plan ?? piece;
  const near = panIntoView(view, target, size, snug(false));
  if (near && !isCovered(near, piece, size, controls)) return near;
  const clear = near && panIntoView(near, target, size, { ...snug(false), right: CONTROLS_PX.width + SNUG_PX });
  return clear ?? (plan ? fitView(plan, size, insetsOf(size, false, controls)) : (near ?? view));
}

/** Medida redonda para la barra de escala que ocupe entre 56 y 140 píxeles. */
export function scaleBar(k: number): { metres: number; pixels: number } {
  const steps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20];
  const metres = steps.find((step) => step * k >= 56) ?? steps[steps.length - 1];
  return { metres, pixels: metres * k };
}

/** `true` si lo dibujado llega hasta donde va la barra de escala. */
export function reachesRuler(view: View, plan: Box, size: Size): boolean {
  const corner = toScreen(view, { x: plan.minX, y: plan.maxY });
  return corner.x < scaleBar(view.k).pixels + RULER_PX.around && corner.y > size.height - RULER_PX.height;
}
