"use client";

// Barra de las vistas del modelo 3D (vista, corte y modo) y cubo de
// orientación. No carga el visor: habla con él a través de `viewStore`.

import { useEffect, useId, useRef, useState, useSyncExternalStore, type ComponentType, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Box, Cable, Check, ChevronDown, Cuboid, Grid2x2, PanelBottom, PanelLeft, PanelRight, PanelTop, Rotate3d, ScanEye, Scissors } from "lucide-react";
import { formatNumber } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { DEFAULT_CUT_M, DISPLAY_NAMES, DISPLAY_ORDER, VIEW_NAMES, VIEW_ORDER, viewStore, type DisplayMode, type ViewName } from "./estado";

type Icon = ComponentType<{ className?: string; "aria-hidden"?: boolean }>;

/** Icono de cada vista: la planta vista desde arriba con el lado que se mira resaltado. */
const VIEW_ICONS: Record<ViewName, Icon> = {
  perspective: Rotate3d,
  top: Grid2x2,
  front: PanelBottom,
  back: PanelTop,
  left: PanelLeft,
  right: PanelRight,
  iso: Cuboid,
};

const DISPLAY_ICONS: Record<DisplayMode, Icon> = {
  normal: Box,
  xray: ScanEye,
  install: Cable,
};

/** El corte más bajo que tiene sentido (por debajo no queda nada que ver). */
const MIN_CUT_M = 0.1;
const CUT_STEP_M = 0.05;

const useViewState = () => useSyncExternalStore(viewStore.subscribe, viewStore.get, viewStore.get);

