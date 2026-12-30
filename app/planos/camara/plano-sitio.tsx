"use client";

// Plano pequeño de la estancia, con el sitio en el que hay que ponerse: el
// mecanismo de referencia, la pared en la que va y desde dónde se mira.

import { useId } from "react";
import type { Room } from "@/lib/planos/estancias";
import { cn } from "@/lib/utils";
import type { FloorPlanMap } from "../visor/plano-situacion";
import type { CameraSpot } from "./referencias";

/** Aire alrededor de la estancia, en metros. */
const PAD_M = 0.7;

interface SpotMapProps {
  plan: FloorPlanMap;
  room: Room | undefined;
  spots: readonly CameraSpot[];
  chosen: CameraSpot;
  /** Lo que se aparta de la pared quien mira. */
  backM: number;
  onChoose: (id: number) => void;
}

export function SpotMap({ plan, room, spots, chosen, backM, onChoose }: SpotMapProps) {
  const clip = useId();
  const own = plan.rooms.find((item) => item.id === room?.id);
  const box = room ? { left: room.min.x - PAD_M, top: -room.max.y - PAD_M, width: room.max.x - room.min.x + 2 * PAD_M, height: room.max.y - room.min.y + 2 * PAD_M } : { left: plan.left, top: plan.top, width: plan.width, height: plan.height };
  // En un pasillo largo, todo se dibuja más grande para que se siga viendo.
  const unit = Math.max(box.width / 11, box.height / 7, 0.45);
  const eye = { x: chosen.at.x + chosen.facing.x * backM, y: -(chosen.at.y + chosen.facing.y * backM) };
  const angle = (Math.atan2(chosen.facing.y, -chosen.facing.x) * 180) / Math.PI;
  const place = `translate(${eye.x} ${eye.y}) rotate(${angle})`;
  return (
    <svg viewBox={`${box.left} ${box.top} ${box.width} ${box.height}`} role="group" aria-label={`Plano de la estancia con el sitio de ${chosen.name}`} className="block max-h-56 w-full rounded-control border border-border bg-card">
      <path d={plan.outline} fillRule="evenodd" className="fill-foreground/75" />
      {plan.rooms.map((item) => (
        <path key={item.id} d={item.path} fillRule="evenodd" className={cn("fill-card", item.id !== room?.id && "opacity-80")} />
      ))}
      {/* Quien mira y lo que ve, sin salirse de la estancia */}
      {own ? (
        <clipPath id={clip}>
          <path d={own.path} clipRule="evenodd" />
        </clipPath>
      ) : null}
      <g clipPath={own ? `url(#${clip})` : undefined} aria-hidden>
        <path d={`M0 0 L${backM} ${-backM * 0.45} L${backM} ${backM * 0.45} Z`} transform={place} className="fill-accent" />
      </g>
      <g transform={place} aria-hidden>
        <circle r={unit * 0.16} className="fill-card stroke-foreground" strokeWidth={unit * 0.09} />
      </g>
      {spots.map((spot) => {
        const picked = spot.id === chosen.id;
        // Un poco fuera de la pared, que si no queda medio tapado por ella.
        const [x, y] = [spot.at.x + spot.facing.x * unit * 0.18, -(spot.at.y + spot.facing.y * unit * 0.18)];
        return (
          <g
            key={spot.id}
            role="button"
            tabIndex={0}
            aria-label={spot.name}
            aria-pressed={picked}
            onClick={() => onChoose(spot.id)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" && event.key !== " ") return;
              event.preventDefault();
              onChoose(spot.id);
            }}
            className="group cursor-pointer outline-none"
          >
            <title>{spot.name}</title>
            <circle cx={x} cy={y} r={unit * 0.5} className="fill-transparent" />
            <circle
              cx={x}
              cy={y}
              r={unit * (picked ? 0.27 : 0.17)}
              strokeWidth={unit * 0.07}
              className={cn("stroke-card group-hover:fill-foreground group-focus-visible:stroke-ring", picked ? "fill-foreground" : "fill-muted-foreground")}
            />
          </g>
        );
      })}
    </svg>
  );
}
