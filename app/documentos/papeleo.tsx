"use client";

// «Tu papeleo»: cómo van la memoria técnica (MTD), el boletín (certificado de
// instalación) y el presupuesto de la obra, y lo que falta por poner, con un
// botón por dato que lleva hasta su campo. Las mediciones de las pruebas se
// apuntan en el acta de pruebas, que sale ya con los circuitos del expediente.

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ArrowRight, Calculator, ChevronDown, ClipboardCheck, FileText, ScrollText } from "lucide-react";
import { statusMeta } from "@/components/calculadora/status";
import { Button } from "@/components/ui/button";
import type { ComplianceStatus } from "@/lib/calc/tipos";
import type { FormSection } from "@/lib/documentos/calculo";
import type { DocumentationResult } from "@/lib/documentos/requisitos";
import { missingFor, type MissingItem } from "@/lib/documentos/pendientes";
import { formatNumber } from "@/lib/formato";
import { cn } from "@/lib/utils";

/** Nombre de cada apartado en la lista de lo que falta. */
const GROUP_NAMES: Record<FormSection, string> = {
  tipo: "Comunidad y potencia",
  titular: "Titular",
  emplazamiento: "Emplazamiento",
  instalador: "Empresa instaladora",
  enlace: "Derivación individual y tierra",
  cuadro: "Cuadro",
  circuitos: "Circuitos",
  especiales: "Instalaciones especiales",
  verificaciones: "Pruebas (solo el boletín)",
  firma: "Firma",
};

/** Por dónde empezar un expediente nuevo, según el primer apartado al que le falta algo. */
const START_WITH: Record<FormSection, string> = {
  tipo: "la comunidad y la potencia",
  titular: "los datos del titular",
  emplazamiento: "la dirección de la instalación",
  instalador: "los datos de tu empresa",
  enlace: "la derivación individual",
  cuadro: "el cuadro",
  circuitos: "los circuitos",
  especiales: "las instalaciones especiales",
  verificaciones: "las pruebas",
  firma: "la firma",
};

/** Presupuesto del mismo plano: el guardado o el que saldrá al abrirlo. */
export interface PlanBudget {
  /** Total con IVA, en euros. */
  total: number;
  /** Ya está guardado en el dispositivo. */
  saved: boolean;
}

interface PaperworkPanelProps {
  missing: ReadonlyArray<MissingItem>;
  documentation: DocumentationResult;
  /** El certificado es el modelo oficial de la comunidad (si no, es un borrador). */
  officialCertificate: boolean;
  /** Presupuesto del plano del expediente, o `null` si el expediente no sale de un plano que siga en el dispositivo. */
  budget: PlanBudget | null;
  /** Plano del que sale el expediente, si sale de uno. */
  plan: { unitName: string; files: string } | null;
  /** Hay alguien dentro: se le puede decir que guarde su empresa en la cuenta. */
  signedIn: boolean;
  onJump: (item: MissingItem) => void;
  onMakeReport: () => void;
  onOpenBudget: () => void;
  className?: string;
}

