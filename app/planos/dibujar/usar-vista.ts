"use client";

// Qué trozo del plano se ve en el lienzo y a qué escala. Dos reglas:
//  - lo que se acaba de poner o de cambiar tiene que verse;
//  - mientras se elige y se arrastra, el plano no se mueve solo de donde está.
// Si el panel, el teclado o la barra de arriba van a tapar lo elegido, el plano se
// aparta lo justo; cuando se van, vuelve a su sitio.

import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { growBox, type Box, type Vec } from "@/lib/planos/dibujo/geometria";
import { SHEET_CENTRE } from "@/lib/planos/dibujo/estancias";
import type { Step } from "./estado";
import { fitView, insetsOf, keepInSight, onPaper, panBy, resizeView, sameView, toScreen, viewAfterDrop, viewAround, viewToShow, zoomAt, type Insets, type Size, type View } from "./vista";

/** Con el papel en blanco se mira a donde va a salir la primera estancia. */
const BLANK: Box = { minX: SHEET_CENTRE.x, minY: SHEET_CENTRE.y, maxX: SHEET_CENTRE.x, maxY: SHEET_CENTRE.y };
const FLIGHT_MS = 260;
/** Con el plano entero a la vista más pequeño que esto (px/m), para poner mecanismos se acerca la estancia. */
const CLOSE_K = 55;
/** Al correrse el papel mientras se arrastra, la parte del lienzo que guarda sitio a lo que ya hay: lo nuevo va a su lado, no a la otra punta. */
const KEEP_SHARE = 0.3;

/** Quién manda en la vista: el plano entero, una estancia que se ha acercado al elegirla, o quien la ha movido a mano. */
type Framing = "plan" | "room" | "free";

interface ViewOptions {
  step: Step;
  /** Lo dibujado y, si se calca, la imagen. `null` con el papel en blanco. */
  plan: Box | null;
  /** Lo elegido. */
  chosen: Box | null;
  /** Estancia que hay que acercar para acertar con lo que se pone en ella. */
  closeUp: { id: string; box: Box } | null;
  /** Hay una barra arriba, encima del plano. */
  bar: boolean;
  /** Botones de acercar que se ven encima del plano. */
  controls: number;
  /** Al cambiar `nonce`, esa caja tiene que verse (`null`: el plano entero). */
  focus: { box: Box | null; nonce: number };
}

