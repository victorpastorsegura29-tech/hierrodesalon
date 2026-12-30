"use client";

// La foto a la vista con unos puntos que se arrastran: las esquinas de la hoja o
// los extremos de una medida. Se acerca y se mueve como el plano, y al arrastrar
// un punto sale una lupa, que el dedo tapa justo lo que hay que ver.

import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react";
import { distance, type Box, type Vec } from "@/lib/planos/dibujo/geometria";
import { cn } from "@/lib/utils";
import { watchGestures } from "../gestos";
import { fitView, keepInSight, panBy, resizeView, toScreen, zoomAt, type Size, type View } from "../vista";

/** La foto se trata como si midiera esto de lado: así valen las mismas cuentas de encuadre que en el plano. */
const SIDE = 12;
/** Radio con el que se coge un punto, en píxeles. */
const REACH_PX = { touch: 34, mouse: 18 };
const LOUPE = { size: 132, zoom: 3 };

export interface StagePoint {
  id: string;
  label: string;
  /** En puntos de la imagen. */
  at: Vec;
  tone?: "main" | "second";
}

interface PhotoStageProps {
  image: { url: string; width: number; height: number };
  points: ReadonlyArray<StagePoint>;
  onMove: (id: string, at: Vec) => void;
  /** Lo que se puede sacar un punto fuera de la imagen, en tantos por uno de su lado. */
  beyond?: number;
  /** En una pantalla pequeña se empieza con la foto llenando el hueco, aunque no se vea entera: para señalar algo pequeño. */
  fill?: boolean;
  /** Lo que une los puntos, en píxeles de pantalla. */
  children: (screen: (at: Vec) => Vec, size: Size) => ReactNode;
  className?: string;
}

const isSmall = (size: Size): boolean => size.width < 700;
const insetsOf = (size: Size) => {
  const margin = isSmall(size) ? 26 : 44;
  return { top: margin, right: margin, bottom: margin, left: margin };
};
/** Lo más que se acerca para llenar el hueco: con una foto muy alargada se perdería de vista casi toda. */
const MAX_FILL = 2.6;

/** Encuadre con la foto llenando el hueco, centrada. */
function fillView(box: Box, size: Size): View {
  const whole = fitView(box, size, { top: 0, right: 0, bottom: 0, left: 0 });
  const factor = Math.max(size.width / ((box.maxX - box.minX) * whole.k), size.height / ((box.maxY - box.minY) * whole.k));
  return zoomAt(whole, { x: size.width / 2, y: size.height / 2 }, Math.min(MAX_FILL, Math.max(1, factor)));
}

