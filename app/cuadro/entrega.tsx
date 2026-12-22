"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Calculator, Copy, FileDown, Tags } from "lucide-react";
import { Notice } from "@/components/calculadora/notice";
import { SendButton } from "@/components/compartir/send-button";
import { ReportProblemLink } from "@/components/contacto/aviso-fallo";
import { ToMemoriaButton } from "@/components/documentos/llevar-a-memoria";
import { usePdfBranding } from "@/components/marca/use-pdf-branding";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SaveError, saveFile } from "@/app/documentos/descargar";
import { todayIso } from "@/lib/agenda/fechas";
import { pdfFile } from "@/lib/compartir/archivo";
import { panelShareText } from "@/lib/compartir/textos";
import type { Check } from "@/lib/cuadro/comprobar";
import { budgetFromPanel, labelsLink } from "@/lib/cuadro/entrega";
import { enclosureLine, materialLines, recommendEnclosure } from "@/lib/cuadro/material";
import type { Panel } from "@/lib/cuadro/modelo";
import type { Wire } from "@/lib/cuadro/red";
import type { Tally } from "@/lib/cuadro/veredicto";
import { saveLocal } from "@/lib/dispositivo/guardar";
import { panelHandoff } from "@/lib/documentos/traer";
import { panelToQuery } from "@/lib/etiquetas/enlace";
import { browserStorage } from "@/lib/obras/agenda-obras";
import { parsePlanExtract, PLAN_EXTRACT_STORAGE_KEY } from "@/lib/planos/extracto";
import { catalogStart } from "@/lib/presupuesto/catalogo";
import { budgetFromLegacy, parseSavedBudgets, SAVED_BUDGETS_KEY, SAVED_BUDGETS_MAX, upsertBudget, type SavedBudget } from "@/lib/presupuesto/guardados";
import { BUDGET_STORAGE_KEY } from "@/lib/presupuesto/presupuesto";
import { readTariffData } from "@/lib/presupuesto/tarifa";
import { cn } from "@/lib/utils";
import { toolButton } from "./estilos";

interface DeliveryProps {
  /** Nombre del cuadro, como sale en la lista. */
  name: string;
  /** Nombre puesto a mano (la obra o el cliente); vacío si no tiene. */
  ownName: string;
  panel: Panel;
  wires: readonly Wire[];
  checks: readonly Check[];
  tally: Tally;
  breakerModules: 1 | 2;
  onBreakerModules: (modules: 1 | 2) => void;
  className?: string;
}

const decimal = (value: number) => String(value).replace(".", ",");

/** Nombre de archivo sin acentos ni signos: «cuadro-reforma-de-ana». */
function fileBase(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug ? `cuadro-${slug}` : "cuadro";
}

/**
 * Guarda el presupuesto en la lista de este dispositivo. Devuelve un texto
 * para la persona si no se ha podido.
 */
function storeBudget(budget: SavedBudget): string | null {
  const storage = browserStorage();
  const raw = storage?.getItem(SAVED_BUDGETS_KEY) ?? null;
  let list = parseSavedBudgets(raw);
  if (raw === null) {
    // Aún no se ha abierto la lista de presupuestos: el que hubiera a medias entra en ella para no perderlo
    const now = new Date();
    const legacy = budgetFromLegacy(storage?.getItem(BUDGET_STORAGE_KEY) ?? null, parsePlanExtract(storage?.getItem(PLAN_EXTRACT_STORAGE_KEY) ?? null), todayIso(now), now.toISOString());
    if (legacy) list = [legacy];
  }
  if (list.length >= SAVED_BUDGETS_MAX) return `Ya hay ${SAVED_BUDGETS_MAX} presupuestos guardados. Borra alguno en Presupuestos y vuelve a pulsar.`;
  const problem = saveLocal(SAVED_BUDGETS_KEY, JSON.stringify(upsertBudget(list, budget)));
  if (problem === "lleno") return "No queda sitio en este dispositivo para guardar el presupuesto. Borra presupuestos, actas o partes viejos y vuelve a pulsar.";
  if (problem === "bloqueado") return "Este navegador no deja guardar (¿modo privado?), así que el presupuesto no se puede preparar aquí.";
  return null;
}

