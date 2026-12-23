// Movimiento de las vistas en planta (la de la vivienda y la del edificio):
// arrastrar, pellizcar, rueda, doble toque, teclado e inercia, con el mismo
// paso de zoom y los mismos tiempos que el 3D.
//
// Mientras se mueve, el dibujo se lleva con un `transform` de CSS y no se
// vuelve a pintar el SVG en cada imagen (en un móvil, con un edificio de
// muchas plantas, pintarlo tarda más de lo que dura una imagen). Al pararse,
// la página fija el `viewBox` con el encuadre nuevo, avisa con `sync` y el
// `transform` se quita.

import { watchWheelGestures, wheelZoomFactor } from "../gesto-rueda";
import type { LabelLayer, LabelSpec } from "./rotulos";

/** Encuadre: centro en metros del dibujo y aumento (1 = todo a la vista). */
export interface PlanFrame {
  cx: number;
  cy: number;
  zoom: number;
}

export interface PlanMotionOptions {
  /** Lo que se mueve con `transform` durante el gesto (el SVG, del tamaño de la vista). */
  surface: () => HTMLElement | SVGElement | null;
  /** Píxeles por metro con aumento 1, o `null` si la vista aún no tiene tamaño. */
  fitScale: () => number | null;
  /** El encuadre permitido más parecido a uno dado. */
  clamp: (frame: PlanFrame) => PlanFrame;
  /** Encuadre de partida (todo a la vista). */
  home: () => PlanFrame;
  /** Cada imagen mientras se mueve (rótulos, escala). */
  onMove: (frame: PlanFrame) => void;
  /** Se ha parado: la página pinta este encuadre y después llama a `sync`. */
  onSettle: (frame: PlanFrame) => void;
  /** Un toque (ya se sabe que no es doble). `touch`: con el dedo (se apunta con más margen). */
  onTap: (clientX: number, clientY: number, touch: boolean) => void;
  /** Doble toque, antes de acercar ahí (por ejemplo, para elegir lo tocado). */
  onDoubleTap?: (clientX: number, clientY: number, touch: boolean) => void;
  /** El ratón pasa por encima sin pulsar (como mucho una vez por imagen). */
  onHover?: (clientX: number, clientY: number) => void;
  onLeave?: () => void;
  /** Empieza un gesto (para esconder avisos que estorban). */
  onGestureStart?: () => void;
  /** Esc: devuelve `true` si ha soltado algo. */
  onEscape?: () => boolean;
}

// Criterios del movimiento (los mismos que en el 3D).
const TAP_MOVE_PX = 7;
const TAP_TIME_MS = 450;
export const DOUBLE_TAP_MS = 320;
const DOUBLE_TAP_ZOOM = 2.2;
const KEY_ZOOM = 1.5;
const KEY_STEP_PX = 70;
/** La inercia se apaga en unas décimas de segundo. */
const INERTIA_TIME_S = 0.16;
const MIN_THROW_PX_S = 60;
const STOP_PX_S = 12;
/** Pausa de la rueda o del teclado tras la que se fija el dibujo. */
const SETTLE_AFTER_MS = 160;
const SAMPLE_WINDOW_MS = 100;
const STILL_BEFORE_RELEASE_MS = 60;

const easeInOut = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
/** Hora del gesto (la del propio evento: con imágenes lentas los eventos llegan juntos). */
const eventTime = (event: Event): number => (event.timeStamp > 0 ? event.timeStamp : performance.now());

interface Sample {
  t: number;
  x: number;
  y: number;
}

export class PlanMotion {
  /** Encuadre que se ve ahora (con el `transform` puesto). */
  private live: PlanFrame | null = null;
  /** Encuadre que tiene pintado el SVG. */
  private shown: PlanFrame | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  private drag: { id: number; x: number; y: number; from: PlanFrame; moved: boolean; time: number; samples: Sample[]; wait?: boolean } | null = null;
  private pinch: { gap: number; x: number; y: number; from: PlanFrame } | null = null;
  private lastTap: { x: number; y: number; time: number } | null = null;
  private tapTimer = 0;
  private animation = 0;
  private inertia: { vx: number; vy: number; last: number } | null = null;
  private inertiaFrame = 0;
  private moveFrame = 0;
  private hoverFrame = 0;
  private settleTimer = 0;
  private reducedMotion: boolean;
  private readonly detach: () => void;