export function PaperworkPanel({ missing, documentation, officialCertificate, budget, plan, signedIn, onJump, onMakeReport, onOpenBudget, className }: PaperworkPanelProps) {
  const forMtd = missingFor(missing, "mtd");
  const forCie = missingFor(missing, "cie");
  const measurements = forCie.filter((item) => item.measurement);
  const project = documentation.document === "project";

  // Expediente recién empezado (sin titular ni circuitos y sin plano): en vez de
  // todas las casillas, un solo botón para empezar y la lista plegada.
  const fresh = !plan && missing.some((item) => item.key === "holder.name") && missing.some((item) => item.key === "circuits");
  const [listOpen, setListOpen] = useState(false);
  const showList = !fresh || listOpen;
  const firstItem = missing[0];

  // Lo que falta, por apartados y en el orden del formulario
  const groups: Array<{ section: FormSection; items: MissingItem[] }> = [];
  for (const item of missing) {
    const group = groups.find((candidate) => candidate.section === item.section);
    if (group) group.items.push(item);
    else groups.push({ section: item.section, items: [item] });
  }

  return (
    <section aria-labelledby="papeleo-titulo" className={cn("rounded-card border border-border bg-card p-4 shadow-card sm:p-5", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="papeleo-titulo" className="scroll-mt-24 text-base font-semibold text-foreground">
          Tu papeleo
          {plan ? (
            <span className="font-normal text-muted-foreground">
              {" "}
              · {plan.unitName}
              {plan.files ? ` del plano «${plan.files}»` : " del plano"}
            </span>
          ) : null}
        </h2>
        <p className="text-sm text-muted-foreground">
          {missing.length === 0
            ? "No falta ningún dato."
            : `Falta${missing.length === 1 ? "" : "n"} ${missing.length} ${missing.length === 1 ? "dato" : "datos"}${showList ? ": pulsa uno para ir a su campo" : ""}.`}
        </p>
      </div>

      {/* Recién empezado, en el móvil las tres casillas solo alejan el formulario; salen con la lista */}
      <ul className={cn("mt-3 grid gap-2 sm:grid-cols-3", fresh && !listOpen && !project && "max-sm:hidden")}>
        <Tile
          icon={<FileText aria-hidden className="size-5" />}
          title="Memoria técnica (MTD)"
          status={project ? "no-cumple" : forMtd.length === 0 ? "cumple" : "limite"}
          text={project ? "Esta instalación necesita proyecto de un técnico titulado, no memoria." : forMtd.length === 0 ? "Lista para descargar." : `Falta${forMtd.length === 1 ? "" : "n"} ${forMtd.length} ${forMtd.length === 1 ? "dato" : "datos"}.`}
        />
        <Tile
          icon={<ScrollText aria-hidden className="size-5" />}
          title="Boletín (certificado)"
          status={forCie.length === 0 ? "cumple" : "limite"}
          text={
            forCie.length === 0
              ? `Listo para revisar y firmar${officialCertificate ? "" : " (es un borrador para el trámite)"}.`
              : `Falta${forCie.length === 1 ? "" : "n"} ${forCie.length} ${forCie.length === 1 ? "dato" : "datos"}${measurements.length > 0 ? `, ${measurements.length} de las pruebas` : ""}.`
          }
        />
        <Tile
          icon={<Calculator aria-hidden className="size-5" />}
          title="Presupuesto"
          status={budget ? "cumple" : null}
          text={budget ? `${formatNumber(budget.total, 2)} € con IVA${budget.saved ? "" : ", con tus precios"}.` : "Hazlo con los metros y mecanismos de un plano, o a mano."}
          action={
            budget ? (
              <Button variant="outline" size="compact" onClick={onOpenBudget} className="mt-2">
                Abrir el presupuesto
              </Button>
            ) : (
              <Link href="/presupuesto" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary-text underline underline-offset-4">
                Ir a presupuestos
              </Link>
            )
          }
        />
      </ul>

      {fresh && firstItem ? (
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-3.5">
          <Button variant="primary" size="compact" onClick={() => onJump(firstItem)}>
            Empieza por {START_WITH[firstItem.section]}
            <ArrowRight aria-hidden />
          </Button>
          <button
            type="button"
            aria-expanded={listOpen}
            aria-controls="papeleo-lista"
            onClick={() => setListOpen((open) => !open)}
            className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-foreground underline underline-offset-4"
          >
            {listOpen ? "Ocultar la lista" : `Ver los ${missing.length} datos que faltan`}
            <ChevronDown aria-hidden className={cn("size-4 transition-transform", listOpen && "rotate-180")} />
          </button>
        </div>
      ) : null}

      {groups.length > 0 && showList ? (
        <div id="papeleo-lista" className="mt-4 space-y-2.5 border-t border-border pt-3.5">
          {groups.map((group) => (
            <div key={group.section} className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:gap-3">
              <p className="shrink-0 pt-2 text-sm font-semibold text-foreground sm:w-48">{GROUP_NAMES[group.section]}</p>
              <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                {group.items.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => onJump(item)}
                    title={item.docs.length === 1 ? (item.docs[0] === "mtd" ? "Solo lo pide la memoria" : "Solo lo pide el boletín") : "Lo piden la memoria y el boletín"}
                    className="min-h-11 rounded-control border border-border bg-muted px-3 text-left text-sm font-medium text-foreground transition-colors hover:border-foreground"
                  >
                    {item.label}
                  </button>
                ))}
                {group.section === "verificaciones" && measurements.length > 0 ? (
                  <Button variant="primary" size="compact" onClick={onMakeReport}>
                    <ClipboardCheck aria-hidden />
                    Medirlo con el acta de pruebas
                  </Button>
                ) : null}
                {group.section === "instalador" && signedIn ? (
                  <p className="w-full text-xs leading-snug text-muted-foreground">
                    Guárdala una vez en{" "}
                    <Link href="/cuenta" className="font-medium text-foreground underline underline-offset-4">
                      tu cuenta
                    </Link>{" "}
                    y saldrá sola en cada expediente.
                  </p>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function Tile({ icon, title, status, text, action }: { icon: ReactNode; title: string; status: ComplianceStatus | null; text: string; action?: ReactNode }) {
  return (
    <li className="flex flex-col rounded-control border border-border px-3 py-2.5">
      <div className="flex items-center gap-2 text-foreground">
        <span className="text-muted-foreground">{icon}</span>
        <span className="min-w-0 flex-1 text-sm font-semibold">{title}</span>
        {/* El punto solo acompaña: el estado ya lo dice el texto de debajo */}
        {status && status !== "informativo" ? <span aria-hidden className={cn("size-3 shrink-0 rounded-full", statusMeta[status].barClass)} /> : null}
      </div>
      <p className="mt-1 text-sm leading-snug text-muted-foreground">{text}</p>
      {action}
    </li>
  );
}
