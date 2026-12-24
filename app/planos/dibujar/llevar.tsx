"use client";

// Llevar algo de una fila de botones al plano: se coge su botón y se arrastra
// hasta donde va. En el móvil la fila se desliza de lado, así que es hacia arriba o
// hacia abajo como se coge; en la rejilla, hacia los lados. Un toque sin arrastrar
// sigue siendo un toque.

import { useCallback, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Vec } from "@/lib/planos/dibujo/geometria";
import type { Piece } from "./estado";
import type { CanvasHandle } from "./lienzo";

/** Lo que hay que mover el dedo o el ratón para que deje de ser un toque, en píxeles. */
const START_PX = { touch: 8, mouse: 5 };
/** La etiqueta que acompaña al dedo va por encima de él, y no se sale por los lados. */
const TAG_PX = { lift: 44, side: 72 };

/** Lo que se lleva y cómo se enseña hasta que llega al plano. */
interface Load {
  piece: Piece;
  label: string;
  icon: ReactNode;
}

/** Lo que va en el botón del que se coge. */
export type Grip = Pick<ButtonHTMLAttributes<HTMLButtonElement>, "onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel" | "onClickCapture">;

interface Held extends Load {
  pointer: number;
  touch: boolean;
  /** Hacia dónde desliza el navegador los botones: hacia el otro lado, se coge. */
  slides: string;
  from: Vec;
  at: Vec;
  moving: boolean;
}

export interface CarryOptions {
  canvas: () => CanvasHandle | null;
  /** Si cabe otra. */
  ready?: (piece: Piece) => boolean;
  /** La estancia se ha quedado en el plano. */
  onPut?: (id: string) => void;
}

interface Carry {
  /** Se pone en lo que envuelve a los botones: mientras se lleva algo, nada se desliza debajo del dedo. */
  root: (element: HTMLElement | null) => (() => void) | undefined;
  gripOf: (load: Load) => Grip;
  /** Lo que acompaña al puntero hasta que llega al plano. */
  tag: ReactNode;
}

/** `true` si el movimiento ya no es un toque ni un deslizar de la fila. */
function takes({ touch, slides, from, at }: Held): boolean {
  const [across, along] = [Math.abs(at.x - from.x), Math.abs(at.y - from.y)];
  if (!touch) return Math.hypot(across, along) >= START_PX.mouse;
  if (slides === "pan-x") return along >= START_PX.touch && along >= across;
  if (slides === "pan-y") return across >= START_PX.touch && across >= along;
  return Math.hypot(across, along) >= START_PX.touch;
}

export function useCarry({ canvas, ready, onPut }: CarryOptions): Carry {
  const held = useRef<Held | null>(null);
  const swallow = useRef(false);
  const frame = useRef(0);
  const [away, setAway] = useState<Held | null>(null);

  // Varios avisos seguidos se atienden de una vez, en la siguiente imagen.
  const follow = () => {
    frame.current = 0;
    const carried = held.current;
    if (!carried?.moving) return;
    const placed = canvas()?.carry(carried.piece, carried.at, carried.touch) ?? false;
    setAway(placed ? null : { ...carried });
  };

  /** `pointer`: el dedo que se levanta; si es otro, se sigue llevando. */
  const letGo = (pointer: number, keep: boolean) => {
    const carried = held.current;
    if (carried?.pointer !== pointer) return;
    if (frame.current !== 0) {
      cancelAnimationFrame(frame.current);
      follow();
    }
    held.current = null;
    if (!carried.moving) return;
    setAway(null);
    const placed = canvas()?.letGo(keep) ?? null;
    if (placed) onPut?.(placed);
  };

  const gripOf = (load: Load): Grip => ({
    onPointerDown: (event) => {
      swallow.current = false;
      if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
      const at = { x: event.clientX, y: event.clientY };
      held.current = { ...load, pointer: event.pointerId, touch: event.pointerType !== "mouse", slides: getComputedStyle(event.currentTarget).touchAction, from: at, at, moving: false };
      // Desde el principio: un ratón rápido ya está fuera del botón en el siguiente aviso.
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event) => {
      const carried = held.current;
      if (!carried || carried.pointer !== event.pointerId) return;
      carried.at = { x: event.clientX, y: event.clientY };
      if (!carried.moving) {
        if (!takes(carried)) return;
        if (ready && !ready(carried.piece)) {
          held.current = null;
          return;
        }
        carried.moving = true;
        // Al soltar llega también un clic, que pondría otra.
        swallow.current = true;
      }
      if (frame.current === 0) frame.current = requestAnimationFrame(follow);
    },
    onPointerUp: (event) => letGo(event.pointerId, true),
    onPointerCancel: (event) => letGo(event.pointerId, false),
    onClickCapture: (event) => {
      if (!swallow.current) return;
      swallow.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  });

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  // `touch-action` ya le dice al navegador que no deslice; esto es para el que no haga caso.
  const root = useCallback((element: HTMLElement | null) => {
    if (!element) return;
    const stop = (event: TouchEvent) => {
      if (held.current?.moving && event.cancelable) event.preventDefault();
    };
    element.addEventListener("touchmove", stop, { passive: false });
    return () => element.removeEventListener("touchmove", stop);
  }, []);

  return { root, gripOf, tag: away ? createPortal(<Tag {...away} />, document.body) : null };
}

function Tag({ label, icon, at, touch }: Held) {
  const x = Math.min(window.innerWidth - TAG_PX.side, Math.max(TAG_PX.side, at.x));
  return (
    <div aria-hidden className="pointer-events-none fixed top-0 left-0 z-[60]" style={{ transform: `translate(${Math.round(x)}px, ${Math.round(at.y - (touch ? TAG_PX.lift : 0))}px)` }}>
      <span className="absolute top-0 left-0 inline-flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-control border-[1.5px] border-foreground bg-accent px-3 py-2 text-sm font-semibold whitespace-nowrap text-accent-foreground [&_svg]:size-4.5">
        {icon}
        {label}
      </span>
    </div>
  );
}