export function PhotoStage({ image, points, onMove, beyond = 0, fill = false, children, className }: PhotoStageProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size | null>(null);
  const [view, setView] = useState<View>({ k: 30, x: 0, y: 0 });
  const [held, setHeld] = useState<string | null>(null);
  const unit = Math.max(image.width, image.height) / SIDE;
  const box = useMemo(() => ({ minX: 0, minY: 0, maxX: image.width / unit, maxY: image.height / unit }), [image.width, image.height, unit]);
  const fitted = useRef(true);

  const screen = (at: Vec): Vec => toScreen(view, { x: at.x / unit, y: at.y / unit });
  const bound = (value: number, side: number): number => Math.min(side * (1 + beyond), Math.max(-side * beyond, value));
  const inImage = (at: Vec): Vec => ({ x: bound(at.x, image.width), y: bound(at.y, image.height) });

  const onResize = useEffectEvent((next: Size) => {
    if (next.width < 1 || next.height < 1) return;
    setView((current) => (size && !fitted.current ? resizeView(current, size, next) : fill && isSmall(next) ? fillView(box, next) : fitView(box, next, insetsOf(next))));
    setSize(next);
  });
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const observer = new ResizeObserver(([entry]) => onResize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  /** Dónde estaba el punto al cogerlo: el dedo casi nunca cae justo encima. */
  const grabbed = useRef<Vec | null>(null);
  const settle = (next: View): View => (size ? keepInSight(next, box, size) : next);
  const handlers = useEffectEvent(() => ({
    pick: (at: Vec, touch: boolean): string | null => {
      const near = points.map((point) => ({ point, gap: distance(screen(point.at), at) })).sort((a, b) => a.gap - b.gap)[0];
      const target = near && near.gap <= (touch ? REACH_PX.touch : REACH_PX.mouse) ? near.point : null;
      grabbed.current = target?.at ?? null;
      setHeld(target?.id ?? null);
      return target?.id ?? null;
    },
    grabs: (target: string | null) => target !== null,
    onTap: () => setHeld(null),
    onDrag: (target: string | null, from: Vec, at: Vec) => {
      if (target === null || !grabbed.current) return;
      const scale = unit / view.k;
      onMove(target, inImage({ x: grabbed.current.x + (at.x - from.x) * scale, y: grabbed.current.y + (at.y - from.y) * scale }));
    },
    onDrop: (target: string | null, keep: boolean) => {
      if (!keep && target !== null && grabbed.current) onMove(target, grabbed.current);
      setHeld(null);
    },
    onPan: (dx: number, dy: number) => {
      setHeld(null);
      fitted.current = false;
      setView((current) => settle(panBy(current, dx, dy)));
    },
    onZoom: (at: Vec, factor: number) => {
      setHeld(null);
      fitted.current = false;
      setView((current) => settle(zoomAt(current, at, factor)));
    },
    onHover: () => {},
  }));
  useEffect(() => {
    const root = rootRef.current;
    return root ? watchGestures<string | null>(root, () => handlers()) : undefined;
  }, []);

  const scale = view.k / unit;
  const origin = toScreen(view, { x: 0, y: 0 });
  const active = held === null ? undefined : points.find((point) => point.id === held);

  return (
    <div ref={rootRef} className={cn("relative touch-none overflow-hidden bg-[var(--stage)] select-none [-webkit-touch-callout:none]", className)}>
      {size ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- es una imagen del propio dispositivo, no de la web */}
          <img src={image.url} alt="" draggable={false} className="pointer-events-none absolute top-0 left-0 max-w-none origin-top-left" style={{ width: image.width, height: image.height, transform: `translate(${origin.x}px, ${origin.y}px) scale(${scale})` }} />
          <svg width={size.width} height={size.height} className="pointer-events-none absolute inset-0" aria-hidden focusable="false">
            {children(screen, size)}
          </svg>
          {points.map((point) => {
            const at = screen(point.at);
            return (
              <button
                key={point.id}
                type="button"
                data-grab
                aria-label={`${point.label}. Se mueve con las flechas.`}
                onKeyDown={(event) => {
                  const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
                  if (!arrow) return;
                  event.preventDefault();
                  const by = event.shiftKey ? 10 : 1;
                  onMove(point.id, inImage({ x: point.at.x + arrow[0] * by, y: point.at.y + arrow[1] * by }));
                }}
                className="absolute -mt-6 -ml-6 flex size-12 cursor-grab items-center justify-center rounded-full outline-none focus-visible:outline-2 focus-visible:outline-ring active:cursor-grabbing"
                style={{ left: at.x, top: at.y }}
              >
                <span aria-hidden className={cn("size-6 rounded-full border-[3px] bg-transparent shadow-[0_0_0_1.5px_#fff,inset_0_0_0_1.5px_#fff]", point.tone === "second" ? "border-[#7a3ff2]" : "border-[#0e1110]", held === point.id && "opacity-0")} />
              </button>
            );
          })}
          {active ? <Loupe image={image} at={active.at} scale={Math.max(1.2, scale * LOUPE.zoom)} left={screen(active.at).x > size.width / 2 || screen(active.at).y > LOUPE.size + 90} /> : null}
        </>
      ) : null}
    </div>
  );
}

function Loupe({ image, at, scale, left }: { image: PhotoStageProps["image"]; at: Vec; scale: number; left: boolean }) {
  const half = LOUPE.size / 2;
  return (
    <div aria-hidden className={cn("pointer-events-none absolute top-3 overflow-hidden rounded-full border-2 border-[#0e1110] bg-[var(--stage)] shadow-raised", left ? "left-3" : "right-3")} style={{ width: LOUPE.size, height: LOUPE.size }}>
      <div
        className="absolute inset-0 bg-no-repeat"
        style={{ backgroundImage: `url(${image.url})`, backgroundSize: `${image.width * scale}px ${image.height * scale}px`, backgroundPosition: `${half - 2 - at.x * scale}px ${half - 2 - at.y * scale}px` }}
      />
      <svg viewBox="0 0 128 128" className="absolute inset-0 size-full" focusable="false">
        <path d="M64 40V88M40 64H88" stroke="#fff" strokeWidth={3.5} />
        <path d="M64 40V88M40 64H88" stroke="#0e1110" strokeWidth={1.25} />
      </svg>
    </div>
  );
}
