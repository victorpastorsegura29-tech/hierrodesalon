// Gestos del lienzo de dibujo, con dedo, lápiz o ratón:
//  - un toque elige o pone (al momento, sin esperar a ver si es doble);
//  - arrastrar una pieza la mueve; arrastrar el fondo mueve el plano;
//  - dos dedos acercan y desplazan, y si se estaba arrastrando algo se suelta
//    donde estaba, porque era el primer dedo de un pellizco;
//  - la rueda del ratón acerca; en un panel táctil, dos dedos desplazan.
//
// Aquí no se sabe nada del plano: quien lo usa dice qué hay en cada punto.

import { distance, type Vec } from "@/lib/planos/dibujo/geometria";
import { isMouseWheelNotch, wheelZoomFactor } from "../gesto-rueda";

export interface GestureHandlers<T> {
  /** Qué hay en ese punto del lienzo, en píxeles desde su esquina. */
  pick: (at: Vec, touch: boolean, element: Element | null) => T;
  /** `true` si arrastrar desde ahí mueve la pieza y no el plano. */
  grabs: (target: T, touch: boolean) => boolean;
  onTap: (target: T, at: Vec, touch: boolean) => void;
  onDrag: (target: T, from: Vec, at: Vec, touch: boolean) => void;
  /** Se ha soltado la pieza (`false`: hay que dejarla como estaba). */
  onDrop: (target: T, keep: boolean) => void;
  onPan: (dx: number, dy: number) => void;
  /** Acercar `factor` veces con ese punto quieto. */
  onZoom: (at: Vec, factor: number) => void;
  /** Ya no queda ningún dedo en el lienzo. */
  onEnd?: () => void;
  /** El ratón pasa por encima sin pulsar; `null` al salir. */
  onHover: (at: Vec | null) => void;
}

/** Lo que se puede mover un dedo o el ratón y que siga siendo un toque, en píxeles. */
const TAP_SLOP = { touch: 9, mouse: 4 };
/** Desde esta franja de cada lado de la pantalla, deslizar es cambiar de página en el iPhone. */
const SWIPE_EDGE_PX = 24;

type Mode = "idle" | "wait" | "drag" | "pan" | "pinch";