/** Desplegable de las vistas, con su icono, su nombre y la tecla que la elige. */
function ViewMenu() {
  const { view } = useViewState();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const CurrentIcon = VIEW_ICONS[view];

  useEffect(() => {
    if (!open) return;
    // Al abrir, el foco va a la vista que está puesta.
    menuRef.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => window.removeEventListener("pointerdown", onPointerDown, true);
  }, [open]);

  const choose = (next: ViewName) => {
    setOpen(false);
    viewStore.setView(next);
    triggerRef.current?.focus();
  };

  const onMenuKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const move = (index: number) => items[(index + items.length) % items.length]?.focus();
    if (event.key === "ArrowDown") move(at + 1);
    else if (event.key === "ArrowUp") move(at - 1);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(items.length - 1);
    else if (event.key === "Escape") {
      setOpen(false);
      triggerRef.current?.focus();
    } else if (event.key === "Tab") {
      setOpen(false);
      return;
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex min-h-11 items-center gap-2 rounded-control border-[1.5px] border-input bg-card px-3 text-sm font-medium whitespace-nowrap text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&_svg]:size-[1.125rem] [&_svg]:shrink-0"
      >
        <span className="sr-only">Vista: </span>
        <CurrentIcon aria-hidden />
        {VIEW_NAMES[view]}
        <ChevronDown aria-hidden className={cn("text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label="Vistas del modelo"
          onKeyDown={onMenuKey}
          className="absolute top-full left-0 z-30 mt-1.5 w-60 rounded-control border border-border bg-card p-1 shadow-raised"
        >
          {VIEW_ORDER.map((item, index) => {
            const ItemIcon = VIEW_ICONS[item];
            const checked = item === view;
            return (
              <button
                key={item}
                type="button"
                role="menuitemradio"
                aria-checked={checked}
                onClick={() => choose(item)}
                className={cn(
                  "flex min-h-11 w-full items-center gap-2.5 rounded-thumb px-2.5 text-left text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring [&_svg]:size-[1.125rem] [&_svg]:shrink-0",
                  checked ? "bg-primary-soft text-foreground" : "text-foreground hover:bg-muted",
                )}
              >
                <ItemIcon aria-hidden className={checked ? "text-primary" : "text-muted-foreground"} />
                <span className="flex-1">{VIEW_NAMES[item]}</span>
                {checked ? <Check aria-hidden className="text-primary" /> : null}
                <kbd className="grid size-5 place-items-center rounded border border-border font-mono text-[11px] leading-none text-muted-foreground" aria-hidden>
                  {index + 1}
                </kbd>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

/** Corte de altura: un botón para ponerlo o quitarlo y su altura. */
function CutControl() {
  const { cut, cutMax, cutFloor } = useViewState();
  const sliderId = useId();
  const on = cut !== null;
  const max = Math.max(MIN_CUT_M + CUT_STEP_M, cutMax);
  const value = Math.min(cut ?? DEFAULT_CUT_M, max);
  const text = `${formatNumber(value, 2)} m`;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
      <button
        type="button"
        aria-pressed={on}
        onClick={() => viewStore.setCut(on ? null : DEFAULT_CUT_M)}
        className={cn(
          "inline-flex min-h-11 items-center gap-2 rounded-control border-[1.5px] px-3 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&_svg]:size-[1.125rem] [&_svg]:shrink-0",
          on ? "border-primary bg-primary text-primary-foreground" : "border-input bg-card text-foreground hover:bg-muted",
        )}
      >
        <Scissors aria-hidden />
        Corte
      </button>
      {on ? (
        <div className="flex min-w-0 items-center gap-2.5">
          <label htmlFor={sliderId} className="sr-only">
            Altura del corte{cutFloor ? ` en ${cutFloor}` : ""}
          </label>
          <input
            id={sliderId}
            type="range"
            min={MIN_CUT_M}
            max={max}
            step={CUT_STEP_M}
            value={value}
            aria-valuetext={text}
            onChange={(event) => viewStore.setCut(Number(event.target.value))}
            className="h-11 w-32 cursor-pointer accent-[var(--primary)] sm:w-40"
          />
          <span className="font-mono text-sm whitespace-nowrap text-foreground tabular-nums">{text}</span>
          {cutFloor ? (
            <span aria-hidden className="text-sm whitespace-nowrap text-muted-foreground">
              en {cutFloor}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Normal, rayos X o solo la instalación. */
function DisplayControl() {
  const { display } = useViewState();
  return (
    <div role="group" aria-label="Cómo se dibuja" className="inline-flex gap-1 rounded-control border-[1.5px] border-input bg-card p-1">
      {DISPLAY_ORDER.map((item) => {
        const ItemIcon = DISPLAY_ICONS[item];
        const pressed = item === display;
        return (
          <button
            key={item}
            type="button"
            aria-pressed={pressed}
            onClick={() => viewStore.setDisplay(item)}
            className={cn(
              "inline-flex min-h-9 items-center gap-1.5 rounded-thumb px-2.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&_svg]:size-4 [&_svg]:shrink-0",
              pressed ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-muted",
            )}
          >
            <ItemIcon aria-hidden className="max-sm:hidden" />
            {DISPLAY_NAMES[item]}
          </button>
        );
      })}
    </div>
  );
}

/** Barra de vistas del 3D: vista, corte y modo de dibujo. */
export function ViewToolbar({ className }: { className?: string }) {
  return (
    <div role="group" aria-label="Vista del modelo 3D" className={cn("flex flex-wrap items-center gap-2", className)}>
      <ViewMenu />
      <CutControl />
      <DisplayControl />
    </div>
  );
}

/**
 * Móvil: la tarjeta del modelo deja en una fila la vista, los rayos X y este
 * botón, que despliega lo demás. En pantallas anchas no sale: está todo a la vista.
 */
export function ToolsToggle({ open, onToggle, xray }: { open: boolean; onToggle: () => void; xray: boolean }) {
  const { display } = useViewState();
  const pressed = display === "xray";
  const base = "inline-flex min-h-11 items-center gap-1 rounded-control border-[1.5px] px-2.5 text-sm font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:hidden";
  const off = "border-input bg-card text-foreground";
  return (
    <>
      {xray && !open ? (
        <button type="button" aria-pressed={pressed} onClick={() => viewStore.setDisplay(pressed ? "normal" : "xray")} className={cn(base, pressed ? "border-primary bg-primary text-primary-foreground" : off)}>
          Rayos X
        </button>
      ) : null}
      <button type="button" aria-expanded={open} onClick={onToggle} className={cn(base, off, "ml-auto")}>
        <span className="max-[374px]:hidden">Herramientas</span>
        <span className="min-[375px]:hidden">Más</span>
        <ChevronDown aria-hidden className={cn("size-4 transition-transform", open && "rotate-180")} />
      </button>
    </>
  );
}

/** Media arista del cubo, en píxeles (las caras miden el doble). */
const CUBE_HALF_PX = 24;

const CUBE_FACES: Array<{ view: ViewName | null; label: string; transform: string }> = [
  { view: "front", label: "Frente", transform: `translateZ(${CUBE_HALF_PX}px)` },
  { view: "back", label: "Detrás", transform: `rotateY(180deg) translateZ(${CUBE_HALF_PX}px)` },
  { view: "right", label: "Dcha.", transform: `rotateY(90deg) translateZ(${CUBE_HALF_PX}px)` },
  { view: "left", label: "Izq.", transform: `rotateY(-90deg) translateZ(${CUBE_HALF_PX}px)` },
  { view: "top", label: "Planta", transform: `rotateX(90deg) translateZ(${CUBE_HALF_PX}px)` },
  { view: null, label: "", transform: `rotateX(-90deg) translateZ(${CUBE_HALF_PX}px)` },
];

/**
 * Cubo de orientación: gira con la cámara (lo mueve el visor en cada imagen)
 * y tocando una cara se va a esa vista. Es un atajo: las mismas vistas están
 * en el desplegable y en las teclas 1 a 7.
 */
export function OrientationCube({ className }: { className?: string }) {
  const cubeRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    viewStore.setCube(cubeRef.current);
    return () => viewStore.setCube(null);
  }, []);
  return (
    <div aria-hidden data-label-block className={cn("size-[4.5rem] [perspective:360px]", className)}>
      <div ref={cubeRef} className="relative size-full [transform-style:preserve-3d]" style={{ transform: "rotateX(-0.6rad) rotateY(0.6rad)" }}>
        {CUBE_FACES.map((face) => (
          <button
            key={face.label || "abajo"}
            type="button"
            tabIndex={-1}
            disabled={face.view === null}
            onClick={() => face.view && viewStore.setView(face.view)}
            title={face.view ? VIEW_NAMES[face.view] : undefined}
            className={cn(
              "absolute inset-3 grid place-items-center rounded-[6px] border border-foreground/25 bg-card/95 text-[10px] leading-none font-semibold tracking-tight text-foreground uppercase shadow-card [backface-visibility:hidden]",
              face.view ? "cursor-pointer hover:bg-primary hover:text-primary-foreground" : "pointer-events-none bg-muted",
            )}
            style={{ transform: face.transform }}
          >
            {face.label}
          </button>
        ))}
      </div>
    </div>
  );
}