  constructor(
    private readonly root: HTMLElement,
    private readonly options: PlanMotionOptions,
  ) {
    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const wheelGestures = watchWheelGestures(root);

    const onWheel = (event: WheelEvent) => {
      const frame = this.live;
      // Si el giro de rueda empezó bajando por la página, sigue siendo de la página.
      if (!frame || wheelGestures.belongsToPage()) return;
      // Con todo a la vista, alejar más es seguir bajando por la página.
      if (event.deltaY > 0 && frame.zoom <= 1.0001) {
        wheelGestures.handToPage();
        return;
      }
      event.preventDefault();
      this.stopMotion();
      this.set(this.zoomAt(event.clientX, event.clientY, wheelZoomFactor(event), frame));
      this.settleSoon(SETTLE_AFTER_MS);
    };

    const onPointerDown = (event: PointerEvent) => {
      const frame = this.live;
      if (!frame) return;
      this.stopMotion();
      this.cancelSettle();
      root.setPointerCapture?.(event.pointerId);
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (this.pointers.size === 1) {
        const time = eventTime(event);
        this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY, from: frame, moved: false, time, samples: [{ t: time, x: event.clientX, y: event.clientY }] };
        // Donde un dedo en vertical baja la página, no se mueve el plano hasta saber hacia dónde va.
        this.drag.wait = event.pointerType === "touch" && getComputedStyle(root).touchAction === "pan-y";
      } else if (this.pointers.size === 2) {
        const [first, second] = [...this.pointers.values()];
        this.drag = null;
        this.pinch = { gap: Math.max(1, Math.hypot(first.x - second.x, first.y - second.y)), x: (first.x + second.x) / 2, y: (first.y + second.y) / 2, from: frame };
        this.begin();
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      const frame = this.live;
      const fit = this.options.fitScale();
      if (!frame || !fit) return;
      if (!this.pointers.has(event.pointerId)) {
        // Solo el ratón pasa por encima sin pulsar.
        if (event.pointerType !== "mouse" || !this.options.onHover) return;
        const { clientX, clientY } = event;
        if (this.hoverFrame) cancelAnimationFrame(this.hoverFrame);
        this.hoverFrame = requestAnimationFrame(() => {
          this.hoverFrame = 0;
          this.options.onHover?.(clientX, clientY);
        });
        return;
      }
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const pinch = this.pinch;
      if (pinch && this.pointers.size === 2) {
        // Dos dedos: su separación acerca y su punto medio arrastra.
        const [first, second] = [...this.pointers.values()];
        const middle = { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
        const zoomed = this.zoomAt(pinch.x, pinch.y, Math.hypot(first.x - second.x, first.y - second.y) / pinch.gap, pinch.from);
        const scale = fit * zoomed.zoom;
        this.set({ ...zoomed, cx: zoomed.cx - (middle.x - pinch.x) / scale, cy: zoomed.cy - (middle.y - pinch.y) / scale });
        return;
      }
      const drag = this.drag;
      if (!drag || drag.id !== event.pointerId) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      const now = eventTime(event);
      drag.samples.push({ t: now, x: event.clientX, y: event.clientY });
      while (drag.samples.length > 2 && now - drag.samples[1].t > SAMPLE_WINDOW_MS) drag.samples.shift();
      if (drag.wait) {
        if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy)) return;
        drag.wait = false;
      }
      if (!drag.moved && Math.hypot(dx, dy) > TAP_MOVE_PX) {
        drag.moved = true;
        root.dataset.dragging = "true";
        this.begin();
      }
      if (drag.moved) {
        const scale = fit * drag.from.zoom;
        this.set({ ...drag.from, cx: drag.from.cx - dx / scale, cy: drag.from.cy - dy / scale });
      }
    };

