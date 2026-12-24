"use client";

// Paso 4: lo que sale del dibujo. Se abre en 3D para medir el cable, se imprime
// a escala o se lleva a un programa de CAD.

import { useMemo, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Box, Check, ChevronRight, DraftingCompass, FileText, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/formato";
import { drawingToDxfFile } from "@/lib/planos/dibujo/a-dxf";
import type { DrawingIssue } from "@/lib/planos/dibujo/comprobar";
import { missingPoints } from "@/lib/planos/dibujo/exigencias";
import { dimensionsOf } from "@/lib/planos/lamina/cotas";
import { sketchOfDrawing } from "@/lib/planos/lamina/de-dibujo";
import { cn } from "@/lib/utils";
import { downloadText } from "../descargar";
import { planFileName } from "./archivos";
import type { StepProps } from "./editor";
import type { Selection, Step } from "./estado";
import type { PrintablePlan } from "./lamina";
import { PanelHeading } from "./piezas";
import { usefulArea } from "./resumen";

// Solo se descarga cuando se pide el PDF.
const PlanSheetDialog = dynamic(() => import("./lamina").then((module) => module.PlanSheetDialog), { ssr: false });

export function ResultStep({ drawing, say, issues, onGo, onFlush }: StepProps & { issues: ReadonlyArray<DrawingIssue>; onGo: (step: Step, selection?: Selection) => void; onFlush: () => boolean }) {
  const router = useRouter();
  const [printing, setPrinting] = useState<PrintablePlan | null>(null);
  const missing = useMemo(() => missingPoints(drawing), [drawing]);

  if (drawing.rooms.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        El plano está en blanco.{" "}
        <button type="button" onClick={() => onGo("rooms")} className="font-semibold text-foreground underline underline-offset-4">
          Dibuja las estancias
        </button>
      </p>
    );
  }

  const open3d = () => {
    if (!onFlush()) return say("No se ha podido guardar el dibujo en este dispositivo, así que no se puede abrir en 3D.", "bad");
    router.push(`/planos#dibujo-${encodeURIComponent(drawing.id)}`);
  };
  const print = () => {
    const sketch = sketchOfDrawing(drawing);
    if (!sketch) return say("Este plano no se puede poner en papel: repasa los avisos.", "bad");
    setPrinting({ id: drawing.id, name: drawing.name, sources: [{ sketch, dimensions: (ptPerMeter) => dimensionsOf(drawing, ptPerMeter) }], kinds: drawing.points.length > 0 ? ["distribucion", "instalacion"] : ["distribucion"] });
  };

  return (
    <div className="flex flex-col gap-5">
      <section aria-label="Lo que sale del plano" className="flex flex-col gap-2.5">
        <Button variant="accent" size="lg" block onClick={open3d}>
          <Box aria-hidden />
          {drawing.points.length > 0 ? "Verlo en 3D y medir el cable" : "Verlo en 3D"}
        </Button>
        <p className="text-sm leading-snug text-muted-foreground">De ahí salen los circuitos, los metros de tubo y cable, el material, el presupuesto, la memoria y el cuadro.</p>
        <div className="divide-y divide-border overflow-hidden rounded-card border border-border bg-card">
          <Output icon={<FileText aria-hidden />} title="Plano en PDF" detail="A escala, con cotas, leyenda y cajetín." onClick={print} />
          <Output
            icon={<DraftingCompass aria-hidden />}
            title="DXF para CAD"
            detail="Por capas y con bloques, para seguir en AutoCAD."
            onClick={() => {
              downloadText(planFileName(drawing.name, "dxf"), drawingToDxfFile(drawing), "application/dxf");
              say("DXF descargado.");
            }}
          />
        </div>
      </section>

      <dl className="grid grid-cols-3 divide-x divide-border rounded-card border border-border bg-card py-2.5 text-center">
        <Figure name="Superficie útil" value={formatNumber(usefulArea(drawing), 1)} unit="m²" />
        <Figure name={drawing.rooms.length === 1 ? "Estancia" : "Estancias"} value={String(drawing.rooms.length)} />
        <Figure name={drawing.points.length === 1 ? "Mecanismo" : "Mecanismos"} value={String(drawing.points.length)} />
      </dl>

      <Review issues={issues} missing={missing} onGo={onGo} />
      {printing ? <PlanSheetDialog plan={printing} onClose={() => setPrinting(null)} /> : null}
    </div>
  );
}

function Output({ icon, title, detail, onClick }: { icon: ReactNode; title: string; detail: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-16 w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-muted [&_svg]:size-5 [&_svg]:shrink-0">
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block text-[0.9375rem] font-semibold text-foreground">{title}</span>
        <span className="block text-sm leading-snug text-muted-foreground">{detail}</span>
      </span>
      <ChevronRight aria-hidden className="text-muted-foreground" />
    </button>
  );
}

function Figure({ name, value, unit }: { name: string; value: string; unit?: string }) {
  return (
    <div className="flex flex-col-reverse px-1">
      <dt className="text-xs text-muted-foreground">{name}</dt>
      <dd className="font-mono text-lg font-medium text-foreground">
        {value}
        {unit ? <span className="ml-1 text-xs text-muted-foreground">{unit}</span> : null}
      </dd>
    </div>
  );
}

function targetOf(issue: DrawingIssue): { step: Step; selection: Selection } {
  if (issue.opening) return { step: "openings", selection: { type: "opening", id: issue.opening } };
  if (issue.point) return { step: "points", selection: { type: "point", id: issue.point } };
  if (issue.id === "noEntrance") return { step: "openings", selection: null };
  const selection: Selection = issue.rooms.length > 0 ? { type: "room", id: issue.rooms[0] } : null;
  return issue.id === "noDoor" ? { step: "openings", selection: null } : { step: "rooms", selection };
}

function Review({ issues, missing, onGo }: { issues: ReadonlyArray<DrawingIssue>; missing: number; onGo: (step: Step, selection?: Selection) => void }) {
  if (issues.length === 0 && missing === 0) {
    return (
      <p className="flex items-start gap-2 text-sm font-medium text-foreground">
        <Check aria-hidden className="mt-px size-5 shrink-0 text-ok" />
        El plano cuadra y están los mínimos de la ITC-BT-25.
      </p>
    );
  }
  return (
    <section aria-label="Repaso del plano" className="flex flex-col gap-2">
      <PanelHeading>Repaso del plano</PanelHeading>
      <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-card">
        {issues.map((issue, index) => {
          const target = targetOf(issue);
          return <ReviewRow key={index} tone={issue.tone} message={issue.message} onGo={() => onGo(target.step, target.selection)} />;
        })}
        {missing > 0 ? <ReviewRow tone="warn" message={`${missing === 1 ? "Falta 1 mecanismo" : `Faltan ${missing} mecanismos`} para los mínimos de la ITC-BT-25.`} onGo={() => onGo("points")} /> : null}
      </ul>
    </section>
  );
}

function ReviewRow({ tone, message, onGo }: { tone: DrawingIssue["tone"]; message: string; onGo: () => void }) {
  return (
    <li className="flex items-start gap-2.5 px-3 py-2.5">
      <TriangleAlert aria-hidden className={cn("mt-0.5 size-4 shrink-0", tone === "bad" ? "text-bad" : "text-warn")} />
      <p className="min-w-0 flex-1 text-sm leading-snug text-foreground">{message}</p>
      <button type="button" onClick={onGo} className="-my-1.5 min-h-11 shrink-0 rounded-control px-2.5 text-sm font-semibold text-foreground underline underline-offset-4 hover:bg-muted">
        Ver
      </button>
    </li>
  );
}