export function watchGestures<T>(root: HTMLElement, handlers: () => GestureHandlers<T>): () => void {
  const pointers = new Map<number, Vec>();
  let mode: Mode = "idle";
  let start: Vec = { x: 0, y: 0 };
  let last: Vec = { x: 0, y: 0 };
  let spread = 0;
  let touch = false;
  let target: T | null = null;
  /** Movimiento a la espera de la siguiente imagen: varios avisos seguidos se atienden de una vez. */
  let frame = 0;
  let pending: (() => void) | null = null;

  const place = (event: PointerEvent | WheelEvent): Vec => {
    const box = root.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const run = () => {
    frame = 0;
    const work = pending;
    pending = null;
    work?.();
  };
  const later = (work: () => void) => {
    pending = work;
    if (frame === 0) frame = requestAnimationFrame(run);
  };
  const flush = () => {
    if (frame !== 0) cancelAnimationFrame(frame);
    run();
  };

  const pair = (): { centre: Vec; spread: number } => {
    const [a, b] = [...pointers.values()];
    return { centre: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, spread: Math.max(1, distance(a, b)) };
  };

  const down = (event: PointerEvent) => {
    if (event.pointerType === "mouse" && event.button !== 0 && event.button !== 1) return;
    if (pointers.size >= 2) return;
    // Sin los avisos de ratón que vienen detrás, que se llevarían el foco. Lo que se
    // estuviera escribiendo en un campo se da por acabado.
    event.preventDefault();
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    root.setPointerCapture(event.pointerId);
    const at = place(event);
    pointers.set(event.pointerId, at);
    if (pointers.size === 2) {
      flush();
      if (mode === "drag") handlers().onDrop(target as T, false);
      mode = "pinch";
      ({ centre: last, spread } = pair());
      return;
    }
    touch = event.pointerType !== "mouse";
    [start, last] = [at, at];
    target = handlers().pick(at, touch, event.target instanceof Element ? event.target : null);
    mode = event.button === 1 ? "pan" : "wait";
    handlers().onHover(null);
  };

  const move = (event: PointerEvent) => {
    const at = place(event);
    if (!pointers.has(event.pointerId)) {
      if (event.pointerType === "mouse" && pointers.size === 0) later(() => handlers().onHover(at));
      return;
    }
    pointers.set(event.pointerId, at);
    if (mode === "wait" && distance(at, start) > (touch ? TAP_SLOP.touch : TAP_SLOP.mouse)) mode = handlers().grabs(target as T, touch) ? "drag" : "pan";
    if (mode === "drag") later(() => handlers().onDrag(target as T, start, at, touch));
    else if (mode === "pan") {
      later(() => {
        handlers().onPan(at.x - last.x, at.y - last.y);
        last = at;
      });
    } else if (mode === "pinch" && pointers.size === 2) {
      later(() => {
        if (pointers.size !== 2) return;
        const next = pair();
        handlers().onPan(next.centre.x - last.x, next.centre.y - last.y);
        handlers().onZoom(next.centre, next.spread / spread);
        [last, spread] = [next.centre, next.spread];
      });
    }
  };

  const lift = (event: PointerEvent, keep: boolean) => {
    if (!pointers.has(event.pointerId)) return;
    flush();
    pointers.delete(event.pointerId);
    const [left] = [...pointers.values()];
    if (left) {
      // Queda un dedo del pellizco: sigue moviendo el plano, y al levantarlo no cuenta como toque.
      if (mode === "pinch") [mode, last] = ["pan", left];
      return;
    }
    const [done, piece] = [mode, target as T];
    [mode, target] = ["idle", null];
    if (done === "drag") handlers().onDrop(piece, keep);
    else if (done === "wait" && keep) handlers().onTap(piece, start, touch);
    handlers().onEnd?.();
  };
  const up = (event: PointerEvent) => lift(event, true);
  const cancel = (event: PointerEvent) => lift(event, false);

  const wheel = (event: WheelEvent) => {
    event.preventDefault();
    if (pointers.size > 0) return;
    const at = place(event);
    if (event.ctrlKey || event.metaKey || isMouseWheelNotch(event)) handlers().onZoom(at, wheelZoomFactor(event));
    else handlers().onPan(-event.deltaX, -event.deltaY);
  };
  const leave = (event: PointerEvent) => {
    if (pointers.size > 0 || event.pointerType !== "mouse") return;
    later(() => handlers().onHover(null));
  };
  const stop = (event: Event) => event.preventDefault();
  // Una estancia pegada al borde se arrastra sin salirse del editor. Los botones (las medidas) necesitan su clic.
  const stay = (event: TouchEvent) => {
    const { clientX } = event.changedTouches[0];
    const edge = clientX < SWIPE_EDGE_PX || clientX > window.innerWidth - SWIPE_EDGE_PX;
    if (edge && event.cancelable && !(event.target instanceof Element && event.target.closest("button"))) event.preventDefault();
  };

  root.addEventListener("pointerdown", down);
  root.addEventListener("pointermove", move);
  root.addEventListener("pointerup", up);
  root.addEventListener("pointercancel", cancel);
  root.addEventListener("pointerleave", leave);
  root.addEventListener("wheel", wheel, { passive: false });
  root.addEventListener("touchstart", stay, { passive: false });
  // Safari del iPhone amplía la página entera con el pellizco si no se le dice que no.
  root.addEventListener("gesturestart", stop);
  root.addEventListener("contextmenu", stop);
  return () => {
    if (frame !== 0) cancelAnimationFrame(frame);
    root.removeEventListener("pointerdown", down);
    root.removeEventListener("pointermove", move);
    root.removeEventListener("pointerup", up);
    root.removeEventListener("pointercancel", cancel);
    root.removeEventListener("pointerleave", leave);
    root.removeEventListener("wheel", wheel);
    root.removeEventListener("touchstart", stay);
    root.removeEventListener("gesturestart", stop);
    root.removeEventListener("contextmenu", stop);
  };
}
