"use client";

// Paso 4: lo que sale del dibujo.

import { Check, TriangleAlert } from "lucide-react";
import type { DrawingIssue } from "@/lib/planos/dibujo/comprobar";
import { cn } from "@/lib/utils";
import type { StepProps } from "./editor";
import type { Selection, Step } from "./estado";
import { PanelHeading } from "./piezas";

export function ResultStep({ issues, onGo }: StepProps & { issues: ReadonlyArray<DrawingIssue>; onGo: (step: Step, selection?: Selection) => void; onFlush: () => boolean }) {
  return (
    <div className="flex flex-col gap-4">
      <Issues issues={issues} onGo={onGo} />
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

function Issues({ issues, onGo }: { issues: ReadonlyArray<DrawingIssue>; onGo: (step: Step, selection?: Selection) => void }) {
  if (issues.length === 0) {
    return (
      <p className="flex items-center gap-2 text-sm font-medium text-foreground">
        <Check aria-hidden className="size-5 text-ok" />
        El plano cuadra: no hay nada que arreglar.
      </p>
    );
  }
  return (
    <section aria-label="Repaso del plano" className="flex flex-col gap-2">
      <PanelHeading>Repaso del plano</PanelHeading>
      <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-card">
        {issues.map((issue, index) => {
          const target = targetOf(issue);
          return (
            <li key={index} className="flex items-start gap-2.5 px-3 py-2.5">
              <TriangleAlert aria-hidden className={cn("mt-0.5 size-4 shrink-0", issue.tone === "bad" ? "text-bad" : "text-warn")} />
              <p className="min-w-0 flex-1 text-sm leading-snug text-foreground">{issue.message}</p>
              <button type="button" onClick={() => onGo(target.step, target.selection)} className="-my-1.5 min-h-11 shrink-0 rounded-control px-2.5 text-sm font-semibold text-foreground underline underline-offset-4 hover:bg-muted">
                Ver
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
