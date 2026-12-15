"use client";

import { useState } from "react";
import Link from "next/link";
import { Download } from "lucide-react";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  blockSvg,
  LIBRARY_BLOCKS,
  LIBRARY_GROUP_NAMES,
  LIBRARY_LAYERS,
  LIBRARY_UNITS,
  libraryDxfBytes,
  libraryFileName,
  type LibraryBlock,
  type LibraryGroup,
  type LibraryUnit,
} from "@/lib/planos/bloques";
import { downloadText } from "../descargar";

const GROUPS: LibraryGroup[] = ["electricidad", "teleco", "edificio"];

const UNIT_OPTIONS = (Object.keys(LIBRARY_UNITS) as LibraryUnit[]).map((unit) => ({
  value: unit,
  label: LIBRARY_UNITS[unit].name.replace(/^./, (letter) => letter.toUpperCase()),
  detail: unit,
}));

/** Dibujo del bloque, con una marca en el punto de inserción. */
function BlockPreview({ block }: { block: LibraryBlock }) {
  const { paths, box } = blockSvg(block);
  // Caja cuadrada con margen; los símbolos pequeños se ven algo más grandes.
  const size = Math.max(0.5, Math.max(box.width, box.height) * 1.5);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const viewBox = `${cx - size / 2} ${cy - size / 2} ${size} ${size}`;
  return (
    <svg viewBox={viewBox} className="size-20 shrink-0 rounded-control border border-border bg-muted text-foreground" aria-hidden>
      <g fill="none" stroke="currentColor" strokeWidth={size * 0.016} strokeLinecap="round" strokeLinejoin="round">
        {paths.map((path, index) => (
          <path key={index} d={path} />
        ))}
      </g>
      {block.mount === "pared" ? <line x1={cx - size / 2} x2={cx + size / 2} y1={0} y2={0} className="stroke-muted-foreground" strokeWidth={size * 0.012} strokeDasharray={`${size * 0.04} ${size * 0.03}`} /> : null}
      <circle cx={0} cy={0} r={size * 0.025} className="fill-primary" />
    </svg>
  );
}

export function BlockLibrary() {
  const [unit, setUnit] = useState<LibraryUnit>("mm");

  return (
    <div className="flex flex-col gap-6">
      <Card className="p-5 sm:p-6">
        <h2 className="label-instrument mb-4 text-muted-foreground">Descargar</h2>
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <SegmentedField label="Unidades de tus planos" options={UNIT_OPTIONS} value={unit} onChange={setUnit} className="sm:max-w-md sm:flex-1" />
          <Button onClick={() => downloadText(libraryFileName(unit), libraryDxfBytes(unit), "application/dxf")}>
            <Download aria-hidden />
            Descargar bloques DXF
          </Button>
        </div>
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
          Un solo archivo con los {LIBRARY_BLOCKS.length} bloques y una hoja de leyenda. Ábrelo en tu programa de CAD e inserta los bloques en tu plano (en AutoCAD, con
          «Insertar» o arrastrándolo desde DesignCenter). Colócalos en las capas {LIBRARY_LAYERS.electricidad} y {LIBRARY_LAYERS.teleco}, o en las tuyas: se
          reconocen en cualquier capa menos en las de mobiliario. Gratis y sin registro.
        </p>
      </Card>

      {GROUPS.map((group) => (
        <section key={group} aria-labelledby={`grupo-${group}`}>
          <h2 id={`grupo-${group}`} className="label-instrument mb-3 text-muted-foreground">
            {LIBRARY_GROUP_NAMES[group]}
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {LIBRARY_BLOCKS.filter((block) => block.group === group).map((block) => (
              <li key={block.name} className="flex items-start gap-3 rounded-control border border-border bg-card p-3">
                <BlockPreview block={block} />
                <div className="min-w-0">
                  <p className="text-[0.9375rem] leading-snug font-medium text-foreground">{block.title}</p>
                  <p className="mt-1 text-sm leading-snug text-muted-foreground">{block.note}</p>
                  <p className="mt-1.5 font-mono text-xs break-all text-muted-foreground">{block.name}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <p className="text-sm text-muted-foreground">
        El punto de color marca el punto de inserción; la línea discontinua, la cara del muro. Cuando tengas el plano, súbelo a la{" "}
        <Link href="/planos" className="font-medium text-primary-text underline underline-offset-2">
          medición sobre plano
        </Link>
        .
      </p>
    </div>
  );
}
