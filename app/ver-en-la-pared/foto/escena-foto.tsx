"use client";

// La foto con las piezas puestas. Una pieza se arrastra con el dedo o el ratón
// y no se despega de la pared: siempre mide lo mismo. Tocando otro sitio de la
// pared, la elegida se va allí. Con dos dedos o con la rueda se acerca la foto.

import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { watchGestures } from "@/app/planos/dibujar/gestos";
import { fitView, keepInSight, panBy, resizeView, toScreen, toWorld, zoomAt, type Size, type View } from "@/app/planos/dibujar/vista";
import { lightAt } from "@/lib/pared/luz";
import { lineOnWall, moveOnWall, onWall, rectOnWall, type Spot, type WallPose } from "@/lib/pared/plano";
import type { CameraMesh } from "@/lib/pared/usdz";
import { cn } from "@/lib/utils";
import type { PieceBox } from "../piezas";
import type { WallPhoto } from "./abrir";
import { PieceLayer, type LayerPiece } from "./capa";

/** Una pieza ya dibujada y su sitio en la foto. */
export interface StagePiece {
  id: string;
  name: string;
  spot: Spot;
  meshes: readonly CameraMesh[];
  box: PieceBox;
}

/** La foto se trata como si midiera esto de lado: así valen las mismas cuentas de encuadre que en el plano. */
const SIDE = 12;
/** Lo lejos de la pieza que se puede poner el dedo para cogerla, en píxeles. */
const REACH_PX = { touch: 30, mouse: 8 };
/** Al empezar, la pieza se tiene que ver así de ancha, sin acercar la foto más de la cuenta. */
const START = { share: 0.26, maxPx: 150, zoom: 2.6 };
/** Cuadrícula que enseña cómo está girada la pared: lado de cada cuadro, en tantos por uno de lo lejos que está, y cuántos hacia cada lado. */
const GRID = { cell: 0.16, across: 6, down: 8 };

/** Las piezas, con la luz de donde están. */
export function litPieces({ image, lens }: WallPhoto, pose: WallPose, pieces: readonly StagePiece[], brightness: number): LayerPiece[] {
  return pieces.flatMap(({ id, spot, box }) => {
    const corners = rectOnWall(lens, pose, spot, box);
    if (!corners) return [];
    const { white, slope } = lightAt(image.picture, corners);
    return [{ id, spot, box, light: { white: [white[0] * brightness, white[1] * brightness, white[2] * brightness], slope } }];
  });
}

/** Desde dónde se ve un lado de la foto sin que sobre sitio: centrada, si cabe entera, y si no, sin pasarse de sus bordes. */
const tidy = (from: number, side: number, room: number): number => (side <= room ? (side - room) / 2 : Math.min(side - room, Math.max(0, from)));