    const onPointerUp = (event: PointerEvent) => {
      if (!this.pointers.delete(event.pointerId)) return;
      if (this.pointers.size < 2) this.pinch = null;
      const frame = this.live;
      if (this.pointers.size === 1 && frame) {
        // Queda un dedo: sigue arrastrando desde donde está.
        const [[id, rest]] = [...this.pointers.entries()];
        const time = eventTime(event);
        this.drag = { id, x: rest.x, y: rest.y, from: frame, moved: true, time, samples: [{ t: time, x: rest.x, y: rest.y }] };
        return;
      }
      const started = this.drag;
      this.drag = null;
      delete root.dataset.dragging;
      if (!started || started.id !== event.pointerId || event.type === "pointercancel") {
        this.settleSoon(0);
        return;
      }
      if (started.moved) {
        if (!this.throwFrom(started.samples, eventTime(event))) this.settleSoon(0);
        return;
      }
      if (started.wait && Math.hypot(event.clientX - started.x, event.clientY - started.y) > TAP_MOVE_PX) return;
      if (eventTime(event) - started.time <= TAP_TIME_MS) this.tap(event.clientX, event.clientY, eventTime(event), event.pointerType !== "mouse");
    };

    const onPointerLeave = () => this.options.onLeave?.();
    const onContextMenu = (event: Event) => event.preventDefault();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const frame = this.live;
      const fit = this.options.fitScale();
      if (!frame || !fit) return;
      const { key } = event;
      const center = this.center();
      const step = KEY_STEP_PX / (fit * frame.zoom);
      if (key === "+" || key === "=") this.animateTo(this.zoomAt(center.x, center.y, KEY_ZOOM, frame), 200);
      else if (key === "-") this.animateTo(this.zoomAt(center.x, center.y, 1 / KEY_ZOOM, frame), 200);
      else if (key === "0" || key === "Home") this.animateTo(this.options.home(), 300);
      else if (key.startsWith("Arrow")) {
        const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
        const move = moves[key];
        if (!move) return;
        this.stopMotion();
        this.set({ ...frame, cx: frame.cx + move[0], cy: frame.cy + move[1] });
        this.settleSoon(SETTLE_AFTER_MS);
      } else if (key === "Escape") {
        if (!this.options.onEscape?.()) return;
        // La tecla ya ha servido: que no cierre además la pantalla completa.
        event.stopPropagation();
      } else return;
      event.preventDefault();
    };

    root.addEventListener("wheel", onWheel, { passive: false });
    root.addEventListener("pointerdown", onPointerDown);
    root.addEventListener("pointermove", onPointerMove);
    root.addEventListener("pointerup", onPointerUp);
    root.addEventListener("pointercancel", onPointerUp);
    root.addEventListener("pointerleave", onPointerLeave);
    root.addEventListener("contextmenu", onContextMenu);
    root.addEventListener("keydown", onKeyDown);
    this.detach = () => {
      root.removeEventListener("wheel", onWheel);
      root.removeEventListener("pointerdown", onPointerDown);
      root.removeEventListener("pointermove", onPointerMove);
      root.removeEventListener("pointerup", onPointerUp);
      root.removeEventListener("pointercancel", onPointerUp);
      root.removeEventListener("pointerleave", onPointerLeave);
      root.removeEventListener("contextmenu", onContextMenu);
      root.removeEventListener("keydown", onKeyDown);
      wheelGestures.dispose();
    };
  }

  // ----- Lo que usa la página -----

  /** La página ha pintado este encuadre (su `viewBox`). */
  sync(frame: PlanFrame) {
    this.shown = frame;
    if (!this.busy()) this.live = frame;
    this.applyTransform();
  }

  /** Encuadre que se ve ahora mismo. */
  current(): PlanFrame | null {
    return this.live;
  }

  /** Va a un encuadre sin movimiento. */
  jumpTo(frame: PlanFrame) {
    this.stopMotion();
    this.set(frame);
    this.settleSoon(0);
  }

  /** Va a un encuadre con un movimiento suave (inmediato con «reducir movimiento»). */
  animateTo(target: PlanFrame, duration: number) {
    this.stopMotion();
    const from = this.live;
    if (!from) return;
    const goal = this.options.clamp(target);
    if (this.reducedMotion || duration <= 0) {
      this.jumpTo(goal);
      return;
    }
    this.begin();
    const start = performance.now();
    const step = (time: number) => {
      const t = Math.min(1, Math.max(0, (time - start) / duration));
      const k = easeInOut(t);
      // El aumento cambia en proporción y el centro lo sigue: así el movimiento se ve uniforme.
      const zoom = from.zoom * Math.pow(goal.zoom / from.zoom, k);
      const share = Math.abs(goal.zoom - from.zoom) < 1e-6 ? k : (1 / from.zoom - 1 / zoom) / (1 / from.zoom - 1 / goal.zoom);
      this.set({ cx: from.cx + (goal.cx - from.cx) * share, cy: from.cy + (goal.cy - from.cy) * share, zoom });
      if (t < 1) this.animation = requestAnimationFrame(step);
      else {
        this.animation = 0;
        this.settleSoon(0);
      }
    };
    this.animation = requestAnimationFrame(step);
  }

  /** Acerca o aleja desde el centro de la vista. */
  zoomBy(factor: number) {
    const frame = this.live;
    if (!frame) return;
    const center = this.center();
    this.animateTo(this.zoomAt(center.x, center.y, factor, frame), 220);
  }

  /** Vuelve a ver todo. */
  reset() {
    this.animateTo(this.options.home(), 380);
  }

  /** Encuadre que resulta de acercar sin que se mueva el punto que hay bajo el cursor. */
  zoomAt(clientX: number, clientY: number, factor: number, from: PlanFrame): PlanFrame {
    const fit = this.options.fitScale();
    if (!fit) return from;
    const zoom = this.options.clamp({ ...from, zoom: from.zoom * factor }).zoom;
    const bounds = this.root.getBoundingClientRect();
    const px = clientX - bounds.left - bounds.width / 2;
    const py = clientY - bounds.top - bounds.height / 2;
    const before = fit * from.zoom;
    const after = fit * zoom;
    return { cx: from.cx + px / before - px / after, cy: from.cy + py / before - py / after, zoom };
  }

  /** Punto del dibujo (en metros) que hay en un sitio de la pantalla. */
  toSheet(clientX: number, clientY: number): { x: number; y: number } | null {
    const frame = this.live;
    const fit = this.options.fitScale();
    if (!frame || !fit) return null;
    const bounds = this.root.getBoundingClientRect();
    const scale = fit * frame.zoom;
    return { x: frame.cx + (clientX - bounds.left - bounds.width / 2) / scale, y: frame.cy + (clientY - bounds.top - bounds.height / 2) / scale };
  }

  dispose() {
    this.stopMotion();
    this.cancelSettle();
    if (this.tapTimer) window.clearTimeout(this.tapTimer);
    if (this.moveFrame) cancelAnimationFrame(this.moveFrame);
    if (this.hoverFrame) cancelAnimationFrame(this.hoverFrame);
    this.detach();
  }

  // ----- Por dentro -----

  private center(): { x: number; y: number } {
    const bounds = this.root.getBoundingClientRect();
    return { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
  }

  private busy(): boolean {
    return this.pointers.size > 0 || this.animation !== 0 || this.inertia !== null || this.settleTimer !== 0;
  }

  private begin() {
    this.options.onGestureStart?.();
    const surface = this.options.surface();
    if (surface) surface.style.willChange = "transform";
  }

  /** Pone un encuadre nuevo y lo enseña en la próxima imagen. */
  private set(next: PlanFrame) {
    this.live = this.options.clamp(next);
    if (this.moveFrame) return;
    this.moveFrame = requestAnimationFrame(() => {
      this.moveFrame = 0;
      this.applyTransform();
      if (this.live) this.options.onMove(this.live);
    });
  }

  /** Lleva el dibujo pintado (encuadre `shown`) al que se ve (`live`). */
  private applyTransform() {
    const surface = this.options.surface();
    const fit = this.options.fitScale();
    const shown = this.shown;
    const live = this.live;
    if (!surface || !fit || !shown || !live) return;
    const scale = live.zoom / shown.zoom;
    const k = fit * live.zoom;
    const tx = (shown.cx - live.cx) * k;
    const ty = (shown.cy - live.cy) * k;
    if (Math.abs(scale - 1) < 1e-6 && Math.abs(tx) < 0.01 && Math.abs(ty) < 0.01) {
      if (surface.style.transform) surface.style.transform = "";
      if (!this.busy()) surface.style.willChange = "";
      return;
    }
    surface.style.transformOrigin = "50% 50%";
    surface.style.transform = `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) scale(${scale.toFixed(5)})`;
  }

  /** Inercia corta al soltar un arrastre rápido. Devuelve `false` si no hay. */
  private throwFrom(samples: Sample[], end: number): boolean {
    if (this.reducedMotion || samples.length < 2) return false;
    const last = samples[samples.length - 1];
    if (end - last.t > STILL_BEFORE_RELEASE_MS) return false;
    let first = samples.length - 2;
    while (first > 0 && last.t - samples[first - 1].t <= SAMPLE_WINDOW_MS) first--;
    const from = samples[first];
    const span = Math.max(16, last.t - from.t) / 1000;
    const vx = (last.x - from.x) / span;
    const vy = (last.y - from.y) / span;
    if (Math.hypot(vx, vy) < MIN_THROW_PX_S) return false;
    this.inertia = { vx, vy, last: performance.now() };
    const step = (time: number) => {
      const inertia = this.inertia;
      const frame = this.live;
      const fit = this.options.fitScale();
      if (!inertia || !frame || !fit) return;
      const dt = Math.min(0.05, Math.max(0, (time - inertia.last) / 1000));
      inertia.last = time;
      const scale = fit * frame.zoom;
      const before = frame;
      this.set({ ...frame, cx: frame.cx - (inertia.vx * dt) / scale, cy: frame.cy - (inertia.vy * dt) / scale });
      const decay = Math.exp(-dt / INERTIA_TIME_S);
      inertia.vx *= decay;
      inertia.vy *= decay;
      // Se para al perder velocidad o al llegar al borde.
      const stuck = this.live !== null && Math.abs(this.live.cx - before.cx) < 1e-6 && Math.abs(this.live.cy - before.cy) < 1e-6 && dt > 0;
      if (Math.hypot(inertia.vx, inertia.vy) < STOP_PX_S || stuck) {
        this.inertia = null;
        this.inertiaFrame = 0;
        this.settleSoon(0);
        return;
      }
      this.inertiaFrame = requestAnimationFrame(step);
    };
    this.inertiaFrame = requestAnimationFrame(step);
    return true;
  }

  private tap(clientX: number, clientY: number, time: number, touch: boolean) {
    const double = this.lastTap !== null && time - this.lastTap.time < DOUBLE_TAP_MS && Math.hypot(this.lastTap.x - clientX, this.lastTap.y - clientY) < 28;
    this.lastTap = double ? null : { x: clientX, y: clientY, time };
    if (this.tapTimer) window.clearTimeout(this.tapTimer);
    this.tapTimer = 0;
    if (double) {
      // Doble toque: lo que haya ahí (si la página quiere) y acercarse a ese sitio.
      this.options.onDoubleTap?.(clientX, clientY, touch);
      const frame = this.live;
      if (frame) this.animateTo(this.zoomAt(clientX, clientY, DOUBLE_TAP_ZOOM, frame), 280);
      return;
    }
    // Un toque espera un momento por si llega el segundo (lo que abre una ficha taparía el sitio).
    this.tapTimer = window.setTimeout(() => {
      this.tapTimer = 0;
      this.options.onTap(clientX, clientY, touch);
    }, DOUBLE_TAP_MS);
  }

  private stopMotion() {
    if (this.animation) cancelAnimationFrame(this.animation);
    this.animation = 0;
    if (this.inertiaFrame) cancelAnimationFrame(this.inertiaFrame);
    this.inertiaFrame = 0;
    this.inertia = null;
  }

  private cancelSettle() {
    if (this.settleTimer) window.clearTimeout(this.settleTimer);
    this.settleTimer = 0;
  }

  /** Cuando se para, la página pinta el encuadre nuevo. */
  private settleSoon(delay: number) {
    this.cancelSettle();
    const settle = () => {
      this.settleTimer = 0;
      if (this.pointers.size > 0 || this.animation || this.inertia || !this.live) return;
      this.options.onSettle(this.live);
    };
    if (delay <= 0) {
      // Después de la imagen que enseña el último movimiento.
      this.settleTimer = window.setTimeout(settle, 0);
      return;
    }
    this.settleTimer = window.setTimeout(settle, delay);
  }
}

