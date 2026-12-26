"use client";

// Esquema de principio de la ICT del edificio, dibujado en la página. Dónde va
// cada trazo lo decide /lib/planos/teleco-esquema.ts; aquí solo se pinta con
// los colores de la web (claro y oscuro) y se deja tocar cada usuario para
// verlo en el modelo.

import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { schematicSvg, type Schematic, type SchematicShape, type SchematicTone } from "@/lib/planos/teleco-esquema";
import { cn } from "@/lib/utils";
import { TELECOM_COLORS } from "./colores";
import { downloadText } from "./descargar";

const TONE_COLORS: Record<SchematicTone, string> = {
  ink: "var(--foreground)",
  muted: "var(--muted-foreground)",
  strong: "var(--input)",
  card: "var(--card)",
  soft: "var(--muted)",
  rtv: TELECOM_COLORS.coax,
  pairs: TELECOM_COLORS.utp,
  fiber: TELECOM_COLORS.fiber,
  register: TELECOM_COLORS.secondary,
  ok: "var(--ok)",
  warn: "var(--warn)",
  bad: "var(--bad)",
};

function Shape({ shape }: { shape: SchematicShape }) {
  switch (shape.kind) {
    case "line": {
      const points: string[] = [];
      for (let i = 0; i < shape.points.length; i += 2) points.push(`${shape.points[i]},${shape.points[i + 1]}`);
      return <polyline points={points.join(" ")} fill="none" stroke={TONE_COLORS[shape.tone]} strokeWidth={shape.width} strokeLinejoin="round" strokeDasharray={shape.dashed ? "5 3" : undefined} />;
    }
    case "rect":
      return (
        <rect
          x={shape.x}
          y={shape.y}
          width={shape.w}
          height={shape.h}
          rx={shape.radius ?? 0}
          fill={shape.fill ? TONE_COLORS[shape.fill] : "none"}
          stroke={shape.stroke ? TONE_COLORS[shape.stroke] : "none"}
          strokeWidth={shape.width ?? 1.2}
          strokeDasharray={shape.dashed ? "4 3" : undefined}
        />
      );
    case "circle":
      return (
        <circle
          cx={shape.x}
          cy={shape.y}
          r={shape.r}
          fill={shape.fill ? TONE_COLORS[shape.fill] : "none"}
          stroke={shape.stroke ? TONE_COLORS[shape.stroke] : "none"}
          strokeWidth={1.5}
          strokeDasharray={shape.dashed ? "3 3" : undefined}
        />
      );
    default:
      return (
        <text x={shape.x} y={shape.y} fontSize={shape.size} fontWeight={shape.bold ? 700 : 400} textAnchor={shape.anchor ?? "start"} fill={TONE_COLORS[shape.tone]}>
          {shape.text}
        </text>
      );
  }
}

/** Lo más que se agranda el esquema cuando la tarjeta es más ancha que él. */
const MAX_SCALE = 1.3;

interface TelecomSchematicProps {
  schematic: Schematic;
  /** Unidad elegida en el modelo, para marcarla también aquí. */
  selectedUnit: string | null;
  /** Tocar un usuario lo enseña en el modelo. */
  onShowUnit: (unitKey: string) => void;
}

export function TelecomSchematic({ schematic, selectedUnit, onShowUnit }: TelecomSchematicProps) {
  return (
    <div>
      <div className="-mx-4 overflow-x-auto px-4 sm:-mx-6 sm:px-6" tabIndex={0} role="region" aria-label="Esquema de principio de la ICT">
        <svg
          viewBox={`0 0 ${schematic.width} ${schematic.height}`}
          role="group"
          aria-label={schematic.title}
          // En el móvil va a su tamaño y se desliza; con sitio, crece un poco para leerse mejor.
          style={{ minWidth: schematic.width, maxWidth: schematic.width * MAX_SCALE }}
          className="block h-auto w-full font-sans select-none"
        >
          <g aria-hidden>
            {schematic.shapes.map((shape, index) => (
              <Shape key={index} shape={shape} />
            ))}
          </g>
          {schematic.cells.map((cell, index) => (
            <g
              key={`${cell.unitKey}-${index}`}
              role="button"
              tabIndex={0}
              aria-label={`${cell.label}. Ver en el modelo.`}
              aria-pressed={selectedUnit === cell.unitKey}
              onClick={() => onShowUnit(cell.unitKey)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                onShowUnit(cell.unitKey);
              }}
              className={cn(
                "cursor-pointer outline-none [&>rect:first-of-type]:transition-colors hover:[&>rect:first-of-type]:fill-muted focus-visible:[&>rect:first-of-type]:stroke-ring focus-visible:[&>rect:first-of-type]:[stroke-width:3]",
                selectedUnit === cell.unitKey && "[&>rect:first-of-type]:fill-primary-soft [&>rect:first-of-type]:stroke-foreground [&>rect:first-of-type]:[stroke-width:2]",
              )}
            >
              {cell.shapes.map((shape, at) => (
                <Shape key={at} shape={shape} />
              ))}
            </g>
          ))}
        </svg>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-sm leading-relaxed text-muted-foreground">
          Toca un usuario para verlo en el modelo. <span className="sm:hidden">Desliza el esquema hacia los lados para verlo entero.</span>
        </p>
        <Button variant="outline" size="compact" onClick={() => downloadText("esquema-de-principio-ict.svg", schematicSvg(schematic), "image/svg+xml;charset=utf-8")}>
          <Download aria-hidden />
          Descargar el esquema (SVG)
        </Button>
      </div>
    </div>
  );
}