/** Distancia de un punto a un polígono: 0, dentro. */
function gapTo(corners: readonly Spot[], at: Spot): number {
  let [inside, gap] = [true, Infinity];
  corners.forEach((a, index) => {
    const b = corners[(index + 1) % corners.length];
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    if (dx * (at.y - a.y) - dy * (at.x - a.x) < 0) inside = false;
    const share = Math.min(1, Math.max(0, ((at.x - a.x) * dx + (at.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    gap = Math.min(gap, Math.hypot(at.x - a.x - dx * share, at.y - a.y - dy * share));
  });
  return inside ? 0 : gap;
}

interface WallStageProps {
  photo: WallPhoto;
  pose: WallPose;
  pieces: readonly StagePiece[];
  chosen: string;
  /** Más o menos luz de la que se ha visto en la foto: 1, la misma. */
  brightness: number;
  /** Con la cuadrícula de la pared. */
  grid: boolean;
  onChoose: (id: string) => void;
  onMove: (id: string, spot: Spot) => void;
  /** La capa que dibuja las piezas, para guardar la imagen. `null`, al cerrarla. */
  onLayer: (layer: PieceLayer | null) => void;
  /** El navegador no puede dibujar en 3D. */
  onFail: () => void;
  className?: string;
}

export function WallStage({ photo, pose, pieces, chosen, brightness, grid, onChoose, onMove, onLayer, onFail, className }: WallStageProps) {
  const { image, lens } = photo;
  const rootRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<PieceLayer | null>(null);
  const [size, setSize] = useState<Size | null>(null);
  const [view, setView] = useState<View>({ k: 30, x: 0, y: 0 });
  const [held, setHeld] = useState<string | null>(null);
  /** Sube cada vez que la capa tiene lista una pieza. */
  const [ready, setReady] = useState(0);
  /** Y este, cada vez que hay que empezar con otra capa. */
  const [attempt, setAttempt] = useState(0);
  const unit = Math.max(lens.width, lens.height) / SIDE;
  const box = useMemo(() => ({ minX: 0, minY: 0, maxX: lens.width / unit, maxY: lens.height / unit }), [lens.width, lens.height, unit]);

  // ----- Encuadre -----
  const touched = useRef(false);
  const screen = (at: Spot): Spot => toScreen(view, { x: at.x / unit, y: at.y / unit });
  const spotAt = (at: Spot): Spot => {
    const { x, y } = toWorld(view, at);
    return { x: x * unit, y: y * unit };
  };
  const startView = (next: Size): View => {
    const margin = next.width < 700 ? 0 : 16;
    const whole = fitView(box, next, { top: margin, right: margin, bottom: margin, left: margin });
    const piece = pieces.find(({ id }) => id === chosen);
    const corners = piece && rectOnWall(lens, pose, piece.spot, piece.box);
    if (!corners) return whole;
    const wide = ((Math.max(...corners.map(({ x }) => x)) - Math.min(...corners.map(({ x }) => x))) / unit) * whole.k;
    const factor = Math.min(START.zoom, Math.min(next.width * START.share, START.maxPx) / Math.max(1, wide));
    if (factor <= 1) return whole;
    const { k, x, y } = zoomAt(whole, toScreen(whole, { x: piece.spot.x / unit, y: piece.spot.y / unit }), factor);
    return { k, x: tidy(x, box.maxX, next.width / k), y: tidy(y, box.maxY, next.height / k) };
  };
  const onResize = useEffectEvent((next: Size) => {
    if (next.width < 1 || next.height < 1) return;
    setView((current) => (size && touched.current ? resizeView(current, size, next) : startView(next)));
    setSize(next);
  });
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const observer = new ResizeObserver(([entry]) => onResize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(root);
    return () => observer.disconnect();
  }, []);
  const first = pieces[0]?.id;
  const onFirst = useEffectEvent(() => {
    if (size && !touched.current) setView(startView(size));
  });
  useEffect(() => onFirst(), [first]);

  // ----- Capa de las piezas -----
  const sendLayer = useEffectEvent(onLayer);
  const fail = useEffectEvent(onFail);
  /** Lo que la capa ya tiene cargado. */
  const shown = useRef(new Map<string, readonly CameraMesh[]>());
  useEffect(() => {
    const known = shown.current;
    try {
      layerRef.current = new PieceLayer(hostRef.current!, lens, () => setAttempt((count) => count + 1));
    } catch {
      fail();
      return;
    }
    sendLayer(layerRef.current);
    return () => {
      sendLayer(null);
      layerRef.current?.dispose();
      layerRef.current = null;
      known.clear();
    };
  }, [lens, attempt]);
  useEffect(() => {
    const [layer, known] = [layerRef.current, shown.current];
    if (!layer) return;
    for (const id of [...known.keys()]) {
      if (pieces.some((piece) => piece.id === id)) continue;
      known.delete(id);
      layer.drop(id);
    }
    for (const { id, meshes } of pieces) {
      if (known.get(id) === meshes) continue;
      known.set(id, meshes);
      void layer.load(id, meshes).then(() => setReady((count) => count + 1));
    }
  }, [pieces, attempt]);
  const lit = useMemo(() => litPieces(photo, pose, pieces, brightness), [photo, pose, pieces, brightness]);
  useLayoutEffect(() => {
    if (!size) return;
    layerRef.current?.draw({ pose, pieces: lit, size, window: { x: view.x * unit, y: view.y * unit, width: (size.width / view.k) * unit, height: (size.height / view.k) * unit } });
  }, [pose, lit, size, view, unit, ready]);

  // ----- Gestos -----
  const settle = (next: View): View => (size ? keepInSight(next, box, size) : next);
  const put = (id: string, { x, y }: Spot) => {
    const spot = { x: Math.min(lens.width, Math.max(0, x)), y: Math.min(lens.height, Math.max(0, y)) };
    if (onWall(lens, pose, spot)) onMove(id, spot);
  };
  const outlines = new Map(pieces.map(({ id, spot, box: rect }) => [id, rectOnWall(lens, pose, spot, rect)?.map(screen) ?? null]));
  /** Dónde estaba la pieza al cogerla: el dedo casi nunca cae justo en su centro. */
  const grabbed = useRef<Spot | null>(null);
  const handlers = useEffectEvent(() => ({
    pick: (at: Spot, touch: boolean): string | null => {
      const reach = touch ? REACH_PX.touch : REACH_PX.mouse;
      const near = pieces
        .flatMap(({ id, spot }) => {
          const corners = outlines.get(id);
          return corners ? [{ id, spot, gap: gapTo(corners, at) }] : [];
        })
        .filter(({ gap }) => gap <= reach)
        .sort((a, b) => a.gap - b.gap || Number(b.id === chosen) - Number(a.id === chosen))[0];
      grabbed.current = near?.spot ?? null;
      if (near) {
        onChoose(near.id);
        setHeld(near.id);
      }
      return near?.id ?? null;
    },
    grabs: (target: string | null) => target !== null,
    onTap: (target: string | null, at: Spot) => {
      setHeld(null);
      if (target === null && chosen) put(chosen, spotAt(at));
    },
    onDrag: (target: string | null, from: Spot, at: Spot) => {
      if (target === null || !grabbed.current) return;
      const scale = unit / view.k;
      put(target, { x: grabbed.current.x + (at.x - from.x) * scale, y: grabbed.current.y + (at.y - from.y) * scale });
    },
    onDrop: (target: string | null, keep: boolean) => {
      if (!keep && target !== null && grabbed.current) onMove(target, grabbed.current);
      setHeld(null);
    },
    onPan: (dx: number, dy: number) => {
      setHeld(null);
      touched.current = true;
      setView((current) => settle(panBy(current, dx, dy)));
    },
    onZoom: (at: Spot, factor: number) => {
      setHeld(null);
      touched.current = true;
      setView((current) => settle(zoomAt(current, at, factor)));
    },
    onHover: () => {},
  }));
  useEffect(() => {
    const root = rootRef.current;
    return root ? watchGestures<string | null>(root, () => handlers()) : undefined;
  }, []);

  const origin = toScreen(view, { x: 0, y: 0 });
  const outline = held === null ? null : outlines.get(held);
  return (
    <div ref={rootRef} data-foto className={cn("relative touch-none overflow-hidden bg-[#0e1110] select-none [-webkit-touch-callout:none]", className)}>
      {size ? (
        // eslint-disable-next-line @next/next/no-img-element -- es una foto del propio dispositivo, no de la web
        <img src={image.url} alt="Foto de la pared" draggable={false} className="pointer-events-none absolute top-0 left-0 max-w-none origin-top-left" style={{ width: lens.width, height: lens.height, transform: `translate(${origin.x}px, ${origin.y}px) scale(${view.k / unit})` }} />
      ) : null}
      <div ref={hostRef} aria-hidden className="pointer-events-none absolute inset-0" />
      {size ? (
        <svg width={size.width} height={size.height} className="pointer-events-none absolute inset-0" aria-hidden focusable="false">
          {grid ? <WallGrid photo={photo} pose={pose} screen={screen} /> : null}
          {outline ? (
            <>
              <path d={pathOf(outline)} fill="none" stroke="#0e1110" strokeOpacity={0.55} strokeWidth={4} strokeLinejoin="round" />
              <path d={pathOf(outline)} fill="none" stroke="#d7f53b" strokeWidth={2} strokeLinejoin="round" />
            </>
          ) : null}
        </svg>
      ) : null}
      {pieces.map(({ id, name, spot }) => {
        const corners = outlines.get(id);
        if (!size || !corners) return null;
        const [xs, ys] = [corners.map(({ x }) => x), corners.map(({ y }) => y)];
        const [left, top] = [Math.min(...xs), Math.min(...ys)];
        return (
          <button
            key={id}
            type="button"
            data-grab
            aria-label={`${name}. Se mueve con las flechas.`}
            onFocus={() => onChoose(id)}
            onKeyDown={(event) => {
              const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key];
              if (!arrow) return;
              event.preventDefault();
              const by = event.shiftKey ? 0.1 : 0.01;
              const next = moveOnWall(lens, pose, spot, arrow[0] * by, arrow[1] * by);
              if (next) put(id, next);
            }}
            className="absolute cursor-grab rounded-[4px] outline-none focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-[#d7f53b] active:cursor-grabbing"
            style={{ left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top }}
          />
        );
      })}
    </div>
  );
}

const pathOf = (corners: readonly Spot[]): string => `M${corners.map(({ x, y }) => `${x} ${y}`).join("L")}Z`;

/** Cuadrícula pegada a la pared: si sigue las líneas de la habitación, la pared está bien puesta. */
function WallGrid({ photo, pose, screen }: { photo: WallPhoto; pose: WallPose; screen: (at: Spot) => Spot }) {
  const cell = pose.depthM * GRID.cell;
  const lines: string[] = [];
  const add = (from: readonly [number, number], to: readonly [number, number]) => {
    const line = lineOnWall(photo.lens, pose, from, to)?.map(screen);
    if (line) lines.push(`M${line[0].x} ${line[0].y}L${line[1].x} ${line[1].y}`);
  };
  for (let u = -GRID.across; u <= GRID.across; u++) add([u * cell, -GRID.down * cell], [u * cell, GRID.down * cell]);
  for (let v = -GRID.down; v <= GRID.down; v++) add([-GRID.across * cell, v * cell], [GRID.across * cell, v * cell]);
  const d = lines.join("");
  return (
    <>
      <path d={d} stroke="#0e1110" strokeOpacity={0.35} strokeWidth={2.5} fill="none" />
      <path d={d} stroke="#d7f53b" strokeOpacity={0.85} strokeWidth={1} fill="none" />
    </>
  );
}