export function useCanvasView({ step, plan, chosen, closeUp, bar, controls, focus }: ViewOptions) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size | null>(null);
  const [view, setView] = useState<View>({ k: 40, x: 0, y: 0 });
  /** La vista de ahora mismo y, si está volando, a dónde va. */
  const now = useRef<View>(view);
  const aim = useRef<View>(view);
  const flight = useRef(0);
  const framing = useRef<Framing>("plan");
  /** Dónde estaba el plano antes de apartarse. */
  const rest = useRef<View | null>(null);
  /** Hay un dedo en el lienzo: hasta que se levante, nada mueve el plano por su cuenta. */
  const held = useRef<"no" | "yes" | "resized">("no");

  const put = useCallback((next: View) => {
    now.current = next;
    setView(next);
  }, []);

  const land = useCallback(() => {
    cancelAnimationFrame(flight.current);
    aim.current = now.current;
  }, []);

  const jump = useCallback(
    (to: View) => {
      cancelAnimationFrame(flight.current);
      aim.current = to;
      put(to);
    },
    [put],
  );

  const fly = useCallback(
    (to: View) => {
      // Ya está ahí, o ya va hacia ahí.
      if (sameView(to, aim.current)) return;
      cancelAnimationFrame(flight.current);
      aim.current = to;
      const from = now.current;
      const duration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : FLIGHT_MS;
      let begin = 0;
      const next = (time: number) => {
        if (begin === 0) begin = time;
        const t = duration === 0 ? 1 : Math.min(1, (time - begin) / duration);
        const ease = 1 - Math.pow(1 - t, 3);
        // El zoom, en proporción; el sitio, siguiendo al zoom para que no se vea dar un rodeo.
        const k = from.k * Math.pow(to.k / from.k, ease);
        const share = Math.abs(to.k - from.k) < 1e-6 ? ease : (1 / from.k - 1 / k) / (1 / from.k - 1 / to.k);
        put(t === 1 ? to : { k, x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share });
        if (t < 1) flight.current = requestAnimationFrame(next);
      };
      flight.current = requestAnimationFrame(next);
    },
    [put],
  );

  /** Lo que mide el lienzo ahora: si acaba de cambiar el panel, `size` todavía no lo sabe. */
  const measure = (): Size | null => {
    const box = rootRef.current?.getBoundingClientRect();
    return box && box.width > 0 && box.height > 0 ? { width: box.width, height: box.height } : size;
  };

  const free = (room: Size): Insets => insetsOf(room, bar, controls);

  const whole = (room: Size): View => {
    const box = plan ?? BLANK;
    return fitView(step === "rooms" || !plan ? onPaper(box, room) : box, room, free(room));
  };

  const frameAll = (room: Size) => {
    framing.current = "plan";
    rest.current = null;
    fly(whole(room));
  };

  /** Se aparta lo justo de lo que haya venido a tapar el lienzo, o vuelve a donde estaba si ya no hay nada. */
  const dodge = (room: Size) => {
    const back = rest.current ?? aim.current;
    // Se encuadró con el teclado fuera, en un lienzo muy corto: ahora hay sitio de sobra.
    if (!rest.current && framing.current === "plan" && whole(room).k > back.k * 1.6) return fly(whole(room));
    const box = chosen ?? (bar && framing.current === "plan" ? plan : null);
    const to = box ? viewAround(back, box, room, bar, controls) : back;
    rest.current = sameView(to, back) ? null : back;
    fly(to);
  };

  // --- Cambia el lienzo --------------------------------------------------------

  const onResize = useEffectEvent((next: Size) => {
    if (next.width < 1 || next.height < 1) return;
    setSize(next);
    if (!size) jump(whole(next));
    else if (Math.abs(next.width - size.width) > 1) {
      // Se gira el móvil o cambia la ventana.
      rest.current = null;
      if (framing.current === "plan") fly(whole(next));
      else jump(resizeView(now.current, size, next));
    } else if (held.current !== "no") held.current = "resized";
    else if (step !== "rooms" && framing.current === "plan") fly(whole(next));
    else dodge(next);
  });
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const observer = new ResizeObserver(([entry]) => onResize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(root);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(flight.current);
    };
  }, []);

  const onBar = useEffectEvent(() => {
    if (!size) return;
    if (step === "rooms") dodge(size);
    // La barra de arriba no tapa el plano: si le cae encima, baja un poco.
    else if (framing.current === "plan" && (!bar || (plan && toScreen(now.current, { x: 0, y: plan.minY }).y < 72))) fly(whole(size));
  });
  useEffect(() => onBar(), [bar]);

  // --- Cambia lo que se hace ---------------------------------------------------

  // Cada paso empieza con el plano entero, salvo que se esté trabajando de cerca.
  const onStep = useEffectEvent(() => {
    const room = size && measure();
    if (room && (framing.current !== "free" || aim.current.k < whole(room).k * 1.6)) frameAll(room);
  });
  useEffect(() => onStep(), [step]);

  // Con el plano lejos no se acierta a poner un enchufe: al elegir una estancia se acerca, y al soltarla se vuelve.
  const closeId = closeUp?.id ?? null;
  const away = step !== "points" || chosen === null;
  const onCloseUp = useEffectEvent(() => {
    const room = size && measure();
    if (!room) return;
    if (closeUp && (framing.current === "room" || (framing.current === "plan" && whole(room).k < CLOSE_K))) {
      framing.current = "room";
      rest.current = null;
      fly(fitView(growBox(closeUp.box, 0.1), room, free(room)));
    } else if (away && framing.current === "room") frameAll(room);
  });
  useEffect(() => onCloseUp(), [closeId, away]);

  const onFocus = useEffectEvent(() => {
    const room = size && measure();
    if (!room) return;
    if (!focus.box) return frameAll(room);
    const to = viewToShow(aim.current, focus.box, whole(room), room, free(room));
    if (sameView(to, aim.current)) return;
    rest.current = null;
    if (sameView(to, whole(room))) framing.current = "plan";
    fly(to);
  });
  useEffect(() => {
    if (focus.nonce > 0) onFocus();
  }, [focus.nonce]);

  // --- Lo que hace quien dibuja ------------------------------------------------

  const byHand = (to: View): View => {
    framing.current = "free";
    rest.current = null;
    return size ? keepInSight(to, plan ?? BLANK, size) : to;
  };

  return {
    rootRef,
    size,
    view,
    /** La vista de este instante: `view` es la de la última vez que se pintó. */
    live: () => now.current,
    /** Vuelve a encuadrar si no la ha movido nadie: por ejemplo, al llegar la imagen que se calca. */
    refit: () => {
      if (size && framing.current === "plan") fly(whole(size));
    },
    showAll: () => {
      if (size) frameAll(size);
    },
    pan: (dx: number, dy: number) => jump(byHand(panBy(now.current, dx, dy))),
    zoom: (at: Vec, factor: number) => jump(byHand(zoomAt(now.current, at, factor))),
    /** Acerca o aleja desde los botones: el centro no se mueve. */
    zoomBy: (factor: number) => {
      if (size) fly(byHand(zoomAt(aim.current, { x: size.width / 2, y: size.height / 2 }, factor)));
    },
    /** Corre el papel mientras se arrastra algo, sin perder `anchor` de vista. Dice si se ha movido. */
    creep: (dx: number, dy: number, anchor: Box): boolean => {
      if (!size) return false;
      const from = now.current;
      const limit = keepInSight(panBy(from, dx, dy), anchor, size, { x: size.width * KEEP_SHARE, y: size.height * KEEP_SHARE });
      // Si lo que ya hay estaba casi fuera, no se trae de vuelta: solo no se aleja más.
      const to = { k: from.k, x: (limit.x - from.x) * dx < 0 ? limit.x : from.x, y: (limit.y - from.y) * dy < 0 ? limit.y : from.y };
      if (sameView(to, from)) return false;
      framing.current = "free";
      rest.current = null;
      jump(to);
      return true;
    },
    /** Lo que se acaba de soltar no se queda asomando fuera del lienzo ni debajo de los botones. `all`: que se siga viendo todo. */
    reveal: (piece: Box, all: Box | null) => {
      const to = size && viewAfterDrop(aim.current, piece, all, size, controls);
      if (!to || sameView(to, aim.current)) return;
      rest.current = null;
      fly(to);
    },
    /** Se pone un dedo en el lienzo: el plano se para donde esté y ahí se queda. */
    hold: () => {
      held.current = "yes";
      land();
    },
    /** Se levanta: si mientras tanto ha cambiado el lienzo, se atiende ahora. */
    release: () => {
      const late = held.current === "resized";
      held.current = "no";
      const room = late ? measure() : null;
      if (room) dodge(room);
    },
  };
}