// ---------------------------------------------------------------------------
// Escala y rótulos encima de la planta
// ---------------------------------------------------------------------------

/** Texto corto de una longitud: metros o centímetros. */
function lengthText(meters: number): string {
  const rounded = meters >= 1 ? Math.round(meters) : Math.round(meters * 100);
  return meters >= 1 ? `${rounded} m` : `${rounded} cm`;
}

export interface PlanOverlay {
  labels: LabelLayer | null;
  /** Barra y texto de la escala. */
  bar: HTMLElement | null;
  text: HTMLElement | null;
}

/** Encuadre con el que se colocaron los rótulos de cada capa la última vez. */
const laidOut = new WeakMap<LabelLayer, { cx: number; cy: number; scale: number; width: number; height: number }>();

/**
 * Coloca la escala y los rótulos para un encuadre: se llama en cada imagen
 * mientras se mueve y después de pintar. Los rótulos usan las coordenadas del
 * dibujo: `x` a lo ancho y `z` a lo alto (la `y` no cuenta). Con `moving`
 * (en mitad de un gesto) y el mismo zoom que la última vez, los rótulos se
 * corren en bloque en lugar de recolocarse uno a uno: en un edificio de muchas
 * plantas, mover cada rótulo en cada imagen cuesta más que todo lo demás.
 */
