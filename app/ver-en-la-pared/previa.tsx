"use client";

// La pieza en 3D, para girarla antes de hacer la foto.

import { useCallback, useEffect, useRef, useState } from "react";
import { countError } from "@/lib/medida/cliente";
import { formatNumber } from "@/lib/formato";
import { pieceTitle, writeChoice, type PieceChoice } from "@/lib/pared/catalogo";
import { cn } from "@/lib/utils";
import { panelModel } from "./cuadros";
import type { PieceStage } from "./escenario";
import type { PieceBox } from "./piezas";

/** Desde dónde se ve mejor cada una, en radianes. */
const HOME = { yaw: 0.42, pitch: 0.1 };
/** Lo que gira cada pulsación de una flecha, en radianes. */
const STEP = 0.14;

export function PiecePreview({ choice, className }: { choice: PieceChoice; className?: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const stage = useRef<PieceStage | null>(null);
  const [box, setBox] = useState<PieceBox | null>(null);
  const [failed, setFailed] = useState(false);
  /** Sube cada vez que hay que empezar con otro lienzo. */
  const [attempt, setAttempt] = useState(0);
  const lastKind = useRef<PieceChoice["kind"] | null>(null);

  const close = useCallback(() => {
    stage.current?.dispose();
    stage.current = null;
    lastKind.current = null;
  }, []);
  useEffect(() => close, [close]);

  const key = writeChoice(choice);
  useEffect(() => {
    let cancelled = false;
    const show = async () => {
      // El dibujo en 3D pesa: se pide aparte, con la página ya a la vista.
      const [{ PieceStage: Stage }, { boxOf, pieceMeshes }] = await Promise.all([import("./escenario"), import("./piezas")]);
      if (cancelled || !hostRef.current) return;
      stage.current ??= new Stage(hostRef.current, () => {
        close();
        setAttempt((count) => count + 1);
      });
      const meshes = await pieceMeshes(choice, () => panelModel(choice.panelId));
      if (cancelled || !stage.current) return;
      const changed = lastKind.current !== choice.kind;
      lastKind.current = choice.kind;
      setBox(boxOf(meshes));
      await stage.current.show(meshes, HOME, changed);
      if (!cancelled) setFailed(false);
    };
    show().catch((cause) => {
      if (cancelled) return;
      countError(cause);
      setFailed(true);
    });
    return () => {
      cancelled = true;
    };
    // `key` dice todo lo que cuenta de `choice`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  const size = box ? `${cm(box.right - box.left)} × ${cm(box.top - box.bottom)} cm, y sale ${cm(box.depth)} cm` : "";
  return (
    <figure className={cn("overflow-hidden rounded-card border border-border bg-card", className)}>
      <div
        ref={hostRef}
        role="img"
        tabIndex={0}
        aria-label={`${pieceTitle(choice)} en 3D. Se gira con las flechas.`}
        onKeyDown={(event) => {
          const turn = { ArrowLeft: [STEP, 0], ArrowRight: [-STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[event.key];
          if (!turn || !stage.current) return;
          event.preventDefault();
          stage.current.rotate(turn[0], turn[1]);
        }}
        className="relative h-64 cursor-grab bg-[#ddd9d0] outline-none focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-ring active:cursor-grabbing sm:h-80 lg:h-[26rem]"
      >
        {failed ? <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-[#4f5650]">No se ha podido dibujar en 3D en este navegador.</p> : null}
      </div>
      <figcaption className="flex min-h-12 flex-wrap items-baseline justify-between gap-x-4 border-t border-border px-4 py-3 text-sm">
        <span className="font-semibold text-foreground">{pieceTitle(choice)}</span>
        <span className="font-mono text-muted-foreground tabular-nums">{size}</span>
      </figcaption>
    </figure>
  );
}

const cm = (metres: number): string => formatNumber(metres * 100, metres < 0.3 ? 1 : 0);