/** Lo que sale del cuadro: las partidas del presupuesto, las etiquetas, la hoja del cuadro en PDF y la lista de material. */
export function Delivery({ name, ownName, panel, wires, checks, tally, breakerModules, onBreakerModules, className }: DeliveryProps) {
  const router = useRouter();
  const branding = usePdfBranding();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const { setup } = panel;
  const material = materialLines(panel);
  const advice = recommendEnclosure(panel, breakerModules);
  const unfinished = tally.verdict === "sin-cablear" || tally.verdict === "faltan-cables";

  // La librería de PDF pesa mucho: se descarga al pedir el PDF, no al abrir la página
  const buildPdf = async () => {
    const { cuadroPdf } = await import("@/lib/cuadro/pdf");
    return cuadroPdf({ name, panel, wires, checks, breakerModules, date: new Date(), branding });
  };

  const downloadPdf = async () => {
    setError(null);
    setBusy(true);
    try {
      const bytes = await buildPdf();
      await saveFile(`${fileBase(name)}.pdf`, new Blob([bytes as BlobPart], { type: "application/pdf" }));
    } catch (cause) {
      setError(cause instanceof SaveError ? cause.message : "No se ha podido preparar el PDF. Vuelve a pulsar.");
    } finally {
      setBusy(false);
    }
  };

  const toBudget = () => {
    setError(null);
    const now = new Date();
    const tariff = readTariffData();
    const { prices, conditions } = catalogStart(tariff.prices, tariff.catalog);
    const budget = budgetFromPanel({ panel, breakerModules, prices, conditions, site: ownName, today: todayIso(now), now: now.toISOString() });
    const problem = storeBudget(budget);
    if (problem) setError(problem);
    else router.push(`/presupuesto?abrir=${encodeURIComponent(budget.id)}`);
  };

  const copyList = async () => {
    const text = [
      name,
      setup.title,
      "",
      ...material,
      enclosureLine(advice),
      "",
      ...setup.circuits.map((circuit) => `${circuit.name} ${circuit.use}: PIA ${circuit.breakerA} A, 2×${decimal(circuit.sectionMm2)}+TT mm²${circuit.conduitMm ? `, tubo ${circuit.conduitMm} mm` : ""}`),
    ]
      .filter((line, index, all) => !(index === 1 && line === all[0]))
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied("Copiada");
    } catch {
      setCopied("No se pudo copiar");
    }
    window.setTimeout(() => setCopied(null), 1800);
  };

  return (
    <Card className={cn("min-w-0 p-4 sm:p-5", className)}>
      <h2 className="text-xl font-bold text-foreground">Entrega</h2>
      <p className="mt-1 text-[0.9375rem] text-muted-foreground">Lo que sale de este cuadro, sin volver a teclearlo.</p>
      {tally.verdict === "por-empezar" ? (
        <p className="mt-3 rounded-control bg-muted px-3.5 py-3 text-[0.9375rem] leading-relaxed text-foreground">El presupuesto, las etiquetas y la lista de material ya salen. La hoja del cuadro, mejor cuando lo tengas cableado.</p>
      ) : unfinished || tally.verdict === "con-fallos" ? (
        <Notice tone="warn" className="mt-3">
          {unfinished ? "Al cuadro le faltan cables." : `El cuadro tiene ${tally.failures === 1 ? "1 fallo" : `${tally.failures} fallos`}.`} El PDF lo dirá tal cual en su apartado de comprobación: mejor termínalo antes de
          entregarlo.
        </Notice>
      ) : null}
      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <div>
          <Button variant="accent" block onClick={toBudget}>
            <Calculator aria-hidden />
            Llevar al presupuesto
          </Button>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Un presupuesto nuevo con los aparatos, la caja y el montaje como partidas, con tus precios. Lo que no tiene precio de partida sale a 0 para que lo pongas.</p>
        </div>
        <div>
          <Link href={`/electricidad/etiquetas-cuadro?${panelToQuery(labelsLink(panel, breakerModules))}`} className={buttonVariants({ variant: "outline", block: true })}>
            <Tags aria-hidden />
            Hacer las etiquetas
          </Link>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Los circuitos en el orden del carril y con su reparto por diferencial, listos para imprimir y pegar.</p>
        </div>
        <div>
          <Button variant="outline" block loading={busy} onClick={downloadPdf}>
            <FileDown aria-hidden />
            Hoja del cuadro (PDF)
          </Button>
          <SendButton
            block
            label="Enviar la hoja"
            className="mt-2"
            prepare={async () => pdfFile(await buildPdf(), `${fileBase(name)}.pdf`)}
            text={panelShareText(ownName || name)}
            stamp={`${name}|${wires.length}|${tally.verdict}|${tally.failures}|${breakerModules}`}
          />
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Circuitos, material, comprobación y esquema tal como lo has cableado, para dejárselo al cliente.{" "}
            {branding.own ? "Sale con tu logo y tus datos de empresa." : "Sale con la marca de InstalaCalc al pie; con Pro, con tu logo."}
          </p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-control bg-muted px-3.5 py-3">
        <p className="min-w-0 flex-[1_1_18rem] text-sm leading-relaxed text-foreground">
          ¿Necesitas el unifilar de la memoria técnica? Ese se hace en{" "}
          <Link href="/documentos" className="font-semibold underline underline-offset-4">
            Memorias
          </Link>
          . Pasa este cuadro y el interruptor general, los diferenciales y los circuitos entran en el expediente que tengas abierto; lo que ya tenía cada
          circuito, como su longitud, se conserva. La hoja del cuadro no sustituye al unifilar.
        </p>
        <ToMemoriaButton handoff={() => panelHandoff(panel)} label="Pasar el cuadro a la memoria" block={false} className="shrink-0" />
      </div>
      <ReportProblemLink
        className="mt-2"
        details={() => [`Cuadro: ${setup.title}`, `Circuitos: ${setup.circuits.length}`, `Cables: ${wires.length}`, `Estado: ${tally.verdict}`]}
      />
      {error ? (
        <p role="alert" className="mt-3 rounded-control bg-bad-soft px-3.5 py-2.5 text-[0.9375rem] text-bad-text">
          {error}
        </p>
      ) : null}

      <div className="mt-5 flex items-center justify-between gap-3 border-t border-border pt-4">
        <h3 className="text-base font-bold text-foreground">Material del cuadro</h3>
        <button type="button" className={toolButton} onClick={copyList}>
          <Copy aria-hidden />
          {copied ?? "Copiar lista"}
        </button>
      </div>
      <ul className="mt-2 list-disc pl-5 text-[0.9375rem] leading-relaxed">
        {material.map((line) => (
          <li key={line}>{line}</li>
        ))}
        <li className="font-semibold">{enclosureLine(advice)}</li>
      </ul>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        Los aparatos ocupan {advice.used} módulos de carril; con una quinta parte de reserva para ampliar hacen falta {advice.needed}. El tamaño de la caja es una recomendación de la herramienta, no de la
        norma.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <span id="cuadro-ancho-pia" className="text-sm font-medium text-foreground">
          Ancho de cada PIA de 1P+N
        </span>
        <div role="radiogroup" aria-labelledby="cuadro-ancho-pia" className="flex rounded-control border-[1.5px] border-input bg-card p-[3px]">
          {([1, 2] as const).map((modules) => (
            <button
              key={modules}
              type="button"
              role="radio"
              aria-checked={breakerModules === modules}
              className={cn("min-h-10 rounded-[6px] px-3 text-sm font-medium", breakerModules === modules ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-muted")}
              onClick={() => onBreakerModules(modules)}
            >
              {modules === 1 ? "1 módulo" : "2 módulos"}
            </button>
          ))}
        </div>
      </div>
    </Card>
  );
}