export function paintPlanOverlay(
  overlay: PlanOverlay,
  view: { width: number; height: number; scale: number; frame: PlanFrame },
  wanted: (spec: LabelSpec) => boolean = () => true,
  boost: (spec: LabelSpec) => number = () => 0,
  moving = false,
) {
  const { width, height, scale, frame } = view;
  if (overlay.bar && overlay.text) {
    // La mayor medida «redonda» que cabe en unos 120 px.
    const limit = 120 / scale;
    const power = Math.pow(10, Math.floor(Math.log10(limit)));
    const nice = [5, 2, 1].map((digit) => digit * power).find((value) => value <= limit) ?? power;
    overlay.bar.style.width = `${Math.round(nice * scale)}px`;
    const text = lengthText(nice);
    if (overlay.text.textContent !== text) overlay.text.textContent = text;
  }
  const labels = overlay.labels;
  if (!labels) return;
  const last = laidOut.get(labels);
  if (moving && last && Math.abs(last.scale - scale) < 1e-9 && last.width === width && last.height === height) {
    labels.shift((last.cx - frame.cx) * scale, (last.cy - frame.cy) * scale);
    return;
  }
  labels.layout(
    {
      width,
      height,
      project: (x, _y, z) => ({ x: (x - frame.cx) * scale + width / 2, y: (z - frame.cy) * scale + height / 2 }),
    },
    wanted,
    boost,
  );
  laidOut.set(labels, { cx: frame.cx, cy: frame.cy, scale, width, height });
}
